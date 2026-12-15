import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { findChrome } from "../skills/screentrail/scripts/lib/chrome.mjs";
import { depths, imageSize, loadMap, project, startOf, validate } from "../skills/screentrail/scripts/lib/map.mjs";
import { developerNotice } from "../skills/screentrail/scripts/lib/notices.mjs";
import { filesBehind, loadState, saveRecord } from "../skills/screentrail/scripts/lib/records.mjs";
import { serve, server } from "../examples/kiln/serve.mjs";

const CLI = fileURLToPath(new URL("../skills/screentrail/scripts/screentrail.mjs", import.meta.url));
const KILN = fileURLToPath(new URL("../examples/kiln", import.meta.url));
process.env.SCREENTRAIL_CACHE = mkdtempSync(join(tmpdir(), "screentrail-cache-"));

const copy = () => {
  const root = mkdtempSync(join(tmpdir(), "screentrail-kiln-"));
  cpSync(KILN, root, { recursive: true, filter: (f) => !/shots|screentrail.index\.html|export\.html/.test(f) });
  return root;
};
const run = (root, ...args) => {
  const r = spawnSync(process.execPath, [CLI, "--root", root, ...args], { encoding: "utf8" });
  return { ...r, text: r.stdout + r.stderr };
};
const edit = (root, change) => {
  const file = join(root, "screentrail/screens.json");
  const map = JSON.parse(readFileSync(file, "utf8"));
  change(map);
  writeFileSync(file, JSON.stringify(map));
};

test("validation names each mistake", () => {
  const ok = { id: "web.a", platform: "web", title: "A" };
  const lines = validate({
    start: { web: "web.x" },
    screens: [ok, ok, { id: "../b", platform: "tv" }, { id: "app.c", platform: "app", title: "C", webview: "app.c" }],
    links: [{ from: "web.a", to: "web.z" }, { from: "web.a", to: "app.c", hotspot: [0, 0, 2, 1] }],
  }).join("\n");
  for (const part of ["share the id", "../b", "platform must", "title is missing", "webview points", "missing screen", "hotspot must", "start.web"]) assert.match(lines, new RegExp(part.replace(".", "\\.")));
  assert.deepEqual(validate(loadMap(project(KILN))), []);
});

test("steps are counted from the start screen", () => {
  const map = loadMap(project(KILN));
  const d = depths(map, startOf(map, "web"));
  assert.equal(d.get("web.home"), 0);
  assert.equal(d.get("web.booked"), 3);
});

test("scan --write drafts once and never overwrites", () => {
  const root = mkdtempSync(join(tmpdir(), "screentrail-new-"));
  writeFileSync(join(root, "index.html"), "");
  assert.equal(run(root, "scan", "--write").status, 0);
  assert.match(readFileSync(join(root, "screentrail/.gitignore"), "utf8"), /shots/);
  const again = run(root, "scan", "--write");
  assert.equal(again.status, 1);
  assert.match(again.text, /not overwritten/);
});

test("check reports new, deleted and changed screens", () => {
  const root = copy();
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: root });
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "x");
  const commit = git("rev-parse", "HEAD").toString().trim();
  mkdirSync(join(root, "screentrail/shots"));
  writeFileSync(join(root, "screentrail/shots/state.json"), JSON.stringify({ "web.studio": { commit, at: "2026-01-01T00:00:00Z" }, "web.book": { commit, at: "2026-01-01T00:00:00Z" } }));
  writeFileSync(join(root, "studio.html"), "changed");
  writeFileSync(join(root, "new.html"), "");
  edit(root, (m) => (m.screens.find((s) => s.id === "web.booked").source = "gone.html"));
  const r = run(root, "check");
  assert.equal(r.status, 1);
  assert.match(r.text, /its file is gone \(gone\.html\)/);
  assert.match(r.text, /\/new\.html {2}\(new\.html\)/);
  assert.match(r.text, /older than the code.* \(1\)\n {2}web\.studio/);
  // The old single state.json became one record per screen.
  assert.ok(!existsSync(join(root, "screentrail/shots/state.json")));
  assert.equal(loadState(project(root))["web.book"].at, "2026-01-01T00:00:00Z");
  assert.match(run(root, "check").text, /older than the code.* \(1\)\n {2}web\.studio/, "and says the same afterwards");
});

test("a change reaches the screens that import it, and shared files are named once", async () => {
  const { conclude, outdated, samples, settle } = await import("../skills/screentrail/scripts/lib/check.mjs");
  const root = mkdtempSync(join(tmpdir(), "screentrail-deps-"));
  const write = (f, text) => {
    mkdirSync(join(root, f, ".."), { recursive: true });
    writeFileSync(join(root, f), text);
  };
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: root });
  const commit = () => (git("add", "."), git("commit", "-qm", "x"));
  write("package.json", "{}");
  write("ui/package.json", '{"name":"@acme/ui"}');
  write("ui/src/card.tsx", "1");
  write("ui/src/button.tsx", "1");
  write("web/package.json", "{}");
  const names = ["a", "b", "c", "d", "e", "f"];
  for (const n of names) write(`web/app/${n}/page.tsx`, `import "@acme/ui/button"; ${n === "a" ? 'import { C } from "../../card"; import type { T } from "../../types"' : ""}`);
  write("web/card.tsx", 'export * from "@acme/ui/card"');
  write("web/types.ts", "1");
  git("init", "-q");
  commit();
  const p = project(root);
  const map = { screens: names.map((n) => ({ id: `web.${n}`, platform: "web", title: n, source: `web/app/${n}/page.tsx` })), links: [] };
  const shoot = () => {
    const files = filesBehind(p, map, map.screens);
    for (const s of map.screens) saveRecord(p, s.id, { at: "2026-01-01T00:00:00Z", files: files.get(s.id) });
  };
  shoot();
  assert.deepEqual(outdated(p, map), { changed: [], shared: [] });

  write("web/types.ts", "2");
  write("ui/src/card.tsx", "2");
  assert.deepEqual(outdated(p, map).changed, [{ id: "web.a", files: ["ui/src/card.tsx"] }]);
  shoot();
  assert.deepEqual(outdated(p, map).changed, [], "pictures of uncommitted work are current");
  commit();
  assert.deepEqual(outdated(p, map).changed, [], "and stay current once it is committed");

  write("ui/src/button.tsx", "2");
  const r = outdated(p, map);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(r.shared.map((x) => [x.file, x.ids.length]), [["ui/src/button.tsx", 6]]);

  const tried = samples(map, r);
  assert.equal(tried.length, 2, "two screens stand in for six");
  const looks = (look) => new Map(tried.map((id) => [id, { look, where: [] }]));
  assert.equal(conclude(map, r.shared, tried, looks("changed")).spread.length, 4, "a visible change reaches the rest");
  assert.deepEqual(conclude(map, r.shared, tried, looks("words")), { spread: [], settled: [] }, "new words alone prove nothing");
  const { spread, settled } = conclude(map, r.shared, tried, looks("same"));
  assert.deepEqual(spread, []);
  settle(p, settled);
  assert.deepEqual(outdated(p, map), { changed: [], shared: [] }, "a change nobody can see is settled");

  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "--amend", "-qam", "rewritten"], { cwd: root });
  assert.deepEqual(outdated(p, map).changed, [], "rewritten history does not matter");
  write("web/card.tsx", 'export * from "@acme/ui/card"\r\n');
  shoot();
  write("web/card.tsx", 'export * from "@acme/ui/card"\n');
  assert.deepEqual(outdated(p, map).changed, [], "nor do line endings");
});

test("styles and pictures count as part of a screen", () => {
  const root = mkdtempSync(join(tmpdir(), "screentrail-assets-"));
  const write = (f, text = "") => {
    mkdirSync(join(root, f, ".."), { recursive: true });
    writeFileSync(join(root, f), text);
  };
  write("package.json", "{}");
  write("app/layout.tsx", 'import "./globals.css"');
  write("app/globals.css", '@import "../theme.css"; a { background: url(../public/dots.png) }');
  write("theme.css");
  write("public/dots.png");
  write("public/logo.svg");
  write("public/other.svg");
  write("app/page.tsx", 'import s from "./page.module.css"; <img src="/logo.svg" />');
  write("app/page.module.css");
  const map = { screens: [{ id: "web.home", platform: "web", title: "Home", source: "app/page.tsx" }], links: [] };
  assert.deepEqual(Object.keys(filesBehind(project(root), map, map.screens).get("web.home")), ["app/globals.css", "app/layout.tsx", "app/page.module.css", "app/page.tsx", "public/dots.png", "public/logo.svg", "theme.css"]);
});

test("new words are told apart from a new look", async () => {
  const { judge } = await import("../skills/screentrail/scripts/lib/compare.mjs");
  const card = [0.1, 0.1, 0.4, 0.4], title = [0.12, 0.4, 0.2, 0.04];
  const before = [["link Monday $5", card], ["text Monday", title]], after = [["link Tuesday $5", card], ["text Tuesday", title]];
  const at = (x, y) => [x, y, 0.0125, 0.02];
  assert.equal(judge([], before, after).look, "same");
  assert.equal(judge([at(0.15, 0.41)], before, after).look, "words");
  assert.deepEqual(judge([at(0.15, 0.41), at(0.3, 0.2)], before, after), { look: "changed", where: ["link Tuesday $5"] }, "the card itself changed too");
  assert.equal(judge([at(0.15, 0.41)], before, before).look, "changed", "same words, other look");
  assert.equal(judge([at(0.15, 0.41)], before, before, [title]).look, "same", "an ignored area");
  assert.equal(judge(null).look, "changed");
});

test("user mistakes get a sentence, not a stack trace", () => {
  const root = mkdtempSync(join(tmpdir(), "screentrail-none-"));
  for (const args of [["check"], ["build"], ["capture"]]) {
    const r = run(root, ...args);
    assert.equal(r.status, 1);
    assert.match(r.text, /No map yet/);
    assert.doesNotMatch(r.text, /at .*\.mjs:/);
  }
  assert.equal(run(root, "nope").status, 2);
});

let origin;
before(() => new Promise((done) => server.listen(0, "127.0.0.1", () => ((origin = `http://127.0.0.1:${server.address().port}`), done()))));
after(() => server.close());
const chrome = (() => {
  try {
    return findChrome();
  } catch {
    return null;
  }
})();
/** The demo server lives in this process, so the CLI must not block it. */
const runAsync = async (root, ...args) => {
  const { spawn } = await import("node:child_process");
  return new Promise((done) => {
    const child = spawn(process.execPath, [CLI, "--root", root, ...args], { env: { ...process.env, SCREENTRAIL_ORIGIN: origin } });
    let text = "";
    child.stdout.on("data", (d) => (text += d));
    child.stderr.on("data", (d) => (text += d));
    child.on("exit", (status) => done({ status, text }));
  });
};

test("capture, build and export the demo", { skip: !chrome && "no browser", timeout: 120000 }, async () => {
  const root = copy();
  const r = await runAsync(root, "capture");
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /13 captured, 0 failed/);
  const state = loadState(project(root));
  assert.equal(state["web.class"].url, "/classes/wheel.html");
  const [x, y] = state["web.home"].hotspots["web.menu>web.account"].rect;
  assert.ok(x > 0.8 && y < 0.1, "the Account link is at the top right");
  assert.ok(state["web.book"].hotspots["web.book>web.booked"], "a button found by its text");
  assert.deepEqual(imageSize(join(root, "screentrail/shots/web.home.jpg")), [1280, 800]);
  assert.deepEqual(imageSize(join(root, "screentrail/shots/app.home.jpg")), [780, 1688]);

  edit(root, (m) => (m.title = "</script><script>boom()</script>"));
  assert.equal(run(root, "build").status, 0);
  assert.doesNotMatch(readFileSync(join(root, "screentrail/index.html"), "utf8"), /<script>boom/);
  assert.equal(run(root, "export").status, 0);
  const shared = readFileSync(join(root, "screentrail/map.export.html"), "utf8");
  assert.match(shared, /data:image\/jpeg;base64/);
  assert.doesNotMatch(shared, /"evidence"|"source"|shots\//, "an exported map leaves file paths out");

  const names = state["web.home"].names.map(([n]) => n);
  for (const n of ["link Find a class", "heading Make something you can drink from", "text Sun 14:00 · $64"]) assert.ok(names.includes(n), `${n} is named`);
  assert.match(run(root, "export", "--folder", "--without", "web.account").text, /pictures beside it/);
  const dir = join(root, "screentrail/share");
  assert.ok(existsSync(join(dir, "shots/web.home.jpg")));
  assert.ok(!existsSync(join(dir, "shots/web.account.jpg")), "a screen can be left out");
  assert.equal(run(root, "export", "--folder").status, 0, "the same folder can be used again");
  const mine = join(root, "mine");
  mkdirSync(join(mine, "shots"), { recursive: true });
  writeFileSync(join(mine, "shots/keep.txt"), "");
  assert.equal(run(root, "export", "--folder", mine).status, 1);
  assert.ok(existsSync(join(mine, "shots/keep.txt")), "someone's own folder is never emptied");
});

test("only screens that really look different are replaced", { skip: !chrome && "no browser", timeout: 120000 }, async () => {
  const root = copy();
  edit(root, (m) => (m.web.waitMs = 200, m.web.delayMs = 0, m.screens = m.screens.filter((s) => s.platform === "web"), m.links = m.links.filter((l) => l.from.startsWith("web.") && l.to.startsWith("web."))));
  const site = serve(root);
  await new Promise((done) => site.listen(0, "127.0.0.1", done));
  const real = origin;
  origin = `http://127.0.0.1:${site.address().port}`;
  const change = (f, from, to) => {
    const text = readFileSync(join(root, f), "utf8");
    assert.ok(text.includes(from), `${f} has ${from}`);
    writeFileSync(join(root, f), text.replace(from, to));
  };
  const at = () => Object.fromEntries(Object.entries(loadState(project(root))).map(([id, r]) => [id, r.at]));
  try {
    assert.match((await runAsync(root, "capture")).text, /8 captured, 0 failed, 0 look the same/);
    const first = at();
    assert.match((await runAsync(root, "capture", "--changed")).text, /up to date/);
    assert.match((await runAsync(root, "capture")).text, /8 captured, 0 failed, 8 look the same/);
    assert.deepEqual(at(), first, "pictures that look the same are kept");

    change("style.css", "body", "/* nothing to see */ body");
    let r = await runAsync(root, "capture", "--changed");
    assert.match(r.text, /Trying 2 screen/);
    assert.match(r.text, /6 more picture\(s\) still hold/);
    assert.deepEqual(at(), first);
    assert.match((await runAsync(root, "capture", "--changed")).text, /up to date/, "and it is not asked again");

    writeFileSync(join(root, "style.css"), readFileSync(join(root, "style.css"), "utf8") + "\nnav { background: #fdd !important }");
    r = await runAsync(root, "capture", "--changed");
    assert.match(r.text, /Capturing the other 6/);
    assert.match(r.text, /Looks different \(8\)/);

    change("index.html", "<main>", `<aside><button onclick="localStorage.open=1;location.reload()">More</button></aside><script>if (localStorage.open) document.querySelector("aside").append("opened")</script><main>`);
    await runAsync(root, "capture", "web.home");
    edit(root, (m) => m.screens.push({ id: "web.side", platform: "web", title: "Side", kind: "menu", url: "/", scope: "aside", before: [{ clickText: "More" }] }));
    assert.match((await runAsync(root, "capture", "web.side")).text, /1 captured/);
    assert.match((await runAsync(root, "capture", "web.home")).text, /1 look the same/, "a menu opened for its picture is closed again");

    change("index.html", "Sat 10:00", "Mon 11:30");
    r = await runAsync(root, "capture", "--changed");
    assert.match(r.text, /Only text differs.* \(1\)\n {2}web\.home {2}\(text Mon 11:30/);
  } finally {
    origin = real;
    site.close();
  }
});

test("pictures can be shared through git, and taken out again", () => {
  const root = copy();
  const ignore = () => readFileSync(join(root, "screentrail/.gitignore"), "utf8");
  assert.match(run(root, "share-shots").text, /private repository/);
  assert.doesNotMatch(ignore(), /shots/);
  assert.match(ignore(), /index\.html/);
  assert.match(run(root, "share-shots", "--off").text, /out of git/);
  assert.match(ignore(), /^shots\/$/m);
});

test("names say what is in the picture, never what was typed", { skip: !chrome && "no browser", timeout: 60000 }, async () => {
  const { launch } = await import("../skills/screentrail/scripts/lib/chrome.mjs");
  const { namesInPage } = await import("../skills/screentrail/scripts/lib/capture.mjs");
  const browser = await launch(mkdtempSync(join(tmpdir(), "screentrail-names-")));
  try {
    const page = await browser.newPage({ viewport: [800, 600] });
    await page.goto(`data:text/html,${encodeURIComponent(`<label>Email <input value="secret@example.com"></label><textarea aria-label=Note>secret</textarea><div contenteditable=true aria-label=Body>secret<b>secret</b></div><button>Save</button><input type=submit value=Send><div>Reply <span contenteditable>secret</span></div>
      <p style="position:absolute;top:300px">Hidden behind</p><div role=dialog style="position:absolute;top:280px;left:0;width:400px;height:100px;background:white"><button>Close</button></div>`)}`);
    const names = (await page.run(namesInPage)).map(([n]) => n).join("|");
    for (const n of ["field Email", "field Note", "field Body", "button Save", "button Send", "text Reply", "button Close"]) assert.ok(names.includes(n), `${n} in ${names}`);
    assert.doesNotMatch(names, /secret|Hidden/);
  } finally {
    await browser.close();
  }
});

test("nested closed menus are opened, and the picture is light by default", { skip: !chrome && "no browser", timeout: 60000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "screentrail-nested-"));
  const { launch } = await import("../skills/screentrail/scripts/lib/chrome.mjs");
  const { prepare } = await import("../skills/screentrail/scripts/lib/capture.mjs");
  const browser = await launch(root);
  try {
    const page = await browser.newPage({ viewport: [800, 600] });
    const group = (inner) => `<button aria-expanded=false onclick="this.ariaExpanded=true;this.nextSibling.hidden=false">x</button><div hidden>${inner}</div>`;
    await page.goto(`data:text/html,${encodeURIComponent(group(group("<a href=/in>in</a>")))}`);
    const step = { clickAll: "[aria-expanded=false]" };
    await prepare(page, [step, step]);
    assert.ok(await page.run("() => document.querySelector('a').getClientRects().length === 1"));
    assert.equal(await page.run("() => matchMedia('(prefers-color-scheme: dark)').matches"), false);
  } finally {
    await browser.close();
  }
});

test("a position on the page becomes a position on the menu's own picture", async () => {
  const { within } = await import("../skills/screentrail/scripts/lib/capture.mjs");
  const box = { x: 0, y: 100, width: 200, height: 400, page: [1000, 500] };
  assert.deepEqual(within(box, [0.1, 0.4, 0.05, 0.1]), [0.5, 0.25, 0.25, 0.125]);
  assert.equal(within(box, [0.5, 0.4, 0.05, 0.1]), null);
});

test("a button further down gets its own picture, and failures are counted", { skip: !chrome && "no browser", timeout: 60000 }, async () => {
  const root = copy();
  edit(root, (m) => {
    m.web.viewport = [900, 400];
    m.screens.push({ id: "web.gone", platform: "web", title: "Gone", url: "/nothing.html" });
  });
  const r = await runAsync(root, "capture", "web.home", "web.gone");
  assert.equal(r.status, 1);
  assert.match(r.text, /web\.gone: the server answered 404/);
  assert.ok(existsSync(join(root, "screentrail/shots/web.home--web.class.jpg")));
  assert.ok(!existsSync(join(root, "screentrail/shots/web.gone.jpg")));
});

test("only the wording of development tools counts as a notice", () => {
  assert.equal(developerNotice(["4:39", "Open debugger to view warnings."]).line, "Open debugger to view warnings.");
  assert.equal(developerNotice(["Bundling 45%"]).wait, true);
  assert.equal(developerNotice(["Open in “Kiln Street”?"]).wait, false);
  assert.equal(developerNotice(["Warnings", "Downloading 3 files", "Open in Maps", "Server development", "Debugger", "Save 20%"]), null);
});

test("a developer notice on a device stops the capture, and nothing wrong is saved", { skip: process.platform === "win32" && "uses shell scripts", timeout: 60000 }, () => {
  const root = copy();
  const bin = mkdtempSync(join(tmpdir(), "screentrail-bin-"));
  const script = (name, body) => (writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`), chmodSync(join(bin, name), 0o755));
  script("xcrun", `case "$*" in *list*) echo '{"devices":{"ios":[{"name":"Phone","udid":"1"}]}}';; *screenshot*) for last; do :; done; printf shot >> "${bin}/count"; printf picture > "$last";; esac`);
  // The notice appears on the second picture.
  script("osascript", `if [ "$(cat "${bin}/count")" = shot ]; then echo Classes; else echo "Open debugger to view warnings."; fi`);
  let ids;
  edit(root, (m) => {
    m.app = { capture: "ios", scheme: "kiln", waitMs: 1 };
    m.screens = m.screens.filter((s) => s.platform === "web" || !s.webview).map((s) => (s.platform === "app" && !s.kind ? { ...s, route: undefined, url: `/${s.id}` } : s));
    m.links = m.links.filter((l) => [l.from, l.to].every((id) => m.screens.some((s) => s.id === id)));
    ids = m.screens.filter((s) => s.platform === "app" && s.url).map((s) => s.id);
  });
  const r = spawnSync(process.execPath, [CLI, "--root", root, "capture", "--changed", "--app"], { encoding: "utf8", env: { ...process.env, PATH: bin + delimiter + process.env.PATH } });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(ids.length > 2);
  assert.match(r.stdout, /shows a developer notice, "Open debugger to view warnings\."/);
  assert.match(r.stdout, new RegExp(`capture ${ids.slice(1).join(" ")}\n`), "it says what is left");
  assert.match(r.stdout, new RegExp(`1 captured, ${ids.length - 1} failed`));
  assert.doesNotMatch(r.stdout, /web\./, "--app leaves the web alone");
  assert.deepEqual(Object.keys(loadState(project(root))), [ids[0]]);
});
