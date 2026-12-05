import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/useAuthStore";
import ChatField from "../chat/ChatField";

vi.mock("@/shared/services/aiService", () => ({
  aiService: { listConversations: vi.fn().mockResolvedValue([]) },
}));

describe("ChatField", () => {
  it("renders accepted clarification user messages once alongside compact resolved summaries", () => {
    const timestamp = new Date().toISOString();
    render(
      <ChatField
        onSendMessage={vi.fn()}
        messages={[
          {
            id: "question",
            sender: "bot",
            timestamp,
            interaction: {
              id: "choice",
              kind: "clarification",
              status: "answered",
              question: "Choose a plan",
              options: [],
              answer: { customAnswer: "My custom plan" },
            },
          },
          {
            id: "answer",
            sender: "user",
            timestamp,
            text: "My custom plan",
            replyToInteractionId: "choice",
          },
          {
            id: "selection",
            sender: "user",
            timestamp,
            text: "Selected option",
            replyToInteractionId: "other-choice",
          },
          {
            id: "ordinary",
            sender: "user",
            timestamp,
            text: "Ordinary message",
          },
        ]}
      />,
    );
    const customPlanNodes = screen.getAllByText("My custom plan");
    expect(customPlanNodes.filter((el) => !el.closest("details"))).toHaveLength(
      1,
    );
    expect(
      customPlanNodes.find((el) => el.closest("details")),
    ).not.toBeVisible();
    expect(screen.getByText("Your answer")).toBeVisible();
    expect(screen.getAllByText("Selected option")).toHaveLength(1);
    expect(screen.getByText("Ordinary message")).toBeVisible();
    expect(screen.getByText("Choose a plan")).not.toBeVisible();
  });

  const defaultChat = {
    mode: "auto",
    setMode: vi.fn(),
    locked: false,
    loading: false,
    sending: false,
  };

  it("opens attachment options while keeping mode available", async () => {
    const user = userEvent.setup();
    const setMode = vi.fn();
    render(
      <ChatField
        messages={[]}
        onSendMessage={vi.fn()}
        chat={{ ...defaultChat, setMode }}
      />,
    );

    const toggleBtn = screen.getByRole("button", { name: "Expand options" });
    expect(toggleBtn).toBeVisible();
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");

    // Click > to expand
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

    // Options are visible
    expect(
      screen.getByRole("button", { name: "Attach image" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Attach file" }),
    ).toBeInTheDocument();
    const mode = screen.getByRole("button", { name: /Agent mode:/ });
    expect(mode).toBeVisible();
    await user.click(mode);
    expect(setMode).toHaveBeenCalledWith("ask");
  });

  it("automatically collapses the menu back to > when clicking or focusing on the textarea", async () => {
    const user = userEvent.setup();
    render(
      <ChatField messages={[]} onSendMessage={vi.fn()} chat={defaultChat} />,
    );

    const toggleBtn = screen.getByRole("button", { name: "Expand options" });
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

    // Focus/click into textarea
    const textarea = screen.getByRole("textbox", { name: "Message" });
    await user.click(textarea);

    // Menu collapses back to >
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
  });

  it("shows Ask in the visible mode selector and allows switching to Auto", async () => {
    const user = userEvent.setup();
    const setMode = vi.fn();
    render(
      <ChatField
        messages={[]}
        onSendMessage={vi.fn()}
        chat={{ ...defaultChat, mode: "ask", setMode }}
      />,
    );

    const toggleBtn = screen.getByRole("button", { name: "Expand options" });
    await user.click(toggleBtn);

    const mode = screen.getByRole("button", { name: /Agent mode:/ });
    expect(mode).toHaveAttribute("aria-pressed", "true");
    await user.click(mode);
    expect(setMode).toHaveBeenCalledWith("auto");
  });

  it("suggests skills when typing '/', selects skill into badge, and removes on Backspace", async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn();
    render(
      <ChatField
        messages={[]}
        onSendMessage={onSendMessage}
        chat={defaultChat}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: "Message" });
    await user.type(textarea, "/gym");

    // Suggestion popup is visible
    expect(screen.getByText("gym")).toBeInTheDocument();

    // Select with Enter
    await user.keyboard("{Enter}");

    // Badge is displayed
    expect(screen.getByText("gym")).toBeInTheDocument();
    expect(screen.getByLabelText("Remove skill gym")).toBeInTheDocument();
    expect(textarea).toHaveValue("");

    // Backspace removes badge
    await user.keyboard("{Backspace}");
    expect(screen.queryByLabelText("Remove skill gym")).not.toBeInTheDocument();
  });

  it("submits message with selected skill attached and renders skill badge on message", async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn();
    const { rerender } = render(
      <ChatField
        messages={[]}
        onSendMessage={onSendMessage}
        chat={defaultChat}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: "Message" });
    await user.type(textarea, "/ielts");
    await user.keyboard("{Enter}");

    // Type prompt
    await user.type(textarea, "Grade my essay");
    await user.keyboard("{Enter}");

    expect(onSendMessage).toHaveBeenCalledWith("[Skill: ielts] Grade my essay");

    // Rerender with user message having [Skill: ielts]
    rerender(
      <ChatField
        messages={[
          {
            id: "msg-1",
            sender: "user",
            text: "[Skill: ielts] Grade my essay",
            timestamp: new Date().toISOString(),
          },
        ]}
        onSendMessage={onSendMessage}
        chat={defaultChat}
      />,
    );

    expect(screen.getByText("ielts")).toBeInTheDocument();
    expect(screen.getByText("Grade my essay")).toBeInTheDocument();
  });

  it("handles pasting an image from clipboard by adding it to attached files", () => {
    render(
      <ChatField messages={[]} onSendMessage={vi.fn()} chat={defaultChat} />,
    );

    const textarea = screen.getByRole("textbox", { name: "Message" });
    const imageFile = new File(["dummy image content"], "screenshot.png", {
      type: "image/png",
    });

    fireEvent.paste(textarea, {
      clipboardData: {
        files: [imageFile],
        items: [
          {
            type: "image/png",
            getAsFile: () => imageFile,
          },
        ],
      },
    });

    expect(screen.getByText("screenshot.png")).toBeInTheDocument();
  });
});

it("keeps the stopped label on a saved partial response after reload", () => {
  render(
    <ChatField
      onSendMessage={vi.fn()}
      messages={[
        {
          id: "stopped:bot",
          sender: "bot",
          text: "Partial answer",
          timestamp: new Date().toISOString(),
          turnStatus: "cancelled",
        },
      ]}
    />,
  );
  expect(screen.getByText("Partial answer")).toBeVisible();
  expect(screen.getByTestId("run-status-cancelled")).toBeVisible();
});

it("shows live expanded thinking & tool process while streaming and collapses after completion", async () => {
  const user = userEvent.setup();
  const timestamp = new Date().toISOString();
  const activeRun = {
    turnId: "turn-live",
    conversationId: "conv-1",
    requestId: "req-1",
    status: "processing",
    partialResponse: "",
    lastEventSeq: 1,
    toolProgress: [],
    deadlineAt: new Date(Date.now() + 300_000).toISOString(),
  };

  const { rerender } = render(
    <ChatField
      onSendMessage={vi.fn()}
      workspaceComposer
      messages={[
        {
          id: "turn-live:user",
          sender: "user",
          text: "Plan my day",
          timestamp,
        },
        {
          id: "turn-live:bot",
          sender: "bot",
          text: "",
          timestamp,
          toolProgress: [],
        },
      ]}
      chat={{
        mode: "auto",
        setMode: vi.fn(),
        locked: true,
        loading: false,
        sending: false,
        activeRun,
        runStream: {
          snapshot: activeRun,
          connection: "live",
          streamingMessage: {
            id: "turn-live:bot",
            sender: "bot",
            text: "",
            timestamp,
            toolProgress: [],
          },
        },
        stop: vi.fn(),
      }}
    />,
  );

  // Minimal live thinking line is visible immediately before any tool starts or text streams
  const liveRegion = screen.getByTestId("agent-process-live");
  expect(liveRegion).toBeVisible();
  expect(screen.getByTestId("agent-process-thinking-step")).toHaveTextContent(
    /thinking/i,
  );

  // After completion with persisted toolProgress, panel defaults to collapsed and toggles open on click
  rerender(
    <ChatField
      onSendMessage={vi.fn()}
      workspaceComposer
      messages={[
        {
          id: "turn-live:user",
          sender: "user",
          text: "Plan my day",
          timestamp,
        },
        {
          id: "turn-live:bot",
          sender: "bot",
          text: "Here is your daily plan.",
          timestamp,
          toolProgress: [
            {
              toolCallId: "tc-1",
              label: "Searching tasks",
              status: "succeeded",
              summary: "Found 5 tasks",
            },
          ],
        },
      ]}
      chat={{
        mode: "auto",
        setMode: vi.fn(),
        locked: false,
        loading: false,
        sending: false,
        activeRun: null,
        runStream: {
          snapshot: null,
          connection: "idle",
          streamingMessage: null,
        },
        stop: vi.fn(),
      }}
    />,
  );

  const completedToggle = screen.getByTestId("agent-process-toggle");
  expect(completedToggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByTestId("tool-progress-tc-1")).not.toBeInTheDocument();

  await user.click(completedToggle);
  expect(completedToggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByTestId("tool-progress-tc-1")).toBeVisible();
  expect(screen.getByText("Searching tasks")).toBeVisible();
  expect(screen.getByText("Found 5 tasks")).toBeVisible();
});

it("replaces Send with Stop in bubble chat composer when a run is active", async () => {
  const user = userEvent.setup();
  const stop = vi.fn().mockResolvedValue(null);
  const activeRun = {
    turnId: "turn-bubble",
    conversationId: "conv-1",
    requestId: "req-2",
    status: "processing",
    partialResponse: "",
    lastEventSeq: 1,
    toolProgress: [
      {
        toolCallId: "tc-bubble",
        label: "Checking tasks",
        status: "started",
      },
    ],
    deadlineAt: new Date(Date.now() + 300_000).toISOString(),
  };

  render(
    <ChatField
      onSendMessage={vi.fn()}
      disabled
      messages={[
        {
          id: "turn-bubble:bot",
          sender: "bot",
          text: "",
          timestamp: new Date().toISOString(),
          toolProgress: activeRun.toolProgress,
        },
      ]}
      chat={{
        mode: "auto",
        setMode: vi.fn(),
        locked: true,
        loading: false,
        sending: false,
        activeRun,
        runStream: {
          snapshot: activeRun,
          connection: "live",
          streamingMessage: {
            id: "turn-bubble:bot",
            sender: "bot",
            text: "",
            timestamp: new Date().toISOString(),
            toolProgress: activeRun.toolProgress,
          },
        },
        stop,
      }}
    />,
  );

  // Only one Stop button (inside the composer, replacing Send), and it must be enabled
  const stopButtons = screen.getAllByRole("button", { name: /^stop$/i });
  expect(stopButtons).toHaveLength(1);
  expect(stopButtons[0]).toHaveClass("chat-send");
  expect(stopButtons[0]).not.toBeDisabled();

  // Tool step renders once inside the collapsible panel (not duplicated in ChatRunStatus)
  expect(screen.getAllByTestId("tool-progress-tc-bubble")).toHaveLength(1);

  await user.click(stopButtons[0]);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("renders companionText markdown above an A2UI surface without duplicating fallback text", async () => {
  const composedFixture = (
    await import("@/test/fixtures/a2ui-composition-v09.json")
  ).default;
  const surface = structuredClone(composedFixture.readonly);

  const { rerender } = render(
    <ChatField
      onSendMessage={vi.fn()}
      messages={[
        {
          id: "a2ui-with-text:bot",
          sender: "bot",
          text: surface.text,
          companionText: "Mình đã phân tích xong lịch học tuần này cho bạn:",
          surface,
          timestamp: new Date().toISOString(),
        },
      ]}
    />,
  );

  expect(
    screen.getByText("Mình đã phân tích xong lịch học tuần này cho bạn:"),
  ).toBeVisible();
  expect(
    await screen.findByRole("heading", { name: "Weekly Study Plan" }),
  ).toBeInTheDocument();

  // Without companionText, only the A2UI surface renders (no duplicate fallbackText paragraph)
  rerender(
    <ChatField
      onSendMessage={vi.fn()}
      messages={[
        {
          id: "a2ui-only:bot",
          sender: "bot",
          text: surface.text,
          surface,
          timestamp: new Date().toISOString(),
        },
      ]}
    />,
  );

  expect(
    screen.queryByText("Mình đã phân tích xong lịch học tuần này cho bạn:"),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Monday: Reading (2h)")).not.toBeInTheDocument();
});

it("renders canonical reply blocks in order once with local middle-surface fallback", async () => {
  const composedFixture = (
    await import("@/test/fixtures/a2ui-composition-v09.json")
  ).default;
  const brokenMiddle = structuredClone(composedFixture.readonly);
  brokenMiddle.a2ui.catalogId = "urn:orbit:a2ui:unknown:v99";
  brokenMiddle.text = "Fallback for the failed middle surface";

  render(
    <ChatField
      onSendMessage={vi.fn()}
      messages={[
        {
          id: "canonical-ordered:bot",
          sender: "bot",
          text: "Actual explanation before the preview",
          companionText: "Actual explanation before the preview",
          timestamp: new Date().toISOString(),
          reply: {
            version: 1,
            blocks: [
              {
                id: "b1",
                kind: "text",
                text: "Actual explanation before the preview",
              },
              { id: "b2", kind: "text", text: "First ordered block" },
              { id: "b3", kind: "ui", surface: brokenMiddle },
              { id: "b4", kind: "text", text: "Last ordered block" },
            ],
          },
        },
      ]}
    />,
  );

  expect(
    screen.getAllByText("Actual explanation before the preview"),
  ).toHaveLength(1);
  expect(screen.getByText("First ordered block")).toBeVisible();
  expect(
    screen.getByText("Fallback for the failed middle surface"),
  ).toBeVisible();
  expect(screen.getByText("Last ordered block")).toBeVisible();

  const text = document.body.textContent ?? "";
  expect(text.indexOf("First ordered block")).toBeLessThan(
    text.indexOf("Fallback for the failed middle surface"),
  );
  expect(text.indexOf("Fallback for the failed middle surface")).toBeLessThan(
    text.indexOf("Last ordered block"),
  );
});

describe("ChatField A2 suggested replies", () => {
  const baseChat = {
    mode: "auto",
    setMode: vi.fn(),
    locked: false,
    loading: false,
    sending: false,
    conversationId: "conv-a2",
    capabilities: { suggestedReplies: true },
  };

  const validSuggestions = {
    version: 1,
    replies: [
      { text: "Compare Redis and MongoDB" },
      { text: "Show me a Redis implementation example" },
    ],
  };

  it("renders suggestions beneath the latest completed answer and sends exact visible text on click", async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn().mockResolvedValue(true);

    render(
      <ChatField
        onSendMessage={onSendMessage}
        chat={baseChat}
        messages={[
          {
            id: "u1",
            sender: "user",
            text: "Explain Redis",
            timestamp: new Date().toISOString(),
          },
          {
            id: "b1",
            turnId: "t1",
            sender: "bot",
            text: "Redis is an in-memory data store.",
            suggestedReplies: validSuggestions,
            timestamp: new Date().toISOString(),
          },
        ]}
      />,
    );

    const btn = screen.getByRole("button", {
      name: "Compare Redis and MongoDB",
      exact: true,
    });
    expect(btn).toBeVisible();
    await user.click(btn);
    expect(onSendMessage).toHaveBeenCalledExactlyOnceWith(
      "Compare Redis and MongoDB",
    );
  });

  it("hides suggestions when capability is false, while streaming/stopping, on non-completed turns, or when resultRef is not yet hydrated", () => {
    const timestamp = new Date().toISOString();
    const botMsg = {
      id: "b1",
      turnId: "t1",
      sender: "bot",
      text: "Redis answer",
      suggestedReplies: validSuggestions,
      timestamp,
    };

    const { rerender } = render(
      <ChatField
        onSendMessage={vi.fn()}
        chat={{ ...baseChat, capabilities: { suggestedReplies: false } }}
        messages={[botMsg]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Compare Redis and MongoDB" }),
    ).not.toBeInTheDocument();

    // Active streaming run hides suggestions
    rerender(
      <ChatField
        onSendMessage={vi.fn()}
        chat={{
          ...baseChat,
          isStreaming: true,
          activeRun: {
            turnId: "t1",
            conversationId: "conv-a2",
            requestId: "r1",
            status: "processing",
            lastEventSeq: 2,
            toolProgress: [],
            deadlineAt: timestamp,
          },
        }}
        messages={[botMsg]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Compare Redis and MongoDB" }),
    ).not.toBeInTheDocument();

    // Non-completed terminal turn hides suggestions
    rerender(
      <ChatField
        onSendMessage={vi.fn()}
        chat={baseChat}
        messages={[{ ...botMsg, turnStatus: "cancelled" }]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Compare Redis and MongoDB" }),
    ).not.toBeInTheDocument();

    // Pending resultRef hydration hides suggestions until reply or replyLoadFailed
    rerender(
      <ChatField
        onSendMessage={vi.fn()}
        chat={baseChat}
        messages={[
          {
            ...botMsg,
            resultRef: { turnId: "t1", replyVersion: 1 },
          },
        ]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Compare Redis and MongoDB" }),
    ).not.toBeInTheDocument();

    // Once replyLoadFailed fallback is rendered, suggestions may appear
    rerender(
      <ChatField
        onSendMessage={vi.fn()}
        chat={baseChat}
        messages={[
          {
            ...botMsg,
            resultRef: { turnId: "t1", replyVersion: 1 },
            replyLoadFailed: true,
          },
        ]}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Compare Redis and MongoDB" }),
    ).toBeVisible();
  });

  it("shows only the newest eligible list, ignores older pages, and hides when a newer user message exists", () => {
    const timestamp = new Date().toISOString();
    const olderBot = {
      id: "old-bot",
      sender: "bot",
      text: "Older answer",
      suggestedReplies: {
        version: 1,
        replies: [{ text: "Older suggestion" }],
      },
      timestamp,
    };
    const newerBot = {
      id: "new-bot",
      sender: "bot",
      text: "Newer answer",
      suggestedReplies: validSuggestions,
      timestamp,
    };

    const { rerender } = render(
      <ChatField
        onSendMessage={vi.fn()}
        chat={baseChat}
        messages={[olderBot, newerBot]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Older suggestion" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Compare Redis and MongoDB" }),
    ).toBeVisible();

    // Even if a filtered user interaction reply is at the unfiltered tail, do not walk backward
    rerender(
      <ChatField
        onSendMessage={vi.fn()}
        chat={baseChat}
        messages={[
          olderBot,
          newerBot,
          {
            id: "u-reply",
            sender: "user",
            text: "Option 1",
            replyToInteractionId: "i1",
            timestamp,
          },
        ]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Compare Redis and MongoDB" }),
    ).not.toBeInTheDocument();
  });

  it("hides suggestions on pending interaction or editable proposal/workspace surface and survives malformed metadata", () => {
    const timestamp = new Date().toISOString();
    const { rerender } = render(
      <ChatField
        onSendMessage={vi.fn()}
        chat={{
          ...baseChat,
          interaction: {
            id: "int-1",
            kind: "clarification",
            question: "Which one?",
            options: [{ id: "a", label: "A" }],
            allowCustomAnswer: true,
            status: "pending",
          },
        }}
        messages={[
          {
            id: "b1",
            sender: "bot",
            text: "Which one?",
            suggestedReplies: validSuggestions,
            timestamp,
          },
        ]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Compare Redis and MongoDB" }),
    ).not.toBeInTheDocument();

    // Malformed metadata does not crash the answer
    rerender(
      <ChatField
        onSendMessage={vi.fn()}
        chat={baseChat}
        messages={[
          {
            id: "b-bad",
            sender: "bot",
            text: "Answer remains intact",
            suggestedReplies: { version: 1, replies: [{ text: "Bad\nline" }] },
            timestamp,
          },
        ]}
      />,
    );
    expect(screen.getByText("Answer remains intact")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /Bad/ }),
    ).not.toBeInTheDocument();
  });

  it("disables suggestions when composer has draft text, attached files, or selected slash skill without replacing drafts", async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn().mockResolvedValue(true);
    const botMsg = {
      id: "b1",
      sender: "bot",
      text: "Redis answer",
      suggestedReplies: validSuggestions,
      timestamp: new Date().toISOString(),
    };

    render(
      <ChatField
        onSendMessage={onSendMessage}
        chat={baseChat}
        messages={[botMsg]}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: "Message" });
    await user.type(textarea, "My unsent draft");

    const suggestionBtn = screen.getByRole("button", {
      name: "Compare Redis and MongoDB",
      exact: true,
    });
    expect(suggestionBtn).toBeDisabled();
    expect(suggestionBtn).toHaveAccessibleDescription(
      "Send or clear your current draft before choosing a suggested message.",
    );
    expect(textarea).toHaveValue("My unsent draft");

    await user.clear(textarea);
    expect(suggestionBtn).not.toBeDisabled();

    // Selecting a slash skill disables suggestions without modifying the bubble flow
    await user.type(textarea, "/gym");
    await user.keyboard("{Enter}");
    expect(screen.getByLabelText("Remove skill gym")).toBeInTheDocument();
    expect(suggestionBtn).toBeDisabled();
    await user.click(screen.getByLabelText("Remove skill gym"));
    expect(suggestionBtn).not.toBeDisabled();

    // Attaching a file also disables suggestions without replacing drafts
    const imageFile = new File(["dummy"], "shot.png", { type: "image/png" });
    fireEvent.paste(textarea, {
      clipboardData: {
        files: [imageFile],
        items: [{ type: "image/png", getAsFile: () => imageFile }],
      },
    });
    expect(screen.getByText("shot.png")).toBeInTheDocument();
    expect(suggestionBtn).toBeDisabled();
  });

  it("guards rapid double clicks, dirty confirmation cancel, and session changes while awaiting discard", async () => {
    const user = userEvent.setup();
    let resolveSend;
    const onSendMessage = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );
    let resolveDiscard;
    const confirmDiscard = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveDiscard = resolve;
        }),
    );

    const botMsg = {
      id: "b1",
      sender: "bot",
      text: "Redis answer",
      suggestedReplies: validSuggestions,
      timestamp: new Date().toISOString(),
    };

    const { rerender } = render(
      <ChatField
        onSendMessage={onSendMessage}
        chat={{ ...baseChat, confirmDiscard }}
        messages={[botMsg]}
      />,
    );

    const btn = screen.getByRole("button", {
      name: "Compare Redis and MongoDB",
      exact: true,
    });

    // Clicking with dirty guard cancelled does not send
    await user.click(btn);
    expect(confirmDiscard).toHaveBeenCalledTimes(1);
    resolveDiscard(false);
    await Promise.resolve();
    expect(onSendMessage).not.toHaveBeenCalled();

    // Clicking while session changes before confirmDiscard resolves aborts send
    const prevRev = useAuthStore.getState().sessionRevision;
    await user.click(btn);
    useAuthStore.setState({ sessionRevision: prevRev + 1 });
    resolveDiscard(true);
    await Promise.resolve();
    expect(onSendMessage).not.toHaveBeenCalled();

    // Normal click disables immediately on rapid double click
    confirmDiscard.mockResolvedValue(true);
    rerender(
      <ChatField
        onSendMessage={onSendMessage}
        chat={{ ...baseChat, confirmDiscard }}
        messages={[botMsg]}
      />,
    );
    await user.click(btn);
    await user.click(btn);
    expect(onSendMessage).toHaveBeenCalledTimes(1);
    resolveSend(true);
  });

  it("disables suggestions while pending admission outcome is unknown", () => {
    render(
      <ChatField
        onSendMessage={vi.fn()}
        chat={{
          ...baseChat,
          pending: {
            conversationId: "conv-a2",
            requestId: "req-pending",
            userInput: "Pending text",
            mode: "auto",
          },
        }}
        messages={[
          {
            id: "b1",
            sender: "bot",
            text: "Redis answer",
            suggestedReplies: validSuggestions,
            timestamp: new Date().toISOString(),
          },
        ]}
      />,
    );
    expect(
      screen.getByRole("button", {
        name: "Compare Redis and MongoDB",
        exact: true,
      }),
    ).toBeDisabled();
  });
});

describe("ChatField A3 compact clarification and explicit composer modes", () => {
  const durationQuestion = {
    id: "duration",
    kind: "clarification",
    question: "How many weeks should the study plan cover?",
    options: [
      { id: "two", label: "Two weeks", description: "Intensive sprint" },
      { id: "four", label: "Four weeks", description: "Balanced pace" },
    ],
    allowCustomAnswer: true,
    status: "pending",
  };

  const makeChat = (overrides = {}) => ({
    conversationId: "conv-a3",
    mode: "auto",
    setMode: vi.fn(),
    locked: false,
    loading: false,
    sending: false,
    interaction: durationQuestion,
    replyToInteractionId: null,
    replyToQuestion: vi.fn(() => true),
    newMessage: vi.fn(),
    questionChanged: false,
    answer: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  });

  const makeQuestionMessages = (interaction = durationQuestion) => [
    {
      id: "m1:user",
      sender: "user",
      text: "Plan React study",
      timestamp: "2026-12-04T00:00:00.000Z",
    },
    {
      id: `m1:${interaction.id}`,
      sender: "bot",
      text: interaction.question,
      interaction,
      timestamp: "2026-12-04T00:00:01.000Z",
    },
  ];

  it("keeps normal composer and New message state by default when a clarification is pending", async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn().mockResolvedValue(true);
    const chat = makeChat();

    render(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={chat}
      />,
    );

    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Four weeks" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Reply to this question" }),
    ).toBeVisible();
    expect(screen.getByText("New message")).toBeVisible();

    const composer = screen.getByRole("textbox", { name: "Message" });
    expect(composer).toBeVisible();
    await user.type(composer, "Six weeks");
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(onSendMessage).toHaveBeenCalledExactlyOnceWith("Six weeks");
  });

  it("enters explicit reply mode, preserves text/files/skill across New message exit, and sends customAnswer when bound", async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn().mockResolvedValue(true);
    const replyToQuestion = vi.fn(() => true);
    const newMessage = vi.fn();

    const { rerender } = render(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({ replyToQuestion, newMessage })}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Reply to this question" }),
    );
    expect(replyToQuestion).toHaveBeenCalledWith("duration");

    rerender(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({
          replyToInteractionId: "duration",
          replyToQuestion,
          newMessage,
        })}
      />,
    );

    expect(
      screen.getByText(
        "Replying to: How many weeks should the study plan cover?",
      ),
    ).toBeVisible();
    const composer = screen.getByRole("textbox", { name: "Message" });
    expect(composer).toHaveFocus();

    // Select a slash skill, upload a file, and type draft
    await user.type(composer, "/gym");
    await user.keyboard("{Enter}");
    const file = new File(["plan"], "plan.txt", { type: "text/plain" });
    await user.upload(screen.getByLabelText("Choose files"), file);
    await user.type(composer, "Six weeks");

    // Exit to normal mode via keyboard-accessible "New message" button
    const exitBtn = screen.getByRole("button", { name: "New message" });
    exitBtn.focus();
    await user.keyboard("{Enter}");
    expect(newMessage).toHaveBeenCalledTimes(1);
    expect(onSendMessage).not.toHaveBeenCalled();

    rerender(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({
          replyToInteractionId: null,
          replyToQuestion,
          newMessage,
        })}
      />,
    );
    expect(composer).toHaveValue("Six weeks");
    expect(composer).toHaveFocus();
    expect(screen.getByText("plan.txt")).toBeVisible();
    expect(screen.getByLabelText("Remove skill gym")).toBeInTheDocument();

    // Re-enter reply mode and send with attachment & formatted skill text
    rerender(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({
          replyToInteractionId: "duration",
          replyToQuestion,
          newMessage,
        })}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(onSendMessage).toHaveBeenCalledWith(
      "[Skill: gym] Six weeks",
      {
        interactionId: "duration",
        customAnswer: "[Skill: gym] Six weeks",
      },
      [file],
    );
  });

  it("omits custom reply when allowCustomAnswer is false or confirmation is pending, while keeping normal composer reachable", () => {
    const { rerender } = render(
      <ChatField
        messages={makeQuestionMessages({
          ...durationQuestion,
          allowCustomAnswer: false,
        })}
        onSendMessage={vi.fn()}
        chat={makeChat({
          interaction: { ...durationQuestion, allowCustomAnswer: false },
        })}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Reply to this question" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeVisible();

    const confirmation = {
      id: "confirm-1",
      kind: "confirmation",
      question: "Apply deletion?",
      options: [
        { id: "confirm", label: "Confirm" },
        { id: "cancel", label: "Cancel" },
      ],
      allowCustomAnswer: false,
      status: "pending",
    };
    rerender(
      <ChatField
        messages={makeQuestionMessages(confirmation)}
        onSendMessage={vi.fn()}
        chat={makeChat({ mode: "ask", interaction: confirmation })}
      />,
    );
    expect(screen.getByRole("button", { name: "Confirm" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeVisible();
  });

  it("clicks option without consuming composer draft/files/skill and respects confirmDiscard", async () => {
    const user = userEvent.setup();
    const answer = vi.fn().mockResolvedValue(true);
    const confirmDiscard = vi.fn().mockResolvedValue(false);
    const file = new File(["draft"], "draft.txt", { type: "text/plain" });

    const { rerender } = render(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={vi.fn()}
        chat={makeChat({ answer, confirmDiscard })}
      />,
    );

    const composer = screen.getByRole("textbox", { name: "Message" });
    await user.type(composer, "/gym");
    await user.keyboard("{Enter}");
    await user.upload(screen.getByLabelText("Choose files"), file);
    await user.type(composer, "My unrelated draft");

    // Declining confirmDiscard prevents option click
    await user.click(screen.getByRole("button", { name: "Four weeks" }));
    expect(confirmDiscard).toHaveBeenCalledTimes(1);
    expect(answer).not.toHaveBeenCalled();

    confirmDiscard.mockResolvedValue(true);
    rerender(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={vi.fn()}
        chat={makeChat({ answer, confirmDiscard })}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Four weeks" }));
    expect(answer).toHaveBeenCalledExactlyOnceWith(
      { optionId: "four" },
      false,
      "duration",
    );
    expect(composer).toHaveValue("My unrelated draft");
    expect(screen.getByText("draft.txt")).toBeVisible();
    expect(screen.getByLabelText("Remove skill gym")).toBeInTheDocument();
  });

  it("keeps draft when custom submission fails upload or returns false, and prevents silent normal fallback when bound question disappears", async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn().mockResolvedValue(false);
    const newMessage = vi.fn();
    const reload = vi.fn();
    const file = new File(["draft"], "draft.txt", { type: "text/plain" });

    const { rerender } = render(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({
          replyToInteractionId: "duration",
          newMessage,
          reload,
        })}
      />,
    );

    const composer = screen.getByRole("textbox", { name: "Message" });
    await user.upload(screen.getByLabelText("Choose files"), file);
    await user.type(composer, "Six weeks");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    expect(onSendMessage).toHaveBeenCalledTimes(1);
    expect(composer).toHaveValue("Six weeks");
    expect(screen.getByText("draft.txt")).toBeVisible();

    // If question disappears/changes while bound in UI props, submit must refresh instead of falling back to normal send
    rerender(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({
          interaction: undefined,
          replyToInteractionId: "duration",
          newMessage,
          reload,
        })}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(onSendMessage).toHaveBeenCalledTimes(1);
    expect(newMessage).toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
    expect(composer).toHaveValue("Six weeks");
    expect(
      screen.getByText(
        "This question changed. Your draft is kept; choose how to send it.",
      ),
    ).toBeVisible();
  });

  it("displays non-blocking questionChanged notice without locking normal chat, and keeps New message exit + retry notice during uncertain pending selection", async () => {
    const user = userEvent.setup();
    const newMessage = vi.fn();
    const send = vi.fn();
    const onSendMessage = vi.fn().mockResolvedValue(true);

    const { rerender } = render(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({ questionChanged: true })}
      />,
    );

    expect(
      screen.getByText(
        "This question changed. Your draft is kept; choose how to send it.",
      ),
    ).toBeVisible();
    const composer = screen.getByRole("textbox", { name: "Message" });
    await user.type(composer, "Explain Docker");
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(onSendMessage).toHaveBeenCalledExactlyOnceWith("Explain Docker");

    // Uncertain pending selection with active reply mode: New message remains enabled & retry clarifies frozen selection
    rerender(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({
          locked: true,
          error: "Request timed out",
          pending: {
            conversationId: "conv-a3",
            requestId: "req-frozen",
            userInput: "Six weeks",
            mode: "auto",
            selection: { interactionId: "duration", customAnswer: "Six weeks" },
          },
          replyToInteractionId: "duration",
          newMessage,
          send,
        })}
      />,
    );

    const exitBtn = screen.getByRole("button", { name: "New message" });
    expect(exitBtn).toBeEnabled();
    await user.click(exitBtn);
    expect(newMessage).toHaveBeenCalledTimes(1);

    rerender(
      <ChatField
        messages={makeQuestionMessages()}
        onSendMessage={onSendMessage}
        chat={makeChat({
          locked: true,
          error: "Request timed out",
          pending: {
            conversationId: "conv-a3",
            requestId: "req-frozen",
            userInput: "Six weeks",
            mode: "auto",
            selection: { interactionId: "duration", customAnswer: "Six weeks" },
          },
          replyToInteractionId: null,
          newMessage,
          send,
        })}
      />,
    );
    expect(screen.getByText(/Your answer:/)).toBeVisible();
    expect(screen.getByText(/Six weeks/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Retry message" }));
    expect(send).toHaveBeenCalledWith();
  });

  it("renders historical unresolved clarification cards disabled without activating old options", () => {
    const oldQuestion = {
      ...durationQuestion,
      id: "old-duration",
      status: "pending",
    };
    render(
      <ChatField
        messages={makeQuestionMessages(oldQuestion)}
        onSendMessage={vi.fn()}
        chat={makeChat({ interaction: undefined })}
      />,
    );

    expect(screen.getByRole("button", { name: "Four weeks" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Reply to this question" }),
    ).not.toBeInTheDocument();
  });
});
