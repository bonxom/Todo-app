const fs = require("fs");
const path = require("path");
function candidates(p) {
  const out = [p];
  if (p.endsWith(".js")) {
    out.push(p.slice(0, -3) + ".ts", p.slice(0, -3) + ".tsx");
  }
  if (p.endsWith(".mjs")) {
    out.push(p.slice(0, -4) + ".ts");
  }
  return out;
}
function tryFile(p) {
  for (const c of candidates(p)) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}
function tryDir(p) {
  if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) return null;
  const pkg = path.join(p, "package.json");
  if (fs.existsSync(pkg)) {
    try {
      const main = JSON.parse(fs.readFileSync(pkg, "utf8")).main;
      if (main) {
        const f =
          tryFile(path.resolve(p, main)) || tryDir(path.resolve(p, main));
        if (f) return f;
      }
    } catch {}
  }
  const idx = tryFile(path.join(p, "index"));
  if (idx) return idx;
  return null;
}
exports.interfaceVersion = 2;
exports.resolve = function (source, file) {
  if (source.startsWith(".") || source.startsWith("/")) {
    const base = path.resolve(path.dirname(file), source);
    const found = tryFile(base) || tryDir(base);
    if (found) return { found: true, path: found };
  }
  return { found: false };
};
