import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { isDynamic, matchRoute, routePattern, scan } from "../skills/screentrail/scripts/lib/routes.mjs";

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "screentrail-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), typeof text === "string" ? text : JSON.stringify(text));
  }
  return root;
}
const pkg = (...names) => ({ dependencies: Object.fromEntries(names.map((n) => [n, "1"])) });
const routes = (found) => found.screens.filter((s) => !s.kind).map((s) => s.route).sort();
const pairs = (found) => found.links.map((l) => `${l.from}>${l.to}`).sort();

test("Next.js app router: groups, dynamic segments, ignored files", () => {
  const found = scan(
    repo({
      "package.json": pkg("next"),
      "app/page.tsx": "",
      "app/(shop)/items/page.tsx": "",
      "app/(shop)/items/[id]/page.tsx": "",
      "app/docs/[...slug]/page.tsx": "",
      "app/help/[[...slug]]/page.tsx": "",
      "app/@modal/page.tsx": "",
      "app/items/(.)photo/page.tsx": "",
      "app/api/route.ts": "",
      "app/items/page.test.tsx": "",
      "node_modules/x/app/nope/page.tsx": "",
    }),
  );
  assert.deepEqual(routes(found), ["/", "/docs/*slug", "/help/*slug?", "/items", "/items/:id"]);
});

test("pages that only redirect are left out", () => {
  const found = scan(
    repo({
      "package.json": pkg("next"),
      "app/page.tsx": 'export default async function P({ params }: Props<"/">): Promise<never> { redirect(`/en/${await params}`); }',
      "app/en/page.tsx": "export default function P() { if (!user) redirect('/login'); return <main>Hi</main>; }",
      "app/login/page.tsx": "export default function P() { return <Form/>; }",
    }),
  );
  assert.deepEqual(routes(found), ["/en", "/login"]);
  assert.deepEqual(found.redirects, ["app/page.tsx"]);
});

test("Next.js pages router", () => {
  const found = scan(repo({ "package.json": pkg("next"), "pages/index.js": "", "pages/_app.js": "", "pages/api/a.js": "", "pages/blog/[slug].js": "", "pages/404.js": "" }));
  assert.deepEqual(routes(found), ["/", "/blog/:slug"]);
});

test("links are followed through imports, and a layout becomes one menu", () => {
  const found = scan(
    repo({
      "package.json": pkg("next"),
      "app/layout.tsx": 'import { Nav } from "@/components/nav"',
      "components/nav.tsx": '<Link href="/items">Items</Link>',
      "app/page.tsx": 'import Card from "../components/card"; import { Nav } from "@/components/nav"',
      "components/card.tsx": "<Link href={`/items/${item.id}?from=home`}>",
      "app/items/page.tsx": 'router.push("/items/new")',
      "app/items/new/page.tsx": '<main />; redirect("https://example.com/items")',
      "app/items/[id]/page.tsx": "",
    }),
  );
  assert.deepEqual(pairs(found), ["web.home>web.itemsId", "web.home>web.menu", "web.items>web.itemsNew", "web.menu>web.items"]);
  assert.equal(found.links.find((l) => l.to === "web.itemsId").evidence, "components/card.tsx");
});

test("Expo Router: tabs become a menu", () => {
  const found = scan(
    repo({
      "package.json": pkg("expo-router"),
      "app/_layout.tsx": "",
      "app/(tabs)/_layout.tsx": '<Tabs><Tabs.Screen name="index" /><Tabs.Screen name="search" options={{}} /></Tabs>',
      "app/(tabs)/index.tsx": 'router.push({ pathname: "/item/[id]", params: { id } })',
      "app/(tabs)/search.tsx": "",
      "app/item/[id].tsx": "",
      "app/+not-found.tsx": "",
      "app/hello+api.ts": "",
    }),
  );
  assert.deepEqual(routes(found), ["/", "/item/:id", "/search"]);
  assert.ok(found.screens.every((s) => s.platform === "app"));
  assert.deepEqual(pairs(found), ["app.home>app.itemId", "app.home>app.menu", "app.menu>app.search"]);
});

test("other file-based frameworks", () => {
  const cases = [
    ["@sveltejs/kit", { "src/routes/+page.svelte": "", "src/routes/(a)/b/[c]/+page.svelte": "", "src/routes/b/+server.ts": "" }, ["/", "/b/:c"]],
    ["nuxt", { "pages/index.vue": "", "pages/a/[id].vue": "" }, ["/", "/a/:id"]],
    ["astro", { "src/pages/index.astro": "", "src/pages/a/[...b].astro": "", "src/pages/_x.astro": "" }, ["/", "/a/*b"]],
    ["@remix-run/react", { "app/routes/_index.tsx": "", "app/routes/_shell.a.$id.tsx": "", "app/routes/b_.c/route.tsx": "" }, ["/", "/a/:id", "/b/c"]],
  ];
  for (const [dep, files, want] of cases) assert.deepEqual(routes(scan(repo({ "package.json": pkg(dep), ...files }))), want, dep);
});

test("routers declared in code", () => {
  const web = scan(repo({ "package.json": pkg("react-router-dom"), "src/App.tsx": '<Route path="/" /><Route path="/team/:id" />' }));
  assert.deepEqual(routes(web), ["/", "/team/:id"]);
  const app = scan(repo({ "package.json": pkg("@react-navigation/native"), "src/nav.tsx": '<Stack.Screen\n name="Profile"\n component={Profile} />' }));
  assert.deepEqual(routes(app), ["Profile"]);
});

test("plain HTML, relative and absolute links", () => {
  const found = scan(repo({ "index.html": '<a href="/a/b.html">', "a/b.html": '<a href="../index.html"><a href="c.html#x"><a href="https://x.com/index.html">', "a/c.html": "" }));
  assert.deepEqual(pairs(found), ["web.aB>web.aC", "web.aB>web.home", "web.home>web.aB"]);
});

test("a monorepo keeps apps apart, and --only narrows it", () => {
  const root = repo({
    "package.json": {},
    "apps/shop/package.json": pkg("next"),
    "apps/shop/app/page.tsx": 'href="/cart"',
    "apps/shop/app/cart/page.tsx": "",
    "apps/admin/package.json": pkg("next"),
    "apps/admin/app/page.tsx": 'href="/cart"',
  });
  const found = scan(root);
  assert.equal(new Set(found.screens.map((s) => s.id)).size, 3);
  assert.equal(found.links.length, 1);
  assert.deepEqual(routes(scan(root, ["apps/admin"])), ["/"]);
});

test("route matching prefers the fixed page", () => {
  const screens = [{ id: "any", route: "/a/:id" }, { id: "new", route: "/a/new" }];
  assert.equal(matchRoute("/a/new", screens).id, "new");
  assert.equal(matchRoute("/a/:x", screens).id, "any");
  assert.equal(matchRoute("/b", screens), null);
  assert.ok(new RegExp(routePattern("/help/*slug?")).test("/help"));
  assert.ok(!new RegExp(routePattern("/a.b")).test("/aXb"));
  assert.ok(new RegExp(routePattern("/")).test("/") && !new RegExp(routePattern("/")).test("/a"));
  assert.ok(isDynamic("/a/:id") && !isDynamic("/a") && !isDynamic(undefined));
});
