// Finds screens and the links between them in source code. Text matching only: nothing is executed.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, sep } from "node:path";
import { git } from "./map.mjs";

const SKIP = /(^|\/)(node_modules|\.git|\.next[^/]*|\.expo|\.svelte-kit|\.nuxt|\.output|\.turbo|dist|build|out|coverage|ios|android|Pods|vendor|screentrail|storybook-static)\//;
const CODE = /\.(tsx?|jsx?|mjs|vue|svelte|astro|mdx?|html)$/;
const TEST = /(\.(test|spec|stories)\.|(^|\/)(__tests__|__mocks__|e2e)\/)/;

export function listFiles(root) {
  const tracked = git(root, "ls-files", "-co", "--exclude-standard", "-z");
  const all = tracked
    ? tracked.split("\0").filter(Boolean)
    : readdirSync(root, { recursive: true }).map((f) => String(f).split(sep).join("/"));
  return all.filter((f) => !SKIP.test(`/${f}`) && existsSync(join(root, f)));
}

const segment = (s) =>
  s
    .replace(/^\[\[\.\.\.(.+)\]\]$/, "*$1?")
    .replace(/^\[\.\.\.(.+)\]$/, "*$1")
    .replace(/^\[\[(.+)\]\]$/, ":$1?")
    .replace(/^\[(.+?)(=.+)?\]$/, ":$1");
const isGroup = (s) => /^\(.*\)$/.test(s);
const toRoute = (parts) =>
  "/" + parts.filter((s) => s && !isGroup(s) && s !== "index").map(segment).join("/");
const noExt = (f) => f.replace(/\.[^./]+$/, "");

/** Each entry: which files are screens, and what address each one answers. `f` is relative to the package. */
const FRAMEWORKS = [
  {
    name: "Expo Router",
    dep: "expo-router",
    platform: "app",
    route(f) {
      const m = f.match(/^(?:src\/)?app\/(.+)\.(tsx|jsx|ts|js)$/);
      if (!m || m[1].split("/").some((s) => /^[_+]/.test(s)) || /\+api$/.test(m[1])) return null;
      if (/\.(web|ios|android|native)$/.test(m[1])) return null;
      return toRoute(m[1].split("/"));
    },
    layout: (f) => /^(?:src\/)?app\/(.*\/)?_layout\.(tsx|jsx|js)$/.test(f),
  },
  {
    name: "Next.js",
    dep: "next",
    platform: "web",
    route(f) {
      const app = f.match(/^(?:src\/)?app\/(.*?)\/?page\.(tsx|jsx|ts|js|mdx)$/);
      if (app) {
        const parts = app[1].split("/");
        if (parts.some((s) => /^(@|_|\(\.)/.test(s))) return null;
        return toRoute(parts);
      }
      const pages = f.match(/^(?:src\/)?pages\/(.+)\.(tsx|jsx|ts|js|mdx)$/);
      if (!pages || /^(api\/|_)/.test(pages[1]) || pages[1] === "404" || pages[1] === "500") return null;
      return toRoute(pages[1].split("/"));
    },
    layout: (f) => /^(?:src\/)?(app\/(.*\/)?layout|pages\/_app)\.(tsx|jsx|js)$/.test(f),
  },
  {
    name: "SvelteKit",
    dep: "@sveltejs/kit",
    platform: "web",
    route(f) {
      const m = f.match(/^src\/routes\/(.*?)\/?\+page(@.*)?\.svelte$/);
      return m ? toRoute(m[1].split("/")) : null;
    },
    layout: (f) => /^src\/routes\/(.*\/)?\+layout\.svelte$/.test(f),
  },
  {
    name: "Nuxt",
    dep: "nuxt",
    platform: "web",
    route(f) {
      const m = f.match(/^(?:app\/|src\/)?pages\/(.+)\.vue$/);
      return m ? toRoute(m[1].split("/")) : null;
    },
    layout: (f) => /^(?:app\/|src\/)?(layouts\/.+|app)\.vue$/.test(f),
  },
  {
    name: "Astro",
    dep: "astro",
    platform: "web",
    route(f) {
      const m = f.match(/^src\/pages\/(.+)\.(astro|mdx?|html)$/);
      return m && !/(^|\/)_|^404$/.test(m[1]) ? toRoute(m[1].split("/")) : null;
    },
    layout: (f) => /^src\/layouts\/.+\.astro$/.test(f),
  },
  {
    name: "Remix / React Router (file routes)",
    dep: ["@remix-run/react", "@react-router/fs-routes"],
    platform: "web",
    route(f) {
      const m = f.match(/^app\/routes\/([^/]+?)(?:\/route)?\.(tsx|jsx)$/);
      if (!m) return null;
      const parts = m[1]
        .split(".")
        .filter((s) => !s.startsWith("_"))
        .map((s) => s.replace(/_$/, "").replace(/^\((.+)\)$/, "$1"))
        .map((s) => (s === "$" ? "*rest" : s.replace(/^\$/, ":")));
      return "/" + parts.join("/");
    },
    layout: (f) => /^app\/root\.(tsx|jsx)$/.test(f),
  },
];

const deps = (pkg) => ({ ...pkg.dependencies, ...pkg.devDependencies });
const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** A page that only sends people elsewhere has nothing to photograph. */
const onlyRedirects = (text) => /\b(?:redirect|permanentRedirect)\(|<Redirect\b/.test(text) && !/<(?!Redirect\b)[A-Za-z][\w.]*[\s/>]/.test(text.replace(/\w<[^<>()]*>/g, ""));

/** Screens declared in code rather than by file name: React Router, Vue Router, React Navigation. */
function declared(root, files, dependencies) {
  const out = [];
  const router = ["react-router-dom", "react-router", "vue-router"].find((d) => dependencies[d]);
  const native = Object.keys(dependencies).some((d) => d.startsWith("@react-navigation/"));
  if (!router && !native) return out;
  for (const f of files) {
    if (!CODE.test(f) || TEST.test(f)) continue;
    const text = read(join(root, f));
    if (router && /<Route\b|createBrowserRouter|createHashRouter|createRouter|RouteObject|useRoutes/.test(text))
      for (const m of text.matchAll(/\bpath\s*[=:]\s*\{?\s*["'`]([^"'`\s]+)["'`]/g))
        out.push({ platform: "web", route: "/" + m[1].replace(/^\//, "").replace(/\*$/, "*rest"), source: f, framework: router });
    if (native)
      for (const m of text.matchAll(/\.Screen\b[^>]*?\bname\s*=\s*\{?\s*["'`]([^"'`]+)["'`]/gs))
        out.push({ platform: "app", route: m[1], source: f, framework: "React Navigation" });
  }
  return out;
}

const LINK = [
  /\b(?:href|to|pathname|action)\s*[=:]\s*\{?\s*["'`]([^"'`\s]+)["'`]/g,
  /\b(?:push|replace|navigate|redirect|permanentRedirect|goto|navigateTo|prefetch|openURL)\(\s*["'`]([^"'`\s]+)["'`]/g,
];
const IMPORT = /(?:from\s*|import\s*\(?\s*|require\(\s*)["']([^"']+)["']/g;
const ASSET = /["'`(]([^"'`()\s]+\.(?:css|scss|sass|less|json|svg|png|jpe?g|webp|avif|gif))(?=["'`)?#])/g;
const STYLE = /\.(css|scss|sass|less)$/;
/** Files where an app without route files usually loads its global styles. */
const ENTRY = /^(src\/|app\/)?(main|index|App|root|_app|entry\.client)\.(tsx|jsx|ts|js|vue|html)$|^(src\/)?pages\/_app\.(tsx|jsx|js)$/;

function reader(root, files, pkgs = []) {
  const set = new Set(files);
  const cache = new Map();
  const named = pkgs.filter((p) => p.name);
  const basesFor = (from, spec, pkgDir) => {
    const pkg = named.find((p) => spec === p.name || spec.startsWith(p.name + "/"));
    return spec.startsWith(".")
      ? [posix.join(posix.dirname(from), spec)]
      : /^[@~]\//.test(spec)
        ? ["", "src", "app"].map((d) => posix.join(pkgDir, d, spec.slice(2)))
        : spec.startsWith("$lib/")
          ? [posix.join(pkgDir, "src/lib", spec.slice(5))]
          : pkg
            ? ["src", ""].map((d) => posix.join(pkg.dir, d, spec.slice(pkg.name.length + 1)))
            : [];
  };
  const resolveImport = (from, spec, pkgDir) => {
    for (const base of basesFor(from, spec, pkgDir))
      for (const end of ["", ".tsx", ".ts", ".jsx", ".js", ".vue", ".svelte", ".astro", "/index.tsx", "/index.ts", "/index.jsx", "/index.js"]) {
        if (set.has(base + end) && CODE.test(base + end)) return base + end;
        // TypeScript ESM writes "./x.js" for x.ts
        const swapped = base.replace(/\.js$/, "") + end;
        if (end && set.has(swapped)) return swapped;
      }
    return null;
  };
  /** Styles, pictures and text files a file names: imports, url(…), <link href>, and "/logo.svg" in a public folder. */
  const assets = (f, pkgDir) =>
    [...read(join(root, f)).matchAll(ASSET)].flatMap(([, spec]) => {
      const bases = spec.startsWith("/") ? ["public", "static", ""].map((d) => posix.join(pkgDir, d, spec.slice(1))) : [...basesFor(f, spec, pkgDir), posix.join(posix.dirname(f), spec)];
      return bases.find((b) => set.has(b)) ?? [];
    });
  const look = (f, pkgDir) => {
    if (cache.has(f)) return cache.get(f);
    const text = read(join(root, f));
    const links = LINK.flatMap((re) => [...text.matchAll(re)].map((m) => m[1]));
    const tabs = [...text.matchAll(/\b(?:Tabs\.Screen|NativeTabs\.Trigger|TabTrigger|Drawer\.Screen)\b[^>]*?\bname\s*=\s*\{?\s*["'`]([^"'`]+)["'`]/gs)].map((m) => m[1]);
    const imports = [...text.replace(/\b(?:import|export)\s+type\b[^;"']*["'][^"']+["']/g, "").matchAll(IMPORT)].map((m) => resolveImport(f, m[1], pkgDir)).filter(Boolean);
    const info = { links, tabs, imports };
    cache.set(f, info);
    return info;
  };
  return Object.assign(look, { assets });
}

/** "/bills/${bill.id}?tab=1" → "/bills/:x" */
const normalizeLink = (raw) =>
  raw
    .replace(/\$\{[^}]*\}/g, ":x")
    .replace(/\[\.{0,3}[^\]]+\]/g, ":x")
    .split(/[?#]/)[0]
    .replace(/(.)\/$/, "$1");

/** Regular expression for the addresses a route answers. */
export function routePattern(route) {
  const body = route
    .split("/")
    .filter(Boolean)
    .map((s) =>
      /^\*.*\?$/.test(s) ? "(?:/.+)?" : s.startsWith("*") ? "/.+" : /^:.*\?$/.test(s) ? "(?:/[^/]+)?" : s.startsWith(":") ? "/[^/]+" : "/" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return `^${body || "/"}${body ? "/?" : ""}$`;
}
export const isDynamic = (route = "") => /(^|\/)[:*]/.test(route);

/** The most specific screen that answers a link. */
export function matchRoute(link, screens) {
  const hits = screens.filter((s) => s.route === link || (s.route?.startsWith("/") && new RegExp(routePattern(s.route)).test(link)));
  const loose = (r) => r.split("/").filter((x) => /^[:*]/.test(x)).length;
  // "/bills/:x" must not be read as the fixed page "/bills/new"
  return hits.sort((a, b) => loose(a.route) - loose(b.route))[0] ?? null;
}

const words = (s) => s.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const camel = (list) => list.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w[0].toLowerCase() + w.slice(1))).join("");
const asciiWords = (s) => words(s).map((w) => w.replace(/[^A-Za-z0-9]/g, "")).filter(Boolean);
function nameOf(route) {
  if (route === "/") return { slug: "home", title: "Home" };
  route = route.replace(/\.html$/, "");
  const list = asciiWords(route.replace(/\*\w+\??/g, "rest"));
  const last = route.split("/").filter(Boolean);
  const fixed = last.filter((s) => !/^[:*]/.test(s)).at(-1) ?? last[0].slice(1);
  const label = words(fixed).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  return { slug: camel(list) || "screen", title: isDynamic(last.at(-1)) ? `${label} detail` : label };
}

function packages(root, files) {
  return files
    .filter((f) => posix.basename(f) === "package.json")
    .map((f) => {
      let json = {};
      try {
        json = JSON.parse(read(join(root, f)));
      } catch {}
      return { dir: posix.dirname(f) === "." ? "" : posix.dirname(f), name: json.name, deps: deps(json) };
    })
    .sort((a, b) => b.dir.length - a.dir.length);
}
const LAYOUT = /(^|\/)(_?layout|\+layout)\.(tsx|jsx|ts|js|svelte)$/;

/** For each screen file: every file it is built from, through imports, styles, pictures and the layouts around it. */
export function dependencies(root, sources) {
  const files = listFiles(root);
  const pkgs = packages(root, files);
  // Unlike the link scan, this also follows imports into the repository's own packages.
  const info = reader(root, files, pkgs);
  const layouts = files.filter((f) => LAYOUT.test(f));
  const out = new Map();
  for (const source of new Set(sources)) {
    const pkgDir = pkgs.find((p) => !p.dir || source.startsWith(p.dir + "/"))?.dir ?? "";
    const seen = new Set([source, ...layouts.filter((l) => source.startsWith(posix.dirname(l) + "/"))]);
    const home = (f) => pkgs.find((p) => !p.dir || f.startsWith(p.dir + "/"))?.dir ?? pkgDir;
    for (const f of files) if (ENTRY.test(pkgDir ? (f.startsWith(pkgDir + "/") ? f.slice(pkgDir.length + 1) : "") : f)) for (const a of info.assets(f, pkgDir)) if (STYLE.test(a)) seen.add(a);
    for (const f of seen) {
      if (CODE.test(f)) for (const i of info(f, home(f)).imports) seen.add(i);
      if (CODE.test(f) || STYLE.test(f)) for (const a of info.assets(f, home(f))) if (!a.endsWith("package.json")) seen.add(a);
    }
    out.set(source, seen);
  }
  return out;
}

/** Everything the code says about screens: { screens, links, frameworks } */
export function scan(root, only = []) {
  const within = only.map((d) => d.replace(/^\.\//, "").replace(/\/*$/, "/"));
  const files = listFiles(root).filter((f) => !within.length || within.some((d) => f.startsWith(d)));
  const pkgs = packages(root, files);
  const owner = (f) => pkgs.find((p) => !p.dir || f.startsWith(p.dir + "/"));
  const screens = [];
  const layouts = [];
  const frameworks = new Set();
  const redirects = [];
  for (const pkg of pkgs) {
    const own = files.filter((f) => owner(f) === pkg);
    const has = (d) => [d].flat().some((x) => pkg.deps[x]);
    const found = [];
    // An Expo Router package's app/ folder is never a Next.js app, so the first match wins.
    const framework = FRAMEWORKS.find((f) => has(f.dep));
    if (framework)
      for (const f of own) {
        const local = pkg.dir ? f.slice(pkg.dir.length + 1) : f;
        if (TEST.test(local)) continue;
        const route = framework.route(local);
        if (route && /\.[jt]sx?$/.test(f) && onlyRedirects(read(join(root, f)))) redirects.push(f);
        else if (route) found.push({ platform: framework.platform, route, source: f, framework: framework.name });
        else if (framework.layout(local)) layouts.push({ file: f, platform: framework.platform, pkg });
      }
    if (!found.length) found.push(...declared(root, own, pkg.deps));
    for (const s of found) {
      frameworks.add(s.framework);
      screens.push({ ...s, pkg });
    }
  }
  const plain = { dir: "" };
  if (!screens.length)
    for (const f of files.filter((f) => f.endsWith(".html") && !TEST.test(f))) {
      frameworks.add("HTML files");
      screens.push({ platform: "web", route: "/" + f.replace(/(^|\/)index\.html$/, "$1").replace(/(.)\/$/, "$1"), source: f, framework: "HTML files", pkg: plain });
    }

  // One screen per address; two apps in a monorepo may both have "/".
  const taken = new Set();
  const unique = [];
  for (const s of screens.sort((a, b) => a.route.split("/").length - b.route.split("/").length || a.route.localeCompare(b.route))) {
    if (unique.some((u) => u.route === s.route && u.pkg === s.pkg && u.platform === s.platform)) continue;
    const { slug, title } = nameOf(s.route);
    let id = `${s.platform}.${slug}`;
    if (taken.has(id)) id = `${s.platform}.${camel(asciiWords(posix.basename(s.pkg.dir || "app")))}.${slug}`;
    for (let i = 2; taken.has(id); i++) id = id.replace(/\d*$/, String(i));
    taken.add(id);
    unique.push({ ...s, id, title });
  }

  const info = reader(root, files);
  const pageFiles = new Set(unique.map((s) => s.source));
  /** Links in a file and everything it imports, with the file each one was seen in. */
  const gather = (start, pkgDir) => {
    const queue = [start];
    const seen = new Set(queue);
    const out = [];
    for (const f of queue) {
      const { links, tabs, imports } = info(f, pkgDir);
      for (const raw of links) out.push({ raw, file: f });
      for (const t of tabs) out.push({ raw: toRoute([...posix.dirname(f.slice(pkgDir ? pkgDir.length + 1 : 0)).replace(/^(src\/)?app\/?/, "").split("/"), ...t.split("/")]), file: f });
      for (const i of imports)
        if (!seen.has(i) && !pageFiles.has(i) && seen.size < 600) {
          seen.add(i);
          queue.push(i);
        }
    }
    return out;
  };
  const toTarget = (raw, from) => {
    const peers = unique.filter((s) => s.pkg === from.pkg && s.platform === from.platform);
    if (from.framework === "HTML files" && /\.html$|\/$/.test(raw.split(/[?#]/)[0]) && !/^[a-z]+:/i.test(raw)) {
      const path = (raw.startsWith("/") ? raw.split(/[?#]/)[0] : posix.join("/", posix.dirname(from.source), raw.split(/[?#]/)[0])).replace(/\/index\.html$/, "/").replace(/(.)\/$/, "$1");
      return matchRoute(path, peers);
    }
    const link = normalizeLink(raw);
    if (link.startsWith("/") || from.framework === "React Navigation") return matchRoute(link, peers);
    return null;
  };
  const links = [];
  const add = (from, to, evidence) => {
    if (from !== to && !links.some((l) => l.from === from && l.to === to)) links.push({ from, to, evidence });
  };
  const menus = [];
  for (const layout of layouts) {
    const from = { ...layout, framework: "" };
    for (const { raw, file } of gather(layout.file, layout.pkg.dir)) {
      const target = toTarget(raw, from);
      if (!target) continue;
      let menu = menus.find((m) => m.pkg === layout.pkg);
      if (!menu) {
        const home = unique.find((s) => s.pkg === layout.pkg && s.route === "/");
        let id = `${layout.platform}.menu`;
        if (taken.has(id)) id = `${layout.platform}.${camel(asciiWords(posix.basename(layout.pkg.dir || "app")))}.menu`;
        taken.add(id);
        menu = { id, platform: layout.platform, title: "Menu", kind: "menu", source: layout.file, shotOf: home?.id, pkg: layout.pkg };
        menus.push(menu);
        if (home) add(home.id, id, layout.file);
      }
      if (target.id !== menu.shotOf) add(menu.id, target.id, file);
    }
  }
  const inMenu = new Set(links.map((l) => `${l.evidence} ${l.to}`));
  for (const s of unique)
    for (const { raw, file } of gather(s.source, s.pkg.dir)) {
      const target = toTarget(raw, s);
      // The same shared menu file imported by a page is still the menu, not this page's own link.
      if (target && !inMenu.has(`${file} ${target.id}`)) add(s.id, target.id, file);
    }
  const clean = ({ pkg, framework, ...s }) => s;
  return { frameworks: [...frameworks], redirects, screens: [...unique.map(clean), ...menus.map(clean)], links };
}
