export const VALIDITY_PRESETS = [
  { label: '1 Month', days: 30 },
  { label: '3 Months', days: 90 },
  { label: '6 Months', days: 180 },
  { label: '1 Year', days: 365 },
  { label: '2 Years', days: 730 },
  { label: 'Lifetime', days: 0 },
] as const;

const VALIDITY_TAG_RE = /\s*\[VALIDITY_DAYS:(\d+)\]\s*/gi;
const COURSE_META_RE = /\s*\[COURSE_META\]([\s\S]*?)\[\/COURSE_META\]\s*/gi;

export const extractValidityFromCourse = (course: {
  validity_days?: number | null;
  description?: string | null;
}): { validityDays: number; cleanDescription: string } => {
  const rawDesc = course.description ?? '';
  const match = rawDesc.match(/\[VALIDITY_DAYS:(\d+)\]/i);
  const cleanDescription = rawDesc
    .replace(COURSE_META_RE, ' ')
    .replace(VALIDITY_TAG_RE, ' ')
    .trim();

  if (
    typeof course.validity_days === 'number' &&
    !Number.isNaN(course.validity_days) &&
    course.validity_days >= 0
  ) {
    return {
      validityDays: Math.floor(course.validity_days),
      cleanDescription,
    };
  }

  if (match?.[1]) {
    return {
      validityDays: Math.max(0, Math.floor(Number(match[1]))),
      cleanDescription,
    };
  }

  // Default 1 Year validity if unspecified
  return { validityDays: 365, cleanDescription };
};

export const attachValidityTagFallback = (
  cleanDesc: string,
  validityDays: number,
): string => {
  const stripped = cleanDesc.replace(VALIDITY_TAG_RE, ' ').trim();
  const safeDays = Math.max(0, Math.floor(validityDays));
  return stripped
    ? `${stripped}\n[VALIDITY_DAYS:${safeDays}]`
    : `[VALIDITY_DAYS:${safeDays}]`;
};

export const formatValidityLabel = (validityDays: number): string => {
  const safe = Math.max(0, Math.floor(validityDays));
  if (safe === 0) return 'Lifetime Access';
  if (safe === 30) return '1 Month Validity';
  if (safe === 90) return '3 Months Validity';
  if (safe === 180) return '6 Months Validity';
  if (safe === 365) return '1 Year Validity';
  if (safe === 730) return '2 Years Validity';
  if (safe % 365 === 0) return `${safe / 365} Years Validity`;
  if (safe % 30 === 0 && safe <= 360) return `${safe / 30} Months Validity`;
  return `${safe} Days Validity`;
};

export interface EnrollmentValidityInfo {
  validityDays: number;
  expiresAt: string | null;
  daysRemaining: number | null;
  isExpired: boolean;
  badgeText: string;
}

export const getEnrollmentValidityInfo = (params: {
  courseValidityDays?: number | null;
  courseDescription?: string | null;
  enrolledAt?: string | null;
  expiresAt?: string | null;
}): EnrollmentValidityInfo => {
  const { validityDays } = extractValidityFromCourse({
    validity_days: params.courseValidityDays,
    description: params.courseDescription,
  });

  if (validityDays === 0 && !params.expiresAt) {
    return {
      validityDays: 0,
      expiresAt: null,
      daysRemaining: null,
      isExpired: false,
      badgeText: 'Lifetime Access',
    };
  }

  let computedExpiresAt = params.expiresAt ?? null;
  if (!computedExpiresAt && params.enrolledAt && validityDays > 0) {
    const startMs = new Date(params.enrolledAt).getTime();
    if (!Number.isNaN(startMs)) {
      computedExpiresAt = new Date(
        startMs + validityDays * 24 * 60 * 60 * 1000,
      ).toISOString();
    }
  }

  if (!computedExpiresAt) {
    return {
      validityDays,
      expiresAt: null,
      daysRemaining: validityDays > 0 ? validityDays : null,
      isExpired: false,
      badgeText: formatValidityLabel(validityDays),
    };
  }

  const diffMs = new Date(computedExpiresAt).getTime() - Date.now();
  const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  const isExpired = diffMs <= 0;

  return {
    validityDays,
    expiresAt: computedExpiresAt,
    daysRemaining: Math.max(0, daysRemaining),
    isExpired,
    badgeText: isExpired
      ? 'Validity Expired'
      : daysRemaining <= 7
        ? `${daysRemaining}d Left`
        : `${daysRemaining} Days Left`,
  };
};
