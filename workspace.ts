import type { Viewport } from "@xyflow/react";
import type { SortingState, ColumnSizingState } from "@tanstack/react-table";
import type { Agent } from "./agentModel";
import type { TriggerKind } from "./triggers";

import {
  Box,
  GitFork,
  Layers2,
  PanelsTopLeft,
  ShieldCheck,
  Tags,
  Users,
  Zap,
} from "lucide-react";
export const sheetIcons = {
  Objects: Box,
  Relationships: GitFork,
  Actions: Zap,
  Views: PanelsTopLeft,
  Sections: Layers2,
  Roles: Users,
  Attributes: Tags,
  Access: ShieldCheck,
};
export type Sheet = keyof typeof sheetIcons;
export const sheets = Object.keys(sheetIcons) as Sheet[];
export type AgentPane =
  "overview" | "definition" | "permissions" | "delegation";
export function agentPath(id: string, pane: AgentPane = "overview") {
  return (
    "/agents/" +
    encodeURIComponent(id) +
    (pane === "overview" ? "" : "/" + pane)
  );
}
export type AgentDirectoryState = {
  query: string;
  stage: Agent["stage"] | "All";
  trigger: TriggerKind | "";
  sort: "newest" | "asc" | "desc";
};
export type SheetState = {
  query: string;
  grouped: boolean;
  closed: string[];
  hidden: string[];
  sorting: SortingState;
  sizing: ColumnSizingState;
  left: number;
  top: number;
};
export function rememberViewport(id: string, viewport: Viewport) {
  try {
    localStorage.setItem(
      "objectify.viewport." + id,
      JSON.stringify({ viewport, narrow: innerWidth < 680 }),
    );
  } catch {
    /* The viewport is optional, model saves use IndexedDB. */
  }
}
export function workspace(id?: string) {
  let viewport: Viewport | undefined;
  if (id) {
    try {
      const saved = JSON.parse(
        localStorage.getItem("objectify.viewport." + id) ?? "null",
      );
      const v = saved?.viewport;
      if (
        saved?.narrow === innerWidth < 680 &&
        v &&
        [v.x, v.y, v.zoom].every(Number.isFinite) &&
        v.zoom > 0
      )
        viewport = v;
    } catch {
      /* Fall back to fitting the diagram. */
    }
  }
  return {
    viewport,
    narrow: innerWidth < 680,
    scope: JSON.stringify(["", ""]),
    sheet: "Objects" as Sheet,
    agentDirectory: {
      query: "",
      stage: "All",
      trigger: "",
      sort: "newest",
    } as AgentDirectoryState,
    agentScroll: 0,
    role: "",
    pairedRole: "",
    rows: [] as string[],
    cardSections: new Map<string, Set<string>>(),
    relationshipList: false,
    accessMode: "Matrix" as "Matrix" | "Actions" | "Preview",
    permissionObject: undefined as string | undefined,
    sheets: new Map<Sheet, SheetState>(),
  };
}

export const objectColumns = {
  Name: 185,
  Definition: 284,
  Section: 140,
  "Related objects": 238,
  Actions: 190,
  Views: 190,
  Plural: 140,
  Aliases: 160,
  Color: 112,
  Notes: 220,
  "Access by": 222,
  "Access label": 135,
  Attributes:210,
  "Local names":210,
};
