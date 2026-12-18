import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attachValidityTagFallback,
  extractValidityFromCourse,
  formatValidityLabel,
  getEnrollmentValidityInfo,
} from '../courseValidity';
import {
  encodeQuestionExplanationWithMeta,
  parseMockQuestion,
} from '../testbookHelper';

test('extractValidityFromCourse reads column or fallback tag cleanly', () => {
  const fromCol = extractValidityFromCourse({
    validity_days: 180,
    description: 'Batch notes [VALIDITY_DAYS:365]',
  });
  assert.equal(fromCol.validityDays, 180);
  assert.equal(fromCol.cleanDescription, 'Batch notes');

  const tagged = attachValidityTagFallback('Live + Recorded', 90);
  const fromTag = extractValidityFromCourse({ description: tagged });
  assert.equal(fromTag.validityDays, 90);
  assert.equal(fromTag.cleanDescription, 'Live + Recorded');
  assert.equal(formatValidityLabel(0), 'Lifetime Access');
});

test('getEnrollmentValidityInfo calculates remaining days and expiration', () => {
  const now = Date.now();
  const active = getEnrollmentValidityInfo({
    courseValidityDays: 30,
    enrolledAt: new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString(),
  });
  assert.equal(active.isExpired, false);
  assert.ok((active.daysRemaining ?? 0) >= 24);

  const expired = getEnrollmentValidityInfo({
    courseValidityDays: 10,
    enrolledAt: new Date(now - 20 * 24 * 60 * 60 * 1000).toISOString(),
  });
  assert.equal(expired.isExpired, true);
  assert.equal(expired.badgeText, 'Validity Expired');
});

test('testbookHelper encodes and decodes bilingual section metadata safely', () => {
  const encoded = encodeQuestionExplanationWithMeta({
    explanationEn: 'Use formula A = P(1+r)^n',
    sectionName: 'Maths',
    questionHi: 'चक्रवृद्धि ब्याज ज्ञात करें',
    keyConcept: 'Compound Interest',
  });
  const parsed = parseMockQuestion({
    id: 'q1',
    test_id: 't1',
    question_text: 'Find compound interest',
    options_json: [
      { id: 'A', label: '100' },
      { id: 'B', label: '110' },
    ],
    correct_option: 'B',
    explanation: encoded,
    order_index: 1,
  });
  assert.equal(parsed.sectionName, 'Maths');
  assert.equal(parsed.questionHi, 'चक्रवृद्धि ब्याज ज्ञात करें');
  assert.equal(parsed.keyConcept, 'Compound Interest');
  assert.equal(parsed.explanationEn, 'Use formula A = P(1+r)^n');
});
