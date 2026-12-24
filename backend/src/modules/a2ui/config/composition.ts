export const UI_SKILL_IDS = ["ui-composition"] as const;

export const isUiCompositionEnabled = (): boolean =>
  (process.env.A2UI_COMPOSITION_ENABLED ?? "true") === "true";

export const isUiInteractiveEnabled = (): boolean =>
  (process.env.A2UI_INTERACTIVE_ENABLED ?? "true") === "true";

export const isBlockMessagesEnabled = (): boolean =>
  (process.env.CHAT_BLOCK_MESSAGES_ENABLED ?? "true") === "true";

export const isUiFormsEnabled = (): boolean =>
  (process.env.A2UI_FORMS_ENABLED ?? "true") === "true";

export const isProgressiveUiEnabled = (): boolean =>
  isBlockMessagesEnabled() &&
  (process.env.A2UI_PROGRESSIVE_ENABLED ?? "true") === "true";

export const isSurfaceUpdatesEnabled = (): boolean =>
  isProgressiveUiEnabled() &&
  (process.env.A2UI_SURFACE_UPDATES_ENABLED ?? "true") === "true";

export const isUiContextualActionsEnabled = (): boolean =>
  isUiCompositionEnabled() &&
  isUiInteractiveEnabled() &&
  isUiFormsEnabled() &&
  (process.env.A2UI_CONTEXTUAL_ACTIONS_ENABLED ?? "true") === "true";
