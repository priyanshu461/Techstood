const VALIDITY_TAG_RE = /\s*\[VALIDITY_DAYS:(\d+)\]\s*/gi;
const COURSE_META_RE = /\s*\[COURSE_META\]([\s\S]*?)\[\/COURSE_META\]\s*/gi;

export const extractValidityDays = (course: {
  validity_days?: number | null;
  description?: string | null;
}): number => {
  if (
    typeof course.validity_days === 'number' &&
    !Number.isNaN(course.validity_days) &&
    course.validity_days >= 0
  ) {
    return Math.floor(course.validity_days);
  }
  const match = (course.description ?? '').match(/\[VALIDITY_DAYS:(\d+)\]/i);
  if (match?.[1]) {
    return Math.max(0, Math.floor(Number(match[1])));
  }
  return 365;
};

export const stripValidityTag = (description: string | null | undefined): string =>
  (description ?? '')
    .replace(COURSE_META_RE, ' ')
    .replace(VALIDITY_TAG_RE, ' ')
    .trim();

export const computeEnrollmentExpiryIso = (
  validityDays: number,
  fromDate = new Date(),
): string | null => {
  const safe = Math.max(0, Math.floor(validityDays));
  if (safe === 0) return null;
  return new Date(fromDate.getTime() + safe * 24 * 60 * 60 * 1000).toISOString();
};

export const isEnrollmentActiveAndValid = (params: {
  status?: string | null;
  enrolled_at?: string | null;
  expires_at?: string | null;
  courseValidityDays?: number | null;
  courseDescription?: string | null;
}): boolean => {
  if (params.status !== 'active') return false;
  if (params.expires_at) {
    return new Date(params.expires_at).getTime() > Date.now();
  }
  const days = extractValidityDays({
    validity_days: params.courseValidityDays,
    description: params.courseDescription,
  });
  if (days === 0 || !params.enrolled_at) return true;
  const expiryMs =
    new Date(params.enrolled_at).getTime() + days * 24 * 60 * 60 * 1000;
  return expiryMs > Date.now();
};
