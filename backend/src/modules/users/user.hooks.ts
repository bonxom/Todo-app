import type mongoose from "mongoose";
import type { ClientSession } from "mongoose";

export type UserCreatedHook = (
  userId: mongoose.Types.ObjectId,
  email: string,
) => Promise<void>;

export type UserDeletedHook = (
  userId: mongoose.Types.ObjectId | string,
  session?: ClientSession,
) => Promise<void>;

const createdHooks = new Set<UserCreatedHook>();
const deletedHooks = new Set<UserDeletedHook>();

export function registerUserCreatedHook(hook: UserCreatedHook): void {
  createdHooks.add(hook);
}

export function clearUserCreatedHooks(): void {
  createdHooks.clear();
}

export async function runUserCreatedHooks(
  userId: mongoose.Types.ObjectId,
  email: string,
): Promise<void> {
  for (const hook of createdHooks) {
    await hook(userId, email);
  }
}

export function registerUserDeletedHook(hook: UserDeletedHook): void {
  deletedHooks.add(hook);
}

export function clearUserDeletedHooks(): void {
  deletedHooks.clear();
}

export async function runUserDeletedHooks(
  userId: mongoose.Types.ObjectId | string,
  session?: ClientSession,
): Promise<void> {
  for (const hook of deletedHooks) {
    await hook(userId, session);
  }
}
