const PRINT_FLAG_RE = /#allow_print=(0|1)$/i;

export const isLessonPdfPrintable = (lesson: {
  allow_print?: boolean | null;
  pdf_notes_url?: string | null;
}): boolean => {
  if (typeof lesson.allow_print === 'boolean') {
    if (lesson.allow_print) return true;
  }
  const url = lesson.pdf_notes_url ?? '';
  return /#allow_print=1$/i.test(url);
};

export const stripPrintFragment = (url: string): string =>
  (url || '').replace(PRINT_FLAG_RE, '').trim();

export const encodePdfUrlWithPrintFlag = (
  url: string,
  allowPrint: boolean,
): string => {
  const base = stripPrintFragment(url);
  if (!base) return '';
  return allowPrint ? `${base}#allow_print=1` : base;
};
