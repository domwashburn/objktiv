import { useRef } from "react";
import { ArrowUpRight, FileText, Users, ClipboardCheck } from "lucide-react";
import type { Context } from "../main";
import { agentContext, type Agent } from "../agentModel";
import type { Role } from "../modeling";
import s from "./Agents.module.scss";

export type EditorProps = {
  c: Context;
  agent: Agent;
  edit: (patch: Partial<Agent>, continuing?: boolean) => void;
};

export function RoleField({
  label,
  empty,
  roles,
  value,
  change,
}: {
  label: string;
  empty?: string;
  roles: Role[];
  value: string;
  change: (id: string) => void;
}) {
  return (
    <label className={s.field}>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {empty && <option value="">{empty}</option>}
        {roles.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Choices({
  label,
  choices,
  selected,
  change,
}: {
  label: string;
  choices: { id: string; name: string; disabled?: boolean }[];
  selected: string[];
  change: (ids: string[]) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <div className={s.label}>{label}</div>
      <div className={s.choices}>
        {choices.map(({ id, name, disabled }) => (
          <label key={id}>
            <input
              type="checkbox"
              disabled={disabled}
              checked={selected.includes(id)}
              onChange={(e) =>
                change(
                  e.target.checked
                    ? [...selected, id]
                    : selected.filter((v) => v !== id),
                )
              }
            />
            {name}
          </label>
        ))}
      </div>
    </div>
  );
}

// Autosave while typing, with one model undo step per edit.
export function AgentField({
  label,
  value,
  placeholder,
  change,
  rows,
}: {
  label: string;
  value: string;
  placeholder: string;
  change: (value: string, continuing: boolean) => void;
  rows?: number;
}) {
  const typing = useRef(false);
  const Control = rows ? "textarea" : "input";
  return (
    <label className={s.field}>
      {label}
      <Control
        aria-label={label}
        rows={rows}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          change(e.target.value, typing.current);
          typing.current = true;
        }}
        onBlur={() => (typing.current = false)}
      />
    </label>
  );
}

export function Definition({ agent, edit }: EditorProps) {
  return (
    <section className={s.card}>
      <h2>
        <FileText /> Definition
      </h2>
      <AgentField
        label="Purpose"
        rows={2}
        placeholder="What should the agent accomplish?"
        value={agent.purpose}
        change={(purpose, more) => edit({ purpose }, more)}
      />
      <AgentField
        label="Instructions"
        rows={5}
        placeholder="Describe the steps to follow and the expected output."
        value={agent.instructions}
        change={(instructions, more) => edit({ instructions }, more)}
      />
      <AgentField
        label="Limits and handoff"
        rows={3}
        placeholder="What should it avoid? When should a person take over?"
        value={agent.guardrails}
        change={(guardrails, more) => edit({ guardrails }, more)}
      />
    </section>
  );
}

export function Invokers({ c, agent, edit }: EditorProps) {
  const { agents, roles } = c.m.tables!;
  const others = agents.filter((a) => a.id !== agent.id);
  const parent = others.find((a) => a.id === agent.parent);
  return (
    <section className={s.card} aria-label="Invokable by">
      <div>
        <h2>
          <Users /> Invokable by
        </h2>
        <p>
          Choose who can start {agent.name} directly. Automatic triggers are
          configured separately.
        </p>
      </div>
      <div>
        <label className={s.field}>
          Users
          <select
            aria-label="Users"
            value={agent.users}
            onChange={(e) =>
              edit({ users: e.target.value as Agent["users"], callers: [] })
            }
          >
            <option value="none">No users</option>
            <option value="any">Any user</option>
            <option value="roles">Selected roles</option>
          </select>
        </label>
        {agent.users === "roles" && (
          <div className={s.selection}>
            <Choices
              label="User roles"
              choices={roles}
              selected={agent.callers}
              change={(callers) => edit({ callers })}
            />
            {!agent.callers.length && (
              <p>
                {roles.length
                  ? "Select a role to let its users invoke this agent."
                  : "Add roles to assign access."}
              </p>
            )}
            <button className={s.link} onClick={() => c.showSheet("Roles")}>
              Manage roles <ArrowUpRight />
            </button>
          </div>
        )}
      </div>
      <div>
        <label className={s.field}>
          Agents
          <select
            aria-label="Agents"
            value={agent.agentCallers}
            onChange={(e) =>
              edit({
                agentCallers: e.target.value as Agent["agentCallers"],
                invokers: [],
              })
            }
          >
            <option value="none">No agents</option>
            <option value="any">Any agent</option>
            <option value="parent">Parent agent only</option>
            <option value="selected">Selected agents</option>
          </select>
        </label>
        {agent.agentCallers === "parent" && (
          <p>
            {parent
              ? "Allowed agent · " + parent.name
              : "No parent assigned. No agent can invoke it yet."}
          </p>
        )}
        {agent.agentCallers === "any" && (
          <p>
            Includes every other agent in this model, even agents added later.
          </p>
        )}
        {agent.agentCallers === "selected" && (
          <div className={s.selection}>
            <Choices
              label="Allowed agents"
              choices={others}
              selected={agent.invokers}
              change={(invokers) => edit({ invokers })}
            />
            {!agent.invokers.length && (
              <p>
                {others.length
                  ? "Select at least one agent to allow invocation."
                  : "Add another agent to allow invocation."}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function Approvals({ c, agent, edit }: EditorProps) {
  const { roles } = c.m.tables!;
  const { needsApproval } = agentContext(c.m, agent);
  return (
    <section className={s.card}>
      <div className={s.line}>
        <h2>
          <ClipboardCheck /> Approvals
        </h2>
        <button className={s.link} onClick={() => c.showSheet("Roles")}>
          Roles <ArrowUpRight />
        </button>
      </div>
      <RoleField
        label="Approval role"
        empty="Unassigned"
        roles={roles}
        value={agent.approver}
        change={(approver) => edit({ approver })}
      />
      {needsApproval && !agent.approver && (
        <p className={s.warning} role="status">
          Choose who can approve actions marked “Ask first”.
        </p>
      )}
    </section>
  );
}
