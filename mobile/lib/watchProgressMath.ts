export interface WatchProgressItem {
  key: string;
  lessonId?: string;
  sessionId?: string;
  courseId: string;
  courseTitle?: string;
  title: string;
  subject?: string;
  positionSeconds: number;
  durationSeconds: number;
  percent: number;
  completed: boolean;
  dismissed?: boolean;
  updatedAt: string;
}

export const computeWatchPercent = (
  positionSeconds: number,
  durationSeconds: number,
): number => {
  const pos = Math.max(0, Number(positionSeconds) || 0);
  const dur = Math.max(0, Number(durationSeconds) || 0);
  if (dur <= 0) return pos > 0 ? 5 : 0;
  return Math.min(100, Math.round((pos / dur) * 100));
};

export const isIncompleteWatch = (item: WatchProgressItem): boolean => {
  if (item.dismissed || item.completed) return false;
  return item.positionSeconds >= 10 && item.percent < 92;
};

export const formatRemainingDuration = (
  positionSeconds: number,
  durationSeconds: number,
): string => {
  const remaining = Math.max(
    0,
    Math.round((durationSeconds || 0) - (positionSeconds || 0)),
  );
  if (remaining <= 0) return 'Almost done';
  const mins = Math.ceil(remaining / 60);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hrs}h ${remMins}m left` : `${hrs}h left`;
  }
  return `${mins} min left`;
};
