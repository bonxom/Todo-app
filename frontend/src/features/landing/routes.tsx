import type { RouteObject } from "react-router-dom";

export const landingRoutes: RouteObject[] = [
  {
    path: "",
    lazy: async () => {
      const Component = (await import("./LandingPage")).default;
      return { Component };
    },
  },
  {
    path: "v1",
    lazy: async () => {
      const Component = (await import("./LandingV1Page")).default;
      return { Component };
    },
  },
];
