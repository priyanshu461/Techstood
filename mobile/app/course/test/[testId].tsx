import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScreenSafeArea } from '@/components/ScreenSafeArea';
import {
  ArrowLeft,
  Award,
  Bookmark,
  CheckCircle2,
  Clock,
  Grid,
  HelpCircle,
  Play,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { MockAttempt, MockQuestion, MockTest } from '@/types';

type ExamPhase = 'instructions' | 'exam' | 'scorecard';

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
  const profile = useAuthStore((s) => s.profile);

  const [test, setTest] = useState<MockTest | null>(null);
  const [questions, setQuestions] = useState<MockQuestion[]>([]);
  const [latestAttempt, setLatestAttempt] = useState<MockAttempt | null>(null);
  const [loading, setLoading] = useState(true);

  // Active exam state
  const [phase, setPhase] = useState<ExamPhase>('instructions');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [markedReview, setMarkedReview] = useState<Set<string>>(new Set());
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [timeTakenSeconds, setTimeTakenSeconds] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submittedRef = useRef(false);

  const loadTest = useCallback(async () => {
    if (!testId) return;
    setLoading(true);
    try {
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

      setTest(testRow ?? null);
      setQuestions((questionRows as MockQuestion[]) ?? []);
      setLatestAttempt(attemptRes.data ?? null);
    } finally {
      setLoading(false);
    }
  }, [profile?.id, testId]);

  useEffect(() => {
    loadTest();
  }, [loadTest]);

  const computeAndSubmit = useCallback(
    async (finalAnswers: Record<string, string>, elapsedSecs: number) => {
      if (!test || !profile?.id || submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);

      try {
        let correct = 0;
        let wrong = 0;
        for (const q of questions) {
          const picked = finalAnswers[q.id];
          if (!picked) continue;
          if (picked === q.correct_option) {
            correct += 1;
          } else {
            wrong += 1;
          }
        }

        const attempted = correct + wrong;
        const pos = Number(test.positive_marks);
        const neg = Number(test.negative_marks);
        const score = Math.round((correct * pos - wrong * neg) * 100) / 100;
        const accuracy =
          attempted > 0
            ? Math.round((correct / attempted) * 10000) / 100
            : 0;

        const { data: savedAttempt, error } = await supabase
          .from('mock_attempts')
          .insert({
            test_id: test.id,
            user_id: profile.id,
            answers_json: finalAnswers,
            score,
            accuracy,
            time_taken_seconds: elapsedSecs,
          })
          .select('*')
          .single<MockAttempt>();

        if (error) {
          Alert.alert('Submit Error', error.message);
          submittedRef.current = false;
          return;
        }

        setLatestAttempt(savedAttempt);
        setTimeTakenSeconds(elapsedSecs);
        setPhase('scorecard');
      } finally {
        setSubmitting(false);
      }
    },
    [profile?.id, questions, test],
  );

  // Live countdown timer during exam
  useEffect(() => {
    if (phase !== 'exam' || !test) return;

    const totalAllowed = test.duration_minutes * 60;
    const interval = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          computeAndSubmit(answers, totalAllowed);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [answers, computeAndSubmit, phase, test]);

  const handleStartExam = () => {
    if (!test || questions.length === 0) {
      Alert.alert(
        'No Questions',
        'This mock test has no questions added yet.',
      );
      return;
    }
    submittedRef.current = false;
    setAnswers({});
    setMarkedReview(new Set());
    setCurrentIdx(0);
    setRemainingSeconds(test.duration_minutes * 60);
    setPhase('exam');
  };

  const handleConfirmSubmit = () => {
    if (!test) return;
    const answeredCount = Object.keys(answers).length;
    const totalAllowed = test.duration_minutes * 60;
    const elapsed = Math.max(1, totalAllowed - remainingSeconds);

    Alert.alert(
      'Submit Mock Test?',
      `Answered: ${answeredCount}/${questions.length}\nMarked for Review: ${markedReview.size}\n\nSubmit now to view your scorecard?`,
      [
        { text: 'Continue Exam', style: 'cancel' },
        {
          text: 'Submit Test',
          style: 'destructive',
          onPress: () => computeAndSubmit(answers, elapsed),
        },
      ],
    );
  };

  const scorecardBreakdown = useMemo(() => {
    const activeAnswers = latestAttempt?.answers_json ?? answers;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;

    for (const q of questions) {
      const picked = activeAnswers[q.id];
      if (!picked) {
        skipped += 1;
      } else if (picked === q.correct_option) {
        correct += 1;
      } else {
        wrong += 1;
      }
    }

    const maxScore = questions.length * Number(test?.positive_marks ?? 4);
    return { correct, wrong, skipped, maxScore, activeAnswers };
  }, [answers, latestAttempt?.answers_json, questions, test?.positive_marks]);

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
  // PHASE 1: INSTRUCTIONS & PREVIOUS SCORECARD ENTRY
  // --------------------------------------------------------------------------
  if (phase === 'instructions') {
    return (
      <ScreenSafeArea className="flex-1 bg-brand-paper" edges={['top', 'bottom']}>
        <View className="flex-row items-center gap-3 border-b border-brand-border bg-white px-4 py-3.5">
          <Pressable
            onPress={() => router.back()}
            className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
          >
            <ArrowLeft color="#0F172A" size={18} />
          </Pressable>
          <Text
            numberOfLines={1}
            className="flex-1 text-base font-extrabold text-brand-ink"
          >
            {test.title}
          </Text>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        >
          <View className="rounded-3xl bg-brand-indigo p-5">
            <Text className="text-[10px] font-extrabold uppercase tracking-wider text-brand-saffron">
              Online Exam Instructions
            </Text>
            <Text className="mt-1 text-xl font-extrabold text-white">
              {test.title}
            </Text>
            {test.description ? (
              <Text className="mt-2 text-xs leading-5 text-slate-300">
                {test.description}
              </Text>
            ) : null}

            <View className="mt-4 flex-row gap-2">
              <View className="flex-1 rounded-2xl bg-white/10 p-3">
                <Text className="text-[10px] font-bold uppercase text-slate-300">
                  Questions
                </Text>
                <Text className="mt-1 text-lg font-extrabold text-white">
                  {questions.length}
                </Text>
              </View>
              <View className="flex-1 rounded-2xl bg-white/10 p-3">
                <Text className="text-[10px] font-bold uppercase text-slate-300">
                  Duration
                </Text>
                <Text className="mt-1 text-lg font-extrabold text-white">
                  {test.duration_minutes}m
                </Text>
              </View>
              <View className="flex-1 rounded-2xl bg-white/10 p-3">
                <Text className="text-[10px] font-bold uppercase text-slate-300">
                  Marking
                </Text>
                <Text className="mt-1 text-sm font-extrabold text-emerald-300">
                  +{test.positive_marks} / -{test.negative_marks}
                </Text>
              </View>
            </View>
          </View>

          <View className="mt-4 rounded-2xl border border-brand-border bg-white p-4">
            <Text className="text-sm font-extrabold text-brand-ink">
              Exam Rules
            </Text>
            <Text className="mt-2 text-xs leading-5 text-brand-muted">
              • Timer runs continuously and auto-submits when time reaches 00:00.
              {'\n'}• Each correct answer awards +{test.positive_marks} marks.
              {'\n'}• Each incorrect answer deducts {test.negative_marks} marks.
              {'\n'}• Unanswered questions carry 0 marks.
            </Text>
          </View>

          {latestAttempt ? (
            <View className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <Text className="text-xs font-extrabold uppercase text-emerald-800">
                Last Attempt Summary
              </Text>
              <View className="mt-2 flex-row items-center justify-between">
                <Text className="text-lg font-extrabold text-brand-ink">
                  Score: {latestAttempt.score} ({latestAttempt.accuracy}%
                  Accuracy)
                </Text>
                <Pressable
                  onPress={() => {
                    setAnswers(latestAttempt.answers_json ?? {});
                    setTimeTakenSeconds(latestAttempt.time_taken_seconds);
                    setPhase('scorecard');
                  }}
                  className="rounded-xl bg-brand-success px-3.5 py-2"
                >
                  <Text className="text-xs font-extrabold text-white">
                    View Scorecard
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <Pressable
            onPress={handleStartExam}
            className="mt-6 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-crimson py-4"
          >
            <Play color="#FFFFFF" size={18} />
            <Text className="text-sm font-extrabold uppercase tracking-wider text-white">
              {latestAttempt ? 'Retake Mock Test' : 'Start Mock Test'}
            </Text>
          </Pressable>
        </ScrollView>
      </ScreenSafeArea>
    );
  }

  // --------------------------------------------------------------------------
  // PHASE 3: INSTANT SCORECARD & SOLUTIONS REVIEW
  // --------------------------------------------------------------------------
  if (phase === 'scorecard') {
    const finalScore = latestAttempt?.score ?? 0;
    const finalAccuracy = latestAttempt?.accuracy ?? 0;
    const totalSecs = latestAttempt?.time_taken_seconds ?? timeTakenSeconds;

    return (
      <ScreenSafeArea className="flex-1 bg-brand-paper" edges={['top', 'bottom']}>
        <View className="flex-row items-center justify-between border-b border-brand-border bg-white px-4 py-3.5">
          <View className="flex-row items-center gap-3">
            <Pressable
              onPress={() => router.back()}
              className="h-9 w-9 items-center justify-center rounded-xl bg-slate-100"
            >
              <ArrowLeft color="#0F172A" size={18} />
            </Pressable>
            <View>
              <Text className="text-base font-extrabold text-brand-ink">
                Test Scorecard
              </Text>
              <Text className="text-[11px] font-semibold text-brand-muted">
                {test.title}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={handleStartExam}
            className="flex-row items-center gap-1 rounded-xl bg-brand-indigo px-3 py-2"
          >
            <RotateCcw color="#FFFFFF" size={13} />
            <Text className="text-xs font-extrabold text-white">Retake</Text>
          </Pressable>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        >
          {/* Score Hero Card */}
          <View className="rounded-3xl bg-brand-indigo p-5">
            <View className="flex-row items-center justify-between">
              <View>
                <Text className="text-[10px] font-extrabold uppercase text-brand-saffron">
                  Total Score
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

            <View className="mt-4 flex-row gap-2">
              <View className="flex-1 rounded-2xl bg-white/10 p-3">
                <Text className="text-[10px] font-bold uppercase text-slate-300">
                  Accuracy
                </Text>
                <Text className="mt-1 text-base font-extrabold text-emerald-300">
                  {finalAccuracy}%
                </Text>
              </View>
              <View className="flex-1 rounded-2xl bg-white/10 p-3">
                <Text className="text-[10px] font-bold uppercase text-slate-300">
                  Time Taken
                </Text>
                <Text className="mt-1 text-base font-extrabold text-white">
                  {formatTimer(totalSecs)}
                </Text>
              </View>
            </View>
          </View>

          {/* Correct / Wrong / Skipped Breakdown */}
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

          {/* Detailed Solutions */}
          <Text className="mb-3 mt-6 text-base font-extrabold text-brand-ink">
            Detailed Solutions ({questions.length})
          </Text>

          {questions.map((q, idx) => {
            const picked = scorecardBreakdown.activeAnswers[q.id];
            const isCorrect = picked === q.correct_option;
            const isSkipped = !picked;

            return (
              <View
                key={q.id}
                className="mb-3 rounded-2xl border border-brand-border bg-white p-4"
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-[10px] font-extrabold uppercase text-brand-muted">
                    Question {idx + 1}
                  </Text>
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

                <Text className="mt-2 text-sm font-extrabold text-brand-ink">
                  {q.question_text}
                </Text>

                <View className="mt-3 gap-1.5">
                  {q.options_json.map((opt) => {
                    const isRightOpt = opt.id === q.correct_option;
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
                        </Text>
                        {isRightOpt ? (
                          <Text className="text-[10px] font-extrabold text-brand-success">
                            Answer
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

                {q.explanation ? (
                  <View className="mt-3 rounded-xl bg-amber-50 p-3">
                    <Text className="text-[10px] font-extrabold uppercase text-amber-800">
                      Explanation
                    </Text>
                    <Text className="mt-1 text-xs leading-4 text-brand-ink">
                      {q.explanation}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      </ScreenSafeArea>
    );
  }

  // --------------------------------------------------------------------------
  // PHASE 2: ACTIVE CBT EXAM INTERFACE
  // --------------------------------------------------------------------------
  const currentQ = questions[currentIdx];
  const currentAnswer = currentQ ? answers[currentQ.id] : undefined;
  const isMarked = currentQ ? markedReview.has(currentQ.id) : false;

  return (
    <ScreenSafeArea className="flex-1 bg-brand-paper" edges={['top', 'bottom']}>
      {/* Sticky Exam Top Bar */}
      <View className="flex-row items-center justify-between border-b border-brand-border bg-brand-indigo px-4 py-3">
        <View>
          <Text
            numberOfLines={1}
            className="max-w-[170px] text-xs font-extrabold text-white"
          >
            {test.title}
          </Text>
          <Text className="text-[10px] font-semibold text-slate-300">
            Q {currentIdx + 1} of {questions.length}
          </Text>
        </View>

        <View className="flex-row items-center gap-2">
          <View
            className={`flex-row items-center gap-1 rounded-xl px-2.5 py-1.5 ${
              remainingSeconds <= 60 ? 'bg-brand-crimson' : 'bg-white/15'
            }`}
          >
            <Clock color="#FFFFFF" size={13} />
            <Text className="text-xs font-extrabold text-white">
              {formatTimer(remainingSeconds)}
            </Text>
          </View>

          <Pressable
            onPress={() => setPaletteOpen(true)}
            className="h-8 w-8 items-center justify-center rounded-xl bg-white/15"
          >
            <Grid color="#FFFFFF" size={15} />
          </Pressable>

          <Pressable
            disabled={submitting}
            onPress={handleConfirmSubmit}
            className="rounded-xl bg-brand-saffron px-3 py-1.5"
          >
            <Text className="text-xs font-extrabold text-brand-ink">
              Submit
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Question Card */}
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
      >
        {currentQ ? (
          <View className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm">
            <View className="flex-row items-center justify-between">
              <Text className="text-[11px] font-extrabold uppercase text-brand-crimson">
                Question {currentIdx + 1}
              </Text>
              <Text className="text-[11px] font-bold text-brand-muted">
                +{test.positive_marks} / -{test.negative_marks}
              </Text>
            </View>

            <Text className="mt-3 text-base font-extrabold leading-6 text-brand-ink">
              {currentQ.question_text}
            </Text>

            <View className="mt-5 gap-2.5">
              {currentQ.options_json.map((opt) => {
                const selected = currentAnswer === opt.id;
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
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Mark for Review + Clear Response */}
            <View className="mt-5 flex-row gap-2.5 border-t border-slate-100 pt-4">
              <Pressable
                onPress={() => {
                  setMarkedReview((prev) => {
                    const next = new Set(prev);
                    if (next.has(currentQ.id)) {
                      next.delete(currentQ.id);
                    } else {
                      next.add(currentQ.id);
                    }
                    return next;
                  });
                }}
                className={`flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 ${
                  isMarked ? 'bg-amber-100' : 'bg-slate-100'
                }`}
              >
                <Bookmark
                  color={isMarked ? '#B45309' : '#475569'}
                  size={14}
                />
                <Text
                  className={`text-xs font-extrabold ${
                    isMarked ? 'text-amber-800' : 'text-brand-ink'
                  }`}
                >
                  {isMarked ? 'Marked ✓' : 'Mark Review'}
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

      {/* Bottom Prev / Save & Next Bar */}
      <View className="flex-row items-center gap-3 border-t border-brand-border bg-white px-4 py-3">
        <Pressable
          disabled={currentIdx === 0}
          onPress={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          className={`flex-1 items-center rounded-xl py-3 ${
            currentIdx === 0 ? 'bg-slate-100' : 'bg-slate-200'
          }`}
        >
          <Text className="text-xs font-extrabold text-brand-ink">
            Previous
          </Text>
        </Pressable>

        {currentIdx < questions.length - 1 ? (
          <Pressable
            onPress={() =>
              setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))
            }
            className="flex-[1.5] items-center rounded-xl bg-brand-crimson py-3"
          >
            <Text className="text-xs font-extrabold uppercase text-white">
              Save & Next
            </Text>
          </Pressable>
        ) : (
          <Pressable
            disabled={submitting}
            onPress={handleConfirmSubmit}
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

      {/* Question Palette Modal */}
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

            <View className="mb-4 flex-row flex-wrap gap-3">
              <View className="flex-row items-center gap-1.5">
                <View className="h-3 w-3 rounded bg-brand-success" />
                <Text className="text-[11px] font-bold text-brand-muted">
                  Answered ({Object.keys(answers).length})
                </Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                <View className="h-3 w-3 rounded bg-brand-saffron" />
                <Text className="text-[11px] font-bold text-brand-muted">
                  Marked ({markedReview.size})
                </Text>
              </View>
              <View className="flex-row items-center gap-1.5">
                <View className="h-3 w-3 rounded bg-slate-200" />
                <Text className="text-[11px] font-bold text-brand-muted">
                  Unanswered ({questions.length - Object.keys(answers).length})
                </Text>
              </View>
            </View>

            <ScrollView>
              <View className="flex-row flex-wrap gap-2.5">
                {questions.map((q, idx) => {
                  const answered = Boolean(answers[q.id]);
                  const marked = markedReview.has(q.id);
                  const active = idx === currentIdx;
                  const bg = marked
                    ? 'bg-amber-400'
                    : answered
                      ? 'bg-brand-success'
                      : 'bg-slate-200';

                  return (
                    <Pressable
                      key={q.id}
                      onPress={() => {
                        setCurrentIdx(idx);
                        setPaletteOpen(false);
                      }}
                      className={`h-11 w-11 items-center justify-center rounded-xl ${bg} ${
                        active ? 'border-2 border-brand-crimson' : ''
                      }`}
                    >
                      <Text
                        className={`text-xs font-extrabold ${
                          answered || marked ? 'text-white' : 'text-brand-ink'
                        }`}
                      >
                        {idx + 1}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScreenSafeArea>
  );
}
