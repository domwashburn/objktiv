// Ephemeral state is replaced as a unit. Never forward an arbitrary client object.
const coordinate = (n) => Number.isFinite(n) && Math.abs(n) <= 1e7;
const point = (p) => p && coordinate(p.x) && coordinate(p.y);
export function validatedActivity(data, model, role) {
  const { cursor, selected, action } = data;
  const result = {};
  const { camera, spotlight, laser } = data;
  if (
    point(camera) &&
    coordinate(camera.zoom) &&
    camera.zoom >= 0.2 &&
    camera.zoom <= 2
  ) {
    result.camera = { x: camera.x, y: camera.y, zoom: camera.zoom };
    if (typeof spotlight === "string" && /^[a-f0-9-]{36}$/.test(spotlight))
      result.spotlight = spotlight;
    if (
      result.spotlight &&
      role !== "viewer" &&
      ["countdown", "active"].includes(data.gather)
    )
      result.gather = data.gather;
  }
  if (laser === true && point(cursor)) result.laser = true;
  const object = (id) =>
    typeof id === "string" &&
    (!model || model.objects.some((o) => o.id === id));
  const link = (id) =>
    typeof id === "string" && (!model || model.links.some((l) => l.id === id));
  if (cursor && point(cursor)) result.cursor = { x: cursor.x, y: cursor.y };
  const pointer = !result.laser && !!data.pointerMotion;
  const motion = pointer ? data.pointerMotion : data.motion;
  if (
    motion &&
    Number.isSafeInteger(motion.sent) &&
    motion.sent >= 0 &&
    Array.isArray(motion.points) &&
    motion.points.length > 0 &&
    motion.points.length <= 8
  ) {
    const points = motion.points;
    const onCursor = pointer || result.laser === true;
    const target = onCursor ? result.cursor : result.camera;
    const last = points.at(-1);
    if (
      target &&
      points.every(
        (p, i) =>
          Array.isArray(p) &&
          p.length === 4 &&
          Number.isSafeInteger(p[0]) &&
          p[0] <= motion.sent &&
          p[0] >= motion.sent - 280 &&
          (!i || p[0] > points[i - 1][0]) &&
          coordinate(p[1]) &&
          coordinate(p[2]) &&
          (onCursor
            ? p[3] === 0
            : coordinate(p[3]) && p[3] >= 0.2 && p[3] <= 2),
      ) &&
      last[1] === target.x &&
      last[2] === target.y &&
      last[3] === (onCursor ? 0 : target.zoom)
    )
      result[pointer ? "pointerMotion" : "motion"] = {
        sent: motion.sent,
        points,
      };
  }
  if (selected && (object(selected) || link(selected)))
    result.selected = selected;
  // Keep a previously validated draft visible while its commit is pending.
  // This flag carries no edit payload and never crosses a revision boundary.
  if (data.holding === true && !action && role !== "viewer")
    result.holding = true;
  if (!action || role === "viewer") return result;
  const { kind, id, x, y, width, height, field, text, compact } = action;
  if (typeof id !== "string") return result;
  if (
    kind === "create" &&
    point(action) &&
    /^[a-f0-9-]{36}$/.test(id) &&
    typeof action.name === "string" &&
    action.name.length <= 160 &&
    typeof action.definition === "string" &&
    action.definition.length <= 280 &&
    (!model || !object(id))
  ) {
    result.action = {
      kind,
      id,
      x,
      y,
      name: action.name,
      definition: action.definition,
    };
  }
  const frame = () => !model || model.frames.some((f) => f.name === id);
  if (kind === "move" && point(action) && object(id))
    result.action = { kind, id, x, y };
  if (kind === "connect" && object(id)) result.action = { kind, id };
  if (kind === "record" && (object(id) || link(id)))
    result.action = { kind, id };
  if (
    kind === "frame" &&
    frame() &&
    point(action) &&
    coordinate(width) &&
    coordinate(height) &&
    width > 0 &&
    height > 0
  )
    result.action = {
      kind,
      id,
      x,
      y,
      width,
      height,
      compact: !!compact,
      resize: !!action.resize,
      ...(action.resize &&
      ["n", "s", "w", "e", "ne", "nw", "se", "sw"].includes(action.edge)
        ? { edge: action.edge }
        : {}),
    };
  if (
    kind === "text" &&
    typeof text === "string" &&
    Buffer.byteLength(text) <= 3072 &&
    ((field === "section" && frame()) ||
      (field === "label" && link(id)) ||
      ([
        "name",
        "definition",
        "actions",
        "views",
        "access",
        "row",
        "attribute",
        "action",
        "view",
        "related",
      ].includes(field) &&
        object(id)))
  )
    result.action = { kind, id, field, text };
  return result;
}
