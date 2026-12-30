import { afterEach, expect, it } from "vitest";
import {
  clearStoredAuth,
  persistAuthSession,
  readAuthSnapshot,
  updateStoredTokens,
} from "../authStorage";
afterEach(clearStoredAuth);
it("keeps unchecked logins and refreshed tokens in this tab only", () => {
  persistAuthSession({ token: "prior" }, true);
  persistAuthSession({ token: "temporary", refreshToken: "refresh" }, false);
  updateStoredTokens({ accessToken: "rotated", refreshToken: "next" });
  expect(localStorage.getItem("token")).toBeNull();
  expect(localStorage.getItem("refreshToken")).toBeNull();
  expect(readAuthSnapshot().token).toBe("rotated");
  sessionStorage.clear();
  expect(readAuthSnapshot().token).toBeNull();
});
it("remembers an opted-in login and clears it on logout", () => {
  persistAuthSession({ token: "saved" }, true);
  sessionStorage.clear();
  expect(readAuthSnapshot().token).toBe("saved");
  clearStoredAuth();
  expect(readAuthSnapshot().token).toBeNull();
});
