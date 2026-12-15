// Drives an installed Chrome, Edge, Brave or Chromium over a pipe. No packages, no open port.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { homedir, platform } from "node:os";
import { delimiter, join } from "node:path";
import { UserError } from "./map.mjs";

const pf = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean);
const CANDIDATES = {
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  ],
  win32: pf.flatMap((d) => [join(d, "Google/Chrome/Application/chrome.exe"), join(d, "Microsoft/Edge/Application/msedge.exe")]),
};
const ON_PATH = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"];

export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const found =
    (CANDIDATES[platform()] ?? []).find((f) => existsSync(f)) ??
    ON_PATH.flatMap((n) => (process.env.PATH ?? "").split(delimiter).map((d) => join(d, n))).find((f) => existsSync(f));
  if (!found) throw new UserError("No Chrome, Edge or Chromium found. Install one, or set CHROME_PATH to its program file.");
  return found;
}

/** A separate browser profile per project, outside the repo, so sign-ins never land in git. */
export function profileDir(root) {
  const key = createHash("sha256").update(root).digest("hex").slice(0, 16);
  return join(process.env.SCREENTRAIL_CACHE ?? join(homedir(), ".cache", "screentrail"), key);
}

const FLAGS = ["--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-sync", "--hide-scrollbars"];

/** Opens a visible window so the user can sign in. Resolves when they close it. */
export function openForLogin(root, url) {
  const dir = profileDir(root);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return new Promise((done, fail) => {
    const child = spawn(findChrome(), [`--user-data-dir=${dir}`, ...FLAGS.slice(0, 2), "--new-window", url], { stdio: "ignore" });
    child.on("error", fail);
    child.on("exit", done);
  });
}

export async function launch(root) {
  const dir = profileDir(root);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const extra = process.env.CI ? ["--no-sandbox"] : [];
  const child = spawn(findChrome(), ["--headless=new", "--remote-debugging-pipe", `--user-data-dir=${dir}`, ...FLAGS, ...extra, "about:blank"], {
    stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
  });
  const waiting = new Map();
  const listeners = new Set();
  let next = 1;
  let buffer = Buffer.alloc(0);
  let closed = null;
  const stop = (why) => {
    closed ??= new Error(why);
    for (const { fail } of waiting.values()) fail(closed);
    waiting.clear();
  };
  child.on("error", (e) => stop(`Chrome did not start: ${e.message}`));
  child.on("exit", () => stop("Chrome closed. If a sign-in window from `login` is still open, close it and try again."));
  child.stdio[3].on("error", () => {});
  child.stdio[4].on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (let end; (end = buffer.indexOf(0)) >= 0; buffer = buffer.subarray(end + 1)) {
      const message = JSON.parse(buffer.subarray(0, end).toString());
      const call = waiting.get(message.id);
      if (call) {
        waiting.delete(message.id);
        if (message.error) call.fail(new Error(message.error.message));
        else call.done(message.result);
      } else for (const l of [...listeners]) l(message);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((done, fail) => {
      if (closed) return fail(closed);
      const id = next++;
      const timer = setTimeout(() => {
        waiting.delete(id);
        fail(new Error(`${method} took too long`));
      }, 60000);
      waiting.set(id, {
        done: (v) => (clearTimeout(timer), done(v)),
        fail: (e) => (clearTimeout(timer), fail(e)),
      });
      child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  const close = async () => {
    await send("Browser.close").catch(() => {});
    if (child.exitCode === null) await Promise.race([new Promise((r) => child.once("exit", r)), new Promise((r) => setTimeout(r, 3000).unref())]);
    if (child.exitCode === null) child.kill("SIGKILL");
  };

  async function newPage({ viewport, scale = 1, mobile = false, colorScheme = "light", block = [] }) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    await call("Page.enable");
    await call("Network.enable");
    if (block.length) await call("Network.setBlockedURLs", { urls: block });
    await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: colorScheme }] });
    const resize = ([width, height]) => call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile });
    await resize(viewport);
    return {
      resize,
      async goto(url, timeout = 45000) {
        let status = null;
        let off;
        const loaded = new Promise((done) => {
          const listener = (m) => {
            if (m.sessionId !== sessionId) return;
            if (m.method === "Network.responseReceived" && m.params.type === "Document" && !m.params.response.url.startsWith("about:")) status ??= m.params.response.status;
            if (m.method === "Page.loadEventFired") done(true);
          };
          listeners.add(listener);
          off = () => listeners.delete(listener);
        });
        try {
          const result = await call("Page.navigate", { url });
          if (result.errorText) throw new Error(`${result.errorText} at ${url}`);
          // A page that never finishes loading (an open stream, say) is still worth capturing.
          await Promise.race([loaded, new Promise((r) => setTimeout(r, timeout).unref())]);
        } finally {
          off();
        }
        return status;
      },
      async run(fn, ...args) {
        const { result, exceptionDetails } = await call("Runtime.evaluate", {
          expression: `(${fn})(...${JSON.stringify(args)})`,
          awaitPromise: true,
          returnByValue: true,
        });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split("\n")[0] ?? exceptionDetails.text);
        return result.value;
      },
      async screenshot(clip) {
        const { data } = await call("Page.captureScreenshot", { format: "jpeg", quality: 80, ...(clip && { clip: { ...clip, scale: 2 } }) });
        return Buffer.from(data, "base64");
      },
    };
  }
  return { newPage, close };
}
