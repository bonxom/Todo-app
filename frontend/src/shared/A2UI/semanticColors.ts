import type { SemanticRole } from "@/shared/types/A2UI/uiSurface";

export const SEMANTIC_ROLES = [
  "total",
  "pending",
  "in-progress",
  "completed",
  "given-up",
] as const satisfies readonly SemanticRole[];

export const SEMANTIC_STATUS_COLORS: Record<SemanticRole, string> = {
  total: "var(--a2ui-status-total, var(--color-text-muted, #667085))",
  pending: "var(--a2ui-status-pending, var(--color-text-muted, #667085))",
  "in-progress": "var(--a2ui-status-in-progress, var(--color-accent, #456b8c))",
  completed: "var(--a2ui-status-completed, var(--color-success, #2f7d5a))",
  "given-up": "var(--a2ui-status-given-up, var(--color-warning, #a46a2a))",
};

export function isSemanticRole(value: unknown): value is SemanticRole {
  return (
    typeof value === "string" &&
    (SEMANTIC_ROLES as readonly string[]).includes(value)
  );
}

export function resolveSemanticColor(role: SemanticRole): string {
  return SEMANTIC_STATUS_COLORS[role];
}
