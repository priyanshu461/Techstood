import assert from 'node:assert/strict';
import test from 'node:test';
import {
  encodeCourseMetadataDescription,
  extractCourseMetadata,
  mergeSubjectsWithCoTeachers,
} from '../courseSubjects';
import { extractValidityFromCourse } from '../courseValidity';
import {
  encodeTestDescriptionWithMeta,
  extractTestMetadata,
} from '../testConfig';

test('encodes and extracts dynamic batch subjects, topics and validity cleanly', () => {
  const encoded = encodeCourseMetadataDescription({
    cleanDescription: 'Complete UPSC & State PCS Foundation Batch',
    validityDays: 365,
    subjects: [
      {
        id: 'sub-1',
        name: 'Indian Polity',
        topics: ['Fundamental Rights', 'Parliament'],
        teacherId: '11111111-1111-4111-8111-111111111111',
        teacherName: 'Amit Sir',
      },
    ],
    classAssignments: {
      'sess-1': {
        subject: 'Indian Polity',
        teacherId: '11111111-1111-4111-8111-111111111111',
        teacherName: 'Amit Sir',
      },
    },
  });

  const parsed = extractCourseMetadata({ description: encoded });
  assert.equal(
    parsed.cleanDescription,
    'Complete UPSC & State PCS Foundation Batch',
  );
  assert.equal(parsed.validityDays, 365);
  assert.equal(parsed.subjects.length, 1);
  assert.ok(parsed.subjects[0]);
  assert.equal(parsed.subjects[0].name, 'Indian Polity');
  assert.deepEqual(parsed.subjects[0].topics, [
    'Fundamental Rights',
    'Parliament',
  ]);
  assert.equal(parsed.classAssignments['sess-1']?.subject, 'Indian Polity');

  // Legacy validity helper must strip [COURSE_META] cleanly too
  const legacyValidity = extractValidityFromCourse({ description: encoded });
  assert.equal(legacyValidity.validityDays, 365);
  assert.equal(
    legacyValidity.cleanDescription,
    'Complete UPSC & State PCS Foundation Batch',
  );
});

test('merges course subjects with course_teachers without duplicates', () => {
  const merged = mergeSubjectsWithCoTeachers({
    courseSubjects: [
      { id: '1', name: 'Physics', topics: ['Optics'], teacherId: null },
    ],
    coTeachers: [
      {
        teacher_id: '22222222-2222-4222-8222-222222222222',
        subject_name: 'Physics',
        teacher: { full_name: 'Dr. Verma' },
      },
      {
        teacher_id: '33333333-3333-4333-8333-333333333333',
        subject_name: 'Chemistry',
        teacher: { full_name: 'Neha Maam' },
      },
    ],
  });

  assert.equal(merged.length, 2);
  assert.ok(merged[0]);
  assert.ok(merged[1]);
  assert.equal(merged[0].teacherName, 'Dr. Verma');
  assert.equal(merged[1].name, 'Chemistry');
  assert.equal(merged[1].teacherName, 'Neha Maam');
});

test('encodes and parses dynamic mock test category, subjects and featured flag', () => {
  const desc = encodeTestDescriptionWithMeta({
    cleanDescription: 'Based on latest 2026 exam pattern',
    category: 'sectional',
    subjects: ['Thermodynamics', 'Optics'],
    isFeatured: true,
  });

  const parsed = extractTestMetadata({ description: desc });
  assert.equal(parsed.cleanDescription, 'Based on latest 2026 exam pattern');
  assert.equal(parsed.category, 'sectional');
  assert.deepEqual(parsed.subjects, ['Thermodynamics', 'Optics']);
  assert.equal(parsed.isFeatured, true);
});
