import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setImmediate as nextTurn } from "node:timers/promises";
import { parse } from "csv-parse";

import type { SourceUnit } from "./contract.js";

export type TextCheckpoint = { unit: number; byte: number };

type TextUnit = "line" | "record";
type CsvRecord = { raw?: string; info?: { bytes: number } };
type ParseError = Error & { code: "ATTACHMENT_PARSE_FAILED" };

const CHUNK_SIZE = 64 * 1024;
const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;
const SAFE_PARSE_MESSAGE = "The attachment could not be parsed.";

function parseFailed(): ParseError {
  const error = new Error(SAFE_PARSE_MESSAGE) as ParseError;
  error.code = "ATTACHMENT_PARSE_FAILED";
  return error;
}

function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  return new DOMException("The operation was aborted.", "AbortError");
}

function resumePosition(
  bytes: Uint8Array,
  start: number,
  checkpoint: TextCheckpoint | undefined,
  baseOffset: number,
): { unit: number; offset: number } {
  if (
    checkpoint &&
    Number.isSafeInteger(checkpoint.unit) &&
    Number.isSafeInteger(checkpoint.byte) &&
    checkpoint.unit >= 1 &&
    (start === checkpoint.unit || start === checkpoint.unit + 1) &&
    checkpoint.byte >= baseOffset &&
    checkpoint.byte <= bytes.length
  ) {
    return { unit: checkpoint.unit, offset: checkpoint.byte };
  }
  return { unit: 1, offset: baseOffset };
}

async function yieldPeriodically(signal: AbortSignal, index: number) {
  if ((index & 1023) !== 1023) return;
  signal.throwIfAborted();
  await nextTurn();
  signal.throwIfAborted();
}

async function* textLines(
  bytes: Uint8Array,
  signal: AbortSignal,
  start: number,
  checkpoint: TextCheckpoint | undefined,
): AsyncGenerator<SourceUnit> {
  const hasBom =
    bytes.length >= UTF8_BOM.length &&
    bytes[0] === UTF8_BOM[0] &&
    bytes[1] === UTF8_BOM[1] &&
    bytes[2] === UTF8_BOM[2];
  const baseOffset = hasBom ? UTF8_BOM.length : 0;
  const position = resumePosition(bytes, start, checkpoint, baseOffset);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const length = bytes.length;
  let unit = position.unit;
  let offset = position.offset;
  let index = 0;

  while (offset < length) {
    signal.throwIfAborted();
    await yieldPeriodically(signal, index++);

    let end = offset;
    while (end < length) {
      const byte = bytes[end];
      if (byte === 0x0a || byte === 0x0d) break;
      end++;
      if ((end & 0xffff) === 0) {
        signal.throwIfAborted();
        await nextTurn();
        signal.throwIfAborted();
      }
    }
    const next =
      end === length
        ? length
        : bytes[end] === 0x0d && end + 1 < length && bytes[end + 1] === 0x0a
          ? end + 2
          : end + 1;

    let text: string;
    try {
      text = decoder.decode(bytes.subarray(offset, end));
    } catch {
      throw parseFailed();
    }

    if (unit >= start) {
      if (checkpoint) {
        checkpoint.unit = unit;
        checkpoint.byte = offset;
      }
      yield { unit, text };
    }
    unit++;
    offset = next;
  }
}

async function* csvChunks(
  bytes: Buffer,
  startByte: number,
  signal: AbortSignal,
): AsyncGenerator<Buffer> {
  for (let offset = startByte; offset < bytes.length; offset += CHUNK_SIZE) {
    signal.throwIfAborted();
    if (offset !== startByte && (offset & 0x3ffff) === 0) {
      await nextTurn();
      signal.throwIfAborted();
    }
    yield bytes.subarray(offset, Math.min(bytes.length, offset + CHUNK_SIZE));
  }
  signal.throwIfAborted();
}

async function* csvRecords(
  bytes: Uint8Array,
  signal: AbortSignal,
  start: number,
  checkpoint: TextCheckpoint | undefined,
): AsyncGenerator<SourceUnit> {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const hasBom =
    buffer.length >= UTF8_BOM.length &&
    buffer[0] === UTF8_BOM[0] &&
    buffer[1] === UTF8_BOM[1] &&
    buffer[2] === UTF8_BOM[2];
  const baseOffset = hasBom ? UTF8_BOM.length : 0;
  const position = resumePosition(buffer, start, checkpoint, baseOffset);
  const startByte = position.offset;

  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const validator = new Transform({
    transform(chunk: Uint8Array, _encoding, callback) {
      try {
        utf8.decode(chunk, { stream: true });
        callback(null, chunk);
      } catch {
        callback(parseFailed());
      }
    },
    flush(callback) {
      try {
        utf8.decode();
        callback();
      } catch {
        callback(parseFailed());
      }
    },
  });
  const parser = parse({
    bom: false,
    info: true,
    raw: true,
    relax_column_count: true,
    record_delimiter: ["\r\n", "\n", "\r"],
  }) as unknown as Transform & AsyncIterable<CsvRecord>;
  const source = Readable.from(csvChunks(buffer, startByte, signal), {
    objectMode: false,
  });
  const completion = pipeline(source, validator, parser, { signal });
  completion.catch(() => undefined);

  let unit = position.unit;
  let recordStart = startByte;
  let index = 0;
  try {
    for await (const record of parser) {
      signal.throwIfAborted();
      await yieldPeriodically(signal, index++);
      const raw = record.raw ?? "";
      const last = raw.charCodeAt(raw.length - 1);
      const text = last === 0x0a || last === 0x0d ? raw.slice(0, -1) : raw;
      if (unit >= start) {
        if (checkpoint) {
          checkpoint.unit = unit;
          checkpoint.byte = recordStart;
        }
        yield { unit, text };
      }
      unit++;
      recordStart = startByte + (record.info?.bytes ?? 0);
      signal.throwIfAborted();
    }
    signal.throwIfAborted();
  } catch (error) {
    if (signal.aborted) throw abortError(signal);
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw parseFailed();
  } finally {
    parser.destroy();
    await completion.catch(() => undefined);
  }
}

export async function* textUnits(
  bytes: Uint8Array,
  unit: TextUnit,
  signal: AbortSignal,
  start = 1,
  checkpoint?: TextCheckpoint,
): AsyncGenerator<SourceUnit> {
  signal.throwIfAborted();
  if (unit === "line") {
    yield* textLines(bytes, signal, start, checkpoint);
  } else {
    yield* csvRecords(bytes, signal, start, checkpoint);
  }
}
