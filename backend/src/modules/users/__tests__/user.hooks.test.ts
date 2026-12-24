import mongoose from "mongoose";
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  clearUserCreatedHooks,
  clearUserDeletedHooks,
  registerUserCreatedHook,
  registerUserDeletedHook,
  runUserCreatedHooks,
  runUserDeletedHooks,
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

describe("user deletion hooks", () => {
  beforeEach(() => {
    clearUserDeletedHooks();
  });

  it("invokes registered hooks with userId and session without duplicates", async () => {
    const hook = vi.fn().mockResolvedValue(undefined);
    registerUserDeletedHook(hook);
    registerUserDeletedHook(hook);

    const id = new mongoose.Types.ObjectId();
    const session = {} as mongoose.ClientSession;
    await runUserDeletedHooks(id, session);

    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith(id, session);
  });
});
