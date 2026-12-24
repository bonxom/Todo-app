export { a2uiRouter } from "./a2ui.routes.js";
export {
  configureA2uiChatPort,
  getA2uiChatPort,
  type A2uiChatPort,
} from "./a2ui.ports.js";
export { TASK_PROPOSAL_ERROR, UI_ACTION_ERROR } from "./a2ui.errors.js";

export { A2UI_CONFIG, isTaskProposalsEnabled } from "./config/a2ui.js";
export {
  UI_SKILL_IDS,
  isUiCompositionEnabled,
  isUiInteractiveEnabled,
  isBlockMessagesEnabled,
  isUiFormsEnabled,
  isProgressiveUiEnabled,
  isSurfaceUpdatesEnabled,
  isUiContextualActionsEnabled,
} from "./config/composition.js";

export { contextualActionService } from "./services/contextualActionService.js";
export {
  contextualUiService,
  mapContextualSubmission,
  toPublicContextualActionBindings,
} from "./services/contextualUiService.js";
export {
  formActionService,
  mapFormValues,
  parseFormSubmissionForBinding,
} from "./services/formActionService.js";
export { formUiService } from "./services/formUiService.js";
export { interactiveUiService } from "./services/interactiveUiService.js";
export {
  computeActionFingerprint,
  taskProposalActionService,
} from "./services/taskProposalActionService.js";
export {
  taskProposalGenerationService,
  toProposalView,
} from "./services/taskProposalGenerationService.js";
export { taskProposalStore } from "./services/taskProposalStore.js";
export { taskProposalUiService } from "./services/taskProposalUiService.js";
export { uiActionService } from "./services/uiActionService.js";
export {
  uiPresentationService,
  type TurnPresentation,
} from "./services/uiPresentationService.js";
export {
  compilePresentationNode,
  compileSurface,
  uiSurfaceService,
} from "./services/uiSurfaceService.js";
export { workspaceActionService } from "./services/workspaceActionService.js";
export { workspaceUiService } from "./services/workspaceUiService.js";

export {
  a2uiPayloadSchema,
  proposalEnvelopeSchema,
  proposalViewSchema,
} from "./validations/a2uiValidation.js";
export {
  contextualActionResultSchema,
  contextualActionResolutionSchema,
  contextualSurfaceSpecSchema,
  parseContextualActionResolution,
  parseContextualActionResult,
  parseContextualSpec,
  parseStoredContextualSurface,
  publicContextualActionBindingSchema,
  storedContextualSurfaceSchema,
} from "./validations/contextualUiValidation.js";
export {
  formActionBindingSchema,
  formSurfaceSpecSchema,
  parseFormSpec,
  storedFormSurfaceSchema,
} from "./validations/formUiValidation.js";
export {
  interactiveSurfaceSpecBaseSchema,
  parseInteractiveSpec,
  storedInteractiveSurfaceSchema,
  uiActionBindingSchema,
} from "./validations/interactiveUiValidation.js";
export {
  proposalActionSchema,
  proposalItemSchema,
  proposalItemsSchema,
  proposalParamsSchema,
} from "./validations/taskProposalValidation.js";
export {
  uiActionBodySchema,
  uiActionParamsSchema,
  type UiActionBody,
  type UiActionParams,
} from "./validations/uiActionValidation.js";
export {
  UI_SURFACE_LIMITS,
  createSurfaceSpecSchema,
  displayDataSchema,
  isValidKeyName,
  parseSurfaceSpec,
  presentationUiNodeSchema,
  storedUiSurfaceSchema,
  surfaceSpecBaseSchema,
  uiSurfaceEnvelopeSchema,
} from "./validations/uiSurfaceValidation.js";
export {
  UI_WORKSPACE_CATALOG_ID,
  storedWorkspaceSurfaceSchema,
  workspaceActionBodySchema,
  workspaceInputSchema,
  type StoredWorkspaceSurface,
  type WorkspaceView,
} from "./validations/workspaceUiValidation.js";

export {
  UI_INTERACTIVE_CATALOG_ID,
  UI_ACTION_NAMES,
  type ButtonNode,
  type InteractiveSurfaceEnvelope,
  type InteractiveSurfaceSpec,
  type StoredInteractiveSurface,
  type UiActionBinding,
  type UiActionInput,
  type UiActionLocation,
  type UiActionName,
  type UiActionOutcome,
  type UiActionResult,
  type UiActionSpec,
  type UiActionState,
  type UiActionStateStatus,
} from "./types/IUiAction.js";
export {
  UI_INTERACTIVE_V2_CATALOG_ID,
  UI_FORM_LIMITS,
  type FormActionBinding,
  type FormActionBody,
  type FormActionSpec,
  type FormComponentNode,
  type FormDefinition,
  type FormFieldRole,
  type FormPurpose,
  type FormSeeds,
  type FormSurfaceSpec,
  type StoredFormSurface,
  type UiFormPresentationResult,
  type UiFormResult,
} from "./types/IUiForm.js";
export {
  UI_COMPOSITION_CATALOG_ID,
  type DisplayDataValue,
  type PresentationUiNode,
  type StoredCompositionSurface,
  type StoredUiSurface,
  type SurfaceSpec,
  type UiSurfaceEnvelope,
  type UiSurfaceMode,
} from "./types/IUiSurface.js";
export {
  UI_CONTEXTUAL_LIMITS,
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionBinding,
  type ContextualActionLocation,
  type ContextualActionResult,
  type ContextualActionResolution,
  type ContextualActionSpec,
  type ContextualSurfaceSpec,
  type StoredContextualSurface,
} from "./types/IContextualUi.js";
export {
  type ProposalAction,
  type ProposalCreatedTask,
  type ProposalEnvelope,
  type ProposalIntent,
  type ProposalItem,
  type ProposalResolution,
  type ProposalView,
  type ConfirmedProposalContext,
  type CancelledProposalContext,
  type ITaskProposal,
  type ITaskProposalReceipt,
} from "./types/ITaskProposal.js";
export type {
  A2uiChatTurn,
  A2uiConversation,
  A2uiPresentationTurn,
  A2uiProposalContinuation,
  A2uiRunSnapshot,
  A2uiStoredReply,
  A2uiStoredReplyBlock,
} from "./types/IA2uiChat.js";
export type {
  PublicAnyActionBinding,
  PublicContextualActionBinding,
} from "./types/IPublicActionBindings.js";
