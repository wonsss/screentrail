// screens.json + shots/ → one HTML page. To share it, `share: "inline"` puts the pictures inside the file and "copy" beside it.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { UserError, depths, imageSize, shotFile, startOf, validate } from "./map.mjs";
import { loadState } from "./records.mjs";

const TEMPLATE = fileURLToPath(new URL("../viewer.html", import.meta.url));

export function build(p, map, { share = null, without = [], file = join(p.dir, "index.html") } = {}) {
  const problems = validate(map);
  if (problems.length) throw new UserError(`screens.json has problems:\n  ${problems.join("\n  ")}`);
  const state = loadState(p);
  // A button further down has its own picture, noted in the record of its screen.
  const namesOn = (name) => state[name]?.names ?? state[name.split("--")[0]]?.more?.[name];
  const pictures = {};
  const unknown = without.filter((id) => !map.screens.some((s) => s.id === id));
  if (unknown.length) throw new UserError(`Not on the map: ${unknown.join(", ")}`);
  if (share === "copy") {
    // This folder is emptied of old pictures, so it has to be new or one made here before.
    const inside = readdirSync(dirname(file));
    if (inside.length && !inside.includes(".screentrail-export")) throw new UserError(`${dirname(file)} already has other files in it. Choose a new folder.`);
    writeFileSync(join(dirname(file), ".screentrail-export"), "");
    rmSync(join(dirname(file), "shots"), { recursive: true, force: true });
    mkdirSync(join(dirname(file), "shots"), { recursive: true });
    writeFileSync(join(dirname(file), ".gitignore"), "*\n");
  }
  const picture = (name) => {
    // A screen's extra pictures are called <id>--<target>.
    const found = !without.includes(name.split("--")[0]) && shotFile(p, name);
    if (!found) return null;
    if (!pictures[name]) {
      const path = join(p.shots, found);
      const size = imageSize(path) ?? [1280, 800];
      if (share === "copy") copyFileSync(path, join(dirname(file), "shots", found));
      const src = share === "inline" ? `data:image/${found.endsWith("png") ? "png" : "jpeg"};base64,${readFileSync(path).toString("base64")}` : `shots/${encodeURIComponent(found)}`;
      pictures[name] = { src, ratio: Math.round((size[0] / size[1]) * 10000) / 10000, names: namesOn(name) };
    }
    return name;
  };
  const start = { web: startOf(map, "web"), app: startOf(map, "app") };
  const depth = new Map([...depths(map, start.web), ...depths(map, start.app)]);
  const deepest = Math.max(0, ...depth.values());
  const order = [...depth.keys()];
  const screens = map.screens
    .map((s) => ({
      id: s.id,
      platform: s.platform,
      title: s.title,
      note: s.note,
      kind: s.kind,
      webview: s.webview,
      shotOf: s.shotOf,
      url: state[s.id]?.url ?? s.url ?? s.route,
      at: state[s.id]?.at?.slice(0, 10),
      // A shared map is for people outside the repo, so it leaves file paths out.
      source: share ? undefined : s.source,
      shot: picture(s.shotOf ?? s.id),
      col: s.col ?? (s.kind === "entry" ? -1 : (depth.get(s.id) ?? deepest + 1)),
    }))
    .sort((a, b) => a.col - b.col || (order.indexOf(a.id) + 1 || 1e6) - (order.indexOf(b.id) + 1 || 1e6));
  const links = map.links.map((l) => {
    const from = map.screens.find((s) => s.id === l.from);
    const seen = state[from.shotOf ?? l.from]?.hotspots?.[`${l.from}>${l.to}`];
    const spot = l.hotspot ? { rect: l.hotspot, shot: l.hotspotShot } : seen;
    return {
      from: l.from,
      to: l.to,
      via: l.via ?? "",
      evidence: share ? undefined : l.evidence,
      hotspot: spot ? { rect: spot.rect, shot: spot.shot ? picture(spot.shot) : null } : null,
    };
  });
  // Simulator pictures come without names, but the buttons on the map are known.
  for (const l of links) {
    const name = l.hotspot && (l.hotspot.shot ?? screens.find((s) => s.id === l.from).shot);
    if (name && !namesOn(name)) (pictures[name].names ??= []).push([`button ${l.via || map.screens.find((s) => s.id === l.to).title}`, l.hotspot.rect]);
  }
  const data = { title: map.title ?? "Screen map", lang: map.lang ?? "en", start, screens, links, pictures };
  const html = readFileSync(TEMPLATE, "utf8").replace("__DATA__", () => JSON.stringify(data).replace(/</g, "\\u003c"));
  writeFileSync(file, html);
  return { file, bytes: Buffer.byteLength(html), screens: screens.filter((s) => !s.kind).length, pictures: screens.filter((s) => !s.kind && s.shot).length, links: links.length, buttons: links.filter((l) => l.hotspot).length };
}
