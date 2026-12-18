import type { MockQuestion, PollOption } from '@/types';

export type ExamLanguage = 'en' | 'hi' | 'both';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard';

export interface ParsedMockQuestion {
  id: string;
  testId: string;
  orderIndex: number;
  sectionName: string;
  difficulty: QuestionDifficulty;
  questionEn: string;
  questionHi: string;
  options: Array<PollOption & { labelHi?: string }>;
  correctOption: string;
  explanationEn: string;
  explanationHi: string;
  keyConcept: string;
}

const META_OPEN = '[TB_META]';
const META_CLOSE = '[/TB_META]';

interface EmbeddedMeta {
  section?: string;
  difficulty?: QuestionDifficulty;
  questionHi?: string;
  optionsHi?: Record<string, string>;
  explanationHi?: string;
  keyConcept?: string;
}

export const encodeQuestionExplanationWithMeta = (params: {
  explanationEn: string;
  sectionName?: string;
  difficulty?: QuestionDifficulty;
  questionHi?: string;
  optionsHi?: Record<string, string>;
  explanationHi?: string;
  keyConcept?: string;
}): string => {
  const cleanExp = (params.explanationEn || '').trim();
  const meta: EmbeddedMeta = {};
  if (params.sectionName && params.sectionName.trim() !== 'General') {
    meta.section = params.sectionName.trim();
  }
  if (params.difficulty && params.difficulty !== 'medium') {
    meta.difficulty = params.difficulty;
  }
  if (params.questionHi?.trim()) {
    meta.questionHi = params.questionHi.trim();
  }
  if (params.optionsHi && Object.values(params.optionsHi).some((v) => v.trim())) {
    meta.optionsHi = params.optionsHi;
  }
  if (params.explanationHi?.trim()) {
    meta.explanationHi = params.explanationHi.trim();
  }
  if (params.keyConcept?.trim()) {
    meta.keyConcept = params.keyConcept.trim();
  }

  if (Object.keys(meta).length === 0) {
    return cleanExp;
  }
  return `${cleanExp}\n${META_OPEN}${JSON.stringify(meta)}${META_CLOSE}`.trim();
};

export const parseMockQuestion = (raw: MockQuestion): ParsedMockQuestion => {
  const rawExp = raw.explanation ?? '';
  let cleanExp = rawExp;
  let embedded: EmbeddedMeta = {};

  const startIdx = rawExp.indexOf(META_OPEN);
  const endIdx = rawExp.indexOf(META_CLOSE);
  if (startIdx >= 0 && endIdx > startIdx) {
    const jsonPart = rawExp.slice(startIdx + META_OPEN.length, endIdx);
    cleanExp =
      `${rawExp.slice(0, startIdx)} ${rawExp.slice(endIdx + META_CLOSE.length)}`.trim();
    try {
      embedded = JSON.parse(jsonPart) as EmbeddedMeta;
    } catch {
      embedded = {};
    }
  }

  const hiMap = new Map<string, string>();
  if (Array.isArray(raw.options_hi_json)) {
    for (const o of raw.options_hi_json) {
      if (o?.id && o?.label) hiMap.set(o.id, o.label);
    }
  }
  if (embedded.optionsHi) {
    for (const [k, v] of Object.entries(embedded.optionsHi)) {
      if (v) hiMap.set(k, v);
    }
  }

  const options = (raw.options_json ?? []).map((opt) => ({
    ...opt,
    labelHi: opt.label_hi || hiMap.get(opt.id) || '',
  }));

  return {
    id: raw.id,
    testId: raw.test_id,
    orderIndex: raw.order_index,
    sectionName: raw.section_name?.trim() || embedded.section || 'General',
    difficulty: raw.difficulty || embedded.difficulty || 'medium',
    questionEn: raw.question_text,
    questionHi: raw.question_text_hi?.trim() || embedded.questionHi || '',
    options,
    correctOption: raw.correct_option,
    explanationEn: cleanExp,
    explanationHi: raw.explanation_hi?.trim() || embedded.explanationHi || '',
    keyConcept: raw.key_concept?.trim() || embedded.keyConcept || '',
  };
};
