import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import s from "./Table.module.scss";

export type Choice = { id: string; name: string; color?: string };
export function Dot({ color }: { color?: string }) {
  return <span className={s.dot} style={{ background: color }} />;
}
export function Popup({
  label,
  description,
  selectFirst = false,
  panelLabel = "Edit " + label,
  triggerClass = s.trigger,
  width,
  trigger,
  children,
  save,
}: {
  label: string;
  description?: string;
  selectFirst?: boolean;
  panelLabel?: string;
  triggerClass?: string;
  width?: number;
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
  save?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const [open, set] = useState(false);
  return (
    <>
      <button
        aria-label={label}
        aria-description={description}
        aria-expanded={open}
        className={triggerClass}
        onClick={(e) => {
          if (selectFirst && e.detail === 1) {
            e.currentTarget.focus({ preventScroll: true });
            return;
          }
          const panel = ref.current!,
            r = e.currentTarget.getBoundingClientRect();
          const room = innerHeight - r.bottom;
          const below = room > 380 || room >= r.top;
          panel.style.setProperty(
            "--room",
            Math.max(80, (below ? room : r.top) - 10) + "px",
          );
          Object.assign(panel.style, {
            left:
              Math.max(6, Math.min(r.left, innerWidth - (width ?? 340) - 8)) +
              "px",
            top: below ? r.bottom + "px" : "auto",
            bottom: below ? "auto" : innerHeight - r.top + "px",
          });
          panel.showPopover();
          set(true);
        }}
      >
        {trigger}
      </button>
      <div
        aria-label={panelLabel}
        role="dialog"
        popover="auto"
        ref={ref}
        style={width ? { width: "min(" + width + "px, 96vw)" } : undefined}
        className={s.popup}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onBeforeToggle={(e) => {
          if (e.newState === "open") cancelled.current = false;
          else {
            set(false);
            if (!cancelled.current) save?.();
          }
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (
            e.key === "Escape" ||
            ((e.ctrlKey || e.metaKey) && e.key === "Enter")
          ) {
            e.preventDefault();
            cancelled.current = e.key === "Escape";
            const trigger = ref.current?.previousElementSibling;
            ref.current!.hidePopover();
            if (trigger instanceof HTMLElement)
              trigger.focus({ preventScroll: true });
          }
        }}
      >
        {open &&
          children(() => {
            const trigger = ref.current?.previousElementSibling;
            ref.current?.hidePopover();
            if (trigger instanceof HTMLElement)
              trigger.focus({ preventScroll: true });
          })}
      </div>
    </>
  );
}
export function LongText({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
}) {
  const draft = useRef(value);
  return (
    <Popup
      label={label}
      trigger={
        <span title={value}>
          {(label === "Views" ? value.replaceAll("\n", ", ") : value) || (
            <small>—</small>
          )}
        </span>
      }
      save={() => {
        if (draft.current !== value) change(draft.current);
      }}
    >
      {(close) => (
        <>
          <textarea
            autoFocus
            aria-label={label}
            defaultValue={value}
            ref={(el) => {
              if (el) draft.current = el.value;
            }}
            onChange={(e) => (draft.current = e.target.value)}
          />
          <footer>
            <small>⌘/Ctrl + Enter to save · Esc to cancel</small>
            <button onClick={close}>Save</button>
          </footer>
        </>
      )}
    </Popup>
  );
}
export function RecordPicker({
  choices,
  selected,
  change,
  label,
  single = false,
}: {
  single?: boolean;
  choices: Choice[];
  selected: string[];
  change: (id: string) => void;
  label: string;
}) {
  const chosen = choices.filter((o) => selected.includes(o.id));
  return (
    <Popup
      label={label}
      trigger={
        single ? (
          <span className={s.reference}>
            <Dot color={chosen[0]?.color} />
            <span>{chosen[0]?.name}</span>
            <ChevronDown />
          </span>
        ) : chosen.length ? (
          <>
            {chosen.slice(0, 2).map((o) => (
              <span className={s.chip} key={o.id} title={o.name}>
                <Dot color={o.color} />
                <span className={s.chipText}>{o.name}</span>
              </span>
            ))}
            {chosen.length > 2 && (
              <small
                title={chosen
                  .slice(2)
                  .map((o) => o.name)
                  .join(", ")}
              >
                +{chosen.length - 2}
              </small>
            )}
          </>
        ) : (
          <small>{label}</small>
        )
      }
    >
      {(close) => (
        <RecordOptions
          {...{ choices, label, selected }}
          change={(id) => {
            if (single) close();
            if (!single || id !== selected[0]) change(id);
          }}
        />
      )}
    </Popup>
  );
}

export function RecordOptions({
  label,
  selected,
  choices,
  change,
  create,
}: {
  label: string;
  selected: string[];
  choices: Choice[];
  change: (id: string) => void;
  create?: { noun: string; add: (name: string) => void; requireName?: boolean };
}) {
  const [query, set] = useState("");
  const name = query.trim();
  const options = choices.filter((o) =>
    o.name.toLowerCase().includes(name.toLowerCase()),
  );
  const match = options.find(
    (o) => o.name.trim().toLowerCase() === name.toLowerCase(),
  );
  const canCreate = create && !match && (!create.requireName || !!name);
  function navigate(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next =
        e.key === "ArrowDown"
          ? e.currentTarget.nextElementSibling
          : e.currentTarget.previousElementSibling;
      if (next instanceof HTMLElement) next.focus();
    }
  }
  return (
    <>
      <input
        autoFocus
        aria-label={"Search " + label}
        placeholder={
          create
            ? "Find or create " +
              (create.noun === "access level" ? "an " : "a ") +
              create.noun +
              "…"
            : "Search…"
        }
        value={query}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            if (options[0]) change((match ?? options[0]).id);
            else if (canCreate && name) create.add(name);
          }
          if (e.key === "ArrowDown")
            e.currentTarget.parentElement?.querySelector("button")?.focus();
        }}
      />
      {options.map((o) => (
        <button
          key={o.id}
          aria-pressed={selected.includes(o.id)}
          onKeyDown={navigate}
          onClick={() => change(o.id)}
        >
          <Check
            style={{
              visibility: selected.includes(o.id) ? "visible" : "hidden",
            }}
          />
          <Dot color={o.color} />
          {o.name}
        </button>
      ))}
      {canCreate ? (
        <button
          className={s.createOption}
          onKeyDown={navigate}
          onClick={() => create.add(name)}
        >
          <Plus />{" "}
          {name ? `Create ${create.noun} “${name}”` : "New " + create.noun}
        </button>
      ) : (
        !options.length && (
          <small>{choices.length ? "No matches" : "No options yet"}</small>
        )
      )}
    </>
  );
}
export function TextCell({
  value,
  label,
  change,
  placeholder = "—",
  numeric = false,
}: {
  value: string;
  label: string;
  change: (v: string) => void;
  placeholder?: string;
  numeric?: boolean;
}) {
  return (
    <input
      aria-label={label}
      key={value}
      type={numeric ? "number" : "text"}
      defaultValue={value}
      placeholder={placeholder}
      onBlur={(e) => {
        const v = e.target.value.trim();
        e.target.value = value;
        if (v !== value && (!numeric || v)) change(v);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
export function Select({
  value,
  label,
  choices,
  change,
}: {
  value: string;
  label: string;
  choices: Choice[];
  change: (v: string) => void;
}) {
  return (
    <div className={s.select}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {choices.map((o) => (
          <option value={o.id} key={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <ChevronDown />
    </div>
  );
}

export function navigateCells(e: KeyboardEvent<HTMLTableElement>) {
  const target = e.target as HTMLElement;
  if (
    target.closest("[popover]") ||
    (target.matches("select") &&
      !["ArrowLeft", "ArrowRight"].includes(e.key)) ||
    e.metaKey ||
    e.ctrlKey
  )
    return;
  const td = target.closest("td"),
    tr = td?.parentElement;
  if (!td || !tr) return;
  const input = target instanceof HTMLInputElement ? target : null;
  const dx = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0,
    dy = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (
    (!dx && !dy) ||
    (dx &&
      input?.type === "text" &&
      input.selectionStart !== (dx > 0 ? input.value.length : 0))
  )
    return;
  const rows = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>("tbody tr[data-row]"),
  );
  let index = rows.indexOf(tr);
  if (index === -1) return;
  let column = td.cellIndex;
  while (true) {
    index += dy;
    column += dx;
    const adjacent = rows[index]?.children[column];
    if (!adjacent) return;
    const dest =
      adjacent.querySelector<HTMLElement>("input:enabled, select:enabled") ??
      adjacent.querySelector("button:enabled");
    if (dest) {
      e.preventDefault();
      dest.focus({ preventScroll: true });
      dest.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
  }
}
