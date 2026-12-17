import { useEffect, useState } from "react";
import { Eye, Focus, Library, X } from "lucide-react";
import { useModel } from "../main";
import { Diagram } from "./Diagram";
import { PeopleButton } from "./ShareButton";
import type { Model, Field } from "../model";
import type { Room } from "../multiplayer";
import brand from "../identity.svg?url";
import { PathView } from "./index";
import ui from "./ui.module.scss";
import s from "./Viewer.module.scss";

type Browse = { model: Model; selected: string; inspect: (id: string) => void };
function fieldNames(fields: Field[] = []): string {
  return fields
    .map((f) =>
      [
        f.name,
        f.allowedValues?.join(", "),
        f.children?.length && fieldNames(f.children),
      ]
        .filter(Boolean)
        .join(" · "),
    )
    .join("\n");
}

function Details({
  model,
  selected,
  inspect,
  color,
}: Browse & { color: (section: string) => string }) {
  const [path, showPath] = useState(false);
  const object = model.objects.find((o) => o.id === selected);
  const link = model.links.find((l) => l.id === selected);
  if (!object && !link) return null;
  const names = new Map(model.objects.map((o) => [o.id, o.name]));
  const info = object
    ? [
        ["Section", object.section],
        ["Definition", object.definition],
        ["Attributes", fieldNames(object.fields)],
        ["Actions", object.actions],
        ["Views", object.views],
        ["Access", object.access],
        ["Related objects", object.localObjects?.map((o) => o.name).join(", ")],
        ["Notes", object.notes],
      ]
    : [
        ["From", names.get(link!.source)],
        ["To", names.get(link!.target)],
        ["Direction", link!.direction],
        ["Local name", link!.localName],
        ["Notes", link!.relationshipNotes],
      ];
  return (
    <section className={s.details} aria-label="Details">
      <header>
        <small>{object ? "Object" : "Relationship"}</small>
        <button aria-label="Close details" onClick={() => inspect("")}>
          <X />
        </button>
      </header>
      <h2>{object?.name || link?.label || "Untitled"}</h2>
      {object?.image && <img src={object.image} alt="" />}
      <dl>
        {info.map(
          ([label, value]) =>
            value && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
      {object &&
        model.links
          .filter((l) => l.source === selected || l.target === selected)
          .map((l) => (
            <button key={l.id} onClick={() => inspect(l.id)}>
              {names.get(l.source)} · {l.label || "→"} · {names.get(l.target)}
            </button>
          ))}
      {link &&
        [link.source, link.target].map((id) => (
          <button key={id} onClick={() => inspect(id)}>
            View {names.get(id)}
          </button>
        ))}
      <button className={s.isolate} onClick={() => showPath(true)}>
        <Focus /> Isolate path
      </button>
      {path && (
        <PathView
          model={model}
          id={selected}
          color={(o) => o.color || color(o.section)}
          close={() => showPath(false)}
        />
      )}
    </section>
  );
}

export default function Viewer({
  model,
  room,
  signOut,
}: {
  model: Model;
  room: Room;
  signOut: () => void;
}) {
  const c = useModel(room.state.project!, () => {}, room);
  const { connected, discarded } = c.live;
  const { selected, select: inspect, sectionColor: color } = c;
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) inspect("");
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  const props = { model, selected, inspect };
  return (
    <div className={ui.app + " " + s.viewer}>
      <header className={s.bar}>
        <a href="/?projects=1" aria-label="Projects" title="Projects">
          <img width="28" height="28" alt="" src={brand} />
          <span>
            <Library /> Projects
          </span>
        </a>
        <h1 title={model.title}>{model.title}</h1>
        <span className={s.badge}>
          <Eye /> View only
        </span>
        <input
          type="search"
          aria-label="Search objects"
          placeholder="Search objects"
          value={c.query}
          onChange={(e) => c.find(e.target.value)}
        />
        <PeopleButton c={c} />
        <button title={room.email} onClick={signOut}>
          Sign out
        </button>
      </header>
      {!connected && (
        <div className={s.status} role="status">
          Reconnecting… Showing the last synced model.
        </div>
      )}
      {discarded && (
        <div className={s.status} role="alert">
          Your access changed to view only. Unsent edits were not applied.
        </div>
      )}
      <div className={s.content}>
        <Diagram {...c} />
        {selected && <Details key={selected} {...props} color={color} />}
      </div>
    </div>
  );
}
