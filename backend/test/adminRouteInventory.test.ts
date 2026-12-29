import type { Router } from "express";
import { describe, expect, it } from "vitest";
import { adminRouter } from "../src/modules/admin/admin.routes.js";
import { ADMIN_ROUTE_MATRIX } from "../src/modules/admin/staffAccess.js";
import { adminAnnouncementRouter } from "../src/modules/admin/announcement.routes.js";
import { controlsRouter } from "../src/modules/admin/controls.routes.js";
import { healthRouter } from "../src/modules/admin/health.routes.js";
import { quotaRouter } from "../src/modules/admin/quota.routes.js";
import { staffRouter } from "../src/modules/admin/staff.routes.js";
import { supportStaffRouter } from "../src/modules/admin/support.routes.js";
import { systemSkillsRouter } from "../src/modules/admin/systemSkills.routes.js";
import { usageRouter } from "../src/modules/admin/usage.routes.js";

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: unknown;
  matchers?: unknown;
}

/**
 * Sub-routers are mounted by identity. A newly mounted router that is not
 * listed here has no known prefix and therefore contributes "/" routes that
 * cannot match the matrix, failing the inventory until explicitly registered.
 */
const MOUNTED_ROUTERS: ReadonlyArray<readonly [string, Router]> = [
  ["/usage", usageRouter],
  ["/quota", quotaRouter],
  ["/health", healthRouter],
  ["/announcements", adminAnnouncementRouter],
  ["/controls", controlsRouter],
  ["/system-skills", systemSkillsRouter],
  ["/staff", staffRouter],
  ["/support", supportStaffRouter],
];

const stackOf = (value: unknown): Layer[] | null => {
  if (
    (typeof value !== "object" && typeof value !== "function") ||
    value === null
  ) {
    return null;
  }
  const stack: unknown = Reflect.get(value, "stack");
  if (!Array.isArray(stack)) return null;
  const layers: Layer[] = stack;
  return layers;
};

const mountPrefixFor = (handle: unknown): string => {
  const found = MOUNTED_ROUTERS.find(([, router]) => router === handle);
  return found ? found[0] : "";
};

const templateToRegExp = (template: string): RegExp => {
  const parts = template
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) =>
      segment.startsWith(":")
        ? "[^/]+"
        : segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    );
  return new RegExp(`^/${parts.join("/")}$`, "i");
};

interface RegisteredEndpoint {
  method: string;
  path: string;
}

const pushRoute = (
  route: { path: string; methods: Record<string, boolean> },
  prefix: string,
  out: RegisteredEndpoint[],
): void => {
  const routePath = route.path.startsWith("/") ? route.path : `/${route.path}`;
  const fullPath = `${prefix}${routePath}`.replace(/\/+$/, "") || "/";
  for (const method of Object.keys(route.methods)) {
    if (method === "_all") continue;
    out.push({ method: method.toUpperCase(), path: fullPath });
  }
};

const collectEndpoints = (
  router: Router,
  prefix: string,
  out: RegisteredEndpoint[],
): void => {
  const stack = stackOf(router);
  if (!stack) return;
  for (const layer of stack) {
    if (layer.route) {
      pushRoute(layer.route, prefix, out);
      continue;
    }
    const nested = stackOf(layer.handle);
    if (nested) {
      const child = layer.handle as Router;
      collectEndpoints(child, `${prefix}${mountPrefixFor(child)}`, out);
    }
  }
};

describe("admin route inventory", () => {
  it("declares a capability for every registered admin endpoint", () => {
    const endpoints: RegisteredEndpoint[] = [];
    collectEndpoints(adminRouter, "", endpoints);
    expect(endpoints.length).toBeGreaterThan(0);

    const declared = ADMIN_ROUTE_MATRIX.map((entry) => ({
      method: entry.method,
      pattern: templateToRegExp(entry.path),
    }));

    const undeclared = endpoints.filter(
      (endpoint) =>
        !declared.some(
          (entry) =>
            entry.method === endpoint.method &&
            entry.pattern.test(endpoint.path),
        ),
    );
    expect(undeclared).toEqual([]);
  });

  it("declares every matrix entry once and only /capabilities is capability-free", () => {
    const seen = new Set<string>();
    for (const entry of ADMIN_ROUTE_MATRIX) {
      const key = `${entry.method} ${entry.path}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      if (entry.capability === null) {
        expect(entry.method).toBe("GET");
        expect(entry.path).toBe("/capabilities");
      }
    }
  });
});
