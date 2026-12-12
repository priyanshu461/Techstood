import React, { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  VideoTrack,
  isTrackReference,
  useParticipants,
  useTracks,
  type TrackReference,
} from '@livekit/react-native';
import { Track, type Participant } from 'livekit-client';
import { Mic, MicOff, UserMinus, VideoOff } from 'lucide-react-native';
import type { StageRole } from '@/types';

interface StageGridProps {
  isTeacherView: boolean;
  onDemoteSpeaker?: (participantIdentity: string, name: string) => void;
}

const parseParticipantRole = (participant: Participant): StageRole => {
  try {
    if (participant.metadata) {
      const parsed = JSON.parse(participant.metadata) as { role?: StageRole };
      if (
        parsed.role === 'teacher' ||
        parsed.role === 'speaker' ||
        parsed.role === 'viewer'
      ) {
        return parsed.role;
      }
    }
  } catch {
    // ignore malformed metadata
  }
  return participant.permissions?.canPublish ? 'speaker' : 'viewer';
};

export const StageGrid: React.FC<StageGridProps> = ({
  isTeacherView,
  onDemoteSpeaker,
}) => {
  const participants = useParticipants();
  const tracks = useTracks(
    [Track.Source.Camera, Track.Source.ScreenShare],
    { onlySubscribed: false },
  );

  const stageMembers = useMemo(() => {
    const trackMap = new Map<string, TrackReference>();
    for (const ref of tracks) {
      if (isTrackReference(ref)) {
        const existing = trackMap.get(ref.participant.identity);
        // Prefer ScreenShare over Camera if both exist
        if (
          !existing ||
          ref.source === Track.Source.ScreenShare
        ) {
          trackMap.set(ref.participant.identity, ref);
        }
      }
    }

    const activeStage = participants
      .map((participant) => {
        const role = parseParticipantRole(participant);
        const trackRef = trackMap.get(participant.identity);
        const hasVideo = Boolean(
          trackRef && !trackRef.publication.isMuted && trackRef.publication.track,
        );
        const canPublish = Boolean(participant.permissions?.canPublish);
        const onStage =
          role === 'teacher' || role === 'speaker' || canPublish || hasVideo;

        return {
          participant,
          role,
          trackRef,
          hasVideo,
          onStage,
        };
      })
      .filter((item) => item.onStage)
      .sort((a, b) => {
        if (a.role === 'teacher' && b.role !== 'teacher') return -1;
        if (a.role !== 'teacher' && b.role === 'teacher') return 1;
        return 0;
      });

    return activeStage;
  }, [participants, tracks]);

  if (stageMembers.length === 0) {
    return (
      <View className="flex-1 items-center justify-center bg-slate-950 p-4">
        <View className="h-12 w-12 items-center justify-center rounded-full bg-slate-800">
          <VideoOff color="#94A3B8" size={22} />
        </View>
        <Text className="mt-2.5 text-sm font-bold text-white">
          Waiting for Teacher to start camera
        </Text>
        <Text className="mt-1 text-center text-[11px] text-slate-400">
          Audio & stage video will appear automatically once live.
        </Text>
      </View>
    );
  }

  const isSingleTile = stageMembers.length === 1;

  return (
    <View className="flex-1 flex-row flex-wrap bg-slate-950 p-1">
      {stageMembers.map(({ participant, role, trackRef, hasVideo }) => {
        const displayName = participant.name || participant.identity;
        const isTeacherTile = role === 'teacher';
        const isAudioMuted = !participant.isMicrophoneEnabled;

        return (
          <View
            key={participant.identity}
            style={{
              width: isSingleTile ? '100%' : '50%',
              height: stageMembers.length <= 2 ? '100%' : '50%',
            }}
            className="p-1"
          >
            <View
              className={`relative flex-1 overflow-hidden rounded-2xl bg-slate-900 ${
                participant.isSpeaking
                  ? 'border-2 border-brand-saffron'
                  : 'border border-slate-800'
              }`}
            >
              {hasVideo && trackRef ? (
                <VideoTrack
                  trackRef={trackRef}
                  objectFit="cover"
                  mirror={participant.isLocal && trackRef.source === Track.Source.Camera}
                  style={{ width: '100%', height: '100%' }}
                />
              ) : (
                <View className="flex-1 items-center justify-center bg-slate-900">
                  <View
                    className={`h-14 w-14 items-center justify-center rounded-full ${
                      isTeacherTile ? 'bg-brand-crimson' : 'bg-brand-indigo'
                    }`}
                  >
                    <Text className="text-lg font-extrabold text-white">
                      {displayName.slice(0, 2).toUpperCase()}
                    </Text>
                  </View>
                  <Text className="mt-2 text-xs font-semibold text-slate-300">
                    Camera Off
                  </Text>
                </View>
              )}

              {/* Bottom Speaker Name & Role Pill */}
              <View className="absolute bottom-2 left-2 right-2 flex-row items-center justify-between">
                <View className="max-w-[78%] flex-row items-center gap-1.5 rounded-lg bg-black/65 px-2 py-1">
                  <View
                    className={`rounded px-1.5 py-0.5 ${
                      isTeacherTile ? 'bg-brand-crimson' : 'bg-brand-saffron'
                    }`}
                  >
                    <Text
                      className={`text-[9px] font-extrabold uppercase ${
                        isTeacherTile ? 'text-white' : 'text-brand-ink'
                      }`}
                    >
                      {isTeacherTile ? 'TEACHER' : 'SPEAKER'}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    className="text-[11px] font-bold text-white"
                  >
                    {displayName}
                    {participant.isLocal ? ' (You)' : ''}
                  </Text>
                </View>

                <View className="flex-row items-center gap-1">
                  <View
                    className={`h-6 w-6 items-center justify-center rounded-full ${
                      isAudioMuted ? 'bg-red-600/80' : 'bg-emerald-600/80'
                    }`}
                  >
                    {isAudioMuted ? (
                      <MicOff color="#FFFFFF" size={12} />
                    ) : (
                      <Mic color="#FFFFFF" size={12} />
                    )}
                  </View>

                  {isTeacherView && !isTeacherTile && onDemoteSpeaker ? (
                    <Pressable
                      onPress={() =>
                        onDemoteSpeaker(participant.identity, displayName)
                      }
                      className="h-6 w-6 items-center justify-center rounded-full bg-black/75"
                    >
                      <UserMinus color="#FCA5A5" size={12} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
};
