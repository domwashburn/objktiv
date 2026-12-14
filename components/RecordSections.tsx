import { type MouseEvent, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import {
  assignPermissions,
  gated,
  operations,
  permissionsFor,
  principals,
  qualifies,
} from "../access";
import { item, reconcile, withItems } from "../modeling";
import { split, type Model, type Obj } from "../model";
import s from "./RecordSections.module.scss";

type Props = { model: Model; o: Obj; change: (model: Model) => void };
// Let the click land before blur commits a rename and reflows the chips.
function holdFocus(event: MouseEvent<HTMLButtonElement>) {
  if (document.activeElement?.classList.contains(s.editor))
    event.preventDefault();
}

function Section({
  group,
  title,
  children,
  summary,
  add,
  noun,
  adding,
}: {
  group: string;
  title: string;
  children: ReactNode;
  summary: string;
  add?: (button: HTMLButtonElement) => void;
  noun?: string;
  adding?: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className={s.field} data-group={group}>
      <button
        className={s.label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {title}
        <ChevronDown />
      </button>
      <div className={s.value}>
        {open ? children : <span className={s.summary}>{summary}</span>}
        {add && (
          <div className={s.slot}>
            <button
              className={s.add}
              onMouseDown={holdFocus}
              onClick={(event) => {
                setOpen(true);
                add(event.currentTarget);
              }}
            >
              <Plus /> Add {noun}
            </button>
            {adding}
          </div>
        )}
      </div>
    </section>
  );
}

export function Items({
  model,
  o,
  change,
  group,
}: Props & { group: "actions" | "views" }) {
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [editing, edit] = useState<number>();
  const actions = group === "actions";
  const title = actions ? "Actions" : "Views";
  const noun = actions ? "action" : "view";
  const names = split(o[group]);
  function update(index: number, value?: string) {
    edit(undefined);
    if (value === undefined || value === names[index]) return;
    // New objects and linked drafts may not have table rows yet.
    const rows = reconcile(model.objects, model.tables![group], group);
    const current = rows.filter((row) => row.object === o.id)[index];
    const next = split(value);
    let order = rows.reduce((n, row) => Math.max(n, row.order ?? 0), 0);
    const replacements = next.map((name, i) =>
      current && i === 0
        ? { ...current, name }
        : item(o.id, name, actions, ++order),
    );
    rows.splice(
      current ? rows.indexOf(current) : rows.length,
      current ? 1 : 0,
      ...replacements,
    );
    change(withItems(model, group, rows));
  }
  function start(index: number, button: HTMLButtonElement) {
    if (
      document.activeElement instanceof HTMLInputElement &&
      document.activeElement.classList.contains(s.editor)
    )
      document.activeElement.blur();
    trigger.current = button;
    edit(index);
  }
  function input(index: number) {
    if (editing !== index) return null;
    const label =
      index === names.length
        ? "New " + noun
        : actions
          ? "Action name"
          : "View name";
    return (
      <input
        className={s.editor}
        aria-label={label}
        placeholder={index === names.length ? label : undefined}
        autoFocus
        defaultValue={names[index] ?? ""}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) =>
          update(index, event.currentTarget.value.trim() || undefined)
        }
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" || event.key === "Escape") {
            event.preventDefault();
            if (event.key === "Escape") edit(undefined);
            else event.currentTarget.blur();
            const button = trigger.current;
            requestAnimationFrame(() => button?.focus({ preventScroll: true }));
          }
        }}
      />
    );
  }
  return (
    <Section
      group={group}
      title={title}
      summary={names.join(", ")}
      noun={noun}
      add={(button) => start(names.length, button)}
      adding={input(names.length)}
    >
      <ul className={s.items} aria-label={title}>
        {names.map((name, i) => (
          <li key={i} className={s.slot}>
            <button
              title={"Rename " + noun}
              onMouseDown={holdFocus}
              onClick={(event) => start(i, event.currentTarget)}
            >
              {name}
            </button>
            <button
              aria-label={"Remove " + noun + " " + name}
              onClick={() => update(i, "")}
            >
              <X />
            </button>
            {input(i)}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Permissions({
  model,
  o,
  change,
  group,
  assigned,
}: Props & { group: "attributes" | "roles"; assigned: Set<string> }) {
  const t = model.tables!;
  const roles = group === "roles";
  const eligible = roles && gated(o);
  const entries = eligible
    ? t.roles.filter((r) => qualifies(o, r))
    : principals(t, o)[group];
  const order = t.cardOrder?.[o.id]?.[group] ?? [];
  const rank = (id: string) =>
    order.includes(id) ? order.indexOf(id) : order.length;
  entries.sort((a, b) => rank(a.id) - rank(b.id));
  const empty = eligible
    ? "No eligible roles"
    : roles
      ? "No active roles"
      : "No active access levels";
  const [editing, edit] = useState<string>();
  const current = entries.find((entry) => entry.id === editing);
  const selected = current ? permissionsFor(current, o.id) : [];
  const title = roles ? "Roles" : "Access";
  return (
    <Section
      group={group}
      title={title}
      summary={entries.map((entry) => entry.name).join(", ") || empty}
    >
      {!entries.length && <span className={s.empty}>{empty}</span>}
      {entries.map((entry) => {
        const ops = permissionsFor(entry, o.id);
        const description = eligible
          ? "Access level required"
          : ops.length === operations.length
            ? "All permissions"
            : ops.join(", ") ||
              (assigned.has(entry.id) ? "Actions only" : "No permissions");
        const content = (
          <>
            <i style={{ background: entry.color }} />
            {entry.name}
            <small>
              {ops.length > 2 && ops.length < operations.length && !eligible
                ? ops.length + " permissions"
                : description}
            </small>
          </>
        );
        return eligible ? (
          <span key={entry.id} className={s.person}>
            {content}
          </span>
        ) : (
          <button
            key={entry.id}
            className={s.person}
            title={description}
            aria-label={"Edit permissions for " + entry.name}
            aria-expanded={entry.id === editing}
            onClick={() => edit(editing === entry.id ? undefined : entry.id)}
          >
            {content}
          </button>
        );
      })}
      {current && !eligible && (
        <div className={s.permissions}>
          <strong>{current.name} permissions</strong>
          {operations.map((op) => {
            const active = selected.includes(op);
            return (
              <button
                key={op}
                aria-label={current.name + " · " + op}
                aria-pressed={active}
                onClick={() =>
                  change(
                    assignPermissions(
                      model,
                      o,
                      group,
                      current.name,
                      active
                        ? selected.filter((x) => x !== op)
                        : [...selected, op],
                      current.id,
                    ),
                  )
                }
              >
                {op}
              </button>
            );
          })}
        </div>
      )}
    </Section>
  );
}
