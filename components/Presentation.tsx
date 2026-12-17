import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { useReactFlow, useStore } from "@xyflow/react";
import { Radio, ScanEye, X } from "lucide-react";
import { cardWidth } from "../collision";
import type { Obj } from "../model";
import type { Context } from "../main";
import { identityColor, identityInk } from "../identity";
import { MotionPath } from "./motion";
import { useActivity, type Camera } from "../activity";
import s from "./Live.module.scss";

// A countdown is mounted once per invitation, independent of pointer traffic.
function Countdown({
  finish,
  cancel,
}: {
  finish: () => void;
  cancel: () => void;
}) {
  const [seconds, set] = useState(5);
  const handlers = useRef({ finish, cancel });
  handlers.current = { finish, cancel };
  useLayoutEffect(() => {
    const deadline = performance.now() + 5000;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      handlers.current.cancel();
    };
    const timer = window.setInterval(() => {
      const remaining = deadline - performance.now();
      if (remaining <= 0) {
        clearInterval(timer);
        handlers.current.finish();
      } else set(Math.ceil(remaining / 1000));
    }, 100);
    window.addEventListener("keydown", escape, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", escape, true);
    };
  }, []);
  return <span className={s.seconds}>{seconds}</span>;
}
export function Presentation({ c }: { c: Context }) {
  const { following, follow, spotlight, spotlightMe } = c;
  const channel = c.room?.activity;
  const peers = useActivity(channel, "cameras");
  const { setViewport } = useReactFlow();
  const path = useRef(new MotionPath());
  const gathering = !!spotlight && c.gather === spotlight;
  const [started, start] = useState("");
  const gather = gathering
    ? started === spotlight
      ? "active"
      : "countdown"
    : undefined;
  const lastTarget = useRef("");
  const width = useStore((st) => st.width),
    height = useStore((st) => st.height);
  const [dismissed, dismiss] = useState("");
  const accepted = useRef("");
  const target = peers.find((p) => p.key === following);
  const camera = target?.camera;
  const [pending, queue] = useState("");
  const invitation =
    peers.find((p) => p.spotlight === pending && !!pending) ??
    peers.find(
      (p) => p.spotlight && p.spotlight !== dismissed && p.gather !== "active",
    );
  const incoming = invitation?.gather && invitation.spotlight;
  const busy = () =>
    document.hidden ||
    !!document.querySelector(
      "dialog[open], input:focus,textarea:focus,[contenteditable=true]:focus,.react-flow__node.dragging",
    );
  useLayoutEffect(() => {
    if (!incoming || following || spotlight) {
      queue("");
      return;
    }
    if (busy()) {
      dismiss(incoming);
      queue("");
      return;
    }
    queue(incoming);
  }, [incoming, following, spotlight]);
  const decline = () => {
    dismiss(invitation!.spotlight!);
    queue("");
  };
  const join = () => {
    accepted.current = invitation!.spotlight!;
    decline();
    follow(invitation!.key);
  };
  const color =
    target && (c.live.colors?.[target.email] ?? identityColor(target.email));
  const sharing = c.live.connected && !c.live.limited;
  const broadcast =
    sharing && !following && (c.live.online.length > 1 || !!spotlight);
  // A follower must not send an empty camera packet back on each frame.
  const transform = useStore((st) => (broadcast ? st.transform : null));
  useLayoutEffect(() => {
    if (!transform) {
      channel?.update({
        camera: undefined,
        spotlight: undefined,
        gather: undefined,
      });
      return;
    }
    const [x, y, zoom] = transform;
    const camera =
      width && height
        ? { x: (width / 2 - x) / zoom, y: (height / 2 - y) / zoom, zoom }
        : undefined;
    channel?.update({
      camera,
      spotlight: (camera && spotlight) || undefined,
      gather,
    });
  }, [channel, transform, width, height, spotlight, gather]);
  useEffect(
    () => () => {
      channel?.update({
        camera: undefined,
        spotlight: undefined,
        gather: undefined,
      });
      follow("");
      spotlightMe("");
    },
    [channel, follow, spotlightMe],
  );
  useLayoutEffect(() => {
    if (!sharing) {
      follow("");
      spotlightMe("");
      return;
    }
    if (!following) {
      lastTarget.current = "";
      accepted.current = "";
      return;
    }
    if (
      !camera ||
      (accepted.current && target?.spotlight !== accepted.current)
    ) {
      follow("");
      return;
    }
    if (target?.spotlight) dismiss(target.spotlight);
    const move = (v: Camera) =>
      void setViewport({
        x: width / 2 - v.x * v.zoom,
        y: height / 2 - v.y * v.zoom,
        zoom: v.zoom,
      });
    const changed = lastTarget.current !== following;
    lastTarget.current = following;
    if (changed) path.current = new MotionPath();
    const motion = target?.motion;
    if (
      changed ||
      !motion ||
      target.laser ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      move(camera);
      return;
    }
    const track = path.current;
    track.push(motion, performance.now());
    let frame = 0;
    function draw() {
      const { point, done } = track.read(performance.now());
      move(point);
      if (!done) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [
    sharing,
    following,
    follow,
    spotlightMe,
    target?.spotlight,
    camera?.x,
    camera?.y,
    camera?.zoom,
    width,
    height,
    setViewport,
    target?.laser ? undefined : target?.motion?.sent,
  ]);
  if (!spotlight && !target && !invitation) return null;
  return (
    <>
      {color && (
        <div
          className={s.followBorder}
          data-follow-border={target?.email}
          aria-hidden="true"
          style={{ borderColor: color }}
        />
      )}
      <div
        className={s.banner}
        data-presentation=""
        role="status"
        data-gather={incoming || undefined}
        style={
          color ? { background: color, color: identityInk(color) } : undefined
        }
      >
        {spotlight ? (
          <>
            <Radio />
            {gather === "countdown" ? (
              <>
                <span>Gathering everyone in</span>
                <Countdown
                  key={spotlight}
                  finish={() => start(spotlight)}
                  cancel={() => spotlightMe("")}
                />
              </>
            ) : gathering ? (
              "Sharing your view"
            ) : (
              "Spotlighting your view"
            )}
            <button onClick={() => spotlightMe("")}>
              {gather === "countdown"
                ? "Cancel"
                : gathering
                  ? "End gather"
                  : "End spotlight"}
            </button>
          </>
        ) : target ? (
          <>
            <ScanEye />
            <span>Following {target.email}</span>
            <button onClick={() => follow("")}>Stop following</button>
          </>
        ) : (
          invitation &&
          (incoming ? (
            <>
              <span>
                {invitation.email.split("@")[0]} is gathering everyone in
              </span>
              <Countdown
                key={incoming}
                finish={() => (busy() ? decline() : join())}
                cancel={decline}
              />
              <button onClick={join}>Join now</button>
              <button onClick={decline}>Stay here · Esc</button>
            </>
          ) : (
            <>
              <Radio />
              <span>{invitation.email} invited you to follow</span>
              <button onClick={join}>Follow</button>
              <button aria-label="Dismiss spotlight" onClick={decline}>
                <X />
              </button>
            </>
          ))
        )}
      </div>
    </>
  );
}

export function OffscreenEdits({
  c,
  byId,
}: {
  c: Context;
  byId: Map<string, Obj>;
}) {
  const peers = useActivity(c.room?.activity);
  const [x, y, zoom] = useStore((st) => st.transform);
  const width = useStore((st) => st.width),
    height = useStore((st) => st.height);
  return (
    <div className={s.notices}>
      {peers.map(({ key, email, action }) => {
        if (!action || !["create", "record", "text"].includes(action.kind))
          return null;
        const obj = action.kind === "create" ? action : byId.get(action.id);
        if (!obj) return null;
        const left = x + obj.x * zoom,
          top = y + obj.y * zoom;
        if (
          left < width &&
          left + cardWidth * zoom > 0 &&
          top < height &&
          top >= 0
        )
          return null;
        return (
          <span
            key={key}
            style={{
              background: c.live.colors?.[email],
              color: identityInk(c.live.colors?.[email] ?? "#29263e"),
            }}
          >
            {email.split("@")[0]}{" "}
            {action.kind === "create" ? "adding" : "editing"}{" "}
            {obj.name || "Untitled"}
            {action.kind === "text" && " · " + action.text}
          </span>
        );
      })}
    </div>
  );
}
