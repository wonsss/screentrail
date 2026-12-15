// Compares the map with the code: what is wrong, what is missing, what went stale.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { depths, git, loadState, shotFile, startOf, validate } from "./map.mjs";
import { matchRoute, scan } from "./routes.mjs";

export function check(p, map) {
  const state = loadState(p);
  const errors = validate(map);
  for (const s of map.screens) if (s.source && !existsSync(join(p.root, s.source))) errors.push(`${s.id}: its file is gone (${s.source})`);
  for (const l of map.links) if (l.evidence && !existsSync(join(p.root, l.evidence))) errors.push(`${l.from} → ${l.to}: its evidence file is gone (${l.evidence})`);

  const ignored = map.ignored ?? [];
  const isIgnored = (f) => ignored.some((i) => f === i || (i.endsWith("/") && f.startsWith(i)));
  const code = scan(p.root, map.only);
  const known = new Set(map.screens.map((s) => s.source));
  const fresh = code.screens.filter((s) => !s.kind && !isIgnored(s.source) && !known.has(s.source) && !matchRoute(s.route, map.screens.filter((m) => m.platform === s.platform && m.route === s.route)));

  const changed = Object.entries(state).flatMap(([id, info]) => {
    const s = map.screens.find((x) => x.id === id);
    if (!s?.source || !info.commit) return [];
    const diff = git(p.root, "diff", "--name-only", info.commit, "--", s.source);
    return diff?.trim() ? [id] : [];
  });
  const moved = map.links
    .filter((l) => {
      if (!l.hotspot || !l.hotspotAt) return false;
      const from = map.screens.find((s) => s.id === l.from);
      return state[from?.shotOf ?? l.from]?.at > l.hotspotAt;
    })
    .map((l) => `${l.from} → ${l.to}`);
  const unreachable = ["web", "app"].flatMap((platform) => {
    const reach = depths(map, startOf(map, platform));
    return map.screens.filter((s) => s.platform === platform && s.kind !== "entry" && !reach.has(s.id)).map((s) => s.id);
  });
  return {
    errors,
    unmapped: fresh.map((s) => `${s.route}  (${s.source})`),
    changed,
    uncaptured: map.screens.filter((s) => !s.kind && !shotFile(p, s.shotOf ?? s.id)).map((s) => s.id),
    moved,
    unreachable,
  };
}
