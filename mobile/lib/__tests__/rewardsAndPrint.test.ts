import assert from 'node:assert/strict';
import test from 'node:test';
import {
  encodePdfUrlWithPrintFlag,
  isLessonPdfPrintable,
  stripPrintFragment,
} from '../lessonPrintMeta';

const computeRewardPreviewDiscount = (
  orderAmountInr: number,
  balancePoints: number,
) => {
  if (orderAmountInr < 350) {
    return { eligible: false, discountInr: 0, pointsToRedeem: 0 };
  }
  const maxRupees = Math.floor(Math.max(0, balancePoints) / 100);
  if (maxRupees < 1) {
    return { eligible: false, discountInr: 0, pointsToRedeem: 0 };
  }
  const discountInr = Math.min(maxRupees, Math.floor(orderAmountInr));
  return { eligible: true, discountInr, pointsToRedeem: discountInr * 100 };
};

test('reward discount strictly enforces ₹350 minimum and 100 pts = ₹1 rate', () => {
  assert.deepEqual(computeRewardPreviewDiscount(349, 1000), {
    eligible: false,
    discountInr: 0,
    pointsToRedeem: 0,
  });
  assert.deepEqual(computeRewardPreviewDiscount(500, 99), {
    eligible: false,
    discountInr: 0,
    pointsToRedeem: 0,
  });
  assert.deepEqual(computeRewardPreviewDiscount(500, 350), {
    eligible: true,
    discountInr: 3,
    pointsToRedeem: 300,
  });
  assert.deepEqual(computeRewardPreviewDiscount(400, 50000), {
    eligible: true,
    discountInr: 400,
    pointsToRedeem: 40000,
  });
});

test('printable PDF metadata flag encodes and strips cleanly without breaking URLs', () => {
  const base = 'course-1/12345_notes.pdf';
  const locked = encodePdfUrlWithPrintFlag(base, false);
  const printable = encodePdfUrlWithPrintFlag(base, true);

  assert.equal(locked, base);
  assert.equal(printable, `${base}#allow_print=1`);
  assert.equal(isLessonPdfPrintable({ pdf_notes_url: locked }), false);
  assert.equal(isLessonPdfPrintable({ pdf_notes_url: printable }), true);
  assert.equal(
    isLessonPdfPrintable({ pdf_notes_url: locked, allow_print: true }),
    true,
  );
  assert.equal(stripPrintFragment(printable), base);
});
