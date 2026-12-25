import mongoose, { Schema } from "mongoose";

export type IntegrationProvider = "google" | "microsoft" | "remote_mcp";
export type IntegrationTransport = "builtin_oauth" | "remote_http";
export type ExternalServiceKey = "gmail" | "outlook" | "teams";
export type ExternalServiceStatus = "active" | "unsupported" | "missing_scope";
export type ExternalConnectionStatus = "connected" | "needs_reauth" | "error";
export type ExternalAccountType = "personal" | "work_school" | "unknown";

export interface ExternalServiceState {
  enabled: boolean;
  status: ExternalServiceStatus;
  reasonCode: string | null;
}

export interface ExternalConnectionDoc {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  provider: IntegrationProvider;
  transport: IntegrationTransport;
  externalAccountId: string;
  accountEmail: string | null;
  accountDisplayName: string | null;
  accountType: ExternalAccountType;
  tenantId: string | null;
  status: ExternalConnectionStatus;
  services: Partial<Record<ExternalServiceKey, ExternalServiceState>>;
  grantedScopes: string[];
  encryptedAccessToken: string;
  encryptedRefreshToken: string | null;
  tokenExpiresAt: Date | null;
  keyVersion: number;
  refreshNonce: number;
  lastUsedAt: Date | null;
  lastTestedAt: Date | null;
  lastErrorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const serviceStateSchema = new Schema(
  {
    enabled: { type: Boolean, required: true, default: true },
    status: {
      type: String,
      enum: ["active", "unsupported", "missing_scope"],
      required: true,
      default: "active",
    },
    reasonCode: { type: String, default: null },
  },
  { _id: false },
);

const servicesSchema = new Schema(
  {
    gmail: { type: serviceStateSchema, default: undefined },
    outlook: { type: serviceStateSchema, default: undefined },
    teams: { type: serviceStateSchema, default: undefined },
  },
  { _id: false },
);

const externalConnectionSchema = new Schema<ExternalConnectionDoc>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ["google", "microsoft", "remote_mcp"],
      required: true,
    },
    transport: {
      type: String,
      enum: ["builtin_oauth", "remote_http"],
      required: true,
    },
    externalAccountId: { type: String, required: true, trim: true },
    accountEmail: { type: String, default: null, trim: true },
    accountDisplayName: { type: String, default: null, trim: true },
    accountType: {
      type: String,
      enum: ["personal", "work_school", "unknown"],
      default: "unknown",
      required: true,
    },
    tenantId: { type: String, default: null },
    status: {
      type: String,
      enum: ["connected", "needs_reauth", "error"],
      required: true,
      default: "connected",
    },
    services: { type: servicesSchema, default: () => ({}) },
    grantedScopes: { type: [String], default: [] },
    encryptedAccessToken: { type: String, required: true },
    encryptedRefreshToken: { type: String, default: null },
    tokenExpiresAt: { type: Date, default: null },
    keyVersion: { type: Number, required: true, default: 1 },
    refreshNonce: { type: Number, required: true, default: 0 },
    lastUsedAt: { type: Date, default: null },
    lastTestedAt: { type: Date, default: null },
    lastErrorCode: { type: String, default: null },
  },
  { timestamps: true, collection: "external_connections" },
);

externalConnectionSchema.index(
  { userId: 1, provider: 1 },
  { unique: true, partialFilterExpression: { transport: "builtin_oauth" } },
);
externalConnectionSchema.index({ userId: 1, updatedAt: -1 });

const ExternalConnection = mongoose.model<ExternalConnectionDoc>(
  "ExternalConnection",
  externalConnectionSchema,
);

export default ExternalConnection;
