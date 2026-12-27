import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { objectStorage } from "../../shared/libs/objectStorage.js";
import { MAX_ATTACHMENT_BYTES } from "./attachmentFile.utils.js";

export async function readAttachmentBytes(
  objectKey: string,
  expectedSize: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  signal.throwIfAborted();
  if (
    !Number.isSafeInteger(expectedSize) ||
    expectedSize <= 0 ||
    expectedSize > MAX_ATTACHMENT_BYTES
  ) {
    throw new Error("Invalid attachment size");
  }

  const pendingStream = objectStorage.get(objectKey);
  // If storage resolves after abort, close its stream immediately without reading.
  void pendingStream.then(
    (stream) => {
      if (signal.aborted) stream.destroy();
    },
    () => undefined,
  );
  const stream = await new Promise<
    Awaited<ReturnType<typeof objectStorage.get>>
  >((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    pendingStream
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
    if (signal.aborted) onAbort();
  });

  const bytes = new Uint8Array(expectedSize);
  let offset = 0;
  const sink = new Writable({
    write(chunk, _encoding, callback) {
      try {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        if (!buffer.length) {
          callback();
          return;
        }
        if (offset + buffer.length > expectedSize) {
          callback(new Error("Attachment size mismatch"));
          return;
        }
        bytes.set(buffer, offset);
        offset += buffer.length;
        callback();
      } catch (error) {
        callback(
          error instanceof Error ? error : new Error("Attachment read failed"),
        );
      }
    },
    final(callback) {
      if (offset !== expectedSize) {
        callback(new Error("Attachment size mismatch"));
        return;
      }
      callback();
    },
  });

  try {
    await pipeline(stream, sink, { signal });
    return bytes;
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw error;
  } finally {
    stream.destroy();
  }
}
