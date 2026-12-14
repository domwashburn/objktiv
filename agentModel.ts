import { sources } from "./access";
import { uid, type Obj, type Link, type Model } from "./model";
import { normalizeScope, resolveScope, type AgentScope } from "./agentScope";
import type { Item, Tables } from "./modeling";
import { normalizeTriggers, type Trigger } from "./triggers";

export const stages = ["Draft", "Ready", "Archived"] as const;
export type AgentAccess = {
  object: string;
  scope: string;
  attributes: string[];
  // Omitted actions are blocked. A new action never inherits an agent grant.
  actions: Partial<Record<string, "allow" | "approval">>;
  views: string[];
};
export type Agent = {
  id: string;
  name: string;
  stage: (typeof stages)[number];
  purpose: string;
  scope: AgentScope;
  triggers: Trigger[];
  instructions: string;
  guardrails: string;
  users: "none" | "any" | "roles";
  callers: string[];
  agentCallers: "none" | "any" | "parent" | "selected";
  invokers: string[];
  approver: string;
  limitToModel: boolean;
  role: string;
  actingFor: "agent" | "caller" | "person";
  person: string;
  personRole: string;
  parent: string;
  contacts: string[];
  access: AgentAccess[];
};

export function newAgent(template?: Partial<Agent>): Agent {
  return {
    name: "",
    purpose: "",
    scope: { kind: "system" },
    triggers: [],
    instructions: "",
    guardrails: "",
    users: "none",
    callers: [],
    agentCallers: "none",
    invokers: [],
    approver: "",
    limitToModel: false,
    role: "",
    actingFor: "agent",
    person: "",
    personRole: "",
    parent: "",
    contacts: [],
    access: [],
    ...template,
    id: uid(),
    stage: "Draft",
  };
}

// Evaluate dynamic choices against the current hierarchy, not a saved list.
export function canInvoke(target: Agent, callerId: string) {
  return (
    !!callerId &&
    target.id !== callerId &&
    (target.agentCallers === "any" ||
      (target.agentCallers === "parent" && target.parent === callerId) ||
      (target.agentCallers === "selected" &&
        target.invokers.includes(callerId)))
  );
}

export function agentConnections(agents: Agent[], agent: Agent) {
  const others = agents.filter((a) => a.id !== agent.id);
  return {
    others,
    parent: others.find((a) => a.id === agent.parent),
    children: others.filter((a) => a.parent === agent.id),
    incoming: others.filter((a) => a.contacts.includes(agent.id)),
    targets: others.filter((a) => canInvoke(a, agent.id)),
    contacts: others.filter((a) => agent.contacts.includes(a.id)),
    invokers: others.filter((a) => canInvoke(agent, a.id)),
  };
}

// A reporting line is a tree. Direct contact is a separate, directed link.
export function canReportTo(
  parents: Map<string, string>,
  child: string,
  parent: string,
) {
  const visited = new Set([child]);
  for (let id = parent; id; id = parents.get(id) ?? "") {
    if (visited.has(id)) return false;
    visited.add(id);
  }
  return true;
}

export const configured = (r: AgentAccess) =>
  !!(
    r.scope ||
    r.attributes.length ||
    r.views.length ||
    Object.keys(r.actions).length
  );

// Persist references, never copies of model names or of role permissions.
// An action moved to another object must lose its old agent grants.
export function normalizeAgents(
  agents: Agent[] | undefined,
  model: {
    objects: Set<string>;
    roles: Set<string>;
    attributes: Set<string>;
    actions: Item[];
    views: Item[];
    sections: Tables["sections"];
    links: Link[];
  },
): Agent[] {
  if (!Array.isArray(agents) || !agents.length) return [];
  const { objects, roles, attributes, actions, views, links } = model;
  const sections = new Set(model.sections.map((s) => s.id));
  const actionObjects = new Map(actions.map((a) => [a.id, a.object]));
  const viewObjects = new Map(views.map((v) => [v.id, v.object]));
  const list = (ids: string[], valid: (id: string) => boolean) =>
    Array.isArray(ids) ? [...new Set(ids.filter(valid))] : [];
  const text = (value: string) => (typeof value === "string" ? value : "");
  const agentIds = new Set(
    agents.map((a) => text(a?.name).trim() && text(a?.id)).filter(Boolean),
  );
  const parents = new Map<string, string>();
  const seen = new Set<string>();
  return agents.flatMap((a) => {
    if (!agentIds.has(a?.id) || !text(a.name).trim() || seen.has(a.id))
      return [];
    seen.add(a.id);
    const parent =
      agentIds.has(a.parent) && canReportTo(parents, a.id, a.parent)
        ? a.parent
        : "";
    parents.set(a.id, parent);
    const scoped = new Set<string>();
    const access = Array.isArray(a.access) ? a.access : [];
    return [
      {
        id: a.id,
        name: a.name.trim(),
        stage: stages.includes(a.stage) ? a.stage : "Draft",
        purpose: text(a.purpose),
        scope: normalizeScope(a.scope, objects, sections, links),
        triggers: normalizeTriggers(a.triggers, objects),
        instructions: text(a.instructions),
        guardrails: text(a.guardrails),
        users:
          a.users === "any" || a.users === "roles"
            ? a.users
            : !a.users && a.callers?.length
              ? "roles"
              : "none",
        callers: list(a.callers, (id) => roles.has(id)),
        agentCallers:
          a.agentCallers === "any" ||
          a.agentCallers === "parent" ||
          a.agentCallers === "selected"
            ? a.agentCallers
            : "none",
        invokers: list(a.invokers, (id) => id !== a.id && agentIds.has(id)),
        approver: roles.has(a.approver) ? a.approver : "",
        // Losing a role must never switch the agent back to unrestricted mode.
        limitToModel: a.limitToModel === true,
        role: roles.has(a.role) ? a.role : "",
        actingFor:
          a.actingFor === "caller" || a.actingFor === "person"
            ? a.actingFor
            : "agent",
        person: text(a.person),
        personRole: roles.has(a.personRole) ? a.personRole : "",
        parent,
        contacts: list(a.contacts, (id) => id !== a.id && agentIds.has(id)),
        access: access
          .flatMap((rule) => {
            if (!objects.has(rule?.object) || scoped.has(rule.object))
              return [];
            scoped.add(rule.object);
            return [
              {
                object: rule.object,
                scope: text(rule.scope),
                attributes: list(rule.attributes, (id) => attributes.has(id)),
                actions: Object.fromEntries(
                  Object.entries(rule.actions ?? {}).filter(
                    ([id, value]) =>
                      actionObjects.get(id) === rule.object &&
                      (value === "allow" || value === "approval"),
                  ),
                ),
                views: list(
                  rule.views,
                  (id) => viewObjects.get(id) === rule.object,
                ),
              },
            ];
          })
          .filter(configured),
      },
    ];
  });
}

// Both the editor and the read-only overview show the same preview.
export function agentContext(model: Model, agent: Agent, preview = "") {
  const t = model.tables!;
  const anyUser = agent.users === "any";
  const callers = t.roles.filter(
    (r) => anyUser || (agent.users === "roles" && agent.callers.includes(r.id)),
  );
  const caller =
    callers.find((r) => r.id === preview)?.id ??
    (anyUser ? "" : (callers[0]?.id ?? ""));
  const personRole = t.roles.find((r) => r.id === agent.personRole);
  const scope = resolveScope(model, agent.scope);
  const included = new Set(scope.objects.map((o) => o.id));
  const rules = new Map(
    agent.access
      .filter((r) => included.has(r.object))
      .map((r) => [r.object, r]),
  );
  const needsApproval = [...rules.values()].some((r) =>
    Object.values(r.actions).includes("approval"),
  );
  return { scope, rules, callers, caller, anyUser, personRole, needsApproval };
}

// Role/attribute rules can narrow an explicit permission, never add one.
// Keep the saved choice visible even when the model currently blocks it.
export function agentPermissions(
  t: Tables,
  o: Obj,
  agent: Agent,
  rule: AgentAccess,
  caller: string,
) {
  const roleId =
    agent.actingFor === "caller"
      ? caller
      : agent.actingFor === "person"
        ? agent.personRole
        : agent.role;
  const role = t.roles.find((r) => r.id === roleId);
  const identified =
    agent.actingFor === "caller"
      ? agent.users === "any" ||
        (agent.users === "roles" && !!role && agent.callers.includes(role.id))
      : agent.actingFor !== "person" || !!agent.person.trim();
  const held = t.attributes.filter((a) => rule.attributes.includes(a.id));
  const available = (item: Item, view = false) =>
    (agent.actingFor === "agent" && !agent.limitToModel) ||
    (identified && sources(o, role, held, item, view).length > 0);
  const actions = t.actions
    .filter((a) => a.object === o.id)
    .map((item) => ({
      item,
      available: available(item),
      choice: Object.hasOwn(rule.actions, item.id)
        ? rule.actions[item.id]!
        : "block",
    }));
  const read = actions.find(({ item }) => item.defaultAction === "Read");
  const canRead = read?.available && read.choice !== "block";
  const views = t.views
    .filter((v) => v.object === o.id)
    .map((item) => ({
      item,
      available: !!canRead && available(item, true),
      checked: rule.views.includes(item.id),
    }));
  return {
    role,
    actions,
    views,
    read,
    allowed: actions.filter((a) => a.available && a.choice === "allow").length,
    approvals: actions.filter((a) => a.available && a.choice === "approval")
      .length,
  };
}
