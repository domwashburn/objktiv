import { useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  LockKeyhole,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { enabled, gated, principals, qualifies, requirement } from "../access";
import {
  agentContext,
  agentPermissions,
  configured,
  type AgentAccess,
} from "../agentModel";
import { icons, type Obj } from "../model";
import {
  AgentField,
  Choices,
  RoleField,
  type EditorProps,
} from "./AgentFields";
import s from "./Agents.module.scss";

const policies = [
  ["block", "Block"],
  ["approval", "Ask first"],
  ["allow", "Allow"],
] as const;

function ObjectPermissions({
  c,
  agent,
  edit,
  object,
  rule,
  caller,
}: EditorProps & {
  object: Obj;
  rule?: AgentAccess;
  caller: string;
}) {
  const [open, expand] = useState(false);
  const Icon = icons[object.icon as keyof typeof icons] || icons.Box;
  const t = c.m.tables!;
  const current: AgentAccess = rule ?? {
    object: object.id,
    scope: "",
    actions: {},
    attributes: [],
    views: [],
  };
  const results =
    rule || open
      ? agentPermissions(t, object, agent, current, caller)
      : undefined;
  const { allowed = 0, approvals = 0 } = results ?? {};
  const inactive =
    results?.actions.some((a) => !a.available && a.choice !== "block") ||
    results?.views.some((v) => !v.available && v.checked);
  const read = results?.read;
  const readable = read?.available && read.choice !== "block";
  function save(patch?: Partial<AgentAccess>, more = false) {
    const access = agent.access.filter((r) => r.object !== object.id);
    const next = { ...current, ...patch };
    if (patch && configured(next)) access.push(next);
    edit({ access }, more);
  }
  return (
    <div className={s.object}>
      <button
        className={s.summary}
        aria-expanded={open}
        onClick={() => expand(!open)}
      >
        <ChevronRight />
        <Icon color={c.color(object)} />
        <span className={s.objectName}>
          <strong>{object.name || "Untitled"}</strong>
          {object.section && object.section !== object.name && (
            <small>{object.section}</small>
          )}
        </span>
        <span className={s.counts}>
          {allowed > 0 && <span>{allowed} allowed</span>}
          {approvals > 0 && (
            <span className={s.ask}>
              {approvals} {approvals === 1 ? "needs" : "need"} approval
            </span>
          )}
          {!approvals && !allowed && (
            <small>
              <LockKeyhole /> No access
            </small>
          )}
          {inactive && <small>Model limits apply</small>}
        </span>
      </button>
      {open && results && (
        <div className={s.settings}>
          <AgentField
            label="Record scope"
            value={current.scope}
            placeholder={
              agent.scope.kind === "instance"
                ? "Describe any additional limits"
                : "All records, or describe a limit"
            }
            change={(scope, more) => save({ scope }, more)}
          />
          {(agent.actingFor !== "agent" || agent.limitToModel) && (
            <div className={s.context}>
              {enabled(object, "attributes") && (
                <Choices
                  label={
                    agent.actingFor === "agent"
                      ? "Agent access levels on this record"
                      : "Person’s access levels on this record"
                  }
                  choices={principals(t, object).attributes}
                  selected={current.attributes}
                  change={(attributes) => save({ attributes })}
                />
              )}
              <p>
                {gated(object) && !qualifies(object, results.role)
                  ? "An eligible role is required · " + requirement(object, t)
                  : object.accessBy === "Attributes"
                    ? "Only the selected access levels can grant access here."
                    : "The model blocks actions that have no matching grant."}
              </p>
              <button
                className={s.link}
                onClick={() => c.showPermissions(object.id)}
              >
                Model permissions <ArrowUpRight />
              </button>
            </div>
          )}
          <div>
            <div className={s.label}>Actions</div>
            {!results.actions.length && (
              <p>No actions defined on this object.</p>
            )}
            {results.actions.map(({ item, available, choice }) => (
              <div key={item.id} className={s.action}>
                <span title={item.description || item.kind}>
                  {item.name}
                  {!available && <small>Blocked by model</small>}
                </span>
                <div
                  role="group"
                  aria-label={object.name + " · " + item.name}
                  className={s.policy}
                >
                  {policies.map(([value, name]) => (
                    <button
                      key={value}
                      data-policy={value}
                      aria-pressed={choice === value}
                      disabled={!available && value !== "block"}
                      onClick={() => {
                        if (choice === value) return;
                        const actions = { ...current.actions };
                        if (value === "block") delete actions[item.id];
                        else actions[item.id] = value;
                        save({
                          actions,
                          ...(value === "block" &&
                            item.defaultAction === "Read" && { views: [] }),
                        });
                      }}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {!!results.views.length && (
            <div>
              <Choices
                label="Views"
                choices={results.views.map(({ item, available }) => ({
                  id: item.id,
                  name: item.name,
                  disabled: !available,
                }))}
                selected={current.views}
                change={(views) => save({ views })}
              />
              {!readable ? (
                <p>Views require {read?.item.name ?? "a Read action"}.</p>
              ) : (
                read.choice === "approval" && (
                  <p>Selected views also require approval.</p>
                )
              )}
            </div>
          )}
          {rule && (
            <button className={s.reset} onClick={() => save()}>
              <RotateCcw /> Clear object permissions
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function AgentPermissions(props: EditorProps) {
  const { c, agent, edit } = props;
  const [query, search] = useState("");
  const [onlyConfigured, filter] = useState(false);
  const [preview, setPreview] = useState("");
  const { anyUser, callers, caller, personRole, scope, rules } = agentContext(
    c.m,
    agent,
    preview,
  );
  const objects = scope.objects.filter(
    (o) =>
      (!onlyConfigured || rules.has(o.id)) &&
      [o.name, o.section].some((v) =>
        v.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  return (
    <section
      className={s.card + " " + s.permissions}
      aria-label="Object permissions"
      tabIndex={-1}
      id="access"
    >
      <div>
        <h2>
          <ShieldCheck /> Object permissions
        </h2>
        <p>
          Open an object to allow actions, require approval or choose views. All
          actions start blocked.
        </p>
        {agent.scope.kind !== "system" && (
          <p>
            <strong>{scope.label}</strong>
          </p>
        )}
        {rules.size < agent.access.length && (
          <p className={s.warning}>
            Saved permissions outside this scope are inactive.
          </p>
        )}
      </div>
      <div className={s.limit}>
        {agent.actingFor === "agent" && (
          <label>
            <input
              type="checkbox"
              checked={agent.limitToModel}
              onChange={(e) => edit({ limitToModel: e.target.checked })}
            />
            Limit to model permissions
          </label>
        )}
        {agent.actingFor === "caller" &&
          (anyUser || caller ? (
            <>
              <RoleField
                label="Preview caller"
                empty={anyUser ? "No role" : undefined}
                roles={callers}
                value={caller}
                change={setPreview}
              />
              <p>
                Actions also need a grant from the caller’s role or record
                attributes.
              </p>
            </>
          ) : (
            <p>Choose who can run this agent to preview delegated access.</p>
          ))}
        {agent.actingFor === "person" && (
          <p>
            {agent.person.trim()
              ? "Acting for " +
                agent.person +
                " · " +
                (personRole?.name ?? "No role") +
                ". This person’s model permissions also apply."
              : "Name a person in Delegation to preview access."}
          </p>
        )}
        {agent.actingFor === "agent" && agent.limitToModel && (
          <>
            <p>
              The agent also needs a grant from its role or record attributes.
              Caller roles stay separate.
            </p>
            <RoleField
              label="Run as role"
              empty="No role"
              roles={c.m.tables!.roles}
              value={agent.role}
              change={(role) => edit({ role })}
            />
          </>
        )}
      </div>
      {scope.objects.length > 0 ? (
        <>
          <div className={s.filters}>
            <div>
              <Search />
              <input
                type="search"
                aria-label="Find an object"
                placeholder="Find an object…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <button
              aria-pressed={onlyConfigured}
              onClick={() => filter(!onlyConfigured)}
            >
              Configured <span>{rules.size}</span>
            </button>
          </div>
          <div className={s.objects}>
            {objects.map((object) => (
              <ObjectPermissions
                key={object.id}
                {...props}
                object={object}
                rule={rules.get(object.id)}
                caller={caller}
              />
            ))}
            {!objects.length && (
              <p>
                {onlyConfigured && !rules.size
                  ? "No permissions configured yet."
                  : "No matching objects."}
              </p>
            )}
          </div>
        </>
      ) : c.m.objects.length ? (
        <p>{scope.issue ?? "This section has no objects."}</p>
      ) : (
        <div>
          <p>
            Add an object to the diagram to define its actions and views here.
          </p>
          <button className={s.link} onClick={() => c.add()}>
            <Plus /> Add object
          </button>
        </div>
      )}
    </section>
  );
}
