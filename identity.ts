// In hue order. Assign the most separated available hues first, with a
// seeded starting position so every browser agrees for the same roster.
const palette = [
  "#e21b39",
  "#ff7714",
  "#ffcb05",
  "#86d212",
  "#00a65b",
  "#00d7c9",
  "#009cee",
  "#2745ef",
  "#802aea",
  "#e012af",
  "#9f1239",
  "#b74508",
  "#997000",
  "#507b06",
  "#006a41",
  "#007879",
  "#005b9d",
  "#182da1",
  "#571093",
  "#96126d",
];
function seed(email: string) {
  let hash = 2166136261;
  for (const ch of email.trim().toLowerCase())
    hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  return (hash ^ (hash >>> 13)) >>> 0;
}
export function identityColor(email: string, used = new Set<string>()) {
  const start = seed(email) % 10;
  const base = used.size < 10 ? 0 : 10;
  let best = palette[start],
    gap = -1;
  for (let i = 0; i < 10; i++) {
    const index = (start + i) % 10;
    const candidate = palette[base + index];
    if (used.has(candidate)) continue;
    let distance = 5;
    for (let j = 0; j < 10; j++) {
      if (!used.has(palette[base + j])) continue;
      const diff = Math.abs(index - j);
      distance = Math.min(distance, diff, 10 - diff);
    }
    if (distance > gap) {
      best = candidate;
      gap = distance;
    }
  }
  return best;
}
export function identityColors(emails: string[]) {
  const used = new Set<string>();
  return Object.fromEntries(
    [...new Set(emails)].sort().map((email) => {
      const color = identityColor(email, used);
      used.add(color);
      return [email, color];
    }),
  );
}

// Choose the higher contrast foreground for initials and pointer labels.
export function identityInk(color: string) {
  const linear = (offset: number) => {
    const v = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5) > 0.179
    ? "#000"
    : "#fff";
}
