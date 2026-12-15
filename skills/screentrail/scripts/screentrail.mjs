#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { build } from "./lib/build.mjs";
import { capture, openable } from "./lib/capture.mjs";
import { check, conclude, isVisible, outdated, samples, settle } from "./lib/check.mjs";
import { openForLogin, profileDir } from "./lib/chrome.mjs";
import { UserError, git, keepShotsInGit, loadMap, project, saveMap, shotFile } from "./lib/map.mjs";
import { migrate } from "./lib/records.mjs";
import { isDynamic, scan } from "./lib/routes.mjs";

const HELP = `screentrail: a map of your app's real screens and the buttons between them

  scan [--write] [--json]   find screens and links in the code; --write drafts screentrail/screens.json
  login                     open a browser window to sign in; later captures reuse that session
  logout                    delete that session
  capture [id…]             photograph all screens, or only these
  capture --changed         only screens whose code changed, or that have no picture;
                            a shared file is tried on a few screens first
  capture --web | --app     only that platform; also works with --changed
  check                     list mistakes, new screens and out-of-date pictures
  build                     write screentrail/index.html
  open                      build, then open it
  export [file]             one HTML file with the pictures inside, to send to someone
  export --folder [dir]     the same as a folder, for hosts that take several files
  export --without <id>     leave this screen's picture out (repeatable)

  share-shots [--off]       keep the pictures in git too, for teams in a private repository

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

/** The map, with records from older versions brought up to date. */
const ready = () => {
  const map = loadMap(p);
  migrate(p, map);
  return map;
};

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
    const map = ready();
    const platforms = ["web", "app"].filter((x) => rest.includes(`--${x}`));
    const here = (s) => !platforms.length || platforms.includes(s.platform);
    const part = { ...map, screens: map.screens.filter(here) };
    const onlyChanged = rest.includes("--changed");
    const ids = rest.filter((x) => !["--changed", "--web", "--app"].includes(x));
    if (platforms.length && !onlyChanged) {
      if (ids.length) throw new UserError("Give screen ids or a platform, not both.");
      ids.push(...part.screens.filter(openable).map((s) => s.id));
      if (!ids.length) throw new UserError(`The map has no ${platforms.join(" or ")} screens to capture.`);
    }
    const old = onlyChanged ? outdated(p, map) : { changed: [], shared: [] };
    let tried = [];
    if (onlyChanged) {
      const own = new Set(old.changed.map((x) => x.id));
      ids.push(...part.screens.filter((s) => own.has(s.id) || (!s.kind && openable(s) && !shotFile(p, s.id))).map((s) => s.id));
      tried = samples(part, old).filter((id) => !ids.includes(id));
      ids.push(...tried);
      if (!ids.length) return log(platforms.length ? `Every ${platforms.join(" and ")} picture is up to date.` : "Every picture is up to date.");
      if (tried.length) log(`${old.shared.filter((x) => isVisible(x.file)).length} shared file(s) changed. Trying ${tried.length} screen(s) that use them: ${tried.join(", ")}`);
    }
    const { looks, stopped, ...count } = await capture(p, map, ids, log);
    if (tried.length) {
      const { spread, settled } = conclude(part, old.shared, tried, looks);
      settle(p, settled);
      const held = new Set(settled.flatMap((x) => x.ids).filter((id) => !looks.has(id)));
      if (held.size) log(`\nThe shared change cannot be seen, so ${held.size} more picture(s) still hold.`);
      if (spread.length && stopped) log(`\nA shared change can be seen. Once the notice is closed, also capture: ${spread.join(" ")}`);
      else if (spread.length) {
        log(`\nA shared change can be seen. Capturing the other ${spread.length} screen(s) that use it.`);
        const more = await capture(p, map, spread, log);
        count.ok += more.ok;
        count.failed += more.failed;
        for (const [id, look] of more.looks) looks.set(id, look);
      }
    }
    const all = (look) => [...looks].filter(([, x]) => x.look === look).map(([id, x]) => `${id}${x.where.length ? `  (${x.where.join(", ")})` : ""}`);
    list("Looks different", all("changed"));
    list("Only text differs: new data, or new words in the code", all("words"));
    log(`\n${count.ok} captured, ${count.failed} failed, ${all("same").length} look the same`);
    if (count.failed) process.exitCode = 1;
  },
  check() {
    const r = check(p, ready());
    list("Fix", r.errors);
    list("In the code but not on the map", r.unmapped);
    list('Pictures older than the code: run "capture --changed"', r.changed);
    list('Shared files changed: "capture --changed" tries a few of the screens', r.shared);
    if (r.logic) log(`\nShared files without markup also changed: ${r.logic}`);
    list("No picture yet", r.uncaptured);
    list("Check the button position: the picture is newer", r.moved);
    list("No path from the start screen", r.unreachable);
    if (!Object.values(r).some((x) => x.length || x > 0)) log("The map matches the code.");
    if (r.errors.length) process.exitCode = 1;
  },
  build() {
    const r = build(p, ready());
    log(`${r.file}\n${r.screens} screens (${r.pictures} with pictures), ${r.links} links (${r.buttons} with a button position)`);
    return r;
  },
  open() {
    const { file } = commands.build();
    const [cmd, ...a] = { darwin: ["open"], win32: ["cmd", "/c", "start", ""] }[process.platform] ?? ["xdg-open"];
    spawn(cmd, [...a, file], { stdio: "ignore", detached: true }).on("error", () => log("Open that file in a browser.")).unref();
  },
  "share-shots"() {
    loadMap(p);
    const off = rest.includes("--off");
    keepShotsInGit(p, !off);
    const folder = relative(p.root, p.shots);
    if (off) {
      log("Pictures stay out of git from now on.");
      if (git(p.root, "ls-files", "--", folder)) log(`Some are in git already. To stop tracking them: git rm -r --cached ${folder}\nOlder commits still contain them.`);
      return;
    }
    log(`Pictures in ${folder} can be committed now. Nothing was added yet.
Before you commit, open them and look for names, email addresses and other account data.
A picture stays in the history even after it is deleted, so do this only in a private repository.`);
  },
  export() {
    const dir = folder && resolve(rest[0] ?? join(p.dir, "share"));
    if (dir) mkdirSync(dir, { recursive: true });
    const file = dir ? join(dir, "index.html") : rest[0] ? resolve(rest[0]) : join(p.dir, "map.export.html");
    const r = build(p, ready(), { share: dir ? "copy" : "inline", without, file });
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
