import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { agentPath } from "../workspace";
import { Bot, Network, Pencil, ShieldCheck, Users, Zap } from "lucide-react";
import {
  agentConnections,
  agentContext,
  agentPermissions,
  type Agent,
} from "../agentModel";
import { scopeNames } from "../agentScope";
import { triggerNames } from "../triggers";
import { icons } from "../model";
import { triggerSummary } from "./AgentTriggers";
import { RoleField, type EditorProps } from "./AgentFields";
import s from "./AgentOverview.module.scss";

const names = (items: { name: string }[]) =>
  items.map((item) => item.name).join(", ");

function related(agents: Agent[]) {
  return agents.map((a, index) => (
    <Fragment key={a.id}>
      {index > 0 && ", "}
      <Link to={agentPath(a.id)}>{a.name}</Link>
    </Fragment>
  ));
}

function InvocationSummary({
  agent,
  roles,
  invokers,
  parent,
}: {
  agent: Agent;
  roles: string;
  invokers: Agent[];
  parent?: Agent;
}) {
  const users = agent.users === "any" ? "Any user" : roles || "No users";
  const agents =
    agent.agentCallers === "any" ? (
      "Any other agent"
    ) : agent.agentCallers === "parent" ? (
      parent ? (
        <>Parent only · {related([parent])}</>
      ) : (
        "Parent only · no parent assigned"
      )
    ) : invokers.length ? (
      related(invokers)
    ) : (
      "No agents"
    );
  return (
    <>
      <dt>Invokable by</dt>
      <dd className={s.callers}>
        <span>
          <Users aria-label="Users" />
          {users}
        </span>
        <span>
          <Bot aria-label="Agents" />
          <span>{agents}</span>
        </span>
      </dd>
    </>
  );
}

export function AgentOverview({
  c,
  agent,
  go,
}: Pick<EditorProps, "c" | "agent"> & {
  go: (
    pane: "definition" | "permissions" | "delegation",
    section?: "scope" | "triggers" | "access",
  ) => void;
}) {
  const [preview, setPreview] = useState("");
  const t = c.m.tables!;
  const { scope, callers, caller, anyUser, rules, personRole, needsApproval } =
    agentContext(c.m, agent, preview);
  const { parent, children, contacts, incoming, invokers, targets } =
    agentConnections(t.agents, agent);
  const role = t.roles.find((r) => r.id === agent.role);
  const approver = t.roles.find((r) => r.id === agent.approver);
  const rows = scope.objects.flatMap((object) => {
    const rule = rules.get(object.id);
    if (!rule) return [];
    const { actions, views, read } = agentPermissions(
      t,
      object,
      agent,
      rule,
      caller,
    );
    const active = actions.filter((a) => a.available);
    const blocked = [
      ...actions.filter((a) => a.choice !== "block" && !a.available),
      ...views.filter((v) => v.checked && !v.available),
    ];
    return [
      {
        object,
        rule,
        allowed: names(
          active.filter((a) => a.choice === "allow").map((a) => a.item),
        ),
        approval: names(
          active.filter((a) => a.choice === "approval").map((a) => a.item),
        ),
        views: names(
          views.filter((v) => v.checked && v.available).map((v) => v.item),
        ),
        askForViews: read?.choice === "approval",
        blocked: names(blocked.map((a) => a.item)),
      },
    ];
  });
  return (
    <article className={s.overview} aria-label="Agent overview">
      <div className={s.brief}>
        <section>
          <header>
            <h2>Purpose</h2>
            <button onClick={() => go("definition")}>
              <Pencil /> Edit definition
            </button>
          </header>
          <p className={s.lead}>{agent.purpose || "No purpose defined yet."}</p>
          {agent.instructions && (
            <>
              <h3>Instructions</h3>
              <p>{agent.instructions}</p>
            </>
          )}
          {agent.guardrails && (
            <>
              <h3>Limits and handoff</h3>
              <p>{agent.guardrails}</p>
            </>
          )}
          <div className={s.triggers}>
            <header>
              <h2>
                <Zap /> Triggers
              </h2>
              <button onClick={() => go("definition", "triggers")}>
                <Pencil /> Edit triggers
              </button>
            </header>
            {agent.triggers.length ? (
              agent.triggers.map((trigger) => {
                const outside =
                  trigger.kind === "observe" &&
                  trigger.object &&
                  !scope.objects.some((o) => o.id === trigger.object);
                return (
                  <div key={trigger.id}>
                    <strong>{triggerNames[trigger.kind]}</strong>
                    <span>
                      {triggerSummary(trigger, c.m.objects)}
                      {outside && <small>Outside scope</small>}
                    </span>
                  </div>
                );
              })
            ) : (
              <p>No triggers defined.</p>
            )}
          </div>
        </section>
        <section className={s.details}>
          <header>
            <h2>
              <Network /> Scope and delegation
            </h2>
            <button onClick={() => go("delegation")}>
              <Pencil /> Edit delegation
            </button>
          </header>
          <dl>
            <dt>Scope</dt>
            <dd>
              <button
                className={s.scope}
                aria-label="Edit scope"
                title="Edit scope"
                onClick={() => go("definition", "scope")}
              >
                <span>
                  {agent.scope.kind === "instance" &&
                    !scope.issue &&
                    scopeNames.instance + " · "}
                  {scope.label}
                </span>
                <Pencil />
              </button>
              {scope.issue && <small>{scope.issue}</small>}
            </dd>
            {agent.scope.kind === "instance" && scope.objects.length > 1 && (
              <>
                <dt>Linked records</dt>
                <dd>{names(scope.objects.slice(1))}</dd>
              </>
            )}
            <InvocationSummary
              agent={agent}
              roles={names(callers)}
              parent={parent}
              invokers={invokers}
            />
            <dt>Acts for</dt>
            <dd>
              {agent.actingFor === "agent"
                ? "Itself"
                : agent.actingFor === "caller"
                  ? "The invoking user"
                  : [
                      agent.person.trim() || "Person unassigned",
                      personRole?.name,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
            </dd>
            {agent.actingFor === "agent" && agent.limitToModel && (
              <>
                <dt>Run as role</dt>
                <dd>{role?.name ?? "No role"}</dd>
              </>
            )}
            {(approver || needsApproval) && (
              <>
                <dt>Approval role</dt>
                <dd>{approver?.name ?? <small>Unassigned</small>}</dd>
              </>
            )}
            {parent && (
              <>
                <dt>Parent</dt>
                <dd>{related([parent])}</dd>
              </>
            )}
            {!!children.length && (
              <>
                <dt>Subagents</dt>
                <dd>{related(children)}</dd>
              </>
            )}
            {!!contacts.length && (
              <>
                <dt>Can contact</dt>
                <dd>{related(contacts)}</dd>
              </>
            )}
            {!!incoming.length && (
              <>
                <dt>Contacted by</dt>
                <dd>{related(incoming)}</dd>
              </>
            )}
            {!!targets.length && (
              <>
                <dt>Can invoke</dt>
                <dd>{related(targets)}</dd>
              </>
            )}
          </dl>
        </section>
      </div>
      <section className={s.permissions}>
        <header>
          <h2>
            <ShieldCheck /> Object permissions
          </h2>
          <button onClick={() => go("permissions", "access")}>
            <Pencil /> Edit permissions
          </button>
        </header>
        {agent.actingFor === "caller" &&
          (anyUser || caller ? (
            <RoleField
              label="Preview caller"
              empty={anyUser ? "No role" : undefined}
              roles={callers}
              value={caller}
              change={setPreview}
            />
          ) : (
            <small>
              Choose an eligible user in Invokable by to preview access.
            </small>
          ))}
        {rows.length ? (
          <>
            <div className={s.labels}>
              <span>Object</span>
              <span>Allowed</span>
              <span>Ask first</span>
              <span>Views</span>
            </div>
            {rows.map(
              ({
                object,
                rule,
                allowed,
                approval,
                views,
                askForViews,
                blocked,
              }) => {
                const Icon =
                  icons[object.icon as keyof typeof icons] || icons.Box;
                const attributes = t.attributes.filter((a) =>
                  rule.attributes.includes(a.id),
                );
                return (
                  <div key={object.id} className={s.row}>
                    <strong>
                      <Icon color={c.color(object)} /> {object.name}
                    </strong>
                    <span data-label="Allowed">{allowed || "—"}</span>
                    <span data-label="Ask first">{approval || "—"}</span>
                    <span data-label="Views">
                      {views || "—"}
                      {views && askForViews && " · Ask first"}
                    </span>
                    {rule.scope && <p>{rule.scope}</p>}
                    {!!attributes.length &&
                      (agent.actingFor !== "agent" || agent.limitToModel) && (
                        <p>Access levels · {names(attributes)}</p>
                      )}
                    {blocked && <small>Blocked by model · {blocked}</small>}
                  </div>
                );
              },
            )}
          </>
        ) : (
          <p>No object permissions in this scope.</p>
        )}
        {rules.size < agent.access.length && (
          <small>Saved permissions outside this scope are inactive.</small>
        )}
      </section>
    </article>
  );
}
