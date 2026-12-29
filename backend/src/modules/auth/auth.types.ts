import { Document, Model } from "mongoose";
import { z } from "zod";

export interface IInvalidatedToken {
  token: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IInvalidatedTokenDocument
  extends IInvalidatedToken, Document {}

export type IInvalidatedTokenModel = Model<IInvalidatedTokenDocument>;

const nonNegativeSafeInteger = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);

export const SessionClaimSchema = z
  .object({
    sessionVersion: nonNegativeSafeInteger.optional(),
  })
  .transform((value) => ({
    hasVersion: value.sessionVersion !== undefined,
    sessionVersion: value.sessionVersion ?? 0,
  }));
