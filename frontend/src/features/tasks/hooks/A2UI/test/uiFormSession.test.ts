import { describe, expect, it } from "vitest";
import {
  MAX_FORM_SURFACE_SESSIONS,
  MAX_CONVERSATION_FORM_DRAFT_BYTES,
  createUiFormSession,
  editUiFormField,
  freezeUiFormSubmit,
  storeUiFormSession,
} from "../uiFormSession";

const requestIdFixture = "11111111-1111-4111-8111-111111111111";
const actionIdFixture = "88888888-8888-4888-8888-888888888888";

describe("uiFormSession pure helpers and bounded draft cache", () => {
  it("tracks dirty edits, clones values on freeze, and preserves baseUpdatedAt", () => {
    const session = createUiFormSession(
      { title: "Old", priority: "Medium" },
      "2026-11-28T01:00:00.000Z",
    );
    expect(session.dirty).toBe(false);
    expect(session.baseline).toEqual({ title: "Old", priority: "Medium" });

    const dirty = editUiFormField(session, "title", "New");
    expect(dirty.dirty).toBe(true);
    expect(dirty.values).toEqual({ title: "New", priority: "Medium" });
    expect(dirty.baseline).toEqual({ title: "Old", priority: "Medium" });

    // Reverting to baseline clears dirty flag
    const reverted = editUiFormField(dirty, "title", "Old");
    expect(reverted.dirty).toBe(false);

    const pending = freezeUiFormSubmit(dirty, {
      requestId: requestIdFixture,
      actionId: actionIdFixture,
    });
    expect(pending.pending?.requestId).toBe(requestIdFixture);
    expect(pending.pending?.actionId).toBe(actionIdFixture);
    expect(pending.pending?.values).toEqual({
      title: "New",
      priority: "Medium",
    });
    expect(pending.pending?.baseUpdatedAt).toBe(session.baseUpdatedAt);

    // Mutating returned object does not mutate session frozen snapshot
    dirty.values.title = "Mutated";
    expect(pending.pending?.values.title).toBe("New");
  });

  it("evicts oldest clean sessions at 20-surface limit and refuses silent eviction when all are dirty", () => {
    const map = new Map<string, ReturnType<typeof createUiFormSession>>();
    for (let i = 0; i < MAX_FORM_SURFACE_SESSIONS; i++) {
      const s = createUiFormSession({ title: `T${i}` });
      storeUiFormSession(
        map,
        `conv-1`,
        `surf-${i}`,
        i === 0 ? s : editUiFormField(s, "title", `Dirty ${i}`),
      );
    }
    expect(map.size).toBe(MAX_FORM_SURFACE_SESSIONS);

    // Storing 21st evicts clean surf-0 first
    const added = storeUiFormSession(
      map,
      "conv-1",
      "surf-extra",
      editUiFormField(
        createUiFormSession({ title: "Extra" }),
        "title",
        "Extra dirty",
      ),
    );
    expect(added.ok).toBe(true);
    expect(map.has("surf-0")).toBe(false);
    expect(map.has("surf-extra")).toBe(true);

    // Now all 20 are dirty -> refuses silent eviction
    const refused = storeUiFormSession(
      map,
      "conv-1",
      "surf-blocked",
      createUiFormSession({ title: "New" }),
    );
    expect(refused.ok).toBe(false);
  });

  it("enforces 64 KiB serialized draft cap per conversation", () => {
    expect(MAX_CONVERSATION_FORM_DRAFT_BYTES).toBe(64 * 1024);
    const map = new Map<string, ReturnType<typeof createUiFormSession>>();
    const huge = "x".repeat(33 * 1024);
    const s1 = editUiFormField(
      createUiFormSession({ title: "a" }),
      "title",
      huge,
    );
    expect(storeUiFormSession(map, "conv-big", "s1", s1).ok).toBe(true);

    const s2 = editUiFormField(
      createUiFormSession({ title: "b" }),
      "title",
      huge,
    );
    const res = storeUiFormSession(map, "conv-big", "s2", s2);
    expect(res.ok).toBe(false);
  });

  it("accounts for frozen pending payloads and results in the 64 KiB cap and never evicts active or pending sessions", () => {
    const map = new Map<
      string,
      | ReturnType<typeof createUiFormSession>
      | {
          forms: Record<string, ReturnType<typeof createUiFormSession>>;
          results: Record<string, unknown[]>;
        }
    >();
    const bigTitle = "y".repeat(34 * 1024);
    const dirty = editUiFormField(
      createUiFormSession({ title: "a" }),
      "title",
      bigTitle,
    );
    expect(storeUiFormSession(map, "conv-cap", "s1", dirty).ok).toBe(true);

    // Freezing doubles serialized size (values + baseline + pending.values) -> exceeds 64 KiB
    const frozen = freezeUiFormSubmit(dirty, {
      requestId: requestIdFixture,
      actionId: actionIdFixture,
    });
    const frozenRes = storeUiFormSession(map, "conv-cap", "s1", frozen);
    expect(frozenRes).toEqual({ ok: false, reason: "byte_limit" });
    // Previous valid session remains intact
    expect(map.get("s1")).toBe(dirty);

    // Active clean session must not be evicted when activeSurfaceIds marks it active
    const surfaceMap = new Map<
      string,
      ReturnType<typeof createUiFormSession>
    >();
    for (let i = 0; i < MAX_FORM_SURFACE_SESSIONS; i++) {
      const base = createUiFormSession({ title: `T${i}` });
      const entry =
        i === 0
          ? base // clean but active!
          : freezeUiFormSubmit(base, {
              requestId: requestIdFixture,
              actionId: actionIdFixture,
            });
      storeUiFormSession(surfaceMap, "conv-active", `surf-${i}`, entry);
    }
    const activeIds = new Set(["surf-0"]);
    const refusedActive = storeUiFormSession(
      surfaceMap,
      "conv-active",
      "surf-21",
      createUiFormSession({ title: "New" }),
      { activeSurfaceIds: activeIds },
    );
    expect(refusedActive).toEqual({ ok: false, reason: "surface_limit" });
    expect(surfaceMap.has("surf-0")).toBe(true);
  });
});
