import { createDefaultCategories } from "../config/initialize.js";
import { registerUserCreatedHook } from "./modules/users/index.js";

let wired = false;

export function wireModules(): void {
  if (wired) return;
  wired = true;
  registerUserCreatedHook(createDefaultCategories);
}
