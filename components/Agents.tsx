import { useLayoutEffect, useRef } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  FileText,
  LayoutDashboard,
  Network,
  Pencil,
  ShieldCheck,
} from "lucide-react";
import type { Context } from "../main";
import { stages, type Agent } from "../agentModel";
import { agentPath, type AgentPane } from "../workspace";
import { AgentPermissions } from "./AgentPermissions";
import { AgentOverview } from "./AgentOverview";
import { AgentTriggers } from "./AgentTriggers";
import { Scope } from "./AgentScope";
import { Delegation } from "./Delegation";
import { Definition, Invokers, Approvals } from "./AgentFields";
import { AgentDirectory } from "./AgentDirectory";
import { AgentActions, AgentIcon, Stage, renameAgent } from "./AgentActions";
import { AgentNavigation, ShowNavigation } from "./AgentNavigation";
import s from "./Agents.module.scss";

const panes = [
  { id: "overview", name: "Overview", icon: LayoutDashboard },
  { id: "definition", name: "Definition & triggers", icon: FileText },
  { id: "permissions", name: "Permissions", icon: ShieldCheck },
  { id: "delegation", name: "Delegation", icon: Network },
] as const;

function AgentDetail({ c, agent }: { c: Context; agent: Agent }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const tabs = useRef<HTMLDivElement>(null);
  const active = panes.find((p) => p.id === c.agentPane) ?? panes[0];
  const editing = active.id !== "overview";
  const previous = useRef(active);
  useLayoutEffect(() => {
    if (previous.current !== active) {
      tabs.current
        ?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
        ?.focus({ preventScroll: true });
      previous.current = active;
    }
  }, [active]);
  function goTo(next: AgentPane, section?: "scope" | "triggers" | "access") {
    // Keep one history entry for the edit session. Done returns to its source overview.
    if (active.id === next) return;
    if (next === "overview" && state?.fromOverview) navigate(-1);
    else
      navigate(agentPath(agent.id, next) + (section ? "#" + section : ""), {
        replace: editing,
        state: { fromOverview: !editing || !!state?.fromOverview },
      });
  }
  function edit(patch: Partial<Agent>, continuing = false) {
    c.saveAgent({ ...agent, ...patch }, continuing);
  }
  const props = { c, agent, edit };
  return (
    <div className={s.editor}>
      <header className={s.heading} data-editing={editing}>
        <div className={s.trail}>
          <ShowNavigation c={c} />
          <Link to="/agents">
            <ArrowLeft /> All agents
          </Link>
          {editing && (
            <span title="Changes save automatically on this device">
              {c.side && c.status === "Saved locally"
                ? "Changes save automatically"
                : c.status}
            </span>
          )}
        </div>
        <div className={s.identity}>
          <AgentIcon agent={agent} />
          <h1>{agent.name}</h1>
          {editing ? (
            <button title="Rename agent" onClick={() => renameAgent(c, agent)}>
              <Pencil />
            </button>
          ) : (
            <Stage agent={agent} />
          )}
        </div>
        <div className={s.tools}>
          {editing && (
            <select
              aria-label="Agent status"
              value={agent.stage}
              onChange={(e) =>
                edit({ stage: e.target.value as Agent["stage"] })
              }
            >
              {stages.map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          )}
          <button
            className={s.edit}
            onClick={() => goTo(editing ? "overview" : "definition")}
          >
            {editing ? (
              <>
                <Check /> Done
              </>
            ) : (
              <>
                <Pencil /> Edit agent
              </>
            )}
          </button>
          <AgentActions c={c} agent={agent} />
        </div>
      </header>
      <div
        role="tablist"
        aria-label="Agent settings"
        ref={tabs}
        className={s.panes}
      >
        {panes.map(({ id, name, icon: Icon }, i) => (
          <button
            key={id}
            role="tab"
            id={"agent-tab-" + id}
            aria-label={name}
            aria-controls="agent-panel"
            aria-selected={id === active.id}
            tabIndex={id === active.id ? 0 : -1}
            onClick={() => goTo(id)}
            onKeyDown={(e) => {
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? panes.length - 1
                    : e.key === "ArrowRight"
                      ? (i + 1) % panes.length
                      : e.key === "ArrowLeft"
                        ? (i - 1 + panes.length) % panes.length
                        : -1;
              if (next < 0) return;
              e.preventDefault();
              goTo(panes[next].id);
            }}
          >
            <Icon />
            {id === "definition" ? (
              <span>
                Definition<span className={s.long}> &amp; triggers</span>
              </span>
            ) : (
              name
            )}
          </button>
        ))}
      </div>
      <div
        className={editing ? s.columns : undefined}
        role="tabpanel"
        id="agent-panel"
        aria-labelledby={"agent-tab-" + active.id}
      >
        {active.id === "overview" && (
          <AgentOverview c={c} agent={agent} go={goTo} />
        )}
        {active.id === "definition" && (
          <>
            <Definition {...props} />
            <div className={s.profile}>
              <Scope {...props} />
              <AgentTriggers
                {...props}
                chooseCallers={() => goTo("permissions")}
              />
            </div>
          </>
        )}
        {active.id === "permissions" && (
          <>
            <div className={s.profile}>
              <Invokers {...props} />
              <Approvals {...props} />
            </div>
            <AgentPermissions {...props} />
          </>
        )}
        {active.id === "delegation" && <Delegation {...props} />}
      </div>
      <p className={s.note}>
        Agent definitions describe your design. Objectify doesn’t run agents or
        enforce access.
      </p>
    </div>
  );
}

export default function Agents(c: Context) {
  const agent = c.m.tables!.agents.find((a) => a.id === c.agentId);
  const { hash } = useLocation();
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!page.current) return;
    page.current.scrollTop = agent ? 0 : c.session.agentScroll;
    if (hash && agent) {
      const target = document.getElementById(hash.slice(1));
      if (!target || !page.current.contains(target)) return;
      target.focus({ preventScroll: true });
      const section = target.closest("section") ?? target;
      if (
        section.getBoundingClientRect().bottom >
        page.current.getBoundingClientRect().bottom
      )
        section.scrollIntoView({ block: "start" });
    }
  }, [c.agentId, c.agentPane, hash, c.session]);
  if (c.agentId && !agent) return <Navigate to="/agents" replace />;
  return (
    <>
      {c.side && <AgentNavigation c={c} key={c.agentId} />}
      <div
        className={s.page}
        ref={page}
        onScroll={(e) => {
          if (!agent) c.session.agentScroll = e.currentTarget.scrollTop;
        }}
      >
        {agent ? (
          <AgentDetail c={c} agent={agent} key={agent.id} />
        ) : (
          <AgentDirectory c={c} />
        )}
      </div>
    </>
  );
}
