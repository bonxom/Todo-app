import mongoose, { Schema } from "mongoose";
import type {
  TaskCommandOutput,
  UiCommandOrigin,
} from "../types/ITaskCommand.js";

// Existing service/repository operations join Connection.transaction automatically.
mongoose.set("transactionAsyncLocalStorage", true);

export interface TaskCommandReceipt {
  _id: string;
  userId: string;
  operation: string;
  fingerprint: string;
  requestId: string;
  taskId: string;
  output: TaskCommandOutput;
  origin?: UiCommandOrigin;
  createdAt: Date;
}

export interface ResourceCommandReceipt {
  _id: string;
  userId: string;
  operation: string;
  fingerprint: string;
  requestId: string;
  resourceKind: "project" | "category" | "workspace";
  resourceId: string;
  resourceOutput: Record<string, unknown>;
  origin?: UiCommandOrigin;
  createdAt: Date;
}

const originSchema = new Schema<UiCommandOrigin>(
  {
    channel: { type: String, enum: ["a2ui"], required: true },
    conversationId: { type: String, required: true },
    turnId: { type: String, required: true },
    surfaceId: { type: String, required: true },
    actionId: { type: String, required: true },
  },
  { _id: false },
);

type StoredReceipt = Omit<TaskCommandReceipt, "taskId" | "output"> & {
  taskId?: string;
  output?: TaskCommandOutput;
  resourceKind?: ResourceCommandReceipt["resourceKind"];
  resourceId?: string;
  resourceOutput?: Record<string, unknown>;
};

const receiptSchema = new Schema<StoredReceipt>(
  {
    _id: String,
    userId: { type: String, required: true, index: true },
    operation: { type: String, required: true },
    fingerprint: { type: String, required: true },
    requestId: { type: String, required: true },
    taskId: {
      type: String,
      required: function (this: StoredReceipt): boolean {
        return !this.resourceKind;
      },
    },
    output: {
      type: Schema.Types.Mixed,
      required: function (this: StoredReceipt): boolean {
        return !this.resourceKind;
      },
    },
    resourceKind: { type: String, enum: ["project", "category", "workspace"] },
    resourceId: String,
    resourceOutput: Schema.Types.Mixed,
    origin: { type: originSchema, required: false },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

receiptSchema.index({
  userId: 1,
  "origin.channel": 1,
  "origin.conversationId": 1,
  createdAt: -1,
  _id: -1,
});

export const McpWriteReceipt = mongoose.model<StoredReceipt>(
  "McpWriteReceipt",
  receiptSchema,
);

const lockSchema = new Schema(
  { _id: String, revision: { type: Number, default: 0 } },
  { versionKey: false },
);

const McpWriteLock = mongoose.model("McpWriteLock", lockSchema);

const confirmedPreCommitTxAborts = new WeakSet<object>();

const hasUncertainMongoLabel = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    hasErrorLabel?: (label: string) => boolean;
    errorLabels?: unknown;
  };
  if (typeof candidate.hasErrorLabel === "function") {
    if (
      candidate.hasErrorLabel("UnknownTransactionCommitResult") ||
      candidate.hasErrorLabel("TransientTransactionError")
    ) {
      return true;
    }
  }
  if (Array.isArray(candidate.errorLabels)) {
    return (
      candidate.errorLabels.includes("UnknownTransactionCommitResult") ||
      candidate.errorLabels.includes("TransientTransactionError")
    );
  }
  return false;
};

export const isConfirmedPreCommitTxAbort = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  !hasUncertainMongoLabel(error) &&
  confirmedPreCommitTxAborts.has(error);

export const taskCommandRepository = {
  async transaction<T>(
    userId: string,
    operation: (session: mongoose.ClientSession) => Promise<T>,
  ): Promise<T> {
    // Provision outside the transaction; the unique _id handles concurrent first use.
    try {
      await McpWriteLock.updateOne(
        { _id: userId },
        { $setOnInsert: { revision: 0 } },
        { upsert: true },
      );
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    let callbackCompleted = false;
    let callbackError: unknown = null;
    try {
      return await mongoose.connection.transaction(
        async (session) => {
          callbackCompleted = false;
          callbackError = null;
          await McpWriteLock.updateOne(
            { _id: userId },
            { $inc: { revision: 1 } },
          );
          try {
            const value = await operation(session);
            callbackCompleted = true;
            return value;
          } catch (error) {
            callbackError = error;
            throw error;
          }
        },
        {
          readPreference: "primary",
          writeConcern: { w: "majority" },
          maxCommitTimeMS: 10000,
        },
      );
    } catch (error) {
      if (
        !callbackCompleted &&
        error === callbackError &&
        typeof error === "object" &&
        error !== null &&
        !hasUncertainMongoLabel(error)
      ) {
        confirmedPreCommitTxAborts.add(error);
      }
      throw error;
    }
  },

  findReceipt: (id: string) =>
    McpWriteReceipt.findOne({ _id: id, taskId: { $exists: true } })
      .lean<TaskCommandReceipt>()
      .exec(),

  saveReceipt: (receipt: Omit<TaskCommandReceipt, "createdAt">) =>
    McpWriteReceipt.create(receipt),

  findResourceReceipt: (id: string) =>
    McpWriteReceipt.findOne({ _id: id, resourceKind: { $exists: true } })
      .lean<ResourceCommandReceipt>()
      .exec(),

  findResourceDeletion: (
    resourceKind: string,
    resourceId: string,
    userId: string,
  ) =>
    McpWriteReceipt.findOne({
      resourceKind,
      resourceId,
      userId,
      operation: `${resourceKind}.delete`,
    })
      .lean()
      .exec(),

  saveResourceReceipt: (receipt: Omit<ResourceCommandReceipt, "createdAt">) =>
    McpWriteReceipt.create(receipt),

  findRecentByUiOrigin: async (
    userId: string,
    conversationId: string,
    limit = 3,
  ) => {
    if (
      mongoose.connection.readyState !== 1 ||
      !mongoose.Types.ObjectId.isValid(userId)
    ) {
      return [];
    }
    return McpWriteReceipt.find({
      userId,
      "origin.channel": "a2ui",
      "origin.conversationId": conversationId,
    })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean()
      .exec();
  },
};
