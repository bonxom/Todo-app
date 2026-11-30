import { MemoryRouter, Route, Routes } from "react-router-dom";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LandingPage from "../LandingPage";
import LandingV1Page from "../LandingV1Page";
import { useInView } from "../hooks/useInView";
import { usePointerTilt } from "../hooks/usePointerTilt";

const renderLanding = () =>
  render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.dataset.theme = "light";
});

describe("LandingPage (V2 Ocean Liquid Glass)", () => {
  it("renders Ocean V2 landing landmarks, hero story, and auth links without IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    renderLanding();

    expect(
      screen.getByRole("link", { name: /skip to main content/i }),
    ).toHaveAttribute("href", "#landing-main");
    expect(screen.getByRole("main")).toHaveAttribute("id", "landing-main");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /Tasks, calendar, and AI/i,
    );
    expect(
      screen.getByRole("heading", { name: /AI with real UI/i }),
    ).toBeVisible();
    expect(
      screen
        .getAllByRole("link", { name: /create your workspace/i })
        .every((link) => link.getAttribute("href") === "/register"),
    ).toBe(true);
    expect(
      screen
        .getAllByRole("link", { name: /^sign in$/i })
        .every((link) => link.getAttribute("href") === "/login"),
    ).toBe(true);
  });

  it("switches across all 6 real V2 Ocean showcase tabs including A2UI and Personal Skills", () => {
    renderLanding();

    const showcaseImage = () => screen.getByTestId("ocean-showcase-image");

    expect(showcaseImage().getAttribute("src")).toContain(
      "/landing-v2/dashboard-light.webp",
    );

    fireEvent.click(screen.getByRole("tab", { name: /A2UI Proposals/i }));
    expect(showcaseImage().getAttribute("src")).toContain(
      "/landing-v2/a2ui-proposal-light.webp",
    );

    fireEvent.click(screen.getByRole("tab", { name: /A2UI Tables & Forms/i }));
    expect(showcaseImage().getAttribute("src")).toContain(
      "/landing-v2/a2ui-interactive-light.webp",
    );

    fireEvent.click(screen.getByRole("tab", { name: /Personal Skills/i }));
    expect(showcaseImage().getAttribute("src")).toContain(
      "/landing-v2/skills-light.webp",
    );

    fireEvent.click(screen.getByRole("tab", { name: /Week Calendar/i }));
    expect(showcaseImage().getAttribute("src")).toContain(
      "/landing-v2/calendar-light.webp",
    );

    fireEvent.click(screen.getByRole("tab", { name: /365-Day Analytics/i }));
    expect(showcaseImage().getAttribute("src")).toContain(
      "/landing-v2/statistics-light.webp",
    );
  });

  it("supports interactive task completion, filtering, adding a task, and confirming an A2UI proposal in the sandbox", () => {
    renderLanding();

    // Seed: 1 of 3 tasks done = 33%
    expect(screen.getByTestId("sandbox-progress-value")).toHaveTextContent(
      "33%",
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Complete: Review A2UI task proposal slide deck",
      }),
    );
    expect(screen.getByTestId("sandbox-progress-value")).toHaveTextContent(
      "67%",
    );

    fireEvent.click(screen.getByRole("button", { name: "To do" }));
    expect(
      screen.queryByText("Review A2UI task proposal slide deck"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "All tasks" }));
    const input = screen.getByRole("textbox", { name: "New sandbox task" });
    fireEvent.change(input, { target: { value: "Ship Ocean V2 landing" } });
    fireEvent.submit(input.closest("form"));
    expect(screen.getByText("Ship Ocean V2 landing")).toBeVisible();

    // Confirm simulated A2UI proposal card -> injects 2 proposed tasks into task list
    fireEvent.click(
      screen.getByRole("button", { name: /Confirm & add \(2\)/i }),
    );
    const taskList = screen.getByTestId("sandbox-task-list");
    expect(
      within(taskList).getByText(
        "Publish Weekly Sprint Planner personal skill",
      ),
    ).toBeVisible();
    expect(
      within(taskList).getByText("Check 30-day completion trend in Statistics"),
    ).toBeVisible();
  });

  it("keeps animations dynamic by default without a manual pause button", () => {
    renderLanding();
    const root = screen.getByTestId("landing-v2-page");
    expect(root).not.toHaveAttribute("data-motion", "paused");
    expect(
      screen.queryByRole("button", { name: /pause animations/i }),
    ).not.toBeInTheDocument();
  });

  it("defaults an observed element to visible when IntersectionObserver is unavailable", () => {
    vi.stubGlobal("IntersectionObserver", undefined);

    const Probe = () => {
      const { ref, isVisible } = useInView();
      return (
        <div ref={ref} data-testid="in-view-probe" data-visible={isVisible} />
      );
    };

    render(<Probe />);
    expect(screen.getByTestId("in-view-probe")).toHaveAttribute(
      "data-visible",
      "true",
    );
  });

  it("leaves a coarse-pointer tilt target static", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false })),
    );

    const Probe = () => {
      const tilt = usePointerTilt();
      return <div data-testid="tilt-probe" {...tilt} />;
    };

    render(<Probe />);
    const probe = screen.getByTestId("tilt-probe");
    fireEvent.pointerMove(probe, { clientX: 20, clientY: 20 });
    expect(probe).not.toHaveAttribute("style");
  });

  it("sets and resets 3D tilt and specular glare variables on fine pointer", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query) => ({ matches: query === "(pointer: fine)" })),
    );
    vi.stubGlobal("requestAnimationFrame", (callback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const Probe = () => {
      const tilt = usePointerTilt();
      return <div data-testid="fine-tilt-probe" {...tilt} />;
    };

    render(<Probe />);
    const probe = screen.getByTestId("fine-tilt-probe");
    Object.defineProperty(probe, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    });
    fireEvent(
      probe,
      new MouseEvent("pointermove", {
        bubbles: true,
        clientX: 80,
        clientY: 20,
      }),
    );
    expect(probe.style.getPropertyValue("--tilt-x")).toBe("2.10deg");
    expect(probe.style.getPropertyValue("--tilt-y")).toBe("2.10deg");
    expect(probe.style.getPropertyValue("--glare-x")).toBe("80.00%");
    expect(probe.style.getPropertyValue("--glare-y")).toBe("20.00%");
    fireEvent.pointerLeave(probe);
    expect(probe.style.getPropertyValue("--tilt-x")).toBe("0deg");
    expect(probe.style.getPropertyValue("--glare-x")).toBe("50%");
    expect(probe.style.getPropertyValue("--glare-y")).toBe("50%");
  });

  it("lets visitors switch from V2 landing to classic V1 landing and back to V2", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/v1" element={<LandingV1Page />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("landing-v2-page")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /back to v1/i })[0]);
    expect(screen.getByTestId("landing-v1-page")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /Everything to do/i,
    );

    fireEvent.click(screen.getAllByRole("button", { name: /try v2/i })[0]);
    expect(screen.getByTestId("landing-v2-page")).toBeInTheDocument();
  });

  it("hides the sticky top bar when scrolling down and reveals it on scroll up", () => {
    Object.defineProperty(window, "scrollY", {
      writable: true,
      configurable: true,
      value: 0,
    });
    renderLanding();

    const header = screen.getByRole("banner");
    expect(header).toHaveAttribute("data-hidden", "false");
    expect(header).toHaveAttribute("data-scrolled", "false");

    window.scrollY = 220;
    fireEvent.scroll(window);
    expect(header).toHaveAttribute("data-hidden", "true");
    expect(header).toHaveAttribute("data-scrolled", "true");

    window.scrollY = 140;
    fireEvent.scroll(window);
    expect(header).toHaveAttribute("data-hidden", "false");
    expect(header).toHaveAttribute("data-scrolled", "true");

    window.scrollY = 0;
    fireEvent.scroll(window);
    expect(header).toHaveAttribute("data-hidden", "false");
    expect(header).toHaveAttribute("data-scrolled", "false");
  });

  it("auto-advances the showcase slides over time, pauses on hover, and supports prev/next navigation", () => {
    vi.useFakeTimers();
    try {
      renderLanding();

      const showcaseImage = () => screen.getByTestId("ocean-showcase-image");
      expect(showcaseImage().getAttribute("src")).toContain(
        "/landing-v2/dashboard-light.webp",
      );

      fireEvent.mouseEnter(screen.getByTestId("showcase-stage-region"));
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(showcaseImage().getAttribute("src")).toContain(
        "/landing-v2/dashboard-light.webp",
      );

      fireEvent.mouseLeave(screen.getByTestId("showcase-stage-region"));
      act(() => {
        vi.advanceTimersByTime(4600);
      });
      expect(showcaseImage().getAttribute("src")).toContain(
        "/landing-v2/a2ui-proposal-light.webp",
      );

      fireEvent.click(screen.getByRole("button", { name: /Next slide/i }));
      expect(showcaseImage().getAttribute("src")).toContain(
        "/landing-v2/a2ui-interactive-light.webp",
      );

      fireEvent.click(screen.getByRole("button", { name: /Previous slide/i }));
      expect(showcaseImage().getAttribute("src")).toContain(
        "/landing-v2/a2ui-proposal-light.webp",
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
