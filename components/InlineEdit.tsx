import { useRef } from "react";
import s from "./ui.module.scss";

export function InlineEdit({
  value,
  label,
  finish,
  multiline = false,
}: {
  value: string;
  label: string;
  finish: (value?: string) => void;
  multiline?: boolean;
}) {
  const done = useRef(false);
  function end(text?: string) {
    if (done.current) return;
    done.current = true;
    finish(text?.trim());
  }
  const Control = multiline ? "textarea" : "input";
  return (
    <Control
      className={s.inline + " nodrag nopan nowheel"}
      aria-label={label}
      placeholder={label}
      defaultValue={value}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          end();
        }
        if (e.key === "Enter" && !(multiline && e.shiftKey)) {
          e.preventDefault();
          end(e.currentTarget.value);
        }
      }}
      onBlur={(e) => end(e.currentTarget.value)}
    />
  );
}
