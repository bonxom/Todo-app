import MockAdapter from "axios-mock-adapter";
import axiosInstance from "@/shared/services/httpClient";

export const STAFF_CAPABILITIES = [
  "overview.read",
  "accounts.read",
  "accounts.manage",
  "audit.read",
  "usage.read",
  "quotas.read",
  "quotas.manage",
  "health.read",
  "announcements.read",
  "announcements.manage",
  "controls.read",
  "controls.manage",
  "skills.read",
  "skills.manage",
  "staff.read",
  "staff.manage",
  "accounts.readPlans",
  "accounts.managePlans",
  "support.read",
] as const;

export type StaffCapability = (typeof STAFF_CAPABILITIES)[number];

export const CAPABILITIES_PATH = "/api/admin/capabilities";

/**
 * Registers the capability response on an explicit allow-list for a mocked
 * authenticated actor. Callers must pass the exact capabilities their test
 * actor is intended to hold; no default or fallback grant exists.
 */
export function mockCapabilities(
  mock: MockAdapter,
  capabilities: readonly StaffCapability[],
  recovery = false,
) {
  return mock.onGet(CAPABILITIES_PATH).reply(200, {
    capabilities: [...capabilities],
    recovery,
  });
}

export interface CapabilityFixture {
  mock: MockAdapter;
  setCapabilities: (
    capabilities: readonly StaffCapability[],
    recovery?: boolean,
  ) => void;
  restore: () => void;
}

/**
 * Standalone HTTP capability fixture for unit tests that render pages without
 * an existing MockAdapter. Tests choose the allow-list explicitly per file.
 */
export function installCapabilities(
  capabilities: readonly StaffCapability[],
  recovery = false,
): CapabilityFixture {
  const mock = new MockAdapter(axiosInstance);
  let currentCapabilities = [...capabilities];
  let currentRecovery = recovery;

  mock.onGet(CAPABILITIES_PATH).reply(() => [
    200,
    {
      capabilities: [...currentCapabilities],
      recovery: currentRecovery,
    },
  ]);

  return {
    mock,
    setCapabilities(next, nextRecovery = false) {
      currentCapabilities = [...next];
      currentRecovery = nextRecovery;
    },
    restore() {
      mock.restore();
    },
  };
}

export const ALL_STAFF_CAPABILITIES: readonly StaffCapability[] =
  STAFF_CAPABILITIES;
