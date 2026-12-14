import { uid } from "./model";

export const triggerNames = {
  chat: "Chat",
  workflow: "Deterministic workflow",
  schedule: "Schedule",
  observe: "Observe changes",
  custom: "Other",
};
export type TriggerKind = keyof typeof triggerNames;
export const events = ["Any change", "Created", "Updated", "Deleted"] as const;
export const frequencies = ["Daily", "Weekdays", "Weekly", "Custom"] as const;
export const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;
export type Trigger = {
  id: string;
  detail: string;
} & (
  | { kind: "chat" | "custom" }
  | { kind: "workflow"; workflow: string }
  | { kind: "observe"; object: string; event: (typeof events)[number] }
  | {
      kind: "schedule";
      frequency: (typeof frequencies)[number];
      day: (typeof days)[number];
      time: string;
      zone: string;
    }
);

export function newTrigger(kind: TriggerKind, id: string = uid()): Trigger {
  const base = { id, detail: "" };
  switch (kind) {
    case "workflow":
      return { ...base, kind, workflow: "" };
    case "observe":
      return { ...base, kind, object: "", event: "Any change" };
    case "schedule":
      return {
        ...base,
        kind,
        frequency: "Daily",
        day: "Monday",
        time: "09:00",
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      };
    default:
      return { ...base, kind };
  }
}

export function normalizeTriggers(
  triggers: Trigger[],
  objects: Set<string>,
): Trigger[] {
  if (!Array.isArray(triggers)) return [];
  const seen = new Set<string>();
  return triggers.flatMap<Trigger>((t) => {
    if (
      !t ||
      !Object.hasOwn(triggerNames, t.kind) ||
      !t.id ||
      typeof t.id !== "string" ||
      seen.has(t.id) ||
      typeof t.detail !== "string"
    )
      return [];
    seen.add(t.id);
    if (t.kind === "observe") {
      // Keep the condition repairable. A missing target never means all objects.
      if (!events.includes(t.event)) return [];
      return [{ ...t, object: objects.has(t.object) ? t.object : "" }];
    }
    if (
      t.kind === "schedule" &&
      (!frequencies.includes(t.frequency) ||
        !days.includes(t.day) ||
        typeof t.time !== "string" ||
        typeof t.zone !== "string")
    )
      return [];
    if (t.kind === "workflow" && typeof t.workflow !== "string") return [];
    return [t];
  });
}
