import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  X,
  Plus,
  ListPlus,
  ShoppingBag,
  Folder,
  FileText,
  Library,
  Trash2,
} from "lucide-react";
import { presets } from "../access";
import { type Model } from "../model";
import { multiplayer } from "../multiplayer";
import { ProjectFiles } from "./ProjectFiles";
import { appleInstall, useAvailability } from "../offline";
import {
  templates,
  startDraft,
  starterMap,
  parseList,
  parseSections,
  entry,
  type Draft,
  type Edge,
} from "./starters";
import brand from "../identity.svg?url";
import { Wordmark } from "./Wordmark";
import s from "./Guide.module.scss";

export type GuideMode = "welcome" | "blank" | "replay";
const version = "2";
const hideKey = "objectify.guide.hidden";
const seenKey = "objectify.guide.seen";
export function hiddenGuide() {
  try {
    return localStorage.getItem(hideKey) === "true";
  } catch {
    return false;
  }
}
export function guideUpdated() {
  try {
    const seen = localStorage.getItem(seenKey);
    return !!seen && seen !== version;
  } catch {
    return false;
  }
}
const symbols = [ListPlus, ShoppingBag, Folder, FileText];
const stages = ["Objects", "Define", "Relate", "Actors"];
export function Guide({
  mode,
  model,
  close,
  create,
  blank,
  importModel,
  previewFile,
  openLibrary,
  signIn,
}: {
  mode: GuideMode;
  model: Model;
  close: () => void;
  create: (model: Model, sections: string[]) => void;
  blank: () => void;
  importModel: (model: Model) => void;
  previewFile: (file: File) => void;
  openLibrary?: () => void;
  signIn?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, go] = useState(0);
  const [importError, setImportError] = useState("");
  const { installed } = useAvailability();
  const [hidden, hide] = useState(hiddenGuide);
  const [drafts, save] = useState(() => templates.map(startDraft));
  const [index, choose] = useState(0);
  const append = mode === "replay";
  const draft = drafts[index];
  const { rows, links, title } = draft;
  function edit(change: Partial<Draft>) {
    save(drafts.map((d, i) => (i === index ? { ...d, ...change } : d)));
  }
  function changeRow(
    id: string,
    change: { name?: string; definition?: string },
  ) {
    edit({ rows: rows.map((r) => (r.id === id ? { ...r, ...change } : r)) });
  }
  function setRows(next: Draft["rows"]) {
    const ids = new Set(next.map((r) => r.id));
    if (append) for (const o of model.objects) ids.add(o.id);
    edit({
      rows: next,
      links: links.filter((l) => ids.has(l.source) && ids.has(l.target)),
    });
  }
  function patchLink(i: number, change: Partial<Edge>) {
    edit({ links: links.map((l, j) => (j === i ? { ...l, ...change } : l)) });
  }
  const key = (name: string) => name.trim().toLowerCase();
  const existingSections = new Set(append ? model.sections.map(key) : []);
  const templateSection = append && index ? title.trim() : "";
  const { items, sections, duplicates } = parseSections(draft.text);
  const names = items.map((item) => item.name);
  const values = index ? rows.map((r) => r.name.trim()) : names;
  const endpoints = [
    ...rows.map((r) => ({ ...r, section: r.section ?? templateSection })),
    ...(append ? model.objects : []),
  ];
  const groups = new Map<string, typeof endpoints>();
  for (const row of endpoints) {
    if (!groups.has(row.section)) groups.set(row.section, []);
    groups.get(row.section)!.push(row);
  }
  const roles = parseList(draft.roles).names;
  function validate() {
    if (step === 1) {
      if (new Set(values.map(key)).size !== values.length)
        return "Give each object a different name.";
      const taken = (index ? [templateSection] : sections).find((s) =>
        existingSections.has(key(s)),
      );
      if (taken)
        return "“" + taken + "” already exists. Choose a new section name.";
      if (append) {
        const existing = new Set(model.objects.map((o) => key(o.name)));
        const match = values.find((n) => existing.has(key(n)));
        if (match)
          return "“" + match + "” already exists. Rename or remove it.";
      }
    }
    if (step === 3) {
      const used = new Set<string>();
      for (const l of links) {
        if (!l.label.trim()) continue;
        if (l.source === l.target) return "Choose two different objects.";
        const id = JSON.stringify([l.source, key(l.label), l.target]);
        if (used.has(id))
          return "Remove the repeated relationship or change its wording.";
        used.add(id);
      }
    }
    return "";
  }
  const error = validate();
  const blocked =
    !!error ||
    (step === 1 &&
      (((!append || index > 0) && !title.trim()) ||
        !values.length ||
        values.some((n) => !n)));
  useLayoutEffect(() => {
    dialog.current!.showModal();
  }, []);
  useLayoutEffect(() => {
    heading.current!.focus();
    dialog.current!.scrollTop = 0;
  }, [step]);
  function remember() {
    try {
      localStorage.setItem(hideKey, String(hidden));
      localStorage.setItem(seenKey, version);
    } catch {
      /* Private browsing may disable storage. */
    }
  }
  function dismiss() {
    remember();
    close();
  }
  function focusAddedRow() {
    requestAnimationFrame(() => {
      const fields =
        dialog.current?.querySelectorAll<HTMLInputElement>("input[data-row]");
      if (fields?.length) fields[fields.length - 1].focus();
    });
  }
  function next() {
    if (blocked || !step) return;
    if (step === 1 && !index) {
      const previous = new Map(rows.map((r) => [key(r.name), r]));
      setRows(
        items.map(({ name, section }) => ({
          ...(previous.get(key(name)) ?? entry(name)),
          section,
          name,
        })),
      );
    }
    if (step === 2 && !links.length && endpoints.length > 1)
      edit({
        links: [{ source: rows[0].id, target: endpoints[1].id, label: "" }],
      });
    if (step === 4) {
      const result = starterMap(append ? model : undefined, draft);
      remember();
      const visible = new Set(
        result.objects
          .slice(append ? model.objects.length : 0)
          .map((o) => o.section),
      );
      if (append)
        for (const link of links)
          if (link.label.trim())
            for (const o of model.objects)
              if (o.id === link.source || o.id === link.target)
                visible.add(o.section);
      create(result, [...visible]);
      return;
    }
    go(step + 1);
  }
  const count = links.filter((l) => l.label.trim()).length;
  return (
    <dialog
      className={s.guide}
      ref={dialog}
      data-project-drop={mode === "welcome" && !step ? "" : undefined}
      aria-labelledby="guide-heading"
      onCancel={dismiss}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        <div className={s.top}>
          <img src={brand} width="25" alt="" />
          <Wordmark />
          <span>
            {multiplayer && !step && openLibrary && mode === "welcome" ? (
              <span className={s.account}>
                <button
                  type="button"
                  aria-label="Open projects"
                  onClick={openLibrary}
                >
                  <Library />
                  Open projects
                </button>
                {signIn && (
                  <button type="button" className={s.signIn} onClick={signIn}>
                    Sign in
                  </button>
                )}
              </span>
            ) : step ? (
              "Step " + step + " of 4"
            ) : (
              "About 10 minutes"
            )}
          </span>
          <button type="button" aria-label="Close guide" onClick={dismiss}>
            <X />
          </button>
        </div>
        {step > 0 && (
          <div className={s.stages}>
            {stages.map((stage, i) => (
              <span
                key={stage}
                aria-current={step === i + 1 ? "step" : undefined}
                data-active={step > i}
              >
                {stage}
              </span>
            ))}
          </div>
        )}
        <div className={s.body}>
          <h1 id="guide-heading" ref={heading} tabIndex={-1}>
            {
              [
                append ? "Map a new section" : "New model",
                index ? "Customize your objects" : "Brain dump your objects",
                "Define your objects",
                "How do they relate?",
                "Which actors are involved?",
              ][step]
            }
          </h1>
          {!step && (
            <>
              <p>
                {multiplayer && mode === "welcome" && signIn
                  ? "Start a model in this browser without an account. Sign in to collaborate or open a model someone shared with you."
                  : "List your objects, define them and connect them. Then describe the people or agents that interact with them."}
              </p>
              <div className={s.choices}>
                {templates.map((t, i) => {
                  const Icon = symbols[i];
                  return (
                    <div key={t.title}>
                      {i === 1 && <h2>Start from a template</h2>}
                      <button
                        type="button"
                        onClick={() => {
                          choose(i);
                          go(1);
                        }}
                      >
                        <Icon />
                        <span>
                          {t.title}
                          <small>
                            {i
                              ? t.rows.length +
                                " objects · " +
                                t.links.length +
                                (t.links.length === 1
                                  ? " relationship"
                                  : " relationships")
                              : "Paste a list or type names separated by commas"}
                          </small>
                        </span>
                        <ArrowRight />
                      </button>
                    </div>
                  );
                })}
              </div>
              {mode === "welcome" && appleInstall && installed && (
                <p className={s.summary}>
                  This app uses its own library. To move an existing project,
                  export it in Safari and open the .ooux file here. Continue
                  editing in one place.
                </p>
              )}
              <div className={s.actions}>
                {mode === "welcome" && (
                  <button type="button" onClick={dismiss}>
                    Explore sample map
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (append) dismiss();
                    else {
                      remember();
                      blank();
                    }
                  }}
                >
                  {append ? "Cancel" : "Skip and start blank"}
                  <ArrowRight />
                </button>
                {mode === "welcome" && (
                  <ProjectFiles
                    preview={previewFile}
                    create={(model) => {
                      remember();
                      importModel(model);
                    }}
                    error={setImportError}
                  />
                )}
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <p>
                {index
                  ? "Rename, add or remove objects. Renaming keeps their connections. Removing an object also removes its links."
                  : "Put each section on its own line. Start with its name and a colon, then list objects separated by commas."}
              </p>
              {(!append || index > 0) && (
                <label>
                  {append ? "New section name" : "Model name"}
                  <input
                    value={title}
                    placeholder={append ? "Section name" : "My workspace"}
                    maxLength={60}
                    onChange={(e) => edit({ title: e.target.value })}
                  />
                </label>
              )}
              {index ? (
                <>
                  <div className={s.definitions}>
                    {rows.map((row, i) => (
                      <div className={s.row} key={row.id}>
                        <input
                          data-row=""
                          aria-label={"Object " + (i + 1)}
                          value={row.name}
                          onChange={(e) =>
                            changeRow(row.id, { name: e.target.value })
                          }
                        />
                        <button
                          type="button"
                          aria-label={"Remove " + row.name}
                          onClick={() => setRows(rows.filter((r) => r !== row))}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      edit({ rows: [...rows, entry("")] });
                      focusAddedRow();
                    }}
                  >
                    <Plus />
                    Add another object
                  </button>
                </>
              ) : (
                <>
                  <label className={s.list}>
                    Object names
                    <textarea
                      rows={5}
                      placeholder={
                        "Sales: Customer, Order\nCatalog: Product, Category\nInvoice, Payment"
                      }
                      value={draft.text}
                      onChange={(e) => edit({ text: e.target.value })}
                    />
                  </label>
                  <small>Objects without a section stay unassigned.</small>
                  {sections.length > 0 && (
                    <div className={s.groups}>
                      {sections.map((section) => (
                        <span key={section}>
                          {section || "Unassigned"} ·{" "}
                          {items.filter((r) => r.section === section).length}
                        </span>
                      ))}
                    </div>
                  )}
                  <p aria-live="polite">
                    {names.length} unique{" "}
                    {names.length === 1 ? "object" : "objects"}
                    {duplicates > 0 &&
                      " · " +
                        duplicates +
                        " duplicates skipped · first occurrence kept"}
                  </p>
                </>
              )}
            </>
          )}
          {step === 2 && (
            <>
              <p>
                What makes each object distinct? Write one sentence for each, or
                leave any blank to finish later.
              </p>
              <div className={s.definitions}>
                {rows.map((row) => (
                  <label key={row.id}>
                    <span>
                      {row.name}{" "}
                      <small>
                        {row.section || templateSection || "Unassigned"}
                      </small>
                    </span>
                    <textarea
                      aria-label={row.name}
                      rows={2}
                      placeholder={"What does “" + row.name + "” mean here?"}
                      value={row.definition}
                      onChange={(e) =>
                        changeRow(row.id, { definition: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              <p>
                {rows.filter((r) => r.definition.trim()).length} of{" "}
                {rows.length} defined
              </p>
            </>
          )}
          {step === 3 && (
            <>
              <p>
                {endpoints.length < 2
                  ? "A relationship needs two objects. Go back to add another, or continue with one."
                  : "Choose objects from any section. Read each row as a sentence, like “Customer places Order”. Leave the verb blank to skip it."}
              </p>
              <div className={s.definitions}>
                {links.map((link, i) => {
                  function endpoint(side: "source" | "target") {
                    return (
                      <select
                        aria-label={
                          (side === "source" ? "From " : "To ") + (i + 1)
                        }
                        value={link[side]}
                        onChange={(e) =>
                          patchLink(i, { [side]: e.target.value })
                        }
                      >
                        {[...groups].map(([section, members]) => (
                          <optgroup
                            key={section}
                            label={section || "Unassigned"}
                          >
                            {members.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    );
                  }
                  return (
                    <div className={s.edge} key={i}>
                      {endpoint("source")}
                      <input
                        data-row=""
                        aria-label={"Verb " + (i + 1)}
                        placeholder="contains"
                        value={link.label}
                        onChange={(e) =>
                          patchLink(i, { label: e.target.value })
                        }
                      />
                      {endpoint("target")}
                      <button
                        type="button"
                        aria-label={"Remove relationship " + (i + 1)}
                        onClick={() =>
                          edit({ links: links.filter((l) => l !== link) })
                        }
                      >
                        <Trash2 />
                      </button>
                    </div>
                  );
                })}
              </div>
              {endpoints.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    edit({
                      links: [
                        ...links,
                        {
                          source: rows[0].id,
                          target: endpoints[1].id,
                          label: "",
                        },
                      ],
                    });
                    focusAddedRow();
                  }}
                >
                  <Plus />
                  Add relationship
                </button>
              )}
            </>
          )}
          {step === 4 && (
            <>
              <p>
                Separate names with commas or leave these fields blank. Set
                permissions in the Access table and define individual agents in
                the Agents tab after setup.
              </p>
              <label>
                System roles
                <small>
                  Choose a preset or enter custom roles that apply across the
                  system.
                </small>
                <input
                  value={draft.roles}
                  aria-label="System roles"
                  placeholder="Manager, Support agent"
                  onChange={(e) => edit({ roles: e.target.value })}
                />
              </label>
              <div className={s.groups}>
                {presets.roles.map(({ name }) => {
                  const selected = roles.some((r) => key(r) === key(name));
                  return (
                    <button
                      type="button"
                      aria-pressed={selected}
                      key={name}
                      onClick={() =>
                        edit({
                          roles: (selected
                            ? roles.filter((r) => key(r) !== key(name))
                            : [...roles, name]
                          ).join(", "),
                        })
                      }
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              <label className={s.list}>
                Access levels
                <small>How is an actor connected to a specific record?</small>
                <input
                  value={draft.attributes}
                  placeholder="Assignee, Approver"
                  onChange={(e) => edit({ attributes: e.target.value })}
                />
              </label>
              <p className={s.summary}>
                {append && !index
                  ? sections.map((s) => s || "Unassigned").join(", ")
                  : title}{" "}
                · {rows.length} {rows.length === 1 ? "object" : "objects"} ·{" "}
                {count} {count === 1 ? "relationship" : "relationships"}
              </p>
            </>
          )}
          <div role="status">{step === 0 ? importError : error}</div>
          {step > 0 && (
            <div className={s.actions}>
              <button type="button" onClick={() => go(step - 1)}>
                <ArrowLeft />
                Back
              </button>
              <button className={s.next} disabled={blocked}>
                {step === 4
                  ? append
                    ? sections.includes("")
                      ? "Add objects"
                      : sections.length > 1
                        ? "Add sections"
                        : "Add section"
                    : "Create model"
                  : "Continue"}
                <ArrowRight />
              </button>
            </div>
          )}
        </div>
        <footer>
          <label>
            <input
              type="checkbox"
              checked={hidden}
              onChange={(e) => hide(e.target.checked)}
            />
            Don’t show again
          </label>
          <span>Search for “Getting started” to reopen</span>
        </footer>
      </form>
    </dialog>
  );
}
