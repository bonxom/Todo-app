import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DateTimeInput from "../DateTimeInput";
import { setLanguage } from "../../i18n";
import { useState } from "react";

afterEach(async () => {
  await setLanguage("en");
});

it("uses locale date order but keeps the datetime-local value unchanged", async () => {
  const onChange = vi.fn();
  render(
    <DateTimeInput
      aria-label="Deadline"
      value="2026-11-07T15:30"
      onChange={onChange}
    />,
  );
  const input = screen.getByLabelText("Deadline");
  expect(input).toHaveValue("11/07/2026 15:30");
  await act(() => setLanguage("vi"));
  expect(input).toHaveValue("07/11/2026 15:30");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "08/11/2026 15:30" } });
  expect(onChange).toHaveBeenLastCalledWith("2026-11-08T15:30");
  await act(() => setLanguage("en"));
  expect(input).toHaveValue("08/11/2026 15:30");
  fireEvent.change(input, { target: { value: "09/11/2026 15:30" } });
  expect(onChange).toHaveBeenLastCalledWith("2026-11-09T15:30");
});

it("keeps day-first input stable across languages when explicitly requested", async () => {
  const onChange = vi.fn();
  render(
    <DateTimeInput
      aria-label="Deadline"
      dateOrder="day-first"
      value="2026-11-07T15:30"
      onChange={onChange}
    />,
  );
  const input = screen.getByLabelText("Deadline");
  expect(input).toHaveValue("07/11/2026 15:30");
  fireEvent.focus(input);
  await act(() => setLanguage("vi"));
  fireEvent.change(input, { target: { value: "08/11/2026 15:30" } });
  expect(onChange).toHaveBeenLastCalledWith("2026-11-08T15:30");
});

it("opens the native picker and converts its selection to the displayed date order", () => {
  const onChange = vi.fn();
  function ControlledInput() {
    const [value, setValue] = useState("2026-11-07T15:30");
    return (
      <DateTimeInput
        aria-label="Deadline"
        dateOrder="day-first"
        pickerLabel="Choose deadline"
        value={value}
        validationMode="strict"
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
    );
  }
  const { container } = render(<ControlledInput />);
  const input = screen.getByLabelText("Deadline");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "unfinished" } });
  fireEvent.blur(input);
  const picker = container.querySelector('input[type="datetime-local"]');
  const showPicker = vi.fn();
  picker.showPicker = showPicker;
  fireEvent.click(screen.getByRole("button", { name: "Choose deadline" }));
  expect(showPicker).toHaveBeenCalledOnce();
  fireEvent.change(picker, { target: { value: "2026-11-09T16:00" } });
  expect(onChange).toHaveBeenLastCalledWith("2026-11-09T16:00");
  expect(input).toHaveValue("09/11/2026 16:00");
  expect(input).not.toHaveAttribute("aria-invalid");
});
