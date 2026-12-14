import {
  ArrowUpRight,
  Bot,
  MessagesSquare,
  Network,
  Plus,
  UserRound,
} from "lucide-react";
import { agentConnections, canReportTo, type Agent } from "../agentModel";
import {
  AgentField,
  Choices,
  Invokers,
  RoleField,
  type EditorProps,
} from "./AgentFields";
import s from "./Agents.module.scss";

export function Delegation({ c, agent, edit }: EditorProps) {
  const { agents, roles } = c.m.tables!;
  const { others, children, incoming, targets } = agentConnections(
    agents,
    agent,
  );
  const parents = new Map(agents.map((a) => [a.id, a.parent]));
  const links = (list: Agent[]) => (
    <div className={s.links}>
      {list.length ? (
        list.map((a) => (
          <button key={a.id} onClick={() => c.showAgent(a.id)}>
            <Bot /> {a.name} <ArrowUpRight />
          </button>
        ))
      ) : (
        <p>None</p>
      )}
    </div>
  );
  return (
    <>
      <div className={s.profile}>
        <section className={s.card}>
          <h2>
            <UserRound /> Acting on behalf of
          </h2>
          <label className={s.field}>
            Act for
            <select
              aria-label="Act for"
              value={agent.actingFor}
              onChange={(e) =>
                edit({ actingFor: e.target.value as Agent["actingFor"] })
              }
            >
              <option value="agent">The agent itself</option>
              <option value="caller">The person who invoked it</option>
              <option value="person">A specific person</option>
            </select>
          </label>
          {agent.actingFor === "person" && (
            <>
              <AgentField
                label="Person"
                value={agent.person}
                placeholder="Name of the person giving authority"
                change={(person, more) => edit({ person }, more)}
              />
              <RoleField
                label="Person’s role"
                empty="No role"
                roles={roles}
                value={agent.personRole}
                change={(personRole) => edit({ personRole })}
              />
            </>
          )}
          <p>
            {agent.actingFor === "agent"
              ? "The agent uses its own permissions. You can limit these by role and access levels in Permissions."
              : agent.actingFor === "caller"
                ? "Preview each caller’s role in Permissions. Runs without a person need a separate source of authority."
                : "Actions need permission from both the agent and this person. Choose access levels in Permissions."}
          </p>
        </section>
        <section className={s.card}>
          <h2>
            <Network /> Agent hierarchy
          </h2>
          <label className={s.field}>
            Parent agent
            <select
              aria-label="Parent agent"
              value={agent.parent}
              onChange={(e) => edit({ parent: e.target.value })}
            >
              <option value="">No parent</option>
              {others
                .filter((a) => canReportTo(parents, agent.id, a.id))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
          <div>
            <div className={s.label}>Subagents</div>
            {links(children)}
            <button
              className={s.link}
              onClick={() => c.createAgent({ parent: agent.id })}
            >
              <Plus /> Create subagent
            </button>
          </div>
          <p>
            Set a parent to make this agent a subagent. Each keeps its own
            permissions.
          </p>
        </section>
      </div>
      <div className={s.profile}>
        <Invokers {...{ c, agent, edit }} />
        <section className={s.card}>
          <div>
            <h2>
              <MessagesSquare /> Agent communication
            </h2>
            <p>
              Contact allows messages. Each agent’s Invokable by settings
              determine who can start it.
            </p>
          </div>
          {others.length ? (
            <Choices
              label="Can contact"
              choices={others}
              selected={agent.contacts}
              change={(contacts) => edit({ contacts })}
            />
          ) : (
            <p>Add another agent to set up communication.</p>
          )}
          <div>
            <div className={s.label}>Can contact this agent</div>
            {links(incoming)}
          </div>
          <div>
            <div className={s.label}>Can invoke</div>
            {links(targets)}
          </div>
        </section>
      </div>
    </>
  );
}
