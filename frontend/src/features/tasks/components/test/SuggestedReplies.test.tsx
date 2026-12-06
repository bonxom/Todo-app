import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import "@/shared/i18n";
import SuggestedReplies from "../chat/SuggestedReplies";

describe("SuggestedReplies component", () => {
  it("renders quiet accessible buttons with complete visible text and handles click + Enter/Space", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <SuggestedReplies
        replies={[
          { text: "Compare Redis and MongoDB" },
          { text: "Show me a practical example of this concept" },
        ]}
        disabled={false}
        onSelect={onSelect}
      />,
    );

    const group = screen.getByRole("group", { name: /suggested replies/i });
    expect(group).toBeInTheDocument();

    const first = screen.getByRole("button", {
      name: "Compare Redis and MongoDB",
    });
    const second = screen.getByRole("button", {
      name: "Show me a practical example of this concept",
    });

    expect(first).toHaveAttribute("type", "button");
    expect(second).toHaveAttribute("type", "button");
    expect(first).toHaveClass(
      "task-proposal-glass-btn",
      "backdrop-blur-[14px]",
      "min-h-[44px]",
    );
    expect(first.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

    await user.click(first);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith("Compare Redis and MongoDB");

    second.focus();
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).toHaveBeenLastCalledWith(
      "Show me a practical example of this concept",
    );

    second.focus();
    await user.keyboard(" ");
    expect(onSelect).toHaveBeenCalledTimes(3);
  });

  it("disables buttons with accessible explanation and ignores clicks when disabled", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <SuggestedReplies
        replies={[{ text: "Compare Redis and MongoDB" }]}
        disabled
        disabledReason="Send or clear your current draft before choosing a suggested message."
        onSelect={onSelect}
      />,
    );

    const btn = screen.getByRole("button", {
      name: "Compare Redis and MongoDB",
    });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription(
      "Send or clear your current draft before choosing a suggested message.",
    );

    await user.click(btn);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
