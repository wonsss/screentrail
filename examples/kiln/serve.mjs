// Serves this folder at http://localhost:4173. Run: node examples/kiln/serve.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css" };
export const serve = (root) => createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  const file = normalize(join(root, pathname === "/" ? "index.html" : decodeURIComponent(pathname)));
  try {
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep) || !TYPES[extname(file)]) throw new Error("not served");
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] }).end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
});
export const server = serve(fileURLToPath(new URL(".", import.meta.url)));
if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(Number(process.env.PORT ?? 4173), "127.0.0.1", () => console.log("http://localhost:" + server.address().port));
