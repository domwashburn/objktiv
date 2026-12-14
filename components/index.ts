import { lazy } from "react";
export const Agents = lazy(() => import("./Agents"));
export const Diagram = lazy(() =>
  import("./Diagram").then(({ Diagram }) => ({ default: Diagram })),
);
export const PathView = lazy(() => import("./PathView"));
export const Table = lazy(() =>
  import("./Table").then(({ Table }) => ({ default: Table })),
);
export * from "./Editors";
export * from "./Sidebar";
