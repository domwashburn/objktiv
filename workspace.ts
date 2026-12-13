import type { Viewport } from "@xyflow/react";
import type { SortingState, ColumnSizingState } from "@tanstack/react-table";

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
export function workspace() {
  return {
    viewport: undefined as Viewport | undefined,
    narrow: innerWidth < 680,
    scope: JSON.stringify(["", ""]),
    sheet: "Objects" as Sheet,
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
};
