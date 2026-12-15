import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { Room } from "./room";
export type { Room };
import type { Model } from "./model";
import type { Project } from "./projects";

export const multiplayer = import.meta.env.MODE === "multiplayer";
export const livePath = (id: string) => "/p/" + id;
export const routeId = multiplayer
  ? location.pathname.match(/^\/p\/([0-9a-f-]{36})(?:\/|$)/)?.[1]
  : undefined;
export type Provider = "google" | "chatgpt";
export type Identity = {
  email?: string;
  local: boolean;
  manualInvites?: boolean;
  providers: Provider[];
  beta?: boolean;
  admin?: boolean;
};
export function loginFlow() {
  return multiplayer ? new URLSearchParams(location.search).get("auth") : null;
}
export type InviteRole = "viewer" | "editor";
export type ProjectRole = InviteRole | "owner";
export const roleLabel = { owner: "Owner", editor: "Editor", viewer: "Viewer" };
export type LibraryEntry = {
  role: ProjectRole;
  id: string;
  title: string;
  owner: string;
  updatedAt: number;
};
export class SharingError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export async function request<T = void>(
  action: string,
  body: object = {},
): Promise<T> {
  try {
    const response = await fetch("/api/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (!response.ok) throw new SharingError(response.status, result.error);
    return result;
  } catch (err) {
    if (err instanceof SharingError) throw err;
    throw new SharingError(
      0,
      "Can’t reach the collaboration server. Check your connection and retry.",
    );
  }
}
export type People = {
  owner: string;
  members: { email: string; joined: number | null; role: InviteRole }[];
  online: string[];
};
export type LiveState = People & {
  project?: Project;
  role?: ProjectRole;
  discarded?: boolean;
  connected: boolean;
  denied?: string;
  dirty: boolean;
  conflict?: string;
  history: number;
  remote: number;
};
export const empty: LiveState = {
  owner: "",
  members: [],
  online: [],
  connected: false,
  dirty: false,
  history: 0,
  remote: 0,
};
const idle = () => empty,
  noop = () => () => {};
export function useRoom(room?: Room) {
  return useSyncExternalStore(room?.subscribe ?? noop, room?.read ?? idle);
}

// Keep a record editor's draft stable while open. Only its actual changed
// fields travel to the room. On close, reveal the merged result.
export function useSharedEdits(
  room: Room | undefined,
  model: Model,
  inEditor: boolean,
  receive: (m: Model) => void,
  resetHistory: () => void,
) {
  const state = useRoom(room);
  const rendered = useRef(model),
    generation = useRef(state.remote);
  useLayoutEffect(() => {
    if (!room || !room.model || state.conflict || state.role === "viewer")
      return;
    if (rendered.current !== model) {
      room.change(rendered.current, model);
      rendered.current = model;
    }
    if (generation.current !== state.remote) {
      resetHistory();
      generation.current = state.remote;
    }
    if (!inEditor && room.model !== rendered.current && !room.state.conflict) {
      resetHistory();
      rendered.current = room.model;
      receive(room.model);
    }
  });
  return state;
}
