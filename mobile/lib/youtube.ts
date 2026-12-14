/**
 * Extracts an 11-character YouTube Video ID from standard watch, live,
 * share (youtu.be), shorts, embed URLs, or a raw 11-character ID.
 */
export const extractYouTubeVideoId = (rawInput: string): string | null => {
  const input = rawInput.trim();
  if (!input) return null;

  if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
    return input;
  }

  const patterns = [
    /(?:youtu\.be\/)([A-Za-z0-9_-]{11})/i,
    /(?:youtube\.com\/live\/)([A-Za-z0-9_-]{11})/i,
    /(?:youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/i,
    /(?:youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/i,
    /[?&]v=([A-Za-z0-9_-]{11})/i,
  ];

  for (const regex of patterns) {
    const match = input.match(regex);
    if (match?.[1]) {
      return match[1];
    }
  }

  return null;
};
