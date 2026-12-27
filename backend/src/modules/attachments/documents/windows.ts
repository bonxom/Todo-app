import type { AttachmentView } from "../attachment.types.js";
import {
  failure,
  type Cursor,
  type DocumentRequest,
  type DocumentSource,
  type Failure,
  type ReadArgs,
  type SearchArgs,
  type WindowItem,
  type WindowResult,
} from "./contract.js";
import { findSnippet } from "./snippet.js";

const READ_CODE_POINT_CAP = 12_000;
const READ_UNIT_CAP = 500;
const READ_PAGE_CAP = 10;
const SEARCH_UNIT_CAP = 10_000;
const SEARCH_PAGE_CAP = 25;
const SEARCH_HIT_CAP = 20;
const SEARCH_QUERY_CODE_POINT_CAP = 200;

type ReadCandidate = {
  unit: number;
  offset: number;
  text: string;
  partial: boolean;
  cpLength: number;
  unitDone: boolean;
};

export async function selectWindow(
  source: DocumentSource,
  request: DocumentRequest,
  file: AttachmentView,
  remainingChars: number,
  signal: AbortSignal,
): Promise<WindowResult | Failure> {
  signal.throwIfAborted();
  if (request.tool === "read_attachment") {
    return selectReadWindow(source, request.args, file, remainingChars, signal);
  }
  return selectSearchWindow(source, request.args, file, remainingChars, signal);
}

async function selectReadWindow(
  source: DocumentSource,
  args: ReadArgs,
  file: AttachmentView,
  remainingChars: number,
  signal: AbortSignal,
): Promise<WindowResult | Failure> {
  if (args.start !== undefined && !isPositiveSafeInteger(args.start)) {
    return failure("ATTACHMENT_RANGE_INVALID");
  }
  if (args.end !== undefined && !isPositiveSafeInteger(args.end)) {
    return failure("ATTACHMENT_RANGE_INVALID");
  }
  const rangeStart = args.start ?? 1;
  if (args.end !== undefined && rangeStart > args.end) {
    return failure("ATTACHMENT_RANGE_INVALID");
  }

  const total = source.total;
  let cursorUnit: number | undefined;
  let cursorOffset = 0;
  if (args.cursor !== undefined) {
    const cursor = args.cursor;
    if (
      !cursor ||
      typeof cursor !== "object" ||
      !isPositiveSafeInteger(cursor.unit) ||
      !isNonNegativeSafeInteger(cursor.offset)
    ) {
      return failure("ATTACHMENT_RANGE_INVALID");
    }
    if (
      cursor.unit < rangeStart ||
      (args.end !== undefined && cursor.unit > args.end)
    ) {
      return failure("ATTACHMENT_RANGE_INVALID");
    }
    if (total !== null && cursor.unit > total) {
      return failure("ATTACHMENT_RANGE_INVALID");
    }
    cursorUnit = cursor.unit;
    cursorOffset = cursor.offset;
  }

  const effectiveStart = cursorUnit ?? rangeStart;
  if (total === 0) {
    if (
      args.start !== undefined ||
      args.end !== undefined ||
      args.cursor !== undefined
    ) {
      return failure("ATTACHMENT_RANGE_INVALID");
    }
  } else if (total !== null && effectiveStart > total) {
    return failure("ATTACHMENT_RANGE_INVALID");
  }
  const effectiveEnd =
    total !== null ? Math.min(args.end ?? total, total) : (args.end ?? null);
  if (effectiveEnd !== null && effectiveStart > effectiveEnd) {
    return failure("ATTACHMENT_RANGE_INVALID");
  }

  const unitCap = source.unit === "page" ? READ_PAGE_CAP : READ_UNIT_CAP;
  const iterator = source.units(effectiveStart, signal)[Symbol.asyncIterator]();
  const candidates: ReadCandidate[] = [];
  const unreadablePages: number[] = [];
  let unitsCollected = 0;
  let usedCodePoints = 0;
  let lastUnit: number | undefined;
  let sawExtractable = false;
  let reachedEnd = false;
  let stoppedByCap = false;
  let stoppedMidUnit = false;
  let midUnitCursor: Cursor | null = null;
  let nextCursor: Cursor | null = null;

  try {
    while (true) {
      if (unitsCollected >= unitCap || usedCodePoints >= READ_CODE_POINT_CAP) {
        stoppedByCap = true;
        break;
      }
      signal.throwIfAborted();
      const step = await iterator.next();
      signal.throwIfAborted();
      if (step.done) {
        reachedEnd = true;
        break;
      }
      const row = step.value;
      if (row.unit < effectiveStart) continue;
      if (effectiveEnd !== null && row.unit > effectiveEnd) {
        reachedEnd = true;
        break;
      }

      const cpLength = codePointLength(row.text);
      const rowOffset =
        cursorUnit !== undefined && row.unit === cursorUnit ? cursorOffset : 0;
      if (rowOffset > 0 && rowOffset >= cpLength) {
        return failure("ATTACHMENT_RANGE_INVALID");
      }

      const unreadable =
        row.unreadable === true ||
        (source.unit === "page" && row.text.trim().length === 0);
      if (unreadable) {
        if (source.unit === "page") unreadablePages.push(row.unit);
        lastUnit = row.unit;
        unitsCollected++;
        if (effectiveEnd !== null && row.unit >= effectiveEnd) {
          reachedEnd = true;
          break;
        }
        continue;
      }

      if (row.text.length > 0 || source.unit !== "page") {
        sawExtractable = true;
      }
      unitsCollected++;
      lastUnit = row.unit;
      const take = Math.min(
        READ_CODE_POINT_CAP - usedCodePoints,
        cpLength - rowOffset,
      );
      const text = take > 0 ? sliceCodePoints(row.text, rowOffset, take) : "";
      const unitDone = rowOffset + take >= cpLength;
      const partial = rowOffset > 0 || !unitDone;
      candidates.push({
        unit: row.unit,
        offset: rowOffset,
        text,
        partial,
        cpLength: take,
        unitDone,
      });
      usedCodePoints += take;

      if (!unitDone) {
        stoppedMidUnit = true;
        midUnitCursor = { unit: row.unit, offset: rowOffset + take };
        break;
      }
      if (effectiveEnd !== null && row.unit >= effectiveEnd) {
        reachedEnd = true;
        break;
      }
    }

    if (stoppedMidUnit) {
      nextCursor = midUnitCursor;
    } else if (!reachedEnd && stoppedByCap) {
      const nextUnit = (lastUnit ?? effectiveStart - 1) + 1;
      if (effectiveEnd !== null) {
        if (nextUnit <= effectiveEnd)
          nextCursor = { unit: nextUnit, offset: 0 };
      } else {
        const peek = await iterator.next();
        signal.throwIfAborted();
        if (!peek.done) nextCursor = { unit: nextUnit, offset: 0 };
      }
    }
  } finally {
    try {
      await iterator.return?.();
    } catch {
      // Iteration cleanup must not mask parser or cancellation errors.
    }
  }

  if (
    lastUnit === undefined &&
    (args.start !== undefined || args.cursor !== undefined)
  ) {
    return failure("ATTACHMENT_RANGE_INVALID");
  }

  if (!sawExtractable && nextCursor === null) {
    return failure("NO_EXTRACTABLE_TEXT");
  }

  const items: WindowItem[] = candidates.map((candidate) => ({
    unit: candidate.unit,
    offset: candidate.offset,
    text: candidate.text,
    partial: candidate.partial,
  }));
  const prefix: number[] = [0];
  for (const item of items) {
    prefix.push((prefix[prefix.length - 1] ?? 0) + jsonLength(item));
  }

  const collectionUnreadable = filterUnreadable(unreadablePages, nextCursor);
  const fullLength = serializedLength(
    baseWindow(file, source.unit, total, nextCursor, collectionUnreadable),
    prefix[items.length] ?? 0,
    items.length,
  );
  if (fullLength <= remainingChars) {
    return buildWindowResult(
      file,
      source.unit,
      total,
      items,
      nextCursor,
      collectionUnreadable,
    );
  }

  const fitFragment = (
    k: number,
    candidate: ReadCandidate,
  ): WindowResult | undefined => {
    const maxLength = candidate.unitDone
      ? candidate.cpLength - 1
      : candidate.cpLength;
    if (maxLength < 1) return undefined;
    const prefixLength = prefix[k] ?? 0;
    let low = 1;
    let high = maxLength;
    let bestItem: WindowItem | undefined;
    let bestCursor: Cursor | undefined;
    let bestUnreadable: number[] | undefined;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const text = sliceCodePoints(candidate.text, 0, mid);
      const cursor = {
        unit: candidate.unit,
        offset: candidate.offset + mid,
      };
      const unreadable = filterUnreadable(unreadablePages, cursor);
      const item: WindowItem = {
        unit: candidate.unit,
        offset: candidate.offset,
        text,
        partial: true,
      };
      const length = serializedLength(
        baseWindow(file, source.unit, total, cursor, unreadable),
        prefixLength + jsonLength(item),
        k + 1,
      );
      if (length <= remainingChars) {
        bestItem = item;
        bestCursor = cursor;
        bestUnreadable = unreadable;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    if (!bestItem || !bestCursor || !bestUnreadable) return undefined;
    return buildWindowResult(
      file,
      source.unit,
      total,
      [...items.slice(0, k), bestItem],
      bestCursor,
      bestUnreadable,
    );
  };

  for (let k = items.length - 1; k >= 0; k--) {
    const candidate = candidates[k];
    if (!candidate) continue;
    const cursorK: Cursor = {
      unit: candidate.unit,
      offset: candidate.offset,
    };
    const unreadableK = filterUnreadable(unreadablePages, cursorK);
    const lengthK = serializedLength(
      baseWindow(file, source.unit, total, cursorK, unreadableK),
      prefix[k] ?? 0,
      k,
    );
    if (k > 0) {
      if (lengthK > remainingChars) continue;
      const shrunk = fitFragment(k, candidate);
      if (shrunk) return shrunk;
      return buildWindowResult(
        file,
        source.unit,
        total,
        items.slice(0, k),
        cursorK,
        unreadableK,
      );
    }
    const shrunk = fitFragment(0, candidate);
    if (shrunk) return shrunk;
    return failure("ATTACHMENT_BUDGET_EXHAUSTED");
  }

  return failure("ATTACHMENT_BUDGET_EXHAUSTED");
}

async function selectSearchWindow(
  source: DocumentSource,
  args: SearchArgs,
  file: AttachmentView,
  remainingChars: number,
  signal: AbortSignal,
): Promise<WindowResult | Failure> {
  if (typeof args.query !== "string") {
    return failure("INVALID_TOOL_ARGUMENTS");
  }
  const query = args.query.trim();
  if (
    query.length === 0 ||
    query.includes("\n") ||
    query.includes("\r") ||
    codePointLength(query) > SEARCH_QUERY_CODE_POINT_CAP
  ) {
    return failure("INVALID_TOOL_ARGUMENTS");
  }

  const total = source.total;
  let startUnit = 1;
  if (args.cursor !== undefined) {
    const cursor = args.cursor;
    if (
      !cursor ||
      typeof cursor !== "object" ||
      !isPositiveSafeInteger(cursor.unit) ||
      !isNonNegativeSafeInteger(cursor.offset) ||
      cursor.offset !== 0
    ) {
      return failure("ATTACHMENT_RANGE_INVALID");
    }
    if (total !== null && cursor.unit > total) {
      return failure("ATTACHMENT_RANGE_INVALID");
    }
    startUnit = cursor.unit;
  }
  if (
    total === 0
      ? args.cursor !== undefined
      : total !== null && startUnit > total
  ) {
    return failure("ATTACHMENT_RANGE_INVALID");
  }

  const scanCap = source.unit === "page" ? SEARCH_PAGE_CAP : SEARCH_UNIT_CAP;
  const iterator = source.units(startUnit, signal)[Symbol.asyncIterator]();
  const hits: WindowItem[] = [];
  const unreadablePages: number[] = [];
  let unitsScanned = 0;
  let lastUnit: number | undefined;
  let sawExtractable = false;
  let reachedEnd = false;
  let nextCursor: Cursor | null = null;

  try {
    while (true) {
      if (unitsScanned >= scanCap || hits.length >= SEARCH_HIT_CAP) break;
      signal.throwIfAborted();
      const step = await iterator.next();
      signal.throwIfAborted();
      if (step.done) {
        reachedEnd = true;
        break;
      }
      const row = step.value;
      if (row.unit < startUnit) continue;
      lastUnit = row.unit;
      unitsScanned++;

      const unreadable =
        row.unreadable === true ||
        (source.unit === "page" && row.text.trim().length === 0);
      if (unreadable) {
        if (source.unit === "page") unreadablePages.push(row.unit);
        continue;
      }
      if (row.text.length > 0 || source.unit !== "page") {
        sawExtractable = true;
      }
      const snippet = findSnippet(row.text, query);
      if (snippet) {
        hits.push({
          unit: row.unit,
          offset: snippet.offset,
          text: snippet.text,
          partial: snippet.partial,
        });
      }
    }

    if (
      !reachedEnd &&
      (unitsScanned >= scanCap || hits.length >= SEARCH_HIT_CAP)
    ) {
      const nextUnit = (lastUnit ?? startUnit - 1) + 1;
      if (total !== null) {
        if (nextUnit <= total) nextCursor = { unit: nextUnit, offset: 0 };
      } else {
        const peek = await iterator.next();
        signal.throwIfAborted();
        if (!peek.done) nextCursor = { unit: nextUnit, offset: 0 };
      }
    }
  } finally {
    try {
      await iterator.return?.();
    } catch {
      // Iteration cleanup must not mask parser or cancellation errors.
    }
  }

  if (lastUnit === undefined && args.cursor !== undefined) {
    return failure("ATTACHMENT_RANGE_INVALID");
  }

  if (!sawExtractable && nextCursor === null) {
    return failure("NO_EXTRACTABLE_TEXT");
  }

  const prefix: number[] = [0];
  for (const item of hits) {
    prefix.push((prefix[prefix.length - 1] ?? 0) + jsonLength(item));
  }

  const collectionUnreadable = filterUnreadable(unreadablePages, nextCursor);
  const fullLength = serializedLength(
    baseWindow(file, source.unit, total, nextCursor, collectionUnreadable),
    prefix[hits.length] ?? 0,
    hits.length,
  );
  if (fullLength <= remainingChars) {
    return buildWindowResult(
      file,
      source.unit,
      total,
      hits,
      nextCursor,
      collectionUnreadable,
    );
  }

  if (hits.length === 0) return failure("ATTACHMENT_BUDGET_EXHAUSTED");

  for (let k = hits.length - 1; k >= 0; k--) {
    const hit = hits[k];
    if (!hit) continue;
    const cursorK: Cursor = { unit: hit.unit, offset: 0 };
    const unreadableK = filterUnreadable(unreadablePages, cursorK);
    const lengthK = serializedLength(
      baseWindow(file, source.unit, total, cursorK, unreadableK),
      prefix[k] ?? 0,
      k,
    );
    if (k > 0 && lengthK <= remainingChars) {
      return buildWindowResult(
        file,
        source.unit,
        total,
        hits.slice(0, k),
        cursorK,
        unreadableK,
      );
    }
    if (k === 0 && lengthK <= remainingChars && cursorK.unit > startUnit) {
      return buildWindowResult(
        file,
        source.unit,
        total,
        [],
        cursorK,
        unreadableK,
      );
    }
  }

  return failure("ATTACHMENT_BUDGET_EXHAUSTED");
}

function baseWindow(
  file: AttachmentView,
  unit: WindowResult["unit"],
  total: number | null,
  nextCursor: Cursor | null,
  unreadablePages: number[],
): Omit<WindowResult, "items"> {
  return {
    ok: true,
    attachmentId: file.id,
    name: file.name,
    unit,
    total,
    hasMore: nextCursor !== null,
    nextCursor,
    unreadablePages,
    untrusted: true,
  };
}

function buildWindowResult(
  file: AttachmentView,
  unit: WindowResult["unit"],
  total: number | null,
  items: WindowItem[],
  nextCursor: Cursor | null,
  unreadablePages: number[],
): WindowResult {
  return {
    ok: true,
    attachmentId: file.id,
    name: file.name,
    unit,
    total,
    items,
    hasMore: nextCursor !== null,
    nextCursor,
    unreadablePages,
    untrusted: true,
  };
}

function serializedLength(
  base: Omit<WindowResult, "items">,
  itemChars: number,
  itemCount: number,
): number {
  const emptyLength = jsonLength({ ...base, items: [] });
  return itemCount === 0
    ? emptyLength
    : emptyLength + itemChars + itemCount - 1;
}

function filterUnreadable(
  unreadablePages: number[],
  nextCursor: Cursor | null,
): number[] {
  if (nextCursor === null) return unreadablePages;
  return unreadablePages.filter((unit) => unit < nextCursor.unit);
}

function jsonLength(value: unknown): number {
  return (JSON.stringify(value) ?? "").length;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function codePointLength(text: string): number {
  let count = 0;
  let index = 0;
  while (index < text.length) {
    const codePoint = text.codePointAt(index)!;
    index += codePoint > 0xffff ? 2 : 1;
    count++;
  }
  return count;
}

function sliceCodePoints(text: string, start: number, count: number): string {
  let index = 0;
  let remainingStart = start;
  while (index < text.length && remainingStart > 0) {
    const codePoint = text.codePointAt(index)!;
    index += codePoint > 0xffff ? 2 : 1;
    remainingStart--;
  }
  let end = index;
  let remaining = count;
  while (end < text.length && remaining > 0) {
    const codePoint = text.codePointAt(end)!;
    end += codePoint > 0xffff ? 2 : 1;
    remaining--;
  }
  return text.slice(index, end);
}
