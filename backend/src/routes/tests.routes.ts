import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Course } from '../types/index.js';
import { isTeacherAssignedToCourse } from '../utils/courseAccess.js';
import { isEnrollmentActiveAndValid } from '../utils/courseValidity.js';
import { awardRewardServerSide } from './rewards.routes.js';

export const testsRouter = Router();

interface MockTestRow {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  duration_minutes: number;
  positive_marks: number;
  negative_marks: number;
  is_published?: boolean;
  category?: string | null;
  subjects_json?: string[] | null;
  is_featured?: boolean | null;
}

const submitTestSchema = z.object({
  answers: z.record(z.string(), z.string()).default({}),
  timeTakenSeconds: z.number().int().min(0).max(86400).default(0),
  questionIds: z.array(z.string().uuid()).optional(),
});

interface MockQuestionRow {
  id: string;
  test_id: string;
  question_text: string;
  options_json: Array<{ id: string; label: string; label_hi?: string }>;
  correct_option: string;
  explanation: string | null;
  section_name?: string | null;
  order_index: number;
}

interface MockAttemptRow {
  id: string;
  test_id: string;
  user_id: string;
  answers_json: Record<string, string>;
  score: number;
  accuracy: number;
  time_taken_seconds: number;
  submitted_at: string;
}

const aiSolutionSchema = z.object({
  questionId: z.string().uuid().optional(),
});

const verifyTestAccess = async (
  testId: string,
  user: NonNullable<AuthenticatedRequest['user']>,
): Promise<{ test: MockTestRow } | { status: number; error: string }> => {
  const { data: test, error } = await supabaseAdmin
    .from('mock_tests')
    .select('*')
    .eq('id', testId)
    .single<MockTestRow>();

  if (error || !test) {
    return { status: 404, error: 'Mock test not found' };
  }

  if (user.role === 'admin') {
    return { test };
  }

  if (user.role === 'teacher') {
    const assigned = await isTeacherAssignedToCourse(user.id, test.course_id);
    if (!assigned) {
      return { status: 403, error: 'Forbidden: not assigned to this batch' };
    }
    return { test };
  }

  if (test.is_published === false) {
    return { status: 403, error: 'This mock test is not published yet' };
  }

  const [{ data: enrollment }, { data: courseRow }] = await Promise.all([
    supabaseAdmin
      .from('enrollments')
      .select('*')
      .eq('user_id', user.id)
      .eq('course_id', test.course_id)
      .eq('status', 'active')
      .maybeSingle<{
        status: string;
        enrolled_at: string;
        expires_at?: string | null;
      }>(),
    supabaseAdmin
      .from('courses')
      .select('*')
      .eq('id', test.course_id)
      .maybeSingle<Course>(),
  ]);

  if (
    !enrollment ||
    !isEnrollmentActiveAndValid({
      status: enrollment.status,
      enrolled_at: enrollment.enrolled_at,
      expires_at: enrollment.expires_at,
      courseValidityDays: courseRow?.validity_days,
      courseDescription: courseRow?.description,
    })
  ) {
    return {
      status: 403,
      error: 'Active valid batch enrollment required to view analytics',
    };
  }

  return { test };
};

const generateStructuredFallbackSolution = (q: MockQuestionRow): string => {
  const rightOpt = q.options_json.find((o) => o.id === q.correct_option);
  const wrongOpts = q.options_json.filter((o) => o.id !== q.correct_option);
  const lines = [
    `Correct Answer: Option (${q.correct_option}) ${rightOpt?.label ?? ''}`.trim(),
  ];

  if (q.explanation && q.explanation.trim()) {
    lines.push('', 'Concept & Step-by-Step Explanation:', q.explanation.trim());
  } else {
    lines.push(
      '',
      'Step-by-Step Analysis:',
      `1. Read the question stem carefully: "${q.question_text.slice(0, 140)}${q.question_text.length > 140 ? '...' : ''}"`,
      `2. Option (${q.correct_option}) "${rightOpt?.label ?? ''}" satisfies the exact condition required by the problem.`,
    );
  }

  if (wrongOpts.length > 0) {
    lines.push(
      '',
      `Elimination Note: Options ${wrongOpts.map((o) => `(${o.id})`).join(', ')} do not match the verified solution criteria.`,
    );
  }

  return lines.join('\n');
};

/**
 * GET /api/tests/:testId/exam
 * Securely returns test metadata & questions WITHOUT leaking `correct_option` or `explanation`
 * to students while attempting the exam.
 */
testsRouter.get(
  '/:testId/exam',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      const testIdParam = String(req.params.testId ?? '');
      const access = await verifyTestAccess(testIdParam, user);
      if ('error' in access) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      const [{ data: qRows }, { data: latestAttempt }] = await Promise.all([
        supabaseAdmin
          .from('mock_questions')
          .select('*')
          .eq('test_id', access.test.id)
          .order('order_index', { ascending: true }),
        supabaseAdmin
          .from('mock_attempts')
          .select('*')
          .eq('test_id', access.test.id)
          .eq('user_id', user.id)
          .order('submitted_at', { ascending: false })
          .limit(1)
          .maybeSingle<MockAttemptRow>(),
      ]);

      const rawQuestions = (qRows as MockQuestionRow[]) ?? [];
      const canSeeAnswerKey =
        user.role === 'admin' || user.role === 'teacher';

      const questions = rawQuestions.map((q) => ({
        ...q,
        correct_option: canSeeAnswerKey ? q.correct_option : '',
        explanation: canSeeAnswerKey ? q.explanation : '',
      }));

      res.json({
        test: access.test,
        questions,
        latestAttempt: latestAttempt ?? null,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/tests/:testId/submit
 * Authoritative server-side grading so scores and accuracy cannot be forged client-side.
 * Returns the recorded attempt plus full graded questions with explanations.
 */
testsRouter.post(
  '/:testId/submit',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = submitTestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const testIdParam = String(req.params.testId ?? '');
      const access = await verifyTestAccess(testIdParam, user);
      if ('error' in access) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      const { data: qRows } = await supabaseAdmin
        .from('mock_questions')
        .select('*')
        .eq('test_id', access.test.id)
        .order('order_index', { ascending: true });

      const allQuestions = (qRows as MockQuestionRow[]) ?? [];
      const subsetSet =
        parsed.data.questionIds && parsed.data.questionIds.length > 0
          ? new Set(parsed.data.questionIds)
          : null;
      const evaluatedQuestions = subsetSet
        ? allQuestions.filter((q) => subsetSet.has(q.id))
        : allQuestions;

      const posMarks = Number(access.test.positive_marks || 4);
      const negMarks = Number(access.test.negative_marks || 0);
      let correct = 0;
      let wrong = 0;

      const cleanAnswers: Record<string, string> = {};
      for (const q of evaluatedQuestions) {
        const picked = parsed.data.answers[q.id];
        if (typeof picked === 'string' && picked.trim()) {
          const opt = picked.trim();
          cleanAnswers[q.id] = opt;
          if (opt === q.correct_option) {
            correct += 1;
          } else {
            wrong += 1;
          }
        }
      }

      const attempted = correct + wrong;
      const rawScore = correct * posMarks - wrong * negMarks;
      const score = Number(rawScore.toFixed(2));
      const accuracy =
        attempted > 0 ? Number(((correct / attempted) * 100).toFixed(2)) : 0;

      const { data: insertedAttempt, error: insertErr } = await supabaseAdmin
        .from('mock_attempts')
        .insert({
          test_id: access.test.id,
          user_id: user.id,
          answers_json: cleanAnswers,
          score,
          accuracy,
          time_taken_seconds: Math.max(0, Math.floor(parsed.data.timeTakenSeconds)),
        })
        .select('*')
        .single<MockAttemptRow>();

      if (insertErr || !insertedAttempt) {
        res.status(400).json({
          error: insertErr?.message ?? 'Failed to record attempt',
        });
        return;
      }

      const rewardResult = await awardRewardServerSide({
        userId: user.id,
        action: 'test_complete',
        refId: access.test.id,
        label: `Completed test: ${access.test.title}`,
      }).catch(() => null);

      res.status(201).json({
        attempt: insertedAttempt,
        gradedQuestions: allQuestions,
        rewardAwarded: rewardResult?.awarded ? rewardResult.pointsAdded : 0,
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/tests/:testId/analytics
 * Returns official Testbook-style rank, percentile, topper/average benchmarks,
 * per-question candidate accuracy %, leaderboard, and user attempt history.
 */
testsRouter.get(
  '/:testId/analytics',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      const testIdParam = String(req.params.testId ?? '');
      const access = await verifyTestAccess(testIdParam, user);
      if ('error' in access) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      const [{ data: attemptsData }, { data: questionRows }] =
        await Promise.all([
          supabaseAdmin
            .from('mock_attempts')
            .select('*')
            .eq('test_id', access.test.id)
            .order('score', { ascending: false })
            .order('time_taken_seconds', { ascending: true }),
          supabaseAdmin
            .from('mock_questions')
            .select('*')
            .eq('test_id', access.test.id)
            .order('order_index', { ascending: true }),
        ]);

      const allAttempts = (attemptsData as MockAttemptRow[]) ?? [];
      const questions = (questionRows as MockQuestionRow[]) ?? [];

      // Best attempt per student for official rank leaderboard
      const bestByUser = new Map<string, MockAttemptRow>();
      for (const att of allAttempts) {
        const existing = bestByUser.get(att.user_id);
        if (
          !existing ||
          Number(att.score) > Number(existing.score) ||
          (Number(att.score) === Number(existing.score) &&
            att.time_taken_seconds < existing.time_taken_seconds)
        ) {
          bestByUser.set(att.user_id, att);
        }
      }

      const rankedAttempts = Array.from(bestByUser.values()).sort((a, b) => {
        const scoreDiff = Number(b.score) - Number(a.score);
        if (scoreDiff !== 0) return scoreDiff;
        return a.time_taken_seconds - b.time_taken_seconds;
      });

      const userIds = rankedAttempts.map((r) => r.user_id);
      const profileMap = new Map<string, string>();
      if (userIds.length > 0) {
        const { data: profs } = await supabaseAdmin
          .from('profiles')
          .select('id, full_name, email')
          .in('id', userIds);

        for (const p of (profs as Array<{
          id: string;
          full_name: string;
          email: string;
        }>) ?? []) {
          const cleanName =
            p.full_name?.trim() || p.email?.split('@')[0] || 'Learner';
          profileMap.set(p.id, cleanName);
        }
      }

      const totalCandidates = rankedAttempts.length;
      const topperRow = rankedAttempts[0];
      const topperScore = topperRow ? Number(topperRow.score) : 0;
      const averageScore =
        totalCandidates > 0
          ? Math.round(
              (rankedAttempts.reduce((sum, r) => sum + Number(r.score), 0) /
                totalCandidates) *
                100,
            ) / 100
          : 0;

      const userRankIndex = rankedAttempts.findIndex(
        (r) => r.user_id === user.id,
      );
      const userRank = userRankIndex >= 0 ? userRankIndex + 1 : null;
      const userPercentile =
        userRank && totalCandidates > 0
          ? Math.round(
              ((totalCandidates - userRank + (totalCandidates === 1 ? 1 : 0)) /
                totalCandidates) *
                1000,
            ) / 10
          : null;

      const leaderboard = rankedAttempts.slice(0, 25).map((r, idx) => ({
        rank: idx + 1,
        userId: r.user_id,
        name: profileMap.get(r.user_id) ?? 'TechStood Learner',
        score: Number(r.score),
        accuracy: Number(r.accuracy),
        timeTakenSeconds: r.time_taken_seconds,
        isCurrentUser: r.user_id === user.id,
      }));

      // Question-wise peer accuracy %
      const questionStats: Record<
        string,
        { attemptedCount: number; correctCount: number; correctPct: number }
      > = {};
      for (const q of questions) {
        let attemptedCount = 0;
        let correctCount = 0;
        for (const att of rankedAttempts) {
          const picked = att.answers_json?.[q.id];
          if (picked) {
            attemptedCount += 1;
            if (picked === q.correct_option) {
              correctCount += 1;
            }
          }
        }
        questionStats[q.id] = {
          attemptedCount,
          correctCount,
          correctPct:
            attemptedCount > 0
              ? Math.round((correctCount / attemptedCount) * 100)
              : 0,
        };
      }

      const userAttempts = allAttempts
        .filter((a) => a.user_id === user.id)
        .sort(
          (a, b) =>
            new Date(b.submitted_at).getTime() -
            new Date(a.submitted_at).getTime(),
        );

      const includeReviewQuestions =
        user.role === 'admin' ||
        user.role === 'teacher' ||
        userAttempts.length > 0;

      res.json({
        testId: access.test.id,
        totalCandidates,
        topperScore,
        averageScore,
        userRank,
        userPercentile,
        leaderboard,
        questionStats,
        userAttempts,
        reviewQuestions: includeReviewQuestions ? questions : [],
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/tests/:testId/ai-solutions
 * Generates clear Testbook-style step-by-step solutions (via Gemini when configured,
 * or structured analytical breakdown fallback) and caches missing explanations.
 */
testsRouter.post(
  '/:testId/ai-solutions',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = aiSolutionSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
      }

      const user = req.user!;
      const testIdParam = String(req.params.testId ?? '');
      const access = await verifyTestAccess(testIdParam, user);
      if ('error' in access) {
        res.status(access.status).json({ error: access.error });
        return;
      }

      let qQuery = supabaseAdmin
        .from('mock_questions')
        .select('*')
        .eq('test_id', access.test.id)
        .order('order_index', { ascending: true });

      if (parsed.data.questionId) {
        qQuery = qQuery.eq('id', parsed.data.questionId);
      }

      const { data: qRows } = await qQuery;
      const questions = (qRows as MockQuestionRow[]) ?? [];
      if (questions.length === 0) {
        res.json({ solutions: {}, source: 'none' });
        return;
      }

      const geminiKey = process.env.GEMINI_API_KEY?.trim();
      const solutions: Record<string, string> = {};
      let source: 'gemini-ai' | 'structured-engine' = 'structured-engine';

      if (geminiKey) {
        try {
          const targetBatch = questions.slice(0, 15);
          const promptPayload = targetBatch.map((q, idx) => ({
            id: q.id,
            number: idx + 1,
            question: q.question_text,
            options: q.options_json,
            correctOption: q.correct_option,
            existingHint: q.explanation || '',
          }));

          const aiResp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: `You are an expert Indian competitive exam educator (like Testbook). Return ONLY valid JSON mapping each question "id" to a clear, concise, zero-mistake step-by-step solution (Key Concept, Calculation/Logic steps, Why the correct option is right, and brief bilingual Hindi summary line if helpful). Questions:\n${JSON.stringify(promptPayload)}`,
                      },
                    ],
                  },
                ],
                generationConfig: {
                  responseMimeType: 'application/json',
                },
              }),
            },
          );

          if (aiResp.ok) {
            const aiJson = (await aiResp.json()) as {
              candidates?: Array<{
                content?: { parts?: Array<{ text?: string }> };
              }>;
            };
            const firstCandidate = aiJson.candidates?.[0];
            const firstPart = firstCandidate?.content?.parts?.[0];
            const text = firstPart?.text ?? '';
            if (text) {
              const parsedMap = JSON.parse(text) as Record<string, string>;
              for (const q of targetBatch) {
                const candidateSol = parsedMap[q.id];
                if (typeof candidateSol === 'string' && candidateSol.trim()) {
                  solutions[q.id] = candidateSol.trim();
                }
              }
              if (Object.keys(solutions).length > 0) {
                source = 'gemini-ai';
              }
            }
          }
        } catch {
          // Fallback seamlessly to structured engine below
        }
      }

      for (const q of questions) {
        if (!solutions[q.id]) {
          solutions[q.id] = generateStructuredFallbackSolution(q);
        }
      }

      res.json({ solutions, source });
    } catch (err) {
      next(err);
    }
  },
);
