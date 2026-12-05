import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { AgentInteraction } from "@/shared/types/domain";
import CompactClarification from "../chat/CompactClarification";

const durationQuestion: AgentInteraction = {
  id: "duration",
  kind: "clarification",
  question: "How many weeks should the study plan cover?",
  options: [
    {
      id: "two",
      label: "Two weeks",
      description: "Focused sprint covering core hooks.",
    },
    {
      id: "four",
      label: "Four weeks",
      description: "Balanced pace with weekly practice.",
    },
  ],
  allowCustomAnswer: true,
  status: "pending",
};

describe("CompactClarification", () => {
  it("renders native one-click option buttons without radios or a second submit step", async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    const onReplyToQuestion = vi.fn();

    render(
      <CompactClarification
        interaction={durationQuestion}
        disabled={false}
        onAnswer={onAnswer}
        onReplyToQuestion={onReplyToQuestion}
      />,
    );

    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Send answer" }),
    ).not.toBeInTheDocument();

    const group = screen.getByRole("group", {
      name: durationQuestion.question,
    });
    expect(group).toBeVisible();

    const fourWeeks = screen.getByRole("button", { name: "Four weeks" });
    expect(fourWeeks).toHaveAccessibleDescription(
      "Balanced pace with weekly practice.",
    );

    await user.click(fourWeeks);
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith({ optionId: "four" });
    expect(onReplyToQuestion).not.toHaveBeenCalled();
  });

  it("associates each button with its own accessible description across multiple questions", () => {
    render(
      <>
        <CompactClarification interaction={durationQuestion} />
        <CompactClarification
          interaction={{
            ...durationQuestion,
            id: "duration-2",
            options: [
              {
                id: "four",
                label: "Four weeks",
                description: "Includes testing and performance.",
              },
            ],
          }}
        />
      </>,
    );

    const buttons = screen.getAllByRole("button", { name: "Four weeks" });
    expect(buttons[0]).toHaveAccessibleDescription(
      "Balanced pace with weekly practice.",
    );
    expect(buttons[1]).toHaveAccessibleDescription(
      "Includes testing and performance.",
    );
  });

  it("supports keyboard Enter and Space activation and custom reply trigger only when allowed", async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    const onReplyToQuestion = vi.fn();

    const { rerender } = render(
      <CompactClarification
        interaction={durationQuestion}
        disabled={false}
        onAnswer={onAnswer}
        onReplyToQuestion={onReplyToQuestion}
      />,
    );

    const twoWeeks = screen.getByRole("button", { name: "Two weeks" });
    twoWeeks.focus();
    await user.keyboard("{Enter}");
    expect(onAnswer).toHaveBeenCalledWith({ optionId: "two" });

    const replyBtn = screen.getByRole("button", {
      name: "Reply to this question",
    });
    replyBtn.focus();
    await user.keyboard(" ");
    expect(onReplyToQuestion).toHaveBeenCalledTimes(1);

    rerender(
      <CompactClarification
        interaction={{ ...durationQuestion, allowCustomAnswer: false }}
        disabled={false}
        onAnswer={onAnswer}
        onReplyToQuestion={onReplyToQuestion}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Reply to this question" }),
    ).not.toBeInTheDocument();
  });

  it("disables all buttons when busy or historical", async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    const onReplyToQuestion = vi.fn();

    render(
      <CompactClarification
        interaction={durationQuestion}
        disabled
        onAnswer={onAnswer}
        onReplyToQuestion={onReplyToQuestion}
      />,
    );

    const fourWeeks = screen.getByRole("button", { name: "Four weeks" });
    const replyBtn = screen.getByRole("button", {
      name: "Reply to this question",
    });
    expect(fourWeeks).toBeDisabled();
    expect(replyBtn).toBeDisabled();

    await user.click(fourWeeks);
    await user.click(replyBtn);
    expect(onAnswer).not.toHaveBeenCalled();
    expect(onReplyToQuestion).not.toHaveBeenCalled();
  });
});
