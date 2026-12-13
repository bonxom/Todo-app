import { create } from "zustand";
import { z } from "zod";
import type { SkillContext, SkillDraft } from "@/shared/types/domain";

export const draftSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  instructions: z.string().trim().min(1).max(10000),
  revision: z.string().optional(),
});

interface AuthoringState {
  context?: SkillContext;
  sentRevision?: string;
  onProposal?: (draft: SkillDraft) => void;
  openRequest: number;
  applied?: string;
  attach: (context: SkillContext) => void;
  detach: () => void;
}

export const useSkillAuthoring = create<AuthoringState>((set) => ({
  openRequest: 0,
  attach: (context) =>
    set((state) => ({
      context,
      openRequest: state.openRequest + 1,
      applied: undefined,
      sentRevision: undefined,
    })),
  detach: () =>
    set({ context: undefined, applied: undefined, sentRevision: undefined }),
}));
