import { type ReactNode, useState, useMemo } from "react";
import {
  ArrowUpRight,
  Box,
  ChevronRight,
  ChevronDown,
  ListTree,
  Plus,
  Waypoints,
  X,
} from "lucide-react";
import {
  key,
  uid,
  type LocalObject,
  type Link,
  type Obj,
  type Model,
} from "../model";
import {
  addRelated,
  relatedObjects,
  relatedSearch,
  updateRelated,
  ownerNames,
  connectEntries,
  patchObject,
} from "../structure";
import { Overlay, RowTools, rowProps } from "./RowTools";
import { AttributeRows, type AttributeEdit } from "./AttributeRows";
import { Rename } from "./Rename";
import s from "./Structure.module.scss";
import ui from "./ui.module.scss";
import card from "./CardSections.module.scss";

type Props = {
  model: Model;
  o: Obj;
  change: (m: Model) => void;
  go: (id: string) => void;
  draft?: boolean;
};
export function Structure(
  props: Props & {
    children?: ReactNode;
    cardMode?: boolean;
    shared?: boolean;
    readOnly?: boolean;
    only?: "fields" | "related";
    attributePreview?: string;
    linkedEditor?: {
      connect: (close: () => void) => ReactNode;
      rows: (links: Link[]) => ReactNode;
    };
  },
) {
  const { model, o, change, go, cardMode, only, linkedEditor } = props;
  const [task, open] = useState<Task>();
  const [editing, edit] = useState<AttributeEdit>();
  const [rename, setRename] = useState<LocalObject>();
  const [connecting, setConnecting] = useState(false);
  const [localShown, setShown] = useState({
    fields: !!linkedEditor,
    related: !!linkedEditor,
  });
  const shown = props.shared
    ? { fields: !!o.openSections?.fields, related: !!o.openSections?.related }
    : localShown;
  function show(next: typeof localShown) {
    if (props.shared)
      change(
        patchObject(model, o.id, {
          openSections: { ...o.openSections, ...next },
        }),
      );
    else setShown(next);
  }
  const links =
    only === "fields"
      ? []
      : model.links.filter((l) => l.source === o.id || l.target === o.id);
  const locals = o.localObjects ?? [];
  const shared = useMemo(
    () =>
      shown.related && only !== "fields" && o.localObjects?.length
        ? relatedObjects(model)
        : [],
    [shown.related, only, o.localObjects, model],
  );
  const other = (l: Link) =>
    model.objects.find(
      (x) => x.id === (l.source === o.id ? l.target : l.source),
    )!;
  function section(id: "fields" | "related") {
    const related = id === "related";
    const Icon = related ? Waypoints : ListTree;
    const title = related ? "Related Objects" : "Attributes";
    const names = related
      ? [
          ...locals.map((x) => x.name),
          ...links.map((l) => l.localName || other(l).name),
        ]
      : (o.fields ?? []).map((x) => x.name);
    const connect = related && linkedEditor?.connect;
    const action = connect
      ? connecting
        ? "Close"
        : "Link or create"
      : related
        ? "Add related object"
        : "Add attribute";
    function add() {
      show({ ...shown, [id]: true });
      if (connect) setConnecting(!connecting);
      else if (related) open({ kind: "add" });
      else edit({ id: uid(), name: "", fresh: true });
    }
    return (
      <div className={card.section} data-group={id}>
        {linkedEditor ? (
          <div className={s.heading}>
            <button
              aria-expanded={shown[id]}
              onClick={() => {
                if (related) setConnecting(false);
                show({ ...shown, [id]: !shown[id] });
              }}
            >
              {related ? "Related objects" : title} <ChevronDown />
            </button>
            <button
              aria-expanded={connect ? connecting : undefined}
              onClick={add}
            >
              {connect && connecting ? <X /> : <Plus />}
              {action}
            </button>
          </div>
        ) : (
          <div className={card.line}>
            <button
              className={card.heading + " nodrag"}
              aria-expanded={shown[id]}
              aria-label={title}
              onClick={() => {
                show({ ...shown, [id]: !shown[id] });
              }}
            >
              <ChevronRight />
              <Icon />
              {title}
              <small>{names.length}</small>
            </button>
            <span className={card.summary} title={names.join(", ")}>
              {!related && props.attributePreview !== undefined
                ? props.attributePreview
                : !shown[id] && names.join(", ")}
            </span>
            <button
              className={card.plus + " nodrag"}
              aria-label={action}
              onClick={add}
            >
              <Plus />
            </button>
          </div>
        )}
        {shown[id] && (
          <div className={card.details + " nodrag nopan nowheel"}>
            {connect && connecting && connect(() => setConnecting(false))}
            {connect && !connecting && !names.length && (
              <div className={s.placeholder}>No related objects yet</div>
            )}
            {!related ? (
              <AttributeRows
                preview={!!linkedEditor}
                fields={o.fields ?? []}
                owner={o.name}
                save={(fields) => change(patchObject(model, o.id, { fields }))}
                editing={editing}
                edit={edit}
              />
            ) : (
              <ul className={s.rows} aria-label={title} data-rows>
                {locals.map((x) => {
                  const start = () => setRename(x);
                  const owners = shared.find(({ entry }) => entry.id === x.id)
                    ?.owners ?? [o];
                  const multiple = owners.length > 1;
                  const cardExists = model.objects.some(
                    (target) => target.id !== o.id && key(target) === key(x),
                  );
                  return (
                    <li key={x.id} {...rowProps(x.name)}>
                      <Box />
                      {rename?.id === x.id ? (
                        <Rename
                          label="Related object name"
                          value={x.name}
                          hint={
                            multiple
                              ? "Renames this on " + ownerNames(owners)
                              : undefined
                          }
                          validate={(name) => {
                            const { exactCards, exactShared } = relatedSearch(
                              model,
                              name,
                              shared,
                            );
                            if (exactCards.length)
                              return "A card already has this name.";
                            if (
                              exactShared.some(({ entry }) => entry.id !== x.id)
                            )
                              return "Another related object has this name.";
                          }}
                          close={() => setRename(undefined)}
                          save={(name) =>
                            change(updateRelated(model, { ...x, name }))
                          }
                        />
                      ) : (
                        <>
                          <button
                            className={s.name}
                            title={[
                              x.definition,
                              "Used by " + ownerNames(owners),
                            ]
                              .filter(Boolean)
                              .join("\n")}
                            onDoubleClick={start}
                            onKeyDown={(e) => {
                              if (e.key === "F2" || e.key === "Enter") {
                                e.preventDefault();
                                start();
                              }
                            }}
                            onClick={(e) =>
                              e.currentTarget.focus({ preventScroll: true })
                            }
                          >
                            {x.name}
                          </button>
                          {cardExists && !props.readOnly ? (
                            <button
                              className={s.linkCard}
                              onClick={() => open({ kind: "link", local: x })}
                            >
                              Link card
                            </button>
                          ) : (
                            <small title={"Used by " + ownerNames(owners)}>
                              {cardExists ? "" : "No card"}
                            </small>
                          )}
                        </>
                      )}
                      <RowTools
                        name={x.name}
                        noun="related object"
                        detail={
                          "Remove “" +
                          x.name +
                          "” from " +
                          o.name +
                          "?" +
                          (multiple
                            ? " It will remain on " +
                              ownerNames(owners.filter((y) => y.id !== o.id)) +
                              "."
                            : "")
                        }
                        remove={() =>
                          change(
                            patchObject(model, o.id, {
                              localObjects: locals.filter((y) => y.id !== x.id),
                            }),
                          )
                        }
                        options={[
                          ["Rename", start],
                          [
                            "Edit definition",
                            () => open({ kind: "definition", local: x }),
                          ],
                          [
                            "Create card",
                            () => open({ kind: "convert", local: x }),
                          ],
                          [
                            "Link existing card",
                            () => open({ kind: "link", local: x }),
                          ],
                          [
                            "Group with others",
                            () => open({ kind: "group", local: x }),
                          ],
                        ]}
                      />
                    </li>
                  );
                })}
                {!linkedEditor &&
                  links.map((l) => {
                    const target = other(l),
                      name = l.localName
                        ? l.source === o.id
                          ? l.localName
                          : target.name + " · " + l.localName
                        : target.name;
                    const alias = () => open({ kind: "alias", link: l });
                    return (
                      <li key={l.id} {...rowProps(name)}>
                        <Box />
                        <button
                          className={s.name}
                          title={l.relationshipNotes || l.label || name}
                          onDoubleClick={alias}
                          onClick={(e) =>
                            e.currentTarget.focus({ preventScroll: true })
                          }
                        >
                          {name}
                        </button>
                        {l.source === o.id && name !== target.name && (
                          <small>{target.name}</small>
                        )}
                        <button
                          aria-label={"Open " + target.name}
                          onClick={() => go(target.id)}
                        >
                          <ArrowUpRight />
                        </button>
                        <RowTools
                          name={name}
                          noun="relationship"
                          detail={
                            "Remove “" +
                            name +
                            "” from " +
                            o.name +
                            "? The " +
                            target.name +
                            " object and its other relationships will be preserved."
                          }
                          remove={() =>
                            change({
                              ...model,
                              links: model.links.filter((y) => y.id !== l.id),
                            })
                          }
                          options={[
                            ["Open object", () => go(target.id)],
                            ["Rename locally", alias],
                            ["Edit relationship", () => go(l.id)],
                          ]}
                        />
                      </li>
                    );
                  })}
                {!linkedEditor && !names.length && (
                  <li>
                    {props.readOnly ? (
                      <span>No related objects</span>
                    ) : (
                      <button onClick={add}>Add a related object…</button>
                    )}
                  </li>
                )}
              </ul>
            )}
            {related && linkedEditor?.rows(links)}
          </div>
        )}
      </div>
    );
  }
  const content = (
    <>
      {only !== "related" && section("fields")}
      {props.children}
      {only !== "fields" && section("related")}
      {task && (
        <EntryDialog {...props} task={task} close={() => open(undefined)} />
      )}
    </>
  );
  return cardMode ? (
    content
  ) : (
    <div
      className={card.groups + " " + (linkedEditor ? s.editor : s.block)}
      data-editor={linkedEditor ? "" : undefined}
    >
      {content}
    </div>
  );
}

type Task =
  | { kind: "add" }
  | { kind: "link" | "group" | "convert" | "definition"; local: LocalObject }
  | { kind: "alias"; link: Link };

function EntryDialog({
  task,
  close,
  model,
  o,
  change,
  draft,
}: Props & { task: Task; close: () => void }) {
  const local = "local" in task ? task.local : undefined;
  const link = task.kind === "alias" ? task.link : undefined;
  const [term, setTerm] = useState(
    link?.localName ??
      (task.kind === "convert" || task.kind === "link" ? task.local.name : ""),
  );
  const [definition, setDefinition] = useState(
    link?.relationshipNotes ?? local?.definition ?? "",
  );
  const [selected, select] = useState(new Set(local ? [local.id] : []));
  const adding = task.kind === "add";
  const group = task.kind === "group";
  const name = term.trim();
  const all = useMemo(() => relatedObjects(model), [model]);
  const entries = all.filter(({ entry }) => selected.has(entry.id));
  const owners = [...new Set(entries.flatMap((x) => x.owners))];
  const title = {
    add: "Add related object",
    convert: "Create card",
    group: "Group related objects",
    link: "Link existing card",
    definition: "Edit definition",
    alias: "Rename locally",
  }[task.kind];

  function save(m: Model) {
    if (m !== model) change(m);
    close();
  }

  if (link || task.kind === "definition")
    return (
      <Overlay close={close} title={title}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (link)
              save({
                ...model,
                links: model.links.map((x) =>
                  x.id === link.id
                    ? {
                        ...x,
                        localName: name,
                        relationshipNotes: definition.trim(),
                      }
                    : x,
                ),
              });
            else if (local)
              save(
                updateRelated(model, {
                  ...local,
                  definition: definition.trim(),
                }),
              );
          }}
        >
          {link && (
            <label>
              Local name
              <input
                value={term}
                placeholder="Use object name"
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
          )}
          <label>
            {link ? "Relationship notes" : "Definition"}
            <textarea
              rows={4}
              value={definition}
              onChange={(e) => setDefinition(e.target.value)}
            />
          </label>
          {owners.length > 1 && <small>Shared by {ownerNames(owners)}</small>}
          <footer>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button className={ui.primary}>Save</button>
          </footer>
        </form>
      </Overlay>
    );

  const { shared, cards, exactCards, exactShared } = relatedSearch(
    model,
    name,
    all,
  );
  const matches = cards.filter(
    (x) => x.id !== o.id && !owners.some((y) => y.id === x.id),
  );
  const alreadyAdded = (entry: LocalObject) =>
    o.localObjects?.some((x) => key(x) === key(entry));
  const connected = (target: Obj) =>
    adding &&
    (alreadyAdded(target) ||
      model.links.some(
        (l) =>
          !l.localName &&
          ((l.source === o.id && l.target === target.id) ||
            (l.target === o.id && l.source === target.id)),
      ));
  const exact = adding && exactShared.length === 1 ? exactShared[0] : undefined;
  const isNew = !exactCards.length && !exactShared.length;
  const canCreate =
    !!name &&
    !exactCards.length &&
    (!!exact || exactShared.every(({ entry }) => selected.has(entry.id)));
  const showCards = task.kind !== "convert" || exactCards.length > 0;
  function connect(existing?: Obj) {
    const uses = exact && !existing ? [exact] : entries;
    save(
      connectEntries(model, o, exact?.entry.name ?? name, uses, {
        existing,
        draft,
        includeOrigin: adding,
      }),
    );
  }
  function add(entry?: LocalObject) {
    if (entry && alreadyAdded(entry)) return;
    save(addRelated(model, o, entry ?? { id: uid(), name }));
  }
  return (
    <Overlay close={close} title={title}>
      <div className={s.stack}>
        {group && (
          <div className={s.choices}>
            {all.map(({ entry, owners }) => (
              <label key={entry.id}>
                <input
                  type="checkbox"
                  disabled={entry.id === local?.id}
                  checked={selected.has(entry.id)}
                  onChange={() => {
                    const next = new Set(selected);
                    if (next.has(entry.id)) next.delete(entry.id);
                    else next.add(entry.id);
                    select(next);
                  }}
                />
                {ownerNames(owners)} / {entry.name}
              </label>
            ))}
          </div>
        )}
        <label>
          {task.kind === "convert" ? "Object name" : "Object name or search"}
          <input
            data-default-focus
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing || !name)
                return;
              e.preventDefault();
              if (adding) {
                if (isNew) add();
                else if (exact && !exactCards.length) add(exact.entry);
                else if (
                  !exactShared.length &&
                  exactCards.length === 1 &&
                  matches.includes(exactCards[0]) &&
                  !connected(exactCards[0])
                )
                  connect(exactCards[0]);
              } else if (task.kind === "convert" && canCreate) connect();
            }}
          />
        </label>
        {!group && owners.length > 1 && (
          <small>This will link the card to {ownerNames(owners)}.</small>
        )}
        {showCards && (
          <div className={s.choices}>
            {adding &&
              shared.map(({ entry, owners }) => (
                <button
                  key={entry.id}
                  disabled={alreadyAdded(entry)}
                  onClick={() => add(entry)}
                >
                  <Box />
                  <span>
                    {entry.name}
                    <small>Used by {ownerNames(owners)}</small>
                  </span>
                  <small>
                    {alreadyAdded(entry) ? "Already added" : "No card"}
                  </small>
                </button>
              ))}
            {matches.map((x) => (
              <button
                key={x.id}
                disabled={connected(x)}
                onClick={() => connect(x)}
              >
                <Box />
                <span>{x.name}</span>
                <small>
                  {connected(x) ? "Already added" : x.section || "Card"}
                </small>
              </button>
            ))}
            {!adding && !matches.length && task.kind === "link" && (
              <small>No matching cards</small>
            )}
          </div>
        )}
        {exact && !alreadyAdded(exact.entry) && (
          <small>
            Reuse keeps the name and definition in sync. Creating a card links
            it to every use.
          </small>
        )}
        {!adding &&
          task.kind !== "link" &&
          exactShared.some(({ entry }) => !selected.has(entry.id)) && (
            <small>
              That name is already in use. Group the entries or choose a
              different name.
            </small>
          )}
        {exactCards.some(
          (x) => x.id === o.id || owners.some((y) => x.id === y.id),
        ) &&
          !matches.length && (
            <small>
              Choose another name to avoid linking a card to itself.
            </small>
          )}
        <footer>
          <button onClick={close}>Cancel</button>
          {task.kind !== "link" && !exactCards.length && (
            <button
              className={adding ? "" : ui.primary}
              disabled={!canCreate}
              onClick={() => connect()}
            >
              <Plus />
              Create card
            </button>
          )}
          {adding && isNew && (
            <button
              className={ui.primary}
              disabled={!name}
              onClick={() => add()}
            >
              Add without a card
            </button>
          )}
          {exact && !alreadyAdded(exact.entry) && (
            <button className={ui.primary} onClick={() => add(exact.entry)}>
              Reuse
            </button>
          )}
        </footer>
      </div>
    </Overlay>
  );
}
