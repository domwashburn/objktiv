import { uid } from "./model";
import {
  request,
  SharingError,
  type Room,
  type SharedProject,
} from "./multiplayer";
import {
  finishMove,
  pendingMoves,
  stageLocal,
  type LocalMove,
  type Version,
} from "./projects";

function confirmed(move: LocalMove) {
  return request<{ moved: boolean }>("move-status", {
    as: move.email,
    id: move.from,
    to: move.to,
  }).then((result) => result.moved);
}

// A tab can close after the server commits and before IndexedDB publishes
// the model. Only a receipt matching this account and destination unlocks it.
export async function recoverMoves(email: string, from?: string) {
  let recovered = false;
  for (const move of await pendingMoves(email, from)) {
    if (await confirmed(move)) {
      await finishMove(move, true, !!from);
      recovered = true;
    }
  }
  return recovered;
}

export async function makeLocal(project: SharedProject, room?: Room) {
  const { id: from, email } = project;
  const { model, revision } = room ?? (await project.download());
  const ready = () =>
    !room ||
    (room.state.connected &&
      !room.state.dirty &&
      !room.state.conflict &&
      room.state.role === "owner" &&
      revision === room.revision);
  const changed = "Wait for the latest changes to sync, then try again.";
  if (!model || !ready()) throw Error(changed);
  const { entries, stamp } = await project.call<{
    entries: Version[];
    stamp: string;
  }>("prepare-local", { revision });
  // Read each snapshot separately to stay within the hosted response limit.
  const history = [];
  for (const entry of entries)
    history.push({ entry, model: await project.version(entry) });
  if (!ready()) throw Error(changed);
  const move = { from, email, to: uid() };
  try {
    await stageLocal(move, model, history);
  } catch {
    throw Error(
      "Couldn’t save the model and versions in this browser. Check available storage. Sharing is still on.",
    );
  }
  if (!ready()) {
    await finishMove(move, false, false);
    throw Error(changed);
  }
  try {
    await project.call("unshare", { to: move.to, revision, stamp });
  } catch (error) {
    if (
      error instanceof SharingError &&
      error.status >= 400 &&
      error.status < 500
    ) {
      await finishMove(move, false, false);
      throw error;
    }
    // A timeout is ambiguous. Never discard the only saved model on a
    // network error, even if the confirmation request also fails.
    if (!(await confirmed(move).catch(() => false)))
      throw Error(
        "Couldn’t confirm the move. Reopen Projects when you’re online to check again.",
      );
  }
  await finishMove(move, true, !!room);
  if (room) location.replace("/");
}
