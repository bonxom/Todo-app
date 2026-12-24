export const MAX_DOCUMENT_CHARS = 10_000;
export const MAX_TURN_SKILL_CHARS = 30_000;

export type SkillActivation = "always" | "on_demand";

export type SkillSummary = Readonly<{
  id: string;
  description: string;
  version: string;
  activation?: SkillActivation;
}>;

export type SkillDocument = Readonly<{
  skillId: string;
  document: string;
  version: string;
  uri: string;
  text: string;
}>;

export interface SkillRegistry {
  list(): SkillSummary[];
  read(skillId: string, document?: string): SkillDocument;
  documents(): SkillDocument[];
}

export class SkillError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SkillError";
    this.code = code;
  }
}

export interface SkillDraftResult {
  skillDraft?: {
    name: string;
    description: string;
    instructions: string;
    revision?: string;
    draftId?: string;
    draftRevision?: number;
    expiresAt?: string;
    enabled?: boolean;
  };
  skillDraftRef?: {
    draftId: string;
    draftRevision: number;
    revision?: string;
  };
}

export type SkillAwareContext = {
  kind?: string;
  revision?: string;
  name?: string;
  description?: string;
  instructions?: string;
  draftId?: string;
  draftRevision?: number;
};
