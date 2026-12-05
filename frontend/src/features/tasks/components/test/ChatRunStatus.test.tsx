import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@/shared/i18n";
import { ChatRunStatus } from "../chat/ChatRunStatus";

describe("ChatRunStatus terminal outcomes and recovery", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("explains failed turn outcome with retained read-only UI and supported recovery only", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const onReload = vi.fn();
    const onRetryReply = vi.fn().mockResolvedValue(undefined);

    render(
      <ChatRunStatus
        run={null}
        status="failed"
        terminalReason="provider_error"
        hasRetainedContent
        hasRetainedUiLock
        replyLoadFailed
        onReload={onReload}
        onRetryReply={onRetryReply}
      />,
    );

    const banner = screen.getByTestId("run-status-failed");
    expect(banner).toHaveTextContent(/did not finish|could not finish/i);
    expect(banner).toHaveTextContent(/visible content|kept/i);
    expect(banner).toHaveTextContent(/disabled/i);
    expect(
      screen.queryByRole("button", { name: /retry failed part/i }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /retry loading reply/i }),
    );
    expect(onRetryReply).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: /reload conversation/i }),
    );
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("distinguishes committed and unknown effects without claiming nothing executed", async () => {
    await i18n.changeLanguage("en");
    render(
      <ChatRunStatus
        run={null}
        status="timed_out"
        terminalReason="deadline_exceeded"
        hasRetainedContent
        activities={[
          {
            id: "act-1",
            requestId: "req-1",
            toolCallId: "tc-1",
            kind: "task_created",
            status: "succeeded",
            title: "Created: Follow-up",
            resourceType: "task",
            resourceId: "task-1",
            occurredAt: "2026-12-06T00:00:00.000Z",
          },
          {
            id: "act-2",
            requestId: "req-1",
            toolCallId: "tc-2",
            kind: "task_updated",
            status: "unknown",
            title: "Updated task",
            resourceType: "task",
            resourceId: "task-2",
            occurredAt: "2026-12-06T00:00:01.000Z",
          },
        ]}
      />,
    );

    const banner = screen.getByTestId("run-status-timed_out");
    expect(banner).toHaveTextContent(/timed out/i);
    expect(banner).toHaveTextContent(/Created: Follow-up/);
    expect(banner).toHaveTextContent(/unknown/i);
    expect(banner).not.toHaveTextContent(/nothing executed/i);
  });

  it("maps interrupted and Vietnamese reasons cleanly without exposing raw errors", async () => {
    await i18n.changeLanguage("vi");
    render(
      <ChatRunStatus
        run={null}
        status="interrupted"
        terminalReason="raw internal stack trace should never display"
        hasRetainedContent
      />,
    );

    const banner = screen.getByTestId("run-status-interrupted");
    expect(banner).toHaveTextContent(/gián đoạn/i);
    expect(banner).not.toHaveTextContent(/stack trace/i);
  });

  it("clears connection error banner when stream recovers to idle", () => {
    const { rerender } = render(
      <ChatRunStatus
        run={null}
        connection="error"
        status="processing"
        onReconnect={vi.fn()}
      />,
    );

    expect(screen.getByTestId("reconnect-button")).toBeInTheDocument();

    rerender(
      <ChatRunStatus
        run={null}
        connection="idle"
        status="completed"
        onReconnect={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("reconnect-button")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
