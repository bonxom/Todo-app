import type { RouteObject } from "react-router-dom";
import ErrorPage from "../errors/ErrorPage";

export const legalRoutes: RouteObject[] = [
  {
    path: "/privacy",
    errorElement: <ErrorPage code="500" />,
    lazy: async () => {
      const Component = (await import("./PrivacyPolicyPage")).default;
      return { Component };
    },
  },
  {
    path: "/terms",
    errorElement: <ErrorPage code="500" />,
    lazy: async () => {
      const Component = (await import("./TermsOfServicePage")).default;
      return { Component };
    },
  },
];
