// Reading and writing a project's screentrail/ folder.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export class UserError extends Error {}

export function project(root = process.cwd()) {
  const dir = join(resolve(root), "screentrail");
  return {
    root: resolve(root),
    dir,
    shots: join(dir, "shots"),
    mapFile: join(dir, "screens.json"),
    stateFile: join(dir, "shots", "state.json"),
  };
}

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new UserError(`${file} is not valid JSON: ${error.message}`);
  }
};

export function loadMap(p) {
  if (!existsSync(p.mapFile))
    throw new UserError(`No map yet (${p.mapFile}). Run "scan --write" to draft one.`);
  const map = readJson(p.mapFile);
  if (!Array.isArray(map.screens) || !Array.isArray(map.links))
    throw new UserError(`${p.mapFile} needs a "screens" list and a "links" list.`);
  return map;
}

export function saveMap(p, map) {
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.mapFile, JSON.stringify(map, null, 2) + "\n");
  // Screenshots can show personal data, so they stay out of git unless the user decides otherwise.
  const ignore = join(p.dir, ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, "shots/\nindex.html\n*.export.html\n");
}

export const loadState = (p) => (existsSync(p.stateFile) ? readJson(p.stateFile) : {});

export function recordShot(p, id, info) {
  mkdirSync(p.shots, { recursive: true });
  const state = loadState(p);
  state[id] = { ...info, commit: headCommit(p.root), edited: editedFiles(p.root), at: new Date().toISOString() };
  writeFileSync(p.stateFile, JSON.stringify(state, null, 2) + "\n");
}

export function git(root, ...args) {
  try {
    return execFileSync("git", args, {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 1 << 28,
    }).toString();
  } catch {
    return null;
  }
}
const headCommit = (root) => git(root, "rev-parse", "HEAD")?.trim() ?? null;

const list = (text) => (text ?? "").split("\0").filter(Boolean);
const fingerprint = (root, file) => {
  try {
    return createHash("sha1").update(readFileSync(join(root, file))).digest("hex").slice(0, 12);
  } catch {
    return null;
  }
};

/** Files that differ from the last commit right now, so a picture of unfinished work does not look old once it is committed. */
function editedFiles(root) {
  const files = [...list(git(root, "diff", "--relative", "--name-only", "-z", "HEAD")), ...list(git(root, "ls-files", "-o", "--exclude-standard", "-z"))];
  return Object.fromEntries(files.map((f) => [f, fingerprint(root, f)]));
}

/** Files whose content is not what it was when a picture was taken, or null when that commit no longer exists. */
export function changedSince(root, { commit, edited = {} }, cache = new Map()) {
  if (!cache.has(commit)) cache.set(commit, git(root, "diff", "--relative", "--name-only", "-z", commit));
  const diff = cache.get(commit);
  if (diff === null) return null;
  return new Set([...list(diff), ...Object.keys(edited)].filter((f) => !(f in edited) || edited[f] !== fingerprint(root, f)));
}

/** Path of a screenshot, whichever format it was saved in. */
export function shotFile(p, name) {
  for (const ext of ["jpg", "png"])
    if (existsSync(join(p.shots, `${name}.${ext}`))) return `${name}.${ext}`;
  return null;
}

/** Width and height from a PNG or JPEG header. */
export function imageSize(file) {
  const b = readFileSync(file);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47)
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null;
    const type = b[i + 1];
    if (type >= 0xc0 && type <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(type))
      return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Mistakes that make the map wrong. Returns human-readable lines. */
export function validate(map) {
  const out = [];
  const byId = new Map();
  for (const s of map.screens) {
    if (!ID.test(s.id ?? "")) out.push(`screen id must use letters, digits, ".", "_", "-": ${s.id}`);
    if (byId.has(s.id)) out.push(`two screens share the id ${s.id}`);
    byId.set(s.id, s);
    if (!["web", "app"].includes(s.platform)) out.push(`${s.id}: platform must be "web" or "app"`);
    if (!s.title) out.push(`${s.id}: title is missing`);
  }
  for (const s of map.screens) {
    if (s.webview && byId.get(s.webview)?.platform !== "web")
      out.push(`${s.id}: webview points at ${s.webview}, which is not a web screen on the map`);
    if (s.shotOf && !byId.has(s.shotOf)) out.push(`${s.id}: shotOf points at missing ${s.shotOf}`);
  }
  const seen = new Set();
  for (const l of map.links) {
    const name = `${l.from} → ${l.to}`;
    if (!byId.has(l.from) || !byId.has(l.to)) out.push(`link to or from a missing screen: ${name}`);
    const key = `${name} ${l.via ?? ""}`;
    if (seen.has(key)) out.push(`the same link is listed twice: ${name} (${l.via ?? "no via"})`);
    seen.add(key);
    if (l.hotspot && !(Array.isArray(l.hotspot) && l.hotspot.length === 4 && l.hotspot.every((v) => v >= 0 && v <= 1)))
      out.push(`${name}: hotspot must be [x, y, width, height] between 0 and 1`);
  }
  for (const [platform, id] of Object.entries(map.start ?? {}))
    if (byId.get(id)?.platform !== platform) out.push(`start.${platform} points at ${id}, which is not a ${platform} screen`);
  return out;
}

/** The screen where a person begins on each platform. */
export function startOf(map, platform) {
  const own = map.screens.filter((s) => s.platform === platform);
  return (map.start?.[platform] ?? own.find((s) => s.url === "/")?.id ?? own.find((s) => !s.kind)?.id) ?? null;
}

/** Steps from the start screen to every screen it can reach, in the order they are found. */
export function depths(map, start) {
  const depth = new Map(start ? [[start, 0]] : []);
  for (const id of depth.keys())
    for (const l of map.links) if (l.from === id && !depth.has(l.to)) depth.set(l.to, depth.get(id) + 1);
  return depth;
}
