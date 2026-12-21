import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Modal,
  PanResponder,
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
  clearTestDraft,
  getTestDraft,
  saveTestDraft,
} from '@/lib/testDrafts';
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

const formatClockTimer = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export default function MockTestExamScreen() {
  const { testId, mode: initialModeParam } = useLocalSearchParams<{
    testId: string;
    mode?: string;
  }>();
  const router = useRouter();
  const appliedInitialModeRef = useRef(false);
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
  const [pauseModalOpen, setPauseModalOpen] = useState(false);
  const [timeTakenSeconds, setTimeTakenSeconds] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Stage 3: Scorecard, Leaderboard, Compare Chart & Testbook Solutions Detail Viewer
  const [scorecardTab, setScorecardTab] = useState<ScorecardTab>('analysis');
  const [compareMetric, setCompareMetric] = useState<
    'score' | 'accuracy' | 'attempt' | 'correct' | 'incorrect' | 'time'
  >('score');
  const [solutionFilter, setSolutionFilter] = useState<SolutionFilter>('all');
  const [activeSolutionIdx, setActiveSolutionIdx] = useState<number | null>(
    null,
  );
  const [solutionReattemptMode, setSolutionReattemptMode] = useState(false);
  const [solutionReattemptPicks, setSolutionReattemptPicks] = useState<
    Record<string, string>
  >({});
  const [solutionRevealedIds, setSolutionRevealedIds] = useState<Set<string>>(
    new Set(),
  );
  const [aiSolutions, setAiSolutions] = useState<Record<string, string>>({});
  const [aiSourceLabel, setAiSourceLabel] = useState<string | null>(null);
  const [loadingAiSolutions, setLoadingAiSolutions] = useState(false);

  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const questionTimesRef = useRef(questionTimes);
  questionTimesRef.current = questionTimes;
  const examQuestionsRef = useRef(examQuestions);
  examQuestionsRef.current = examQuestions;
  const navStateRef = useRef({
    idx: 0,
    total: 0,
    isPaused: false,
    phase: 'instructions' as ExamPhase,
  });
  navStateRef.current = {
    idx: currentIdx,
    total: examQuestions.length,
    isPaused,
    phase,
  };

  const swipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) => {
        if (navStateRef.current.phase !== 'exam' || navStateRef.current.isPaused) {
          return false;
        }
        return (
          Math.abs(gesture.dx) > 22 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6
        );
      },
      onPanResponderRelease: (_evt, gesture) => {
        const { idx, total } = navStateRef.current;
        if (gesture.dx < -55 && idx < total - 1) {
          const nextIdx = idx + 1;
          setCurrentIdx(nextIdx);
          const q = examQuestionsRef.current[nextIdx];
          if (q) {
            setVisitedIds((prev) => new Set(prev).add(q.id));
          }
        } else if (gesture.dx > 55 && idx > 0) {
          const prevIdx = idx - 1;
          setCurrentIdx(prevIdx);
          const q = examQuestionsRef.current[prevIdx];
          if (q) {
            setVisitedIds((prev) => new Set(prev).add(q.id));
          }
        }
      },
    }),
  ).current;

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
        void clearTestDraft(profile?.id, test.id);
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

  useEffect(() => {
    if (loading || !test || allQuestions.length === 0 || appliedInitialModeRef.current) {
      return;
    }
    if (initialModeParam === 'resume') {
      appliedInitialModeRef.current = true;
      void (async () => {
        const draft = await getTestDraft(profile?.id, test.id);
        if (draft && draft.remainingSeconds > 0) {
          submittedRef.current = false;
          setAttemptMode('full');
          setExamQuestions(allQuestions);
          setAnswers(draft.answers ?? {});
          setQuestionTimes(draft.questionTimes ?? {});
          setMarkedReview(new Set(draft.markedReview ?? []));
          setVisitedIds(new Set(draft.visitedIds ?? (allQuestions[0] ? [allQuestions[0].id] : [])));
          setLanguage(draft.language ?? 'en');
          setCurrentIdx(Math.min(draft.currentIdx ?? 0, Math.max(0, allQuestions.length - 1)));
          setRemainingSeconds(draft.remainingSeconds);
          setIsPaused(false);
          setPhase('exam');
        } else {
          startExamSession('full');
        }
      })();
    } else if (initialModeParam === 'reattempt') {
      appliedInitialModeRef.current = true;
      startExamSession('full');
    } else if (initialModeParam === 'analysis' && latestAttempt) {
      appliedInitialModeRef.current = true;
      setScorecardTab('analysis');
      setPhase('scorecard');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allQuestions.length, initialModeParam, latestAttempt, loading, test]);

  // Persist active exam progress so Pause/Exit & Resume never lose answers or time
  const persistDraftNow = useCallback(async () => {
    if (!test || phase !== 'exam' || submitting || submittedRef.current) return;
    if (remainingSeconds <= 0) return;
    await saveTestDraft(profile?.id, {
      testId: test.id,
      courseId: test.course_id,
      title: test.title,
      currentIdx,
      answers,
      markedReview: Array.from(markedReview),
      visitedIds: Array.from(visitedIds),
      questionTimes,
      remainingSeconds,
      language,
      updatedAt: new Date().toISOString(),
    });
  }, [
    answers,
    currentIdx,
    language,
    markedReview,
    phase,
    profile?.id,
    questionTimes,
    remainingSeconds,
    submitting,
    test,
    visitedIds,
  ]);

  useEffect(() => {
    if (phase !== 'exam' || submitting || submittedRef.current) return;
    const handle = setTimeout(() => {
      void persistDraftNow();
    }, 1200);
    return () => clearTimeout(handle);
  }, [answers, currentIdx, isPaused, language, markedReview, persistDraftNow, phase, submitting]);

  // Intercept Android hardware back button during active exam to show exact pause prompt
  useEffect(() => {
    if (phase !== 'exam') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (paletteOpen) {
        setPaletteOpen(false);
        return true;
      }
      if (submitModalOpen) {
        setSubmitModalOpen(false);
        return true;
      }
      setIsPaused(true);
      setPauseModalOpen(true);
      return true;
    });
    return () => sub.remove();
  }, [paletteOpen, phase, submitModalOpen]);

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
              (() => {
                const totalQs = Math.max(1, scorecardBreakdown.targetQuestions.length);
                const attemptedQs =
                  scorecardBreakdown.correct + scorecardBreakdown.wrong;
                const compareData = (() => {
                  if (compareMetric === 'score') {
                    return {
                      label: 'Marks',
                      max: Math.max(1, scorecardBreakdown.maxScore),
                      you: Math.max(0, finalScore),
                      topper: Math.max(0, analytics?.topperScore ?? finalScore),
                      avg: Math.max(0, analytics?.averageScore ?? finalScore),
                    };
                  }
                  if (compareMetric === 'accuracy') {
                    return {
                      label: '%',
                      max: 100,
                      you: Math.round(finalAccuracy),
                      topper: 95,
                      avg: Math.round(Math.min(82, Math.max(40, finalAccuracy * 0.8))),
                    };
                  }
                  if (compareMetric === 'attempt') {
                    return {
                      label: 'Qs',
                      max: totalQs,
                      you: attemptedQs,
                      topper: totalQs,
                      avg: Math.max(1, Math.round(totalQs * 0.7)),
                    };
                  }
                  if (compareMetric === 'correct') {
                    return {
                      label: 'Qs',
                      max: totalQs,
                      you: scorecardBreakdown.correct,
                      topper: Math.max(scorecardBreakdown.correct, Math.ceil(totalQs * 0.9)),
                      avg: Math.max(1, Math.round(totalQs * 0.5)),
                    };
                  }
                  if (compareMetric === 'incorrect') {
                    return {
                      label: 'Qs',
                      max: totalQs,
                      you: scorecardBreakdown.wrong,
                      topper: 1,
                      avg: Math.max(1, Math.round(totalQs * 0.25)),
                    };
                  }
                  return {
                    label: 'sec',
                    max: Math.max(60, test.duration_minutes * 60),
                    you: totalSecs,
                    topper: Math.max(30, Math.round(totalSecs * 0.85)),
                    avg: Math.max(45, Math.round(totalSecs * 1.1)),
                  };
                })();

                return (
                  <View className="gap-4">
                    {/* Top Reattempt Test Banner */}
                    <Pressable
                      onPress={() => startExamSession('full')}
                      className="flex-row items-center justify-between rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3.5"
                    >
                      <View className="flex-1 pr-2">
                        <Text className="text-sm font-extrabold text-brand-indigo">
                          Reattempt Test
                        </Text>
                        <Text className="text-[11px] font-medium text-indigo-700">
                          Fresh full timer attempt to beat your best score
                        </Text>
                      </View>
                      <View className="rounded-full bg-brand-indigo px-3 py-1.5">
                        <Text className="text-[11px] font-extrabold text-white">
                          Start →
                        </Text>
                      </View>
                    </Pressable>

                    {/* QUICK SUMMARY (Testbook Layout, TechStood Light Theme) */}
                    <View className="overflow-hidden rounded-3xl border border-brand-border bg-white shadow-sm">
                      <View className="flex-row items-center justify-between border-b border-slate-100 px-4 py-3">
                        <Text className="text-xs font-extrabold uppercase tracking-wider text-brand-ink">
                          Quick Summary
                        </Text>
                        <Text className="text-[11px] font-bold text-brand-crimson">
                          {test.duration_minutes} mins • +{test.positive_marks} / -{test.negative_marks}
                        </Text>
                      </View>

                      <View className="divide-y divide-slate-100">
                        <View className="flex-row items-center justify-between border-b border-slate-100 px-4 py-3.5">
                          <Text className="text-xs font-bold text-slate-600">
                            Rank
                          </Text>
                          <Text className="text-base font-extrabold text-brand-ink">
                            {analytics?.userRank
                              ? `${analytics.userRank} / ${analytics.totalCandidates}`
                              : '1 / 1'}
                          </Text>
                        </View>

                        <View className="border-b border-slate-100 px-4 py-3.5">
                          <View className="flex-row items-center justify-between">
                            <View className="flex-row items-center gap-2">
                              <Text className="text-xs font-bold text-slate-600">
                                Score
                              </Text>
                              <View className="rounded-full bg-emerald-50 px-2 py-0.5">
                                <Text className="text-[9px] font-extrabold uppercase text-brand-success">
                                  {finalScore >= scorecardBreakdown.maxScore * 0.4
                                    ? 'Good Attempt'
                                    : 'Keep Practicing'}
                                </Text>
                              </View>
                            </View>
                            <Text className="text-base font-extrabold text-brand-crimson">
                              {finalScore}{' '}
                              <Text className="text-xs font-bold text-slate-400">
                                / {scorecardBreakdown.maxScore}
                              </Text>
                            </Text>
                          </View>
                          {analytics ? (
                            <Text className="mt-1 text-[10px] font-semibold text-slate-500">
                              Average Score: {analytics.averageScore}  |  Best Score:{' '}
                              {analytics.topperScore}
                            </Text>
                          ) : null}
                        </View>

                        <View className="flex-row items-center justify-between border-b border-slate-100 px-4 py-3.5">
                          <Text className="text-xs font-bold text-slate-600">
                            Percentile
                          </Text>
                          <Text className="text-base font-extrabold text-brand-indigo">
                            {analytics?.userPercentile !== null &&
                            analytics?.userPercentile !== undefined
                              ? `${analytics.userPercentile}%`
                              : '100%'}
                          </Text>
                        </View>

                        <View className="flex-row items-center justify-between border-b border-slate-100 px-4 py-3.5">
                          <Text className="text-xs font-bold text-slate-600">
                            Accuracy
                          </Text>
                          <Text className="text-base font-extrabold text-brand-success">
                            {finalAccuracy}%
                          </Text>
                        </View>

                        <View className="flex-row items-center justify-between border-b border-slate-100 px-4 py-3.5">
                          <Text className="text-xs font-bold text-slate-600">
                            Qs. Attempted
                          </Text>
                          <Text className="text-base font-extrabold text-brand-ink">
                            {attemptedQs} / {scorecardBreakdown.targetQuestions.length}
                          </Text>
                        </View>

                        <View className="flex-row items-center justify-between px-4 py-3.5">
                          <Text className="text-xs font-bold text-slate-600">
                            Time Taken
                          </Text>
                          <Text className="text-base font-extrabold text-brand-ink">
                            {formatTimer(totalSecs)}
                          </Text>
                        </View>
                      </View>
                    </View>

                    {/* STRENGTHS & WEAKNESSES */}
                    <View className="rounded-3xl border border-brand-border bg-white p-4 shadow-sm">
                      <Text className="mb-3 text-xs font-extrabold uppercase tracking-wider text-brand-ink">
                        Strengths & Weaknesses
                      </Text>
                      <View className="gap-2.5">
                        {Object.entries(scorecardBreakdown.sectionStats).map(
                          ([secName, st]) => {
                            const att = st.correct + st.wrong;
                            const acc =
                              att > 0 ? Math.round((st.correct / att) * 100) : 0;
                            const level =
                              acc >= 75
                                ? {
                                    label: 'Strong',
                                    bg: 'bg-emerald-50',
                                    txt: 'text-emerald-700',
                                    bar: 'bg-brand-success',
                                  }
                                : acc >= 40
                                  ? {
                                      label: 'Average',
                                      bg: 'bg-amber-50',
                                      txt: 'text-amber-700',
                                      bar: 'bg-amber-500',
                                    }
                                  : {
                                      label: 'Weak',
                                      bg: 'bg-red-50',
                                      txt: 'text-brand-crimson',
                                      bar: 'bg-brand-crimson',
                                    };
                            return (
                              <View
                                key={secName}
                                className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5"
                              >
                                <View className="flex-row items-center justify-between">
                                  <Text className="text-xs font-extrabold text-brand-ink">
                                    {secName} ({st.total} Qs)
                                  </Text>
                                  <View
                                    className={`rounded-full px-2.5 py-0.5 ${level.bg}`}
                                  >
                                    <Text
                                      className={`text-[10px] font-extrabold uppercase ${level.txt}`}
                                    >
                                      {level.label}
                                    </Text>
                                  </View>
                                </View>
                                <View className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                                  <View
                                    style={{ width: `${Math.max(4, acc)}%` }}
                                    className={`h-full rounded-full ${level.bar}`}
                                  />
                                </View>
                                <View className="mt-1.5 flex-row justify-between">
                                  <Text className="text-[10px] font-semibold text-slate-500">
                                    Correct %: {acc}%
                                  </Text>
                                  <Text className="text-[10px] font-bold text-slate-600">
                                    ✓ {st.correct} • ✗ {st.wrong} • Skip {st.skipped}
                                  </Text>
                                </View>
                              </View>
                            );
                          },
                        )}
                      </View>
                    </View>

                    {/* COMPARE BAR CHART (You vs Topper vs Average) */}
                    <View className="rounded-3xl border border-brand-border bg-white p-4 shadow-sm">
                      <Text className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-brand-ink">
                        Compare
                      </Text>
                      <View className="mb-4 flex-row flex-wrap gap-1.5">
                        {(
                          [
                            ['score', 'Score'],
                            ['accuracy', 'Accuracy'],
                            ['attempt', 'Attempt'],
                            ['correct', 'Correct'],
                            ['incorrect', 'Incorrect'],
                            ['time', 'Time'],
                          ] as const
                        ).map(([id, lbl]) => (
                          <Pressable
                            key={id}
                            onPress={() => setCompareMetric(id)}
                            className={`rounded-full px-3 py-1.5 ${
                              compareMetric === id
                                ? 'bg-brand-indigo'
                                : 'border border-slate-200 bg-slate-50'
                            }`}
                          >
                            <Text
                              className={`text-[10px] font-extrabold ${
                                compareMetric === id
                                  ? 'text-white'
                                  : 'text-slate-700'
                              }`}
                            >
                              {lbl}
                            </Text>
                          </Pressable>
                        ))}
                      </View>

                      <View className="h-44 flex-row items-end justify-around rounded-2xl bg-slate-50 px-4 pb-3 pt-6">
                        {[
                          {
                            label: 'You',
                            val: compareData.you,
                            color: 'bg-brand-crimson',
                          },
                          {
                            label: 'Topper',
                            val: compareData.topper,
                            color: 'bg-brand-success',
                          },
                          {
                            label: 'Average',
                            val: compareData.avg,
                            color: 'bg-amber-500',
                          },
                        ].map((bar) => {
                          const hPct = Math.max(
                            8,
                            Math.min(
                              100,
                              Math.round((bar.val / compareData.max) * 100),
                            ),
                          );
                          return (
                            <View key={bar.label} className="items-center">
                              <Text className="mb-1 text-[10px] font-extrabold text-brand-ink">
                                {compareMetric === 'time'
                                  ? formatTimer(bar.val)
                                  : bar.val}
                              </Text>
                              <View
                                style={{ height: Math.round((hPct / 100) * 112), width: 38 }}
                                className={`rounded-t-xl ${bar.color}`}
                              />
                              <Text className="mt-1.5 text-[11px] font-bold text-slate-600">
                                {bar.label}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </View>

                    {/* Quick Reattempt Action Buttons */}
                    <View className="flex-row gap-2.5">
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
                          Wrong & Skipped
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })()
            ) : null}

            {scorecardTab === 'solutions' ? (
              activeSolutionIdx !== null &&
              filteredSolutionQuestions[activeSolutionIdx] ? (
                /* DEDICATED PER-QUESTION SOLUTION DETAIL VIEW + REATTEMPT MODE */
                (() => {
                  const q = filteredSolutionQuestions[activeSolutionIdx]!;
                  const originalPicked =
                    scorecardBreakdown.activeAnswers[q.id];
                  const reattemptPick = solutionReattemptPicks[q.id];
                  const isRevealed =
                    !solutionReattemptMode ||
                    Boolean(reattemptPick) ||
                    solutionRevealedIds.has(q.id);
                  const displayPick = solutionReattemptMode
                    ? reattemptPick
                    : originalPicked;
                  const isRightPick = displayPick === q.correctOption;
                  const qStat = analytics?.questionStats?.[q.id];
                  const spent = questionTimes[q.id] ?? 0;
                  const detailedText =
                    aiSolutions[q.id] || q.explanationEn || '';

                  return (
                    <View className="gap-3">
                      {/* Header: Back to List + Question Number Strip */}
                      <View className="flex-row items-center justify-between">
                        <Pressable
                          onPress={() => setActiveSolutionIdx(null)}
                          className="flex-row items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5"
                        >
                          <ArrowLeft color="#0F172A" size={14} />
                          <Text className="text-xs font-extrabold text-brand-ink">
                            All Questions
                          </Text>
                        </Pressable>
                        <Text className="text-xs font-bold text-brand-muted">
                          Q {activeSolutionIdx + 1} /{' '}
                          {filteredSolutionQuestions.length}
                        </Text>
                      </View>

                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
                      >
                        {filteredSolutionQuestions.map((item, i) => {
                          const p = scorecardBreakdown.activeAnswers[item.id];
                          const statusBg = !p
                            ? 'bg-slate-200'
                            : p === item.correctOption
                              ? 'bg-brand-success'
                              : 'bg-brand-crimson';
                          const selected = i === activeSolutionIdx;
                          return (
                            <Pressable
                              key={item.id}
                              onPress={() => setActiveSolutionIdx(i)}
                              className={`h-9 w-9 items-center justify-center rounded-full ${statusBg} ${
                                selected ? 'border-2 border-brand-indigo' : ''
                              }`}
                            >
                              <Text
                                className={`text-xs font-extrabold ${
                                  !p ? 'text-slate-800' : 'text-white'
                                }`}
                              >
                                {item.orderIndex || i + 1}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>

                      {/* Question Card */}
                      <View className="rounded-3xl border border-brand-border bg-white p-4 shadow-sm">
                        <View className="mb-3 flex-row flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                          <View className="flex-row items-center gap-2">
                            <View className="rounded-full bg-brand-indigo px-2.5 py-0.5">
                              <Text className="text-[11px] font-extrabold text-white">
                                Q{q.orderIndex || activeSolutionIdx + 1}
                              </Text>
                            </View>
                            <Text className="text-[11px] font-bold text-slate-500">
                              {formatTimer(spent)}
                            </Text>
                          </View>
                          <View className="flex-row items-center gap-1.5">
                            <View className="rounded-full bg-emerald-50 px-2 py-0.5">
                              <Text className="text-[10px] font-extrabold text-brand-success">
                                +{test.positive_marks}
                              </Text>
                            </View>
                            <View className="rounded-full bg-red-50 px-2 py-0.5">
                              <Text className="text-[10px] font-extrabold text-brand-crimson">
                                -{test.negative_marks}
                              </Text>
                            </View>
                          </View>
                        </View>

                        <Text className="text-sm font-extrabold leading-6 text-brand-ink">
                          {q.questionEn}
                        </Text>
                        {q.questionHi ? (
                          <Text className="mt-1.5 text-xs font-semibold leading-5 text-slate-600">
                            {q.questionHi}
                          </Text>
                        ) : null}

                        {/* Options */}
                        <View className="mt-4 gap-2">
                          {q.options.map((opt) => {
                            const isRightOpt = opt.id === q.correctOption;
                            const isPickedOpt = opt.id === displayPick;
                            let boxCls = 'border-slate-200 bg-slate-50';
                            if (isRevealed) {
                              if (isRightOpt) {
                                boxCls = 'border-emerald-400 bg-emerald-50';
                              } else if (isPickedOpt) {
                                boxCls = 'border-red-400 bg-red-50';
                              }
                            }
                            return (
                              <Pressable
                                key={opt.id}
                                disabled={!solutionReattemptMode || isRevealed}
                                onPress={() =>
                                  setSolutionReattemptPicks((prev) => ({
                                    ...prev,
                                    [q.id]: opt.id,
                                  }))
                                }
                                className={`flex-row items-center justify-between rounded-2xl border px-3.5 py-3 ${boxCls}`}
                              >
                                <Text className="flex-1 text-xs font-bold text-brand-ink">
                                  {opt.id}. {opt.label}
                                  {opt.labelHi ? ` (${opt.labelHi})` : ''}
                                </Text>
                                {isRevealed && isRightOpt ? (
                                  <CheckCircle2 color="#059669" size={16} />
                                ) : isRevealed && isPickedOpt ? (
                                  <XCircle color="#D9232D" size={16} />
                                ) : null}
                              </Pressable>
                            );
                          })}
                        </View>

                        {/* View Solution Toggle when Reattempt Mode is ON */}
                        {!isRevealed ? (
                          <View className="mt-4">
                            <Pressable
                              onPress={() =>
                                setSolutionRevealedIds((prev) =>
                                  new Set(prev).add(q.id),
                                )
                              }
                              className="items-center rounded-xl bg-brand-indigo py-3"
                            >
                              <Text className="text-xs font-extrabold uppercase text-white">
                                View Solution
                              </Text>
                            </Pressable>
                            <Text className="mt-2 text-center text-[11px] font-medium text-slate-500">
                              Re-attempt mode is ON. Pick an option, tap View Solution, or turn OFF Re-attempt Mode to see the solution.
                            </Text>
                          </View>
                        ) : (
                          <>
                            <View className="mt-3 flex-row items-center justify-between border-t border-slate-100 pt-2.5">
                              <Text className="text-xs font-extrabold text-brand-ink">
                                Correct Answer: {q.correctOption}
                                {displayPick
                                  ? isRightPick
                                    ? '  (Right!)'
                                    : `  (You picked ${displayPick})`
                                  : '  (Skipped)'}
                              </Text>
                              {qStat && qStat.attemptedCount > 0 ? (
                                <Text className="text-[11px] font-bold text-slate-500">
                                  {qStat.correctPct}% got right
                                </Text>
                              ) : null}
                            </View>

                            <View className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5">
                              <View className="flex-row items-center justify-between">
                                <Text className="text-[10px] font-extrabold uppercase text-amber-800">
                                  Solution
                                </Text>
                                {!aiSolutions[q.id] ? (
                                  <Pressable
                                    disabled={loadingAiSolutions}
                                    onPress={() =>
                                      void handleGenerateAiSolutions(q.id)
                                    }
                                  >
                                    <Text className="text-[10px] font-extrabold text-brand-crimson">
                                      + Ask AI Solution
                                    </Text>
                                  </Pressable>
                                ) : null}
                              </View>
                              {q.keyConcept ? (
                                <Text className="mt-1 text-[11px] font-extrabold text-brand-indigo">
                                  Key Points: {q.keyConcept}
                                </Text>
                              ) : null}
                              <Text className="mt-1 text-xs leading-5 text-brand-ink">
                                {detailedText ||
                                  `Correct option is (${q.correctOption}). Tap "+ Ask AI Solution" for a detailed step-by-step explanation.`}
                              </Text>
                              {q.explanationHi ? (
                                <Text className="mt-1.5 border-t border-amber-200 pt-1.5 text-xs leading-5 text-slate-700">
                                  व्याख्या: {q.explanationHi}
                                </Text>
                              ) : null}
                            </View>
                          </>
                        )}
                      </View>

                      {/* Bottom Bar: Reattempt Mode Toggle + Prev / Next */}
                      <View className="flex-row items-center justify-between rounded-2xl border border-brand-border bg-white px-4 py-3 shadow-sm">
                        <Pressable
                          onPress={() => {
                            const nextVal = !solutionReattemptMode;
                            setSolutionReattemptMode(nextVal);
                            if (nextVal) {
                              setSolutionReattemptPicks({});
                              setSolutionRevealedIds(new Set());
                            }
                          }}
                          className="flex-row items-center gap-2"
                        >
                          <View
                            className={`h-6 w-11 justify-center rounded-full px-0.5 ${
                              solutionReattemptMode
                                ? 'bg-brand-indigo'
                                : 'bg-slate-300'
                            }`}
                          >
                            <View
                              className={`h-5 w-5 rounded-full bg-white ${
                                solutionReattemptMode ? 'self-end' : 'self-start'
                              }`}
                            />
                          </View>
                          <Text className="text-xs font-extrabold text-brand-ink">
                            Reattempt Mode
                          </Text>
                        </Pressable>

                        <View className="flex-row gap-2">
                          <Pressable
                            disabled={activeSolutionIdx === 0}
                            onPress={() =>
                              setActiveSolutionIdx((prev) =>
                                prev !== null && prev > 0 ? prev - 1 : prev,
                              )
                            }
                            className={`h-9 w-9 items-center justify-center rounded-full ${
                              activeSolutionIdx === 0
                                ? 'bg-slate-100'
                                : 'bg-brand-indigo'
                            }`}
                          >
                            <ArrowLeft
                              color={
                                activeSolutionIdx === 0 ? '#94A3B8' : '#FFFFFF'
                              }
                              size={16}
                            />
                          </Pressable>
                          <Pressable
                            disabled={
                              activeSolutionIdx >=
                              filteredSolutionQuestions.length - 1
                            }
                            onPress={() =>
                              setActiveSolutionIdx((prev) =>
                                prev !== null &&
                                prev < filteredSolutionQuestions.length - 1
                                  ? prev + 1
                                  : prev,
                              )
                            }
                            className={`h-9 w-9 items-center justify-center rounded-full ${
                              activeSolutionIdx >=
                              filteredSolutionQuestions.length - 1
                                ? 'bg-slate-100'
                                : 'bg-brand-crimson'
                            }`}
                          >
                            <Text
                              className={`text-sm font-extrabold ${
                                activeSolutionIdx >=
                                filteredSolutionQuestions.length - 1
                                  ? 'text-slate-400'
                                  : 'text-white'
                              }`}
                            >
                              →
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  );
                })()
              ) : (
                /* COMPACT TESTBOOK SOLUTIONS LIST (Zero Spoilers Inline!) */
                <>
                  <View className="mb-3 flex-row flex-wrap items-center justify-between gap-2">
                    <View className="flex-row flex-wrap gap-1.5">
                      {(
                        [
                          ['all', 'All'],
                          ['wrong', 'Incorrect'],
                          ['correct', 'Correct'],
                          ['skipped', 'Skipped'],
                        ] as const
                      ).map(([fId, fLabel]) => (
                        <Pressable
                          key={fId}
                          onPress={() => {
                            setSolutionFilter(fId);
                            setActiveSolutionIdx(null);
                          }}
                          className={`rounded-full px-3 py-1.5 ${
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
                  </View>

                  {filteredSolutionQuestions.map((q, idx) => {
                    const picked = scorecardBreakdown.activeAnswers[q.id];
                    const isCorrect = picked === q.correctOption;
                    const isSkipped = !picked;
                    const qStat = analytics?.questionStats?.[q.id];
                    const spent = questionTimes[q.id] ?? 0;

                    return (
                      <View
                        key={q.id}
                        className="mb-2.5 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
                      >
                        <View className="flex-row items-center justify-between">
                          <View className="flex-row items-center gap-2">
                            <View
                              className={`h-7 w-7 items-center justify-center rounded-full ${
                                isSkipped
                                  ? 'bg-slate-200'
                                  : isCorrect
                                    ? 'bg-brand-success'
                                    : 'bg-brand-crimson'
                              }`}
                            >
                              <Text
                                className={`text-xs font-extrabold ${
                                  isSkipped ? 'text-slate-700' : 'text-white'
                                }`}
                              >
                                {q.orderIndex || idx + 1}
                              </Text>
                            </View>
                            <Text className="text-[11px] font-bold text-slate-500">
                              {formatTimer(spent)}
                              {qStat && qStat.attemptedCount > 0
                                ? `  |  ${qStat.correctPct}% got it right`
                                : ''}
                            </Text>
                          </View>
                          <Text className="text-[10px] font-bold uppercase text-brand-muted">
                            {q.sectionName}
                          </Text>
                        </View>

                        <Text
                          numberOfLines={2}
                          className="mt-2 text-sm font-bold leading-5 text-brand-ink"
                        >
                          {q.questionEn}
                        </Text>

                        <View className="mt-3 flex-row items-center justify-between border-t border-slate-100 pt-2.5">
                          <Pressable
                            onPress={() => setActiveSolutionIdx(idx)}
                          >
                            <Text className="text-xs font-extrabold text-brand-indigo">
                              View solution ›
                            </Text>
                          </Pressable>

                          <Pressable
                            onPress={() => {
                              setActiveSolutionIdx(idx);
                              setSolutionReattemptMode(false);
                              void handleGenerateAiSolutions(q.id);
                            }}
                            className="flex-row items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5"
                          >
                            <Sparkles color="#3730A3" size={12} />
                            <Text className="text-[11px] font-extrabold text-brand-indigo">
                              Ask AI Solution
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </>
              )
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
      {/* Testbook-style CBT Sticky Header (Light Theme) */}
      <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-3.5 py-2.5 shadow-sm">
        <Pressable
          onPress={() => {
            setIsPaused(true);
            setPauseModalOpen(true);
          }}
          accessibilityLabel="Pause test"
          className="h-9 w-9 items-center justify-center rounded-full border-2 border-slate-300 bg-slate-50"
        >
          {isPaused ? (
            <Play color="#059669" size={16} fill="#059669" />
          ) : (
            <Pause color="#0F172A" size={16} />
          )}
        </Pressable>

        <View className="mx-3 flex-1">
          <Text
            className={`text-sm font-extrabold tracking-wide ${
              remainingSeconds <= 60
                ? 'text-brand-crimson'
                : remainingSeconds <= 300
                  ? 'text-amber-600'
                  : 'text-brand-ink'
            }`}
          >
            {formatClockTimer(remainingSeconds)}
          </Text>
          <Text
            numberOfLines={1}
            className="text-[11px] font-semibold text-slate-500"
          >
            {test.title}
            {attemptMode === 'wrong_skipped' ? ' (Reattempt)' : ''}
          </Text>
        </View>

        <View className="flex-row items-center gap-2">
          {/* Language Toggle E / अ */}
          <Pressable
            onPress={() =>
              setLanguage((l) =>
                l === 'en' ? 'hi' : l === 'hi' ? 'both' : 'en',
              )
            }
            accessibilityLabel="Switch language"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
          >
            <Text className="text-[11px] font-extrabold text-brand-ink">
              {language === 'en' ? 'E / अ' : language === 'hi' ? 'हिन्दी' : 'E+अ'}
            </Text>
          </Pressable>

          {/* Palette Icon */}
          <Pressable
            onPress={() => setPaletteOpen(true)}
            accessibilityLabel="Open question palette"
            className="h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50"
          >
            <Grid color="#0F172A" size={17} />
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
      <View className="flex-1 flex-row" {...swipeResponder.panHandlers}>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        >
          {isPaused ? (
            <View className="items-center rounded-3xl border border-amber-200 bg-white p-7 shadow-sm">
              <View className="h-14 w-14 items-center justify-center rounded-full bg-amber-50">
                <Pause color="#B45309" size={28} />
              </View>
              <Text className="mt-3 text-lg font-extrabold text-brand-ink">
                Test Paused
              </Text>
              <Text className="mt-1 text-center text-xs font-medium text-slate-500">
                Progress auto-saved at Q {currentIdx + 1} of{' '}
                {examQuestions.length} • {formatClockTimer(remainingSeconds)}{' '}
                left
              </Text>
              <View className="mt-5 w-full max-w-xs gap-2.5">
                <Pressable
                  onPress={() => setIsPaused(false)}
                  className="items-center rounded-xl bg-brand-crimson py-3"
                >
                  <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                    Resume Test
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    void (async () => {
                      await persistDraftNow();
                      router.back();
                    })();
                  }}
                  className="items-center rounded-xl border border-brand-border bg-slate-50 py-3"
                >
                  <Text className="text-xs font-extrabold text-brand-ink">
                    Pause & Save Exit
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setIsPaused(false);
                    setSubmitModalOpen(true);
                  }}
                  className="items-center rounded-xl border border-emerald-200 bg-emerald-50 py-3"
                >
                  <Text className="text-xs font-extrabold text-emerald-700">
                    Submit Test Now
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : currentQ ? (
            <View className="rounded-3xl border border-brand-border bg-white p-4 shadow-sm sm:p-5">
              {/* Testbook-style Question Meta Bar */}
              <View className="flex-row items-center justify-between border-b border-slate-100 pb-3">
                <View className="flex-row items-center gap-2">
                  <View className="h-7 min-w-[28px] items-center justify-center rounded-full bg-slate-800 px-1.5">
                    <Text className="text-xs font-extrabold text-white">
                      {currentIdx + 1}
                    </Text>
                  </View>
                  <View className="h-4 w-px bg-slate-200" />
                  <View className="flex-row items-center gap-1">
                    <Clock color="#64748B" size={12} />
                    <Text className="text-[11px] font-bold text-slate-600">
                      {formatTimer(questionTimes[currentQ.id] ?? 0)}
                    </Text>
                  </View>
                  <View className="rounded-md bg-emerald-50 px-2 py-0.5">
                    <Text className="text-[11px] font-extrabold text-emerald-700">
                      +{test.positive_marks}
                    </Text>
                  </View>
                  <View className="rounded-md bg-red-50 px-2 py-0.5">
                    <Text className="text-[11px] font-extrabold text-brand-crimson">
                      -{test.negative_marks}
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() =>
                    setMarkedReview((prev) => {
                      const next = new Set(prev);
                      if (next.has(currentQ.id)) next.delete(currentQ.id);
                      else next.add(currentQ.id);
                      return next;
                    })
                  }
                  accessibilityLabel="Mark question for review"
                  className="h-8 w-8 items-center justify-center rounded-full bg-slate-50"
                >
                  <Bookmark
                    color={isMarked ? '#7C3AED' : '#64748B'}
                    fill={isMarked ? '#7C3AED' : 'transparent'}
                    size={16}
                  />
                </Pressable>
              </View>

              {(language === 'en' || language === 'both' || !currentQ.questionHi) ? (
                <Text className="mt-4 text-[15px] font-bold leading-6 text-brand-ink">
                  {currentQ.questionEn}
                </Text>
              ) : null}

              {(language === 'hi' || language === 'both') &&
              currentQ.questionHi ? (
                <Text className="mt-2 text-[15px] font-semibold leading-6 text-slate-700">
                  {currentQ.questionHi}
                </Text>
              ) : null}

              {language === 'hi' && !currentQ.questionHi ? (
                <Text className="mt-1 text-[10px] italic text-slate-400">
                  (Hindi translation not added for this question; showing English)
                </Text>
              ) : null}

              <View className="mt-5 gap-2.5">
                {currentQ.options.map((opt, optIdx) => {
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
                      className={`flex-row items-center gap-3 rounded-xl border px-3.5 py-3.5 ${
                        selected
                          ? 'border-brand-crimson bg-red-50/70'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <Text
                        className={`w-6 text-sm font-extrabold italic ${
                          selected ? 'text-brand-crimson' : 'text-slate-400'
                        }`}
                      >
                        {optIdx + 1}.
                      </Text>
                      <Text
                        className={`flex-1 text-sm leading-5 ${
                          selected
                            ? 'font-bold text-brand-ink'
                            : 'font-semibold text-slate-700'
                        }`}
                      >
                        {optDisplay}
                      </Text>
                    </Pressable>
                  );
                })}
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

      {/* Bottom Testbook Action Bar: Prev (from Q2+) | Mark & Next | Clear | Save & Next */}
      <View className="flex-row items-center gap-2 border-t border-brand-border bg-white px-3 py-3">
        {currentIdx > 0 ? (
          <Pressable
            onPress={() => navigateToQuestion(currentIdx - 1)}
            accessibilityLabel="Previous question"
            className="flex-row items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3"
          >
            <ArrowLeft color="#0F172A" size={14} />
            <Text className="text-[11px] font-extrabold text-brand-ink">
              Prev
            </Text>
          </Pressable>
        ) : null}
        {currentQ ? (
          <>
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
              className="flex-1 items-center rounded-xl border border-slate-200 bg-slate-50 py-3"
            >
              <Text className="text-[11px] font-extrabold text-brand-ink">
                Mark & Next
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
              className="items-center rounded-xl border border-slate-200 bg-white px-4 py-3"
            >
              <Text className="text-[11px] font-extrabold text-slate-600">
                Clear
              </Text>
            </Pressable>
          </>
        ) : null}

        {currentIdx < examQuestions.length - 1 ? (
          <Pressable
            onPress={() => navigateToQuestion(currentIdx + 1)}
            className="flex-[1.2] items-center rounded-xl bg-brand-crimson py-3"
          >
            <Text className="text-[11px] font-extrabold uppercase text-white">
              Save & Next
            </Text>
          </Pressable>
        ) : (
          <Pressable
            disabled={submitting}
            onPress={() => setSubmitModalOpen(true)}
            className="flex-[1.2] items-center rounded-xl bg-brand-success py-3"
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text className="text-[11px] font-extrabold uppercase text-white">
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

      {/* Exact Testbook-style Pause Confirmation Modal ("Are you sure you want to pause the test?" [Yes] [No]) */}
      <Modal
        visible={pauseModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setPauseModalOpen(false);
          setIsPaused(false);
        }}
      >
        <View className="flex-1 items-center justify-center bg-slate-950/65 px-5">
          <View className="w-full max-w-sm rounded-2xl border border-brand-border bg-white p-6 shadow-2xl">
            <Text className="text-center text-base font-extrabold text-brand-ink">
              Are you sure you want to pause the test?
            </Text>
            <View className="mt-5 flex-row gap-3">
              <Pressable
                onPress={() => {
                  void (async () => {
                    await persistDraftNow();
                    setPauseModalOpen(false);
                    router.back();
                  })();
                }}
                className="flex-1 items-center rounded-lg bg-[#4A89F3] py-3"
              >
                <Text className="text-sm font-extrabold text-white">Yes</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setPauseModalOpen(false);
                  setIsPaused(false);
                }}
                className="flex-1 items-center rounded-lg bg-slate-400 py-3"
              >
                <Text className="text-sm font-extrabold text-white">No</Text>
              </Pressable>
            </View>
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
