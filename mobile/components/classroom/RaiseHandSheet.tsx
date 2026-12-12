import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Hand, UserCheck, UserMinus, X } from 'lucide-react-native';

export interface RaisedHandStudent {
  identity: string;
  name: string;
  raisedAt: number;
}

export interface StageSpeakerItem {
  identity: string;
  name: string;
}

interface RaiseHandSheetProps {
  visible: boolean;
  onClose: () => void;
  raisedHands: RaisedHandStudent[];
  activeSpeakers: StageSpeakerItem[];
  busyIdentity: string | null;
  onPromote: (student: RaisedHandStudent) => void;
  onDemote: (identity: string, name: string) => void;
  onDismiss: (identity: string) => void;
}

export const RaiseHandSheet: React.FC<RaiseHandSheetProps> = ({
  visible,
  onClose,
  raisedHands,
  activeSpeakers,
  busyIdentity,
  onPromote,
  onDemote,
  onDismiss,
}) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end bg-black/55">
        <View className="max-h-[75%] rounded-t-3xl bg-white p-5">
          {/* Header */}
          <View className="mb-4 flex-row items-center justify-between border-b border-brand-border pb-3">
            <View className="flex-row items-center gap-2">
              <View className="h-8 w-8 items-center justify-center rounded-xl bg-amber-100">
                <Hand color="#B45309" size={17} />
              </View>
              <View>
                <Text className="text-base font-extrabold text-brand-ink">
                  Stage & Raised Hands
                </Text>
                <Text className="text-[11px] font-medium text-brand-muted">
                  Promote students to two-way audio/video stage
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
            >
              <X color="#0F172A" size={16} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Promoted Stage Speakers */}
            {activeSpeakers.length > 0 ? (
              <View className="mb-5">
                <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-brand-success">
                  Currently On Stage ({activeSpeakers.length})
                </Text>
                {activeSpeakers.map((speaker) => {
                  const busy = busyIdentity === speaker.identity;
                  return (
                    <View
                      key={speaker.identity}
                      className="mb-2 flex-row items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3"
                    >
                      <View className="flex-1 pr-2">
                        <Text className="text-sm font-extrabold text-brand-ink">
                          {speaker.name}
                        </Text>
                        <Text className="text-[11px] font-semibold text-emerald-700">
                          Mic & Camera Unlocked
                        </Text>
                      </View>
                      <Pressable
                        disabled={busy}
                        onPress={() => onDemote(speaker.identity, speaker.name)}
                        className="flex-row items-center gap-1 rounded-xl bg-brand-crimson px-3 py-2"
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <UserMinus color="#FFFFFF" size={14} />
                            <Text className="text-xs font-extrabold text-white">
                              Remove
                            </Text>
                          </>
                        )}
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Raised Hand Queue */}
            <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-brand-muted">
              Raised Hand Queue ({raisedHands.length})
            </Text>

            {raisedHands.length === 0 ? (
              <View className="items-center rounded-2xl border border-brand-border bg-slate-50 py-8">
                <Hand color="#94A3B8" size={26} />
                <Text className="mt-2 text-xs font-bold text-brand-muted">
                  No students have raised their hand yet.
                </Text>
              </View>
            ) : (
              raisedHands.map((student) => {
                const busy = busyIdentity === student.identity;
                return (
                  <View
                    key={student.identity}
                    className="mb-2.5 flex-row items-center justify-between rounded-2xl border border-brand-border bg-slate-50 p-3.5"
                  >
                    <View className="flex-1 pr-2">
                      <Text className="text-sm font-extrabold text-brand-ink">
                        {student.name}
                      </Text>
                      <Text className="text-[11px] text-brand-muted">
                        Requested stage access
                      </Text>
                    </View>

                    <View className="flex-row items-center gap-2">
                      <Pressable
                        disabled={busy}
                        onPress={() => onDismiss(student.identity)}
                        className="rounded-xl border border-brand-border bg-white px-2.5 py-2"
                      >
                        <Text className="text-xs font-bold text-brand-muted">
                          Ignore
                        </Text>
                      </Pressable>

                      <Pressable
                        disabled={busy}
                        onPress={() => onPromote(student)}
                        className="flex-row items-center gap-1 rounded-xl bg-brand-indigo px-3 py-2"
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <UserCheck color="#FFFFFF" size={14} />
                            <Text className="text-xs font-extrabold text-white">
                              Bring on Stage
                            </Text>
                          </>
                        )}
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};
