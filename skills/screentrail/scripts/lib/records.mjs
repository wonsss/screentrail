// What is known about each picture: shots/<screen id>.json, one file per screen so two people can update different screens.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, readJson } from "./map.mjs";
import { dependencies } from "./routes.mjs";

const recordFile = (p, id) => join(p.shots, `${id}.json`);
const oldFormat = (record) => !record.at;

export function loadRecord(p, id) {
  const file = recordFile(p, id);
  const record = existsSync(file) ? readJson(file) : null;
  return record && !oldFormat(record) ? record : null;
}

export function loadState(p) {
  if (!existsSync(p.shots)) return {};
  const ids = readdirSync(p.shots).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  return Object.fromEntries(ids.map((id) => [id, loadRecord(p, id)]).filter(([, record]) => record));
}

/** One line per fact, so a change to a picture is a small change in git. */
export function saveRecord(p, id, record) {
  const lines = (value, depth) =>
    depth && value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length
      ? `{\n${Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${lines(v, depth - 1)}`).join(",\n")}\n}`
      : JSON.stringify(value);
  mkdirSync(p.shots, { recursive: true });
  writeFileSync(recordFile(p, id), lines(record, 2) + "\n");
}

/** A file's content as a short code. Line endings do not count, because git may change them between computers. */
export function fingerprints(root) {
  const cache = new Map();
  return (file) => {
    if (!cache.has(file)) {
      let code = null;
      try {
        code = createHash("sha1").update(readFileSync(join(root, file)).toString("latin1").replaceAll("\r\n", "\n")).digest("hex").slice(0, 10);
      } catch {}
      cache.set(file, code);
    }
    return cache.get(file);
  };
}

/** The files behind a screen, each with its content code: { "app/page.tsx": "3f2a…" } */
export function filesBehind(p, map, screens) {
  const sourceOf = new Map(map.screens.map((s) => [s.id, s.source]));
  const sources = (s) => [s.source, sourceOf.get(s.webview)].filter(Boolean);
  const uses = dependencies(p.root, screens.flatMap(sources));
  const code = fingerprints(p.root);
  return new Map(
    screens.map((s) => {
      const files = [...new Set(sources(s).flatMap((source) => [...uses.get(source)]))].sort();
      return [s.id, Object.fromEntries(files.map((f) => [f, code(f)]).filter(([, c]) => c))];
    }),
  );
}

/** Up to 0.2.0 development versions, one state.json named the commit of each picture. Turns it into one record per screen. */
export function migrate(p, map) {
  if (!existsSync(p.stateFile)) return;
  const state = readJson(p.stateFile);
  if (!oldFormat(state)) return;
  const screens = map.screens.filter((s) => state[s.id]?.at);
  const files = filesBehind(p, map, screens);
  for (const s of screens) {
    const { commit, edited = {}, ...record } = state[s.id];
    if (commit) {
      const diff = git(p.root, "diff", "--relative", "--name-only", "-z", commit);
      const changed = new Set((diff ?? "").split("\0"));
      const now = fingerprints(p.root);
      const stale = (f) => diff === null || (f in edited ? edited[f]?.slice(0, 10) !== now(f) : changed.has(f));
      record.files = Object.fromEntries(Object.entries(files.get(s.id)).map(([f, code]) => [f, stale(f) ? "older" : code]));
    }
    saveRecord(p, s.id, record);
  }
  rmSync(p.stateFile);
}
