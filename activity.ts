import { useSyncExternalStore } from "react";
export type Point = { x: number; y: number };
export type Camera = Point & { zoom: number };
export type Action =
  | ({ kind: "create"; id: string; name: string; definition: string } & Point)
  | ({ kind: "move"; id: string } & Point)
  | ({
      kind: "frame";
      id: string;
      width: number;
      height: number;
      resize: boolean;
      edge?: string;
      compact: boolean;
    } & Point)
  | { kind: "text"; id: string; field: string; text: string }
  | { kind: "record" | "connect"; id: string };
export type Sample = [time: number, x: number, y: number, zoom: number];
export type Motion = { sent: number; points: Sample[] };
type Data = {
  holding?: boolean;
  motion?: Motion;
  // Keep ordinary pointer samples distinct from camera playback, including
  // for older followers that interpret "motion" as a pan when the laser is off.
  pointerMotion?: Motion;
  camera?: Camera;
  spotlight?: string;
  gather?: "countdown" | "active";
  laser?: boolean;
  cursor?: Point;
  selected?: string;
  action?: Action;
};
export type Packet = {
  type: "activity";
  key: string;
  seq: number;
  email: string;
  revision: number;
  data: Data;
};
export type Peer = Data & {
  email: string;
  key: string;
  seq: number;
  seen: number;
  revision: number;
};
const none: Peer[] = [];
const idle = () => none,
  noop = () => () => {};
type View = "previews" | "drags" | "cursors" | "cameras" | "lasers" | "people";
function dragging(p?: Peer) {
  return p?.action?.kind === "move" || p?.action?.kind === "frame";
}
export function useActivity(channel?: Activity, view: View = "previews") {
  return useSyncExternalStore(
    channel?.subscribe ?? noop,
    channel ? () => channel.views[view] : idle,
  );
}
export class Activity {
  private local: Data = {};
  private listeners = new Set<() => void>();
  private peers = new Map<string, Peer>();
  private cursors = new Map<string, (peer: Peer) => void>();
  private audience = 0;
  get sharing() {
    return this.audience > 0;
  }
  readonly views: Record<View, Peer[]> = {
    previews: none,
    drags: none,
    cursors: none,
    cameras: none,
    lasers: none,
    people: none,
  };
  private timer?: number;
  private pulse?: number;
  private settle?: number;
  private last = 0;
  private interval = 72;
  private idle?: number;
  private lastPointer = 0;
  private hide = () => {
    this.idle = undefined;
    if (!this.local.cursor) return;
    const remaining = this.lastPointer + 4500 - performance.now();
    if (remaining > 0) this.idle = window.setTimeout(this.hide, remaining);
    else this.update({ cursor: undefined });
  };
  private moving = false;
  private samples: Sample[] = [];
  private sample(point: Point, zoom: number) {
    const now = Math.round(performance.now());
    const points = this.samples;
    let prev = points.at(-1);
    if (prev && (now - prev[0] > 180 || !!prev[3] !== !!zoom)) {
      points.length = 0;
      prev = undefined;
    }
    if (prev && prev[1] === point.x && prev[2] === point.y && prev[3] === zoom)
      return;
    if (prev && prev[0] === now) points.pop();
    points.push([now, point.x, point.y, zoom]);
    // Remove points reproduced to within a fraction of a display pixel by
    // linear motion. Keep bends and speed changes, even on straight lines.
    if (points.length >= 3) {
      const a = points[points.length - 3],
        b = points[points.length - 2],
        c = points[points.length - 1];
      const t = (b[0] - a[0]) / (now - a[0]);
      const error = (k: number) => a[k] + (c[k] - a[k]) * t - b[k];
      if (
        a[0] > this.last &&
        Math.hypot(error(1), error(2)) * (zoom || 1) < 0.6 &&
        Math.abs(error(3)) < 0.0002
      )
        points.splice(-2, 1);
    }
    if (points.length > 8) points.shift();
    this.moving = true;
  }
  constructor(private send: (data: Data) => void) {}
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  editing(id: string) {
    return this.local.action?.kind === "text" && this.local.action.id === id;
  }
  // Moving an existing cursor only wakes its DOM element. React owns the
  // mount/unmount, the labels and controls, and document previews.
  track(key: string, render: (peer: Peer) => void) {
    this.cursors.set(key, render);
    const peer = this.peers.get(key);
    if (peer?.cursor) render(peer);
    return () => {
      this.cursors.delete(key);
    };
  }
  // A remote drag and its pointer share a single animation clock. Retain
  // the sender's grab offset (including snapping) in canvas coordinates.
  private drawn = new Map<string, Point>();
  position(key: string, point: Point) {
    const last = this.drawn.get(key);
    if (last?.x === point.x && last.y === point.y) return;
    this.drawn.set(key, point);
    const peer = this.peers.get(key);
    if (!dragging(peer) || peer?.holding) return;
    this.refreshDrags();
    this.listeners.forEach((f) => f());
  }
  private refreshDrags() {
    this.views.drags = Array.from(this.peers.values())
      .filter(dragging)
      .map((p) => {
        const point = this.drawn.get(p.key),
          a = p.action;
        if (
          p.holding ||
          !point ||
          !p.cursor ||
          (a?.kind !== "move" && a?.kind !== "frame")
        )
          return p;
        const dx = point.x - p.cursor.x,
          dy = point.y - p.cursor.y;
        if (a.kind === "frame" && a.resize) {
          if (!a.edge) return p;
          const left = a.edge.includes("w") ? dx : 0;
          const top = a.edge.includes("n") ? dy : 0;
          return {
            ...p,
            action: {
              ...a,
              x: a.x + left,
              y: a.y + top,
              width: Math.max(
                1,
                a.width - left + (a.edge.includes("e") ? dx : 0),
              ),
              height: Math.max(
                1,
                a.height - top + (a.edge.includes("s") ? dy : 0),
              ),
            },
          };
        }
        return { ...p, action: { ...a, x: a.x + dx, y: a.y + dy } };
      });
  }
  private replace(key: string, peer?: Peer) {
    const prev = this.peers.get(key);
    if (peer) this.peers.set(key, peer);
    else this.peers.delete(key);
    if (!peer?.cursor || peer.laser) this.drawn.delete(key);
    const sameDrag =
      dragging(peer) &&
      prev?.action?.kind === peer?.action?.kind &&
      prev?.action?.id === peer?.action?.id;
    const changedAction =
      prev?.selected !== peer?.selected ||
      (!sameDrag &&
        prev?.action !== peer?.action &&
        JSON.stringify(prev?.action) !== JSON.stringify(peer?.action));
    const availability = !!prev?.camera !== !!peer?.camera;
    const camera =
      availability ||
      prev?.camera?.x !== peer?.camera?.x ||
      prev?.camera?.y !== peer?.camera?.y ||
      prev?.camera?.zoom !== peer?.camera?.zoom ||
      prev?.gather !== peer?.gather ||
      prev?.spotlight !== peer?.spotlight;
    const pointer =
      prev?.cursor?.x !== peer?.cursor?.x ||
      prev?.cursor?.y !== peer?.cursor?.y ||
      prev?.pointerMotion?.sent !== peer?.pointerMotion?.sent;
    const laser = !!prev?.laser || !!peer?.laser;
    const cursor =
      changedAction ||
      !!(prev?.cursor && !prev.laser) !== !!(peer?.cursor && !peer.laser);
    if (peer?.cursor && !peer.laser && pointer) this.cursors.get(key)?.(peer);
    // Continued drag packets will publish through position() at paint time.
    const drag =
      (dragging(prev) || dragging(peer)) &&
      (!sameDrag || !peer?.pointerMotion || !this.cursors.has(key));
    if (!(cursor || camera || laser || drag)) return;
    if (drag) this.refreshDrags();
    const all = Array.from(this.peers.values());
    if (cursor)
      this.views.cursors = all.filter(
        (p) => (p.cursor && !p.laser) || p.selected || p.action,
      );
    if (changedAction)
      this.views.previews = all.filter((p) => p.action || p.selected);
    if (camera) this.views.cameras = all.filter((p) => p.camera);
    if (availability) this.views.people = this.views.cameras;
    if (laser) this.views.lasers = all.filter((p) => p.laser && p.cursor);
    this.listeners.forEach((f) => f());
  }
  private watch() {
    if (this.pulse !== undefined) return;
    this.pulse = window.setInterval(() => {
      const now = Date.now();
      for (const [key, peer] of this.peers)
        if (now - peer.seen >= 5500) this.replace(key);
      if (
        this.sharing &&
        (this.local.camera || this.local.action || this.local.selected)
      ) {
        if (performance.now() - this.last > 1800) this.update({});
      } else if (!this.peers.size) {
        clearInterval(this.pulse);
        this.pulse = undefined;
      }
    }, 2000);
  }
  private flush = () => {
    this.timer = undefined;
    if (!this.sharing) return;
    this.last = performance.now();
    const last = this.samples.at(-1);
    const target = last && (last[3] ? this.local.camera : this.local.cursor);
    const matches =
      last && target && last[1] === target.x && last[2] === target.y;
    const moving = this.moving && matches;
    this.moving = false;
    this.interval = 72;
    if (moving && last) {
      const field = last[3] || this.local.laser ? "motion" : "pointerMotion";
      // Slow, nearly straight sweeps need fewer batches. The simplifier
      // retains extra points whenever it sees a bend or a speed change.
      const first = this.samples[0];
      if (
        field === "pointerMotion" &&
        this.samples.length === 3 &&
        last[0] - first[0] >= 48 &&
        Math.hypot(last[1] - first[1], last[2] - first[2]) *
          (this.local.camera?.zoom ?? 1) <
          42
      )
        this.interval = 96;
      this.send({
        ...this.local,
        [field]: { sent: Math.round(this.last), points: this.samples },
      });
      // A pause confirms the exact endpoint. Only arm a timer per batch,
      // and let a subsequent input cancel it without sending another packet.
      if (!last[3] && this.samples.length > 1 && this.last - last[0] <= 26) {
        this.settle = window.setTimeout(() => {
          if (this.moving || this.timer !== undefined) return;
          this.samples = [];
          this.flush();
        }, 40);
      }
    } else this.send(this.local);
    // Repeat the last point in the next packet to bridge a dropped sample.
    this.samples = last && matches ? [last] : [];
  };
  update = (part: Partial<Data>) => {
    const prev = this.local;
    if (
      part.cursor &&
      prev.cursor?.x === part.cursor.x &&
      prev.cursor.y === part.cursor.y &&
      part.laser === prev.laser &&
      !("action" in part)
    )
      return;
    this.local = { ...prev, ...part };
    if (!this.sharing) return;
    if (part.cursor) {
      this.lastPointer = performance.now();
      if (this.idle === undefined)
        this.idle = window.setTimeout(this.hide, 4500);
    }
    const laser = !!(this.local.laser && this.local.cursor);
    let urgent =
      !!(prev.laser && prev.cursor) !== laser ||
      !!prev.cursor !== !!this.local.cursor;
    if (urgent || part.camera || part.cursor || "action" in part)
      clearTimeout(this.settle);
    if (urgent) this.samples = [];
    // During a pan, the camera owns the samples. The absolute pointer
    // position is still included in the same packet.
    if (part.cursor && (laser || !this.moving || !this.samples.at(-1)?.[3])) {
      this.sample(part.cursor, 0);
      const n = this.samples.length;
      if (n >= 3) {
        const a = this.samples[n - 3],
          b = this.samples[n - 2],
          c = this.samples[n - 1];
        if ((b[1] - a[1]) * (c[1] - b[1]) + (b[2] - a[2]) * (c[2] - b[2]) < 0)
          urgent = true;
      }
    } else if (!laser && part.camera)
      this.sample(part.camera, part.camera.zoom);
    if (this.local.camera || this.local.action || this.local.selected)
      this.watch();
    if (
      urgent ||
      ("action" in part && part.action?.kind !== prev.action?.kind)
    ) {
      urgent = true;
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.timer !== undefined) return;
    const interval = urgent ? 34 : this.local.action ? 50 : this.interval;
    const wait = this.last + interval - performance.now();
    // Pointer capture precedes the drag handler, and blur precedes commit.
    // Coalesce both halves of the same event before sending a preview.
    if (wait <= 0 && !this.local.action && !("action" in part)) this.flush();
    else this.timer = window.setTimeout(this.flush, Math.max(0, wait));
  };
  receive(frame: Packet, revision: number) {
    const prev = this.peers.get(frame.key);
    if (prev && prev.seq >= frame.seq) return;
    const peer = {
      ...frame.data,
      email: frame.email,
      key: frame.key,
      seq: frame.seq,
      revision: frame.revision,
      seen: Date.now(),
    };
    if (frame.revision !== revision) peer.action = undefined;
    else if (peer.holding && prev?.revision === revision && !peer.action)
      peer.action = prev.action;
    this.replace(frame.key, peer);
    this.watch();
  }
  reconcile(
    revision: number,
    online?: string[],
    connections?: string[],
    viewers?: string[],
  ) {
    for (const [key, p] of this.peers) {
      if (
        (online && !online.includes(p.email)) ||
        (connections && !connections.includes(key))
      )
        this.replace(key);
      else if (
        (p.revision !== revision || viewers?.includes(p.email)) &&
        p.action
      )
        this.replace(key, { ...p, action: undefined });
    }
    if (connections || online) {
      const count = Math.max(0, (connections ?? online)!.length - 1);
      const joined = count > this.audience;
      this.audience = count;
      if (!this.sharing) {
        this.samples = [];
        this.moving = false;
        this.local = { ...this.local, cursor: undefined };
        clearTimeout(this.timer);
        clearTimeout(this.settle);
        this.timer = undefined;
      } else if (
        joined &&
        (this.local.camera || this.local.selected || this.local.action)
      )
        this.update({});
    }
  }
  reset() {
    this.audience = 0;
    this.local = {};
    this.samples = [];
    this.moving = false;
    for (const key of this.peers.keys()) this.replace(key);
    clearTimeout(this.timer);
    clearInterval(this.pulse);
    clearTimeout(this.settle);
    clearTimeout(this.idle);
    this.pulse = this.timer = this.idle = undefined;
  }
}

// Only share explicitly supported fields. Keep notes, searches and arbitrary form inputs private.
const fields = new Map([
  ["Name", "name"],
  ["Definition", "definition"],
  ["Relationship", "label"],
  ["Actions", "actions"],
  ["Views", "views"],
  ["New attribute", "attribute"],
  ["Attribute name", "attribute"],
  ["New action", "action"],
  ["Action name", "action"],
  ["New view", "view"],
  ["View name", "view"],
]);
export function fieldPreview(
  id: string,
  target: EventTarget,
): Extract<Action, { kind: "text" }> | undefined {
  if (!(
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
  ))
    return;

  const field =
    target.dataset.preview ||
    fields.get(target.getAttribute("aria-label") || "");
  if (field)
    return { kind: "text", id, field, text: target.value.slice(0, 768) };
}
export function objectPreview(
  o: Point & { name: string; definition: string; id: string },
  name = o.name,
): Action {
  return {
    kind: "create",
    id: o.id,
    x: o.x,
    y: o.y,
    name: name.slice(0, 160),
    definition: o.definition.slice(0, 280),
  };
}
