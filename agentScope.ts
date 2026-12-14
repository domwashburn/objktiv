import type { Link, Model, Obj } from "./model";

export const scopeNames = {
  system: "System",
  section: "Section",
  object: "Object type",
  instance: "Object instance",
};
export const recordSources = {
  current: "Current record",
  trigger: "Record supplied by the trigger",
  user: "Record selected by the user",
  fixed: "Fixed record ID",
};
export type AgentScope =
  | { kind: "system" }
  | { kind: "section"; section: string }
  | { kind: "object"; object: string }
  | {
      kind: "instance";
      object: string;
      source: keyof typeof recordSources;
      recordId: string;
      related: string[];
    };

// Scope can follow one explicit relationship in either direction.
export function neighbors(links: Link[], id: string) {
  const ids = new Set<string>();
  for (const link of links) {
    if (link.source === id) ids.add(link.target);
    if (link.target === id) ids.add(link.source);
  }
  ids.delete(id);
  return ids;
}

export function normalizeScope(
  scope: AgentScope | undefined,
  objects: Set<string>,
  sections: Set<string>,
  links: Link[],
): AgentScope {
  // Leave a missing target unassigned so deletion never broadens scope.
  if (!scope || scope.kind === "system") return { kind: "system" };
  if (scope.kind === "section")
    return {
      kind: "section",
      section: sections.has(scope.section) ? scope.section : "",
    };
  const object = objects.has(scope.object) ? scope.object : "";
  if (scope.kind === "object") return { kind: "object", object };
  const linked = neighbors(links, object);
  return {
    kind: "instance",
    object,
    source: Object.hasOwn(recordSources, scope.source)
      ? scope.source
      : "current",
    recordId: typeof scope.recordId === "string" ? scope.recordId : "",
    related: Array.isArray(scope.related)
      ? [...new Set(scope.related.filter((id) => linked.has(id)))]
      : [],
  };
}

export function resolveScope(
  m: Model,
  scope: AgentScope,
): {
  label: string;
  objects: Obj[];
  target?: string;
  issue?: string;
} {
  const name = scopeNames[scope.kind];
  const missing = (issue: string) => ({ label: name, objects: [], issue });
  if (scope.kind === "system") return { label: name, objects: m.objects };
  if (scope.kind === "section") {
    const section = m.tables!.sections.find((s) => s.id === scope.section);
    if (!section) return missing("Choose a section in Definition & triggers.");
    return {
      label: name + " · " + section.name,
      target: section.name,
      objects: m.objects.filter((o) => o.section === section.name),
    };
  }
  const root = m.objects.find((o) => o.id === scope.object);
  if (!root) return missing("Choose an object in Definition & triggers.");
  if (scope.kind === "object")
    return {
      label: name + " · " + root.name,
      target: root.name,
      objects: [root],
    };
  if (scope.source === "fixed" && !scope.recordId.trim())
    return missing("Enter a record ID in Definition & triggers.");
  return {
    label:
      root.name +
      " · " +
      (scope.source === "fixed"
        ? "ID " + scope.recordId
        : recordSources[scope.source]),
    objects: [root, ...m.objects.filter((o) => scope.related.includes(o.id))],
  };
}
