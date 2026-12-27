import { afterEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@/shared/i18n";
import AgentProcessPanel from "../chat/AgentProcessPanel";

const documentToolLabelCases = [
  {
    locale: "en",
    toolName: "read_attachment",
    status: "started",
    expected: "Reading attachment",
  },
  {
    locale: "vi",
    toolName: "read_attachment",
    status: "started",
    expected: "Đang đọc tệp đính kèm",
  },
  {
    locale: "en",
    toolName: "read_attachment",
    status: "succeeded",
    expected: "Read attachment",
  },
  {
    locale: "vi",
    toolName: "read_attachment",
    status: "succeeded",
    expected: "Đã đọc tệp đính kèm",
  },
  {
    locale: "en",
    toolName: "read_attachment",
    status: "failed",
    expected: "Failed to read attachment",
  },
  {
    locale: "vi",
    toolName: "read_attachment",
    status: "failed",
    expected: "Không đọc được tệp đính kèm",
  },
  {
    locale: "en",
    toolName: "search_attachment",
    status: "started",
    expected: "Searching attachment",
  },
  {
    locale: "vi",
    toolName: "search_attachment",
    status: "started",
    expected: "Đang tìm trong tệp",
  },
  {
    locale: "en",
    toolName: "search_attachment",
    status: "succeeded",
    expected: "Searched attachment",
  },
  {
    locale: "vi",
    toolName: "search_attachment",
    status: "succeeded",
    expected: "Đã tìm trong tệp",
  },
  {
    locale: "en",
    toolName: "search_attachment",
    status: "failed",
    expected: "Failed to search attachment",
  },
  {
    locale: "vi",
    toolName: "search_attachment",
    status: "failed",
    expected: "Không tìm kiếm được trong tệp",
  },
] as const;

const defaultToolFallbackLabels = {
  en: {
    started: "Processing action",
    succeeded: "Completed action",
    failed: "Action failed",
  },
  vi: {
    started: "Đang xử lý tác vụ",
    succeeded: "Đã hoàn thành tác vụ",
    failed: "Xử lý tác vụ không thành công",
  },
} as const;

describe("AgentProcessPanel", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("renders tool steps in English without Vietnamese leakage or duplicate wording when toolName is provided", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    render(
      <AgentProcessPanel
        toolProgress={[
          {
            toolCallId: "tc-1",
            toolName: "orbit_list_tasks",
            label: "Đang tìm kiếm công việc",
            status: "succeeded",
            summary: "Đã tìm kiếm công việc",
            order: 2,
          },
          {
            toolCallId: "tc-2",
            toolName: "analyze_image",
            label: "Đang phân tích hình ảnh",
            status: "failed",
            summary: "Phân tích hình ảnh không thành công",
            order: 4,
          },
        ]}
        reasoningBlocks={[
          { blockId: "r0", text: "Let me check your tasks first.", order: 1 },
          { blockId: "r1", text: "Now inspect the attached photo.", order: 3 },
        ]}
      />,
    );

    const toggle = screen.getByTestId("agent-process-toggle");
    expect(toggle).toHaveTextContent(/Thought/i);
    expect(toggle).toHaveTextContent(/2 steps/i);

    await user.click(toggle);

    const stepsContainer = document.getElementById(
      toggle.getAttribute("aria-controls")!,
    )!;
    const text = stepsContainer.textContent ?? "";
    expect(text).not.toContain("Đang tìm kiếm");
    expect(text).not.toContain("Đã tìm kiếm");
    expect(text).toContain("Let me check your tasks first.");
    expect(text).toContain("Searched tasks");
    expect(text).not.toContain("Searching tasks");
    expect(text).toContain("Now inspect the attached photo.");
    expect(text).toContain("Failed to analyze image");

    // Chronological order: r0 -> tc-1 -> r1 -> tc-2
    expect(text.indexOf("Let me check your tasks first.")).toBeLessThan(
      text.indexOf("Searched tasks"),
    );
    expect(text.indexOf("Searched tasks")).toBeLessThan(
      text.indexOf("Now inspect the attached photo."),
    );
    expect(text.indexOf("Now inspect the attached photo.")).toBeLessThan(
      text.indexOf("Failed to analyze image"),
    );
  });

  it("renders localized Vietnamese tool labels cleanly without repeating Đang + Đã", async () => {
    await i18n.changeLanguage("vi");
    const user = userEvent.setup();
    render(
      <AgentProcessPanel
        toolProgress={[
          {
            toolCallId: "tc-1",
            toolName: "orbit_list_tasks",
            label: "Đang tìm kiếm công việc",
            status: "succeeded",
            summary: "Đã tìm kiếm công việc",
            order: 1,
          },
        ]}
      />,
    );

    await user.click(screen.getByTestId("agent-process-toggle"));
    const step = screen.getByTestId("tool-progress-tc-1");
    expect(step).toHaveTextContent("Đã tìm kiếm công việc");
    expect(step).not.toHaveTextContent("Đang tìm kiếm công việc");
  });

  it("streams live thinking blocks and suppresses redundant Thinking… spinner while reasoning text is visible", async () => {
    await i18n.changeLanguage("en");
    render(
      <AgentProcessPanel
        isLive
        hasResponseText={false}
        reasoningBlocks={[
          { blockId: "r0", text: "Planning the best schedule...", order: 1 },
        ]}
        toolProgress={[
          {
            toolCallId: "tc-1",
            toolName: "analyze_image",
            status: "started",
            order: 2,
          },
        ]}
      />,
    );

    expect(screen.getByTestId("reasoning-block-r0")).toHaveTextContent(
      "Planning the best schedule...",
    );
    expect(screen.getByTestId("tool-progress-tc-1")).toHaveTextContent(
      "Analyzing image",
    );
    expect(
      screen.queryByTestId("agent-process-thinking-step"),
    ).not.toBeInTheDocument();
  });

  it("renders thinking-only completed toggle when there are reasoning blocks but no tool calls", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    render(
      <AgentProcessPanel
        reasoningBlocks={[
          { blockId: "r0", text: "Direct reasoning without tools.", order: 1 },
        ]}
      />,
    );

    const toggle = screen.getByTestId("agent-process-toggle");
    expect(toggle).toHaveTextContent("Thought");
    await user.click(toggle);
    expect(screen.getByTestId("reasoning-block-r0")).toHaveTextContent(
      "Direct reasoning without tools.",
    );
  });

  it("preserves legacy label and summary rendering when toolName is absent", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    render(
      <AgentProcessPanel
        toolProgress={[
          {
            toolCallId: "legacy-1",
            label: "Searching tasks",
            status: "succeeded",
            summary: "Found 5 tasks",
          },
        ]}
      />,
    );

    await user.click(screen.getByTestId("agent-process-toggle"));
    expect(screen.getByText("Searching tasks")).toBeVisible();
    expect(screen.getByText("Found 5 tasks")).toBeVisible();
  });

  it("treats missing final turnStatus neutrally without inventing Completed", async () => {
    await i18n.changeLanguage("en");
    const { container } = render(
      <AgentProcessPanel
        toolProgress={[
          {
            toolCallId: "tc-1",
            toolName: "orbit_list_tasks",
            status: "succeeded",
          },
        ]}
        isLive={false}
      />,
    );

    const toggle = screen.getByTestId("agent-process-toggle");
    expect(toggle).toHaveTextContent(/1 step/i);
    expect(toggle).not.toHaveTextContent(/Completed 1 step/i);
    expect(
      container.querySelector(".agent-process-icon--success"),
    ).not.toBeInTheDocument();
  });

  it("shows Completed only when turnStatus is explicitly completed", async () => {
    await i18n.changeLanguage("en");
    const { container } = render(
      <AgentProcessPanel
        toolProgress={[
          {
            toolCallId: "tc-1",
            toolName: "orbit_list_tasks",
            status: "succeeded",
          },
        ]}
        isLive={false}
        turnStatus="completed"
      />,
    );

    expect(screen.getByTestId("agent-process-toggle")).toHaveTextContent(
      /Completed 1 step/i,
    );
    expect(
      container.querySelector(".agent-process-icon--success"),
    ).toBeInTheDocument();
  });

  it.each(documentToolLabelCases)(
    "localizes $toolName $status in $locale without raw fallback labels",
    async ({ locale, toolName, status, expected }) => {
      await i18n.changeLanguage(locale);
      const user = userEvent.setup();
      const rawLabel = `PRIVATE_RAW_LABEL_${toolName}`;
      const rawSummary = `PRIVATE_RAW_SUMMARY_${toolName}`;
      const { container } = render(
        <AgentProcessPanel
          toolProgress={[
            {
              toolCallId: "doc",
              toolName,
              label: rawLabel,
              summary: rawSummary,
              status,
              order: 1,
            },
          ]}
        />,
      );

      await user.click(screen.getByTestId("agent-process-toggle"));

      const step = screen.getByTestId("tool-progress-doc");
      expect(step.textContent).toBe(expected);
      expect(container).not.toHaveTextContent(rawLabel);
      expect(container).not.toHaveTextContent(rawSummary);
      expect(container).not.toHaveTextContent(toolName);
      expect(step).not.toHaveTextContent(
        defaultToolFallbackLabels[locale][status],
      );
      expect(
        screen.queryByText(defaultToolFallbackLabels[locale][status]),
      ).not.toBeInTheDocument();
    },
  );

  it("renders friendly localized step labels for external Gmail, Outlook, and Teams tools", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    render(
      <AgentProcessPanel
        toolProgress={[
          {
            toolCallId: "ext-1",
            toolName: "gmail_search_messages",
            status: "started",
            order: 1,
          },
          {
            toolCallId: "ext-2",
            toolName: "outlook_get_message",
            status: "succeeded",
            order: 2,
          },
          {
            toolCallId: "ext-3",
            toolName: "teams_list_chats",
            status: "failed",
            order: 3,
          },
        ]}
      />,
    );

    await user.click(screen.getByTestId("agent-process-toggle"));
    expect(screen.getByTestId("tool-progress-ext-1")).toHaveTextContent(
      "Searching Gmail",
    );
    expect(screen.getByTestId("tool-progress-ext-2")).toHaveTextContent(
      "Read Outlook message",
    );
    expect(screen.getByTestId("tool-progress-ext-3")).toHaveTextContent(
      "Failed to list Teams chats",
    );
  });

  it("renders localized Vietnamese labels for external tools", async () => {
    await i18n.changeLanguage("vi");
    const user = userEvent.setup();
    render(
      <AgentProcessPanel
        toolProgress={[
          {
            toolCallId: "ext-vi-1",
            toolName: "gmail_search_messages",
            status: "succeeded",
            order: 1,
          },
          {
            toolCallId: "ext-vi-2",
            toolName: "teams_get_channel_messages",
            status: "started",
            order: 2,
          },
        ]}
      />,
    );

    await user.click(screen.getByTestId("agent-process-toggle"));
    expect(screen.getByTestId("tool-progress-ext-vi-1")).toHaveTextContent(
      "Đã tìm kiếm Gmail",
    );
    expect(screen.getByTestId("tool-progress-ext-vi-2")).toHaveTextContent(
      "Đang đọc tin nhắn kênh Teams",
    );
  });

  it("does not show Completed when all steps succeeded but turn failed, timed out, or interrupted", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const successfulSteps = Array.from({ length: 8 }, (_, idx) => ({
      toolCallId: `tc-${idx + 1}`,
      toolName: "orbit_list_tasks",
      status: "succeeded" as const,
    }));

    for (const status of ["failed", "timed_out", "interrupted"] as const) {
      const { unmount, container } = render(
        <AgentProcessPanel
          toolProgress={successfulSteps}
          isLive={false}
          turnStatus={status}
        />,
      );

      const toggle = screen.getByTestId("agent-process-toggle");
      expect(toggle).toHaveTextContent(/not completed|incomplete/i);
      expect(screen.queryByText(/Completed 8 steps/i)).not.toBeInTheDocument();
      expect(
        container.querySelector(".agent-process-icon--success"),
      ).not.toBeInTheDocument();

      await user.click(toggle);
      // Individual successful steps remain succeeded
      expect(
        container.querySelectorAll(
          ".agent-process-steps .agent-process-icon--success",
        ),
      ).toHaveLength(8);
      unmount();
    }
  });
});
