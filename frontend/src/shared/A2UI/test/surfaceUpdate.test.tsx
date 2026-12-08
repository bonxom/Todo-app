import { useCallback, useMemo, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { A2uiHost } from "../A2uiHost";
import type { SurfacePayload } from "../catalogRegistry";
import { createFormRegistry } from "../formCatalog";
import { createSurfaceUpdate } from "../surfaceUpdate";
import { useUiForm } from "@/features/tasks/hooks/A2UI/useUiForm";
import {
  AgentSessionContext,
  type AgentSessionContextValue,
  type UiFormSessionState,
} from "@/features/agent/agentSessionContext";
import type { FormActionBinding } from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import formFixture from "@/test/fixtures/a2ui-forms-v09.json";

function buildEnvelope(displayTitle: string): UiSurfaceEnvelope {
  const env = structuredClone(formFixture.envelope) as UiSurfaceEnvelope;
  const compMsg = env.a2ui.messages[1] as {
    updateComponents: { components: Array<Record<string, unknown>> };
  };
  const root = compMsg.updateComponents.components.find((c) => c.id === "root");
  if (root && Array.isArray(root.children)) {
    root.children = ["statsHeading", ...root.children];
  }
  compMsg.updateComponents.components.push({
    id: "statsHeading",
    component: "Text",
    value: { path: "/display/heading" },
    emphasis: "heading",
  });
  const dataMsg = env.a2ui.messages[2] as {
    updateDataModel: {
      value: {
        display: Record<string, unknown>;
      };
    };
  };
  dataMsg.updateDataModel.value.display.heading = displayTitle;
  return env;
}

function HarnessInner({
  revision,
  envelope,
  bindings,
  onProcessorCreated,
}: {
  revision: number;
  envelope: UiSurfaceEnvelope;
  bindings: FormActionBinding[];
  onProcessorCreated?: () => void;
}) {
  const { dataPatches, onFieldChange, submitForm } = useUiForm({
    surface: envelope,
    location: {
      conversationId: "conv-prog",
      turnId: "turn-prog",
      surfaceId: envelope.a2ui.surfaceId,
    },
    bindings,
  });

  const registry = useMemo(() => {
    const reg = createFormRegistry({ onFieldChange });
    const origCreate = reg.createProcessor.bind(reg);
    reg.createProcessor = (payload, onAction) => {
      onProcessorCreated?.();
      return origCreate(payload, onAction);
    };
    return reg;
  }, [onFieldChange, onProcessorCreated]);

  const onAction = useCallback(
    async (action: { context?: unknown }) => {
      const ctx = action.context as
        { actionId?: string; formKey?: string } | undefined;
      if (ctx?.actionId && ctx?.formKey) {
        await submitForm(ctx.actionId, ctx.formKey);
      }
    },
    [submitForm],
  );

  return (
    <div data-revision={revision}>
      <A2uiHost
        identityKey={`1:turn-prog:${envelope.a2ui.surfaceId}:${envelope.a2ui.catalogId}`}
        payload={envelope.a2ui as SurfacePayload}
        registry={registry}
        dataPatches={dataPatches}
        onAction={onAction}
        fallback={<div data-testid="quarantine-fallback">{envelope.text}</div>}
      />
    </div>
  );
}

function ProgressiveSurfaceHarness({
  revision,
  displayTitle,
  overrideEnvelope,
  onProcessorCreated,
}: {
  revision: number;
  displayTitle: string;
  overrideEnvelope?: UiSurfaceEnvelope;
  onProcessorCreated?: () => void;
}) {
  const envelope = useMemo(
    () => overrideEnvelope ?? buildEnvelope(displayTitle),
    [overrideEnvelope, displayTitle],
  );
  const bindings = useMemo(
    () => formFixture.stored.actionBindings as FormActionBinding[],
    [],
  );
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false } },
      }),
  );
  const [sessionsMap] = useState(() => new Map<string, UiFormSessionState>());
  const sessionValue = useMemo<AgentSessionContextValue>(
    () => ({
      proposalSessions: new Map(),
      uiActionSessions: new Map(),
      uiFormSessions: sessionsMap,
      chat: {} as AgentSessionContextValue["chat"],
      draft: { text: "", files: [], proposalDrafts: {} },
      setDraft: vi.fn(),
      setProposalDraft: vi.fn(),
      clearDraft: vi.fn(),
    }),
    [sessionsMap],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AgentSessionContext.Provider value={sessionValue}>
        <HarnessInner
          revision={revision}
          envelope={envelope}
          bindings={bindings}
          onProcessorCreated={onProcessorCreated}
        />
      </AgentSessionContext.Provider>
    </QueryClientProvider>
  );
}

describe("surfaceUpdate & persistent MessageProcessor", () => {
  it("computes minimal changed presentation components and /display updates while rejecting control or root mutations", () => {
    const prev = buildEnvelope("Before update").a2ui as SurfacePayload;
    const next = buildEnvelope("After update").a2ui as SurfacePayload;
    const ops = createSurfaceUpdate(prev, next);

    expect(ops).toEqual([
      {
        version: "v0.9",
        updateDataModel: {
          surfaceId: prev.surfaceId,
          path: "/display/heading",
          value: "After update",
        },
      },
    ]);

    const mutatedControl = structuredClone(next);
    const comps = (
      mutatedControl.messages[1] as {
        updateComponents: { components: Array<Record<string, unknown>> };
      }
    ).updateComponents.components;
    const inputComp = comps.find((c) => c.component === "Input")!;
    inputComp.label = "Hijacked title";
    expect(() => createSurfaceUpdate(prev, mutatedControl)).toThrow();
  });

  it("preserves MessageProcessor identity, input DOM node, focus, and dirty draft across display updates, and retains baseline on invalid patches", async () => {
    const user = userEvent.setup();
    const createCount = vi.fn();

    const { rerender } = render(
      <ProgressiveSurfaceHarness
        revision={1}
        displayTitle="Initial statistics"
        onProcessorCreated={createCount}
      />,
    );

    const input = (await screen.findByLabelText(
      "Task title",
    )) as HTMLInputElement;
    expect(input).toHaveValue("Original");

    // 1 initial live processor mount (shadow check only happens on update)
    const initialCreateCount = createCount.mock.calls.length;
    expect(initialCreateCount).toBe(1);

    input.focus();
    await user.type(input, " draft");
    expect(input).toHaveFocus();
    expect(input).toHaveValue("Original draft");

    // Apply valid revision 2 updating only display Text
    rerender(
      <ProgressiveSurfaceHarness
        revision={2}
        displayTitle="Updated statistics"
        onProcessorCreated={createCount}
      />,
    );

    expect(await screen.findByText("Updated statistics")).toBeInTheDocument();
    expect(screen.getByLabelText("Task title")).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("Original draft");
    // +1 shadow processor validation only, never recreating live processor (wait: or even 1 shadow + 0 live recreates)
    expect(createCount.mock.calls.length).toBeLessThanOrEqual(
      initialCreateCount + 1,
    );

    // Invalid candidate update (mutates control node) must keep previous valid baseline and dirty input
    const corruptControlEnvelope = buildEnvelope("Corrupt overwrite");
    const comps = (
      corruptControlEnvelope.a2ui.messages[1] as {
        updateComponents: { components: Array<Record<string, unknown>> };
      }
    ).updateComponents.components;
    const inputIdx = comps.findIndex((c) => c.component === "Input");
    comps[inputIdx] = {
      ...comps[inputIdx],
      label: "Mutated label",
    };

    rerender(
      <ProgressiveSurfaceHarness
        revision={3}
        displayTitle="Corrupt overwrite"
        overrideEnvelope={corruptControlEnvelope}
        onProcessorCreated={createCount}
      />,
    );

    expect(screen.getByText("Updated statistics")).toBeInTheDocument();
    expect(screen.queryByText("Corrupt overwrite")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Task title")).toBe(input);
    expect(input).toHaveValue("Original draft");
  });

  it("quarantines safely to fallback when live processor application throws", async () => {
    const reg = createFormRegistry({ onFieldChange: vi.fn() });
    const origCreate = reg.createProcessor.bind(reg);
    let liveProcessor: ReturnType<typeof origCreate> | null = null;
    vi.spyOn(reg, "createProcessor").mockImplementation((payload, onAction) => {
      const proc = origCreate(payload, onAction);
      if (!liveProcessor) {
        liveProcessor = proc;
      }
      return proc;
    });

    const env1 = buildEnvelope("Before crash");
    const { rerender } = render(
      <A2uiHost
        identityKey={`1:turn-q:${env1.a2ui.surfaceId}:${env1.a2ui.catalogId}`}
        payload={env1.a2ui as SurfacePayload}
        registry={reg}
        onAction={vi.fn().mockResolvedValue(undefined)}
        fallback={<div data-testid="quarantine-fallback">{env1.text}</div>}
      />,
    );

    expect(await screen.findByText("Before crash")).toBeInTheDocument();

    // Inject apply-phase failure on live processor after shadow validation passes
    vi.spyOn(liveProcessor!, "processMessages").mockImplementation(() => {
      throw new Error("Apply failure");
    });

    const env2 = buildEnvelope("Crash update");
    rerender(
      <A2uiHost
        identityKey={`1:turn-q:${env2.a2ui.surfaceId}:${env2.a2ui.catalogId}`}
        payload={env2.a2ui as SurfacePayload}
        registry={reg}
        onAction={vi.fn().mockResolvedValue(undefined)}
        fallback={<div data-testid="quarantine-fallback">{env2.text}</div>}
      />,
    );

    expect(
      await screen.findByTestId("quarantine-fallback"),
    ).toBeInTheDocument();
  });

  it("rejects surface updates that mutate /actionRecovery on contextual v3 surfaces", () => {
    const basePayload: SurfacePayload = {
      protocolVersion: "v0.9",
      catalogId: "urn:orbit:a2ui:interactive:v3",
      surfaceId: "11111111-1111-4111-8111-111111111111",
      messages: [
        {
          version: "v0.9",
          createSurface: {
            surfaceId: "11111111-1111-4111-8111-111111111111",
            catalogId: "urn:orbit:a2ui:interactive:v3",
          },
        },
        {
          version: "v0.9",
          updateComponents: {
            surfaceId: "11111111-1111-4111-8111-111111111111",
            components: [
              { id: "root", component: "Column", gap: "sm", children: ["t"] },
              {
                id: "t",
                component: "Text",
                value: { path: "/display/note" },
                emphasis: "normal",
              },
            ],
          },
        },
        {
          version: "v0.9",
          updateDataModel: {
            surfaceId: "11111111-1111-4111-8111-111111111111",
            path: "/",
            value: {
              display: { note: "Initial" },
              forms: {},
              formState: {},
              actionState: {},
              actionRecovery: {
                del: {
                  resolutionHydrated: true,
                  resolution: { status: "ready" },
                  summary: {
                    operation: "project.delete",
                    resourceKind: "project",
                    targetLabel: "Alpha",
                  },
                },
              },
            },
          },
        },
      ],
    };

    const mutated = structuredClone(basePayload);
    (
      mutated.messages[2].updateDataModel as {
        value: {
          actionRecovery: Record<string, { summary: { targetLabel: string } }>;
        };
      }
    ).value.actionRecovery.del.summary.targetLabel = "Spoofed";

    expect(() => createSurfaceUpdate(basePayload, mutated)).toThrow(
      /actionRecovery/,
    );
  });
});
