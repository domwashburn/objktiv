import { useState } from "react";
import {
  CalendarClock,
  Eye,
  MessageSquare,
  Pencil,
  Plus,
  Workflow,
  Zap,
} from "lucide-react";
import type { Obj } from "../model";
import { resolveScope } from "../agentScope";
import {
  days,
  events,
  frequencies,
  newTrigger,
  triggerNames,
  type Trigger,
  type TriggerKind,
} from "../triggers";
import { Dialog } from "./Workspace";
import type { EditorProps } from "./AgentFields";
import s from "./Agents.module.scss";
import ui from "./ui.module.scss";

export const triggerTypes = [
  {
    kind: "chat",
    icon: MessageSquare,
    hint: "A person asks the agent for help.",
  },
  { kind: "workflow", icon: Workflow, hint: "A defined step calls the agent." },
  { kind: "schedule", icon: CalendarClock, hint: "Run at a recurring time." },
  { kind: "observe", icon: Eye, hint: "Watch a model object for changes." },
  { kind: "custom", icon: Zap, hint: "Describe another event or integration." },
] as const;

export function triggerSummary(trigger: Trigger, objects: Obj[]) {
  switch (trigger.kind) {
    case "chat":
      return trigger.detail || "When someone asks in chat";
    case "workflow":
      return [trigger.workflow, trigger.detail].filter(Boolean).join(" · ");
    case "schedule": {
      const { frequency, time, zone, day, detail } = trigger;
      if (frequency === "Custom") return detail + " · " + zone;
      return (
        (frequency === "Weekly" ? "Every " + day : frequency) +
        " at " +
        time +
        " · " +
        zone
      );
    }
    case "observe": {
      const object = objects.find((o) => o.id === trigger.object);
      if (!object) return "Object removed · choose a new object";
      return [object.name, trigger.event, trigger.detail]
        .filter(Boolean)
        .join(" · ");
    }
    case "custom":
      return trigger.detail;
  }
}

function TriggerDialog({
  initial,
  objects,
  close,
  save,
  remove,
}: {
  initial: Trigger;
  objects: Obj[];
  close: () => void;
  save: (trigger: Trigger) => void;
  remove?: () => void;
}) {
  const [draft, set] = useState(initial);
  const customSchedule =
    draft.kind === "schedule" && draft.frequency === "Custom";
  const detail = {
    chat: ["Chat entry point", "In the project chat when mentioned"],
    workflow: [
      "Workflow step or condition",
      "After the order passes validation",
    ],
    observe: ["Filter (optional)", "Only when the status changes to Ready"],
    schedule: ["Schedule", "First business day of each month at 09:00"],
    custom: ["Trigger description", "When an external service sends a webhook"],
  }[draft.kind];
  const missing =
    (draft.kind === "workflow" && !draft.workflow.trim()) ||
    (draft.kind === "observe" && !objects.some((o) => o.id === draft.object)) ||
    ((draft.kind === "custom" || customSchedule) && !draft.detail.trim());
  return (
    <Dialog
      title={remove ? "Edit trigger" : "Add trigger"}
      close={close}
      className={s.triggerDialog}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (missing) return;
          save({ ...draft, detail: draft.detail.trim() });
          close();
        }}
      >
        <label>
          Trigger type
          <select
            aria-label="Trigger type"
            value={draft.kind}
            onChange={(e) =>
              set(newTrigger(e.target.value as TriggerKind, initial.id))
            }
          >
            {triggerTypes.map(({ kind }) => (
              <option key={kind} value={kind}>
                {triggerNames[kind]}
              </option>
            ))}
          </select>
        </label>
        {draft.kind === "workflow" && (
          <label>
            Workflow name
            <input
              required
              placeholder="Order fulfillment"
              value={draft.workflow}
              onChange={(e) => set({ ...draft, workflow: e.target.value })}
            />
          </label>
        )}
        {draft.kind === "observe" && (
          <>
            <label>
              Observed object
              <select
                aria-label="Observed object"
                required
                value={
                  objects.some((o) => o.id === draft.object) ? draft.object : ""
                }
                onChange={(e) => set({ ...draft, object: e.target.value })}
              >
                <option value="">
                  {objects.length
                    ? "Choose an object"
                    : "Choose a scope with objects first"}
                </option>
                {objects.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.section && " · " + o.section}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Change
              <select
                aria-label="Change"
                value={draft.event}
                onChange={(e) =>
                  set({ ...draft, event: e.target.value as typeof draft.event })
                }
              >
                {events.map((event) => (
                  <option key={event}>{event}</option>
                ))}
              </select>
            </label>
            <small>
              Observation is passive. Set permissions separately to read or
              change the record.
            </small>
          </>
        )}
        {draft.kind === "schedule" && (
          <>
            <label>
              Repeat
              <select
                aria-label="Repeat"
                value={draft.frequency}
                onChange={(e) =>
                  set({
                    ...draft,
                    frequency: e.target.value as typeof draft.frequency,
                  })
                }
              >
                {frequencies.map((frequency) => (
                  <option key={frequency}>{frequency}</option>
                ))}
              </select>
            </label>
            {draft.frequency === "Weekly" && (
              <label>
                Day of week
                <select
                  aria-label="Day of week"
                  value={draft.day}
                  onChange={(e) =>
                    set({ ...draft, day: e.target.value as typeof draft.day })
                  }
                >
                  {days.map((day) => (
                    <option key={day}>{day}</option>
                  ))}
                </select>
              </label>
            )}
            {!customSchedule && (
              <label>
                Time
                <input
                  type="time"
                  required
                  value={draft.time}
                  onChange={(e) => set({ ...draft, time: e.target.value })}
                />
              </label>
            )}
            <label>
              Time zone
              <select
                aria-label="Time zone"
                value={draft.zone}
                onChange={(e) => set({ ...draft, zone: e.target.value })}
              >
                {[
                  ...new Set([
                    draft.zone,
                    "UTC",
                    ...Intl.supportedValuesOf("timeZone"),
                  ]),
                ].map((zone) => (
                  <option key={zone}>{zone}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {(draft.kind !== "schedule" || customSchedule) && (
          <label>
            {detail[0]}
            <input
              value={draft.detail}
              placeholder={detail[1]}
              onChange={(e) => set({ ...draft, detail: e.target.value })}
            />
          </label>
        )}
        <footer>
          {remove && (
            <button
              type="button"
              className={ui.danger}
              onClick={() => {
                remove();
                close();
              }}
            >
              Remove
            </button>
          )}
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className={ui.primary} disabled={missing}>
            {remove ? "Save trigger" : "Add trigger"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function AgentTriggers({
  c,
  agent,
  edit,
  chooseCallers,
}: EditorProps & { chooseCallers: () => void }) {
  const [editing, choose] = useState<Trigger>();
  const { triggers } = agent;
  const scope = resolveScope(c.m, agent.scope);
  const existing = triggers.some((t) => t.id === editing?.id);
  const needsUsers =
    triggers.some((t) => t.kind === "chat") &&
    (agent.users === "none" ||
      (agent.users === "roles" && !agent.callers.length));
  return (
    <section className={s.card} aria-label="Triggers">
      <div>
        <div className={s.line}>
          <h2>
            <Zap /> Triggers
          </h2>
          <button
            id="triggers"
            className={s.link}
            onClick={() => choose(newTrigger("chat"))}
          >
            <Plus /> Add trigger
          </button>
        </div>
        <p>Each trigger can start this agent independently.</p>
      </div>
      <div className={s.options}>
        {triggers.map((trigger) => {
          const Icon = triggerTypes.find((t) => t.kind === trigger.kind)!.icon;
          const inactive =
            trigger.kind === "observe" &&
            !scope.objects.some((o) => o.id === trigger.object);
          return (
            <button key={trigger.id} onClick={() => choose(trigger)}>
              <Icon />
              <span>
                <strong>{triggerNames[trigger.kind]}</strong>
                <small className={inactive ? s.warning : undefined}>
                  {triggerSummary(trigger, c.m.objects)}
                  {inactive &&
                    trigger.kind === "observe" &&
                    trigger.object &&
                    " · Outside scope"}
                </small>
              </span>
              <Pencil />
            </button>
          );
        })}
        {!triggers.length &&
          triggerTypes.map(({ kind, icon: Icon, hint }) => (
            <button key={kind} onClick={() => choose(newTrigger(kind))}>
              <Icon />
              <span>
                <strong>{triggerNames[kind]}</strong>
                <small>{hint}</small>
              </span>
              <Plus />
            </button>
          ))}
      </div>
      {needsUsers && (
        <div>
          <p className={s.warning}>
            No users can start this agent in chat yet.
          </p>
          <button className={s.link} onClick={chooseCallers}>
            Choose users in Permissions
          </button>
        </div>
      )}
      {editing && (
        <TriggerDialog
          initial={editing}
          objects={scope.objects}
          close={() => choose(undefined)}
          save={(next) =>
            edit({
              triggers: existing
                ? triggers.map((t) => (t.id === next.id ? next : t))
                : [...triggers, next],
            })
          }
          remove={
            existing
              ? () =>
                  edit({
                    triggers: triggers.filter((t) => t.id !== editing.id),
                  })
              : undefined
          }
        />
      )}
    </section>
  );
}
