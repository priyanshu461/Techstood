export interface CourseSubjectItem {
  id: string;
  name: string;
  topics: string[];
  teacherId?: string | null;
  teacherName?: string | null;
}

export interface ClassAssignmentMeta {
  subject?: string;
  teacherId?: string | null;
  teacherName?: string | null;
}

interface EmbeddedCourseMeta {
  validityDays?: number;
  subjects?: CourseSubjectItem[];
  classAssignments?: Record<string, ClassAssignmentMeta>;
}

const VALIDITY_TAG_RE = /\s*\[VALIDITY_DAYS:(\d+)\]\s*/gi;
const COURSE_META_RE = /\s*\[COURSE_META\]([\s\S]*?)\[\/COURSE_META\]\s*/gi;

export const stripCourseMetaTags = (raw?: string | null): string =>
  (raw ?? '')
    .replace(COURSE_META_RE, ' ')
    .replace(VALIDITY_TAG_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const extractCourseMetadata = (course: {
  description?: string | null;
  validity_days?: number | null;
  subjects_json?: unknown;
}): {
  cleanDescription: string;
  validityDays: number;
  subjects: CourseSubjectItem[];
  classAssignments: Record<string, ClassAssignmentMeta>;
} => {
  const rawDesc = course.description ?? '';
  const cleanDescription = rawDesc
    .replace(COURSE_META_RE, ' ')
    .replace(VALIDITY_TAG_RE, ' ')
    .trim();

  let embedded: EmbeddedCourseMeta = {};
  const metaMatch = rawDesc.match(/\[COURSE_META\]([\s\S]*?)\[\/COURSE_META\]/i);
  if (metaMatch?.[1]) {
    try {
      embedded = JSON.parse(metaMatch[1]) as EmbeddedCourseMeta;
    } catch {
      embedded = {};
    }
  }

  let validityDays = 365;
  if (
    typeof course.validity_days === 'number' &&
    !Number.isNaN(course.validity_days) &&
    course.validity_days >= 0
  ) {
    validityDays = Math.floor(course.validity_days);
  } else {
    const valMatch = rawDesc.match(/\[VALIDITY_DAYS:(\d+)\]/i);
    if (valMatch?.[1]) {
      validityDays = Math.max(0, Math.floor(Number(valMatch[1])));
    } else if (
      typeof embedded.validityDays === 'number' &&
      !Number.isNaN(embedded.validityDays) &&
      embedded.validityDays >= 0
    ) {
      validityDays = Math.floor(embedded.validityDays);
    }
  }

  const rawSubjects =
    Array.isArray(course.subjects_json) && course.subjects_json.length > 0
      ? course.subjects_json
      : Array.isArray(embedded.subjects)
        ? embedded.subjects
        : [];

  const subjects: CourseSubjectItem[] = [];
  const seenNames = new Set<string>();
  for (let i = 0; i < rawSubjects.length; i++) {
    const item = rawSubjects[i] as Partial<CourseSubjectItem> | string;
    const rawName = typeof item === 'string' ? item : item?.name ?? '';
    const name = rawName.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);

    const topicsRaw =
      typeof item === 'object' && item && Array.isArray(item.topics)
        ? item.topics
        : [];
    const topics = Array.from(
      new Set(
        topicsRaw
          .map((t) => String(t ?? '').trim())
          .filter(Boolean),
      ),
    );

    subjects.push({
      id:
        (typeof item === 'object' && item?.id) ||
        `sub-${i + 1}-${key.replace(/[^a-z0-9]+/g, '-')}`,
      name,
      topics,
      teacherId: typeof item === 'object' ? item?.teacherId ?? null : null,
      teacherName: typeof item === 'object' ? item?.teacherName ?? null : null,
    });
  }

  const classAssignments: Record<string, ClassAssignmentMeta> =
    embedded.classAssignments && typeof embedded.classAssignments === 'object'
      ? embedded.classAssignments
      : {};

  return {
    cleanDescription,
    validityDays,
    subjects,
    classAssignments,
  };
};

export const encodeCourseMetadataDescription = (params: {
  cleanDescription: string;
  validityDays: number;
  subjects?: CourseSubjectItem[];
  classAssignments?: Record<string, ClassAssignmentMeta>;
}): string => {
  const clean = stripCourseMetaTags(params.cleanDescription);
  const safeDays = Math.max(0, Math.floor(params.validityDays));
  const parts: string[] = [];
  if (clean) parts.push(clean);
  parts.push(`[VALIDITY_DAYS:${safeDays}]`);

  const subjects = (params.subjects ?? []).filter((s) => s.name.trim());
  const classAssignments = params.classAssignments ?? {};
  if (subjects.length > 0 || Object.keys(classAssignments).length > 0) {
    const payload: EmbeddedCourseMeta = {
      validityDays: safeDays,
      subjects,
      ...(Object.keys(classAssignments).length > 0 ? { classAssignments } : {}),
    };
    parts.push(`[COURSE_META]${JSON.stringify(payload)}[/COURSE_META]`);
  }

  return parts.join('\n').trim();
};

export const mergeSubjectsWithCoTeachers = (params: {
  courseSubjects: CourseSubjectItem[];
  coTeachers: Array<{
    teacher_id: string;
    subject_name: string;
    teacher?: { full_name?: string | null } | null;
  }>;
}): CourseSubjectItem[] => {
  const result = params.courseSubjects.map((s) => ({
    ...s,
    topics: [...s.topics],
  }));
  const byKey = new Map<string, CourseSubjectItem>();
  for (const sub of result) {
    byKey.set(sub.name.trim().toLowerCase(), sub);
  }

  for (const ct of params.coTeachers) {
    const name = (ct.subject_name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.teacherId) {
        existing.teacherId = ct.teacher_id;
        existing.teacherName = ct.teacher?.full_name ?? existing.teacherName ?? null;
      }
    } else {
      const added: CourseSubjectItem = {
        id: `ct-${ct.teacher_id.slice(0, 8)}-${key.replace(/[^a-z0-9]+/g, '-')}`,
        name,
        topics: [],
        teacherId: ct.teacher_id,
        teacherName: ct.teacher?.full_name ?? null,
      };
      result.push(added);
      byKey.set(key, added);
    }
  }

  return result;
};
