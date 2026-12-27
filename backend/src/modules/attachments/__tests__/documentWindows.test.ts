import { describe, expect, it } from "vitest";

import type { AttachmentView } from "../attachment.types.js";
import type {
  Cursor,
  DocumentSource,
  Failure,
  ReadArgs,
  SearchArgs,
  SourceUnit,
  WindowResult,
} from "../documents/contract.js";
import { selectWindow } from "../documents/windows.js";

type Unit = DocumentSource["unit"];
type TestSource = DocumentSource & { readonly visited: number[] };

const attachmentId = "74d41021-c164-4250-b262-3d93dba7ebcf";
const file: AttachmentView = {
  id: attachmentId,
  name: "notes.txt",
  mimeType: "text/plain",
  size: 120,
};

function makeSource(
  unit: Unit,
  entries: (string | SourceUnit)[],
  options: {
    total?: number | null;
    errorAt?: number;
    onYield?: (unit: number) => void;
  } = {},
): TestSource {
  const rows = entries.map((entry, index) =>
    typeof entry === "string" ? { unit: index + 1, text: entry } : entry,
  );
  const total = options.total === undefined ? rows.length : options.total;
  const visited: number[] = [];
  return {
    unit,
    total,
    async *units(start, signal) {
      for (const row of rows) {
        if (row.unit < start) continue;
        signal.throwIfAborted();
        if (options.errorAt === row.unit) throw new Error("corrupt source");
        visited.push(row.unit);
        options.onYield?.(row.unit);
        yield row;
      }
    },
    async close() {
      // The session owns source lifetime; selectWindow must not close it.
    },
    visited,
  };
}

async function readWindow(
  source: TestSource,
  args: ReadArgs,
  remainingChars = 48_000,
  signal = AbortSignal.timeout(5000),
) {
  return selectWindow(
    source,
    { tool: "read_attachment", args },
    file,
    remainingChars,
    signal,
  );
}

async function searchWindow(
  source: TestSource,
  args: SearchArgs,
  remainingChars = 48_000,
  signal = AbortSignal.timeout(5000),
) {
  return selectWindow(
    source,
    { tool: "search_attachment", args },
    file,
    remainingChars,
    signal,
  );
}

function cpLength(text: string) {
  return Array.from(text).length;
}

function cpSlice(text: string, start: number, end = Infinity) {
  return Array.from(text).slice(start, end).join("");
}

function serializedLength(value: unknown) {
  return (JSON.stringify(value) ?? "").length;
}

function hasLoneSurrogate(text: string) {
  return /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(
    text,
  );
}

function expectCommon(
  window: WindowResult,
  unit: Unit,
  total: number | null,
  unreadablePages: number[] = [],
) {
  expect(window.attachmentId).toBe(attachmentId);
  expect(window.name).toBe(file.name);
  expect(window.unit).toBe(unit);
  expect(window.total).toBe(total);
  expect(window.unreadablePages).toEqual(unreadablePages);
  expect(window.untrusted).toBe(true);
  expect(window.hasMore).toBe(window.nextCursor !== null);
}

function unpack(result: WindowResult | Failure): WindowResult {
  if (!result.ok) throw new Error(`expected window, got ${result.code}`);
  return result;
}

describe("documentWindows reads", () => {
  it("reads short selections with defaults, overshoot clamping and metadata", async () => {
    const source = makeSource("line", ["alpha", "beta", "gamma"]);
    const all = unpack(await readWindow(source, { attachmentId }));
    expectCommon(all, "line", 3);
    expect(all.items).toEqual([
      { unit: 1, offset: 0, text: "alpha", partial: false },
      { unit: 2, offset: 0, text: "beta", partial: false },
      { unit: 3, offset: 0, text: "gamma", partial: false },
    ]);

    const clamped = unpack(
      await readWindow(source, { attachmentId, start: 2, end: 99 }),
    );
    expectCommon(clamped, "line", 3);
    expect(clamped.items.map((item) => item.unit)).toEqual([2, 3]);
    expect(clamped.items[0].text).toBe("beta");
  });

  it("uses Unicode code-point cursor offsets without splitting surrogate pairs", async () => {
    const text = "a😀e\u0301z";
    const source = makeSource("line", [text]);

    const fromStart = unpack(
      await readWindow(source, {
        attachmentId,
        cursor: { unit: 1, offset: 0 },
      }),
    );
    expect(fromStart.items).toEqual([
      { unit: 1, offset: 0, text, partial: false },
    ]);

    const resumed = unpack(
      await readWindow(source, {
        attachmentId,
        cursor: { unit: 1, offset: 2 },
      }),
    );
    expectCommon(resumed, "line", 1);
    expect(resumed.items).toEqual([
      { unit: 1, offset: 2, text: "e\u0301z", partial: true },
    ]);
    expect(resumed.nextCursor).toBeNull();
    expect(cpSlice(text, 0, 2) + resumed.items[0].text).toBe(text);

    const fromEmoji = unpack(
      await readWindow(source, {
        attachmentId,
        cursor: { unit: 1, offset: 1 },
      }),
    );
    expect(fromEmoji.items[0]).toMatchObject({
      unit: 1,
      offset: 1,
      text: "😀e\u0301z",
      partial: true,
    });
    expect(hasLoneSurrogate(fromEmoji.items[0].text)).toBe(false);

    const atEnd = await readWindow(source, {
      attachmentId,
      cursor: { unit: 1, offset: cpLength(text) },
    });
    expect(atEnd.ok).toBe(false);
    if (atEnd.ok) throw new Error("expected end offset to fail");
    expect(atEnd.code).toBe("ATTACHMENT_RANGE_INVALID");
  });

  it("splits oversized lines and CSV records at 12000 code points and resumes without loss", async () => {
    const lineText = `a${"😀".repeat(12005)}`;
    const first = unpack(
      await readWindow(makeSource("line", [lineText]), { attachmentId }),
    );
    expectCommon(first, "line", 1);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({
      unit: 1,
      offset: 0,
      partial: true,
    });
    expect(cpLength(first.items[0].text)).toBe(12000);
    expect(hasLoneSurrogate(first.items[0].text)).toBe(false);
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toEqual({ unit: 1, offset: 12000 });

    const second = unpack(
      await readWindow(makeSource("line", [lineText]), {
        attachmentId,
        cursor: first.nextCursor ?? undefined,
      }),
    );
    expectCommon(second, "line", 1);
    expect(second.items[0]).toMatchObject({ unit: 1, offset: 12000 });
    expect(second.items[0].partial).toBe(true);
    expect(second.hasMore).toBe(false);
    expect(second.nextCursor).toBeNull();
    expect(first.items[0].text + second.items[0].text).toBe(lineText);

    const exactLine = "😀".repeat(12000);
    const exact = unpack(
      await readWindow(makeSource("line", [exactLine]), { attachmentId }),
    );
    expect(exact.items).toEqual([
      { unit: 1, offset: 0, text: exactLine, partial: false },
    ]);
    expect(exact.hasMore).toBe(false);
    expect(exact.nextCursor).toBeNull();

    const recordText = `1,"${"x".repeat(12001)}"`;
    const recordFirst = unpack(
      await readWindow(makeSource("record", [recordText]), { attachmentId }),
    );
    expectCommon(recordFirst, "record", 1);
    expect(recordFirst.items[0]).toMatchObject({
      unit: 1,
      offset: 0,
      partial: true,
    });
    expect(cpLength(recordFirst.items[0].text)).toBe(12000);
    expect(recordFirst.nextCursor).toEqual({ unit: 1, offset: 12000 });
    const recordSecond = unpack(
      await readWindow(makeSource("record", [recordText]), {
        attachmentId,
        cursor: recordFirst.nextCursor ?? undefined,
      }),
    );
    expect(recordSecond.items[0]).toMatchObject({
      unit: 1,
      offset: 12000,
      partial: true,
    });
    expect(recordFirst.items[0].text + recordSecond.items[0].text).toBe(
      recordText,
    );
    expect(recordSecond.nextCursor).toBeNull();
  });

  it("caps lines and records at 500 units and handles exact EOF boundaries", async () => {
    for (const unit of ["line", "record"] as const) {
      const exactLines = Array.from(
        { length: 500 },
        (_, index) => `${unit} ${index + 1}`,
      );
      const exact = unpack(
        await readWindow(makeSource(unit, exactLines), { attachmentId }),
      );
      expectCommon(exact, unit, 500);
      expect(exact.items).toHaveLength(500);
      expect(exact.items[499]).toMatchObject({
        unit: 500,
        text: `${unit} 500`,
        partial: false,
      });
      expect(exact.hasMore).toBe(false);
      expect(exact.nextCursor).toBeNull();

      const over = makeSource(
        unit,
        Array.from({ length: 501 }, (_, index) => `${unit} ${index + 1}`),
      );
      const first = unpack(await readWindow(over, { attachmentId }));
      expectCommon(first, unit, 501);
      expect(first.items).toHaveLength(500);
      expect(first.items[0].unit).toBe(1);
      expect(first.items[499].unit).toBe(500);
      expect(first.hasMore).toBe(true);
      expect(first.nextCursor).toEqual({ unit: 501, offset: 0 });

      const rest = unpack(
        await readWindow(over, {
          attachmentId,
          cursor: first.nextCursor ?? undefined,
        }),
      );
      expectCommon(rest, unit, 501);
      expect(rest.items).toHaveLength(1);
      expect(rest.items[0]).toMatchObject({
        unit: 501,
        offset: 0,
        text: `${unit} 501`,
        partial: false,
      });
      expect(rest.hasMore).toBe(false);
      expect(rest.nextCursor).toBeNull();
    }
  });

  it("keeps total null for unknown source totals without reading outside the selected range", async () => {
    const partial = makeSource("line", ["a", "b", "c"], { total: null });
    const selected = unpack(
      await readWindow(partial, { attachmentId, start: 1, end: 2 }),
    );
    expectCommon(selected, "line", null);
    expect(selected.items.map((item) => item.unit)).toEqual([1, 2]);
    expect(selected.hasMore).toBe(false);
    expect(selected.nextCursor).toBeNull();
    expect(partial.visited).toEqual([1, 2]);

    const whole = unpack(
      await readWindow(makeSource("line", ["a", "b", "c"], { total: null }), {
        attachmentId,
      }),
    );
    expectCommon(whole, "line", null);
    expect(whole.items.map((item) => item.unit)).toEqual([1, 2, 3]);
    expect(whole.hasMore).toBe(false);
    expect(whole.nextCursor).toBeNull();

    const capped = unpack(
      await readWindow(
        makeSource(
          "line",
          Array.from({ length: 501 }, (_, index) => `line ${index + 1}`),
          { total: null },
        ),
        { attachmentId },
      ),
    );
    expectCommon(capped, "line", null);
    expect(capped.items).toHaveLength(500);
    expect(capped.hasMore).toBe(true);
    expect(capped.nextCursor).toEqual({ unit: 501, offset: 0 });
  });

  it("returns range failures for invalid selections and cursors", async () => {
    const source = makeSource("line", ["abc", "def", "ghi"]);
    const rangeFailures: ReadArgs[] = [
      { attachmentId, start: 0 },
      { attachmentId, start: -1 },
      { attachmentId, end: 0 },
      { attachmentId, start: 3, end: 2 },
      { attachmentId, start: 4 },
      { attachmentId, start: 1, end: 1, cursor: { unit: 2, offset: 0 } },
      { attachmentId, cursor: { unit: 0, offset: 0 } },
      { attachmentId, cursor: { unit: 4, offset: 0 } },
      { attachmentId, cursor: { unit: 1, offset: -1 } },
      { attachmentId, cursor: { unit: 1, offset: 3 } },
      { attachmentId, cursor: { unit: 1, offset: 99 } },
    ];
    for (const args of rangeFailures) {
      const result = await readWindow(source, args);
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("expected range failure");
      expect(result.code).toBe("ATTACHMENT_RANGE_INVALID");
    }

    const malformedFailures: ReadArgs[] = [
      { attachmentId, start: 1.5 },
      { attachmentId, end: 2.5 },
      { attachmentId, start: Number.MAX_SAFE_INTEGER + 1 },
      { attachmentId, start: Number.NaN },
      { attachmentId, cursor: { unit: 1.5, offset: 0 } },
      { attachmentId, cursor: { unit: 1, offset: 1.5 } },
      { attachmentId, cursor: { unit: 1, offset: Number.POSITIVE_INFINITY } },
    ];
    for (const args of malformedFailures) {
      const result = await readWindow(source, args);
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("expected malformed failure");
      expect(["ATTACHMENT_RANGE_INVALID", "INVALID_TOOL_ARGUMENTS"]).toContain(
        result.code,
      );
    }
  });

  it("accounts for escaped JSON and reconstructs reads across tight budgets", async () => {
    const lines = ['say "hi" \\ end', 'path C:\\tmp "x"', "last"];
    const full = unpack(
      await readWindow(makeSource("line", lines), { attachmentId }),
    );
    const budget = serializedLength(full);
    const exact = unpack(
      await readWindow(makeSource("line", lines), { attachmentId }, budget),
    );
    expect(exact).toEqual(full);
    expect(serializedLength(exact)).toBeLessThanOrEqual(budget);

    const pieces: Record<number, string> = {};
    let cursor: Cursor | undefined;
    for (let calls = 0; calls < 20; calls++) {
      const args: ReadArgs = cursor
        ? { attachmentId, cursor }
        : { attachmentId };
      const part = unpack(
        await readWindow(makeSource("line", lines), args, budget - 1),
      );
      expect(serializedLength(part)).toBeLessThanOrEqual(budget - 1);
      expect(part.items.length).toBeGreaterThan(0);
      for (const item of part.items) {
        expect(item.offset).toBe(cpLength(pieces[item.unit] ?? ""));
        pieces[item.unit] = (pieces[item.unit] ?? "") + item.text;
      }
      if (!part.hasMore) {
        expect(part.nextCursor).toBeNull();
        break;
      }
      if (!part.nextCursor) throw new Error("hasMore without nextCursor");
      cursor = part.nextCursor;
      if (calls === 19) throw new Error("read did not progress to EOF");
    }
    expect(pieces).toEqual({ 1: lines[0], 2: lines[1], 3: lines[2] });

    for (const remainingChars of [0, 1, 50]) {
      const tiny = await readWindow(
        makeSource("line", lines),
        { attachmentId },
        remainingChars,
      );
      expect(tiny.ok).toBe(false);
      if (tiny.ok) throw new Error("expected budget failure");
      expect(tiny.code).toBe("ATTACHMENT_BUDGET_EXHAUSTED");
    }
  });
});

describe("documentWindows search", () => {
  it("finds literal case-insensitive first matches in source order and aligns search to read", async () => {
    const lines = [
      "needle then needle",
      "nothing",
      "NEEDLE at start",
      "end needle",
    ];
    const result = unpack(
      await searchWindow(makeSource("line", lines), {
        attachmentId,
        query: "NeEdLe",
      }),
    );
    expectCommon(result, "line", 4);
    expect(result.items.map((item) => item.unit)).toEqual([1, 3, 4]);
    expect(result.items[0]).toMatchObject({
      unit: 1,
      offset: 0,
      text: lines[0],
      partial: false,
    });
    expect(result.items[1]).toMatchObject({
      unit: 3,
      offset: 0,
      text: lines[2],
      partial: false,
    });
    expect(result.items[2]).toMatchObject({
      unit: 4,
      offset: 0,
      text: lines[3],
      partial: false,
    });
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();

    const read = unpack(
      await readWindow(makeSource("line", lines), {
        attachmentId,
        start: 2,
        end: 4,
      }),
    );
    const hitUnit = result.items[1];
    expect(read.items.find((item) => item.unit === hitUnit.unit)?.text).toBe(
      hitUnit.text,
    );

    const continuation = unpack(
      await searchWindow(makeSource("line", lines), {
        attachmentId,
        query: "needle",
        cursor: { unit: 3, offset: 0 },
      }),
    );
    expect(continuation.items.map((item) => item.unit)).toEqual([3, 4]);

    const empty = unpack(
      await searchWindow(makeSource("line", ["alpha", "beta"]), {
        attachmentId,
        query: "gamma",
      }),
    );
    expectCommon(empty, "line", 2);
    expect(empty.items).toEqual([]);
    expect(empty.hasMore).toBe(false);
    expect(empty.nextCursor).toBeNull();
  });

  it("normalizes query and source for NFC comparison while preserving original offsets and accents", async () => {
    const sourceLines = ["Note: ha\u0301n cuo\u0301i", "Hán", "hóa"];
    const nfcHit = unpack(
      await searchWindow(makeSource("line", sourceLines), {
        attachmentId,
        query: "Hán",
      }),
    );
    expectCommon(nfcHit, "line", 3);
    expect(nfcHit.items.map((item) => item.unit)).toEqual([1, 2]);
    expect(nfcHit.items[0]).toMatchObject({
      unit: 1,
      offset: 0,
      text: sourceLines[0],
      partial: false,
    });

    const nfdQuery = unpack(
      await searchWindow(makeSource("line", sourceLines), {
        attachmentId,
        query: "ha\u0301n",
      }),
    );
    expect(nfdQuery.items.map((item) => item.unit)).toEqual([1, 2]);

    const accentStripped = unpack(
      await searchWindow(makeSource("line", sourceLines), {
        attachmentId,
        query: "han",
      }),
    );
    expect(accentStripped.items).toEqual([]);
    expect(accentStripped.hasMore).toBe(false);

    const caseInsensitiveAccent = unpack(
      await searchWindow(makeSource("line", sourceLines), {
        attachmentId,
        query: "HÓA",
      }),
    );
    expect(caseInsensitiveAccent.items).toHaveLength(1);
    expect(caseInsensitiveAccent.items[0]).toMatchObject({
      unit: 3,
      offset: 0,
      text: "hóa",
      partial: false,
    });
  });

  it("treats regex metacharacters as literal text", async () => {
    const lines = ["abc", "x.*y", "[x](y)+", "a|b"];
    for (const [query, unit] of [
      [".*", 2],
      ["[x]", 3],
      ["(y)+", 3],
      ["a|b", 4],
    ] as const) {
      const result = unpack(
        await searchWindow(makeSource("line", lines), {
          attachmentId,
          query,
        }),
      );
      expect(result.items.map((item) => item.unit)).toEqual([unit]);
      expect(result.items[0].text).toBe(lines[unit - 1]);
      expect(result.items[0].partial).toBe(false);
    }
    const none = unpack(
      await searchWindow(makeSource("line", ["abc"]), {
        attachmentId,
        query: ".*",
      }),
    );
    expect(none.items).toEqual([]);
  });

  it("returns at most 20 hits per call with an advancing search cursor", async () => {
    const lines = Array.from({ length: 21 }, (_, index) => `hit ${index + 1}`);
    const source = makeSource("record", lines);
    const first = unpack(
      await searchWindow(source, { attachmentId, query: "hit" }),
    );
    expectCommon(first, "record", 21);
    expect(first.items).toHaveLength(20);
    expect(first.items.map((item) => item.unit)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1),
    );
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toEqual({ unit: 21, offset: 0 });
    expect(first.items.every((item) => item.text.includes("hit"))).toBe(true);

    const rest = unpack(
      await searchWindow(source, {
        attachmentId,
        query: "hit",
        cursor: first.nextCursor ?? undefined,
      }),
    );
    expectCommon(rest, "record", 21);
    expect(rest.items).toHaveLength(1);
    expect(rest.items[0]).toMatchObject({
      unit: 21,
      offset: 0,
      text: "hit 21",
      partial: false,
    });
    expect(rest.hasMore).toBe(false);
    expect(rest.nextCursor).toBeNull();

    const scanned = unpack(
      await searchWindow(source, {
        attachmentId,
        query: "hit",
        cursor: { unit: 5, offset: 0 },
      }),
    );
    expect(scanned.items.map((item) => item.unit)).toEqual(
      Array.from({ length: 17 }, (_, index) => index + 5),
    );
  });

  it("reports empty intermediate windows while scanning 10000 units", async () => {
    const source = makeSource(
      "line",
      Array.from({ length: 10001 }, (_, index) =>
        index === 10000 ? "final needle" : `line ${index + 1}`,
      ),
    );
    const first = unpack(
      await searchWindow(source, { attachmentId, query: "needle" }),
    );
    expectCommon(first, "line", 10001);
    expect(first.items).toEqual([]);
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toEqual({ unit: 10001, offset: 0 });

    const second = unpack(
      await searchWindow(source, {
        attachmentId,
        query: "needle",
        cursor: first.nextCursor ?? undefined,
      }),
    );
    expectCommon(second, "line", 10001);
    expect(second.items).toHaveLength(1);
    expect(second.items[0]).toMatchObject({
      unit: 10001,
      offset: 0,
      text: "final needle",
      partial: false,
    });
    expect(second.hasMore).toBe(false);
    expect(second.nextCursor).toBeNull();
  });

  it("clips snippets at 320 code points including the match and maps normalized positions", async () => {
    const long = `${"a".repeat(400)}NEEDLE${"b".repeat(400)}`;
    const clipped = unpack(
      await searchWindow(makeSource("line", [long]), {
        attachmentId,
        query: "needle",
      }),
    );
    const item = clipped.items[0];
    expectCommon(clipped, "line", 1);
    expect(item.unit).toBe(1);
    expect(item.partial).toBe(true);
    expect(cpLength(item.text)).toBeLessThanOrEqual(320);
    expect(item.text).toContain("NEEDLE");
    expect(cpSlice(long, item.offset, item.offset + cpLength(item.text))).toBe(
      item.text,
    );
    expect(item.offset + item.text.indexOf("NEEDLE")).toBe(400);

    const unicode = `${"😀".repeat(400)}NEEDLE${"phân".repeat(50)}`;
    const unicodeResult = unpack(
      await searchWindow(makeSource("line", [unicode]), {
        attachmentId,
        query: "needle",
      }),
    );
    const unicodeItem = unicodeResult.items[0];
    expect(unicodeItem.partial).toBe(true);
    expect(cpLength(unicodeItem.text)).toBeLessThanOrEqual(320);
    expect(hasLoneSurrogate(unicodeItem.text)).toBe(false);
    expect(unicodeItem.text).toContain("NEEDLE");
    expect(
      cpSlice(
        unicode,
        unicodeItem.offset,
        unicodeItem.offset + cpLength(unicodeItem.text),
      ),
    ).toBe(unicodeItem.text);
    expect(
      unicodeItem.offset +
        cpLength(unicodeItem.text.slice(0, unicodeItem.text.indexOf("NEEDLE"))),
    ).toBe(400);

    const nfdLine = `${"n".repeat(350)}ha\u0301n${"z".repeat(100)}`;
    const nfdResult = unpack(
      await searchWindow(makeSource("line", [nfdLine]), {
        attachmentId,
        query: "HÁN",
      }),
    );
    const nfdItem = nfdResult.items[0];
    expect(nfdItem.partial).toBe(true);
    expect(cpLength(nfdItem.text)).toBeLessThanOrEqual(320);
    expect(nfdItem.text).toContain("ha\u0301n");
    expect(
      cpSlice(nfdLine, nfdItem.offset, nfdItem.offset + cpLength(nfdItem.text)),
    ).toBe(nfdItem.text);
    expect(
      nfdItem.offset +
        cpLength(nfdItem.text.slice(0, nfdItem.text.indexOf("ha\u0301n"))),
    ).toBe(350);

    const exactLine = `needle${"x".repeat(314)}`;
    const exact = unpack(
      await searchWindow(makeSource("line", [exactLine]), {
        attachmentId,
        query: "needle",
      }),
    );
    expect(exact.items[0]).toMatchObject({
      unit: 1,
      offset: 0,
      text: exactLine,
      partial: false,
    });

    const overLine = `needle${"x".repeat(315)}`;
    const over = unpack(
      await searchWindow(makeSource("line", [overLine]), {
        attachmentId,
        query: "needle",
      }),
    );
    expect(over.items[0].partial).toBe(true);
    expect(cpLength(over.items[0].text)).toBeLessThanOrEqual(320);
    expect(over.items[0].text).toContain("needle");
    expect(
      cpSlice(
        overLine,
        over.items[0].offset,
        over.items[0].offset + cpLength(over.items[0].text),
      ),
    ).toBe(over.items[0].text);
  });

  it("drops trailing search hits to fit the serialized character budget", async () => {
    const lines = [
      `needle ${"a".repeat(299)}`,
      `needle ${"b".repeat(299)}`,
      `needle ${"c".repeat(299)}`,
    ];
    const source = makeSource("line", lines);
    const first = unpack(
      await searchWindow(source, { attachmentId, query: "needle" }, 700),
    );
    expectCommon(first, "line", 3);
    expect(serializedLength(first)).toBeLessThanOrEqual(700);
    expect(first.items).toHaveLength(1);
    expect(first.items[0].unit).toBe(1);
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toEqual({ unit: 2, offset: 0 });

    const second = unpack(
      await searchWindow(
        source,
        {
          attachmentId,
          query: "needle",
          cursor: first.nextCursor ?? undefined,
        },
        700,
      ),
    );
    expect(serializedLength(second)).toBeLessThanOrEqual(700);
    expect(second.items).toHaveLength(1);
    expect(second.items[0].unit).toBe(2);
    expect(second.nextCursor).toEqual({ unit: 3, offset: 0 });

    const third = unpack(
      await searchWindow(
        source,
        {
          attachmentId,
          query: "needle",
          cursor: second.nextCursor ?? undefined,
        },
        700,
      ),
    );
    expect(serializedLength(third)).toBeLessThanOrEqual(700);
    expect(third.items[0].unit).toBe(3);
    expect(third.hasMore).toBe(false);
    expect(third.nextCursor).toBeNull();

    const escapedLines = ['needle "quoted" \\ slash', "other"];
    const full = unpack(
      await searchWindow(makeSource("line", escapedLines), {
        attachmentId,
        query: "needle",
      }),
    );
    const budget = serializedLength(full);
    const exact = unpack(
      await searchWindow(
        makeSource("line", escapedLines),
        { attachmentId, query: "needle" },
        budget,
      ),
    );
    expect(exact).toEqual(full);
    expect(serializedLength(exact)).toBeLessThanOrEqual(budget);

    for (const remainingChars of [0, 1, budget - 1]) {
      const tooSmall = await searchWindow(
        makeSource("line", escapedLines),
        { attachmentId, query: "needle" },
        remainingChars,
      );
      expect(tooSmall.ok).toBe(false);
      if (tooSmall.ok) throw new Error("expected search budget failure");
      expect(tooSmall.code).toBe("ATTACHMENT_BUDGET_EXHAUSTED");
    }
  });

  it("rejects invalid search inputs and cursors as failures", async () => {
    const source = makeSource("line", ["abc", "def", "ghi"]);
    const invalid: SearchArgs[] = [
      { attachmentId, query: "" },
      { attachmentId, query: "   " },
      { attachmentId, query: "a".repeat(201) },
      { attachmentId, query: "😀".repeat(201) },
      { attachmentId, query: "a\nb" },
      { attachmentId, query: "a\rb" },
      { attachmentId, query: "abc", cursor: { unit: 1, offset: 1 } },
      { attachmentId, query: "abc", cursor: { unit: 0, offset: 0 } },
      { attachmentId, query: "abc", cursor: { unit: -1, offset: 0 } },
      { attachmentId, query: "abc", cursor: { unit: 1.5, offset: 0 } },
      { attachmentId, query: "abc", cursor: { unit: 4, offset: 0 } },
    ];
    for (const args of invalid) {
      const result = await searchWindow(source, args);
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("expected invalid search failure");
      expect(["ATTACHMENT_RANGE_INVALID", "INVALID_TOOL_ARGUMENTS"]).toContain(
        result.code,
      );
    }

    const boundaryQuery = "😀".repeat(200);
    const boundarySource = makeSource("line", [boundaryQuery]);
    const boundary = unpack(
      await searchWindow(boundarySource, {
        attachmentId,
        query: boundaryQuery,
      }),
    );
    expect(boundary.items).toHaveLength(1);
    expect(boundary.items[0]).toMatchObject({
      unit: 1,
      offset: 0,
      text: boundaryQuery,
      partial: false,
    });
  });
});

describe("documentWindows page sources and failures", () => {
  it("reads and searches mixed pages with unreadablePages and original page numbers", async () => {
    const pages = [
      { unit: 1, text: "Page one Deadline" },
      { unit: 2, text: "", unreadable: true },
      { unit: 3, text: "Page three notes" },
    ];
    const all = unpack(
      await readWindow(makeSource("page", pages), { attachmentId }),
    );
    expectCommon(all, "page", 3, [2]);
    expect(
      all.items.some(
        (item) => item.unit === 1 && item.text.includes("Deadline"),
      ),
    ).toBe(true);
    expect(
      all.items.some(
        (item) => item.unit === 3 && item.text.includes("Page three"),
      ),
    ).toBe(true);

    const targetedSource = makeSource("page", pages);
    const targeted = unpack(
      await readWindow(targetedSource, { attachmentId, start: 1, end: 1 }),
    );
    expect(targeted.unit).toBe("page");
    expect(targeted.total).toBe(3);
    expect(targeted.items).toHaveLength(1);
    expect(targeted.items[0]).toMatchObject({
      unit: 1,
      offset: 0,
      text: "Page one Deadline",
    });
    expect(targetedSource.visited).toEqual([1]);

    const searchOne = unpack(
      await searchWindow(makeSource("page", pages), {
        attachmentId,
        query: "deadline",
      }),
    );
    expectCommon(searchOne, "page", 3, [2]);
    expect(searchOne.unreadablePages).toContain(2);
    expect(searchOne.items).toHaveLength(1);
    expect(searchOne.items[0].unit).toBe(1);
    expect(searchOne.items[0].text).toContain("Deadline");

    const searchThree = unpack(
      await searchWindow(makeSource("page", pages), {
        attachmentId,
        query: "three",
      }),
    );
    expect(searchThree.items[0]).toMatchObject({
      unit: 3,
      offset: 0,
      text: "Page three notes",
      partial: false,
    });
  });

  it("caps PDF reads at 10 pages and searches at 25 pages", async () => {
    const pages = Array.from(
      { length: 12 },
      (_, index) => `page ${index + 1} text`,
    );
    const source = makeSource("page", pages);
    const first = unpack(await readWindow(source, { attachmentId }));
    expectCommon(first, "page", 12);
    expect(first.items.map((item) => item.unit)).toEqual(
      Array.from({ length: 10 }, (_, index) => index + 1),
    );
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toEqual({ unit: 11, offset: 0 });
    expect(source.visited).toEqual(
      Array.from({ length: 10 }, (_, index) => index + 1),
    );

    const rest = unpack(
      await readWindow(makeSource("page", pages), {
        attachmentId,
        cursor: first.nextCursor ?? undefined,
      }),
    );
    expectCommon(rest, "page", 12);
    expect(rest.items.map((item) => item.unit)).toEqual([11, 12]);
    expect(rest.hasMore).toBe(false);
    expect(rest.nextCursor).toBeNull();

    const manyPages = Array.from({ length: 30 }, (_, index) =>
      index === 29 ? "page 30 needle" : `page ${index + 1}`,
    );
    const scanSource = makeSource("page", manyPages);
    const emptyScan = unpack(
      await searchWindow(scanSource, { attachmentId, query: "needle" }),
    );
    expectCommon(emptyScan, "page", 30);
    expect(emptyScan.items).toEqual([]);
    expect(emptyScan.hasMore).toBe(true);
    expect(emptyScan.nextCursor).toEqual({ unit: 26, offset: 0 });
    expect(scanSource.visited).toEqual(
      Array.from({ length: 25 }, (_, index) => index + 1),
    );

    const pageHit = unpack(
      await searchWindow(scanSource, {
        attachmentId,
        query: "needle",
        cursor: emptyScan.nextCursor ?? undefined,
      }),
    );
    expectCommon(pageHit, "page", 30);
    expect(pageHit.items).toHaveLength(1);
    expect(pageHit.items[0]).toMatchObject({
      unit: 30,
      offset: 0,
      text: "page 30 needle",
      partial: false,
    });
    expect(pageHit.hasMore).toBe(false);
    expect(pageHit.nextCursor).toBeNull();
  });

  it("returns NO_EXTRACTABLE_TEXT when the entire requested scope has no extractable text", async () => {
    const pages = [
      { unit: 1, text: "", unreadable: true },
      { unit: 2, text: "", unreadable: true },
    ];
    const read = await readWindow(makeSource("page", pages), {
      attachmentId,
    });
    expect(read.ok).toBe(false);
    if (read.ok) throw new Error("expected NO_EXTRACTABLE_TEXT");
    expect(read.code).toBe("NO_EXTRACTABLE_TEXT");

    const search = await searchWindow(makeSource("page", pages), {
      attachmentId,
      query: "anything",
    });
    expect(search.ok).toBe(false);
    if (search.ok) throw new Error("expected NO_EXTRACTABLE_TEXT");
    expect(search.code).toBe("NO_EXTRACTABLE_TEXT");
  });

  it("rejects source parser errors and propagates cancellation", async () => {
    await expect(
      readWindow(makeSource("line", ["a", "b", "c"], { errorAt: 2 }), {
        attachmentId,
        start: 1,
        end: 3,
      }),
    ).rejects.toThrow();
    await expect(
      searchWindow(
        makeSource("record", ['a,"x"', 'b,"unterminated"'], { errorAt: 2 }),
        { attachmentId, query: "a" },
      ),
    ).rejects.toThrow();

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      readWindow(
        makeSource("line", ["a"]),
        { attachmentId },
        48_000,
        preAborted.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(
      searchWindow(
        makeSource("line", ["needle"]),
        { attachmentId, query: "needle" },
        48_000,
        preAborted.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });

    const live = new AbortController();
    const abortingSource = makeSource("line", ["a", "b", "c"], {
      onYield: () => live.abort(),
    });
    await expect(
      readWindow(abortingSource, { attachmentId }, 48_000, live.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
