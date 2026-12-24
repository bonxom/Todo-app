import mongoose from "mongoose";
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  clearUserCreatedHooks,
  registerUserCreatedHook,
  runUserCreatedHooks,
} from "../user.hooks.js";

describe("user creation hooks", () => {
  beforeEach(() => {
    clearUserCreatedHooks();
  });

  it("invokes registered hooks with userId and email without duplicates", async () => {
    const hook = vi.fn().mockResolvedValue(undefined);
    registerUserCreatedHook(hook);
    registerUserCreatedHook(hook);

    const id = new mongoose.Types.ObjectId();
    await runUserCreatedHooks(id, "test@example.com");

    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith(id, "test@example.com");
  });
});
