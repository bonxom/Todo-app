import { MemoryRouter, Route, Routes } from "react-router-dom";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "@/shared/i18n";
import LandingPage from "@/features/landing/LandingPage";
import PrivacyPolicyPage from "../PrivacyPolicyPage";
import TermsOfServicePage from "../TermsOfServicePage";
import { legalRoutes } from "../routes";

beforeEach(async () => {
  localStorage.clear();
  await setLanguage("en");
});

afterEach(async () => {
  await setLanguage("en");
});

describe("Legal pages (/privacy and /terms)", () => {
  it("exports unguarded /privacy and /terms routes", () => {
    const paths = legalRoutes.map((route) => route.path).sort();
    expect(paths).toEqual(["/privacy", "/terms"]);
  });

  it("renders Privacy Policy with Orbit identity, Google Limited Use, and Microsoft read-only disclosures", () => {
    render(
      <MemoryRouter initialEntries={["/privacy"]}>
        <Routes>
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsOfServicePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: /privacy policy/i }),
    ).toBeVisible();
    expect(screen.getAllByText(/orbit-todo\.click/i).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/Google API Services User Data Policy/i).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/gmail\.readonly/)).toBeVisible();
    expect(screen.getByText(/Mail\.Read/)).toBeVisible();
    expect(screen.getByText(/AES-256-GCM/)).toBeVisible();

    const termsLinks = screen.getAllByRole("link", {
      name: /terms of service/i,
    });
    expect(
      termsLinks.some((link) => link.getAttribute("href") === "/terms"),
    ).toBe(true);
  });

  it("renders Terms of Service and switches cleanly between EN and VI", async () => {
    render(
      <MemoryRouter initialEntries={["/terms"]}>
        <Routes>
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsOfServicePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: /terms of service/i }),
    ).toBeVisible();
    expect(screen.getAllByText(/read-only/i).length).toBeGreaterThan(0);

    const privacyLinks = screen.getAllByRole("link", {
      name: /privacy policy/i,
    });
    expect(
      privacyLinks.some((link) => link.getAttribute("href") === "/privacy"),
    ).toBe(true);

    await act(async () => {
      await setLanguage("vi");
    });

    expect(
      screen.getByRole("heading", { level: 1, name: /điều khoản dịch vụ/i }),
    ).toBeVisible();
  });

  it("exposes Privacy Policy and Terms of Service links in the LandingPage footer", () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    const footer = screen.getByRole("contentinfo");
    const privacyLink = Array.from(footer.querySelectorAll("a")).find(
      (anchor) => anchor.getAttribute("href") === "/privacy",
    );
    const termsLink = Array.from(footer.querySelectorAll("a")).find(
      (anchor) => anchor.getAttribute("href") === "/terms",
    );
    expect(privacyLink).toBeDefined();
    expect(termsLink).toBeDefined();
  });
});
