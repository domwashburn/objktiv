import { pathShortcut } from "./path";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, ArrowRight } from "lucide-react";
import type { Obj } from "../model";
import s from "./ui.module.scss";
export function Dialog({
  title,
  children,
  close,
  className = "",
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  className?: string;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = panel.current!;
    el.showModal();
    (
      el.querySelector<HTMLElement>("[data-default-focus]") ??
      el.querySelector<HTMLElement>("input,select,textarea")
    )?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={panel}
      className={s.dialog + " " + className}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === panel.current) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div>
        <header>
          {title}
          <button aria-label="Close dialog" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export type NameRequest = {
  title: string;
  value?: string;
  label: string;
  submit: string;
  save: (value: string) => void;
  validate?: (name: string) => string | undefined;
  remove?: () => void;
};
export function NameDialog({
  request: r,
  close,
}: {
  request: NameRequest;
  close: () => void;
}) {
  const [name, set] = useState(r.value ?? "");
  const error = r.validate?.(name.trim());
  return (
    <Dialog title={r.title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !error) {
            r.save(name.trim());
            close();
          }
        }}
      >
        <label>
          {r.label}
          <input
            required
            onFocus={(e) => e.target.select()}
            value={name}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        {error && <small role="alert">{error}</small>}
        <footer>
          {r.remove && (
            <button
              type="button"
              className={s.danger}
              onClick={() => {
                r.remove!();
                close();
              }}
            >
              Remove
            </button>
          )}
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className={s.primary} disabled={!!error || !name.trim()}>
            {r.submit}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
export function RelationshipDialog({
  objects,
  start,
  close,
  save,
}: {
  objects: Obj[];
  start: string;
  close: () => void;
  save: (from: string, to: string, label: string) => void;
}) {
  const [from, setFrom] = useState(start),
    [to, setTo] = useState(""),
    [label, setLabel] = useState("");
  return (
    <Dialog title="New relationship" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (from && to && from !== to) {
            save(from, to, label.trim());
            close();
          }
        }}
      >
        <div className={s.ends}>
          <label>
            From
            <select
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                if (to === e.target.value) setTo("");
              }}
            >
              {objects.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <ArrowRight />
          <label>
            To
            <select value={to} required onChange={(e) => setTo(e.target.value)}>
              <option disabled value="">
                Choose object
              </option>
              {objects
                .filter((o) => o.id !== from)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <label>
          Label
          <input
            placeholder="e.g. contains, belongs to"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button disabled={!to} className={s.primary}>
            Add relationship
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
export function Shortcuts({ close }: { close: () => void }) {
  return (
    <Dialog title="Keyboard & mouse" close={close}>
      {Object.entries({
        "Search and commands": "⌘ + / or Ctrl + /",
        "Filter sidebar": "/",
        "Rename in sidebar": "Double-click or F2",
        "Reorder sections": "Drag or Alt + ↑ / ↓",
        "Laser pointer": "L",
        "Pan the canvas": "Hold Space + drag",
        "Fit diagram": "Shift + 1",
        "Isolate path": pathShortcut,
        "Create an object": "Double-click canvas",
        "Expand selected record": "E",
        "Previous / next record": "Alt + ↑ / ↓",
        "Back in record path": "Alt + ←",
        "Finish editing record": "⌘ / Ctrl + Enter",
        "Edit a field": "Double-click field",
        "Connect objects": "⌘ or Ctrl + drag",
        "Move between cells": "Tab or arrows",
        "Save a long cell": "⌘ / Ctrl + Enter",
        "Cancel or close": "Esc",
        "Undo / redo": "⌘ / Ctrl + Z / ⇧ Z",
        "Show shortcuts": "?",
      }).map(([label, key]) => (
        <div className={s.shortcut} key={label}>
          {label}
          <kbd>{key}</kbd>
        </div>
      ))}
    </Dialog>
  );
}
