import { useRef } from "react";
import { FileUp, Upload } from "lucide-react";
import { readCSV, type Model } from "../model";

export function ProjectFiles({
  preview,
  create,
  error,
  disabled,
  closeMenu,
}: {
  preview: (file: File) => void;
  create: (model: Model) => void;
  error: (message: string) => void;
  disabled?: boolean;
  closeMenu?: () => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  function choose(extension: string) {
    const input = picker.current!;
    input.accept = extension;
    input.click();
  }
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          choose(".ooux");
        }}
      >
        <FileUp /> Open .ooux
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          choose(".csv");
        }}
      >
        <Upload /> Import CSV
      </button>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".ooux,.csv"
        onClick={(e) => e.stopPropagation()}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          if (
            e.target.accept === ".ooux" ||
            file.name.toLowerCase().endsWith(".ooux")
          ) {
            closeMenu?.();
            preview(file);
            return;
          }
          try {
            const model = readCSV(await file.text());
            // The model menu can close (e.g. Escape) while the chosen file loads.
            if (picker.current || closeMenu) create(model);
          } catch {
            error("Check your CSV. Each object needs a name column.");
          }
          closeMenu?.();
        }}
      />
    </>
  );
}
