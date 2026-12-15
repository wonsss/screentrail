import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { findChrome } from "../skills/screentrail/scripts/lib/chrome.mjs";
import { depths, imageSize, loadMap, project, startOf, validate } from "../skills/screentrail/scripts/lib/map.mjs";
import { server } from "../examples/kiln/serve.mjs";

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
});

test("a change reaches the screens that import it, and shared files are named once", async () => {
  const { outdated } = await import("../skills/screentrail/scripts/lib/check.mjs");
  const { recordShot } = await import("../skills/screentrail/scripts/lib/map.mjs");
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
  const shoot = () => names.forEach((n) => recordShot(p, `web.${n}`, {}));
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
  const state = JSON.parse(readFileSync(join(root, "screentrail/shots/state.json"), "utf8"));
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
