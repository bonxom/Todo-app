import type { RouteObject } from "react-router-dom";
import type { StaffCapability } from "./api/capabilities";
import { AdminRoutePending, AdminSectionPending } from "./AdminFallbacks";

type AdminRouteHandle = { capability: StaffCapability };

const handle = (capability: StaffCapability): AdminRouteHandle => ({
  capability,
});

export const adminRoutes: RouteObject[] = [
  {
    path: "admin",
    HydrateFallback: AdminRoutePending,
    lazy: async () => {
      const module = await import("./AdminLayout");
      return { Component: module.AdminGuard };
    },
    children: [
      {
        index: true,
        handle: handle("overview.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./OverviewPage");
          return { Component: module.OverviewPage };
        },
      },
      {
        path: "users",
        handle: handle("accounts.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./UsersPage");
          return { Component: module.UsersPage };
        },
        children: [
          {
            path: ":id",
            handle: handle("accounts.read"),
            HydrateFallback: AdminSectionPending,
            lazy: async () => {
              const module = await import("./AccountDetail");
              return { Component: module.AccountDetail };
            },
          },
        ],
      },
      {
        path: "audit",
        handle: handle("audit.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./AuditPage");
          return { Component: module.AuditPage };
        },
      },
      {
        path: "usage",
        handle: handle("usage.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./UsagePage");
          return { Component: module.UsagePage };
        },
      },
      {
        path: "health",
        handle: handle("health.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./HealthPage");
          return { Component: module.HealthPage };
        },
      },
      {
        path: "announcements",
        handle: handle("announcements.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./AnnouncementsPage");
          return { Component: module.AnnouncementsPage };
        },
      },
      {
        path: "controls",
        handle: handle("controls.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./ControlsPage");
          return { Component: module.ControlsPage };
        },
      },
      {
        path: "system-skills",
        handle: handle("skills.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./SystemSkillsPage");
          return { Component: module.SystemSkillsPage };
        },
      },
      {
        path: "staff",
        handle: handle("staff.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./StaffPage");
          return { Component: module.StaffPage };
        },
      },
      {
        path: "staff/:id",
        handle: handle("staff.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./StaffPage");
          return { Component: module.StaffPage };
        },
      },
      {
        path: "support",
        handle: handle("support.read"),
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./SupportPage");
          return { Component: module.SupportPage };
        },
      },
    ],
  },
];
