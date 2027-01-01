import { OpenAI } from "openai";
import { describe, expect, it } from "vitest";
import { AppError } from "../../../shared/errors/AppError.js";
import { AI_ERROR } from "../../../shared/errors/definitions/aiErrors.js";
import {
  callAiProvider,
  isContextLengthExceededError,
} from "../../../shared/libs/aiProvider.js";

function sdkError(
  status: number,
  body: { code?: string; message?: string },
): InstanceType<typeof OpenAI.APIError> {
  return OpenAI.APIError.generate(
    status,
    { error: body },
    undefined,
    new Headers(),
  );
}

function providerFailure(cause: unknown) {
  return callAiProvider(async () => {
    throw cause;
  }).catch((error: unknown) => error);
}

describe("isContextLengthExceededError", () => {
  it("matches explicit context evidence on 400, 413 and 422 provider responses", () => {
    const matched = [
      sdkError(400, {
        code: "context_length_exceeded",
        message: "invalid request",
      }),
      sdkError(413, { message: "prompt too long" }),
      sdkError(422, {
        message: "This model's maximum context length is 128000 tokens",
      }),
      Object.assign(new Error("prompt too long"), { status: 413 }),
      { status: 400, code: "context_length_exceeded" },
    ];

    for (const error of matched) {
      expect(isContextLengthExceededError(error)).toBe(true);
    }
  });

  it("unwraps SDK errors nested through causes, wrappers and classified AppErrors", () => {
    const sdk = sdkError(400, {
      code: "context_length_exceeded",
      message: "maximum context length exceeded",
    });

    expect(
      isContextLengthExceededError(new Error("gateway failed", { cause: sdk })),
    ).toBe(true);
    expect(
      isContextLengthExceededError(
        new Error("outer failure", {
          cause: new Error("inner failure", { cause: sdk }),
        }),
      ),
    ).toBe(true);
    expect(
      isContextLengthExceededError(
        new AppError(AI_ERROR.PROVIDER_ERROR, { cause: sdk }),
      ),
    ).toBe(true);
    expect(
      isContextLengthExceededError(
        new AppError(AI_ERROR.CONTEXT_LENGTH_EXCEEDED),
      ),
    ).toBe(true);
  });

  it("rejects generic size errors without explicit context evidence", () => {
    const generic = [
      sdkError(400, { message: "invalid request payload" }),
      sdkError(413, { message: "Payload Too Large" }),
      sdkError(422, { message: "invalid parameter" }),
    ];

    for (const error of generic) {
      expect(isContextLengthExceededError(error)).toBe(false);
    }
  });

  it("rejects auth, billing, permission, rate limit and server statuses even with context evidence", () => {
    for (const status of [401, 402, 403, 429, 500, 502, 503]) {
      const error = sdkError(status, {
        code: "context_length_exceeded",
        message: "maximum context length is 128000 tokens",
      });
      expect(isContextLengthExceededError(error)).toBe(false);
    }

    expect(
      isContextLengthExceededError({
        status: 429,
        code: "context_length_exceeded",
      }),
    ).toBe(false);
  });

  it("keeps explicit exclusions non-context even when wrappers carry nested overflow evidence", () => {
    const evidence = sdkError(400, {
      code: "context_length_exceeded",
      message: "maximum context length is 128000 tokens",
    });
    const excluded = [
      new Error("timeout wrapper", {
        cause: new OpenAI.APIConnectionTimeoutError(),
      }),
      new AppError(AI_ERROR.PROVIDER_TIMEOUT, { cause: evidence }),
      new Error("auth wrapper", {
        cause: sdkError(401, {
          code: "context_length_exceeded",
          message: "maximum context length",
        }),
      }),
      new Error("payment wrapper", {
        cause: sdkError(402, {
          code: "context_length_exceeded",
          message: "maximum context length",
        }),
      }),
      new Error("forbidden wrapper", {
        cause: sdkError(403, {
          code: "context_length_exceeded",
          message: "maximum context length",
        }),
      }),
      new Error("rate limit wrapper", {
        cause: sdkError(429, {
          code: "context_length_exceeded",
          message: "maximum context length",
        }),
      }),
      new Error("server wrapper", {
        cause: sdkError(503, {
          code: "context_length_exceeded",
          message: "maximum context length",
        }),
      }),
      new Error("network wrapper", {
        cause: new OpenAI.APIConnectionError({ message: "Connection error." }),
      }),
      new Error("network code wrapper", {
        cause: Object.assign(new Error("socket failed"), {
          code: "ECONNRESET",
        }),
      }),
      new Error("stream wrapper", {
        cause: sdkError(400, {
          code: "stream_not_supported",
          message: "Streaming is not supported",
        }),
      }),
      new Error("outer evidence with excluded cause", {
        cause: new Error("inner", { cause: new OpenAI.APIUserAbortError() }),
      }),
    ];

    for (const error of excluded) {
      expect(isContextLengthExceededError(error)).toBe(false);
    }
  });

  it("preserves generic PROVIDER_ERROR wrappers around recognized overflow causes", () => {
    const sdk = sdkError(400, {
      code: "context_length_exceeded",
      message: "maximum context length",
    });

    expect(
      isContextLengthExceededError(
        new AppError(AI_ERROR.PROVIDER_ERROR, { cause: sdk }),
      ),
    ).toBe(true);
    expect(
      isContextLengthExceededError(
        new AppError(AI_ERROR.PROVIDER_ERROR, {
          cause: new AppError(AI_ERROR.PROVIDER_ERROR, { cause: sdk }),
        }),
      ),
    ).toBe(true);
  });

  it("rejects timeout, network, abort, unsupported streaming and non-error values", () => {
    const excluded = [
      new OpenAI.APIConnectionTimeoutError(),
      new OpenAI.APIConnectionError({ message: "Connection error." }),
      new OpenAI.APIUserAbortError(),
      sdkError(400, {
        code: "stream_not_supported",
        message: "Streaming is not supported for this model",
      }),
      undefined,
      null,
      "context_length_exceeded",
      400,
      { status: 400 },
    ];

    for (const error of excluded) {
      expect(isContextLengthExceededError(error)).toBe(false);
    }

    const cyclic = new Error("cycle");
    cyclic.cause = cyclic;
    expect(isContextLengthExceededError(cyclic)).toBe(false);
  });
});

describe("callAiProvider context overflow classification", () => {
  it("maps recognized SDK overflows to CONTEXT_LENGTH_EXCEEDED with a safe message", async () => {
    const sdk = sdkError(400, {
      code: "context_length_exceeded",
      message: "private upstream token breakdown",
    });

    const error = (await providerFailure(sdk)) as AppError;

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: AI_ERROR.CONTEXT_LENGTH_EXCEEDED.code,
      statusCode: 502,
      message: AI_ERROR.CONTEXT_LENGTH_EXCEEDED.message,
      cause: sdk,
    });
    expect(error.message).not.toContain("private upstream");
  });

  it("classifies wrapped SDK overflow causes", async () => {
    const sdk = sdkError(422, {
      message: "This model's maximum context length is 128000 tokens",
    });
    const wrapped = new Error("upstream request failed", { cause: sdk });

    const error = await providerFailure(wrapped);

    expect(error).toMatchObject({
      code: AI_ERROR.CONTEXT_LENGTH_EXCEEDED.code,
      statusCode: 502,
      cause: wrapped,
    });
  });

  it("does not reclassify excluded provider failures", async () => {
    const excluded = [
      sdkError(400, { message: "invalid request payload" }),
      sdkError(400, {
        code: "stream_not_supported",
        message: "Streaming is not supported for this model",
      }),
      sdkError(401, {
        code: "context_length_exceeded",
        message: "maximum context length is 128000 tokens",
      }),
      sdkError(403, {
        code: "context_length_exceeded",
        message: "maximum context length is 128000 tokens",
      }),
      sdkError(429, {
        code: "context_length_exceeded",
        message: "maximum context length is 128000 tokens",
      }),
      sdkError(500, {
        code: "context_length_exceeded",
        message: "maximum context length is 128000 tokens",
      }),
      new OpenAI.APIConnectionError({ message: "Connection error." }),
      new OpenAI.APIConnectionTimeoutError(),
    ];

    for (const cause of excluded) {
      const error = await providerFailure(cause);
      expect(error).toMatchObject({
        code:
          cause instanceof OpenAI.APIConnectionTimeoutError
            ? AI_ERROR.PROVIDER_TIMEOUT.code
            : AI_ERROR.PROVIDER_ERROR.code,
        cause,
      });
    }
  });

  it("does not reclassify generic wrappers around excluded failures", async () => {
    const excluded = [
      new Error("timeout", { cause: new OpenAI.APIConnectionTimeoutError() }),
      new Error("rate limit", {
        cause: new Error("inner", {
          cause: sdkError(429, {
            code: "context_length_exceeded",
            message: "maximum context length",
          }),
        }),
      }),
      new Error("stream", {
        cause: new Error("inner", {
          cause: sdkError(400, {
            code: "stream_not_supported",
            message: "Streaming is not supported",
          }),
        }),
      }),
    ];

    for (const cause of excluded) {
      const error = await providerFailure(cause);
      expect(error).toMatchObject({
        code: AI_ERROR.PROVIDER_ERROR.code,
        statusCode: 502,
        cause,
      });
    }
  });

  it("keeps timeout and cancellation mappings unchanged", async () => {
    const timeout = await providerFailure(
      new OpenAI.APIConnectionTimeoutError(),
    );
    expect(timeout).toMatchObject({
      code: AI_ERROR.PROVIDER_TIMEOUT.code,
      statusCode: 504,
    });

    const abort = new OpenAI.APIUserAbortError();
    const classified = await providerFailure(abort);
    expect(classified).toMatchObject({
      code: AI_ERROR.PROVIDER_ERROR.code,
      statusCode: 502,
      cause: abort,
    });
  });
});
