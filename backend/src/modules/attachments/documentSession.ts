import { attachmentRepository } from "./attachment.repository.js";
import { readAttachmentBytes } from "./attachmentBytes.js";
import { decodeFilename } from "./attachmentFile.utils.js";
import {
  documentUnit,
  failure,
  isFailureCode,
  type DocumentRequest,
  type DocumentSource,
  type DocumentUnit,
  type Failure,
  type WindowResult,
} from "./documents/contract.js";
import { openPdfSource } from "./documents/pdfSource.js";
import { textUnits, type TextCheckpoint } from "./documents/textUnits.js";
import { selectWindow } from "./documents/windows.js";

const TURN_DOCUMENT_BUDGET = 48_000;

export type DocumentSession = {
  run(
    request: DocumentRequest,
    signal: AbortSignal,
  ): Promise<WindowResult | Failure>;
  close(): Promise<void>;
};

type CachedSource = {
  attachmentId: string;
  mimeType: string;
  size: number;
  source: DocumentSource;
};

function field(value: unknown, key: string): unknown {
  if (value === null || typeof value !== "object") return undefined;
  return Reflect.get(value, key);
}

function abortError(reason: unknown): Error | DOMException {
  if (reason instanceof Error || reason instanceof DOMException) {
    if (reason.name === "AbortError") return reason;
  }
  return new DOMException("The operation was aborted", "AbortError");
}

function textSource(
  bytes: Uint8Array,
  unit: Exclude<DocumentUnit, "page">,
): DocumentSource {
  const checkpoint: TextCheckpoint = { unit: 1, byte: 0 };
  return {
    unit,
    total: null,
    units(start, signal) {
      return textUnits(bytes, unit, signal, start, checkpoint);
    },
    async close() {},
  };
}

export function createDocumentSession(
  userId: string,
  conversationId: string,
): DocumentSession {
  let usedChars = 0;
  let cached: CachedSource | undefined;
  let closed = false;

  async function evict() {
    const current = cached;
    cached = undefined;
    if (!current) return;
    try {
      await current.source.close();
    } catch {
      /* Source cleanup failures never mask the session outcome. */
    }
  }

  async function run(
    request: DocumentRequest,
    signal: AbortSignal,
  ): Promise<WindowResult | Failure> {
    const attachmentId = request.args.attachmentId;
    let stage: "repository" | "storage" | "parse" | "select" = "repository";
    try {
      signal.throwIfAborted();
      if (closed) return failure("ATTACHMENT_UNAVAILABLE");
      const record = await attachmentRepository.get(
        userId,
        conversationId,
        attachmentId,
      );
      signal.throwIfAborted();
      if (!record || record.state !== "attached") {
        await evict();
        signal.throwIfAborted();
        return failure("ATTACHMENT_NOT_FOUND");
      }
      const unit = documentUnit(record.mimeType);
      if (!unit) {
        await evict();
        signal.throwIfAborted();
        return failure("UNSUPPORTED_ATTACHMENT");
      }

      let source: DocumentSource;
      if (
        cached &&
        cached.attachmentId === attachmentId &&
        cached.mimeType === record.mimeType &&
        cached.size === record.size
      ) {
        source = cached.source;
      } else {
        await evict();
        signal.throwIfAborted();
        stage = "storage";
        const bytes = await readAttachmentBytes(
          record.objectKey,
          record.size,
          signal,
        );
        signal.throwIfAborted();
        stage = "parse";
        source =
          unit === "page"
            ? await openPdfSource(bytes, signal)
            : textSource(bytes, unit);
        cached = {
          attachmentId,
          mimeType: record.mimeType,
          size: record.size,
          source,
        };
        signal.throwIfAborted();
        if (closed) {
          await evict();
          signal.throwIfAborted();
          return failure("ATTACHMENT_UNAVAILABLE");
        }
      }

      stage = "select";
      const file = {
        id: record._id,
        name: decodeFilename(record.name),
        mimeType: record.mimeType,
        size: record.size,
      };
      const remaining = Math.max(0, TURN_DOCUMENT_BUDGET - usedChars);
      const result = await selectWindow(
        source,
        request,
        file,
        remaining,
        signal,
      );
      signal.throwIfAborted();
      if (!result.ok) {
        await evict();
        signal.throwIfAborted();
        return result;
      }
      usedChars += JSON.stringify(result).length;
      return result;
    } catch (error) {
      await evict();
      if (signal.aborted) {
        const reason = signal.reason ?? error;
        if (field(reason, "name") === "TimeoutError") {
          return failure("ATTACHMENT_TIMEOUT");
        }
        throw abortError(reason);
      }
      const code = field(error, "code");
      if (isFailureCode(code)) return failure(code);
      return failure(
        stage === "storage" || stage === "repository"
          ? "ATTACHMENT_UNAVAILABLE"
          : "ATTACHMENT_PARSE_FAILED",
      );
    }
  }

  async function close() {
    if (closed) return;
    closed = true;
    await evict();
  }

  return { run, close };
}
