import {
  UPSTREAM_CONNECT_TIMEOUT_MS,
  UpstreamRequestError,
  mapUpstreamFailure,
  normalizeUpstreamError,
  toConnectorFailure,
} from "./upstreamError.js";

export interface UpstreamFetchOptions {
  source: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface CombinedSignal {
  signal: AbortSignal;
  cleanup(): void;
}

function createCombinedSignal(
  caller: AbortSignal | undefined,
  timeoutMs: number,
): CombinedSignal {
  const controller = new AbortController();
  const onAbort = () => {
    controller.abort(
      caller?.reason ?? new DOMException("Request aborted", "AbortError"),
    );
  };
  if (caller) {
    if (caller.aborted) onAbort();
    else caller.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException("External request timed out", "TimeoutError"),
    );
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer);
      caller?.removeEventListener("abort", onAbort);
    },
  };
}

export async function upstreamFetchJson<T>(
  fetchImpl: typeof globalThis.fetch,
  url: string,
  options: UpstreamFetchOptions,
): Promise<T> {
  const { signal, cleanup } = createCombinedSignal(
    options.signal,
    options.timeoutMs ?? UPSTREAM_CONNECT_TIMEOUT_MS,
  );
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...options.headers,
    };
    if (options.body !== undefined && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const response = await fetchImpl(url, {
      method: options.method ?? "GET",
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      signal,
    });
    if (!response.ok) {
      let snippet: string | undefined;
      try {
        snippet = (await response.text()).slice(0, 300);
      } catch {
        snippet = undefined;
      }
      normalizeUpstreamError(options.source, response.status, snippet);
    }
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      throw new UpstreamRequestError(
        options.source,
        toConnectorFailure(error),
        response.status,
      );
    }
    if (!text) return {} as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new UpstreamRequestError(
        options.source,
        mapUpstreamFailure({ status: null }),
        response.status,
      );
    }
  } catch (error) {
    if (error instanceof UpstreamRequestError) throw error;
    throw new UpstreamRequestError(options.source, toConnectorFailure(error));
  } finally {
    cleanup();
  }
}
