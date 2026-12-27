type Snippet = {
  text: string;
  offset: number;
  partial: boolean;
};

const SNIPPET_CODE_POINTS = 320;
const MAP_CHUNK_CODE_POINTS = 256;
const COMBINING_MARK = /^\p{M}$/u;

/**
 * Finds the first literal, case-insensitive, NFC-normalized and accent-sensitive
 * occurrence of `query` in `text` and returns a bounded excerpt around it.
 * Offsets are counted in original Unicode code points.
 */
export function findSnippet(text: string, query: string): Snippet | undefined {
  if (!query) return undefined;
  const needle = normalizeForComparison(query);
  if (!needle) return undefined;

  const haystack = normalizeForComparison(text);
  const matchIndex = haystack.indexOf(needle);
  if (matchIndex < 0) return undefined;

  if (text.length <= SNIPPET_CODE_POINTS) {
    return { text, offset: 0, partial: false };
  }

  const matchStart = locateOriginalCodePoint(text, matchIndex, "start");
  const matchEnd = locateOriginalCodePoint(
    text,
    matchIndex + needle.length,
    "end",
  );

  const totalCodePoints = countCodePointsIn(text, 0, text.length);
  const safeMatchEnd = Math.max(
    matchStart + 1,
    Math.min(matchEnd, totalCodePoints),
  );
  const matchLength = safeMatchEnd - matchStart;

  let windowStart: number;
  let windowEnd: number;
  if (matchLength >= SNIPPET_CODE_POINTS) {
    windowStart = matchStart;
    windowEnd = Math.min(totalCodePoints, windowStart + SNIPPET_CODE_POINTS);
  } else {
    const remaining = SNIPPET_CODE_POINTS - matchLength;
    windowStart = matchStart - Math.floor(remaining / 2);
    windowEnd = windowStart + SNIPPET_CODE_POINTS;
    if (windowStart < 0) {
      windowStart = 0;
      windowEnd = Math.min(totalCodePoints, SNIPPET_CODE_POINTS);
    } else if (windowEnd > totalCodePoints) {
      windowEnd = totalCodePoints;
      windowStart = Math.max(0, windowEnd - SNIPPET_CODE_POINTS);
    }
  }

  const startUtf16 = advanceCodePoints(text, 0, windowStart);
  const endUtf16 = advanceCodePoints(text, startUtf16, windowEnd - windowStart);

  return {
    text: text.slice(startUtf16, endUtf16),
    offset: windowStart,
    partial: windowStart > 0 || windowEnd < totalCodePoints,
  };
}

function normalizeForComparison(value: string): string {
  return value.normalize("NFC").toLowerCase();
}

function advanceCodePoints(text: string, index: number, count: number): number {
  let position = index;
  let remaining = count;
  while (position < text.length && remaining > 0) {
    const codePoint = text.codePointAt(position)!;
    position += codePoint > 0xffff ? 2 : 1;
    remaining--;
  }
  return position;
}

function countCodePointsIn(text: string, start: number, end: number): number {
  let count = 0;
  let position = start;
  while (position < end) {
    const codePoint = text.codePointAt(position)!;
    position += codePoint > 0xffff ? 2 : 1;
    count++;
  }
  return count;
}

function chunkEnd(text: string, start: number): number {
  let end = advanceCodePoints(text, start, MAP_CHUNK_CODE_POINTS);
  while (end < text.length) {
    const codePoint = text.codePointAt(end)!;
    if (!continuesNormalizationSegment(codePoint)) break;
    end += codePoint > 0xffff ? 2 : 1;
  }
  return end;
}

function continuesNormalizationSegment(codePoint: number): boolean {
  if (codePoint >= 0x1160 && codePoint <= 0x11ff) return true;
  if (codePoint >= 0xd7b0 && codePoint <= 0xd7fb) return true;
  return COMBINING_MARK.test(String.fromCodePoint(codePoint));
}

/**
 * Maps a UTF-16 index in the NFC/lowercased haystack back to an original
 * code-point boundary. Chunks are normalized only until the target is reached,
 * so no per-code-point mapping array is allocated for large documents.
 */
function locateOriginalCodePoint(
  text: string,
  targetUtf16: number,
  edge: "start" | "end",
): number {
  if (targetUtf16 <= 0) return 0;

  let originalIndex = 0;
  let originalCodePoints = 0;
  let normalizedIndex = 0;

  while (originalIndex < text.length) {
    const end = chunkEnd(text, originalIndex);
    const chunk = text.slice(originalIndex, end);
    const outputEnd = normalizedIndex + normalizeForComparison(chunk).length;
    if (targetUtf16 <= outputEnd) {
      return (
        originalCodePoints +
        locateWithinChunk(chunk, targetUtf16 - normalizedIndex, edge)
      );
    }

    originalCodePoints += countCodePointsIn(chunk, 0, chunk.length);
    normalizedIndex = outputEnd;
    originalIndex = end;
  }

  return originalCodePoints;
}

function locateWithinChunk(
  chunk: string,
  targetUtf16: number,
  edge: "start" | "end",
): number {
  if (targetUtf16 <= 0) return 0;

  let low = 0;
  let high = chunk.length;
  while (low < high) {
    // Bracket the code point containing the midpoint, including either surrogate.
    const mid = Math.floor((low + high) / 2);
    const before =
      mid > low && chunk.codePointAt(mid - 1)! > 0xffff ? mid - 1 : mid;
    const after = advanceCodePoints(chunk, before, 1);
    const prefixEnd = edge === "start" ? after : before;
    const length = normalizeForComparison(chunk.slice(0, prefixEnd)).length;
    if (length < targetUtf16 || (edge === "start" && length === targetUtf16)) {
      low = after;
    } else {
      high = before;
    }
  }
  return countCodePointsIn(chunk, 0, low);
}
