export type DocumentUnit = "line" | "record" | "page";

export type Cursor = { unit: number; offset: number };

export type ReadArgs = {
  attachmentId: string;
  start?: number;
  end?: number;
  cursor?: Cursor;
};

export type SearchArgs = {
  attachmentId: string;
  query: string;
  cursor?: Cursor;
};

export type DocumentRequest =
  | { tool: "read_attachment"; args: ReadArgs }
  | { tool: "search_attachment"; args: SearchArgs };

export type SourceUnit = {
  unit: number;
  text: string;
  unreadable?: boolean;
};

export type DocumentSource = {
  unit: DocumentUnit;
  total: number | null;
  units(start: number, signal: AbortSignal): AsyncIterable<SourceUnit>;
  close(): Promise<void>;
};

export type WindowItem = {
  unit: number;
  offset: number;
  text: string;
  partial: boolean;
};

export type WindowResult = {
  ok: true;
  attachmentId: string;
  name: string;
  unit: DocumentUnit;
  total: number | null;
  items: WindowItem[];
  hasMore: boolean;
  nextCursor: Cursor | null;
  unreadablePages: number[];
  untrusted: true;
};

export type FailureCode =
  | "TOOL_NOT_ALLOWED"
  | "INVALID_TOOL_ARGUMENTS"
  | "ATTACHMENT_RANGE_INVALID"
  | "ATTACHMENT_NOT_FOUND"
  | "UNSUPPORTED_ATTACHMENT"
  | "ATTACHMENT_UNAVAILABLE"
  | "ATTACHMENT_PARSE_FAILED"
  | "PDF_PASSWORD_REQUIRED"
  | "NO_EXTRACTABLE_TEXT"
  | "ATTACHMENT_LIMIT_EXCEEDED"
  | "ATTACHMENT_BUDGET_EXHAUSTED"
  | "ATTACHMENT_TIMEOUT"
  | "TURN_BUDGET_EXHAUSTED";

export type Failure = {
  ok: false;
  code: FailureCode;
  message: string;
};

export const documentUnits = {
  "text/plain": "line",
  "text/markdown": "line",
  "text/csv": "record",
  "application/pdf": "page",
} as const;

export function documentUnit(mime: string): DocumentUnit | undefined {
  if (!Object.hasOwn(documentUnits, mime)) return undefined;
  return documentUnits[mime as keyof typeof documentUnits];
}

const failureMessages = {
  TOOL_NOT_ALLOWED: "Attachment tools are not allowed in this context.",
  INVALID_TOOL_ARGUMENTS: "Invalid attachment tool arguments.",
  ATTACHMENT_RANGE_INVALID:
    "The requested range or cursor is outside the document.",
  ATTACHMENT_NOT_FOUND: "Attachment not found in this conversation.",
  UNSUPPORTED_ATTACHMENT:
    "This attachment cannot be read as a document. Use analyze_image for images.",
  ATTACHMENT_UNAVAILABLE: "The attachment is currently unavailable.",
  ATTACHMENT_PARSE_FAILED: "The attachment could not be parsed.",
  PDF_PASSWORD_REQUIRED: "This PDF is password-protected and cannot be opened.",
  NO_EXTRACTABLE_TEXT:
    "No extractable text was found in the requested part of the document. Scanned or image-only PDF pages cannot be read because OCR is not supported.",
  ATTACHMENT_LIMIT_EXCEEDED:
    "The attachment exceeds the supported processing limits.",
  ATTACHMENT_BUDGET_EXHAUSTED:
    "The attachment budget for this turn cannot fit another result.",
  ATTACHMENT_TIMEOUT: "Attachment reading timed out.",
  TURN_BUDGET_EXHAUSTED: "The turn time budget is exhausted.",
} satisfies Record<FailureCode, string>;

export function isFailureCode(code: unknown): code is FailureCode {
  return typeof code === "string" && Object.hasOwn(failureMessages, code);
}

export function failure(code: FailureCode): Failure {
  return { ok: false, code, message: failureMessages[code] };
}
