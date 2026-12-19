import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Award,
  BarChart3,
  Bookmark,
  CheckCircle2,
  CheckSquare,
  Clock,
  Globe,
  Grid,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trophy,
  X,
  XCircle,
} from 'lucide-react-native';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import { api } from '@/lib/api';
import { awardRewardPoints } from '@/lib/rewardsClient';
import { supabase } from '@/lib/supabase';
import { extractTestMetadata, getTestCategoryMeta } from '@/lib/testConfig';
import {
  parseMockQuestion,
  type ExamLanguage,
  type ParsedMockQuestion,
} from '@/lib/testbookHelper';
import { useAuthStore } from '@/store/useAuthStore';
import type { MockAttempt, MockQuestion, MockTest } from '@/types';

type ExamPhase = 'instructions' | 'exam' | 'scorecard';
type ScorecardTab = 'analysis' | 'solutions' | 'leaderboard' | 'attempts';
type SolutionFilter = 'all' | 'correct' | 'wrong' | 'skipped' | 'marked';
type AttemptMode = 'full' | 'wrong_skipped';

interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  score: number;
  accuracy: number;
  timeTakenSeconds: number;
  isCurrentUser: boolean;
}

interface TestAnalyticsResponse {
  testId: string;
  totalCandidates: number;
  topperScore: number;
  averageScore: number;
  userRank: number | null;
  userPercentile: number | null;
  leaderboard: LeaderboardEntry[];
  questionStats: Record<
    string,
    { attemptedCount: number; correctCount: number; correctPct: number }
  >;
  userAttempts: MockAttempt[];
  reviewQuestions?: MockQuestion[];
}

const formatTimer = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export default function MockTestExamScreen() {
  const { testId } = useLocalSearchParams<{ testId: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const profile = useAuthStore((s) => s.profile);

  const [test, setTest] = useState<MockTest | null>(null);
  const [allQuestions, setAllQuestions] = useState<ParsedMockQuestion[]>([]);
  const [examQuestions, setExamQuestions] = useState<ParsedMockQuestion[]>([]);
  const [latestAttempt, setLatestAttempt] = useState<MockAttempt | null>(null);
  const [analytics, setAnalytics] = useState<TestAnalyticsResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  // Stage 1: Testbook Instructions & Language & Declaration
  const [phase, setPhase] = useState<ExamPhase>('instructions');
  const [language, setLanguage] = useState<ExamLanguage>('en');
  const [declarationChecked, setDeclarationChecked] = useState(false);
  const [attemptMode, setAttemptMode] = useState<AttemptMode>('full');

  // Stage 2: CBT Exam State
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedSection, setSelectedSection] = useState<string>('All');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [visitedIds, setVisitedIds] = useState<Set<string>>(new Set());
  const [markedReview, setMarkedReview] = useState<Set<string>>(new Set());
  const [questionTimes, setQuestionTimes] = useState<Record<string, number>>(
    {},
  );
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [timeTakenSeconds, setTimeTakenSeconds] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Stage 3: Scorecard, Leaderboard & AI Solutions
  const [scorecardTab, setScorecardTab] = useState<ScorecardTab>('analysis');
  const [solutionFilter, setSolutionFilter] = useState<SolutionFilter>('all');
  const [aiSolutions, setAiSolutions] = useState<Record<string, string>>({});
  const [aiSourceLabel, setAiSourceLabel] = useState<string | null>(null);
  const [loadingAiSolutions, setLoadingAiSolutions] = useState(false);

  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const questionTimesRef = useRef(questionTimes);
  questionTimesRef.current = questionTimes;

  const fetchAnalytics = useCallback(async (id: string) => {
    try {
      const res = await api.get<TestAnalyticsResponse>(
        `/api/tests/${id}/analytics`,
      );
      setAnalytics(res);
      if (Array.isArray(res.reviewQuestions) && res.reviewQuestions.length > 0) {
        const parsedReview = res.reviewQuestions.map(parseMockQuestion);
        setAllQuestions(parsedReview);
        setExamQuestions((prev) =>
          prev.some((q) => !q.correctOption) ? parsedReview : prev,
        );
      }
    } catch {
      // ignore if backend unavailable offline
    }
  }, []);

  const loadTest = useCallback(async () => {
    if (!testId) return;
    setLoading(true);
    try {
      try {
        const examRes = await api.get<{
          test: MockTest;
          questions: MockQuestion[];
          latestAttempt: MockAttempt | null;
        }>(`/api/tests/${testId}/exam`);

        const parsedQuestions = (examRes.questions ?? []).map(parseMockQuestion);
        setTest(examRes.test ?? null);
        setAllQuestions(parsedQuestions);
        setExamQuestions(parsedQuestions);
        setLatestAttempt(examRes.latestAttempt ?? null);
        if (examRes.test?.id) {
          void fetchAnalytics(examRes.test.id);
        }
        return;
      } catch {
        // Fallback only for teacher/admin preview if backend temporarily unreachable
      }

      const [{ data: testRow }, { data: questionRows }, attemptRes] =
        await Promise.all([
          supabase
            .from('mock_tests')
            .select('*')
            .eq('id', testId)
            .single<MockTest>(),
          supabase
            .from('mock_questions')
            .select('*')
            .eq('test_id', testId)
            .order('order_index', { ascending: true }),
          profile?.id
            ? supabase
                .from('mock_attempts')
                .select('*')
                .eq('test_id', testId)
                .eq('user_id', profile.id)
                .order('submitted_at', { ascending: false })
                .limit(1)
                .maybeSingle<MockAttempt>()
            : Promise.resolve({ data: null }),
        ]);

      const parsedQuestions = ((questionRows as MockQuestion[]) ?? []).map(
        parseMockQuestion,
      );
      setTest(testRow ?? null);
      setAllQuestions(parsedQuestions);
      setExamQuestions(parsedQuestions);
      setLatestAttempt(attemptRes.data ?? null);
      if (testRow?.id) {
        void fetchAnalytics(testRow.id);
      }
    } finally {
      setLoading(false);
    }
  }, [fetchAnalytics, profile?.id, testId]);

  useEffect(() => {
    void loadTest();
  }, [loadTest]);

  const sectionsList = useMemo(() => {
    const seen: string[] = [];
    for (const q of examQuestions) {
      if (!seen.includes(q.sectionName)) {
        seen.push(q.sectionName);
      }
    }
    return seen;
  }, [examQuestions]);

  const computeAndSubmit = useCallback(
    async (
      finalAnswers: Record<string, string>,
      elapsedSecs: number,
      targetQuestions: ParsedMockQuestion[],
    ) => {
      if (!test || !profile?.id || submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      setSubmitModalOpen(false);

      try {
        const submitRes = await api.post<{
          attempt: MockAttempt;
          gradedQuestions: MockQuestion[];
        }>(`/api/tests/${test.id}/submit`, {
          answers: finalAnswers,
          timeTakenSeconds: elapsedSecs,
          questionIds: targetQuestions.map((q) => q.id),
        });

        const parsedGraded = (submitRes.gradedQuestions ?? []).map(
          parseMockQuestion,
        );
        if (parsedGraded.length > 0) {
          setAllQuestions(parsedGraded);
          const subsetIds = new Set(targetQuestions.map((q) => q.id));
          setExamQuestions(parsedGraded.filter((q) => subsetIds.has(q.id)));
        }

        setLatestAttempt(submitRes.attempt);
        setTimeTakenSeconds(elapsedSecs);
        setScorecardTab('analysis');
        setPhase('scorecard');
        await fetchAnalytics(test.id);
        void awardRewardPoints(
          'test_complete',
          test.id,
          `Completed test: ${test.title}`,
        );
      } catch (err) {
        Alert.alert(
          'Submit Error',
          err instanceof Error ? err.message : 'Unable to submit mock test.',
        );
        submittedRef.current = false;
      } finally {
        setSubmitting(false);
      }
    },
    [fetchAnalytics, profile?.id, test],
  );

  // Live countdown timer + per-question time tracker
  useEffect(() => {
    if (phase !== 'exam' || !test || isPaused) return;
    const totalAllowed = test.duration_minutes * 60;
    const currentQ = examQuestions[currentIdx];

    const interval = setInterval(() => {
      if (currentQ?.id) {
        setQuestionTimes((prev) => ({
          ...prev,
          [currentQ.id]: (prev[currentQ.id] ?? 0) + 1,
        }));
      }

      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          void computeAndSubmit(
            answersRef.current,
            totalAllowed,
            examQuestions,
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [computeAndSubmit, currentIdx, examQuestions, isPaused, phase, test]);

  const startExamSession = (mode: AttemptMode) => {
    if (!test || allQuestions.length === 0) {
      Alert.alert(
        'No Questions',
        'This mock test has no questions added yet.',
      );
      return;
    }

    let pool = allQuestions;
    if (mode === 'wrong_skipped' && latestAttempt?.answers_json) {
      const prevAnswers = latestAttempt.answers_json;
      const filtered = allQuestions.filter((q) => {
        const picked = prevAnswers[q.id];
        return !picked || picked !== q.correctOption;
      });
      if (filtered.length === 0) {
        Alert.alert(
          '100% Score Achieved!',
          'You answered every question correctly on your last attempt. Starting a full reattempt instead.',
        );
        pool = allQuestions;
        mode = 'full';
      } else {
        pool = filtered;
      }
    }

    submittedRef.current = false;
    setAttemptMode(mode);
    setExamQuestions(pool);
    setAnswers({});
    setQuestionTimes({});
    setMarkedReview(new Set());
    setVisitedIds(pool[0] ? new Set([pool[0].id]) : new Set());
    setSelectedSection('All');
    setCurrentIdx(0);
    setIsPaused(false);
    const proportionalSecs =
      mode === 'wrong_skipped'
        ? Math.max(
            60,
            Math.round(
              (test.duration_minutes * 60 * pool.length) /
                Math.max(1, allQuestions.length),
            ),
          )
        : test.duration_minutes * 60;
    setRemainingSeconds(proportionalSecs);
    setPhase('exam');
  };

  const navigateToQuestion = (idx: number) => {
    if (idx < 0 || idx >= examQuestions.length) return;
    const q = examQuestions[idx];
    if (q) {
      setVisitedIds((prev) => new Set(prev).add(q.id));
    }
    setCurrentIdx(idx);
    setPaletteOpen(false);
  };

  const handleGenerateAiSolutions = async (questionId?: string) => {
    if (!test) return;
    setLoadingAiSolutions(true);
    try {
      const res = await api.post<{
        solutions: Record<string, string>;
        source: string;
      }>(`/api/tests/${test.id}/ai-solutions`, questionId ? { questionId } : {});
      setAiSolutions((prev) => ({ ...prev, ...res.solutions }));
      setAiSourceLabel(
        res.source === 'gemini-ai'
          ? 'Gemini AI Official Solution'
          : 'TechStood Step-by-Step Solution Engine',
      );
    } catch (err) {
      Alert.alert(
        'Solution Error',
        err instanceof Error
          ? err.message
          : 'Unable to generate detailed solutions right now.',
      );
    } finally {
      setLoadingAiSolutions(false);
    }
  };

  const getQuestionState = (qId: string) => {
    const answered = Boolean(answers[qId]);
    const marked = markedReview.has(qId);
    const visited = visitedIds.has(qId);
    if (answered && marked) return 'answered_marked' as const;
    if (marked) return 'marked' as const;
    if (answered) return 'answered' as const;
    if (visited) return 'not_answered' as const;
    return 'not_visited' as const;
  };

  const examCounts = useMemo(() => {
    let answered = 0;
    let marked = 0;
    let answeredMarked = 0;
    let notAnswered = 0;
    let notVisited = 0;
    for (const q of examQuestions) {
      const st = getQuestionState(q.id);
      if (st === 'answered') answered += 1;
      else if (st === 'marked') marked += 1;
      else if (st === 'answered_marked') answeredMarked += 1;
      else if (st === 'not_answered') notAnswered += 1;
      else notVisited += 1;
    }
    return { answered, marked, answeredMarked, notAnswered, notVisited };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, examQuestions, markedReview, visitedIds]);

  const scorecardBreakdown = useMemo(() => {
    const targetQuestions =
      examQuestions.length > 0 ? examQuestions : allQuestions;
    const activeAnswers = latestAttempt?.answers_json ?? answers;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;

    const sectionStats: Record<
      string,
      { total: number; correct: number; wrong: number; skipped: number; score: number }
    > = {};
    const pos = Number(test?.positive_marks ?? 4);
    const neg = Number(test?.negative_marks ?? 1);

    for (const q of targetQuestions) {
      const sec = q.sectionName || 'General';
      if (!sectionStats[sec]) {
        sectionStats[sec] = {
          total: 0,
          correct: 0,
          wrong: 0,
          skipped: 0,
          score: 0,
        };
      }
      sectionStats[sec].total += 1;

      const picked = activeAnswers[q.id];
      if (!picked) {
        skipped += 1;
        sectionStats[sec].skipped += 1;
      } else if (picked === q.correctOption) {
        correct += 1;
        sectionStats[sec].correct += 1;
        sectionStats[sec].score += pos;
      } else {
        wrong += 1;
        sectionStats[sec].wrong += 1;
        sectionStats[sec].score -= neg;
      }
    }

    const maxScore = targetQuestions.length * pos;
    return {
      correct,
      wrong,
      skipped,
      maxScore,
      activeAnswers,
      sectionStats,
      targetQuestions,
    };
  }, [
    allQuestions,
    answers,
    examQuestions,
    latestAttempt?.answers_json,
    test?.negative_marks,
    test?.positive_marks,
  ]);

  if (loading) {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-brand-paper">
        <ActivityIndicator size="large" color="#D9232D" />
      </ScreenSafeArea>
    );
  }

  if (!test) {
    return (
      <ScreenSafeArea className="flex-1 items-center justify-center bg-brand-paper p-6">
        <Text className="text-lg font-extrabold text-brand-ink">
          Mock Test Not Found
        </Text>
        <Pressable
          onPress={() => router.back()}
          className="mt-4 rounded-xl bg-brand-crimson px-5 py-3"
        >
          <Text className="text-xs font-extrabold text-white">Go Back</Text>
        </Pressable>
      </ScreenSafeArea>
    );
  }

  // --------------------------------------------------------------------------
  // STAGE 1: OFFICIAL TESTBOOK GENERAL INSTRUCTIONS & DECLARATION
  // --------------------------------------------------------------------------
  if (phase === 'instructions') {
    const testMeta = extractTestMetadata(test);
    const catMeta = getTestCategoryMeta(testMeta.category);
    const sectionsSummary = allQuestions.reduce<Record<string, number>>(
      (acc, q) => {
        acc[q.sectionName] = (acc[q.sectionName] ?? 0) + 1;
        return acc;
      },
      {},
    );

    return (
      <ScreenSafeArea
        className="flex-1 bg-brand-paper"
        edges={['top', 'bottom']}
      >
        <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3">
          <View className="flex-1 flex-row items-center gap-3 pr-2">
            <Pressable
              onPress={() => router.back()}
              className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
            >
              <ArrowLeft color="#0F172A" size={18} />
            </Pressable>
            <View className="flex-1">
              <Text className="text-[10px] font-extrabold uppercase tracking-wider text-brand-crimson">
                TechStood Official CBT Series • {catMeta.label}
              </Text>
              <Text
                numberOfLines={1}
                className="text-sm font-extrabold text-brand-ink"
              >
                {test.title}
              </Text>
            </View>
          </View>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        >
          <View className="mx-auto w-full max-w-4xl">
            {/* Hero Pattern Summary */}
            <View className="rounded-3xl bg-brand-indigo p-5 shadow-sm">
              <View className="mb-1.5 flex-row flex-wrap items-center gap-1.5">
                <Text className="text-[10px] font-extrabold uppercase tracking-wider text-brand-saffron">
                  General Exam Instructions • {catMeta.label}
                </Text>
              </View>
              <Text className="mt-1 text-xl font-extrabold text-white">
                {test.title}
              </Text>
              {testMeta.cleanDescription ? (
                <Text className="mt-1.5 text-xs leading-5 text-slate-300">
                  {testMeta.cleanDescription}
                </Text>
              ) : null}
              {testMeta.subjects.length > 0 ? (
                <Text className="mt-1.5 text-[11px] font-bold text-amber-300">
                  Subjects: {testMeta.subjects.join(' • ')}
                </Text>
              ) : null}

              <View className="mt-4 flex-row flex-wrap gap-2">
                <View className="min-w-[90px] flex-1 rounded-2xl bg-white/10 p-3">
                  <Text className="text-[10px] font-bold uppercase text-slate-300">
                    Questions
                  </Text>
                  <Text className="mt-1 text-lg font-extrabold text-white">
                    {allQuestions.length}
                  </Text>
                </View>
                <View className="min-w-[90px] flex-1 rounded-2xl bg-white/10 p-3">
                  <Text className="text-[10px] font-bold uppercase text-slate-300">
                    Max Marks
                  </Text>
                  <Text className="mt-1 text-lg font-extrabold text-white">
                    {allQuestions.length * Number(test.positive_marks)}
                  </Text>
                </View>
                <View className="min-w-[90px] flex-1 rounded-2xl bg-white/10 p-3">
                  <Text className="text-[10px] font-bold uppercase text-slate-300">
                    Duration
                  </Text>
                  <Text className="mt-1 text-lg font-extrabold text-white">
                    {test.duration_minutes} mins
                  </Text>
                </View>
                <View className="min-w-[90px] flex-1 rounded-2xl bg-white/10 p-3">
                  <Text className="text-[10px] font-bold uppercase text-slate-300">
                    Marking
                  </Text>
                  <Text className="mt-1 text-sm font-extrabold text-emerald-300">
                    +{test.positive_marks} / -{test.negative_marks}
                  </Text>
                </View>
              </View>
            </View>

            {/* Section Distribution */}
            {Object.keys(sectionsSummary).length > 0 ? (
              <View className="mt-4 rounded-2xl border border-brand-border bg-white p-4">
                <Text className="text-sm font-extrabold text-brand-ink">
                  Test Sections
                </Text>
                <View className="mt-2.5 flex-row flex-wrap gap-2">
                  {Object.entries(sectionsSummary).map(([secName, count]) => (
                    <View
                      key={secName}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                    >
                      <Text className="text-xs font-extrabold text-brand-ink">
                        {secName}
                      </Text>
                      <Text className="text-[10px] font-semibold text-slate-500">
                        {count} Qs • {count * Number(test.positive_marks)} Marks
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Official Testbook Color-Coded Symbols Legend */}
            <View className="mt-4 rounded-2xl border border-brand-border bg-white p-4">
              <Text className="text-sm font-extrabold text-brand-ink">
                Question Palette Symbols
              </Text>
              <View className="mt-3 gap-2.5">
                {[
                  {
                    color: 'bg-slate-200 border border-slate-300',
                    text: 'You have not visited the question yet.',
                    label: '1',
                    labelDark: true,
                  },
                  {
                    color: 'bg-brand-crimson',
                    text: 'You have NOT answered the question.',
                    label: '2',
                  },
                  {
                    color: 'bg-brand-success',
                    text: 'You have answered the question.',
                    label: '3',
                  },
                  {
                    color: 'bg-purple-600 rounded-full',
                    text: 'You have NOT answered the question, but marked it for review.',
                    label: '4',
                  },
                  {
                    color: 'bg-purple-600 rounded-full border-2 border-emerald-400',
                    text: 'Answered and Marked for Review (will be evaluated).',
                    label: '5',
                  },
                ].map((item) => (
                  <View
                    key={item.label}
                    className="flex-row items-center gap-3"
                  >
                    <View
                      className={`h-7 w-7 items-center justify-center rounded-lg ${item.color}`}
                    >
                      <Text
                        className={`text-xs font-extrabold ${
                          item.labelDark ? 'text-brand-ink' : 'text-white'
                        }`}
                      >
                        {item.label}
                      </Text>
                    </View>
                    <Text className="flex-1 text-xs leading-4 text-slate-700">
                      {item.text}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Rules + Language Selector + Mandatory Declaration */}
            <View className="mt-4 rounded-2xl border border-brand-border bg-white p-4">
              <Text className="text-sm font-extrabold text-brand-ink">
                Important Exam Guidelines
              </Text>
              <Text className="mt-2 text-xs leading-5 text-brand-muted">
                1. The clock is set at the server and counts down automatically.
                The exam submits automatically when time reaches 00:00.
                {'\n'}2. To select an option, tap it; tap Clear to deselect.
                {'\n'}3. Tap Save & Next to record your response and advance.
                {'\n'}4. Every correct answer awards +{test.positive_marks}{' '}
                marks; every wrong answer deducts {test.negative_marks} marks.
              </Text>

              <View className="mt-4 border-t border-slate-100 pt-4">
                <View className="flex-row items-center gap-1.5">
                  <Globe color="#0F172A" size={14} />
                  <Text className="text-xs font-extrabold uppercase text-brand-ink">
                    Choose Default Exam Language
                  </Text>
                </View>
                <View className="mt-2.5 flex-row gap-2">
                  {(
                    [
                      ['en', 'English'],
                      ['hi', 'हिन्दी (Hindi)'],
                      ['both', 'Bilingual (EN + HI)'],
                    ] as const
                  ).map(([langId, langLabel]) => {
                    const active = language === langId;
                    return (
                      <Pressable
                        key={langId}
                        onPress={() => setLanguage(langId)}
                        className={`flex-1 items-center rounded-xl border py-2.5 ${
                          active
                            ? 'border-brand-crimson bg-red-50'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <Text
                          className={`text-xs font-extrabold ${
                            active ? 'text-brand-crimson' : 'text-brand-ink'
                          }`}
                        >
                          {langLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Pressable
                onPress={() => setDeclarationChecked((v) => !v)}
                className="mt-4 flex-row items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
              >
                {declarationChecked ? (
                  <CheckSquare color="#059669" size={20} />
                ) : (
                  <Square color="#64748B" size={20} />
                )}
                <Text className="flex-1 text-xs font-semibold leading-4 text-slate-700">
                  I have read and understood all the instructions. I agree to
                  attempt this test honestly without unfair means.
                </Text>
              </Pressable>
            </View>

            {/* Previous Attempt Card with Scorecard & Reattempt Options */}
            {latestAttempt ? (
              <View className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-3">
                    <Text className="text-[10px] font-extrabold uppercase text-emerald-800">
                      Previous Attempt Recorded
                    </Text>
                    <Text className="mt-1 text-base font-extrabold text-brand-ink">
                      Score: {latestAttempt.score} ({latestAttempt.accuracy}%
                      Accuracy)
                    </Text>
                    {analytics?.userRank ? (
                      <Text className="mt-0.5 text-xs font-bold text-emerald-800">
                        Rank #{analytics.userRank} of {analytics.totalCandidates}{' '}
                        • {analytics.userPercentile}%ile
                      </Text>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => {
                      setAnswers(latestAttempt.answers_json ?? {});
                      setTimeTakenSeconds(latestAttempt.time_taken_seconds);
                      setScorecardTab('analysis');
                      setPhase('scorecard');
                    }}
                    className="rounded-xl bg-brand-success px-3.5 py-2.5"
                  >
                    <Text className="text-xs font-extrabold text-white">
                      View Analysis
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <View className="mt-5 gap-2.5 sm:flex-row">
              <Pressable
                disabled={!declarationChecked}
                onPress={() => startExamSession('full')}
                className={`flex-1 flex-row items-center justify-center gap-2 rounded-2xl py-4 ${
                  declarationChecked ? 'bg-brand-crimson' : 'bg-slate-300'
                }`}
              >
                <Play color="#FFFFFF" size={18} />
                <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
                  {latestAttempt ? 'Reattempt Full Test' : 'I Am Ready To Begin'}
                </Text>
              </Pressable>

              {latestAttempt ? (
                <Pressable
                  disabled={!declarationChecked}
                  onPress={() => startExamSession('wrong_skipped')}
                  className={`flex-1 flex-row items-center justify-center gap-2 rounded-2xl py-4 ${
                    declarationChecked ? 'bg-brand-indigo' : 'bg-slate-300'
                  }`}
                >
                  <RotateCcw color="#FFFFFF" size={16} />
                  <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                    Reattempt Wrong & Skipped
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </ScrollView>
      </ScreenSafeArea>
    );
  }

  // --------------------------------------------------------------------------
  // STAGE 3: OFFICIAL TESTBOOK SCORECARD, ANALYTICS, LEADERBOARD & SOLUTIONS
  // --------------------------------------------------------------------------
  if (phase === 'scorecard') {
    const finalScore = latestAttempt?.score ?? 0;
    const finalAccuracy = latestAttempt?.accuracy ?? 0;
    const totalSecs = latestAttempt?.time_taken_seconds ?? timeTakenSeconds;

    const filteredSolutionQuestions = scorecardBreakdown.targetQuestions.filter(
      (q) => {
        const picked = scorecardBreakdown.activeAnswers[q.id];
        const isCorrect = picked === q.correctOption;
        const isSkipped = !picked;
        if (solutionFilter === 'correct') return isCorrect;
        if (solutionFilter === 'wrong') return !isSkipped && !isCorrect;
        if (solutionFilter === 'skipped') return isSkipped;
        if (solutionFilter === 'marked') return markedReview.has(q.id);
        return true;
      },
    );

    return (
      <ScreenSafeArea
        className="flex-1 bg-brand-paper"
        edges={['top', 'bottom']}
      >
        <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3">
          <View className="flex-1 flex-row items-center gap-3 pr-2">
            <Pressable
              onPress={() => router.back()}
              className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
            >
              <ArrowLeft color="#0F172A" size={18} />
            </Pressable>
            <View className="flex-1">
              <Text
                numberOfLines={1}
                className="text-base font-extrabold text-brand-ink"
              >
                Official Result & Solutions
              </Text>
              <Text
                numberOfLines={1}
                className="text-[11px] font-semibold text-brand-muted"
              >
                {test.title}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={() => startExamSession('wrong_skipped')}
            className="flex-row items-center gap-1 rounded-xl bg-brand-indigo px-3 py-2"
          >
            <RotateCcw color="#FFFFFF" size={13} />
            <Text className="text-xs font-extrabold text-white">Reattempt</Text>
          </Pressable>
        </View>

        {/* Testbook 4 Analysis Tabs */}
        <View className="border-b border-brand-border bg-white px-3 py-2">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {(
              [
                ['analysis', 'Analysis'],
                ['solutions', `Solutions (${scorecardBreakdown.targetQuestions.length})`],
                ['leaderboard', 'Leaderboard'],
                ['attempts', `Attempts (${analytics?.userAttempts?.length ?? 1})`],
              ] as const
            ).map(([tId, tLabel]) => {
              const active = scorecardTab === tId;
              return (
                <Pressable
                  key={tId}
                  onPress={() => setScorecardTab(tId)}
                  className={`rounded-full px-4 py-1.5 ${
                    active
                      ? 'bg-brand-crimson'
                      : 'border border-slate-200 bg-slate-50'
                  }`}
                >
                  <Text
                    className={`text-xs font-extrabold ${
                      active ? 'text-white' : 'text-slate-700'
                    }`}
                  >
                    {tLabel}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        >
          <View className="mx-auto w-full max-w-4xl">
            {scorecardTab === 'analysis' ? (
              <>
                {/* Hero Score + Rank + Percentile */}
                <View className="rounded-3xl bg-brand-indigo p-5 shadow-sm">
                  <View className="flex-row items-center justify-between">
                    <View>
                      <Text className="text-[10px] font-extrabold uppercase text-brand-saffron">
                        Your Score
                      </Text>
                      <Text className="mt-1 text-3xl font-extrabold text-white">
                        {finalScore}{' '}
                        <Text className="text-base font-bold text-slate-300">
                          / {scorecardBreakdown.maxScore}
                        </Text>
                      </Text>
                    </View>
                    <View className="h-14 w-14 items-center justify-center rounded-2xl bg-white/10">
                      <Award color="#F59E0B" size={28} />
                    </View>
                  </View>

                  <View className="mt-4 flex-row flex-wrap gap-2">
                    <View className="min-w-[85px] flex-1 rounded-2xl bg-white/10 p-3">
                      <Text className="text-[10px] font-bold uppercase text-slate-300">
                        Rank
                      </Text>
                      <Text className="mt-1 text-base font-extrabold text-brand-saffron">
                        {analytics?.userRank
                          ? `#${analytics.userRank} / ${analytics.totalCandidates}`
                          : '—'}
                      </Text>
                    </View>
                    <View className="min-w-[85px] flex-1 rounded-2xl bg-white/10 p-3">
                      <Text className="text-[10px] font-bold uppercase text-slate-300">
                        Percentile
                      </Text>
                      <Text className="mt-1 text-base font-extrabold text-emerald-300">
                        {analytics?.userPercentile !== null &&
                        analytics?.userPercentile !== undefined
                          ? `${analytics.userPercentile}%`
                          : '—'}
                      </Text>
                    </View>
                    <View className="min-w-[85px] flex-1 rounded-2xl bg-white/10 p-3">
                      <Text className="text-[10px] font-bold uppercase text-slate-300">
                        Accuracy
                      </Text>
                      <Text className="mt-1 text-base font-extrabold text-white">
                        {finalAccuracy}%
                      </Text>
                    </View>
                    <View className="min-w-[85px] flex-1 rounded-2xl bg-white/10 p-3">
                      <Text className="text-[10px] font-bold uppercase text-slate-300">
                        Time Taken
                      </Text>
                      <Text className="mt-1 text-base font-extrabold text-white">
                        {formatTimer(totalSecs)}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Correct / Wrong / Skipped */}
                <View className="mt-4 flex-row gap-2.5">
                  <View className="flex-1 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5">
                    <Text className="text-[10px] font-extrabold uppercase text-emerald-700">
                      Correct
                    </Text>
                    <Text className="mt-1 text-xl font-extrabold text-brand-success">
                      {scorecardBreakdown.correct}
                    </Text>
                  </View>
                  <View className="flex-1 rounded-2xl border border-red-200 bg-red-50 p-3.5">
                    <Text className="text-[10px] font-extrabold uppercase text-red-700">
                      Wrong
                    </Text>
                    <Text className="mt-1 text-xl font-extrabold text-brand-crimson">
                      {scorecardBreakdown.wrong}
                    </Text>
                  </View>
                  <View className="flex-1 rounded-2xl border border-brand-border bg-white p-3.5">
                    <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                      Skipped
                    </Text>
                    <Text className="mt-1 text-xl font-extrabold text-brand-ink">
                      {scorecardBreakdown.skipped}
                    </Text>
                  </View>
                </View>

                {/* Topper vs Average Benchmark */}
                {analytics ? (
                  <View className="mt-4 rounded-2xl border border-brand-border bg-white p-4">
                    <View className="mb-3 flex-row items-center gap-1.5">
                      <BarChart3 color="#D9232D" size={16} />
                      <Text className="text-sm font-extrabold text-brand-ink">
                        Comparison vs Topper & Average
                      </Text>
                    </View>
                    <View className="gap-2.5">
                      {[
                        {
                          label: 'You',
                          val: finalScore,
                          bar: 'bg-brand-crimson',
                        },
                        {
                          label: 'Average Candidate',
                          val: analytics.averageScore,
                          bar: 'bg-amber-500',
                        },
                        {
                          label: 'Topper',
                          val: analytics.topperScore,
                          bar: 'bg-brand-success',
                        },
                      ].map((row) => {
                        const pct =
                          scorecardBreakdown.maxScore > 0
                            ? Math.max(
                                4,
                                Math.min(
                                  100,
                                  Math.round(
                                    (Math.max(0, row.val) /
                                      scorecardBreakdown.maxScore) *
                                      100,
                                  ),
                                ),
                              )
                            : 0;
                        return (
                          <View key={row.label}>
                            <View className="flex-row items-center justify-between">
                              <Text className="text-xs font-bold text-slate-700">
                                {row.label}
                              </Text>
                              <Text className="text-xs font-extrabold text-brand-ink">
                                {row.val} / {scorecardBreakdown.maxScore}
                              </Text>
                            </View>
                            <View className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <View
                                style={{ width: `${pct}%` }}
                                className={`h-full rounded-full ${row.bar}`}
                              />
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {/* Section-wise Breakdown */}
                <View className="mt-4 rounded-2xl border border-brand-border bg-white p-4">
                  <Text className="mb-3 text-sm font-extrabold text-brand-ink">
                    Section-wise Performance
                  </Text>
                  {Object.entries(scorecardBreakdown.sectionStats).map(
                    ([secName, st]) => {
                      const att = st.correct + st.wrong;
                      const acc =
                        att > 0 ? Math.round((st.correct / att) * 100) : 0;
                      return (
                        <View
                          key={secName}
                          className="mb-2.5 flex-row items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3"
                        >
                          <View className="flex-1 pr-2">
                            <Text className="text-xs font-extrabold text-brand-ink">
                              {secName} ({st.total} Qs)
                            </Text>
                            <Text className="mt-0.5 text-[11px] text-slate-500">
                              ✓ {st.correct} • ✗ {st.wrong} • Skip {st.skipped}
                            </Text>
                          </View>
                          <View className="items-end">
                            <Text className="text-xs font-extrabold text-brand-crimson">
                              {Math.round(st.score * 100) / 100} marks
                            </Text>
                            <Text className="text-[10px] font-bold text-emerald-700">
                              {acc}% Accuracy
                            </Text>
                          </View>
                        </View>
                      );
                    },
                  )}
                </View>

                {/* Reattempt Modes */}
                <View className="mt-5 flex-row gap-2.5">
                  <Pressable
                    onPress={() => startExamSession('full')}
                    className="flex-1 items-center rounded-2xl bg-brand-crimson py-3.5"
                  >
                    <Text className="text-xs font-extrabold uppercase text-white">
                      Reattempt Full Test
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => startExamSession('wrong_skipped')}
                    className="flex-1 items-center rounded-2xl bg-brand-indigo py-3.5"
                  >
                    <Text className="text-xs font-extrabold uppercase text-white">
                      Reattempt Wrong & Skipped
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : null}

            {scorecardTab === 'solutions' ? (
              <>
                <View className="mb-3 flex-row flex-wrap items-center justify-between gap-2">
                  <View className="flex-row flex-wrap gap-1.5">
                    {(
                      [
                        ['all', 'All'],
                        ['correct', 'Correct'],
                        ['wrong', 'Wrong'],
                        ['skipped', 'Skipped'],
                        ['marked', 'Marked'],
                      ] as const
                    ).map(([fId, fLabel]) => (
                      <Pressable
                        key={fId}
                        onPress={() => setSolutionFilter(fId)}
                        className={`rounded-full px-3 py-1 ${
                          solutionFilter === fId
                            ? 'bg-brand-indigo'
                            : 'border border-slate-200 bg-white'
                        }`}
                      >
                        <Text
                          className={`text-[11px] font-extrabold ${
                            solutionFilter === fId
                              ? 'text-white'
                              : 'text-slate-700'
                          }`}
                        >
                          {fLabel}
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  <Pressable
                    disabled={loadingAiSolutions}
                    onPress={() => void handleGenerateAiSolutions()}
                    className="flex-row items-center gap-1.5 rounded-xl bg-amber-100 px-3 py-2"
                  >
                    {loadingAiSolutions ? (
                      <ActivityIndicator size="small" color="#B45309" />
                    ) : (
                      <Sparkles color="#B45309" size={14} />
                    )}
                    <Text className="text-[11px] font-extrabold text-amber-900">
                      Generate AI Detailed Solutions
                    </Text>
                  </Pressable>
                </View>

                {aiSourceLabel ? (
                  <Text className="mb-2.5 text-[11px] font-bold text-emerald-700">
                    Powered by: {aiSourceLabel}
                  </Text>
                ) : null}

                {filteredSolutionQuestions.map((q, idx) => {
                  const picked = scorecardBreakdown.activeAnswers[q.id];
                  const isCorrect = picked === q.correctOption;
                  const isSkipped = !picked;
                  const qStat = analytics?.questionStats?.[q.id];
                  const spent = questionTimes[q.id];
                  const detailedText =
                    aiSolutions[q.id] || q.explanationEn || '';

                  return (
                    <View
                      key={q.id}
                      className="mb-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                    >
                      <View className="flex-row flex-wrap items-center justify-between gap-2">
                        <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                          Q{q.orderIndex || idx + 1} • {q.sectionName}
                          {spent ? ` • ${formatTimer(spent)}` : ''}
                        </Text>
                        <View className="flex-row items-center gap-2">
                          {qStat && qStat.attemptedCount > 0 ? (
                            <Text className="text-[10px] font-bold text-slate-500">
                              {qStat.correctPct}% got right
                            </Text>
                          ) : null}
                          <View
                            className={`flex-row items-center gap-1 rounded-full px-2.5 py-0.5 ${
                              isSkipped
                                ? 'bg-slate-100'
                                : isCorrect
                                  ? 'bg-emerald-50'
                                  : 'bg-red-50'
                            }`}
                          >
                            {isSkipped ? (
                              <HelpCircle color="#64748B" size={11} />
                            ) : isCorrect ? (
                              <CheckCircle2 color="#059669" size={11} />
                            ) : (
                              <XCircle color="#D9232D" size={11} />
                            )}
                            <Text
                              className={`text-[10px] font-extrabold uppercase ${
                                isSkipped
                                  ? 'text-slate-600'
                                  : isCorrect
                                    ? 'text-brand-success'
                                    : 'text-brand-crimson'
                              }`}
                            >
                              {isSkipped
                                ? 'Skipped (0)'
                                : isCorrect
                                  ? `Correct (+${test.positive_marks})`
                                  : `Wrong (-${test.negative_marks})`}
                            </Text>
                          </View>
                        </View>
                      </View>

                      <Text className="mt-2 text-sm font-extrabold leading-5 text-brand-ink">
                        {q.questionEn}
                      </Text>
                      {q.questionHi ? (
                        <Text className="mt-1 text-xs font-semibold leading-5 text-slate-600">
                          {q.questionHi}
                        </Text>
                      ) : null}

                      <View className="mt-3 gap-1.5">
                        {q.options.map((opt) => {
                          const isRightOpt = opt.id === q.correctOption;
                          const isPickedOpt = opt.id === picked;
                          return (
                            <View
                              key={opt.id}
                              className={`flex-row items-center justify-between rounded-xl border px-3 py-2 ${
                                isRightOpt
                                  ? 'border-emerald-300 bg-emerald-50'
                                  : isPickedOpt
                                    ? 'border-red-300 bg-red-50'
                                    : 'border-slate-100 bg-slate-50'
                              }`}
                            >
                              <Text className="flex-1 text-xs font-semibold text-brand-ink">
                                {opt.id}. {opt.label}
                                {opt.labelHi ? ` (${opt.labelHi})` : ''}
                              </Text>
                              {isRightOpt ? (
                                <Text className="text-[10px] font-extrabold text-brand-success">
                                  Correct Answer
                                </Text>
                              ) : isPickedOpt ? (
                                <Text className="text-[10px] font-extrabold text-brand-crimson">
                                  Your Pick
                                </Text>
                              ) : null}
                            </View>
                          );
                        })}
                      </View>

                      <View className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                        <View className="flex-row items-center justify-between">
                          <Text className="text-[10px] font-extrabold uppercase text-amber-800">
                            Detailed Solution
                          </Text>
                          {!aiSolutions[q.id] ? (
                            <Pressable
                              onPress={() => void handleGenerateAiSolutions(q.id)}
                            >
                              <Text className="text-[10px] font-extrabold text-brand-crimson">
                                + Expand AI Step-by-Step
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                        {q.keyConcept ? (
                          <Text className="mt-1 text-[11px] font-extrabold text-brand-indigo">
                            Key Concept: {q.keyConcept}
                          </Text>
                        ) : null}
                        <Text className="mt-1 text-xs leading-5 text-brand-ink">
                          {detailedText ||
                            `Correct option is (${q.correctOption}). Tap "Expand AI Step-by-Step" for a detailed breakdown.`}
                        </Text>
                        {q.explanationHi ? (
                          <Text className="mt-1.5 border-t border-amber-200/80 pt-1.5 text-xs leading-5 text-slate-700">
                            व्याख्या: {q.explanationHi}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </>
            ) : null}

            {scorecardTab === 'leaderboard' ? (
              <View className="rounded-2xl border border-brand-border bg-white p-4">
                <View className="mb-3 flex-row items-center justify-between">
                  <View className="flex-row items-center gap-2">
                    <Trophy color="#F59E0B" size={18} />
                    <Text className="text-base font-extrabold text-brand-ink">
                      Official Test Leaderboard
                    </Text>
                  </View>
                  <Text className="text-xs font-bold text-slate-500">
                    {analytics?.totalCandidates ?? 0} Candidates
                  </Text>
                </View>

                {!analytics || analytics.leaderboard.length === 0 ? (
                  <Text className="py-6 text-center text-xs text-slate-500">
                    Submit your test while online to view live ranks and
                    percentiles.
                  </Text>
                ) : (
                  analytics.leaderboard.map((entry) => (
                    <View
                      key={entry.userId}
                      className={`mb-2 flex-row items-center justify-between rounded-2xl border p-3 ${
                        entry.isCurrentUser
                          ? 'border-brand-crimson bg-red-50/70'
                          : 'border-slate-100 bg-slate-50'
                      }`}
                    >
                      <View className="flex-1 flex-row items-center gap-3 pr-2">
                        <View
                          className={`h-8 w-8 items-center justify-center rounded-full ${
                            entry.rank === 1
                              ? 'bg-amber-400'
                              : entry.rank === 2
                                ? 'bg-slate-300'
                                : entry.rank === 3
                                  ? 'bg-amber-700'
                                  : 'bg-slate-200'
                          }`}
                        >
                          <Text
                            className={`text-xs font-extrabold ${
                              entry.rank <= 3 && entry.rank !== 2
                                ? 'text-white'
                                : 'text-brand-ink'
                            }`}
                          >
                            #{entry.rank}
                          </Text>
                        </View>
                        <View className="flex-1">
                          <Text
                            numberOfLines={1}
                            className="text-xs font-extrabold text-brand-ink"
                          >
                            {entry.name} {entry.isCurrentUser ? '(You)' : ''}
                          </Text>
                          <Text className="text-[10px] font-semibold text-slate-500">
                            {entry.accuracy}% Accuracy •{' '}
                            {formatTimer(entry.timeTakenSeconds)}
                          </Text>
                        </View>
                      </View>
                      <Text className="text-sm font-extrabold text-brand-crimson">
                        {entry.score}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            ) : null}

            {scorecardTab === 'attempts' ? (
              <View className="rounded-2xl border border-brand-border bg-white p-4">
                <Text className="mb-3 text-base font-extrabold text-brand-ink">
                  Your Attempt History
                </Text>
                {(analytics?.userAttempts ?? (latestAttempt ? [latestAttempt] : [])).map(
                  (att, idx) => (
                    <Pressable
                      key={att.id}
                      onPress={() => {
                        setLatestAttempt(att);
                        setAnswers(att.answers_json ?? {});
                        setTimeTakenSeconds(att.time_taken_seconds);
                        setScorecardTab('analysis');
                      }}
                      className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
                    >
                      <View>
                        <Text className="text-xs font-extrabold text-brand-ink">
                          Attempt #{(analytics?.userAttempts?.length ?? 1) - idx}
                        </Text>
                        <Text className="mt-0.5 text-[11px] text-slate-500">
                          {new Date(att.submitted_at).toLocaleString()} •{' '}
                          {formatTimer(att.time_taken_seconds)}
                        </Text>
                      </View>
                      <View className="items-end">
                        <Text className="text-sm font-extrabold text-brand-crimson">
                          Score: {att.score}
                        </Text>
                        <Text className="text-[10px] font-bold text-emerald-700">
                          {att.accuracy}% Accuracy
                        </Text>
                      </View>
                    </Pressable>
                  ),
                )}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </ScreenSafeArea>
    );
  }

  // --------------------------------------------------------------------------
  // STAGE 2: OFFICIAL TESTBOOK CBT EXAM INTERFACE
  // --------------------------------------------------------------------------
  const currentQ = examQuestions[currentIdx];
  const currentAnswer = currentQ ? answers[currentQ.id] : undefined;
  const isMarked = currentQ ? markedReview.has(currentQ.id) : false;

  const palettePanelContent = (
    <View>
      <View className="mb-3 flex-row flex-wrap gap-2">
        <View className="flex-row items-center gap-1">
          <View className="h-3 w-3 rounded bg-brand-success" />
          <Text className="text-[10px] font-bold text-slate-600">
            Answered ({examCounts.answered})
          </Text>
        </View>
        <View className="flex-row items-center gap-1">
          <View className="h-3 w-3 rounded bg-purple-600" />
          <Text className="text-[10px] font-bold text-slate-600">
            Marked ({examCounts.marked + examCounts.answeredMarked})
          </Text>
        </View>
        <View className="flex-row items-center gap-1">
          <View className="h-3 w-3 rounded bg-brand-crimson" />
          <Text className="text-[10px] font-bold text-slate-600">
            Not Ans ({examCounts.notAnswered})
          </Text>
        </View>
        <View className="flex-row items-center gap-1">
          <View className="h-3 w-3 rounded bg-slate-200" />
          <Text className="text-[10px] font-bold text-slate-600">
            Unvisited ({examCounts.notVisited})
          </Text>
        </View>
      </View>

      <View className="flex-row flex-wrap gap-2">
        {examQuestions.map((q, idx) => {
          if (selectedSection !== 'All' && q.sectionName !== selectedSection) {
            return null;
          }
          const st = getQuestionState(q.id);
          const active = idx === currentIdx;
          const bgClass =
            st === 'answered_marked'
              ? 'bg-purple-600 rounded-full border-2 border-emerald-400'
              : st === 'marked'
                ? 'bg-purple-600 rounded-full'
                : st === 'answered'
                  ? 'bg-brand-success rounded-xl'
                  : st === 'not_answered'
                    ? 'bg-brand-crimson rounded-xl'
                    : 'bg-slate-200 rounded-xl';

          return (
            <Pressable
              key={q.id}
              onPress={() => navigateToQuestion(idx)}
              className={`h-10 w-10 items-center justify-center ${bgClass} ${
                active ? 'border-2 border-brand-ink' : ''
              }`}
            >
              <Text
                className={`text-xs font-extrabold ${
                  st === 'not_visited' ? 'text-brand-ink' : 'text-white'
                }`}
              >
                {idx + 1}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <ScreenSafeArea
      className="flex-1 bg-brand-paper"
      edges={['top', 'bottom']}
    >
      {/* Official CBT Sticky Header */}
      <View className="flex-row items-center justify-between border-b border-brand-border bg-brand-indigo px-4 py-3">
        <View className="flex-1 pr-2">
          <Text
            numberOfLines={1}
            className="text-xs font-extrabold text-white"
          >
            {test.title}
            {attemptMode === 'wrong_skipped' ? ' (Reattempt)' : ''}
          </Text>
          <Text className="text-[10px] font-semibold text-slate-300">
            Q {currentIdx + 1} of {examQuestions.length} •{' '}
            {currentQ?.sectionName ?? 'General'}
          </Text>
        </View>

        <View className="flex-row items-center gap-1.5">
          {/* Language Cycle */}
          <Pressable
            onPress={() =>
              setLanguage((l) =>
                l === 'en' ? 'hi' : l === 'hi' ? 'both' : 'en',
              )
            }
            className="rounded-xl bg-white/15 px-2.5 py-1.5"
          >
            <Text className="text-[11px] font-extrabold text-white">
              {language === 'en' ? 'EN' : language === 'hi' ? 'HI' : 'EN+HI'}
            </Text>
          </Pressable>

          {/* Timer */}
          <View
            className={`flex-row items-center gap-1 rounded-xl px-2.5 py-1.5 ${
              remainingSeconds <= 60
                ? 'bg-brand-crimson'
                : remainingSeconds <= 300
                  ? 'bg-amber-600'
                  : 'bg-white/15'
            }`}
          >
            <Clock color="#FFFFFF" size={13} />
            <Text className="text-xs font-extrabold text-white">
              {formatTimer(remainingSeconds)}
            </Text>
          </View>

          <Pressable
            onPress={() => setIsPaused((p) => !p)}
            className="h-8 w-8 items-center justify-center rounded-xl bg-white/15"
          >
            {isPaused ? (
              <Play color="#34D399" size={14} />
            ) : (
              <Pause color="#FFFFFF" size={14} />
            )}
          </Pressable>

          {!isDesktop ? (
            <Pressable
              onPress={() => setPaletteOpen(true)}
              className="h-8 w-8 items-center justify-center rounded-xl bg-white/15"
            >
              <Grid color="#FFFFFF" size={15} />
            </Pressable>
          ) : null}

          <Pressable
            disabled={submitting}
            onPress={() => setSubmitModalOpen(true)}
            className="rounded-xl bg-brand-saffron px-3 py-1.5"
          >
            <Text className="text-xs font-extrabold text-brand-ink">
              Submit
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Section Filter Tabs */}
      {sectionsList.length > 1 ? (
        <View className="border-b border-slate-200 bg-white px-3 py-2">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}
          >
            {['All', ...sectionsList].map((sec) => {
              const active = selectedSection === sec;
              return (
                <Pressable
                  key={sec}
                  onPress={() => {
                    setSelectedSection(sec);
                    if (sec !== 'All') {
                      const firstIdx = examQuestions.findIndex(
                        (q) => q.sectionName === sec,
                      );
                      if (firstIdx >= 0) navigateToQuestion(firstIdx);
                    }
                  }}
                  className={`rounded-full px-3 py-1 ${
                    active ? 'bg-brand-crimson' : 'bg-slate-100'
                  }`}
                >
                  <Text
                    className={`text-[11px] font-extrabold ${
                      active ? 'text-white' : 'text-slate-700'
                    }`}
                  >
                    {sec}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {/* Main Split Workspace (Desktop has side Question Palette just like Testbook) */}
      <View className="flex-1 flex-row">
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        >
          {isPaused ? (
            <View className="items-center rounded-3xl border border-amber-300 bg-amber-50 p-8">
              <Pause color="#B45309" size={32} />
              <Text className="mt-3 text-base font-extrabold text-brand-ink">
                Test Paused
              </Text>
              <Text className="mt-1 text-center text-xs text-slate-600">
                Timer is paused. Resume when ready to continue.
              </Text>
              <Pressable
                onPress={() => setIsPaused(false)}
                className="mt-4 rounded-xl bg-brand-crimson px-5 py-2.5"
              >
                <Text className="text-xs font-extrabold uppercase text-white">
                  Resume Test
                </Text>
              </Pressable>
            </View>
          ) : currentQ ? (
            <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
              <View className="flex-row flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <Text className="text-[11px] font-extrabold uppercase text-brand-crimson">
                  Question {currentIdx + 1} • {currentQ.sectionName}
                </Text>
                <View className="flex-row items-center gap-2">
                  <Text className="text-[11px] font-bold text-slate-500">
                    Time: {formatTimer(questionTimes[currentQ.id] ?? 0)}
                  </Text>
                  <Text className="text-[11px] font-extrabold text-emerald-700">
                    +{test.positive_marks} / -{test.negative_marks}
                  </Text>
                </View>
              </View>

              {(language === 'en' || language === 'both' || !currentQ.questionHi) ? (
                <Text className="mt-3.5 text-base font-extrabold leading-6 text-brand-ink">
                  {currentQ.questionEn}
                </Text>
              ) : null}

              {(language === 'hi' || language === 'both') &&
              currentQ.questionHi ? (
                <Text className="mt-2 text-[15px] font-bold leading-6 text-slate-700">
                  {currentQ.questionHi}
                </Text>
              ) : null}

              {language === 'hi' && !currentQ.questionHi ? (
                <Text className="mt-1 text-[10px] italic text-slate-400">
                  (Hindi translation not added for this question; showing English)
                </Text>
              ) : null}

              <View className="mt-5 gap-2.5">
                {currentQ.options.map((opt) => {
                  const selected = currentAnswer === opt.id;
                  const optDisplay =
                    language === 'hi' && opt.labelHi
                      ? opt.labelHi
                      : language === 'both' && opt.labelHi
                        ? `${opt.label}\n${opt.labelHi}`
                        : opt.label;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() =>
                        setAnswers((prev) => ({
                          ...prev,
                          [currentQ.id]: opt.id,
                        }))
                      }
                      className={`flex-row items-center gap-3 rounded-2xl border p-4 ${
                        selected
                          ? 'border-brand-crimson bg-red-50'
                          : 'border-brand-border bg-slate-50'
                      }`}
                    >
                      <View
                        className={`h-7 w-7 items-center justify-center rounded-full ${
                          selected ? 'bg-brand-crimson' : 'bg-white'
                        }`}
                      >
                        <Text
                          className={`text-xs font-extrabold ${
                            selected ? 'text-white' : 'text-brand-ink'
                          }`}
                        >
                          {opt.id}
                        </Text>
                      </View>
                      <Text className="flex-1 text-sm font-semibold text-brand-ink">
                        {optDisplay}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View className="mt-5 flex-row gap-2.5 border-t border-slate-100 pt-4">
                <Pressable
                  onPress={() => {
                    setMarkedReview((prev) => {
                      const next = new Set(prev);
                      if (next.has(currentQ.id)) next.delete(currentQ.id);
                      else next.add(currentQ.id);
                      return next;
                    });
                    if (currentIdx < examQuestions.length - 1) {
                      navigateToQuestion(currentIdx + 1);
                    }
                  }}
                  className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 ${
                    isMarked ? 'bg-purple-100' : 'bg-slate-100'
                  }`}
                >
                  <Bookmark
                    color={isMarked ? '#7C3AED' : '#475569'}
                    size={14}
                  />
                  <Text
                    className={`text-xs font-extrabold ${
                      isMarked ? 'text-purple-800' : 'text-brand-ink'
                    }`}
                  >
                    {isMarked ? 'Marked ✓' : 'Mark Review & Next'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() =>
                    setAnswers((prev) => {
                      const copy = { ...prev };
                      delete copy[currentQ.id];
                      return copy;
                    })
                  }
                  className="rounded-xl bg-slate-100 px-4 py-2.5"
                >
                  <Text className="text-xs font-extrabold text-brand-muted">
                    Clear
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </ScrollView>

        {isDesktop ? (
          <View className="w-80 border-l border-slate-200 bg-white p-4">
            <Text className="mb-3 text-sm font-extrabold text-brand-ink">
              Question Palette
            </Text>
            <ScrollView className="flex-1">{palettePanelContent}</ScrollView>
            <Pressable
              disabled={submitting}
              onPress={() => setSubmitModalOpen(true)}
              className="mt-4 items-center rounded-2xl bg-brand-success py-3.5"
            >
              <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                Submit Test
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Bottom Prev / Save & Next Bar */}
      <View className="flex-row items-center gap-3 border-t border-brand-border bg-white px-4 py-3">
        <Pressable
          disabled={currentIdx === 0}
          onPress={() => navigateToQuestion(currentIdx - 1)}
          className={`flex-1 items-center rounded-xl py-3 ${
            currentIdx === 0 ? 'bg-slate-100' : 'bg-slate-200'
          }`}
        >
          <Text className="text-xs font-extrabold text-brand-ink">
            Previous
          </Text>
        </Pressable>

        {currentIdx < examQuestions.length - 1 ? (
          <Pressable
            onPress={() => navigateToQuestion(currentIdx + 1)}
            className="flex-[1.5] items-center rounded-xl bg-brand-crimson py-3"
          >
            <Text className="text-xs font-extrabold uppercase text-white">
              Save & Next
            </Text>
          </Pressable>
        ) : (
          <Pressable
            disabled={submitting}
            onPress={() => setSubmitModalOpen(true)}
            className="flex-[1.5] items-center rounded-xl bg-brand-success py-3"
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text className="text-xs font-extrabold uppercase text-white">
                Finish & Submit
              </Text>
            )}
          </Pressable>
        )}
      </View>

      {/* Mobile Palette Modal */}
      <Modal
        visible={paletteOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPaletteOpen(false)}
      >
        <View className="flex-1 justify-end bg-black/55">
          <View className="max-h-[75%] rounded-t-3xl bg-white p-5">
            <View className="mb-3 flex-row items-center justify-between border-b border-brand-border pb-3">
              <Text className="text-base font-extrabold text-brand-ink">
                Question Palette
              </Text>
              <Pressable
                onPress={() => setPaletteOpen(false)}
                className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
              >
                <X color="#0F172A" size={16} />
              </Pressable>
            </View>
            <ScrollView>{palettePanelContent}</ScrollView>
          </View>
        </View>
      </Modal>

      {/* Official Pre-Submit Exam Summary Modal */}
      <Modal
        visible={submitModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSubmitModalOpen(false)}
      >
        <View className="flex-1 items-center justify-center bg-slate-950/60 px-5">
          <View className="w-full max-w-md rounded-3xl bg-white p-6">
            <Text className="text-lg font-extrabold text-brand-ink">
              Submit Mock Test?
            </Text>
            <Text className="mt-1 text-xs text-slate-500">
              Review your exam summary before final submission.
            </Text>

            <View className="mt-4 gap-2 rounded-2xl bg-slate-50 p-4">
              <View className="flex-row justify-between">
                <Text className="text-xs font-bold text-slate-600">
                  Answered
                </Text>
                <Text className="text-xs font-extrabold text-brand-success">
                  {examCounts.answered}
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-xs font-bold text-slate-600">
                  Answered & Marked (Evaluated)
                </Text>
                <Text className="text-xs font-extrabold text-purple-700">
                  {examCounts.answeredMarked}
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-xs font-bold text-slate-600">
                  Marked Only
                </Text>
                <Text className="text-xs font-extrabold text-amber-700">
                  {examCounts.marked}
                </Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-xs font-bold text-slate-600">
                  Not Answered / Unvisited
                </Text>
                <Text className="text-xs font-extrabold text-brand-crimson">
                  {examCounts.notAnswered + examCounts.notVisited}
                </Text>
              </View>
            </View>

            <View className="mt-5 flex-row gap-2.5">
              <Pressable
                onPress={() => setSubmitModalOpen(false)}
                className="flex-1 items-center rounded-xl bg-slate-100 py-3"
              >
                <Text className="text-xs font-extrabold text-brand-ink">
                  Resume Test
                </Text>
              </Pressable>
              <Pressable
                disabled={submitting}
                onPress={() => {
                  const totalAllowed = test.duration_minutes * 60;
                  const elapsed = Math.max(
                    1,
                    totalAllowed - remainingSeconds,
                  );
                  void computeAndSubmit(answers, elapsed, examQuestions);
                }}
                className="flex-1 items-center rounded-xl bg-brand-crimson py-3"
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-xs font-extrabold uppercase text-white">
                    Confirm Submit
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenSafeArea>
  );
}
