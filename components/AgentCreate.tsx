import { useState } from "react";
import {
  Bot,
  ClipboardCheck,
  FileSearch,
  Network,
  ShieldCheck,
} from "lucide-react";
import type { Context } from "../main";
import { newAgent, type Agent } from "../agentModel";
import { newTrigger, type Trigger } from "../triggers";
import { Dialog } from "./Workspace";
import s from "./AgentCreate.module.scss";
import ui from "./ui.module.scss";

export const starters = {
  blank: {
    icon: Bot,
    label: "Blank",
    name: "",
    purpose: "",
    hint: "Choose the instructions, scope and triggers in the editor.",
    definition: () => ({}),
  },
  research: {
    icon: FileSearch,
    label: "Research",
    name: "Research assistant",
    purpose: "Answer questions using records in the model.",
    hint: "Includes a chat trigger and instructions for citing sources.",
    definition: () => ({
      triggers: [newTrigger("chat")],
      instructions:
        "Summarize the relevant records and cite each source. Point out missing or conflicting information.",
      guardrails:
        "Keep records unchanged. Ask for clarification if the question is ambiguous.",
    }),
  },
  review: {
    icon: ClipboardCheck,
    label: "Review",
    name: "Review assistant",
    purpose: "Check submitted work and suggest corrections.",
    hint: "Includes a workflow trigger and instructions for reviewing submissions.",
    definition: () => ({
      triggers: [
        {
          ...newTrigger("workflow"),
          kind: "workflow",
          workflow: "Record review",
          detail: "When a record is submitted",
        } satisfies Trigger,
      ],
      instructions:
        "Check for incomplete fields and inconsistencies. Draft a comment with specific corrections.",
      guardrails:
        "Get approval before posting feedback. Leave final decisions to the reviewer.",
    }),
  },
};

export type Starter = keyof typeof starters;
export const starterKeys = Object.keys(starters) as Starter[];
export type AgentRequest = { starter?: Starter; parent?: string; copy?: Agent };

export function agentNameError(agents: Agent[], name: string, except?: string) {
  return agents.some(
    (a) =>
      a.id !== except && a.name.toLowerCase() === name.trim().toLowerCase(),
  )
    ? "An agent with this name already exists."
    : undefined;
}

function suggest(agents: Agent[], base: string) {
  let name = base;
  for (let n = 2; agentNameError(agents, name); n++) name = base + " " + n;
  return name;
}

export function AgentCreate({
  c,
  request,
}: {
  c: Context;
  request: AgentRequest;
}) {
  const { agents } = c.m.tables!;
  const { copy } = request;
  const parent = agents.find((a) => a.id === request.parent);
  const [key, choose] = useState<Starter>(request.starter ?? "blank");
  const template = starters[key];
  // Keep what the author typed when they try a different starting point.
  const [customName, rename] = useState<string>();
  const [customPurpose, describe] = useState<string>();
  const name =
    customName ?? suggest(agents, copy ? copy.name + " copy" : template.name);
  const purpose = customPurpose ?? copy?.purpose ?? template.purpose;
  const error = agentNameError(agents, name);
  const close = () => c.requestAgent(undefined);
  const title = copy
    ? "Duplicate agent"
    : parent
      ? "New subagent"
      : "New agent";
  return (
    <Dialog title={title} close={close} className={s.create}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || error) return;
          const agent = newAgent({
            ...(copy ?? { ...template.definition(), parent: parent?.id ?? "" }),
            name: name.trim(),
            purpose: purpose.trim(),
          });
          c.saveAgent(agent);
          close();
          c.showAgent(agent.id, "definition");
        }}
      >
        {parent && (
          <div className={s.parent}>
            <Network /> Parent agent <strong>{parent.name}</strong>
          </div>
        )}
        {copy ? (
          <p>
            The new draft will copy the definition, permissions and delegation
            settings from <strong>{copy.name}</strong>.
          </p>
        ) : (
          <div>
            <div
              role="group"
              aria-label="Starting point"
              className={s.templates}
            >
              {starterKeys.map((id) => {
                const { icon: Icon, label } = starters[id];
                return (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={key === id}
                    onClick={() => choose(id)}
                  >
                    <Icon />
                    {label}
                  </button>
                );
              })}
            </div>
            <p aria-live="polite">{template.hint}</p>
          </div>
        )}
        <label>
          Agent name
          <input
            required
            aria-label="Agent name"
            placeholder="e.g. File reviewer"
            autoComplete="off"
            aria-invalid={!!error}
            aria-describedby={error ? "agent-name-error" : undefined}
            value={name}
            onFocus={(e) => e.target.select()}
            onChange={(e) => rename(e.target.value)}
          />
          {error && (
            <small id="agent-name-error" role="alert">
              {error}
            </small>
          )}
        </label>
        <label>
          Purpose{" "}
          <textarea
            aria-label="Purpose"
            placeholder="What should this agent do?"
            rows={3}
            value={purpose}
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        {!copy && (
          <div className={s.note}>
            <ShieldCheck /> Starts as a draft with no callers or object
            permissions.
          </div>
        )}
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className={ui.primary} disabled={!!error || !name.trim()}>
            Create agent
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
