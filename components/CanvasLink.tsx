import { useReactFlow } from "@xyflow/react";
import { useLocation } from "react-router-dom";
import { Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { Context } from "../main";
import { livePath } from "../multiplayer";
import s from "./Live.module.scss";

export function CanvasLink({ c }: { c: Context }) {
  const rf = useReactFlow();
  const { hash: destination } = useLocation();
  const [status, setStatus] = useState("");
  const [manual, setManual] = useState("");
  const label = c.selected ? "Copy link to selection" : "Copy link to view";
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 2800);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    const url = new URL(livePath(c.projectId), location.origin);
    const hash = new URLSearchParams();
    if (c.selected) hash.set("object", c.selected);
    else {
      const { x, y, zoom } = rf.getViewport();
      const board = document.querySelector<HTMLElement>("[data-live-board]")!;
      hash.set(
        "view",
        [
          (board.clientWidth / 2 - x) / zoom,
          (board.clientHeight / 2 - y) / zoom,
          zoom,
        ]
          .map((n) => +n.toFixed(4))
          .join(","),
      );
    }
    url.hash = hash.toString();
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus(c.selected ? "Selection link copied" : "View link copied");
    } catch {
      setManual(url.href);
    }
  }
  useEffect(() => {
    if (!rf.viewportInitialized) return;
    function follow() {
      let hash = location.hash.slice(1);
      try {
        const key = "objectify.link." + location.pathname;
        hash ||= sessionStorage.getItem(key) ?? "";
        sessionStorage.removeItem(key);
      } catch {}
      const params = new URLSearchParams(hash);
      const id = params.get("object");
      if (id) {
        if (![...c.m.objects, ...c.m.links].some((o) => o.id === id)) {
          setStatus("This selection no longer exists");
          return;
        }
        c.filterBy("");
        c.find("");
        c.select(id);
        c.center({ id });
      } else if (params.has("view")) {
        const coords = params.get("view")!.split(",").map(Number);
        const [x, y, zoom] = coords;
        if (
          coords.length !== 3 ||
          coords.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e7) ||
          zoom < 0.2 ||
          zoom > 2
        )
          return;
        c.select("");
        c.filterBy("");
        c.find("");
        rf.setCenter(x, y, { zoom });
      }
    }
    follow();
  }, [rf.viewportInitialized, destination]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.key.toLowerCase() !== "l" ||
        e.isComposing ||
        document.querySelector("dialog[open]") ||
        (e.target as Element)?.closest?.(
          "textarea,input,select,[contenteditable=true]",
        )
      )
        return;
      e.preventDefault();
      if (!e.repeat) void copy();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <>
      <button
        title={label + " (⌘/Ctrl + L)"}
        aria-label={label}
        aria-keyshortcuts="Meta+L Control+L"
        onClick={copy}
      >
        <Link2 />
      </button>
      {status && (
        <span role="status" className={s.copied}>
          {status}
        </span>
      )}
      {manual && (
        <input
          className={s.copied}
          aria-label="Copy this link"
          autoFocus
          readOnly
          onFocus={(e) => e.target.select()}
          onBlur={() => setManual("")}
          value={manual}
        />
      )}
    </>
  );
}
