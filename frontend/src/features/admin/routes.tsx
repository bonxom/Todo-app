import type { RouteObject } from "react-router-dom";
import { AdminRoutePending, AdminSectionPending } from "./AdminFallbacks";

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
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./OverviewPage");
          return { Component: module.OverviewPage };
        },
      },
      {
        path: "users",
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./UsersPage");
          return { Component: module.UsersPage };
        },
        children: [
          {
            path: ":id",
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
        HydrateFallback: AdminSectionPending,
        lazy: async () => {
          const module = await import("./AuditPage");
          return { Component: module.AuditPage };
        },
      },
    ],
  },
];
