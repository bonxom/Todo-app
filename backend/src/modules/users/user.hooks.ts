import type mongoose from "mongoose";

export type UserCreatedHook = (
  userId: mongoose.Types.ObjectId,
  email: string,
) => Promise<void>;

const hooks = new Set<UserCreatedHook>();

export function registerUserCreatedHook(hook: UserCreatedHook): void {
  hooks.add(hook);
}

export function clearUserCreatedHooks(): void {
  hooks.clear();
}

export async function runUserCreatedHooks(
  userId: mongoose.Types.ObjectId,
  email: string,
): Promise<void> {
  for (const hook of hooks) {
    await hook(userId, email);
  }
}
