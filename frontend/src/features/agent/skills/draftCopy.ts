import type { SkillDraft } from "@/shared/types/domain";
import { generateUUID } from "@/shared/utils/id";
import { useAuthStore } from "@/stores/useAuthStore";
let copy: { key: string; skill: SkillDraft } | undefined;
useAuthStore.subscribe((state, last) => {
  if (state.sessionRevision !== last.sessionRevision) copy = undefined;
});
export function stageCopy(skill: SkillDraft) {
  copy = { key: generateUUID(), skill };
  return copy.key;
}
export function getCopy(key: unknown) {
  return copy?.key === key ? copy?.skill : undefined;
}
