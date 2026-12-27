import { describe, expect, it } from "vitest";

import type { SourceUnit } from "../documents/contract.js";
import { textUnits } from "../documents/textUnits.js";

async function collectAsync<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

async function collect(
  bytes: Uint8Array,
  unit: "line" | "record",
  signal = new AbortController().signal,
): Promise<SourceUnit[]> {
  return collectAsync(textUnits(bytes, unit, signal));
}

async function expectAbort(promise: Promise<unknown>) {
  await expect(promise).rejects.toMatchObject({ name: "AbortError" });
}

describe("attachments textUnits", () => {
  it("splits UTF-8 lines with BOM removal, mixed separators, blank lines and no final phantom line", async () => {
    const rows = await collect(
      Buffer.from("\uFEFFfirst\r\n\r\nsecond\rthird\n\nlast\n"),
      "line",
    );

    expect(rows).toEqual([
      { unit: 1, text: "first" },
      { unit: 2, text: "" },
      { unit: 3, text: "second" },
      { unit: 4, text: "third" },
      { unit: 5, text: "" },
      { unit: 6, text: "last" },
    ]);

    expect(await collect(Buffer.from("a\nb"), "line")).toEqual([
      { unit: 1, text: "a" },
      { unit: 2, text: "b" },
    ]);
    expect(await collect(Buffer.from("\uFEFFa\uFEFFb"), "line")).toEqual([
      { unit: 1, text: "a\uFEFFb" },
    ]);
    expect(await collect(Buffer.alloc(0), "line")).toEqual([]);
    expect(await collect(Buffer.alloc(0), "record")).toEqual([]);
  });

  it("preserves long multibyte lines without corrupting UTF-8 across internal chunks", async () => {
    const longLine = `${"Phân tích 😀 ".repeat(6000)}tail`;
    const rows = await collect(Buffer.from(longLine), "line");

    expect(rows).toEqual([{ unit: 1, text: longLine }]);
    expect(rows[0].text).not.toContain("\uFFFD");
  });

  it("rejects invalid or truncated UTF-8 for lines and records", async () => {
    for (const unit of ["line", "record"] as const) {
      await expect(
        collect(Buffer.from([0x66, 0x80, 0x6f]), unit),
      ).rejects.toThrow();
      await expect(
        collect(Buffer.from([0x66, 0xf0, 0x9f, 0x98]), unit),
      ).rejects.toThrow();
    }
  });

  it("parses CSV records preserving original quoting, commas and multiline fields", async () => {
    const src = Buffer.from('title,note\r\nA,"first\nsecond"\r\nB,"a,b"');
    const rows = await collect(src, "record");

    expect(rows.map((r) => r.text)).toEqual([
      "title,note",
      'A,"first\nsecond"',
      'B,"a,b"',
    ]);
    expect(rows.map((r) => r.unit)).toEqual([1, 2, 3]);
  });

  it("preserves escaped CSV quotes, CRLF inside fields, blank records and variable columns without a final phantom record", async () => {
    const src = Buffer.from(
      'a,"first\r\nsecond",c\r\n' +
        'A,"say ""hi"""\r\n' +
        "\r\n" +
        'B,"a,b"\r\n' +
        "1,2,3,4\r\n" +
        "tail\r\n",
    );
    const rows = await collect(src, "record");

    expect(rows.map((r) => r.text)).toEqual([
      'a,"first\r\nsecond",c',
      'A,"say ""hi"""',
      "",
      'B,"a,b"',
      "1,2,3,4",
      "tail",
    ]);
    expect(rows.map((r) => r.unit)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("parses long quoted CSV fields containing multibyte text without corruption", async () => {
    const field = "Phân tích 😀 ".repeat(6000);
    const src = Buffer.from(`id,note\r\n1,"${field}"\r\n`);
    const rows = await collect(src, "record");

    expect(rows.map((r) => r.unit)).toEqual([1, 2]);
    expect(rows[1].text).toBe(`1,"${field}"`);
    expect(rows[1].text).not.toContain("\uFFFD");
  });

  it("rejects malformed CSV quoting", async () => {
    for (const malformed of [
      'a,"unterminated',
      'a,"bad"quote',
      'a,"bad"quote,b\n',
    ]) {
      await expect(collect(Buffer.from(malformed), "record")).rejects.toThrow();
    }
  });

  it("cancels before and during line and CSV iteration", async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    await expectAbort(
      collectAsync(
        textUnits(Buffer.from("a\nb\nc"), "line", preAborted.signal),
      ),
    );
    await expectAbort(
      collectAsync(
        textUnits(Buffer.from("a,b\nc,d\ne,f"), "record", preAborted.signal),
      ),
    );

    const lineController = new AbortController();
    const lines = textUnits(
      Buffer.from("a\nb\nc\n"),
      "line",
      lineController.signal,
    );
    expect((await lines.next()).value).toMatchObject({ unit: 1, text: "a" });
    lineController.abort();
    await expectAbort(lines.next());

    const recordController = new AbortController();
    const records = textUnits(
      Buffer.from("a,b\nc,d\ne,f\n"),
      "record",
      recordController.signal,
    );
    expect((await records.next()).value).toMatchObject({
      unit: 1,
      text: "a,b",
    });
    recordController.abort();
    await expectAbort(records.next());
  });
});
