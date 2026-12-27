import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ChatField from "../chat/ChatField";

vi.mock("@/shared/services/attachmentService", () => ({
  attachmentService: {
    get: vi
      .fn()
      .mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" })),
  },
}));
vi.mock("@/shared/services/aiService", () => ({
  aiService: { listConversations: vi.fn().mockResolvedValue([]) },
}));

const sampleMessages = [
  {
    id: "turn-1:user",
    turnId: "turn-1",
    sender: "user",
    text: "Tóm tắt đi",
    timestamp: "2026-12-28T10:00:00.000Z",
    attachments: [
      {
        id: "att-pdf-1",
        name: "Formal_Verification_GioiThieu.pdf",
        mimeType: "application/pdf",
        size: 369 * 1024,
      },
    ],
  },
  {
    id: "turn-1:bot",
    turnId: "turn-1",
    sender: "bot",
    text: "Đây là bản tóm tắt đầy đủ của tài liệu.",
    timestamp: "2026-12-28T10:00:10.000Z",
  },
  {
    id: "turn-2:user",
    turnId: "turn-2",
    sender: "user",
    text: "Giải thích thêm phần Lean nhé",
    timestamp: "2026-12-28T10:01:00.000Z",
  },
  {
    id: "turn-2:bot",
    turnId: "turn-2",
    sender: "bot",
    text: "Lean dùng Dependent Type Theory.",
    timestamp: "2026-12-28T10:01:12.000Z",
  },
];

describe("ChatField inline message editing (Option E-B)", () => {
  const editTurn = vi.fn();
  const baseChat = {
    conversationId: "conv-1",
    locked: false,
    mode: "auto",
    setMode: vi.fn(),
    loading: false,
    sending: false,
    isStreaming: false,
    editTurn,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    editTurn.mockResolvedValue({ ok: true });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("renders Copy and Edit buttons beneath editable user messages, hides Edit for clarification replies, and opens the full-width edit card with preserved attachments and downstream dimming", async () => {
    const user = userEvent.setup();
    const writeTextSpy = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);
    const messagesWithSelection = [
      ...sampleMessages,
      {
        id: "turn-3:user",
        turnId: "turn-3",
        sender: "user",
        replyToInteractionId: "int-1",
        text: "Option A",
        timestamp: "2026-12-28T10:02:00.000Z",
      },
    ];

    const { container } = render(
      <ChatField
        messages={messagesWithSelection}
        onSendMessage={vi.fn()}
        chat={baseChat}
        workspaceComposer
      />,
    );

    // Only turn-1 and turn-2 user messages should have Edit buttons (turn-3 is a clarification selection)
    const editButtons = screen.getAllByRole("button", { name: "Edit message" });
    expect(editButtons).toHaveLength(2);

    // Copy works on user message
    const copyButtons = screen.getAllByRole("button", { name: "Copy message" });
    await user.click(copyButtons[0]);
    expect(writeTextSpy).toHaveBeenCalledWith("Tóm tắt đi");

    // Open inline edit card on the first user message
    await user.click(editButtons[0]);

    const editor = screen.getByRole("textbox", { name: "Edit message" });
    expect(editor).toBeVisible();
    expect(editor).toHaveFocus();
    expect(editor).toHaveValue("Tóm tắt đi");

    // Existing PDF attachment remains visible read-only above the edit card
    expect(
      screen.getByRole("button", {
        name: "Download Formal_Verification_GioiThieu.pdf",
      }),
    ).toBeVisible();

    // Inline truncation notice states how many later turns will be removed (turn-2 and turn-3 = 2 later turns)
    expect(screen.getByText(/2 later turns/i)).toBeVisible();

    // Downstream message rows are visually dimmed
    const dimmedRows = container.querySelectorAll('[data-edit-dimmed="true"]');
    expect(dimmedRows.length).toBeGreaterThanOrEqual(3);

    // Submit button is disabled while text is unchanged
    const resendBtn = screen.getByRole("button", { name: /resend/i });
    expect(resendBtn).toBeDisabled();

    // Cancel via Escape restores normal bubble and clears dimming
    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("textbox", { name: "Edit message" }),
    ).not.toBeInTheDocument();
    expect(
      container.querySelectorAll('[data-edit-dimmed="true"]'),
    ).toHaveLength(0);
  });

  it("submits edited text via Ctrl+Enter or Resend button and closes editor on success", async () => {
    const user = userEvent.setup();
    render(
      <ChatField
        messages={sampleMessages}
        onSendMessage={vi.fn()}
        chat={baseChat}
        workspaceComposer
      />,
    );

    const editButtons = screen.getAllByRole("button", { name: "Edit message" });
    await user.click(editButtons[0]);

    const editor = screen.getByRole("textbox", { name: "Edit message" });
    await user.clear(editor);
    await user.type(editor, "Tóm tắt thành 3 ý chính bằng tiếng Việt");

    const resendBtn = screen.getByRole("button", { name: /resend/i });
    expect(resendBtn).not.toBeDisabled();

    await user.keyboard("{Control>}{Enter}{/Control}");

    await waitFor(() =>
      expect(editTurn).toHaveBeenCalledWith(
        "turn-1",
        "Tóm tắt thành 3 ý chính bằng tiếng Việt",
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("textbox", { name: "Edit message" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("preserves the edited draft and renders an inline alert when editTurn fails", async () => {
    const user = userEvent.setup();
    editTurn.mockResolvedValueOnce({
      ok: false,
      error: "Conversation is busy processing another turn.",
    });

    render(
      <ChatField
        messages={sampleMessages}
        onSendMessage={vi.fn()}
        chat={baseChat}
        workspaceComposer
      />,
    );

    const editButtons = screen.getAllByRole("button", { name: "Edit message" });
    await user.click(editButtons[0]);

    const editor = screen.getByRole("textbox", { name: "Edit message" });
    await user.clear(editor);
    await user.type(editor, "Updated question to keep");
    await user.click(screen.getByRole("button", { name: /resend/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Conversation is busy processing another turn.",
    );
    expect(screen.getByRole("textbox", { name: "Edit message" })).toHaveValue(
      "Updated question to keep",
    );
  });
});
