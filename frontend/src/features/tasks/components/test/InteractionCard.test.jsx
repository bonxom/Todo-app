import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import InteractionCard from "../chat/InteractionCard";

const interaction = {
  id: "question-1",
  kind: "clarification",
  question: "Bạn muốn tập vào lúc nào?",
  options: [
    { id: "morning", label: "Buổi sáng", description: "Bắt đầu ngày mới sớm." },
    { id: "evening", label: "Buổi tối", description: "Sau giờ làm việc." },
  ],
  allowCustomAnswer: true,
  status: "pending",
};

describe("InteractionCard", () => {
  it("dispatches pending clarifications to compact one-click buttons without radios", async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    const onReplyToQuestion = vi.fn();

    render(
      <InteractionCard
        interaction={interaction}
        onAnswer={onAnswer}
        onReplyToQuestion={onReplyToQuestion}
      />,
    );

    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Send answer" }),
    ).not.toBeInTheDocument();

    const morningBtn = screen.getByRole("button", { name: "Buổi sáng" });
    expect(morningBtn).toHaveAccessibleDescription("Bắt đầu ngày mới sớm.");
    await user.click(morningBtn);
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith({ optionId: "morning" });

    await user.click(
      screen.getByRole("button", { name: "Reply to this question" }),
    );
    expect(onReplyToQuestion).toHaveBeenCalledOnce();
  });

  it("keeps historical unresolved clarifications disabled and omits custom reply when disallowed", async () => {
    const user = userEvent.setup();
    render(
      <InteractionCard
        interaction={{ ...interaction, allowCustomAnswer: false }}
      />,
    );

    const morningBtn = screen.getByRole("button", { name: "Buổi sáng" });
    expect(morningBtn).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Reply to this question" }),
    ).not.toBeInTheDocument();
    await user.click(morningBtn);
  });

  it("keeps answers pending until server confirmation and disables buttons while sending", async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    const { rerender } = render(
      <InteractionCard interaction={interaction} onAnswer={onAnswer} />,
    );
    await user.click(screen.getByRole("button", { name: "Buổi sáng" }));
    expect(onAnswer).toHaveBeenCalledWith({ optionId: "morning" });
    expect(screen.queryByText("You selected")).not.toBeInTheDocument();

    rerender(
      <InteractionCard
        interaction={interaction}
        onAnswer={onAnswer}
        disabled
        sending
      />,
    );
    expect(screen.getByRole("button", { name: "Buổi sáng" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Buổi tối" })).toBeDisabled();

    rerender(
      <InteractionCard
        interaction={{
          ...interaction,
          status: "answered",
          answer: { optionId: "evening" },
        }}
      />,
    );
    expect(screen.getByText("You selected")).toBeVisible();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("shows an answered clarification whose option ID is cancel", () => {
    render(
      <InteractionCard
        interaction={{
          ...interaction,
          options: [{ id: "cancel", label: "Cancel the meeting" }],
          status: "answered",
          answer: { optionId: "cancel" },
        }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("You selected");
    expect(screen.getByRole("status")).toHaveTextContent("Cancel the meeting");
  });

  it("uses a direct action for a single legacy confirmation option and retains explicit cancel", async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    const onCancel = vi.fn();
    render(
      <InteractionCard
        interaction={{
          ...interaction,
          kind: "confirmation",
          allowCustomAnswer: false,
          options: [
            { id: "confirm", label: "Tạo 3 công việc" },
            { id: "cancel", label: "Cancel" },
          ],
          details: [{ label: "Task", value: "Review PR" }],
        }}
        onAnswer={onAnswer}
        onCancel={onCancel}
      />,
    );
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByText("Review PR")).toBeVisible();
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm).toHaveTextContent("Tạo 3 công việc");
    await user.click(confirm);
    expect(onAnswer).toHaveBeenCalledWith({ optionId: "confirm" });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("retains multi-option legacy confirmation radios and resolved confirmation summary", async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    const { rerender } = render(
      <InteractionCard
        interaction={{
          ...interaction,
          kind: "confirmation",
          allowCustomAnswer: false,
          options: [
            { id: "opt-1", label: "Update task A" },
            { id: "opt-2", label: "Update task B" },
            { id: "cancel", label: "Cancel" },
          ],
        }}
        onAnswer={onAnswer}
      />,
    );
    await user.click(screen.getByRole("radio", { name: "Update task B" }));
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onAnswer).toHaveBeenCalledWith({ optionId: "opt-2" });

    rerender(
      <InteractionCard
        interaction={{
          ...interaction,
          kind: "confirmation",
          allowCustomAnswer: false,
          status: "answered",
          answer: { optionId: "opt-2" },
          options: [
            { id: "opt-1", label: "Update task A" },
            { id: "opt-2", label: "Update task B" },
            { id: "cancel", label: "Cancel" },
          ],
        }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Confirmed");
    expect(screen.getByRole("status")).toHaveTextContent("Update task B");
  });

  it("renders compact resolved summary without repeating custom text when collapsed, and reveals full long answers on expand", async () => {
    const user = userEvent.setup();
    const longCustom =
      "I can study six weeks total: 45 minutes on weekday evenings and two hours each Saturday morning.";
    const { rerender } = render(
      <InteractionCard
        interaction={{
          ...interaction,
          status: "answered",
          answer: { optionId: "evening" },
        }}
        disabled
      />,
    );
    expect(screen.getByText("You selected")).toBeVisible();
    const optionSummary = screen.getByText("You selected").closest("summary");
    expect(optionSummary).toBeInTheDocument();
    expect(optionSummary).toHaveTextContent("Buổi tối");
    expect(screen.getByText(interaction.question)).not.toBeVisible();
    await user.click(optionSummary);
    expect(screen.getByText(interaction.question)).toBeVisible();
    expect(screen.getByText("Bắt đầu ngày mới sớm.")).toBeVisible();
    await user.click(optionSummary);
    expect(screen.getByText(interaction.question)).not.toBeVisible();

    rerender(
      <InteractionCard
        interaction={{
          ...interaction,
          status: "answered",
          answer: { customAnswer: longCustom },
        }}
      />,
    );
    const customSummary = screen.getByText("Your answer").closest("summary");
    expect(customSummary).toBeInTheDocument();
    expect(customSummary).not.toHaveTextContent(longCustom);
    expect(screen.getByText(longCustom)).not.toBeVisible();
    await user.click(customSummary);
    expect(screen.getByText(interaction.question)).toBeVisible();
    expect(screen.getByText(longCustom)).toBeVisible();

    rerender(
      <InteractionCard interaction={{ ...interaction, status: "cancelled" }} />,
    );
    expect(screen.getByText("(Cancelled)")).toBeVisible();
  });
});
