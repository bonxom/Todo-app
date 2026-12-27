import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import SkillDraftCard from "../SkillDraftCard";

function renderCard(props: React.ComponentProps<typeof SkillDraftCard>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SkillDraftCard {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SkillDraftCard", () => {
  it("renders a compact horizontal banner with a styled CTA button and expandable preview drawer instead of raw details", async () => {
    const user = userEvent.setup();
    const { container } = renderCard({
      draft: {
        name: "Daily",
        description: "Dashboard thống kê A2UI chỉ đọc từ dữ liệu thật",
        instructions: "## Dashboard\nRead real data and render Stat/Chart.",
        expiresAt: "2027-01-19T00:00:00.000Z",
      },
    });

    // No raw browser <details> triangle
    expect(container.querySelector("details")).toBeNull();
    expect(screen.getByText("Daily")).toBeVisible();
    expect(
      screen.getByText("Dashboard thống kê A2UI chỉ đọc từ dữ liệu thật"),
    ).toBeVisible();

    const openBtn = screen.getByRole("button", { name: "Open as new skill" });
    expect(openBtn).not.toHaveClass("underline");

    const previewBtn = screen.getByRole("button", { name: "Preview" });
    expect(previewBtn).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByText(/Read real data and render Stat\/Chart/i),
    ).not.toBeInTheDocument();

    await user.click(previewBtn);
    expect(screen.getByRole("button", { name: "Hide" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(
      screen.getByText(/Read real data and render Stat\/Chart/i),
    ).toBeVisible();
  });
});
