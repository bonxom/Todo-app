import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { z } from "zod";
import {
  deleteOwnAccount,
  runUserDeletedHooks,
  userQueries,
  USER_ERROR,
} from "../users/index.js";
import type { IUserDocument } from "../users/index.js";
import { invalidatedTokenRepository } from "./invalidatedToken.repository.js";
import { AppError } from "../../shared/errors/AppError.js";
import { AUTH_ERROR } from "./auth.errors.js";
import {
  hasErrorCode,
  mapDatabaseError,
} from "../../shared/errors/errorGuards.js";
import { requireLegacySessionWindow } from "./sessionAccess.js";
import { SessionClaimSchema } from "./auth.types.js";

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  token: string; // backward compat alias for accessToken
}

export interface AuthUserProfile {
  _id: mongoose.Types.ObjectId;
  email: string;
  name: string;
  dob?: Date;
  nationality?: string;
  role: "USER" | "ADMIN";
  avatarUrl: string;
  categories: unknown[];
  createdAt?: Date;
  updatedAt?: Date;
}

const RefreshPayloadSchema = z.object({
  id: z.string(),
  legacyWindow: z.boolean().optional(),
});

const ProfileCategorySchema = z.object({
  _id: z.unknown(),
  name: z.string(),
  description: z.string().optional(),
});

const isDocumentLike = (
  value: unknown,
): value is { toObject: () => Record<string, unknown> } =>
  typeof value === "object" &&
  value !== null &&
  "toObject" in value &&
  typeof value.toObject === "function";

const getRefreshSecret = (): string => process.env.JWT_REFRESH_SECRET!;

const durationToSeconds = (value: string): number | null => {
  const match = /^(\d+(?:\.\d+)?)\s*(s|m|h|d|w|y)?$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 3600,
    d: 86400,
    w: 604800,
    y: 31536000,
  };
  return Math.floor(amount * (match[2] ? multipliers[match[2]] : 1));
};

const signToken = (
  claims: Record<string, unknown>,
  secret: string,
  configured: string,
  cutoff: Date | null | undefined,
  options: jwt.SignOptions = {},
): string => {
  if (!cutoff) {
    return jwt.sign(claims, secret, {
      ...options,
      expiresIn: configured as jwt.SignOptions["expiresIn"],
    });
  }
  const cutoffSeconds = Math.floor(cutoff.getTime() / 1000);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const remaining = cutoffSeconds - nowSeconds;
  if (remaining <= 0) {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
  const configuredSeconds = durationToSeconds(configured);
  const lifetime =
    configuredSeconds === null
      ? remaining
      : Math.min(configuredSeconds, remaining);
  return jwt.sign({ ...claims, exp: nowSeconds + lifetime }, secret, options);
};

const generateTokens = (
  id: mongoose.Types.ObjectId | string,
  sessionVersion: number,
  cutoff?: Date | null,
  legacyWindow = false,
): AuthTokens => {
  const claims = {
    id: String(id),
    sessionVersion,
    ...(legacyWindow ? { legacyWindow: true } : {}),
  };
  const accessToken = signToken(
    claims,
    process.env.JWT_SECRET!,
    process.env.JWT_ACCESS_EXPIRES_IN!,
    cutoff,
  );
  const refreshToken = signToken(
    claims,
    getRefreshSecret(),
    process.env.JWT_REFRESH_EXPIRES_IN!,
    cutoff,
    { jwtid: randomUUID() },
  );
  return { accessToken, refreshToken, token: accessToken };
};

const addTokenToBlacklist = async (
  tokenString: string,
  idempotent: boolean,
): Promise<void> => {
  if (!tokenString) return;
  const decoded = jwt.decode(tokenString);
  const exp =
    typeof decoded === "object" &&
    decoded !== null &&
    "exp" in decoded &&
    typeof decoded.exp === "number"
      ? decoded.exp
      : null;
  const expiresAt = exp
    ? new Date(exp * 1000)
    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  try {
    await invalidatedTokenRepository.create({
      token: tokenString,
      expiresAt,
    });
  } catch (error: unknown) {
    if (!hasErrorCode(error, 11000)) throw error;
    if (!idempotent) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }
  }
};

const formatObjectId = (value: unknown): string =>
  value instanceof mongoose.Types.ObjectId || typeof value === "string"
    ? String(value)
    : "";

const presentCategories = (categories: readonly unknown[]): unknown[] =>
  categories.map((category) => {
    if (
      category instanceof mongoose.Types.ObjectId ||
      typeof category === "string"
    ) {
      return String(category);
    }
    const plain = isDocumentLike(category) ? category.toObject() : category;
    const parsed = ProfileCategorySchema.safeParse(plain);
    if (!parsed.success) return null;
    return {
      _id: formatObjectId(parsed.data._id),
      name: parsed.data.name,
      ...(parsed.data.description !== undefined
        ? { description: parsed.data.description }
        : {}),
    };
  });

const toAuthUserProfile = (user: IUserDocument): AuthUserProfile => ({
  _id: user._id,
  email: user.email,
  name: user.name,
  ...(user.dob instanceof Date ? { dob: user.dob } : {}),
  ...(typeof user.nationality === "string"
    ? { nationality: user.nationality }
    : {}),
  role: user.role === "ADMIN" ? "ADMIN" : "USER",
  avatarUrl: typeof user.avatarUrl === "string" ? user.avatarUrl : "",
  categories: presentCategories(user.categories ?? []),
  ...(user.createdAt instanceof Date ? { createdAt: user.createdAt } : {}),
  ...(user.updatedAt instanceof Date ? { updatedAt: user.updatedAt } : {}),
});

const parseRefreshToken = (
  refreshTokenString: string,
): {
  id: string;
  sessionVersion: number;
  cutoff: Date | null;
  legacyWindow: boolean;
} => {
  let decoded: unknown;
  try {
    decoded = jwt.verify(refreshTokenString, getRefreshSecret());
  } catch (error: unknown) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new AppError(AUTH_ERROR.REFRESH_TOKEN_EXPIRED, { cause: error });
    }
    if (error instanceof jwt.JsonWebTokenError) {
      throw new AppError(AUTH_ERROR.REFRESH_TOKEN_INVALID, { cause: error });
    }
    throw error;
  }

  const parsed = RefreshPayloadSchema.safeParse(decoded);
  if (!parsed.success || !mongoose.isObjectIdOrHexString(parsed.data.id)) {
    throw new AppError(AUTH_ERROR.REFRESH_TOKEN_INVALID);
  }

  const claim = SessionClaimSchema.safeParse(decoded);
  if (!claim.success) {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
  const legacyWindow =
    !claim.data.hasVersion || parsed.data.legacyWindow === true;
  if (legacyWindow) {
    return {
      id: parsed.data.id,
      sessionVersion: claim.data.hasVersion ? claim.data.sessionVersion : 0,
      cutoff: requireLegacySessionWindow(),
      legacyWindow: true,
    };
  }
  return {
    id: parsed.data.id,
    sessionVersion: claim.data.sessionVersion,
    cutoff: null,
    legacyWindow: false,
  };
};

export const authService = {
  async register(
    data: Record<string, unknown>,
  ): Promise<{ user: AuthUserProfile } & AuthTokens> {
    const existing = await userQueries.findByEmail(data.email as string);
    if (existing) throw new AppError(USER_ERROR.EMAIL_EXISTED);

    let user: IUserDocument;
    try {
      user = await userQueries.createUser({
        email: data.email,
        password: data.password,
        name: data.name,
        dob: data.dob,
        nationality: data.nationality || "Vietnam",
        role: "USER",
      });
    } catch (error: unknown) {
      throw mapDatabaseError(error, USER_ERROR.EMAIL_EXISTED);
    }

    const sessionVersion =
      Number.isSafeInteger(user.sessionVersion) && user.sessionVersion >= 0
        ? user.sessionVersion
        : 0;
    const tokens = generateTokens(user._id, sessionVersion);

    return { user: toAuthUserProfile(user), ...tokens };
  },

  async login(
    email: string,
    password: string,
  ): Promise<{ user: AuthUserProfile } & AuthTokens> {
    const user = await userQueries.findByEmailWithPassword(email);
    if (!user || user.status !== "ACTIVE") {
      throw new AppError(AUTH_ERROR.INVALID_CREDENTIALS);
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) throw new AppError(AUTH_ERROR.INVALID_CREDENTIALS);

    const sessionVersion =
      Number.isSafeInteger(user.sessionVersion) && user.sessionVersion >= 0
        ? user.sessionVersion
        : 0;
    const tokens = generateTokens(user._id, sessionVersion);

    return { user: toAuthUserProfile(user), ...tokens };
  },

  async refreshToken(refreshTokenString?: string): Promise<AuthTokens> {
    if (!refreshTokenString) {
      throw new AppError(AUTH_ERROR.REFRESH_TOKEN_MISSING);
    }

    const { id, sessionVersion, cutoff, legacyWindow } =
      parseRefreshToken(refreshTokenString);

    const isBlacklisted =
      await invalidatedTokenRepository.findByToken(refreshTokenString);
    if (isBlacklisted) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }

    const user = await userQueries.findById(id);
    if (
      !user ||
      user.status !== "ACTIVE" ||
      user.sessionVersion !== sessionVersion
    ) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }

    // Consume the refresh token exactly once before signing rotated tokens.
    await addTokenToBlacklist(refreshTokenString, false);

    return generateTokens(id, sessionVersion, cutoff, legacyWindow);
  },

  async logout(refreshTokenString?: string): Promise<void> {
    if (refreshTokenString) {
      await addTokenToBlacklist(refreshTokenString, true);
    }
  },

  async getMe(
    userId: mongoose.Types.ObjectId | string,
  ): Promise<AuthUserProfile> {
    const user = await userQueries.findByIdPopulated(userId);
    if (!user) throw new AppError(USER_ERROR.NOT_FOUND);
    return toAuthUserProfile(user);
  },

  async changePassword(
    userId: mongoose.Types.ObjectId | string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await userQueries.findByIdWithPassword(userId);
    if (!user) throw new AppError(USER_ERROR.NOT_FOUND);

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) throw new AppError(USER_ERROR.CURRENT_PASSWORD_INCORRECT);

    const isSame = await user.comparePassword(newPassword);
    if (isSame) throw new AppError(USER_ERROR.NEW_PASSWORD_SAME_AS_CURRENT);

    user.password = newPassword;
    await user.save();
  },

  async updateInfo(
    userId: mongoose.Types.ObjectId | string,
    data: Record<string, unknown>,
  ): Promise<AuthUserProfile> {
    const ALLOWED_FIELDS = ["email", "name", "dob", "nationality", "avatarUrl"];
    const filtered: Record<string, unknown> = {};
    for (const key of ALLOWED_FIELDS) {
      if (data[key] !== undefined) filtered[key] = data[key];
    }

    if (Object.keys(filtered).length === 0) {
      throw new AppError(USER_ERROR.NO_FIELDS_TO_UPDATE);
    }

    let user: IUserDocument | null;
    try {
      user = await userQueries.updateById(userId, filtered);
    } catch (error: unknown) {
      throw mapDatabaseError(error, USER_ERROR.EMAIL_EXISTED);
    }
    if (!user) throw new AppError(USER_ERROR.NOT_FOUND);
    return toAuthUserProfile(user);
  },

  async selfDelete(
    userId: mongoose.Types.ObjectId | string,
    sessionVersion: number,
    role: string,
  ): Promise<void> {
    if (role !== "USER") {
      throw new AppError(AUTH_ERROR.FORBIDDEN);
    }
    const deleted = await deleteOwnAccount(String(userId), sessionVersion);
    if (!deleted) {
      throw new AppError(AUTH_ERROR.SESSION_REVOKED);
    }
    await runUserDeletedHooks(deleted._id);
  },
};
