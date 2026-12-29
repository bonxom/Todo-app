import mongoose, { Schema } from "mongoose";
import type { SkillActivation } from "./types.js";

export interface ISystemSkillDocument {
  path: string;
  text: string;
}

export interface ISystemSkillRelease {
  _id: string;
  skillId: string;
  publicationId: string;
  sequence: number;
  version: string;
  description: string;
  activation: SkillActivation;
  entrypoint: string;
  documents: ISystemSkillDocument[];
  createdAt: Date;
}

export interface ISystemSkill {
  _id: string;
  slug: string;
  description: string;
  activation: SkillActivation;
  enabled: boolean;
  archived: boolean;
  revision: number;
  currentReleaseId: string;
  currentVersion: string;
  draft: {
    description: string;
    instructions: string;
    activation: SkillActivation;
    revision: number;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICatalogReleaseRef {
  skillId: string;
  releaseId: string;
  version: string;
}

export interface ISystemSkillCatalog {
  _id: string;
  generation: number;
  releases: ICatalogReleaseRef[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ISystemSkillAudit {
  actorId: mongoose.Types.ObjectId;
  skillId: string;
  operation: string;
  previousRevision: number | null;
  newRevision: number | null;
  previousPublicationId: string | null;
  newPublicationId: string | null;
  requestId: string;
  occurredAt: Date;
}

const skillDocumentSchema = new Schema<ISystemSkillDocument>(
  {
    path: { type: String, required: true },
    text: { type: String, required: true },
  },
  { _id: false },
);

const releaseSchema = new Schema<ISystemSkillRelease>({
  _id: { type: String, required: true },
  skillId: { type: String, required: true, index: true },
  publicationId: { type: String, required: true },
  sequence: { type: Number, required: true, min: 1 },
  version: { type: String, required: true },
  description: { type: String, required: true },
  activation: { type: String, enum: ["always", "on_demand"], required: true },
  entrypoint: { type: String, required: true },
  documents: { type: [skillDocumentSchema], required: true },
  createdAt: { type: Date, required: true, default: Date.now },
});

const skillSchema = new Schema<ISystemSkill>({
  _id: { type: String, required: true },
  slug: { type: String, required: true },
  description: { type: String, required: true },
  activation: { type: String, enum: ["always", "on_demand"], required: true },
  enabled: { type: Boolean, required: true },
  archived: { type: Boolean, required: true, default: false },
  revision: { type: Number, required: true, min: 0 },
  currentReleaseId: { type: String, required: true },
  currentVersion: { type: String, required: true },
  draft: {
    type: new Schema(
      {
        description: { type: String, required: true },
        instructions: { type: String, required: true },
        activation: {
          type: String,
          enum: ["always", "on_demand"],
          required: true,
        },
        revision: { type: Number, required: true, min: 1 },
      },
      { _id: false },
    ),
    required: false,
    default: null,
  },
  createdAt: { type: Date, required: true, default: Date.now },
  updatedAt: { type: Date, required: true, default: Date.now },
});

const catalogReleaseRefSchema = new Schema<ICatalogReleaseRef>(
  {
    skillId: { type: String, required: true },
    releaseId: { type: String, required: true },
    version: { type: String, required: true },
  },
  { _id: false },
);

const catalogSchema = new Schema<ISystemSkillCatalog>({
  _id: { type: String, required: true },
  generation: { type: Number, required: true, min: 1 },
  releases: { type: [catalogReleaseRefSchema], required: true },
  createdAt: { type: Date, required: true, default: Date.now },
  updatedAt: { type: Date, required: true, default: Date.now },
});

const auditSchema = new Schema<ISystemSkillAudit>({
  actorId: { type: Schema.Types.ObjectId, required: true },
  skillId: { type: String, required: true },
  operation: { type: String, required: true },
  previousRevision: { type: Number, required: false, default: null },
  newRevision: { type: Number, required: false, default: null },
  previousPublicationId: { type: String, required: false, default: null },
  newPublicationId: { type: String, required: false, default: null },
  requestId: { type: String, required: true },
  occurredAt: { type: Date, required: true, default: Date.now },
});
auditSchema.index({ occurredAt: -1 });

export const SystemSkillCatalogModel = mongoose.model<ISystemSkillCatalog>(
  "SystemSkillCatalog",
  catalogSchema,
  "system_skill_catalog",
);

export const SystemSkillModel = mongoose.model<ISystemSkill>(
  "SystemSkill",
  skillSchema,
  "system_skills",
);

export const SystemSkillReleaseModel = mongoose.model<ISystemSkillRelease>(
  "SystemSkillRelease",
  releaseSchema,
  "system_skill_releases",
);

export const SystemSkillAuditModel = mongoose.model<ISystemSkillAudit>(
  "SystemSkillAudit",
  auditSchema,
  "system_skill_audits",
);
