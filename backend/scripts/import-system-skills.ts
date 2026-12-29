import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../src/shared/config/db.js";
import { importSystemSkills } from "../src/modules/skills/index.js";

const apply = process.argv.includes("--apply");

try {
  await connectDB();
  const summary = await importSystemSkills({ apply });
  console.log(
    JSON.stringify({
      mode: apply ? "apply" : "dry-run",
      applied: summary.applied,
      generation: summary.generation,
      skills: summary.skills,
      releases: summary.releases,
      documents: summary.documents,
    }),
  );
} catch (error: unknown) {
  console.error(
    "System skill import failed:",
    error instanceof Error ? error.message : "unknown error",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
