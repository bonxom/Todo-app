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
  currentReleaseId: string | null;
  currentVersion: string | null;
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
  _id: { type: String, required: true, immutable: true },
  skillId: { type: String, required: true, immutable: true },
  publicationId: { type: String, required: true, immutable: true },
  sequence: { type: Number, required: true, min: 1, immutable: true },
  version: { type: String, required: true, immutable: true },
  description: { type: String, required: true, immutable: true },
  activation: {
    type: String,
    enum: ["always", "on_demand"],
    required: true,
    immutable: true,
  },
  entrypoint: { type: String, required: true, immutable: true },
  documents: { type: [skillDocumentSchema], required: true, immutable: true },
  createdAt: { type: Date, required: true, default: Date.now, immutable: true },
});
releaseSchema.index({ skillId: 1, sequence: 1 }, { unique: true });
releaseSchema.index({ publicationId: 1 }, { unique: true });

const skillSchema = new Schema<ISystemSkill>({
  _id: { type: String, required: true, immutable: true },
  slug: { type: String, required: true, immutable: true },
  description: { type: String, required: true },
  activation: { type: String, enum: ["always", "on_demand"], required: true },
  enabled: { type: Boolean, required: true },
  archived: { type: Boolean, required: true, default: false },
  revision: { type: Number, required: true, min: 0 },
  currentReleaseId: { type: String, default: null },
  currentVersion: { type: String, default: null },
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
skillSchema.index({ slug: 1 }, { unique: true });

const catalogReleaseRefSchema = new Schema<ICatalogReleaseRef>(
  {
    skillId: { type: String, required: true },
    releaseId: { type: String, required: true },
    version: { type: String, required: true },
  },
  { _id: false },
);

const catalogSchema = new Schema<ISystemSkillCatalog>({
  _id: { type: String, required: true, immutable: true },
  generation: { type: Number, required: true, min: 1, immutable: true },
  releases: {
    type: [catalogReleaseRefSchema],
    required: true,
    immutable: true,
  },
  createdAt: { type: Date, required: true, default: Date.now, immutable: true },
  updatedAt: { type: Date, required: true, default: Date.now, immutable: true },
});
catalogSchema.index(
  { generation: 1 },
  {
    unique: true,
    partialFilterExpression: { _id: { $type: "string" } },
  },
);
catalogSchema.index({ generation: -1 });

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
