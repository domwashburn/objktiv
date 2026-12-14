import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownAZ,
  ArrowRight,
  Bot,
  ChevronDown,
  ListFilter,
  Search,
  SearchX,
  X,
} from "lucide-react";
import type { Context } from "../main";
import { stages, type Agent } from "../agentModel";
import { resolveScope, scopeNames } from "../agentScope";
import { triggerNames } from "../triggers";
import { agentPath, type AgentDirectoryState } from "../workspace";
import { AgentActions, AgentIcon, Stage } from "./AgentActions";
import { ShowNavigation } from "./AgentNavigation";
import { starterKeys, starters } from "./AgentCreate";
import { triggerSummary, triggerTypes } from "./AgentTriggers";
import s from "./AgentDirectory.module.scss";

function Start({ c }: { c: Context }) {
  return (
    <>
      <ShowNavigation c={c} />
      <section className={s.start}>
        <div className={s.bot}>
          <Bot />
        </div>
        <h1>Define your first agent</h1>
        <p>
          Describe its job, choose what starts it and decide which records it
          can use. Agents stay off the diagram.
        </p>
        <div className={s.starters}>
          {starterKeys.map((id) => {
            const { icon: Icon, name, purpose } = starters[id];
            return (
              <button key={id} onClick={() => c.createAgent({ starter: id })}>
                <Icon />
                <span>
                  <strong>{name || "Blank agent"}</strong>
                  {purpose || "Start from scratch with your own instructions."}
                </span>
                <ArrowRight />
              </button>
            );
          })}
        </div>
        <small>
          New agents start as drafts with no callers or object permissions.
        </small>
      </section>
    </>
  );
}

const filters = ["All", ...stages] as const;
const shortNames = {
  ...triggerNames,
  workflow: "Workflow",
  observe: "On change",
};
const defaults = { query: "", stage: "All", trigger: "" } as const;

function describe(c: Context, agent: Agent, parent?: string) {
  const scope = resolveScope(c.m, agent.scope);
  const scopeName = scopeNames[agent.scope.kind];
  const target = scope.issue
    ? "Unassigned"
    : agent.scope.kind === "instance"
      ? scope.label
      : scope.target;
  const triggers = agent.triggers.map(
    (t) => triggerNames[t.kind] + " · " + triggerSummary(t, c.m.objects),
  );
  const search = [
    agent.name,
    agent.purpose,
    parent,
    scopeName,
    scope.label,
    ...triggers,
  ]
    .join(" ")
    .toLowerCase();
  return { agent, scope, scopeName, target, triggers, search, parent };
}

function DirectoryRow({
  c,
  row,
}: {
  c: Context;
  row: ReturnType<typeof describe>;
}) {
  const { agent, scopeName, target, scope, triggers, parent } = row;
  const first = c.session.agentDirectory.trigger || agent.triggers[0]?.kind;
  const Icon = triggerTypes.find((t) => t.kind === first)?.icon;
  return (
    <li className={s.row}>
      <Link
        to={agentPath(agent.id)}
        aria-label={agent.name}
        aria-description={[agent.purpose, agent.stage, scope.label, ...triggers]
          .filter(Boolean)
          .join(". ")}
        className={s.record}
      >
        <span className={s.identity}>
          <AgentIcon agent={agent} />
          <span className={s.summary}>
            <strong>{agent.name}</strong>
            <span>{agent.purpose || "No purpose defined"}</span>
            {parent && <small>Subagent of {parent}</small>}
          </span>
        </span>
        <span className={s.scope} title={scope.issue || scope.label}>
          <span>{scopeName}</span>
          {target && <small data-issue={!!scope.issue}>{target}</small>}
        </span>
        <span className={s.triggers} title={triggers.join("\n")}>
          {Icon ? (
            <>
              <Icon /> {shortNames[first]}
              {triggers.length > 1 && <small>+{triggers.length - 1}</small>}
            </>
          ) : (
            <small>No triggers</small>
          )}
        </span>
        <Stage agent={agent} />
      </Link>
      <AgentActions c={c} agent={agent} />
    </li>
  );
}

export function AgentDirectory({ c }: { c: Context }) {
  const { agents } = c.m.tables!;
  const [state, setState] = useState(c.session.agentDirectory);
  const { query, stage, trigger, sort } = state;
  if (!agents.length) return <Start c={c} />;
  function change(patch: Partial<AgentDirectoryState>) {
    const next = { ...state, ...patch };
    c.session.agentDirectory = next;
    setState(next);
  }
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const term = query.trim().toLowerCase();
  const matches = agents
    .filter((a) => !trigger || a.triggers.some((t) => t.kind === trigger))
    .map((a) => describe(c, a, names.get(a.parent)))
    .filter((row) => row.search.includes(term));
  const results = matches.filter(
    ({ agent }) => stage === "All" || stage === agent.stage,
  );
  if (sort === "newest") results.reverse();
  else
    results.sort(
      (a, b) =>
        (sort === "asc" ? 1 : -1) *
        a.agent.name.localeCompare(b.agent.name, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
    );
  return (
    <section className={s.directory} aria-label="Agent directory">
      <header className={s.title}>
        <div className={s.heading}>
          <ShowNavigation c={c} />
          <h1>All agents</h1>
        </div>
        <div className={s.search}>
          <Search />
          <input
            data-agent-search
            aria-label="Search agents"
            placeholder="Search agents, scope or triggers…"
            value={query}
            onChange={(e) => change({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                change({ query: "" });
              }
            }}
          />
          {query ? (
            <button title="Clear search" onClick={() => change({ query: "" })}>
              <X />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
        </div>
      </header>
      <div className={s.toolbar}>
        <div role="group" aria-label="Filter by status" className={s.stages}>
          {filters.map((value) => (
            <button
              key={value}
              aria-pressed={stage === value}
              onClick={() => change({ stage: value })}
            >
              {value}{" "}
              <span>
                {value === "All"
                  ? matches.length
                  : matches.filter(({ agent }) => agent.stage === value).length}
              </span>
            </button>
          ))}
        </div>
        <div className={s.filters}>
          <label data-active={!!trigger}>
            <ListFilter />
            <select
              aria-label="Filter by trigger"
              value={trigger}
              onChange={(e) =>
                change({
                  trigger: e.target.value as AgentDirectoryState["trigger"],
                })
              }
            >
              <option value="">All triggers</option>
              {triggerTypes.map(({ kind }) => (
                <option key={kind} value={kind}>
                  {shortNames[kind]}
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
          <label>
            <ArrowDownAZ />
            <select
              aria-label="Sort agents"
              value={sort}
              onChange={(e) =>
                change({ sort: e.target.value as AgentDirectoryState["sort"] })
              }
            >
              <option value="newest">Newest first</option>
              <option value="asc">Name A–Z</option>
              <option value="desc">Name Z–A</option>
            </select>
            <ChevronDown />
          </label>
        </div>
      </div>
      <div className={s.list}>
        {results.length ? (
          <>
            <div className={s.labels} aria-hidden="true">
              <span>Agent</span>
              <span>Scope</span>
              <span>Triggers</span>
              <span>Status</span>
            </div>
            <ul aria-label="Agents">
              {results.map((row) => (
                <DirectoryRow key={row.agent.id} c={c} row={row} />
              ))}
            </ul>
          </>
        ) : (
          <div className={s.noResults}>
            <SearchX />
            <h2>No matching agents</h2>
            <p>Try a different name, status or trigger.</p>
            <button onClick={() => change(defaults)}>Clear filters</button>
          </div>
        )}
      </div>
    </section>
  );
}
