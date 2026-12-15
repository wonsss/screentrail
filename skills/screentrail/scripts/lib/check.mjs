// Compares the map with the code: what is wrong, what is missing, what went stale.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { depths, shotFile, startOf, validate } from "./map.mjs";
import { fingerprints, loadRecord, loadState, saveRecord } from "./records.mjs";
import { matchRoute, scan } from "./routes.mjs";

/**
 * Pictures older than the code they show. A file used by many screens would mark most of the map,
 * so it is named once in `shared`; `capture --changed` tries a few of its screens first.
 */
export function outdated(p, map) {
  const state = loadState(p);
  const taken = map.screens.filter((s) => s.source && state[s.id]?.files);
  const users = new Map();
  for (const s of taken) for (const f of Object.keys(state[s.id].files)) users.set(f, (users.get(f) ?? 0) + 1);
  const many = Math.max(4, map.screens.filter((s) => s.source && !s.kind).length / 3);
  const code = fingerprints(p.root);
  const changed = [];
  const shared = new Map();
  for (const s of taken) {
    const { files } = state[s.id];
    // A file that is newly imported shows up through the file that imports it.
    const own = s.source in files ? [] : [s.source];
    for (const f of Object.keys(files)) {
      if (files[f] === code(f)) continue;
      if (f !== s.source && users.get(f) > many) shared.set(f, [...(shared.get(f) ?? []), s.id]);
      else own.push(f);
    }
    if (own.length) changed.push({ id: s.id, files: own });
  }
  return { changed, shared: [...shared].map(([file, ids]) => ({ file, ids })) };
}

/** Plain .ts and .js files rarely change how a screen looks, so they are only counted. */
export const isVisible = (file) => !/\.([cm]?[jt]s)$/.test(file);

/** A few screens that tell whether a shared change can be seen: up to two per file and platform, the same ones for many files. */
export function samples(map, { changed, shared }) {
  // A screen that changed by itself says nothing about the shared file.
  const own = new Set(changed.map((c) => c.id));
  const platform = new Map(map.screens.map((s) => [s.id, s.platform]));
  const weight = new Map();
  const visible = shared.filter((x) => isVisible(x.file));
  for (const { ids } of visible) for (const id of ids) weight.set(id, (weight.get(id) ?? 0) + 1);
  const out = new Set();
  for (const { ids } of visible)
    for (const kind of ["web", "app"]) {
      const able = ids.filter((id) => !own.has(id) && platform.get(id) === kind).sort((a, b) => out.has(b) - out.has(a) || weight.get(b) - weight.get(a));
      for (const id of able.slice(0, 2)) out.add(id);
    }
  return [...out];
}

/**
 * Reads the result of trying `samples`. `spread`: screens to capture too, because a sample looked different.
 * `settled`: screens whose picture still holds, because every sample looked the same.
 */
export function conclude(map, shared, sampled, results) {
  const platform = new Map(map.screens.map((s) => [s.id, s.platform]));
  const spread = new Set();
  const settled = [];
  for (const { file, ids } of shared)
    for (const kind of ["web", "app"]) {
      const group = ids.filter((id) => platform.get(id) === kind);
      const tried = group.filter((id) => sampled.includes(id) && results.has(id)).map((id) => results.get(id).look);
      if (tried.includes("changed") && isVisible(file)) group.forEach((id) => spread.add(id));
      else if (tried.length >= Math.min(2, group.length) && tried.length && tried.every((look) => look === "same")) settled.push({ file, ids: group });
    }
  return { spread: [...spread].filter((id) => !results.has(id)), settled };
}

/** Notes that these screens still look right with the file as it is now. */
export function settle(p, settled) {
  const code = fingerprints(p.root);
  for (const { file, ids } of settled)
    for (const id of ids) {
      const record = loadRecord(p, id);
      if (!record?.files) continue;
      record.files[file] = code(file) ?? undefined;
      saveRecord(p, id, record);
    }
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
  const visible = shared.filter(({ file }) => isVisible(file));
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
    changed: changed.map(({ id, files }) => `${id}  (${files.slice(0, 2).join(", ")}${files.length > 2 ? ` and ${files.length - 2} more` : ""})`),
    shared: visible.map(({ file, ids }) => `${file}  (${ids.length} screens, such as ${ids.slice(0, 3).join(", ")})`),
    logic: shared.length - visible.length,
    uncaptured: map.screens.filter((s) => !s.kind && !shotFile(p, s.shotOf ?? s.id)).map((s) => s.id),
    moved,
    unreachable,
  };
}
