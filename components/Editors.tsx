import { fieldPreview } from "../activity";
import { Structure } from "./Structure";
import { useLayoutEffect, useState } from "react";
import {
  X,
  Focus,
  Trash2,
  Copy,
  ExternalLink,
  Check,
  Table2,
  Workflow,
  Link2,
  ArrowUpRight,
  Maximize2,
} from "lucide-react";
import { enabled, modeNames } from "../access";
import type { Context } from "../main";
import { icons, key, colors, type Obj, type Link } from "../model";
import s from "./ui.module.scss";

import { pathShortcut } from "./path";
function Section({ c, o }: { c: Context; o: Obj }) {
  return (
    <select
      value={o.section}
      onChange={(e) => c.patch(o.id, { section: e.target.value })}
    >
      <option value="">Unassigned</option>
      {c.m.sections.map((a) => (
        <option key={a}>{a}</option>
      ))}
    </select>
  );
}
export function Inspector(c: Context) {
  const { m, selected: id, select, update } = c,
    o = m.objects.find((a) => a.id === id),
    l = m.links.find((a) => a.id === id);
  const [pick, setPick] = useState(false);

  const patch = (p: Partial<Obj>) => c.patch(id, p);
  const wire = (p: Partial<Link>) =>
    update({ ...m, links: m.links.map((a) => (a === l ? { ...a, ...p } : a)) });
  const name = (id: string) => m.objects.find((a) => a.id === id)?.name;
  const dup = m.objects.filter((t) => o && key(t) === key(o) && t !== o);
  const activity = c.room?.activity;
  useLayoutEffect(
    () => () => {
      if (activity?.editing(id)) activity.update({ action: undefined });
    },
    [activity, id],
  );
  if (!o && !l) return null;
  const Icon = o ? icons[o.icon as keyof typeof icons] || icons.Box : Link2;
  return (
    <section
      className={s.panel}
      data-path-record={id}
      onInputCapture={(e) => {
        const action = fieldPreview(id, e.target);
        if (action) activity?.update({ action });
      }}
      onBlurCapture={(e) => {
        if (fieldPreview(id, e.target)) activity?.update({ action: undefined });
      }}
      aria-label={o ? "Object inspector" : "Relationship inspector"}
    >
      <header>
        <span className={s.tile} style={{ color: o ? c.color(o) : l?.color }}>
          <Icon />
        </span>
        <strong>{o ? o.name || "Untitled" : "Relationship"}</strong>
        <button
          title={"Isolate path (" + pathShortcut + ")"}
          aria-label="Isolate path"
          aria-keyshortcuts="Meta+Shift+I Control+Shift+I"
          onClick={() => c.isolate({ id })}
        >
          <Focus />
        </button>
        <button
          title={c.isTable ? "Show on diagram" : "Show in table"}
          onClick={() => c.showRecord(id, !c.isTable)}
        >
          {c.isTable ? <Workflow /> : <Table2 />}
        </button>
        <button
          title="Expand details"
          aria-label="Expand details"
          onClick={() => c.expand(id)}
        >
          <Maximize2 />
        </button>
        <button title="Close details" onClick={() => select("")}>
          <X />
        </button>
      </header>
      {o && (
        <>
          <label>
            Name
            <input
              autoFocus={/^New object \d+$/.test(o.name)}
              onFocus={(e) => {
                if (/^New object \d+$/.test(o.name)) e.target.select();
              }}
              data-preview="name"
              value={o.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          {dup.map((t) => (
            <div className={s.warn} key={t.id}>
              Same name · {t.section} {t.definition}
              <button onClick={() => select(t.id)}>Review other</button>
              <button onClick={() => c.remove(t.id, id)}>
                Keep this object and move links here
              </button>
            </div>
          ))}
          <div className={s.sectionRow}>
            <label>
              Section
              <Section c={c} o={o} />
            </label>
            <button
              title="Choose icon"
              aria-expanded={pick}
              onClick={() => setPick(!pick)}
            >
              <Icon color={c.color(o)} />
              Icon
            </button>
          </div>
          {pick && (
            <div className={s.icons}>
              {Object.entries(icons).map(([k, I]) => (
                <button
                  title={k}
                  key={k}
                  onClick={() => {
                    patch({ icon: k });
                    setPick(false);
                  }}
                >
                  <I />
                </button>
              ))}
            </div>
          )}
          <label>
            Definition
            <textarea
              placeholder="What is this object?"
              data-preview="definition"
              value={o.definition}
              onChange={(e) => patch({ definition: e.target.value })}
            />
          </label>
          <label>
            Actions
            <input
              placeholder="Create, edit, share"
              key={o.actions}
              data-preview="actions"
              defaultValue={o.actions}
              onBlur={(e) => {
                if (e.target.value !== o.actions)
                  patch({ actions: e.target.value });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  e.stopPropagation();
                  e.currentTarget.value = o.actions;
                  e.currentTarget.blur();
                }
              }}
            />
          </label>
          <label>
            Views · one per line
            <textarea
              key={o.views}
              data-preview="views"
              defaultValue={o.views}
              placeholder={"List\nDetail\nCalendar"}
              onBlur={(e) => {
                if (e.target.value !== o.views)
                  patch({ views: e.target.value });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey))
                  e.currentTarget.blur();
                if (e.key === "Escape") {
                  e.stopPropagation();
                  e.currentTarget.value = o.views;
                  e.currentTarget.blur();
                }
              }}
            />
          </label>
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
          {enabled(o, "attributes") && (
            <button
              onClick={() => c.showPermissions(o.id, undefined, "attributes")}
            >
              <Table2 />
              Edit access level permissions
              <ArrowUpRight />
            </button>
          )}
          {enabled(o, "roles") && (
            <label>
              Access label
              <input
                value={o.access}
                onChange={(e) => patch({ access: e.target.value })}
              />
            </label>
          )}
          <hr />
          <Structure key={o.id} model={m} o={o} change={update} go={select} />
          <select
            aria-label="Connect object"
            value=""
            onChange={(e) => c.connect(id, e.target.value)}
          >
            <option disabled value="">
              + Connect object
            </option>
            {m.objects
              .filter((t) => t !== o)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
          <hr />
          <details open={!!o.image || !!o.url}>
            <summary>Prototype & reference image</summary>
            <label>
              Prototype link
              <input
                type="url"
                placeholder="https://"
                value={o.url || ""}
                onChange={(e) => patch({ url: e.target.value })}
              />
            </label>
            {/^https?:\/\//i.test(o.url || "") && (
              <a href={o.url} target="_blank" rel="noreferrer">
                Open prototype <ExternalLink />
              </a>
            )}
            <label>
              Reference image
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onload = () =>
                      patch({ image: String(reader.result) });
                    reader.readAsDataURL(file);
                  }
                }}
              />
            </label>
            {o.image && (
              <>
                <img alt={o.name + " reference"} src={o.image} />
                <button onClick={() => patch({ image: "" })}>
                  Remove image
                </button>
              </>
            )}
          </details>
          <hr />
          <button onClick={() => c.add(undefined, o)}>
            <Copy />
            Duplicate object
          </button>
        </>
      )}
      {l && (
        <>
          <div className={s.endpoints}>
            {[l.source, l.target].map((key, i) => (
              <button
                key={key}
                onClick={() => {
                  select(key);
                  c.center({ id: key });
                }}
              >
                <small>{i ? "To" : "From"}</small>
                {name(key)}
                <ArrowUpRight />
              </button>
            ))}
          </div>
          <label>
            Relationship
            <input
              autoFocus
              data-preview="label"
              value={l.label}
              onChange={(e) => wire({ label: e.target.value })}
            />
          </label>
          <label>
            Local name
            <input
              value={l.localName ?? ""}
              onChange={(e) => wire({ localName: e.target.value })}
            />
          </label>
          <label>
            Relationship notes
            <textarea
              value={l.relationshipNotes ?? ""}
              onChange={(e) => wire({ relationshipNotes: e.target.value })}
            />
          </label>
          <label>
            Direction
            <select
              value={l.direction || "Forward"}
              onChange={(e) => wire({ direction: e.target.value })}
            >
              {["Forward", "Reverse", "Both", "None"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Line style
            <select
              value={l.dashed ? "Dashed" : "Solid"}
              onChange={(e) => wire({ dashed: e.target.value === "Dashed" })}
            >
              <option>Solid</option>
              <option>Dashed</option>
            </select>
          </label>
          Color
          <button
            aria-pressed={!l.color}
            onClick={() => wire({ color: undefined })}
          >
            {!l.color && <Check />}Automatic
          </button>
          <div className={s.icons}>
            {["#9299a8", ...colors].map((color) => (
              <button
                key={color}
                style={{ background: color, color: "white" }}
                title={color}
                onClick={() => wire({ color })}
              >
                {l.color === color && <Check />}
              </button>
            ))}
          </div>
        </>
      )}
      <button className={s.danger} onClick={() => c.remove(id)}>
        <Trash2 />
        Delete {o ? "object" : "connection"}
      </button>
    </section>
  );
}
