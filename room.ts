import type { Version } from "./projects";
import type { Model } from "./model";
import { applyChanges, changes, type Change } from "./changes";
import {
  request,
  SharingError,
  empty,
  type ProjectRole,
  type People,
  type LiveState,
} from "./multiplayer";
type Frame =
  | ({ type: "people" } & People)
  | { type: "role"; role: ProjectRole }
  | { type: "versions" | "retry" }
  | { type: "conflict"; message: string }
  | {
      type: "snapshot";
      revision: number;
      model: Model;
      email?: string;
      role?: ProjectRole;
      restored?: boolean;
    }
  | { type: "edit"; revision: number; ops: Change[]; tx: string };

// One outstanding write per tab. Keep the optimistic view separate from the
// accepted revision so incoming edits can be applied underneath local work.
export class Room {
  id: string;
  email: string;
  state = empty;
  private listeners = new Set<() => void>();
  private socket?: WebSocket;
  private reconnect?: number;
  private timer?: number;
  private stopped = false;
  private delay = 350;
  private tx?: string;
  private pending: (() => void)[] = [];
  private acknowledged?: Model;
  private recovery?: Change[];
  revision = 0;
  model?: Model;
  constructor(id: string, email: string) {
    this.id = id;
    this.email = email;
  }
  private get key() {
    return "objectify.waiting." + this.id + "." + this.email;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  read = () => this.state;
  private notify(update: Partial<LiveState>) {
    this.state = { ...this.state, ...update };
    for (const f of this.listeners) f();
  }
  call<T = void>(action: string, data: object = {}) {
    return request<T>(action, { id: this.id, as: this.email, ...data });
  }
  versions = async () =>
    (await this.call<{ entries: Version[] }>("versions")).entries;
  version = async (v: Version) =>
    (await this.call<{ model: Model }>("version", { version: v.id })).model;
  save = (name: string, note: string) =>
    this.call<Version>("save-version", {
      details: { name, note },
      revision: this.revision,
    });
  edit = (v: Version, details?: { name: string; note: string }) =>
    this.call("edit-version", { version: v.id, details });
  restore = (v: Version, revision: number) =>
    this.call("restore", { version: v.id, revision });
  whenSaved = (action: () => void) => {
    if (!this.state.connected || this.state.conflict) return;
    if (this.state.dirty) {
      this.pending.push(action);
      this.flush();
    } else action();
  };
  private protect = (e: BeforeUnloadEvent) => {
    if (this.state.dirty || this.state.conflict) e.preventDefault();
  };
  private persist = () => {
    try {
      if (this.state.dirty && this.model && this.acknowledged)
        sessionStorage.setItem(
          this.key,
          JSON.stringify(
            this.recovery ?? changes(this.acknowledged, this.model),
          ),
        );
      else sessionStorage.removeItem(this.key);
    } catch {
      /* The unload warning still covers oversized edits. */
    }
  };
  start = () => {
    this.stopped = false;
    window.addEventListener("online", this.connect);
    window.addEventListener("offline", this.disconnect);
    window.addEventListener("pagehide", this.persist);
    window.addEventListener("beforeunload", this.protect);
    this.connect();
    return () => {
      this.stopped = true;
      clearTimeout(this.reconnect);
      clearTimeout(this.timer);
      this.socket?.close();
      window.removeEventListener("online", this.connect);
      window.removeEventListener("offline", this.disconnect);
      window.removeEventListener("pagehide", this.persist);
      window.removeEventListener("beforeunload", this.protect);
    };
  };
  private disconnect = () => {
    this.notify({ connected: false, online: [] });
    this.socket?.close();
  };
  connect = async () => {
    clearTimeout(this.reconnect);
    if (
      this.stopped ||
      this.state.denied ||
      (this.socket && this.socket.readyState < 2)
    )
      return;
    try {
      const { email } = await this.call<{ email: string }>("access");
      if (this.stopped || (this.socket && this.socket.readyState < 2)) return;
      if (email !== this.email) throw new SharingError(401, "Sign in again.");
      const url = new URL("/live/" + this.id, location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = (this.socket = new WebSocket(url));
      socket.onmessage = (e) => {
        if (socket !== this.socket || this.stopped) return;
        try {
          this.receive(JSON.parse(e.data));
        } catch {
          socket.close();
        }
      };
      socket.onclose = (e) => {
        if (this.stopped || socket !== this.socket) return;
        this.socket = undefined;
        this.tx = undefined;
        if (e.code === 4403) this.deny(e.reason);
        else this.retry();
      };
    } catch (e) {
      if (this.stopped) return;
      if (e instanceof SharingError && [401, 403].includes(e.status))
        this.deny(e.message);
      else this.retry();
    }
  };
  private deny(message: string) {
    clearTimeout(this.timer);
    this.model = this.acknowledged = undefined;
    this.recovery = undefined;
    this.pending = [];
    try {
      sessionStorage.removeItem(this.key);
    } catch {}
    this.notify({
      ...empty,
      role: undefined,
      denied: message,
      connected: false,
      project: undefined,
      dirty: false,
      conflict: undefined,
    });
  }
  private retry() {
    clearTimeout(this.reconnect);
    this.notify({ connected: false, online: [] });
    this.persist();
    this.reconnect = window.setTimeout(this.connect, this.delay);
    this.delay = Math.min(8000, 2 * this.delay);
  }
  private conflict(
    message = "You and a teammate changed the same field. Your changes are paused.",
  ) {
    this.pending = [];
    this.notify({ dirty: true, conflict: message });
    this.persist();
  }
  private receive(frame: Frame) {
    if (frame.type === "role") {
      if (frame.role === "viewer") this.view(this.acknowledged!);
      else this.notify({ role: frame.role, discarded: false });
      return;
    }
    if (frame.type === "people") {
      const { owner, members, online } = frame;
      this.notify({ owner, members, online });
      return;
    }
    if (frame.type === "versions") {
      this.notify({ history: this.state.history + 1 });
      return;
    }
    if (frame.type === "conflict") {
      this.tx = undefined;
      this.conflict(frame.message);
      return;
    }
    if (frame.type === "retry") {
      this.tx = undefined;
      this.schedule();
      return;
    }
    if (frame.type !== "snapshot" && frame.type !== "edit") return;
    const first = !this.acknowledged;
    const own = frame.type === "edit" && this.tx === frame.tx;
    if (
      frame.type === "edit" &&
      (first || frame.revision !== this.revision + 1)
    )
      throw Error("Missing revision");
    if (
      frame.type === "snapshot" &&
      frame.email &&
      frame.email !== this.email
    ) {
      this.socket?.close();
      this.deny("Session changed");
      return;
    }
    const server =
      frame.type === "snapshot"
        ? frame.model
        : applyChanges(this.acknowledged!, frame.ops);
    const role =
      frame.type === "snapshot" && frame.role ? frame.role : this.state.role;
    if (role === "viewer") {
      this.revision = frame.revision;
      this.delay = 350;
      this.view(server);
      return;
    }
    let pending: Change[] = [];
    if (first) {
      try {
        pending = JSON.parse(sessionStorage.getItem(this.key) ?? "[]");
      } catch {}
    } else if (!own && this.state.dirty)
      pending = this.recovery ?? changes(this.acknowledged!, this.model!);
    this.acknowledged = server;
    this.revision = frame.revision;
    this.delay = 350;
    if (own || frame.type === "snapshot") this.tx = undefined;
    if (!own && !this.state.conflict) {
      try {
        this.model = applyChanges(server, pending);
      } catch {
        this.recovery = pending;
        if (first) {
          try {
            this.model = applyChanges(server, pending, true);
          } catch {
            this.model = server;
          }
        }
        this.conflict();
      }
    }
    const dirty =
      !!this.state.conflict || !!changes(server, this.model!).length;
    if (!dirty) {
      this.recovery = undefined;
      try {
        sessionStorage.removeItem(this.key);
      } catch {}
    }
    this.notify({
      connected: true,
      role,
      dirty,
      remote: this.state.remote + Number(!own && !first),
      history: this.state.history + Number(frame.type === "snapshot"),
      project: (this.state.role === "viewer"
        ? undefined
        : this.state.project) ?? {
        id: this.id,
        revision: this.revision,
        model: this.model!,
      },
    });
    if (dirty) this.schedule();
    else this.pending.splice(0).forEach((f) => f());
  }
  // A viewer only follows the accepted document. Drop local write queues on
  // downgrade, including drafts left in the tab before a disconnected reload.
  private view(model: Model) {
    let discarded = this.state.discarded || this.state.dirty;
    if (this.state.role !== "viewer") {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.tx = undefined;
      this.recovery = undefined;
      this.pending = [];
      try {
        discarded ||= !!sessionStorage.getItem(this.key);
        sessionStorage.removeItem(this.key);
      } catch {}
    }
    this.acknowledged = this.model = model;
    this.notify({
      ...empty,
      conflict: undefined,
      role: "viewer",
      connected: true,
      discarded,
      project: { id: this.id, revision: this.revision, model },
    });
  }
  change(from: Model, to: Model) {
    if (this.state.role === "viewer" || this.state.conflict || !this.model)
      return;
    try {
      this.model =
        from === this.model ? to : applyChanges(this.model, changes(from, to));
      if (!this.state.dirty) this.notify({ dirty: true });
      this.schedule();
    } catch {
      this.recovery = changes(from, to);
      this.model = to;
      this.conflict();
    }
  }
  private schedule() {
    if (this.timer === undefined && !this.tx && !this.state.conflict)
      this.timer = window.setTimeout(this.flush, 55);
  }
  private flush = () => {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (
      this.state.role === "viewer" ||
      this.tx ||
      !this.model ||
      !this.acknowledged ||
      !this.state.connected ||
      this.state.conflict ||
      this.socket?.readyState !== WebSocket.OPEN
    )
      return;
    const ops = changes(this.acknowledged, this.model);
    if (!ops.length) {
      this.notify({ dirty: false });
      this.persist();
      this.pending.splice(0).forEach((f) => f());
      return;
    }
    this.tx = crypto.randomUUID();
    this.socket.send(
      JSON.stringify({
        type: "edit",
        ops,
        revision: this.revision,
        tx: this.tx,
      }),
    );
  };
  // Only offer a direct overwrite for one scalar. A deleted record or a
  // structural conflict should never be silently reconstructed from a draft.
  get choice() {
    if (!this.state.connected || this.recovery?.length !== 1) return;
    const [{ path, value }] = this.recovery;
    if (typeof value !== "string" || path.at(-1) === "image") return;
    let current: unknown = this.acknowledged;
    for (const key of path) {
      if (Array.isArray(key)) {
        if (!Array.isArray(current)) return;
        current = current.find((item) => item?.id === key[0]);
      } else if (
        current &&
        typeof current === "object" &&
        Object.hasOwn(current, key)
      ) {
        current = (current as Record<string, unknown>)[key];
      } else return;
    }
    if (typeof current !== "string") return;
    return { label: String(path.at(-1)), current, mine: value };
  }
  keepMine() {
    if (!this.choice || !this.acknowledged || !this.recovery) return;
    this.model = applyChanges(this.acknowledged, this.recovery, true);
    this.recovery = undefined;
    this.notify({ conflict: undefined, dirty: true });
    this.persist();
    this.schedule();
  }
  discard() {
    this.notify({ dirty: false, conflict: undefined });
    this.persist();
    location.reload();
  }
}
