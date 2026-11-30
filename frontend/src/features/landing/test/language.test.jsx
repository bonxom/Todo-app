import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { setLanguage } from "@/shared/i18n";
import OceanInteractiveSandbox from "../components/OceanInteractiveSandbox";

afterEach(async () => {
  await setLanguage("en");
});

it("preserves user sandbox draft and added tasks while translating EN to VI", async () => {
  await setLanguage("en");
  render(<OceanInteractiveSandbox />);

  const input = screen.getByRole("textbox", { name: "New sandbox task" });
  fireEvent.change(input, { target: { value: "My own ocean task" } });

  await act(async () => {
    await setLanguage("vi");
  });

  const viInput = screen.getByRole("textbox", {
    name: "Công việc dùng thử mới",
  });
  expect(viInput).toHaveValue("My own ocean task");
  fireEvent.submit(viInput.closest("form"));
  expect(screen.getByText("My own ocean task")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Cần làm" }));
  expect(screen.getByText("My own ocean task")).toBeVisible();
});
