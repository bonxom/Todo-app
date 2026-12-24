import { createDefaultCategories } from "./modules/categories/index.js";
import { configureProjectTaskReadPort } from "./modules/projects/index.js";
import { projectTaskReadAdapter } from "./modules/tasks/index.js";
import { registerUserCreatedHook } from "./modules/users/index.js";

let wired = false;

export function wireModules(): void {
  if (wired) return;
  wired = true;
  registerUserCreatedHook(createDefaultCategories);
  configureProjectTaskReadPort(projectTaskReadAdapter);
}
