import type { Model } from "./model";
import { prepare } from "./projects";
import { validate, InvalidSnapshot, sameJSON } from "./modelSchema";
export { InvalidSnapshot, type Snapshot } from "./modelSchema";

export async function readSnapshot(file: File) {
  if (!/\.ooux$/i.test(file.name))
    throw new InvalidSnapshot("Choose an .ooux project file.");
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new InvalidSnapshot(
      "Couldn’t read this .ooux file. Try another export.",
    );
  }
  if (data?.format === "ooux" && data.version !== 1)
    throw new InvalidSnapshot(
      "This .ooux format version isn’t supported by this editor.",
    );
  const snapshot = validate(data);
  // Reject files that would lose records, grants or identifiers during setup.
  const prepared = validate({ ...snapshot, model: prepare(snapshot.model) });
  if (!sameJSON(data.model, prepared.model))
    throw new InvalidSnapshot(
      "This file contains inconsistent model data. Please check the original export.",
    );
  return prepared;
}

export function exportSnapshot(
  projectId: string,
  model: Model,
  versionName?: string,
) {
  const file = validate({
    format: "ooux",
    version: 1,
    exportedAt: new Date().toISOString(),
    projectId,
    model: prepare(model),
  });
  const title = [model.title, versionName].filter(Boolean).join(" – ");
  const a = document.createElement("a");
  a.download =
    (title
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
      .trim()
      .slice(0, 140) || "Untitled") + ".ooux";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(file)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
