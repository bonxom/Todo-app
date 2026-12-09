import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DateTimeInput from "../DateTimeInput";
import { setLanguage } from "../../i18n";

afterEach(async () => {
  await act(() => setLanguage("en"));
});

describe("DateTimeInput strict validationMode", () => {
  it("rejects impossible calendar dates like 02/31/2026 and retains invalid text across blur", async () => {
    await act(() => setLanguage("en"));
    const validity = vi.fn();
    const onChange = vi.fn();
    render(
      <DateTimeInput
        value="2026-02-28T09:00"
        onChange={onChange}
        validationMode="strict"
        onValidityChange={validity}
        aria-label="Due date"
      />,
    );

    const input = screen.getByLabelText("Due date");
    fireEvent.focus(input);
    fireEvent.change(input, {
      target: { value: "02/31/2026 09:00" },
    });
    fireEvent.blur(input);

    expect(validity).toHaveBeenLastCalledWith(false);
    expect(input).toHaveValue("02/31/2026 09:00");
    expect(onChange).not.toHaveBeenCalled();
    expect(input).not.toHaveAttribute("validationMode");
    expect(input).not.toHaveAttribute("onValidityChange");
  });

  it("rejects partial unfinished date text and recovers when corrected or cleared", async () => {
    await act(() => setLanguage("en"));
    const validity = vi.fn();
    const onChange = vi.fn();
    render(
      <DateTimeInput
        value="2026-02-28T09:00"
        onChange={onChange}
        validationMode="strict"
        onValidityChange={validity}
        aria-label="Due date"
      />,
    );

    const input = screen.getByLabelText("Due date");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "02/28/2026 0" } });
    fireEvent.blur(input);
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(input).toHaveValue("02/28/2026 0");
    expect(onChange).not.toHaveBeenCalled();

    // Correct to valid date
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "03/15/2026 14:30" } });
    expect(validity).toHaveBeenLastCalledWith(true);
    expect(onChange).toHaveBeenLastCalledWith("2026-03-15T14:30");

    // Clear to empty string
    fireEvent.change(input, { target: { value: "" } });
    expect(validity).toHaveBeenLastCalledWith(true);
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("preserves instant across EN/VI display switch without emitting unintended onChange", async () => {
    await act(() => setLanguage("en"));
    const onChange = vi.fn();
    const validity = vi.fn();
    render(
      <DateTimeInput
        value="2026-12-08T15:45"
        onChange={onChange}
        validationMode="strict"
        onValidityChange={validity}
        aria-label="Due date"
      />,
    );

    const input = screen.getByLabelText("Due date");
    expect(input).toHaveValue("12/08/2026 15:45");
    await act(() => setLanguage("vi"));
    expect(input).toHaveValue("08/12/2026 15:45");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("rejects nonexistent local DST spring-forward gap time when running in a DST timezone", async () => {
    // 2026-03-08 02:30 does not exist in America/New_York (clocks jump 02:00 -> 03:00)
    const probe = new Date(2026, 2, 8, 2, 30, 0, 0);
    if (probe.getHours() === 2) {
      // Non-DST host timezone: verify round-trip check still rejects impossible Feb 29 2025
      await act(() => setLanguage("en"));
      const validity = vi.fn();
      render(
        <DateTimeInput
          value="2025-02-28T09:00"
          onChange={vi.fn()}
          validationMode="strict"
          onValidityChange={validity}
          aria-label="Due date"
        />,
      );
      const input = screen.getByLabelText("Due date");
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: "02/29/2025 09:00" } });
      expect(validity).toHaveBeenLastCalledWith(false);
      return;
    }

    await act(() => setLanguage("en"));
    const validity = vi.fn();
    const onChange = vi.fn();
    render(
      <DateTimeInput
        value="2026-03-07T09:00"
        onChange={onChange}
        validationMode="strict"
        onValidityChange={validity}
        aria-label="Due date"
      />,
    );
    const input = screen.getByLabelText("Due date");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "03/08/2026 02:30" } });
    fireEvent.blur(input);
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveValue("03/08/2026 02:30");
  });
});
