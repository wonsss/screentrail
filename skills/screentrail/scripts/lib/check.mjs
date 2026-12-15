// Compares the map with the code: what is wrong, what is missing, what went stale.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { changedSince, depths, loadState, shotFile, startOf, validate } from "./map.mjs";
import { dependencies, matchRoute, scan } from "./routes.mjs";

/**
 * Pictures older than the code they show. A file used by many screens would mark most of the map,
 * so it is named once in `shared` and left for a person or agent to judge.
 */
export function outdated(p, map) {
  const state = loadState(p);
  const byId = new Map(map.screens.map((s) => [s.id, s]));
  const taken = map.screens.filter((s) => s.source && state[s.id]?.commit);
  const uses = dependencies(p.root, map.screens.flatMap((s) => s.source ?? []));
  const filesOf = (s) => new Set([...(uses.get(s.source) ?? []), ...(uses.get(byId.get(s.webview)?.source) ?? [])]);
  const users = new Map();
  for (const s of taken) for (const f of filesOf(s)) users.set(f, (users.get(f) ?? 0) + 1);
  const many = Math.max(4, map.screens.filter((s) => s.source && !s.kind).length / 3);
  const cache = new Map();
  const changed = [];
  const shared = new Map();
  for (const s of taken) {
    const files = changedSince(p.root, state[s.id], cache);
    if (!files) {
      changed.push({ id: s.id, files: [] });
      continue;
    }
    const own = [];
    for (const f of filesOf(s)) {
      if (!files.has(f)) continue;
      if (f !== s.source && users.get(f) > many) shared.set(f, [...(shared.get(f) ?? []), s.id]);
      else own.push(f);
    }
    if (own.length) changed.push({ id: s.id, files: own });
  }
  return { changed, shared: [...shared].map(([file, ids]) => ({ file, ids })) };
}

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

  const { changed, shared } = outdated(p, map);
  // Plain .ts and .js files rarely change how a screen looks, so they are only counted.
  const visible = shared.filter(({ file }) => /\.(tsx|jsx|vue|svelte|astro)$/.test(file));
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
    changed: changed.map(({ id, files }) => `${id}  (${files.slice(0, 2).join(", ") || "its commit no longer exists"}${files.length > 2 ? ` and ${files.length - 2} more` : ""})`),
    shared: visible.map(({ file, ids }) => `${file}  (${ids.length} screens, such as ${ids.slice(0, 3).join(", ")})`),
    logic: shared.length - visible.length,
    uncaptured: map.screens.filter((s) => !s.kind && !shotFile(p, s.shotOf ?? s.id)).map((s) => s.id),
    moved,
    unreachable,
  };
}
