import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BarChart2, CheckCircle2, PlusCircle, StopCircle } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import type { PollOption, SessionPoll } from '@/types';

interface PollVoteRow {
  id: string;
  poll_id: string;
  user_id: string;
  selected_option: string;
}

interface LivePollCardProps {
  sessionId: string;
  userId: string;
  isTeacher: boolean;
}

const OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;

export const LivePollCard: React.FC<LivePollCardProps> = ({
  sessionId,
  userId,
  isTeacher,
}) => {
  const [polls, setPolls] = useState<SessionPoll[]>([]);
  const [votes, setVotes] = useState<PollVoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [votingId, setVotingId] = useState<string | null>(null);

  // Teacher composer state
  const [showComposer, setShowComposer] = useState(false);
  const [question, setQuestion] = useState('');
  const [optionInputs, setOptionInputs] = useState<[string, string, string, string]>([
    '',
    '',
    '',
    '',
  ]);
  const [correctOpt, setCorrectOpt] = useState<string>('A');
  const [creatingPoll, setCreatingPoll] = useState(false);

  const loadPollsAndVotes = useCallback(async () => {
    try {
      const { data: pollRows } = await supabase
        .from('session_polls')
        .select('*')
        .eq('session_id', sessionId);

      const loadedPolls = ((pollRows as SessionPoll[]) ?? []).slice().reverse();
      setPolls(loadedPolls);

      if (loadedPolls.length > 0) {
        const { data: voteRows } = await supabase
          .from('poll_votes')
          .select('id, poll_id, user_id, selected_option')
          .in(
            'poll_id',
            loadedPolls.map((p) => p.id),
          );

        setVotes((voteRows as PollVoteRow[]) ?? []);
      } else {
        setVotes([]);
      }
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadPollsAndVotes();

    const channel = supabase
      .channel(`classroom-polls-${sessionId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'session_polls',
          filter: `session_id=eq.${sessionId}`,
        },
        () => {
          loadPollsAndVotes();
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'poll_votes',
        },
        (payload) => {
          const newVote = payload.new as PollVoteRow;
          setVotes((prev) => {
            if (prev.some((v) => v.id === newVote.id)) return prev;
            return [...prev, newVote];
          });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadPollsAndVotes, sessionId]);

  const votesByPoll = useMemo(() => {
    const map = new Map<string, PollVoteRow[]>();
    for (const vote of votes) {
      const list = map.get(vote.poll_id) ?? [];
      list.push(vote);
      map.set(vote.poll_id, list);
    }
    return map;
  }, [votes]);

  const handleVote = async (pollId: string, optionId: string) => {
    setVotingId(optionId);
    try {
      const { error } = await supabase.from('poll_votes').insert({
        poll_id: pollId,
        user_id: userId,
        selected_option: optionId,
      });

      if (error) {
        Alert.alert('Vote Notice', error.message);
      } else {
        await loadPollsAndVotes();
      }
    } finally {
      setVotingId(null);
    }
  };

  const handleCreatePoll = async () => {
    const filledOptions: PollOption[] = optionInputs
      .map((label, idx) => ({
        id: OPTION_KEYS[idx]!,
        label: label.trim(),
      }))
      .filter((opt) => opt.label.length > 0);

    if (!question.trim() || filledOptions.length < 2) {
      Alert.alert(
        'Incomplete Poll',
        'Enter a question and at least 2 answer options.',
      );
      return;
    }

    setCreatingPoll(true);
    try {
      // Close any previously active polls for this session
      await supabase
        .from('session_polls')
        .update({ is_active: false })
        .eq('session_id', sessionId)
        .eq('is_active', true);

      const { error } = await supabase.from('session_polls').insert({
        session_id: sessionId,
        question: question.trim(),
        options_json: filledOptions,
        correct_option: correctOpt,
        is_active: true,
      });

      if (error) {
        Alert.alert('Poll Error', error.message);
        return;
      }

      setQuestion('');
      setOptionInputs(['', '', '', '']);
      setShowComposer(false);
      await loadPollsAndVotes();
    } finally {
      setCreatingPoll(false);
    }
  };

  const handleEndPoll = async (pollId: string) => {
    await supabase
      .from('session_polls')
      .update({ is_active: false })
      .eq('id', pollId);
    await loadPollsAndVotes();
  };

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center py-8">
        <ActivityIndicator color="#D9232D" />
      </View>
    );
  }

  return (
    <ScrollView
      className="flex-1 px-4 pt-3"
      contentContainerStyle={{ paddingBottom: 24 }}
      keyboardShouldPersistTaps="handled"
    >
      {/* Teacher Launch Poll Toggle */}
      {isTeacher ? (
        <View className="mb-3">
          <Pressable
            onPress={() => setShowComposer((prev) => !prev)}
            className="flex-row items-center justify-center gap-2 rounded-2xl bg-brand-indigo py-3"
          >
            <PlusCircle color="#FFFFFF" size={16} />
            <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
              {showComposer ? 'Close Poll Builder' : 'Launch Live MCQ Poll'}
            </Text>
          </Pressable>

          {showComposer ? (
            <View className="mt-3 rounded-2xl border border-brand-border bg-white p-4">
              <Text className="mb-1.5 text-xs font-bold uppercase text-brand-muted">
                MCQ Question
              </Text>
              <TextInput
                className="mb-3 rounded-xl border border-brand-border bg-slate-50 px-3 py-2.5 text-sm font-medium text-brand-ink"
                placeholder="e.g. Which Article guarantees Right to Equality?"
                placeholderTextColor="#94A3B8"
                value={question}
                onChangeText={setQuestion}
              />

              {OPTION_KEYS.map((key, idx) => (
                <View key={key} className="mb-2 flex-row items-center gap-2">
                  <Pressable
                    onPress={() => setCorrectOpt(key)}
                    className={`h-8 w-8 items-center justify-center rounded-lg ${
                      correctOpt === key ? 'bg-brand-success' : 'bg-slate-200'
                    }`}
                  >
                    <Text
                      className={`text-xs font-extrabold ${
                        correctOpt === key ? 'text-white' : 'text-brand-ink'
                      }`}
                    >
                      {key}
                    </Text>
                  </Pressable>
                  <TextInput
                    className="flex-1 rounded-xl border border-brand-border bg-slate-50 px-3 py-2 text-xs font-medium text-brand-ink"
                    placeholder={`Option ${key}${idx >= 2 ? ' (optional)' : ''}`}
                    placeholderTextColor="#94A3B8"
                    value={optionInputs[idx]}
                    onChangeText={(val) => {
                      const next = [...optionInputs] as [
                        string,
                        string,
                        string,
                        string,
                      ];
                      next[idx] = val;
                      setOptionInputs(next);
                    }}
                  />
                </View>
              ))}
              <Text className="mb-3 text-[10px] font-medium text-brand-muted">
                Tap letter A/B/C/D on the left to mark the correct answer.
              </Text>

              <Pressable
                disabled={creatingPoll}
                onPress={handleCreatePoll}
                className="items-center rounded-xl bg-brand-crimson py-3"
              >
                {creatingPoll ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-xs font-extrabold uppercase text-white">
                    Push Poll to All Students
                  </Text>
                )}
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {polls.length === 0 ? (
        <View className="items-center rounded-2xl border border-brand-border bg-white p-8">
          <BarChart2 color="#94A3B8" size={28} />
          <Text className="mt-2.5 text-sm font-extrabold text-brand-ink">
            No Polls Yet
          </Text>
          <Text className="mt-1 text-center text-xs text-brand-muted">
            {isTeacher
              ? 'Launch an instant MCQ poll above to engage students.'
              : 'Live teacher MCQ polls will pop up here in real time.'}
          </Text>
        </View>
      ) : (
        polls.map((poll) => {
          const pollVotes = votesByPoll.get(poll.id) ?? [];
          const totalVotes = pollVotes.length;
          const myVote = pollVotes.find((v) => v.user_id === userId);
          const showResults =
            isTeacher || Boolean(myVote) || !poll.is_active;

          return (
            <View
              key={poll.id}
              className="mb-3.5 rounded-2xl border border-brand-border bg-white p-4 shadow-sm"
            >
              <View className="flex-row items-center justify-between">
                <View
                  className={`rounded-full px-2.5 py-0.5 ${
                    poll.is_active ? 'bg-red-50' : 'bg-slate-100'
                  }`}
                >
                  <Text
                    className={`text-[10px] font-extrabold uppercase ${
                      poll.is_active
                        ? 'text-brand-crimson'
                        : 'text-brand-muted'
                    }`}
                  >
                    {poll.is_active ? '● LIVE POLL' : 'POLL ENDED'}
                  </Text>
                </View>

                <View className="flex-row items-center gap-2">
                  <Text className="text-[11px] font-bold text-brand-muted">
                    {totalVotes} votes
                  </Text>
                  {isTeacher && poll.is_active ? (
                    <Pressable
                      onPress={() => handleEndPoll(poll.id)}
                      className="flex-row items-center gap-1 rounded-lg bg-slate-900 px-2 py-1"
                    >
                      <StopCircle color="#FFFFFF" size={12} />
                      <Text className="text-[10px] font-extrabold text-white">
                        End
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <Text className="mt-2.5 text-sm font-extrabold text-brand-ink">
                {poll.question}
              </Text>

              <View className="mt-3 gap-2">
                {(poll.options_json ?? []).map((opt) => {
                  const count = pollVotes.filter(
                    (v) => v.selected_option === opt.id,
                  ).length;
                  const pct =
                    totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                  const isMine = myVote?.selected_option === opt.id;
                  const isCorrect =
                    !poll.is_active && poll.correct_option === opt.id;
                  const canTap = !isTeacher && poll.is_active && !myVote;

                  return (
                    <Pressable
                      key={opt.id}
                      disabled={!canTap || votingId === opt.id}
                      onPress={() => handleVote(poll.id, opt.id)}
                      className={`relative overflow-hidden rounded-xl border px-3 py-2.5 ${
                        isCorrect
                          ? 'border-brand-success bg-emerald-50'
                          : isMine
                            ? 'border-brand-crimson bg-red-50/40'
                            : 'border-brand-border bg-slate-50'
                      }`}
                    >
                      {showResults ? (
                        <View
                          style={{ width: `${pct}%` }}
                          className={`absolute bottom-0 left-0 top-0 ${
                            isCorrect
                              ? 'bg-emerald-200/60'
                              : isMine
                                ? 'bg-red-200/50'
                                : 'bg-slate-200/60'
                          }`}
                        />
                      ) : null}

                      <View className="flex-row items-center justify-between">
                        <View className="flex-1 flex-row items-center gap-2 pr-2">
                          <Text className="text-xs font-extrabold text-brand-ink">
                            {opt.id}.
                          </Text>
                          <Text className="flex-1 text-xs font-semibold text-brand-ink">
                            {opt.label}
                          </Text>
                        </View>

                        <View className="flex-row items-center gap-1.5">
                          {isCorrect ? (
                            <CheckCircle2 color="#059669" size={14} />
                          ) : null}
                          {showResults ? (
                            <Text className="text-xs font-extrabold text-brand-ink">
                              {pct}%
                            </Text>
                          ) : votingId === opt.id ? (
                            <ActivityIndicator size="small" color="#D9232D" />
                          ) : null}
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })
      )}
    </ScrollView>
  );
};
