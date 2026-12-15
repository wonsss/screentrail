// Takes a picture of each screen and, in a browser, finds the buttons that lead elsewhere.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "./chrome.mjs";
import { compare } from "./compare.mjs";
import { UserError, shotFile } from "./map.mjs";
import { developerNotice, readText } from "./notices.mjs";
import { filesBehind, loadRecord, saveRecord } from "./records.mjs";
import { isDynamic, routePattern } from "./routes.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Visits made while capturing should not show up in the project's own statistics. */
const ANALYTICS = ["*google-analytics.com*", "*googletagmanager.com*", "*doubleclick.net*", "*googlesyndication.com*", "*posthog.com*", "*sentry.io*", "*segment.io*", "*mixpanel.com*", "*amplitude.com*", "*plausible.io*", "*clarity.ms*", "*hotjar.com*"];

/** Runs inside the page: finds a link or button, and where it is. */
function findInPage({ selector, text, pattern, avoid, scopes, scroll }) {
  const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return r.width >= 2 && r.height >= 2 && style.visibility !== "hidden" && style.opacity !== "0" ? r : null;
  };
  const path = (el) => {
    const url = new URL(el.getAttribute("href"), location.href);
    return url.origin === location.origin ? url.pathname : null;
  };
  const test = (el) => {
    if (selector) return true;
    if (text) return clean(el.innerText) === text || clean(el.getAttribute("aria-label")) === text;
    const p = path(el);
    return p && new RegExp(pattern).test(decodeURI(p)) && !avoid.some((a) => new RegExp(a).test(decodeURI(p)));
  };
  const query = selector ?? (text ? "a,button,[role=button],[role=link],[role=tab],[role=menuitem],summary,label,input[type=submit]" : "a[href]");
  const inside = (r) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
  let below = null;
  for (const scope of scopes) {
    for (const root of document.querySelectorAll(scope)) {
      for (const el of root.querySelectorAll(query)) {
        if (!test(el) || !visible(el)) continue;
        if (inside(visible(el))) {
          below = null;
          return answer(el, false);
        }
        below ??= el;
      }
    }
    if (below) break;
  }
  if (!below) return null;
  if (!scroll) return { path: below.matches("a[href]") ? path(below) : null, below: true };
  below.scrollIntoView({ block: "center", behavior: "instant" });
  return answer(below, true);
  function answer(el, scrolled) {
    const r = visible(el);
    const cut = (v) => Math.min(1, Math.max(0, v));
    const x = cut(r.left / innerWidth), y = cut(r.top / innerHeight);
    const rect = [x, y, Math.min(1 - x, r.width / innerWidth), Math.min(1 - y, r.height / innerHeight)].map((v) => Math.round(v * 10000) / 10000);
    return { path: el.matches("a[href]") ? path(el) : null, rect, below: scrolled };
  }
}

/** Runs inside the page: what each part of the picture is, so a comment on the picture can name it. Never reads what someone typed. */
export function namesInPage() {
  const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
  const FIELD = "input,select,textarea,[role=textbox],[contenteditable]:not([contenteditable=false])";
  const kindOf = (el) => {
    if (el.matches("input[type=submit],input[type=button]")) return "button";
    if (el.matches(FIELD)) return "field";
    if (el.matches("button,summary,[role=button],[role=tab],[role=menuitem]")) return "button";
    if (el.matches("a[href],[role=link]")) return "link";
    if (el.matches("h1,h2,h3,h4,h5,h6,[role=heading]")) return "heading";
    if (el.matches("img[alt]")) return "image";
    return ownText(el) ? "text" : null;
  };
  const found = new Map();
  for (const el of document.body.querySelectorAll("*")) {
    const kind = kindOf(el);
    if (!kind || el.parentElement.closest(FIELD)) continue;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, r.left), y = Math.max(0, r.top), w = Math.min(innerWidth, r.right) - x, h = Math.min(innerHeight, r.bottom) - y;
    if (w < 4 || h < 4 || w * h > innerWidth * innerHeight * 0.6) continue;
    // Something covered by a dialog is not in the picture.
    const top = document.elementFromPoint(x + w / 2, y + h / 2);
    if (!top || !(el.contains(top) || top.contains(el))) continue;
    const label = el.getAttribute("aria-label") || el.getAttribute("alt");
    const text = clean(kind === "field" ? label || el.labels?.[0]?.innerText || el.getAttribute("placeholder") || el.name : label || (el.matches("input") ? el.value : el.querySelector(FIELD) ? [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(" ") : el.innerText));
    if (!text) continue;
    const rect = [x / innerWidth, y / innerHeight, w / innerWidth, h / innerHeight].map((n) => Math.round(n * 10000) / 10000);
    const key = rect.join();
    if (!found.has(key)) found.set(key, [`${kind} ${text.length > 60 ? `${text.slice(0, 59)}…` : text}`, rect]);
    if (found.size >= 300) break;
  }
  // Largest first, so the smallest part lies on top.
  return [...found.values()].sort((a, b) => b[1][2] * b[1][3] - a[1][2] * a[1][3]);
}

/** The visible part of a menu, so its picture shows the menu and not the page behind it. */
function boxInPage(selector) {
  const r = document.querySelector(selector)?.getBoundingClientRect();
  if (!r) return null;
  const x = Math.max(0, r.left), y = Math.max(0, r.top);
  const box = { x, y, width: Math.min(innerWidth, r.right) - x, height: Math.min(innerHeight, r.bottom) - y };
  return box.width > 8 && box.height > 8 ? { ...box, page: [innerWidth, innerHeight] } : null;
}
/** Runs inside the page: reads what the site remembers, or puts it back. Groups opened for a menu's picture must not stay open on the next screen. */
export function storageInPage(before) {
  try {
    if (!before) return { ...localStorage };
    localStorage.clear();
    for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value);
  } catch {}
  return null;
}
/** Runs inside the page: where the parts to leave out of the comparison are. */
function rectsInPage(selectors) {
  return selectors.flatMap((selector) =>
    [...document.querySelectorAll(selector)].map((el) => {
      const r = el.getBoundingClientRect();
      const x = Math.max(0, r.left), y = Math.max(0, r.top);
      return [x / innerWidth, y / innerHeight, (Math.min(innerWidth, r.right) - x) / innerWidth, (Math.min(innerHeight, r.bottom) - y) / innerHeight].map((n) => Math.round(n * 10000) / 10000);
    }),
  ).filter((r) => r[2] > 0 && r[3] > 0);
}
/** A position on the whole page, as a position on the menu's own picture. Null when it lies outside. */
export function within({ x, y, width, height, page: [w, h] }, [rx, ry, rw, rh]) {
  const left = (rx * w - x) / width, top = (ry * h - y) / height, round = (n) => Math.round(n * 10000) / 10000;
  if (left < -0.01 || top < -0.01 || left >= 1 || top >= 1) return null;
  return [Math.max(0, left), Math.max(0, top), Math.min(1 - left, (rw * w) / width), Math.min(1 - top, (rh * h) / height)].map(round);
}

function clickInPage({ selector, text, all }) {
  const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const found = [...document.querySelectorAll(selector ?? "a,button,[role=button],[role=tab],summary")].filter(
    (el) => (!text || clean(el.innerText) === text || clean(el.getAttribute("aria-label")) === text) && el.getClientRects().length,
  );
  for (const el of all ? found : found.slice(0, 1)) el.click();
  return found.length;
}

export async function prepare(page, steps = []) {
  for (const step of steps) {
    if (step.wait) await sleep(step.wait);
    else if (step.clickAll) {
      // Opening one group can reveal another. Finding nothing is fine: a site may remember what was open.
      for (let i = 0; i < 5 && (await page.run(clickInPage, { selector: step.clickAll, all: true })); i++) await sleep(600);
    } else if (step.click || step.clickText) {
      const n = await page.run(clickInPage, { selector: step.click, text: step.clickText });
      if (!n) throw new Error(`nothing to click for ${JSON.stringify(step)}`);
      await sleep(600);
    } else throw new Error(`unknown step ${JSON.stringify(step)}`);
  }
}

const isDevice = (map, s) => s.platform === "app" && map.app?.capture !== "browser";
export const openable = (s) => !s.shotOf && (s.url || s.route?.startsWith("/") || s.webview);

/** Parents first, so a detail screen's address is known from the list that links to it. */
function inOrder(map, screens) {
  const done = new Set();
  const out = [];
  const visit = (s) => {
    if (done.has(s.id)) return;
    done.add(s.id);
    if (!s.url && isDynamic(s.route))
      for (const l of map.links) if (l.to === s.id) { const parent = screens.find((x) => x.id === l.from); if (parent) visit(parent); }
    out.push(s);
  };
  screens.forEach(visit);
  return out;
}

function pick(map, only) {
  const unknown = only.filter((id) => !map.screens.some((s) => s.id === id));
  if (unknown.length) throw new UserError(`Not on the map: ${unknown.join(", ")}`);
  return map.screens.filter((s) => openable(s) && (!only.length || only.includes(s.id)));
}

/** `results.looks` says for each screen whether it looks "new", "changed", "words" (only its text differs) or "same". `stopped`: it gave up, because every next picture would be wrong too. */
export async function capture(p, map, only, log) {
  const chosen = pick(map, only);
  const results = { ok: 0, failed: 0, looks: new Map() };
  const files = filesBehind(p, map, chosen);
  const found = {};
  const address = (s) => s.url ?? (s.route && !isDynamic(s.route) ? s.route : null) ?? found[s.id] ?? loadRecord(p, s.id)?.url ?? null;
  const fail = (s, why) => {
    results.failed++;
    log(`  ✗ ${s.id}: ${why}`);
  };
  mkdirSync(p.shots, { recursive: true });
  /**
   * Compares the new pictures of a screen with the old ones and writes what differs.
   * A picture that looks the same is kept as it is, so it does not show up as a change in git.
   */
  const store = async (s, shots, info, page) => {
    const old = loadRecord(p, s.id);
    const found = [];
    for (const { name, image, ext = "jpg", names, ignored = [] } of shots) {
      const file = shotFile(p, name);
      const result = !file || !old
        ? { look: "new", where: [] }
        : !page
          ? { look: "changed", where: [] }
          : await compare(page, { image: readFileSync(join(p.shots, file)), ext: file.slice(-3), names: name === s.id ? old.names : old.more?.[name] }, { image, ext, names }, name === s.id ? [...ignored, ...(old.ignored ?? [])] : ignored);
      found.push(result);
      if (result.look === "same") continue;
      if (file) rmSync(join(p.shots, file));
      writeFileSync(join(p.shots, `${name}.${ext}`), image);
    }
    const look = ["new", "changed", "words", "same"].find((l) => found.some((f) => f.look === l));
    const where = [...new Set(found.filter((f) => f.look === look).flatMap((f) => f.where))].slice(0, 3);
    saveRecord(p, s.id, { at: look === "same" ? old.at : new Date().toISOString(), ...info, files: files.get(s.id) });
    results.ok++;
    results.looks.set(s.id, { look, where });
    return { new: "new picture", changed: `looks different${where.length ? `: ${where.join(", ")}` : ""}`, words: `only text differs: ${where.join(", ")}`, same: "looks the same" }[look];
  };

  const byBrowser = chosen.filter((s) => !isDevice(map, s));
  if (byBrowser.length) {
    const browser = await launch(p.root);
    try {
      const blank = await browser.newPage({ viewport: [100, 100] });
      for (const platform of ["web", "app"]) {
        const list = inOrder(map, byBrowser.filter((s) => s.platform === platform));
        if (!list.length) continue;
        const settings = map[platform] ?? {};
        const origin = process.env.SCREENTRAIL_ORIGIN ?? settings.origin ?? map.web?.origin;
        if (!/^https?:\/\//.test(origin ?? "")) throw new UserError(`Set ${platform}.origin in screens.json to the address the project runs at, such as http://localhost:3000.`);
        const viewport = settings.viewport ?? (platform === "app" ? [390, 844] : [1280, 800]);
        const page = await browser.newPage({ viewport, scale: platform === "app" ? 2 : 1, mobile: platform === "app", colorScheme: settings.colorScheme, block: [...ANALYTICS, ...(settings.block ?? [])] });
        log(`${platform}: ${list.length} screen(s) from ${origin}`);
        for (const s of list) {
          const url = address(s);
          if (!url) {
            fail(s, "no address yet. Give it a url, or capture the screen that links to it first");
            continue;
          }
          try {
            await page.resize(s.viewport ?? viewport);
            const status = await page.goto(new URL(url, s.origin ?? origin).href);
            await sleep(settings.waitMs ?? 1200);
            // The Next.js development badge is not part of the product.
            await page.run("() => { document.head.append(Object.assign(document.createElement('style'), { textContent: 'nextjs-portal { display: none !important }' })) }");
            const remembered = s.kind && s.before ? await page.run(storageInPage) : null;
            await prepare(page, s.before);
            if (status >= 400) throw new Error(`the server answered ${status} for ${url}`);
            const box = s.kind && s.scope ? await page.run(boxInPage, s.scope) : null;
            const { page: _, ...clip } = box ?? {};
            const skip = (s.ignore ?? []).filter((i) => typeof i === "string");
            const onBox = (rect) => (box ? within(box, rect) : rect);
            const image = await page.screenshot(box && clip);
            const names = (await page.run(namesInPage)).map(([name, rect]) => [name, onBox(rect)]).filter((n) => n[1]);
            const ignored = [...(await page.run(rectsInPage, skip)).map(onBox).filter(Boolean), ...(s.ignore ?? []).filter(Array.isArray)];
            const shots = [{ name: s.id, image, names, ignored }];
            const more = {};
            const hotspots = {};
            const missing = [];
            // Menus drawn on this screen's picture are looked up here too.
            const owners = [s, ...map.screens.filter((x) => x.shotOf === s.id)];
            for (const owner of owners)
              for (const link of map.links.filter((l) => l.from === owner.id)) {
                const target = map.screens.find((x) => x.id === link.to);
                if (!link.selector && !link.text && (target.kind || !(target.route ?? target.url)?.startsWith("/"))) continue;
                const pattern = target.match ?? routePattern(target.route ?? target.url.split(/[?#]/)[0]);
                const avoid = isDynamic(target.route) ? map.screens.filter((x) => x.platform === platform && x.route && !isDynamic(x.route)).map((x) => routePattern(x.route)) : [];
                const scopes = owner.scope ? [owner.scope] : owner.kind ? ["nav,aside,header,footer", "body"] : ["main", "body"];
                const ask = { selector: link.selector, text: link.text, pattern, avoid, scopes };
                let hit = await page.run(findInPage, ask);
                const key = `${owner.id}>${link.to}`;
                if (!hit) {
                  missing.push(link.to);
                  continue;
                }
                if (hit.path && isDynamic(target.route)) found[target.id] ??= hit.path;
                if (hit.below) {
                  hit = await page.run(findInPage, { ...ask, scroll: true });
                  await sleep(400);
                  const name = `${owner.id}--${link.to}`;
                  const picture = await page.screenshot();
                  more[name] = await page.run(namesInPage);
                  if (!shots.some((x) => x.name === name)) shots.push({ name, image: picture, names: more[name], ignored: await page.run(rectsInPage, skip) });
                  if (hit?.rect) hotspots[key] = { rect: hit.rect, shot: name };
                  await page.run("() => scrollTo({ top: 0, behavior: 'instant' })");
                } else {
                  const rect = box && owner === s ? within(box, hit.rect) : hit.rect;
                  if (rect) hotspots[key] = { rect };
                }
              }
            if (remembered) await page.run(storageInPage, remembered);
            const look = await store(s, shots, { url, status, hotspots, ignored: ignored.length ? ignored : undefined, names, more }, blank);
            log(`  ✓ ${s.id}  ${url}  ${look}  ${Object.keys(hotspots).length} button(s)${missing.length ? `, not found: ${missing.join(", ")}` : ""}`);
          } catch (error) {
            fail(s, error.message);
          }
          await sleep(settings.delayMs ?? 1000);
        }
      }
    } finally {
      await browser.close();
    }
  }

  const byDevice = chosen.filter((s) => isDevice(map, s));
  if (byDevice.length) {
    let device;
    try {
      device = deviceFor(map.app ?? {});
    } catch (error) {
      if (!(error instanceof UserError) || byDevice.length === chosen.length) throw error;
      // The web screens are done; say what is missing and finish.
      results.failed += byDevice.length;
      log(`app: ${byDevice.length} screen(s) not captured. ${error.message}`);
      return results;
    }
    // Pictures from a device are compared in a browser too. Without one they all count as different.
    const browser = await launch(p.root).catch(() => null);
    const blank = await browser?.newPage({ viewport: [100, 100] }).catch(() => null);
    log(`app: ${byDevice.length} screen(s) on ${device.name}`);
    let reads = true;
    for (const [i, s] of byDevice.entries()) {
      const web = s.webview && map.screens.find((x) => x.id === s.webview);
      // A screen with no address of its own is opened through the app's general web view screen.
      const page = web && address(web);
      const url = s.url ?? (page && !s.route && map.app?.webviewUrl ? map.app.webviewUrl.replace("{path}", encodeURIComponent(page)) : isDynamic(s.route) ? page || address(s) : address(s) ?? page);
      if (!url) {
        fail(s, "no address. Give it a url the app's deep links accept");
        continue;
      }
      try {
        if (web) {
          // Opened on top of another web view, some apps keep showing the old page.
          device.open("/");
          await sleep(2500);
        }
        device.open(url);
        await sleep(map.app?.waitMs ?? (s.webview ? 8000 : 4000));
        // The clock at the top changes by itself.
        const ignored = [[0, 0, 1, 0.06], ...(s.ignore ?? []).filter(Array.isArray)];
        let image = device.screenshot();
        let lines = reads ? readText(image, device.ext) : [];
        if (!lines) {
          reads = false;
          lines = [];
          log("  Pictures cannot be checked for developer notices on this computer. Open one and look.");
        }
        let notice = developerNotice(lines);
        for (let tries = 0; notice?.wait && tries < 20; tries++) {
          await sleep(3000);
          image = device.screenshot();
          notice = developerNotice(readText(image, device.ext) ?? []);
        }
        if (notice) {
          const left = byDevice.slice(i);
          results.failed += left.length;
          results.stopped = true;
          log(`  ✗ ${s.id}: the picture shows a developer notice, "${notice.line}". It was not saved.
Stopped, because the notice would be on the next pictures too. Close it on ${device.name}, then capture what is left:
  capture ${left.map((x) => x.id).join(" ")}`);
          break;
        }
        log(`  ✓ ${s.id}  ${url}  ${await store(s, [{ name: s.id, image, ext: device.ext, ignored }], { url }, blank)}`);
      } catch (error) {
        fail(s, String(error.stderr?.length ? error.stderr : error.message).trim().split("\n").slice(0, 3).join(" "));
      }
    }
    await browser?.close();
  }
  return results;
}

function deviceFor(app) {
  const run = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 27 });
  if (!app.scheme) throw new UserError('Set app.scheme in screens.json to the app\'s deep link scheme, such as "myapp".');
  const deepLink = (url) => {
    const full = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `${app.scheme}://${url}`;
    if (/['"\\\s`$]/.test(full)) throw new Error(`unsafe characters in ${full}`);
    return full;
  };
  if (app.capture === "android") {
    const base = app.device ? ["-s", app.device] : [];
    return {
      name: app.device ?? "the running Android device",
      ext: "png",
      // adb joins its arguments into one shell line, so the address is quoted for the device's shell.
      open: (url) => run("adb", [...base, "shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", `'${deepLink(url)}'`, ...(app.package ? [app.package] : [])]),
      screenshot: () => run("adb", [...base, "exec-out", "screencap", "-p"]),
    };
  }
  if (app.capture && app.capture !== "ios") throw new UserError('app.capture must be "ios", "android" or "browser".');
  let booted;
  try {
    booted = Object.values(JSON.parse(run("xcrun", ["simctl", "list", "devices", "booted", "-j"])).devices).flat();
  } catch {
    throw new UserError("iOS capture needs a Mac with Xcode. Set app.capture to \"android\" or \"browser\" instead.");
  }
  const device = app.device ? booted.find((d) => d.name === app.device || d.udid === app.device) : booted[0];
  if (!device) throw new UserError(app.device ? `Start the ${app.device} simulator first.` : "Start an iOS simulator first.");
  return {
    name: device.name,
    ext: "jpg",
    open: (url) => run("xcrun", ["simctl", "openurl", device.udid, deepLink(url)]),
    screenshot() {
      const dir = mkdtempSync(join(tmpdir(), "screentrail-"));
      try {
        run("xcrun", ["simctl", "io", device.udid, "screenshot", "--type=jpeg", join(dir, "shot.jpg")]);
        return readFileSync(join(dir, "shot.jpg"));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
