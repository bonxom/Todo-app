import http from "./httpClient";
import { generateUUID } from "../utils/id";
import type { SkillDetail, SkillCreateInput } from "../types/skill";
import { useAuthStore } from "@/stores/useAuthStore";

export type DraftForm = Required<SkillCreateInput>;
export interface DraftRef {
  draftId: string;
  draftRevision: number;
}
export interface Snapshot extends DraftRef {
  form: DraftForm;
  targetSkillId?: string;
  baseVersion?: number;
  headRevision: number;
  expiresAt: string;
  status: string;
}
const root = "/api/ai/drafts";
export async function openDraftConversation(
  ref: DraftRef,
  locale: "en" | "vi",
) {
  return (
    await http.post<{ data: { conversationId: string } }>(
      root + "/" + ref.draftId + "/conversation",
      { expectedHeadRevision: ref.draftRevision, locale },
    )
  ).data.data.conversationId;
}
export async function readDraft(ref: DraftRef, signal?: AbortSignal) {
  return (
    await http.get<{ data: Snapshot }>(
      root + "/" + ref.draftId + "/revisions/" + ref.draftRevision,
      { signal },
    )
  ).data.data;
}
export async function draftPage<T>(
  id?: string,
  cursor?: string,
  signal?: AbortSignal,
) {
  return (
    await http.get<{ data: { items: T[]; next: string | null } }>(
      root + (id ? "/" + id + "/revisions" : ""),
      { params: { cursor }, signal },
    )
  ).data.data;
}
export async function discardDraft(ref: DraftRef) {
  await http.post(root + "/" + ref.draftId + "/discard", {
    expectedHeadRevision: ref.draftRevision,
    requestId: generateUUID(),
  });
}

// One queue per mounted editor. Keep the operation key across lost responses.
export class EditorDraft {
  private session = useAuthStore.getState().sessionRevision;
  private pending?: { body: string; requestId: string };
  private queue: Promise<unknown> = Promise.resolve();
  private snapshot?: DraftForm;
  ref?: DraftRef;
  started = false;
  constructor(
    private target: SkillDetail | null,
    initial?: Snapshot,
  ) {
    if (initial) {
      this.adopt(initial, initial.form);
    }
  }
  private check() {
    if (useAuthStore.getState().sessionRevision !== this.session)
      throw new Error("Session changed");
  }
  private async post<T>(path: string, payload: object) {
    this.check();
    const body = JSON.stringify([path, payload]);
    if (this.pending?.body !== body)
      this.pending = { body, requestId: generateUUID() };
    const response = await http.post<{ data: T }>(root + path, {
      ...payload,
      requestId: this.pending.requestId,
    });
    this.check();
    this.pending = undefined;
    return response.data.data;
  }
  adopt(ref: DraftRef, form: DraftForm) {
    this.ref = { draftId: ref.draftId, draftRevision: ref.draftRevision };
    this.snapshot = form;
    this.started = true;
  }
  matches(form: DraftForm) {
    const s = this.snapshot;
    return (
      !!s &&
      s.name === form.name &&
      s.description === form.description &&
      s.instructions === form.instructions &&
      s.enabled === form.enabled
    );
  }
  flush(form: DraftForm) {
    this.started = true;
    const run = this.queue.then(async () => {
      this.check();
      if (this.ref && this.matches(form)) return this.ref;
      const ref = this.ref
        ? await this.post<DraftRef>("/" + this.ref.draftId + "/revisions", {
            expectedHeadRevision: this.ref.draftRevision,
            form,
          })
        : await this.post<DraftRef>("", {
            form,
            ...(this.target
              ? {
                  targetSkillId: this.target.id,
                  baseVersion: this.target.version,
                }
              : {}),
          });
      this.adopt(ref, form);
      return ref;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
  async save(form: DraftForm) {
    const ref = await this.flush(form);
    return this.post<{ skillId: string; version: number }>(
      "/" + ref.draftId + "/save",
      { expectedHeadRevision: ref.draftRevision },
    );
  }
}
export async function restoreDraft(ref: DraftRef, draftRevision: number) {
  await http.post(root + "/" + ref.draftId + "/restore", {
    expectedHeadRevision: ref.draftRevision,
    draftRevision,
    requestId: generateUUID(),
  });
}
