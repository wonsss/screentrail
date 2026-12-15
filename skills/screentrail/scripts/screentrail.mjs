#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "./lib/build.mjs";
import { capture } from "./lib/capture.mjs";
import { check, outdated } from "./lib/check.mjs";
import { openForLogin, profileDir } from "./lib/chrome.mjs";
import { UserError, loadMap, project, saveMap, shotFile } from "./lib/map.mjs";
import { isDynamic, scan } from "./lib/routes.mjs";

const HELP = `screentrail: a map of your app's real screens and the buttons between them

  scan [--write] [--json]   find screens and links in the code; --write drafts screentrail/screens.json
  login                     open a browser window to sign in; later captures reuse that session
  logout                    delete that session
  capture [id…]             photograph all screens, or only these
  capture --changed         only screens whose code changed, or that have no picture
  check                     list mistakes, new screens and out-of-date pictures
  build                     write screentrail/index.html
  open                      build, then open it
  export [file]             one HTML file with the pictures inside, to send to someone
  export --folder [dir]     the same as a folder, for hosts that take several files
  export --without <id>     leave this screen's picture out (repeatable)

  --root <dir>              the project folder (default: the current one)
  --only <dir>              with scan: only this folder, such as apps/web (repeatable)`;

const args = process.argv.slice(2);
const take = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const flag = (name) => {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const root = take("--root");
const only = [];
for (let dir; (dir = take("--only")); ) only.push(dir);
const without = [];
for (let id; (id = take("--without")); ) without.push(id);
const folder = flag("--folder");
const p = project(root);
const [command, ...rest] = args;
const log = (...x) => console.log(...x);
const list = (title, items) => items.length && log(`\n${title} (${items.length})\n  ${items.join("\n  ")}`);

const commands = {
  scan() {
    const write = flag("--write");
    const json = flag("--json");
    const found = scan(p.root, only);
    if (json) return log(JSON.stringify(found, null, 2));
    if (!found.screens.length) return log("No screens recognised. List them by hand in screentrail/screens.json (see references/schema.md).");
    log(`Found ${found.screens.filter((s) => !s.kind).length} screens and ${found.links.length} links (${found.frameworks.join(", ")})`);
    list("Left out: these pages only redirect", found.redirects);
    if (!write) {
      for (const s of found.screens) log(`  ${s.id}  ${s.route ?? `[${s.kind}]`}  ${s.source}`);
      return log(existsSync(p.mapFile) ? '\nA map already exists: "check" shows what it is missing.' : '\nRun "scan --write" to draft the map.');
    }
    if (existsSync(p.mapFile)) throw new UserError(`${p.mapFile} already exists and is not overwritten. Use "check" to see what it is missing.`);
    const has = (platform) => found.screens.some((s) => s.platform === platform);
    saveMap(p, {
      title: "Screen map",
      lang: "en",
      ...(only.length && { only }),
      ...(has("web") && { web: { origin: "http://localhost:3000" } }),
      ...(has("app") && { app: { capture: "ios", scheme: "" } }),
      screens: found.screens,
      links: found.links.map(({ from, to, evidence }) => ({ from, to, via: "", evidence })),
      ignored: [],
    });
    log(`\nDraft written to ${p.mapFile}`);
    if (has("web")) log("web.origin is a guess (http://localhost:3000). Set it to the address your project really runs at.");
    const dynamic = found.screens.filter((s) => isDynamic(s.route) && !found.links.some((l) => l.to === s.id));
    list("Need a url by hand: nothing found links to them", dynamic.map((s) => `${s.id}  ${s.route}`));
  },
  async login() {
    const map = loadMap(p);
    const origin = map.web?.origin ?? map.app?.origin;
    if (!/^https?:\/\//.test(origin ?? "")) throw new UserError("Set web.origin in screens.json first.");
    log("Sign in in the window that opens, then close the whole browser window (on a Mac, quit it).");
    await openForLogin(p.root, origin);
    log("Done. Captures will use this session until you run logout.");
  },
  logout() {
    rmSync(profileDir(p.root), { recursive: true, force: true });
    log("Session deleted.");
  },
  async capture() {
    const map = loadMap(p);
    const ids = rest.filter((x) => x !== "--changed");
    if (ids.length < rest.length) {
      const old = new Set(outdated(p, map).changed.map((x) => x.id));
      ids.push(...map.screens.filter((s) => old.has(s.id) || (!s.kind && !s.shotOf && !shotFile(p, s.id))).map((s) => s.id));
      if (!ids.length) return log("Every picture is up to date.");
    }
    const { ok, failed } = await capture(p, map, ids, log);
    log(`${ok} captured, ${failed} failed`);
    if (failed) process.exitCode = 1;
  },
  check() {
    const r = check(p, loadMap(p));
    list("Fix", r.errors);
    list("In the code but not on the map", r.unmapped);
    list('Pictures older than the code: run "capture --changed"', r.changed);
    list("Shared components changed: capture screens where it shows", r.shared);
    if (r.logic) log(`\nShared files without markup also changed: ${r.logic}`);
    list("No picture yet", r.uncaptured);
    list("Check the button position: the picture is newer", r.moved);
    list("No path from the start screen", r.unreachable);
    if (!Object.values(r).some((x) => x.length || x > 0)) log("The map matches the code.");
    if (r.errors.length) process.exitCode = 1;
  },
  build() {
    const r = build(p, loadMap(p));
    log(`${r.file}\n${r.screens} screens (${r.pictures} with pictures), ${r.links} links (${r.buttons} with a button position)`);
    return r;
  },
  open() {
    const { file } = commands.build();
    const [cmd, ...a] = { darwin: ["open"], win32: ["cmd", "/c", "start", ""] }[process.platform] ?? ["xdg-open"];
    spawn(cmd, [...a, file], { stdio: "ignore", detached: true }).on("error", () => log("Open that file in a browser.")).unref();
  },
  export() {
    const dir = folder && resolve(rest[0] ?? join(p.dir, "share"));
    if (dir) mkdirSync(dir, { recursive: true });
    const file = dir ? join(dir, "index.html") : rest[0] ? resolve(rest[0]) : join(p.dir, "map.export.html");
    const r = build(p, loadMap(p), { share: dir ? "copy" : "inline", without, file });
    log(`${r.file} (${(r.bytes / 1e6).toFixed(1)} MB${dir ? ", pictures beside it" : ""})\nIt contains every screenshot. Look through it for personal data before you share it.`);
  },
};

if (!command || command === "help" || command === "--help") log(HELP);
else if (!Object.hasOwn(commands, command)) {
  console.error(`Unknown command "${command}".\n\n${HELP}`);
  process.exitCode = 2;
} else {
  try {
    await commands[command]();
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
