import mongoose, { type ClientSession } from "mongoose";
import Attachment from "./attachment.model.js";
import type { AttachmentView } from "./attachment.types.js";
import { decodeFilename } from "./attachmentFile.utils.js";
import { documentUnits } from "./documents/contract.js";

const MAX_RECENT_DOCUMENTS = 8;
const RECENT_DOCUMENT_MIME_TYPES = Object.keys(documentUnits);

export const attachmentRepository = {
  async hasAttachedImage(userId: string, conversationId: string) {
    return Boolean(
      await Attachment.exists({
        userId,
        conversationId,
        state: "attached",
        mimeType: { $regex: /^image\// },
      }),
    );
  },
  async recentDocuments(
    userId: string,
    conversationId: string,
    excludeIds: string[],
    limit: number,
  ): Promise<AttachmentView[]> {
    const boundedLimit = Math.min(
      MAX_RECENT_DOCUMENTS,
      Math.max(0, Math.floor(limit)),
    );
    if (!boundedLimit) return [];
    const records = await Attachment.find({
      userId,
      conversationId,
      state: "attached",
      mimeType: { $in: RECENT_DOCUMENT_MIME_TYPES },
      _id: { $nin: excludeIds },
    })
      .select({ _id: 1, name: 1, mimeType: 1, size: 1 })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(boundedLimit)
      .lean();
    return records.map((record) => ({
      id: record._id,
      name: decodeFilename(record.name),
      mimeType: record.mimeType,
      size: record.size,
    }));
  },
  create: (
    record: Omit<AttachmentView, "id"> & {
      _id: string;
      userId: string;
      conversationId: string;
      objectKey: string;
    },
    session?: ClientSession,
  ) =>
    session
      ? Attachment.create([record], { session }).then(([created]) => created)
      : Attachment.create(record),
  async sumAttachmentBytes(
    ownerId: string,
    session?: ClientSession,
  ): Promise<number> {
    const cursor = Attachment.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(ownerId) } },
      { $group: { _id: null, total: { $sum: "$size" } } },
    ]);
    if (session) cursor.session(session);
    const rows: Array<{ total?: number }> = await cursor;
    return Number(rows[0]?.total ?? 0);
  },
  async ready(id: string) {
    return (
      (
        await Attachment.updateOne(
          { _id: id, state: "staging" },
          { $set: { state: "uploaded" } },
        )
      ).matchedCount === 1
    );
  },
  get: (userId: string, conversationId: string, id: string) =>
    Attachment.findOne({
      _id: id,
      userId,
      conversationId,
      state: { $in: ["uploaded", "attached"] },
    }).lean(),
  claimUnused: (
    userId: string,
    conversationId: string,
    id: string,
    before?: Date,
  ) =>
    Attachment.findOneAndUpdate(
      {
        _id: id,
        userId,
        conversationId,
        state: { $in: ["staging", "uploaded", "deleting"] },
        ...(before ? { createdAt: { $lt: before } } : {}),
      },
      { $set: { state: "deleting" } },
      { new: true },
    ).lean(),
  delete: (id: string) => Attachment.deleteOne({ _id: id, state: "deleting" }),
  stale: (before: Date) =>
    Attachment.find({
      state: { $in: ["staging", "uploaded", "deleting"] },
      createdAt: { $lt: before },
    })
      .limit(100)
      .lean(),
  async bind(
    userId: string,
    conversationId: string,
    ids: string[],
    session: ClientSession,
  ) {
    const results = [];
    for (const id of ids)
      results.push(
        await Attachment.findOneAndUpdate(
          { _id: id, userId, conversationId, state: "uploaded" },
          { $set: { state: "attached" } },
          { new: true, session },
        ).lean(),
      );
    return results;
  },
};
