import { Scan } from "lucide-react";
import {
  neighbors,
  recordSources,
  scopeNames,
  type AgentScope,
} from "../agentScope";
import { AgentField, Choices, type EditorProps } from "./AgentFields";
import s from "./Agents.module.scss";

const descriptions = {
  system:
    "Across the model. Only actions you grant in Permissions are available.",
  section:
    "Only objects in one section, including objects moved into it later.",
  object: "Any record of one object type, subject to its permissions.",
  instance: "One record per run. Choose how the agent finds that record.",
};

export function Scope({ c, agent, edit }: EditorProps) {
  const { scope } = agent;
  const { objects, links } = c.m;
  const { sections } = c.m.tables!;
  const object = "object" in scope ? scope.object : "";
  const linked = neighbors(links, object);
  const choices = objects.filter((o) => linked.has(o.id));
  const change = (next: AgentScope) => edit({ scope: next });
  function switchScope(kind: AgentScope["kind"]) {
    switch (kind) {
      case "system":
        return change({ kind });
      case "section":
        return change({ kind, section: "" });
      case "object":
        return change({ kind, object });
      case "instance":
        return change({
          kind,
          object,
          source: "current",
          recordId: "",
          related: [],
        });
    }
  }
  return (
    <section className={s.card} aria-label="Operating scope">
      <h2>
        <Scan /> Scope
      </h2>
      <div>
        <select
          id="scope"
          className={s.scope}
          aria-label="Scope"
          value={scope.kind}
          onChange={(e) => switchScope(e.target.value as AgentScope["kind"])}
        >
          {Object.entries(scopeNames).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
        <p>{descriptions[scope.kind]}</p>
      </div>
      {scope.kind === "section" && (
        <label className={s.field}>
          Section
          <select
            aria-label="Section"
            value={scope.section}
            onChange={(e) => change({ ...scope, section: e.target.value })}
          >
            <option value="">
              {sections.length
                ? "Choose a section"
                : "Add a section to the model first"}
            </option>
            {sections.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {"object" in scope && (
        <label className={s.field}>
          Object type
          <select
            aria-label="Object type"
            value={object}
            onChange={(e) =>
              change(
                scope.kind === "instance"
                  ? {
                      ...scope,
                      object: e.target.value,
                      related: [],
                      recordId: "",
                    }
                  : { ...scope, object: e.target.value },
              )
            }
          >
            <option value="">
              {objects.length
                ? "Choose an object"
                : "Add an object to the model first"}
            </option>
            {objects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
                {o.section && " · " + o.section}
              </option>
            ))}
          </select>
        </label>
      )}
      {scope.kind === "instance" && (
        <>
          <label className={s.field}>
            Record source
            <select
              aria-label="Record source"
              value={scope.source}
              onChange={(e) =>
                change({
                  ...scope,
                  source: e.target.value as typeof scope.source,
                  recordId: "",
                })
              }
            >
              {Object.entries(recordSources).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {scope.source === "fixed" && (
            <AgentField
              label="Record ID"
              placeholder="ID in the source system"
              value={scope.recordId}
              change={(recordId, more) =>
                edit({ scope: { ...scope, recordId } }, more)
              }
            />
          )}
          {!!choices.length && (
            <div>
              <Choices
                label="Include related records"
                choices={choices}
                selected={scope.related}
                change={(related) => change({ ...scope, related })}
              />
              <p>
                Only records directly linked to this instance. Each type still
                needs its own permissions.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
