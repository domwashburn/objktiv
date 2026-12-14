import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Model } from "./model";
import {
  checkpoint,
  ProjectConflict,
  saveProject,
  type Project,
  type ProjectRef,
} from "./projects";

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

export function useAutosave(project: Project, model: Model, paused: boolean) {
  const ref = useRef<ProjectRef>({
    id: project.id,
    revision: project.revision,
  });
  const pending = useRef(Promise.resolve(true));
  const [retryCount, setRetryCount] = useState(0);
  const [state, setState] = useState<
    "saved" | "saving" | "failed" | "conflict"
  >("saved");
  const first = useRef(true);
  useLayoutEffect(() => {
    if (paused) return;
    if (first.current) {
      first.current = false;
      if (project.revision && !project.recovering) return;
    }
    // Keep one write in flight. Skip any queued snapshots superseded by a
    // newer edit, but always advance the revision for writes that committed.
    let latest = true;
    setState("saving");
    pending.current = pending.current.then(async () => {
      if (!latest) return false;
      try {
        ref.current = await saveProject(ref.current, model);
        if (latest) setState("saved");
        return true;
      } catch (error) {
        if (latest)
          setState(error instanceof ProjectConflict ? "conflict" : "failed");
        return false;
      }
    });
    return () => {
      latest = false;
    };
  }, [model, paused, project, retryCount]);

  useLayoutEffect(() => {
    if (state !== "saving") return;
    const savePending = (event: PageTransitionEvent) => {
      if (!event.persisted) checkpoint(ref.current, model);
    };
    window.addEventListener("pagehide", savePending);
    return () => window.removeEventListener("pagehide", savePending);
  }, [state, model]);

  useEffect(() => {
    if (state === "saved") return;
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  function whenSaved(action: () => void) {
    if (state === "saved") action();
    else {
      const write = pending.current;
      write.then((ok) => {
        if (ok && write === pending.current) action();
      });
    }
  }
  return {
    state,
    ref,
    whenSaved,
    discard() {
      window.removeEventListener("beforeunload", warn);
      location.reload();
    },
    retry: () => setRetryCount((count) => count + 1),
    status:
      state === "saved"
        ? "Saved locally"
        : state === "saving"
          ? "Saving…"
          : "Save failed",
  };
}
