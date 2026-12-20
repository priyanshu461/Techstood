import AsyncStorage from '@react-native-async-storage/async-storage';

export interface MockTestDraft {
  testId: string;
  courseId?: string;
  title: string;
  currentIdx: number;
  answers: Record<string, string>;
  markedReview: string[];
  visitedIds: string[];
  questionTimes: Record<string, number>;
  remainingSeconds: number;
  language: 'en' | 'hi' | 'both';
  updatedAt: string;
}

const STORAGE_PREFIX = 'techstood_test_drafts_v1';
const keyForUser = (userId?: string | null) =>
  `${STORAGE_PREFIX}:${userId || 'anon'}`;

export const readAllTestDrafts = async (
  userId?: string | null,
): Promise<Record<string, MockTestDraft>> => {
  try {
    const raw = await AsyncStorage.getItem(keyForUser(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, MockTestDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const getTestDraft = async (
  userId: string | null | undefined,
  testId: string,
): Promise<MockTestDraft | null> => {
  const all = await readAllTestDrafts(userId);
  return all[testId] ?? null;
};

export const saveTestDraft = async (
  userId: string | null | undefined,
  draft: MockTestDraft,
): Promise<void> => {
  try {
    const all = await readAllTestDrafts(userId);
    all[draft.testId] = draft;
    await AsyncStorage.setItem(keyForUser(userId), JSON.stringify(all));
  } catch {
    // non-fatal
  }
};

export const clearTestDraft = async (
  userId: string | null | undefined,
  testId: string,
): Promise<void> => {
  try {
    const all = await readAllTestDrafts(userId);
    if (!(testId in all)) return;
    delete all[testId];
    await AsyncStorage.setItem(keyForUser(userId), JSON.stringify(all));
  } catch {
    // non-fatal
  }
};
