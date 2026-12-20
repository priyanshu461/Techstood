export type TestCategory = 'topic' | 'chapter' | 'sectional' | 'full';

export const TEST_CATEGORY_OPTIONS: ReadonlyArray<{
  id: TestCategory;
  label: string;
  shortLabel: string;
  badgeBg: string;
  badgeText: string;
}> = [
  {
    id: 'topic',
    label: 'Topic Test',
    shortLabel: 'Topic',
    badgeBg: '#EFF6FF',
    badgeText: '#1D4ED8',
  },
  {
    id: 'chapter',
    label: 'Chapter Test',
    shortLabel: 'Chapter',
    badgeBg: '#F0FDF4',
    badgeText: '#15803D',
  },
  {
    id: 'sectional',
    label: 'Sectional Test',
    shortLabel: 'Sectional',
    badgeBg: '#FEF3C7',
    badgeText: '#B45309',
  },
  {
    id: 'full',
    label: 'Full Test',
    shortLabel: 'Full Mock',
    badgeBg: '#FEF2F2',
    badgeText: '#D9232D',
  },
];

const TEST_META_RE = /\s*\[TEST_META\]([\s\S]*?)\[\/TEST_META\]\s*/gi;

interface EmbeddedTestMeta {
  category?: TestCategory;
  subjects?: string[];
  isFeatured?: boolean;
  isCertificationTest?: boolean;
  passingPercent?: number;
}

const normalizeCategory = (raw?: string | null): TestCategory => {
  if (
    raw === 'topic' ||
    raw === 'chapter' ||
    raw === 'sectional' ||
    raw === 'full'
  ) {
    return raw;
  }
  return 'full';
};

const DEFAULT_CATEGORY_META = {
  id: 'full' as const,
  label: 'Full Test',
  shortLabel: 'Full Mock',
  badgeBg: '#FEF2F2',
  badgeText: '#D9232D',
};

export const getTestCategoryMeta = (cat: TestCategory) =>
  TEST_CATEGORY_OPTIONS.find((item) => item.id === cat) ??
  DEFAULT_CATEGORY_META;

export const extractTestMetadata = (test: {
  description?: string | null;
  category?: string | null;
  subjects_json?: unknown;
  is_featured?: boolean | null;
}): {
  cleanDescription: string;
  category: TestCategory;
  subjects: string[];
  isFeatured: boolean;
  isCertificationTest: boolean;
  passingPercent: number;
} => {
  const rawDesc = test.description ?? '';
  const cleanDescription = rawDesc.replace(TEST_META_RE, ' ').trim();

  let embedded: EmbeddedTestMeta = {};
  const match = rawDesc.match(/\[TEST_META\]([\s\S]*?)\[\/TEST_META\]/i);
  if (match?.[1]) {
    try {
      embedded = JSON.parse(match[1]) as EmbeddedTestMeta;
    } catch {
      embedded = {};
    }
  }

  const category = test.category
    ? normalizeCategory(test.category)
    : normalizeCategory(embedded.category);

  const rawSubjects =
    Array.isArray(test.subjects_json) && test.subjects_json.length > 0
      ? test.subjects_json
      : Array.isArray(embedded.subjects)
        ? embedded.subjects
        : [];

  const subjects = Array.from(
    new Set(
      rawSubjects
        .map((s) => String(s ?? '').trim())
        .filter(Boolean),
    ),
  );

  const isFeatured =
    typeof test.is_featured === 'boolean'
      ? test.is_featured
      : Boolean(embedded.isFeatured);

  const isCertificationTest = Boolean(embedded.isCertificationTest);
  const passingPercent =
    typeof embedded.passingPercent === 'number' &&
    embedded.passingPercent >= 1 &&
    embedded.passingPercent <= 100
      ? Math.round(embedded.passingPercent)
      : 60;

  return {
    cleanDescription,
    category,
    subjects,
    isFeatured,
    isCertificationTest,
    passingPercent,
  };
};

export const encodeTestDescriptionWithMeta = (params: {
  cleanDescription: string;
  category: TestCategory;
  subjects: string[];
  isFeatured: boolean;
  isCertificationTest?: boolean;
  passingPercent?: number;
}): string => {
  const clean = (params.cleanDescription || '').replace(TEST_META_RE, ' ').trim();
  const subjects = Array.from(
    new Set(params.subjects.map((s) => s.trim()).filter(Boolean)),
  );
  const meta: EmbeddedTestMeta = {
    category: params.category,
    subjects,
    isFeatured: params.isFeatured,
    ...(params.isCertificationTest
      ? {
          isCertificationTest: true,
          passingPercent: Math.max(
            1,
            Math.min(100, Math.round(params.passingPercent ?? 60)),
          ),
        }
      : {}),
  };
  const tag = `[TEST_META]${JSON.stringify(meta)}[/TEST_META]`;
  return clean ? `${clean}\n${tag}` : tag;
};
