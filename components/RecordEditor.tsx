import { fieldPreview, objectPreview } from "../activity";
import { Items, Permissions } from "./RecordSections";
import { Structure } from "./Structure";
import {
  addRelated,
  connectEntries,
  ownerNames,
  patchObject,
  relatedObjects,
  relatedSearch,
  type Related as SharedEntry,
} from "../structure";
import { RowTools, rowProps } from "./RowTools";
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  Ellipsis,
  ExternalLink,
  FileImage,
  PanelRight,
  Undo2,
  Redo2,
  Pencil,
  Plus,
  Search,
  Tags,
  Waypoints,
  X,
  SlidersHorizontal,
  ShieldCheck,
  Paperclip,
} from "lucide-react";
import type { Context } from "../main";
import { CommandPalette, isPaletteShortcut } from "./CommandPalette";
import {
  colors,
  icons,
  key,
  uid,
  type Link,
  type Model,
  type Obj,
} from "../model";
import { normalize } from "../modeling";
import { commitRecords, draftRecord, type RecordRequest } from "../records";
import {
  actionAccess,
  enabled,
  modeNames,
  permissionsFor,
  principals,
} from "../access";
import { isPathShortcut } from "./path";
import s from "./RecordEditor.module.scss";

type EditorProps = { c: Context; request: RecordRequest };
type Details = {
  model: Model;
  change: (next: Model) => void;
  go: (id: string, options?: { via?: string; sibling?: boolean }) => void;
  color: (o: Obj) => string;
};

function ObjectIcon({ o, color }: { o: Obj; color: string }) {
  const Icon = icons[o.icon as keyof typeof icons] || Box;
  return (
    <span className={s.mark} style={{ color }}>
      <Icon />
    </span>
  );
}

function TrailSeparator({ label }: { label?: string }) {
  const id = useId();
  const tip = useRef<HTMLSpanElement>(null);
  const [open, show] = useState(false);
  useLayoutEffect(() => {
    const el = tip.current;
    if (!el) return;
    const bar = el.closest("nav")!;
    const dialog = bar.closest("dialog")!;
    const position = () => {
      const bounds = bar.getBoundingClientRect();
      const center = el.parentElement!.getBoundingClientRect();
      const x = center.left + center.width / 2;
      const pad = el.offsetWidth / 2 + 6;
      const shift = Math.max(
        bounds.left + pad - x,
        Math.min(0, bounds.right - pad - x),
      );
      el.style.setProperty("--tip-shift", shift + "px");
      el.toggleAttribute("data-above", bounds.top >= el.offsetHeight + 14);
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(bar);
    function dismiss(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      show(false);
    }
    dialog.addEventListener("keydown", dismiss, true);
    return () => {
      observer.disconnect();
      dialog.removeEventListener("keydown", dismiss, true);
    };
  }, [open, label]);
  if (label === undefined) return <ChevronRight />;
  return (
    <span
      className={s.separator}
      onMouseEnter={() => show(true)}
      onMouseLeave={() => show(false)}
      onFocus={() => show(true)}
      onBlur={() => show(false)}
    >
      <span
        role="img"
        aria-label="Breadcrumb relationship"
        tabIndex={0}
        aria-describedby={open ? id : undefined}
      >
        <ChevronRight aria-hidden />
      </span>
      {open && (
        <span ref={tip} role="tooltip" id={id} className={s.relationshipTip}>
          {label}
        </span>
      )}
    </span>
  );
}

function RecordTrail({
  steps,
  go,
  color,
  invalid,
}: Pick<Details, "go" | "color"> & {
  steps: { record: Obj | Link; label?: string }[];
  invalid: boolean;
}) {
  const nav = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [capacity, setCapacity] = useState(6);
  useLayoutEffect(() => {
    const bar = nav.current!;
    const measure = () =>
      setCapacity(Math.max(2, Math.floor((bar.clientWidth - 70) / 140)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const last = steps.length - 1;
  const previous = steps[last - 1].record;
  const overflow =
    steps.length > capacity ? steps.slice(1, steps.length - capacity + 1) : [];
  function crumb(record: Obj | Link) {
    const object = "name" in record ? record : undefined;
    const name =
      "name" in record
        ? record.name.trim() || "New object"
        : record.label.trim() || "Relationship";
    const contents = (
      <>
        {object ? (
          <ObjectIcon o={object} color={color(object)} />
        ) : (
          <span className={s.mark}>
            <Waypoints />
          </span>
        )}
        <span className={s.crumbName}>{name}</span>
      </>
    );
    return record === steps[last].record ? (
      <span aria-current="page" className={s.crumb} title={name}>
        {contents}
      </span>
    ) : (
      <button
        className={s.crumb}
        title={name}
        aria-label={"Back to " + name}
        disabled={invalid}
        onClick={() => {
          menu.current?.hidePopover();
          go(record.id);
        }}
      >
        {contents}
      </button>
    );
  }
  return (
    <nav className={s.trail} ref={nav} aria-label="Record path">
      <button
        className={s.back}
        title="Go back (Alt + ←)"
        aria-label="Go back"
        disabled={invalid}
        onClick={() => go(previous.id)}
      >
        <ArrowLeft />
      </button>
      <i />
      {crumb(steps[0].record)}
      {overflow.length > 0 && (
        <>
          <TrailSeparator label={steps[1].label} />
          <button
            className={s.more}
            title="Show earlier steps"
            popoverTarget="record-ancestors"
          >
            <Ellipsis />
          </button>
          <div
            id="record-ancestors"
            ref={menu}
            popover="auto"
            className={s.ancestors}
          >
            {overflow.map(({ record }) => (
              <div key={record.id}>{crumb(record)}</div>
            ))}
          </div>
        </>
      )}
      {steps.slice(1 + overflow.length).map(({ record, label }) => (
        <div key={record.id} className={s.step}>
          <TrailSeparator label={label} />
          {crumb(record)}
        </div>
      ))}
    </nav>
  );
}

function Appearance({
  o,
  patch,
  color,
}: {
  o: Obj;
  patch: (v: Partial<Obj>) => void;
  color: string;
}) {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <div className={s.appearance}>
      <button
        title="Choose icon and color"
        onClick={() => popup.current?.togglePopover()}
      >
        <ObjectIcon o={o} color={color} />
        <ChevronDown />
      </button>
      <div popover="auto" ref={popup} className={s.palette}>
        <strong>Icon</strong>
        <div>
          {Object.entries(icons).map(([name, Icon]) => (
            <button
              key={name}
              title={name}
              aria-pressed={o.icon === name}
              onClick={() => patch({ icon: name })}
            >
              <Icon />
            </button>
          ))}
        </div>
        <strong>Color</strong>
        <div>
          <button
            title="Use section color"
            aria-pressed={!o.color}
            onClick={() => patch({ color: undefined })}
          >
            <Tags />
          </button>
          {colors.map((v) => (
            <button
              key={v}
              title={v}
              aria-pressed={o.color === v}
              style={{ background: v, color: "white" }}
              onClick={() => patch({ color: v })}
            >
              {o.color === v && <Check />}
            </button>
          ))}
          <input
            type="color"
            aria-label="Custom color"
            value={color}
            onChange={(e) => patch({ color: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
}

function Connect({
  o,
  model,
  change,
  close,
  color,
}: { o: Obj; close: () => void } & Omit<Details, "go">) {
  const [term, search] = useState("");
  const [verb, label] = useState("");
  const [reverse, flip] = useState(false);
  const name = term.trim();
  const { cards, shared, exactCards, exactShared } = relatedSearch(model, name);
  const matches = cards.filter((x) => x.id !== o.id);
  const exact = exactCards.length > 0;
  const canReuse = !reverse && !verb.trim();
  function link(other?: Obj, sharedEntry?: SharedEntry) {
    change(
      connectEntries(
        model,
        o,
        sharedEntry?.entry.name ?? name,
        sharedEntry ? [sharedEntry] : [],
        {
          existing: other,
          draft: true,
          includeOrigin: true,
          label: verb,
          reverse,
        },
      ),
    );
    close();
  }
  function reuse(entry: SharedEntry["entry"]) {
    const next = addRelated(model, o, entry);
    if (next !== model) {
      change(next);
      close();
    }
  }
  return (
    <div
      className={s.connect}
      data-local-input
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
        if (
          e.key === "Enter" &&
          e.target instanceof HTMLInputElement &&
          !e.nativeEvent.isComposing
        ) {
          e.preventDefault();
          if (exactShared.length) {
            if (!exact && exactShared.length === 1 && canReuse)
              reuse(exactShared[0].entry);
          } else if (exactCards.length === 1 && exactCards[0].id !== o.id)
            link(exactCards[0]);
          else if (name && !exact) link();
        }
      }}
    >
      <div className={s.sentence}>
        <strong>
          {reverse ? name || "Other object" : o.name || "This object"}
        </strong>
        <input
          aria-label="Relationship label"
          placeholder="e.g. contains"
          value={verb}
          onChange={(e) => label(e.target.value)}
        />
        <strong>
          {reverse ? o.name || "This object" : name || "Other object"}
        </strong>
        <button title="Reverse relationship" onClick={() => flip(!reverse)}>
          <ArrowLeftRight />
        </button>
      </div>
      <div className={s.search}>
        <Search />
        <input
          autoFocus
          aria-label="Find or create object"
          placeholder="Find an object or type a new name"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {name && !exact && !exactShared.length && (
        <>
          <button className={s.createLink} onClick={() => link()}>
            <Plus />
            Create and link “{name}”
          </button>
          {canReuse && (
            <button
              className={s.createLink}
              onClick={() => reuse({ id: uid(), name })}
            >
              <Box /> Add without a card
            </button>
          )}
        </>
      )}
      <div className={s.options}>
        {shared.map((match) => {
          const { entry, owners } = match;
          const used = owners.some((x) => x.id === o.id);
          return (
            <div key={entry.id} className={s.shared}>
              <button disabled={!canReuse || used} onClick={() => reuse(entry)}>
                <Box />
                <span>
                  {entry.name}
                  <small>Used by {ownerNames(owners)} · No card</small>
                </span>
                {used ? "Already added" : canReuse && "Reuse"}
              </button>
              <button
                onClick={() => link(undefined, match)}
                className={s.createLink}
              >
                <Plus /> Create card and link “{entry.name}”
              </button>
            </div>
          );
        })}
        {matches.map((x) => (
          <button
            key={x.id}
            aria-label={"Link " + x.name}
            onClick={() => link(x)}
          >
            <ObjectIcon o={x} color={color(x)} />
            {x.name}
            <small>{x.section}</small>
          </button>
        ))}
        {!matches.length && !shared.length && !name && (
          <small>Enter a name to create a linked object.</small>
        )}
        {!matches.length && exact && (
          <small>Choose another object to connect.</small>
        )}
      </div>
    </div>
  );
}

function Related({
  o,
  model,
  change,
  go,
  color,
  links,
}: Details & { o: Obj; links: Link[] }) {
  if (!links.length) return null;
  return (
    <section data-rows className={s.related}>
      {links.map((l) => {
        const outgoing = l.source === o.id;
        const other = model.objects.find(
          (x) => x.id === (outgoing ? l.target : l.source),
        )!;

        return (
          <div
            key={l.id}
            className={s.link}
            {...rowProps(l.localName || other.name)}
          >
            <button
              className={s.follow}
              data-open={other.id}
              aria-label={"Open " + other.name}
              onClick={() => go(other.id, { via: l.id })}
            >
              <ObjectIcon o={other} color={color(other)} />
              <span className={s.phrase}>
                <strong>
                  {outgoing ? o.name || "This object" : other.name}
                </strong>{" "}
                {l.label || "→"} {l.localName && l.localName + " · "}
                <strong>
                  {outgoing ? other.name : o.name || "This object"}
                </strong>
              </span>
              <ChevronRight />
            </button>
            <button
              data-open={l.id}
              title={"Edit relationship with " + other.name}
              onClick={() => go(l.id, { via: l.id })}
            >
              <Pencil />
            </button>
            <RowTools
              name={l.localName || other.name}
              noun="relationship"
              options={[["Edit relationship", () => go(l.id, { via: l.id })]]}
              detail={
                "Remove this relationship with " +
                other.name +
                "? Both objects will be preserved."
              }
              remove={() =>
                change({
                  ...model,
                  links: model.links.filter((x) => x.id !== l.id),
                })
              }
            />
          </div>
        );
      })}
    </section>
  );
}

function Reference({
  o,
  patch,
}: {
  o: Obj;
  patch: (values: Partial<Obj>) => void;
}) {
  const [error, report] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  return (
    <section className={s.reference}>
      <label>
        Prototype link
        <input
          type="url"
          placeholder="https://"
          value={o.url ?? ""}
          onChange={(e) => patch({ url: e.target.value })}
        />
      </label>
      {/^https?:\/\//i.test(o.url ?? "") && (
        <a href={o.url} target="_blank" rel="noreferrer">
          Open prototype <ExternalLink />
        </a>
      )}
      {o.image && <img alt={o.name + " reference"} src={o.image} />}
      <input
        ref={file}
        hidden
        type="file"
        aria-label="Reference image"
        accept="image/*"
        onChange={(e) => {
          const image = e.target.files?.[0];
          if (!image) return;
          e.target.value = "";
          const reader = new FileReader();
          report(false);
          reader.onerror = () => report(true);
          reader.onload = () => patch({ image: String(reader.result) });
          reader.readAsDataURL(image);
        }}
      />
      <div>
        <button onClick={() => file.current?.click()}>
          <FileImage />
          {o.image ? "Replace image" : "Attach reference"}
        </button>
        {o.image && (
          <button title="Remove image" onClick={() => patch({ image: "" })}>
            <X />
          </button>
        )}
      </div>
      {error && <small role="alert">Couldn’t load this image.</small>}
    </section>
  );
}

function CardSuggestions({
  model,
  o,
  change,
}: Pick<Details, "model" | "change"> & { o: Obj }) {
  const { shared } = relatedSearch(
    { ...model, objects: model.objects.filter((x) => x.id !== o.id) },
    o.name,
    relatedObjects(model).filter(({ owners }) =>
      owners.every((x) => x.id !== o.id),
    ),
  );
  function choose(match: SharedEntry) {
    const target = {
      ...o,
      name: match.entry.name,
      definition: o.definition || match.entry.definition || "",
    };
    const next = connectEntries(model, o, target.name, [match], {
      existing: target,
    });
    change(patchObject(next, o.id, target));
  }
  if (!shared.length) return null;
  return (
    <div className={s.suggestions}>
      {shared.map((match) => (
        <button key={match.entry.id} onClick={() => choose(match)}>
          <Box />
          <span>
            {match.entry.name}
            <small>Used by {ownerNames(match.owners)} · No card</small>
          </span>
          Link to this card
        </button>
      ))}
    </div>
  );
}

function ObjectFields({
  o,
  patch,
  creating,
  ...details
}: Details & {
  o: Obj;
  patch: (values: Partial<Obj>) => void;
  creating: boolean;
}) {
  const { model, change, color } = details;
  const dup = model.objects.some((x) => x.id !== o.id && key(x) === key(o));
  const t = model.tables!;
  const { attributes, roles } = principals(t, o);
  const readers = [...attributes, ...roles].filter((x) =>
    permissionsFor(x, o.id).includes("Read"),
  );
  const assigned = new Set(
    t.actions
      .filter((a) => a.object === o.id)
      .flatMap((a) => actionAccess(t, o, a).selected),
  );
  return (
    <>
      <div className={s.body}>
        <div className={s.hero}>
          <Appearance o={o} patch={patch} color={color(o)} />
          <input
            aria-label="Name"
            data-title
            placeholder="Object name"
            value={o.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </div>
        {dup && (
          <small className={s.hint}>
            An object with this name already exists. They’ll stack on the
            diagram.
          </small>
        )}
        {creating && o.name.trim() && (
          <CardSuggestions {...{ model, o, change }} />
        )}
        <label>
          Definition
          <textarea
            aria-label="Definition"
            className={s.definition}
            rows={2}
            value={o.definition}
            placeholder="What is this object?"
            onChange={(e) => patch({ definition: e.target.value })}
          />
        </label>
        <Structure
          key={o.id}
          o={o}
          {...details}
          draft
          linkedEditor={{
            connect: (close) => <Connect o={o} {...details} close={close} />,
            rows: (links) => <Related o={o} {...details} links={links} />,
          }}
        >
          <Items {...{ model, o, change }} group="actions" />
          <Items {...{ model, o, change }} group="views" />
          <Permissions {...{ model, o, change, assigned }} group="attributes" />
          <Permissions {...{ model, o, change, assigned }} group="roles" />
        </Structure>
        <label>
          Notes
          <textarea
            aria-label="Notes"
            rows={2}
            placeholder="Add context or open questions"
            value={o.notes ?? ""}
            onChange={(e) => patch({ notes: e.target.value })}
          />
        </label>
        {t.columns
          .filter((x) => x.tab === "Objects")
          .map((col) => (
            <label key={col.id}>
              {col.name}
              <input
                value={col.values[o.id] ?? ""}
                onChange={(e) =>
                  change({
                    ...model,
                    tables: {
                      ...t,
                      columns: t.columns.map((x) =>
                        x === col
                          ? {
                              ...x,
                              values: { ...x.values, [o.id]: e.target.value },
                            }
                          : x,
                      ),
                    },
                  })
                }
              />
            </label>
          ))}
      </div>
      <div className={s.properties + " " + s.settings}>
        <section>
          <h3>
            <SlidersHorizontal /> Object details
          </h3>
          <label>
            Section
            <select
              aria-label="Section"
              value={o.section}
              onChange={(e) => patch({ section: e.target.value })}
            >
              <option value="">Unassigned</option>
              {model.sections.map((section) => (
                <option key={section}>{section}</option>
              ))}
            </select>
          </label>
          <label>
            Plural name
            <input
              value={o.plural ?? ""}
              placeholder="Add a plural name"
              onChange={(e) => patch({ plural: e.target.value })}
            />
          </label>
          <label>
            Aliases
            <input
              value={o.aliases ?? ""}
              placeholder="Other names"
              onChange={(e) => patch({ aliases: e.target.value })}
            />
          </label>
        </section>
        <section>
          <h3>
            <ShieldCheck /> Access settings
          </h3>
          <label>
            Access by
            <select
              aria-label="Access by"
              value={o.accessBy ?? "Roles"}
              onChange={(e) =>
                patch({ accessBy: e.target.value as Obj["accessBy"] })
              }
            >
              {Object.entries(modeNames).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {o.accessBy === "Selected roles" && (
            <div className={s.readers}>
              <span>Eligible roles</span>
              <div>
                {t.roles.map((r) => (
                  <button
                    key={r.id}
                    aria-pressed={!!o.scopes?.eligible?.includes(r.id)}
                    onClick={() => {
                      const ids = o.scopes?.eligible ?? [];
                      patch({
                        scopes: {
                          ...o.scopes,
                          eligible: ids.includes(r.id)
                            ? ids.filter((x) => x !== r.id)
                            : [...ids, r.id],
                        },
                      });
                    }}
                  >
                    {o.scopes?.eligible?.includes(r.id) && <Check />}
                    {r.name}
                  </button>
                ))}
              </div>
              {!o.scopes?.eligible?.length && (
                <small>No role qualifies yet.</small>
              )}
            </div>
          )}
          {enabled(o, "attributes") ? (
            <div className={s.readers}>
              <span>Can read</span>
              <div>
                {readers.map((x) => (
                  <span key={x.id}>
                    <i style={{ background: x.color }} />
                    {x.name}
                  </span>
                ))}
                {!readers.length && <small>No read permissions</small>}
              </div>
            </div>
          ) : (
            <label>
              Access label
              <input
                value={o.access}
                onChange={(e) => patch({ access: e.target.value })}
              />
            </label>
          )}
        </section>
        <section>
          <h3>
            <Paperclip /> References
          </h3>
          <Reference o={o} patch={patch} />
        </section>
      </div>
    </>
  );
}

function RelationshipFields({
  link,
  model,
  change,
  color,
  go,
}: Details & { link: Link }) {
  function patch(v: Partial<Link>) {
    change({
      ...model,
      links: model.links.map((l) => (l === link ? { ...l, ...v } : l)),
    });
  }
  function endpoint(field: "source" | "target") {
    const o = model.objects.find((x) => x.id === link[field])!;
    const other = field === "source" ? link.target : link.source;
    return (
      <div className={s.endpoint}>
        <label>
          {field === "source" ? "From" : "To"}
          <select
            value={o.id}
            onChange={(e) => patch({ [field]: e.target.value })}
          >
            {model.objects
              .filter((x) => x.id !== other)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
          </select>
        </label>
        <button data-open={o.id} onClick={() => go(o.id, { via: link.id })}>
          <ObjectIcon o={o} color={color(o)} />
          <strong>{o.name}</strong>
          <ArrowUpRight />
        </button>
      </div>
    );
  }
  return (
    <>
      <div className={s.body}>
        <div className={s.hero}>
          <span className={s.mark}>
            <Waypoints />
          </span>
          <input
            aria-label="Relationship"
            data-title
            placeholder="Relationship label"
            value={link.label}
            onChange={(e) => patch({ label: e.target.value })}
          />
        </div>
        <div className={s.endpoints}>
          {endpoint("source")}
          <button
            title="Swap endpoints"
            onClick={() => patch({ source: link.target, target: link.source })}
          >
            <ArrowLeftRight />
          </button>
          {endpoint("target")}
        </div>
        <div className={s.example}>
          <strong>
            {model.objects.find((o) => o.id === link.source)?.name}
          </strong>
          <span>{link.label || "→"}</span>
          <strong>
            {model.objects.find((o) => o.id === link.target)?.name}
          </strong>
        </div>
      </div>
      <div className={s.properties}>
        <label>
          Direction
          <select
            value={link.direction ?? "Forward"}
            onChange={(e) => patch({ direction: e.target.value })}
          >
            {["Forward", "Reverse", "Both", "None"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Local name
          <input
            value={link.localName ?? ""}
            onChange={(e) => patch({ localName: e.target.value })}
          />
        </label>
        <label>
          Relationship notes
          <textarea
            rows={2}
            value={link.relationshipNotes ?? ""}
            onChange={(e) => patch({ relationshipNotes: e.target.value })}
          />
        </label>
        <label>
          Line style
          <select
            value={link.dashed ? "Dashed" : "Solid"}
            onChange={(e) => patch({ dashed: e.target.value === "Dashed" })}
          >
            <option>Solid</option>
            <option>Dashed</option>
          </select>
        </label>
        <div className={s.colors}>
          <strong>Color</strong>
          <button
            aria-pressed={!link.color}
            onClick={() => patch({ color: undefined })}
          >
            {!link.color && <Check />} Automatic
          </button>
          <div>
            {["#9299a8", ...colors].map((v) => (
              <button
                key={v}
                title={v}
                style={{ background: v }}
                onClick={() => patch({ color: v })}
              >
                {link.color === v && <Check />}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

type RecordTrailStep = { id: string; via?: string };
type RecordState = { model: Model; saved?: Model };
type RecordEdit = {
  before: RecordState;
  after: RecordState;
  trail: RecordTrailStep[];
};

export function RecordEditor({ c, request }: EditorProps) {
  const panel = useRef<HTMLDialogElement>(null);
  const [initial] = useState(() => draftRecord(c.m, request));
  const [model, setModel] = useState(initial.model);
  const [trail, visit] = useState<RecordTrailStep[]>([{ id: initial.id }]);
  const history = useRef({
    present: { model: initial.model } as RecordState,
    past: [] as RecordEdit[],
    future: [] as RecordEdit[],
  });
  const typing = useRef<EventTarget | null>(null);
  const positions = useRef(
    new Map<string, { offsets: number[]; via: string }>(),
  );
  const [confirm, ask] = useState(false);
  const [searching, openSearch] = useState(false);
  const records = useMemo(
    () => new Map([...model.objects, ...model.links].map((r) => [r.id, r])),
    [model.objects, model.links],
  );
  // An endpoint can unlink a relationship that was visited earlier in the draft.
  const path = trail.filter((step) => records.has(step.id));
  const id = path[path.length - 1].id;
  const current = records.get(id)!;
  const object = "name" in current ? current : undefined;
  const link = "label" in current ? current : undefined;
  const creating = request.kind === "create";
  const activity = c.room?.activity;
  const draft =
    creating && id === initial.id && !c.recordSnapshot ? object : undefined;
  useLayoutEffect(() => {
    if (!activity) return;
    activity.update({
      action: draft ? objectPreview(draft) : { kind: "record", id },
    });
    return () => activity.update({ action: undefined });
  }, [activity, id, draft]);
  function resetField() {
    if (activity?.editing(id))
      activity.update({ action: { kind: "record", id } });
  }
  const canStep = !(creating && id === initial.id);
  const order =
    request.kind === "edit" && request.order.includes(id)
      ? request.order.filter((k) => records.has(k))
      : (object ? model.objects : model.links).map((r) => r.id);
  const index = order.indexOf(id);
  const dirty = model !== initial.model;
  const invalid = !!object && !object.name.trim();
  const title = object
    ? creating && id === initial.id
      ? "New object"
      : "Edit object"
    : "Edit relationship";
  const noun = object ? "object" : "relationship";
  const go: Details["go"] = (to, { via, sibling } = {}) => {
    if (invalid) {
      panel.current?.querySelector<HTMLInputElement>("[data-title]")?.focus();
      return;
    }
    if (!to || to === id) return;
    typing.current = null;
    const ancestor = path.findIndex((step) => step.id === to);
    if (ancestor >= 0) visit(path.slice(0, ancestor + 1));
    else {
      if (!sibling) {
        const content =
          panel.current!.querySelector<HTMLElement>("[data-scroll]")!;
        // The stacked layout scrolls the wrapper, desktop scrolls each column.
        positions.current.set(id, {
          offsets: [content, ...content.children].map((el) => el.scrollTop),
          via: to,
        });
      }
      positions.current.delete(to);
      visit([...(sibling ? path.slice(0, -1) : path), { id: to, via }]);
    }
    ask(false);
  };
  function patch(v: Partial<Obj>) {
    change((m) => ({
      ...m,
      objects: m.objects.map((o) => (o.id === id ? { ...o, ...v } : o)),
    }));
  }
  const lastValid = c.recordSnapshot ?? c.m;
  const unnamed =
    invalid && !lastValid.objects.some((o) => o.id === id && o.name.trim());
  function snapshot(draft: Model) {
    const previous = history.current.present.saved ?? c.m;
    const clean = {
      ...draft,
      objects: draft.objects.map((o) => {
        const name =
          o.name.trim() ||
          previous.objects.find((old) => old.id === o.id)?.name;
        return name && name !== o.name ? { ...o, name } : o;
      }),
    };
    if (
      creating &&
      !clean.objects.find((o) => o.id === initial.id)?.name.trim()
    )
      return undefined;
    return normalize(
      commitRecords(
        c.m,
        clean,
        initial.model.objects.find((o) => o.id === initial.id),
        request,
      ),
    );
  }

  // Keep the exact persisted snapshot alongside the editable values. Undoing
  // the first edit restores the original project, even for a new object.
  function apply(state: RecordState) {
    history.current.present = state;
    setModel(state.model);
    c.setRecordSnapshot(state.saved);
  }
  function change(next: Model | ((model: Model) => Model)) {
    const { present: before, past, future } = history.current;
    const draft = typeof next === "function" ? next(before.model) : next;
    if (draft === before.model) return;
    const after = { model: draft, saved: snapshot(draft) };
    const field = panel.current?.ownerDocument.activeElement;
    const text = field?.matches("textarea, input[type=url], input:not([type])")
      ? field
      : null;
    const last = past[past.length - 1];
    if (text && typing.current === text && last && !future.length) {
      last.after = after;
    } else {
      past.push({ before, after, trail });
      if (past.length > 80) past.shift();
    }
    typing.current = text;
    future.length = 0;
    apply(after);
  }
  function step(redo: boolean) {
    const { past, future } = history.current;
    const edit = (redo ? future : past).pop();
    if (!edit) return;
    (redo ? past : future).push(edit);
    typing.current = null;
    visit(edit.trail);
    apply(redo ? edit.after : edit.before);
  }

  function close(inPanel = false) {
    if (unnamed && dirty) {
      ask(true);
      return;
    }
    const reveal = inPanel
      ? id
      : creating && dirty
        ? initial.id
        : dirty && c.selected
          ? id
          : undefined;
    c.finishRecord(reveal);
  }
  function done() {
    if (invalid) return;
    // A duplicate can be accepted without changing its prefilled name.
    if (creating && !dirty) c.finishRecord(initial.id, snapshot(model));
    else close();
  }
  useLayoutEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => {
    const dialog = panel.current!;
    const content = dialog.querySelector<HTMLElement>("[data-scroll]")!;
    const position = positions.current.get(id);
    if (position) {
      const opener = Array.from(
        content.querySelectorAll<HTMLElement>("[data-open]"),
      ).find((el) => el.dataset.open === position.via);
      if (opener) {
        [content, ...content.children].forEach((el, index) => {
          el.scrollTop = position.offsets[index] ?? 0;
        });
        opener.focus({ preventScroll: true });
        opener.scrollIntoView({ block: "nearest" });
        return;
      }
    }
    const field = dialog.querySelector<HTMLInputElement>("[data-title]")!;
    field.focus({ preventScroll: true });
    if (creating || !object) field.select();
    else field.setSelectionRange(0, 0);
  }, [id]);

  useLayoutEffect(() => {
    // Removing a focused chip can leave keyboard events targeting the page.
    if (document.activeElement === document.body)
      panel.current?.focus({ preventScroll: true });
  }, [model]);

  const [showIdentity, setShowIdentity] = useState(false);
  useLayoutEffect(() => {
    setShowIdentity(false);
    if (!object) return;
    const root = panel.current!.querySelector<HTMLElement>("[data-scroll]")!;
    const observer = new IntersectionObserver(
      ([entry]) => setShowIdentity(entry.intersectionRatio < 0.5),
      { root, threshold: 0.5 },
    );
    observer.observe(root.querySelector("[data-title]")!);
    return () => observer.disconnect();
  }, [id]);

  function keys(e: KeyboardEvent<HTMLDialogElement>) {
    e.stopPropagation();
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      panel.current?.querySelector(":popover-open")
    )
      return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (confirm) ask(false);
      else close();
    } else if (!confirm) {
      const key = e.key.toLowerCase();
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (key === "z" || (e.ctrlKey && key === "y"))
      ) {
        // Preserve native undo while typing, including the link search inputs.
        if (
          e.target === typing.current ||
          (e.target as HTMLElement).closest(
            "[contenteditable=true], [data-local-input]",
          )
        )
          return;
        e.preventDefault();
        step(key === "y" || e.shiftKey);
        return;
      }
      if (isPathShortcut(e.nativeEvent)) {
        e.preventDefault();
        if (!e.repeat) c.isolate({ id, draft: model });
        return;
      }
      if (isPaletteShortcut(e.nativeEvent)) {
        e.preventDefault();
        if (invalid)
          panel.current
            ?.querySelector<HTMLInputElement>("[data-title]")
            ?.focus();
        else openSearch(true);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        done();
      }
      if (
        canStep &&
        e.altKey &&
        (e.key === "ArrowDown" || e.key === "ArrowUp")
      ) {
        e.preventDefault();
        go(order[index + (e.key === "ArrowDown" ? 1 : -1)], { sibling: true });
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        if (path.length > 1) go(path[path.length - 2].id);
      }
    }
  }
  function relationshipText(via?: string) {
    const link = via && records.get(via);
    if (!link || !("label" in link)) return;
    const source = records.get(link.source);
    const target = records.get(link.target);
    if (!source || !("name" in source) || !target || !("name" in target))
      return;
    return [
      source.name.trim() || "New object",
      link.label.trim() || "→",
      target.name.trim() || "New object",
    ].join(" ");
  }
  const details = { model, change, go, color: c.color };
  return (
    <>
      <dialog
        className={s.dialog}
        ref={panel}
        aria-label={title}
        onKeyDown={keys}
        onInputCapture={(e) => {
          if (!draft) {
            const action = fieldPreview(id, e.target);
            if (action) activity?.update({ action });
          }
        }}
        onKeyDownCapture={(e) => {
          if (e.key === "Escape") resetField();
        }}
        onBlurCapture={() => {
          resetField();
          typing.current = null;
        }}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === panel.current) close();
        }}
      >
        {path.length > 1 && (
          <RecordTrail
            steps={path.map(({ id, via }) => ({
              record: records.get(id)!,
              label: relationshipText(via),
            }))}
            go={go}
            color={c.color}
            invalid={invalid}
          />
        )}
        <div className={s.shell}>
          <header className={s.top}>
            <strong>
              {object ? <Box /> : <Waypoints />}
              {title}
            </strong>
            {object && showIdentity && object.name.trim() && (
              <span className={s.identity} title={object.name.trim()}>
                <ObjectIcon o={object} color={c.color(object)} />
                <span className={s.crumbName}>{object.name.trim()}</span>
              </span>
            )}
            <div className={s.nav}>
              {canStep && (
                <>
                  <button
                    title={"Previous " + noun}
                    disabled={invalid || index < 1}
                    onClick={() => go(order[index - 1], { sibling: true })}
                  >
                    <ChevronLeft />
                  </button>
                  <span>
                    {index + 1} of {order.length}
                  </span>
                  <button
                    title={"Next " + noun}
                    disabled={invalid || index >= order.length - 1}
                    onClick={() => go(order[index + 1], { sibling: true })}
                  >
                    <ChevronRight />
                  </button>
                  <i />
                </>
              )}
              {!creating && (
                <button
                  title="Open in side panel"
                  disabled={invalid}
                  onClick={() => close(true)}
                >
                  <PanelRight />
                </button>
              )}
              <button title="Close editor" onClick={() => close()}>
                <X />
              </button>
            </div>
          </header>
          <div className={s.content} data-scroll key={id}>
            {object && (
              <ObjectFields
                {...details}
                o={object}
                patch={patch}
                creating={creating && id === initial.id && !request.copy}
              />
            )}
            {link && <RelationshipFields {...details} link={link} />}
          </div>
          <footer className={s.actions}>
            {confirm ? (
              <>
                <span role="alert">Discard this unnamed object?</span>
                <button onClick={() => ask(false)}>Keep editing</button>
                <button className={s.discard} onClick={() => c.finishRecord()}>
                  Discard
                </button>
              </>
            ) : (
              <>
                <span role="status">
                  {unnamed ? (
                    "Enter a name to start saving"
                  ) : creating && !dirty ? (
                    "Ready to duplicate"
                  ) : (
                    <>
                      <span>
                        {c.autosave.state === "conflict"
                          ? "Save conflict — close to review"
                          : c.status}
                      </span>
                      {invalid && " · Keeping the last name"}
                    </>
                  )}
                </span>
                {c.autosave.state === "failed" && (
                  <button onClick={c.autosave.retry}>Retry save</button>
                )}
                <div
                  className={s.history}
                  role="group"
                  aria-label="Editing history"
                >
                  <button
                    aria-label="Undo"
                    title="Undo edit (⌘/Ctrl+Z)"
                    aria-keyshortcuts="Meta+Z Control+Z"
                    disabled={!history.current.past.length}
                    onClick={() => step(false)}
                  >
                    <Undo2 />
                  </button>
                  <button
                    aria-label="Redo"
                    title="Redo edit (⌘/Ctrl+Shift+Z)"
                    aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z Control+Y"
                    disabled={!history.current.future.length}
                    onClick={() => step(true)}
                  >
                    <Redo2 />
                  </button>
                </div>
                <button className={s.save} disabled={invalid} onClick={done}>
                  Done
                </button>
              </>
            )}
          </footer>
        </div>
      </dialog>
      {searching && (
        <CommandPalette
          c={c}
          draft={{ model, go }}
          close={() => openSearch(false)}
        />
      )}
    </>
  );
}
