// Finds notices that development tools draw over an app, so that they never end up on the map.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Text recognition that comes with macOS, called through its own script runner. */
const READ = `ObjC.import("Vision"); ObjC.import("Foundation");
function run([file]) {
  const request = $.VNRecognizeTextRequest.alloc.init;
  request.usesLanguageCorrection = false;
  $.VNImageRequestHandler.alloc.initWithURLOptions($.NSURL.fileURLWithPath(file), $({})).performRequestsError($([request]), null);
  return (ObjC.unwrap(request.results) ?? []).map((r) => ObjC.unwrap(ObjC.unwrap(r.topCandidates(1))[0].string)).join("\\n");
}`;

/** The lines of text in a picture, or null where text cannot be read (not a Mac). */
export function readText(image, ext) {
  const dir = mkdtempSync(join(tmpdir(), "screentrail-"));
  try {
    const file = join(dir, `shot.${ext}`);
    writeFileSync(file, image);
    // The first call after a restart loads the model, which can take half a minute.
    return execFileSync("osascript", ["-l", "JavaScript", "-e", READ, file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 90000 }).split("\n");
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Only wording a product would not use itself. `wait`: it goes away without help. */
const NOTICES = [
  { text: /open debugger to view (warnings|errors)/i },
  { text: /^(bundling|downloading( javascript)?( bundle)?)\s*\d+([.,]\d+)?\s*%/i, wait: true },
  { text: /^(no bundle url present|could not connect to (the )?development server|unable to load script)/i },
  { text: /^development servers$/i },
  { text: /^log \d+ of \d+$/i },
  { text: /^open in [“"'].+[”"']\s*\?$/i },
];

export function developerNotice(lines) {
  for (const { text, wait = false } of NOTICES) {
    const line = lines.map((l) => l.trim()).find((l) => text.test(l));
    if (line) return { line, wait };
  }
  return null;
}
