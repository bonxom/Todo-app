import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";
import {
  configureProjectTaskReadPort,
  getProjectTaskReadPort,
  type ProjectTaskReadPort,
} from "../project.ports.js";

describe("ProjectTaskReadPort", () => {
  it("delegates to the configured read port", async () => {
    const port: ProjectTaskReadPort = {
      summarizeByProjectIds: vi.fn().mockResolvedValue(new Map()),
      isProjectCompletionEligible: vi.fn().mockResolvedValue(true),
      findPopulatedByProjectId: vi.fn().mockResolvedValue([]),
    };

    configureProjectTaskReadPort(port);
    const id = new mongoose.Types.ObjectId();
    const ownerId = new mongoose.Types.ObjectId().toString();

    expect(
      await getProjectTaskReadPort().isProjectCompletionEligible(id, ownerId),
    ).toBe(true);
    expect(port.isProjectCompletionEligible).toHaveBeenCalledWith(id, ownerId);
  });
});
