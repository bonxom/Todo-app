export const UI_SKILL_IDS = ["ui-composition"] as const;

export const isUiCompositionEnabled = (uiSkillAvailable = true): boolean =>
  uiSkillAvailable &&
  (process.env.A2UI_COMPOSITION_ENABLED ?? "true") === "true";

export const isUiInteractiveEnabled = (uiSkillAvailable = true): boolean =>
  uiSkillAvailable &&
  (process.env.A2UI_INTERACTIVE_ENABLED ?? "true") === "true";

export const isBlockMessagesEnabled = (uiSkillAvailable = true): boolean =>
  uiSkillAvailable &&
  (process.env.CHAT_BLOCK_MESSAGES_ENABLED ?? "true") === "true";

export const isUiFormsEnabled = (uiSkillAvailable = true): boolean =>
  uiSkillAvailable && (process.env.A2UI_FORMS_ENABLED ?? "true") === "true";

export const isProgressiveUiEnabled = (uiSkillAvailable = true): boolean =>
  isBlockMessagesEnabled(uiSkillAvailable) &&
  (process.env.A2UI_PROGRESSIVE_ENABLED ?? "true") === "true";

export const isSurfaceUpdatesEnabled = (uiSkillAvailable = true): boolean =>
  isProgressiveUiEnabled(uiSkillAvailable) &&
  (process.env.A2UI_SURFACE_UPDATES_ENABLED ?? "true") === "true";

export const isUiContextualActionsEnabled = (
  uiSkillAvailable = true,
): boolean =>
  isUiCompositionEnabled(uiSkillAvailable) &&
  isUiInteractiveEnabled(uiSkillAvailable) &&
  isUiFormsEnabled(uiSkillAvailable) &&
  (process.env.A2UI_CONTEXTUAL_ACTIONS_ENABLED ?? "true") === "true";
