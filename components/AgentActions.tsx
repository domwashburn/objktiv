import { useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Bot,
  Copy,
  Ellipsis,
  Network,
  Pencil,
  PenLine,
  Trash2,
} from "lucide-react";
import type { Context } from "../main";
import type { Agent } from "../agentModel";
import { Popup } from "./Cells";
import { Dialog } from "./Workspace";
import { agentNameError } from "./AgentCreate";
import s from "./Agents.module.scss";
import ui from "./ui.module.scss";

export function Stage({ agent }: { agent: Agent }) {
  return (
    <span className={s.stage} data-stage={agent.stage}>
      {agent.stage}
    </span>
  );
}

export function AgentIcon({ agent }: { agent: Agent }) {
  return (
    <span className={s.symbol} data-kind={agent.triggers[0]?.kind}>
      <Bot />
    </span>
  );
}

export function renameAgent(c: Context, agent: Agent) {
  c.ask({
    title: "Rename agent",
    label: "Agent name",
    value: agent.name,
    submit: "Save",
    validate: (name) => agentNameError(c.m.tables!.agents, name, agent.id),
    save: (name) => {
      if (name !== agent.name) c.saveAgent({ ...agent, name });
    },
  });
}

export function AgentActions({ c, agent }: { c: Context; agent: Agent }) {
  const [deleting, confirm] = useState(false);
  const t = c.m.tables!;
  const archived = agent.stage === "Archived";
  return (
    <>
      <Popup
        label={"Actions for " + agent.name}
        panelLabel="Agent actions"
        trigger={<Ellipsis />}
        triggerClass={s.more}
        width={204}
      >
        {(close) => (
          <div className={s.menu} onClick={close}>
            {!c.agentId && (
              <button onClick={() => c.showAgent(agent.id, "definition")}>
                <Pencil /> Edit agent
              </button>
            )}
            <button onClick={() => renameAgent(c, agent)}>
              <PenLine /> Rename agent
            </button>
            <button onClick={() => c.createAgent({ copy: agent })}>
              <Copy /> Duplicate agent
            </button>
            <button onClick={() => c.createAgent({ parent: agent.id })}>
              <Network /> Create subagent
            </button>
            <button
              onClick={() => {
                c.saveAgent({
                  ...agent,
                  stage: archived ? "Draft" : "Archived",
                });
                c.notify(
                  archived ? "Agent restored to drafts" : "Agent archived",
                );
              }}
            >
              {archived ? (
                <>
                  <ArchiveRestore /> Restore to draft
                </>
              ) : (
                <>
                  <Archive /> Archive agent
                </>
              )}
            </button>
            <button className={ui.danger} onClick={() => confirm(true)}>
              <Trash2 /> Delete agent
            </button>
          </div>
        )}
      </Popup>
      {deleting && (
        <Dialog
          title="Delete agent?"
          close={() => confirm(false)}
          className={s.remove}
        >
          <p>
            Remove <strong>{agent.name}</strong>, its permissions and its links
            to other agents?
          </p>
          {t.agents.some((a) => a.parent === agent.id) && (
            <p>Its subagents will stay in the model without a parent.</p>
          )}
          <footer>
            <button onClick={() => confirm(false)}>Cancel</button>
            <button
              className={s.destructive}
              onClick={() => {
                c.update({
                  ...c.m,
                  tables: {
                    ...t,
                    agents: t.agents.filter((a) => a.id !== agent.id),
                  },
                });
                c.notify("Agent deleted");
              }}
            >
              Delete agent
            </button>
          </footer>
        </Dialog>
      )}
    </>
  );
}
