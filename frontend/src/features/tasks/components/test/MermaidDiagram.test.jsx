import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import mermaid from "mermaid";
import MermaidDiagram from "../chat/MermaidDiagram";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockImplementation(async (_id, code) => {
      if (code.includes("INVALID")) {
        throw new Error("Syntax error in graph");
      }
      if (code.includes("TALL_GRAPH")) {
        return {
          svg: `<svg data-testid="mock-svg" viewBox="0 0 240 1600" width="240" height="1600"><text>${code}</text></svg>`,
        };
      }
      return {
        svg: `<svg data-testid="mock-svg" viewBox="0 0 320 240" width="320" height="240"><text>${code}</text></svg>`,
      };
    }),
  },
}));

describe("MermaidDiagram", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders diagram tab by default and generates SVG", async () => {
    render(<MermaidDiagram code="graph TD; A-->B;" />);

    const diagramTab = screen.getByRole("tab", { name: /diagram/i });
    expect(diagramTab).toHaveAttribute("aria-selected", "true");

    await waitFor(() => {
      expect(screen.getByTestId("mock-svg")).toBeInTheDocument();
    });
  });

  it("allows switching to code tab and viewing raw code", async () => {
    render(<MermaidDiagram code="graph TD; A-->B;" />);

    const codeTab = screen.getByRole("tab", { name: /code/i });
    fireEvent.click(codeTab);

    expect(codeTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("graph TD; A-->B;")).toBeInTheDocument();
  });

  it("handles syntax error gracefully by falling back to code tab with warning", async () => {
    render(<MermaidDiagram code="INVALID GRAPH CODE" />);

    await waitFor(() => {
      expect(screen.getByText(/Syntax error in graph/i)).toBeInTheDocument();
      expect(screen.getByText("INVALID GRAPH CODE")).toBeInTheDocument();
    });
  });

  it("lets the reader enlarge a diagram and reset its size", async () => {
    render(<MermaidDiagram code="graph TD; A-->B;" />);
    await screen.findByTestId("mock-svg");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in diagram" }));
    expect(
      screen.getByRole("button", { name: "Reset diagram zoom" }),
    ).toHaveTextContent("125%");
    fireEvent.click(screen.getByRole("button", { name: "Reset diagram zoom" }));
    expect(
      screen.getByRole("button", { name: "Reset diagram zoom" }),
    ).toHaveTextContent("100%");
  });

  it("uses Orbit base theme, strict security, strips model init/style overrides for render, and preserves raw code", async () => {
    const rawCode = [
      '%%{init: {"securityLevel": "loose", "theme": "forest"}}%%',
      "flowchart TD",
      "  A[Start]:::status-completed --> B[Review]",
      "  classDef status-completed fill:#ff00ff,stroke:#000",
      "  style B fill:#00ff00",
    ].join("\n");

    render(<MermaidDiagram code={rawCode} />);
    await screen.findByTestId("mock-svg");

    expect(mermaid.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        startOnLoad: false,
        theme: "base",
        securityLevel: "strict",
        themeVariables: expect.objectContaining({
          fontFamily: expect.any(String),
          primaryColor: expect.any(String),
          primaryBorderColor: expect.any(String),
        }),
      }),
    );

    const renderedArg = vi.mocked(mermaid.render).mock.calls[0]?.[1];
    expect(renderedArg).not.toContain("%%{init:");
    expect(renderedArg).not.toContain("securityLevel");
    expect(renderedArg).not.toContain("#ff00ff");
    expect(renderedArg).not.toContain("style B");
    expect(renderedArg).toContain("A[Start]:::status-completed --> B[Review]");

    // Code tab retains original source byte-for-byte
    fireEvent.click(screen.getByRole("tab", { name: /code/i }));
    expect(
      screen.getByText(
        (_content, element) =>
          element?.tagName === "CODE" && element.textContent === rawCode,
      ),
    ).toBeInTheDocument();
  });

  it("bounds initial height for tall graphs and opens an accessible expanded viewer preserving controls and focus", async () => {
    const tallCode = "flowchart TD\n  %% TALL_GRAPH\n  A --> B";
    render(<MermaidDiagram code={tallCode} />);
    await screen.findByTestId("mock-svg");

    const canvas = screen.getByTestId("mermaid-diagram-canvas");
    expect(canvas.className).toMatch(/max-h-\[min\(420px,55dvh\)\]/);

    const expandBtn = screen.getByRole("button", { name: /expand diagram/i });
    expandBtn.focus();
    fireEvent.click(expandBtn);

    const dialog = await screen.findByRole("dialog", {
      name: /expanded diagram/i,
    });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    // Controls retained inside expanded viewer
    expect(dialog.querySelectorAll('[role="tab"]')).toHaveLength(2);

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(expandBtn);
  });
});
