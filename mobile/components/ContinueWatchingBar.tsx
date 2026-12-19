import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Clock, Play, X } from 'lucide-react-native';
import {
  formatRemainingDuration,
  type WatchProgressItem,
} from '@/lib/watchProgress';

interface ContinueWatchingBarProps {
  item: WatchProgressItem;
  onDismiss: (key: string) => void;
  compact?: boolean;
}

export const ContinueWatchingBar: React.FC<ContinueWatchingBarProps> = ({
  item,
  onDismiss,
  compact = false,
}) => {
  const router = useRouter();
  const remainingLabel = formatRemainingDuration(
    item.positionSeconds,
    item.durationSeconds,
  );

  const handleResume = () => {
    const params: Record<string, string> = {
      courseId: item.courseId,
      resumeAt: String(Math.max(0, Math.floor(item.positionSeconds))),
    };
    if (item.lessonId) params.lessonId = item.lessonId;
    if (item.sessionId) params.sessionId = item.sessionId;
    router.push({ pathname: '/course/player', params });
  };

  return (
    <View
      className={`overflow-hidden rounded-2xl border border-slate-800 bg-brand-ink shadow-md ${
        compact ? 'mb-3 p-3' : 'mb-5 p-4'
      }`}
    >
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <View className="rounded-full bg-brand-crimson px-2.5 py-0.5">
              <Text className="text-[9px] font-extrabold uppercase tracking-wider text-white">
                Continue Watching
              </Text>
            </View>
            <View className="flex-row items-center gap-1">
              <Clock color="#FBBF24" size={11} />
              <Text className="text-[10px] font-bold text-amber-300">
                {item.percent}% done • {remainingLabel}
              </Text>
            </View>
          </View>

          <Text
            numberOfLines={1}
            className={`mt-1.5 font-extrabold text-white ${
              compact ? 'text-xs' : 'text-sm'
            }`}
          >
            {item.title}
          </Text>
          {item.subject || item.courseTitle ? (
            <Text
              numberOfLines={1}
              className="mt-0.5 text-[11px] font-medium text-slate-300"
            >
              {[item.courseTitle, item.subject].filter(Boolean).join(' • ')}
            </Text>
          ) : null}
        </View>

        <Pressable
          onPress={() => onDismiss(item.key)}
          hitSlop={10}
          accessibilityLabel="Dismiss continue watching banner"
          className="h-7 w-7 items-center justify-center rounded-full bg-white/10"
        >
          <X color="#E2E8F0" size={13} />
        </Pressable>
      </View>

      {/* Progress Track */}
      <View className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
        <View
          style={{ width: `${Math.max(4, Math.min(100, item.percent))}%` }}
          className="h-full rounded-full bg-brand-saffron"
        />
      </View>

      <View className="mt-3 flex-row items-center justify-between">
        <Text className="text-[10px] font-semibold text-slate-400">
          Pick up right where you left off
        </Text>
        <Pressable
          onPress={handleResume}
          className="flex-row items-center gap-1.5 rounded-xl bg-brand-crimson px-3.5 py-1.5 active:opacity-90"
        >
          <Play color="#FFFFFF" size={12} fill="#FFFFFF" />
          <Text className="text-[11px] font-extrabold text-white">
            Resume Class
          </Text>
        </Pressable>
      </View>
    </View>
  );
};
