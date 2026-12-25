import mongoose, { Schema } from "mongoose";

export type OAuthAttemptProvider = "google" | "microsoft";

export interface OAuthAttemptDoc {
  _id: mongoose.Types.ObjectId;
  stateHash: string;
  userId: mongoose.Types.ObjectId;
  provider: OAuthAttemptProvider;
  requestedServices: string[];
  encryptedCodeVerifier: string;
  returnPath: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const oauthAttemptSchema = new Schema<OAuthAttemptDoc>(
  {
    stateHash: { type: String, required: true },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ["google", "microsoft"],
      required: true,
    },
    requestedServices: { type: [String], default: [] },
    encryptedCodeVerifier: { type: String, required: true },
    returnPath: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: "oauth_attempts" },
);

oauthAttemptSchema.index({ stateHash: 1 }, { unique: true });
oauthAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const OAuthAttempt = mongoose.model<OAuthAttemptDoc>(
  "OAuthAttempt",
  oauthAttemptSchema,
);

export default OAuthAttempt;
