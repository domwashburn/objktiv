import { useId, useState, useRef } from "react";
import s from "./ui.module.scss";

export function Rename({
  label,
  value,
  validate,
  allowEmpty,
  hint,
  save,
  close,
}: {
  label: string;
  value: string;
  validate?: (next: string) => string | undefined;
  allowEmpty?: boolean;
  hint?: string;
  save: (next: string) => void;
  close: (restoreFocus?: string) => void;
}) {
  const [draft, set] = useState(value);
  const done = useRef(false);
  const next = draft.trim();
  const error = !next && !allowEmpty ? "Enter a name" : validate?.(next);
  const message = useId();
  function finish(commit: boolean, keyboard = false) {
    if (done.current) return;
    done.current = true;
    close(keyboard ? (commit && !error ? next : value) : undefined);
    if (commit && !error && next !== value) save(next);
  }
  return (
    <div
      className={s.rename + " nodrag nopan nowheel"}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <input
        autoFocus
        aria-label={label}
        value={draft}
        aria-invalid={!!error}
        aria-describedby={error || hint ? message : undefined}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            if (e.key === "Escape") finish(false, true);
            else if (!error) finish(true, true);
          }
        }}
      />
      {(error || hint) && (
        <small id={message} role={error ? "alert" : undefined}>
          {error || hint}
        </small>
      )}
    </div>
  );
}
