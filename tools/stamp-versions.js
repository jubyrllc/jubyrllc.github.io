#!/usr/bin/env node
/* ============================================================
   stamp-versions.js: every ?v= on a page's own .js/.css is a hash of
   that file's bytes, set automatically on every commit (Ruby,
   2026-12-03: "Auto version tags").

   Why: the ?v= is what makes browsers and the margolis.events CDN fetch
   a changed file. Bumped by hand across up to 24 pages it went wrong:
   two changes claimed the same number, and a page kept an old file.
   Now the number IS the file: change the file and every page that loads
   it gets a new ?v= in the same commit; leave it alone and the URL stays
   put, so nothing is re-downloaded for nothing.

   Same stamp as app-library's tools/build-nav.js fileStamp():
   sha1(file bytes), first 8 hex. So the two never fight.

   Runs from .githooks/pre-commit (core.hooksPath = .githooks). It works
   on the STAGED copies only: what gets committed is stamped, and a page
   somebody else is still editing is never swept into your commit. The
   working copy of a page is updated too, but only when it matches what
   is staged.

   Only .js and .css on this site, by relative or /root path. Left alone:
   other sites' URLs (https://...), images and icons (build-nav stamps
   those its own way), and any ref without a ?v= (nothing is added).

       node tools/stamp-versions.js           # stamp the index (the hook)
       node tools/stamp-versions.js --check   # list what is stale, change nothing
   ============================================================ */
const { execFileSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const CHECK = process.argv.includes("--check");
const git = (args, input) => execFileSync("git", args, { input, maxBuffer: 1 << 28 });
const ROOT = git(["rev-parse", "--show-toplevel"]).toString().trim();
process.chdir(ROOT);

/* path -> {mode, sha} for everything staged. */
const index = new Map();
for (const rec of git(["ls-files", "-s", "-z"]).toString().split("\0")) {
  const m = /^(\d+) ([0-9a-f]+) (\d)\t(.+)$/.exec(rec);
  if (m && m[3] === "0") index.set(m[4], { mode: m[1], sha: m[2] });
}

/* Read many blobs in one git call. */
function readBlobs(shas) {
  const uniq = [...new Set(shas)];
  const out = new Map();
  if (!uniq.length) return out;
  const buf = git(["cat-file", "--batch"], uniq.join("\n") + "\n");
  let at = 0;
  for (const sha of uniq) {
    const nl = buf.indexOf(10, at);
    const head = buf.slice(at, nl).toString().split(" ");
    const size = parseInt(head[2], 10);
    out.set(sha, buf.slice(nl + 1, nl + 1 + size));
    at = nl + 1 + size + 1;
  }
  return out;
}

const pages = [...index.keys()].filter(p => p.endsWith(".html"));
const assets = [...index.keys()].filter(p => /\.(js|css)$/.test(p));
const blobs = readBlobs([...pages, ...assets].map(p => index.get(p).sha));
const stamp = new Map(assets.map(p => [p, crypto.createHash("sha1").update(blobs.get(index.get(p).sha)).digest("hex").slice(0, 8)]));

const REF = /((?:src|href)=")([^"?#]+\.(?:js|css))\?v=([^"#&]*)(")/g;
const changed = [];
for (const page of pages) {
  const ent = index.get(page);
  const before = blobs.get(ent.sha).toString("utf8");
  const dir = path.posix.dirname(page);
  const after = before.replace(REF, (all, a, ref, v, b) => {
    if (/^(?:[a-z]+:|\/\/)/i.test(ref)) return all;
    const rel = ref.startsWith("/") ? ref.slice(1) : path.posix.normalize(path.posix.join(dir, ref));
    const s = stamp.get(rel);
    return s && s !== v ? a + ref + "?v=" + s + b : all;
  });
  if (after === before) continue;
  changed.push(page);
  if (CHECK) continue;
  const sha = git(["hash-object", "-w", "--stdin"], after).toString().trim();
  git(["update-index", "--cacheinfo", `${ent.mode},${sha},${page}`]);
  /* The working copy follows only when nobody has unstaged edits in it. */
  try {
    if (fs.readFileSync(page, "utf8") === before) fs.writeFileSync(page, after);
  } catch (e) { /* deleted in the working tree: the index is what counts */ }
}

if (changed.length) {
  console.log((CHECK ? "stale ?v= in " : "stamped ?v= in ") + changed.length + " page(s): " + changed.slice(0, 12).join(", ") + (changed.length > 12 ? ", ..." : ""));
}
process.exit(CHECK && changed.length ? 1 : 0);
