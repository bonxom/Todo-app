import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/shared/config/db.js";
import { migrateStaffAccess } from "../src/modules/admin/index.js";

const parseArgs = (
  argv: string[],
): { apply: boolean; recoveryIds: string[] } => {
  let apply = false;
  const recoveryIds: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") {
      apply = true;
      continue;
    }
    if (arg === "--recovery-account") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--recovery-account requires an account id");
      }
      recoveryIds.push(value);
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return { apply, recoveryIds };
};

try {
  const { apply, recoveryIds } = parseArgs(process.argv.slice(2));
  await connectDB();
  const result = await migrateStaffAccess({ recoveryIds, apply });
  console.log(JSON.stringify(result));
} catch (error: unknown) {
  console.error(
    "Staff access migration failed:",
    error instanceof Error ? error.message : "unknown error",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
