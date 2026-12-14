import {
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Ellipsis } from "lucide-react";
import { Popup } from "./Cells";
import { Dialog } from "./Workspace";
import ui from "./ui.module.scss";
import s from "./Structure.module.scss";

// Keep nested dialogs outside card clipping, node gestures and record editor styles.
export function Overlay({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return createPortal(
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Dialog title={title} close={close} className={s.modal}>
        {children}
      </Dialog>
    </div>,
    document.querySelector("." + ui.app) ?? document.body,
  );
}

export function rowProps(name: string) {
  return {
    "data-entry": name,
    tabIndex: 0,
    onClick(e: MouseEvent<HTMLElement>) {
      e.stopPropagation();
      if (!(e.target as HTMLElement).closest("button,input,textarea,select"))
        e.currentTarget.focus({ preventScroll: true });
    },
    onDoubleClick(e: MouseEvent) {
      e.stopPropagation();
    },
    onKeyDown(e: KeyboardEvent<HTMLElement>) {
      const target = e.target as HTMLElement;
      if (
        !e.currentTarget.contains(target) ||
        target.closest(
          "input,textarea,select,[contenteditable=true], [popover]",
        )
      )
        return;
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        target.blur();
      }
      if ((e.key === "Backspace" || e.key === "Delete") && !e.repeat) {
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget
          .querySelector<HTMLButtonElement>("[data-request-removal]")
          ?.click();
      }
    },
  };
}

export function RowTools({
  name,
  noun,
  detail,
  remove,
  options = [],
  verb = "Remove",
}: {
  name: string;
  noun: string;
  detail: string;
  remove: () => void;
  options?: [string, () => void][];
  verb?: string;
}) {
  const [anchor, set] = useState<HTMLElement>();
  const close = () => {
    set(undefined);
    requestAnimationFrame(() => anchor?.focus({ preventScroll: true }));
  };
  function confirm() {
    const list = anchor?.closest("[data-rows]");
    const index = Array.from(
      list?.querySelectorAll("[data-entry]") ?? [],
    ).findIndex((x) => x === anchor);
    const heading = anchor
      ?.closest("[data-group]")
      ?.querySelector<HTMLElement>("button");
    set(undefined);
    remove();
    requestAnimationFrame(() => {
      const rows = list?.querySelectorAll<HTMLElement>("[data-entry]");
      (rows?.[index] ?? rows?.[index - 1] ?? heading)?.focus({
        preventScroll: true,
      });
    });
  }
  return (
    <>
      <button
        hidden
        style={{ display: "none" }}
        data-request-removal
        onClick={(e) =>
          set(e.currentTarget.closest<HTMLElement>("[data-entry]")!)
        }
      />
      <Popup
        width={218}
        triggerClass={s.more}
        label={"Options for " + name}
        trigger={<Ellipsis />}
      >
        {(hide) => (
          <div className={s.menu}>
            {options.map(([label, act]) => (
              <button
                key={label}
                onClick={() => {
                  hide();
                  act();
                }}
              >
                {label}
              </button>
            ))}
            <button
              className={s.remove}
              onClick={(e) => {
                const row =
                  e.currentTarget.closest<HTMLElement>("[data-entry]")!;
                hide();
                set(row);
              }}
            >
              {verb} {noun}
            </button>
          </div>
        )}
      </Popup>
      {anchor && (
        <Overlay title={verb + " " + noun + "?"} close={close}>
          <p>{detail}</p>
          <footer>
            <button data-default-focus onClick={close}>
              Cancel
            </button>
            <button
              className={s.destructive + " " + ui.primary}
              onClick={confirm}
            >
              {verb}
            </button>
          </footer>
        </Overlay>
      )}
    </>
  );
}
