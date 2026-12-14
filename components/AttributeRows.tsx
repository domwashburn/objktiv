import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import {
  fillDefaults,
  key,
  maxAttributeLevels,
  starterFields,
  uid,
  uniqueValues,
  type Field,
} from "../model";
import { flatten } from "../structure";
import { CardRows } from "./CardRows";
import { Overlay, RowTools } from "./RowTools";
import s from "./CardSections.module.scss";
import ui from "./ui.module.scss";

export type AttributeEdit = Pick<Field, "id" | "name"> & {
  fresh?: boolean;
  parent?: string;
};
type Update = (rows: Field[]) => void;
type Choices = { field: Field; replace: (field: Field) => void };

export function AttributeRows({
  fields,
  preview,
  owner,
  save,
  editing,
  edit,
}: {
  fields: Field[];
  preview?: boolean;
  owner: string;
  save: Update;
  editing?: AttributeEdit;
  edit: (next?: AttributeEdit) => void;
}) {
  const [folded, fold] = useState(
    () => new Set(fields.filter((x) => x.preset).map((x) => x.id)),
  );
  const [choices, showChoices] = useState<Choices>();
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
    input.current?.scrollIntoView({ block: "nearest" });
  }, [editing?.id]);

  function expand(id: string, open = true) {
    const next = new Set(folded);
    if (open) next.delete(id);
    else next.add(id);
    fold(next);
  }
  function add(parent?: string) {
    if (parent) expand(parent);
    edit({ fresh: true, id: uid(), name: "", parent });
  }

  // A group owns one sortable list. Updating it replaces just that branch,
  // so dragging a parent moves the whole group and never changes its depth.
  function list(
    rows: Field[],
    update: Update,
    level: number,
    parent?: Field,
  ): ReactNode {
    const visible =
      editing?.fresh && editing.parent === parent?.id
        ? [...rows, { id: editing.id, name: editing.name }]
        : rows;
    if (!visible.length) return null;
    const canNest = level < maxAttributeLevels;
    function replace(field: Field) {
      update(rows.map((x) => (x.id === field.id ? field : x)));
    }
    function finish(field: Field, again = false) {
      const name = editing?.name.trim();
      if (!editing || !name) return edit();
      if (editing.fresh) {
        update([...rows, { id: editing.id, name }]);
        if (again) return add(parent?.id);
      } else if (field.name !== name) {
        replace({ ...field, name });
      }
      edit();
    }
    function row(field: Field) {
      const { id, name } = field;
      const count = flatten(field.children ?? []).length;
      const valueCount = field.allowedValues?.length ?? 0;
      const editValues = () => showChoices({ field, replace });
      const rename = () => edit({ id, name, parent: parent?.id });
      const options: [string, () => void][] = [["Rename", rename]];
      const status = parent?.preset === "state" && key(field) === "status";
      if (canNest && !valueCount && !status)
        options.push(["Add sub-attribute", () => add(id)]);
      if (!field.preset && !count && parent?.preset !== "metadata")
        options.push(["Allowed values", editValues]);
      if (!parent && field.preset)
        options.push([
          "Fill with defaults",
          () => {
            const next = structuredClone(field);
            if (fillDefaults(next)) replace(next);
            expand(id);
          },
        ]);
      if (editing?.id === id)
        return (
          <div className={s.editing}>
            <input
              ref={input}
              aria-label={editing.fresh ? "New attribute" : "Attribute name"}
              value={editing.name}
              onChange={(e) => edit({ ...editing, name: e.target.value })}
              onBlur={() => finish(field)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape") {
                  e.preventDefault();
                  edit();
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  finish(field, true);
                }
              }}
            />
          </div>
        );
      return (
        <>
          {count > 0 && (
            <button
              className={s.toggle}
              aria-label={"Toggle " + name}
              aria-expanded={!folded.has(id)}
              onClick={() => expand(id, folded.has(id))}
            >
              <ChevronRight />
            </button>
          )}
          <button
            className={s.cell}
            onDoubleClick={rename}
            onClick={(e) => e.currentTarget.focus({ preventScroll: true })}
            onKeyDown={(e) => {
              if (e.key === "F2" || e.key === "Enter") {
                e.preventDefault();
                rename();
              }
            }}
          >
            {name}
          </button>
          {preview && count > 0 && folded.has(id) && (
            <button
              className={s.preview}
              aria-label={"Expand " + name}
              onClick={() => expand(id, true)}
            >
              {field.children?.map((child) => child.name).join(", ")}
            </button>
          )}
          {valueCount > 0 && (
            <button
              className={s.scope}
              aria-label={"Allowed values for " + name}
              title={field.allowedValues?.join(", ")}
              onClick={editValues}
            >
              {valueCount} {valueCount === 1 ? "value" : "values"}
            </button>
          )}
          <RowTools
            name={name}
            noun="attribute"
            verb="Delete"
            options={options}
            detail={
              "“" +
              name +
              "”" +
              (count
                ? " and " + count + " sub-attribute" + (count === 1 ? "" : "s")
                : "") +
              " will be removed from " +
              owner +
              "."
            }
            remove={() => update(rows.filter((x) => x.id !== id))}
          />
        </>
      );
    }
    return (
      <CardRows
        title={parent ? parent.name + " sub-attributes" : "Attributes"}
        rows={visible}
        reorder={editing?.fresh ? undefined : update}
        subrows={
          canNest
            ? (field) =>
                folded.has(field.id)
                  ? null
                  : list(
                      field.children ?? [],
                      (children) => replace({ ...field, children }),
                      level + 1,
                      field,
                    )
            : undefined
        }
      >
        {row}
      </CardRows>
    );
  }

  return (
    <>
      {list(fields, save, 1) ?? (
        <button className={s.empty} onClick={() => add()}>
          Add an attribute…
        </button>
      )}
      {(["metadata", "state"] as const).some(
        (p) =>
          !fields.some(
            (x) => x.preset === p || x.name.trim().toLowerCase() === p,
          ),
      ) && (
        <button
          className={s.manage}
          onClick={() => save(starterFields(fields))}
        >
          Add missing starter groups
        </button>
      )}
      {choices && (
        <AllowedValues {...choices} close={() => showChoices(undefined)} />
      )}
    </>
  );
}

function AllowedValues({
  field,
  replace,
  close,
}: Choices & { close: () => void }) {
  const current = field.allowedValues ?? [];
  const [text, set] = useState(current.join("\n"));
  return (
    <Overlay title={"Allowed values for " + field.name} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const values = uniqueValues(text.split("\n"));
          if (values.join("\n") !== current.join("\n"))
            replace({
              ...field,
              allowedValues: values.length ? values : undefined,
            });
          close();
        }}
      >
        <label>
          One value per line
          <textarea
            rows={5}
            value={text}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className={ui.primary}>Save</button>
        </footer>
      </form>
    </Overlay>
  );
}
