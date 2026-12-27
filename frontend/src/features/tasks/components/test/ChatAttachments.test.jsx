import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import ChatField from "../chat/ChatField";
const files = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/shared/services/attachmentService", () => ({
  attachmentService: files,
}));
vi.mock("@/shared/services/aiService", () => ({
  aiService: { listConversations: vi.fn().mockResolvedValue([]) },
}));
const chat = {
  conversationId: "conversation",
  locked: false,
  mode: "auto",
  setMode: vi.fn(),
  loading: false,
};
describe("chat attachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn(() => "blob:private-image"),
        revokeObjectURL: vi.fn(),
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    files.get.mockResolvedValue(new Blob(["image"], { type: "image/png" }));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  it("selects and removes files, requires text, and passes files to send", async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockResolvedValue(true);
    render(<ChatField messages={[]} onSendMessage={send} chat={chat} />);
    const input = screen.getByLabelText("Choose files");
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    await user.upload(input, file);
    expect(screen.getByText("notes.txt")).toBeVisible();
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Remove notes.txt" }));
    expect(screen.queryByText("notes.txt")).not.toBeInTheDocument();
    await user.upload(input, file);
    await user.type(
      screen.getByRole("textbox", { name: "Message" }),
      "Keep this",
    );
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(send).toHaveBeenCalledWith("Keep this", undefined, [file]);
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Remove notes.txt" }),
      ).not.toBeInTheDocument(),
    );
  });
  it("preserves the draft if upload/send is not accepted and rejects too many files", async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockResolvedValue(false);
    render(<ChatField messages={[]} onSendMessage={send} chat={chat} />);
    await user.upload(
      screen.getByLabelText("Choose files"),
      new File(["hello"], "notes.txt", { type: "text/plain" }),
    );
    await user.type(
      screen.getByRole("textbox", { name: "Message" }),
      "Keep this",
    );
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue(
      "Keep this",
    );
    expect(screen.getByText("notes.txt")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Choose files"), {
      target: {
        files: Array.from({ length: 4 }, (_, i) => new File(["x"], `${i}.txt`)),
      },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("4 files");
  });
  it("restores a private image through the API and revokes its URL on unmount", async () => {
    const { unmount } = render(
      <ChatField
        chat={chat}
        onSendMessage={vi.fn()}
        messages={[
          {
            id: "message",
            sender: "user",
            text: "Saved",
            timestamp: new Date().toISOString(),
            attachments: [
              { id: "file", name: "photo.png", size: 5, mimeType: "image/png" },
            ],
          },
        ]}
      />,
    );
    expect(
      await screen.findByRole("img", { name: "photo.png" }),
    ).toHaveAttribute("src", "blob:private-image");
    expect(files.get).toHaveBeenCalledWith(
      "conversation",
      "file",
      expect.anything(),
    );
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:private-image");
  });
  it("offers retry of the existing pending request without creating another upload", async () => {
    const user = userEvent.setup();
    const send = vi.fn();
    render(
      <ChatField
        messages={[]}
        onSendMessage={vi.fn()}
        chat={{
          ...chat,
          error: "Connection interrupted",
          pending: { requestId: "same-request", attachmentIds: ["same-file"] },
          send,
        }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Retry message" }));
    expect(send).toHaveBeenCalledWith();
  });

  it("renders user document attachments detached above the user bubble with formatted metadata and stable loading state", async () => {
    const user = userEvent.setup();
    let resolveDownload;
    files.get.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDownload = resolve;
        }),
    );

    const { container } = render(
      <ChatField
        chat={chat}
        onSendMessage={vi.fn()}
        messages={[
          {
            id: "doc-msg",
            sender: "user",
            text: "Tóm tắt đi",
            timestamp: new Date().toISOString(),
            attachments: [
              {
                id: "pdf-1",
                name: "Formal_Verification_GioiThieu.pdf",
                size: 369 * 1024,
                mimeType: "application/pdf",
              },
              {
                id: "pdf-2",
                name: "Large_Report_Final.pdf",
                size: Math.round(2.4 * 1024 * 1024),
                mimeType: "application/pdf",
              },
            ],
          },
        ]}
      />,
    );

    const userBubble = container.querySelector(".chat-message--user");
    const attachmentList = screen.getByRole("list", {
      name: "Message attachments",
    });

    expect(userBubble).not.toBeNull();
    // Option A: attachments live outside/above the user text bubble
    expect(userBubble.contains(attachmentList)).toBe(false);
    expect(
      attachmentList.compareDocumentPosition(userBubble) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const firstButton = screen.getByRole("button", {
      name: "Download Formal_Verification_GioiThieu.pdf",
    });
    expect(firstButton).not.toHaveClass("underline");
    expect(firstButton).toHaveTextContent("Formal_Verification_GioiThieu.pdf");
    expect(firstButton).toHaveTextContent("PDF · 369 KB");

    const secondButton = screen.getByRole("button", {
      name: "Download Large_Report_Final.pdf",
    });
    expect(secondButton).toHaveTextContent("PDF · 2.4 MB");

    await user.click(firstButton);
    // Keep filename visible during download (no layout-shifting text swap)
    expect(firstButton).toBeDisabled();
    expect(firstButton).toHaveTextContent("Formal_Verification_GioiThieu.pdf");

    resolveDownload(new Blob(["%PDF"], { type: "application/pdf" }));
    await waitFor(() => expect(firstButton).not.toBeDisabled());
  });

  it("opens an accessible image lightbox on click, closes on Escape, and separates image gallery from PDF cards", async () => {
    const user = userEvent.setup();
    render(
      <ChatField
        chat={chat}
        onSendMessage={vi.fn()}
        messages={[
          {
            id: "mixed-msg",
            sender: "user",
            text: "Compare these",
            timestamp: new Date().toISOString(),
            attachments: [
              {
                id: "img-1",
                name: "diagram_one.png",
                size: 512 * 1024,
                mimeType: "image/png",
              },
              {
                id: "img-2",
                name: "diagram_two.png",
                size: 310 * 1024,
                mimeType: "image/png",
              },
              {
                id: "pdf-3",
                name: "spec.pdf",
                size: 120 * 1024,
                mimeType: "application/pdf",
              },
            ],
          },
        ]}
      />,
    );

    const imgOne = await screen.findByRole("img", { name: "diagram_one.png" });
    expect(imgOne).toHaveAttribute("src", "blob:private-image");
    expect(
      await screen.findByRole("img", { name: "diagram_two.png" }),
    ).toBeVisible();

    const previewBtn = screen.getByRole("button", {
      name: "Preview diagram_one.png",
    });
    await user.click(previewBtn);

    const dialog = screen.getByRole("dialog", { name: "Image preview" });
    expect(dialog).toBeVisible();
    expect(dialog).toHaveTextContent("diagram_one.png");
    expect(dialog).toHaveTextContent("PNG · 512 KB");

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Image preview" }),
      ).not.toBeInTheDocument(),
    );
    expect(previewBtn).toHaveFocus();

    // Document card is still downloadable alongside the image gallery
    expect(
      screen.getByRole("button", { name: "Download spec.pdf" }),
    ).toHaveTextContent("PDF · 120 KB");
  });

  it("shows an error alert and retry action when a private image fails to load", async () => {
    const user = userEvent.setup();
    files.get
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(new Blob(["image"], { type: "image/png" }));

    render(
      <ChatField
        chat={chat}
        onSendMessage={vi.fn()}
        messages={[
          {
            id: "broken-img-msg",
            sender: "user",
            text: "Check this",
            timestamp: new Date().toISOString(),
            attachments: [
              {
                id: "img-fail",
                name: "broken.png",
                size: 2048,
                mimeType: "image/png",
              },
            ],
          },
        ]}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to load the file.",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("img", { name: "broken.png" }),
    ).toHaveAttribute("src", "blob:private-image");
  });

  it("embeds selected attachments inside the centered composer with live image thumbnails and formatted file sizes", async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(
      <ChatField
        messages={[]}
        onSendMessage={vi.fn()}
        chat={chat}
        workspaceComposer
        startHeading="What can I help you with?"
      />,
    );

    const pdf = new File([new Uint8Array(819 * 1024)], "Intent-aligned.pdf", {
      type: "application/pdf",
    });
    const png = new File([new Uint8Array(691 * 1024)], "image.png", {
      type: "image/png",
    });

    await user.upload(screen.getByLabelText("Choose files"), [pdf, png]);

    const composer = container.querySelector(".chat-composer");
    const selectedList = screen.getByRole("list", {
      name: "Selected attachments",
    });
    expect(composer).not.toBeNull();
    // Option P-A: selected attachment tray lives inside the centered composer shell
    expect(composer.contains(selectedList)).toBe(true);

    // PDF mini-card shows formatted type + size
    expect(screen.getByText("Intent-aligned.pdf")).toBeVisible();
    expect(screen.getByText("PDF · 819 KB")).toBeVisible();

    // Image renders a live thumbnail preview using object URL
    const thumb = screen.getByTestId("attachment-composer-thumb");
    expect(thumb).toBeVisible();
    expect(thumb).toHaveAttribute("src", "blob:private-image");

    // Removing the image revokes its preview blob URL
    await user.click(screen.getByRole("button", { name: "Remove image.png" }));
    expect(
      screen.queryByTestId("attachment-composer-thumb"),
    ).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:private-image");

    unmount();
  });
});
