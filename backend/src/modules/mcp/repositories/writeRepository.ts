import mongoose from "mongoose";

export { taskCommandRepository as writeRepository } from "../../tasks/index.js";

export const McpWriteReceipt = mongoose.model("McpWriteReceipt");
