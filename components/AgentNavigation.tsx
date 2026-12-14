import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Bot,
  CornerDownRight,
  LayoutList,
  PanelLeft,
  Search,
  X,
} from "lucide-react";
import type { Context } from "../main";
import type { Agent } from "../agentModel";
import { agentPath } from "../workspace";
import { SidebarStatus } from "./Sidebar";
import ui from "./ui.module.scss";
import s from "./Agents.module.scss";

function hierarchy(agents: Agent[]) {
  const branches = new Map<string, Agent[]>();
  for (const a of agents) {
    if (!branches.has(a.parent)) branches.set(a.parent, []);
    branches.get(a.parent)!.push(a);
  }
  const rows: { agent: Agent; depth: number }[] = [];
  function visit(parent: string, depth: number) {
    for (const agent of branches.get(parent) ?? []) {
      rows.push({ agent, depth });
      visit(agent.id, depth + 1);
    }
  }
  visit("", 0);
  return rows;
}

export function ShowNavigation({ c }: { c: Context }) {
  return (
    !c.side && (
      <button
        className={s.reveal}
        title="Show sidebar"
        onClick={() => c.toggle(true)}
      >
        <PanelLeft />
      </button>
    )
  );
}

export function AgentNavigation({ c }: { c: Context }) {
  const [query, search] = useState("");
  const agents = c.m.tables!.agents;
  const term = query.trim().toLowerCase();
  const rows = term
    ? agents
        .filter((a) =>
          [a.name, a.purpose].some((v) => v.toLowerCase().includes(term)),
        )
        .map((agent) => ({ agent, depth: 0 }))
    : hierarchy(agents);
  function follow() {
    search("");
    if (innerWidth <= 800) c.toggle(false);
  }
  return (
    <>
      <div className={s.scrim} onClick={() => c.toggle(false)} />
      <aside aria-label="Agent definitions" className={s.rail}>
        <header>
          <strong>Agents</strong>
          <button title="Hide sidebar" onClick={() => c.toggle(false)}>
            <PanelLeft />
          </button>
        </header>
        <Link
          to="/agents"
          className={s.all}
          aria-current={!c.agentId ? "page" : undefined}
          onClick={follow}
        >
          <LayoutList /> All agents <small>{agents.length}</small>
        </Link>
        {c.agentId && (
          <div className={ui.search}>
            <Search />
            <input
              aria-label="Find an agent"
              placeholder="Find an agent…"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.stopPropagation();
                  search("");
                }
              }}
            />
            {query ? (
              <button title="Clear search" onClick={() => search("")}>
                <X />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </div>
        )}
        <div className={ui.groups + " " + s.agentList}>
          <h2>{term ? "Search results" : "Hierarchy"}</h2>
          {rows.map(({ agent, depth }) => (
            <Link
              key={agent.id}
              title={agent.name}
              aria-current={c.agentId === agent.id ? "page" : undefined}
              to={agentPath(agent.id)}
              onClick={follow}
              style={{ paddingLeft: 8 + Math.min(depth, 5) * 14 }}
            >
              {depth ? <CornerDownRight /> : <Bot />}
              <span>{agent.name}</span>
            </Link>
          ))}
          {!rows.length && (
            <small>
              {agents.length
                ? "No matching agents"
                : "Agents and their subagents will appear here."}
            </small>
          )}
        </div>
        <SidebarStatus status={c.status} showHelp={c.showHelp} />
      </aside>
    </>
  );
}
