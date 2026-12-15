// Says whether a new picture of a screen looks different from the last one.
/** Runs inside a blank page: the squares that differ between two pictures, as [x, y, width, height] from 0 to 1. Null when their sizes differ. */
async function squaresInPage(before, after) {
  const pixels = async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.naturalWidth, height: image.naturalHeight });
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  };
  const [a, b] = [await pixels(before), await pixels(after)];
  if (a.width !== b.width || a.height !== b.height) return null;
  const side = Math.max(8, Math.round(a.width / 80)), columns = Math.ceil(a.width / side), rows = Math.ceil(a.height / side);
  const sum = new Float64Array(columns * rows);
  for (let y = 0, i = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++, i += 4)
      sum[Math.floor(y / side) * columns + Math.floor(x / side)] += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
  const out = [];
  // Compression noise stays under this; a letter that changed does not.
  sum.forEach((total, i) => total / (side * side * 3) > 2 && out.push([((i % columns) * side) / a.width, (Math.floor(i / columns) * side) / a.height, side / a.width, side / a.height]));
  return out;
}

const holds = ([x, y, w, h], [px, py], room = 0) => px >= x - room && px <= x + w + room && py >= y - room && py <= y + h + room;
const middle = ([x, y, w, h]) => [x + w / 2, y + h / 2];
const near = (a, b) => Math.abs(a - b) < 0.006;

/**
 * "same", "words" (the layout stands, only the text in it is different) or "changed".
 * In doubt it answers "changed": looking once too often is better than missing a change.
 */
export function judge(squares, before = [], after = [], ignore = []) {
  if (!squares) return { look: "changed", where: ["the size of the picture"] };
  const left = squares.filter((s) => !ignore.some((r) => holds(r, middle(s))));
  if (!left.length) return { look: "same", where: [] };
  const kind = ([name]) => name.split(" ")[0];
  // The same kind of element in the same place, with other words in it. Width may follow the words.
  const reworded = after.flatMap(([name, rect]) => {
    const twin = before.find(([n, r]) => kind([n]) === kind([name]) && near(r[0], rect[0]) && near(r[1], rect[1]) && near(r[3], rect[3]));
    return twin && twin[0] !== name ? [[name, [rect[0], rect[1], Math.max(rect[2], twin[1][2]), rect[3]]]] : [];
  });
  const inside = (a, b) => a !== b && holds(b, [a[0], a[1]], 0.001) && holds(b, [a[0] + a[2], a[1] + a[3]], 0.001) && a[2] * a[3] < b[2] * b[3];
  // A card whose title changed must not hide a new card colour, so only the innermost elements count.
  const all = after.map(([, r]) => r);
  const words = reworded.filter(([, r]) => !all.some((other) => inside(other, r)));
  const looks = left.filter((s) => !words.some(([, r]) => holds(r, middle(s), s[2])));
  if (!looks.length) return { look: "words", where: words.filter(([, r]) => left.some((s) => holds(r, middle(s), s[2]))).map(([name]) => name).slice(0, 3) };
  const named = [...after].reverse();
  const where = [...new Set(looks.map((s) => named.find(([, r]) => holds(r, middle(s)))?.[0] ?? "an area without a name"))];
  return { look: "changed", where: where.slice(0, 3) };
}

const dataUrl = ({ image, ext }) => `data:image/${ext === "png" ? "png" : "jpeg"};base64,${image.toString("base64")}`;

/** `before` and `after` are { image, ext, names }. `page` is any open browser page. */
export async function compare(page, before, after, ignore) {
  if (before.image.equals(after.image)) return { look: "same", where: [] };
  return judge(await page.run(squaresInPage, dataUrl(before), dataUrl(after)), before.names, after.names, ignore);
}
