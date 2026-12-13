/**
 * Verificações estáticas sem Foundry: sintaxe de todos os .mjs, JSON válidos,
 * templates referenciados existem e chaves de i18n usadas existem no pt-BR.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const walk = dir => readdirSync(dir).flatMap(f => {
  const p = join(dir, f);
  if (["node_modules", ".git", "packs"].includes(f)) return [];
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(root);
let errors = 0;
const fail = msg => { errors++; console.error("✗", msg); };

for (const f of files.filter(f => f.endsWith(".mjs"))) {
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
  catch (e) { fail(`sintaxe ${relative(root, f)}\n${e.stderr}`); }
}

for (const f of files.filter(f => f.endsWith(".json"))) {
  try { JSON.parse(readFileSync(f, "utf8")); } catch (e) { fail(`JSON ${relative(root, f)}: ${e.message}`); }
}

const system = JSON.parse(readFileSync(join(root, "system.json"), "utf8"));
for (const p of [...system.esmodules, ...system.styles, ...system.languages.map(l => l.path)]) {
  if (!existsSync(join(root, p))) fail(`system.json referencia arquivo inexistente: ${p}`);
}

// Templates referenciados no código/templates
const sources = files.filter(f => /\.(mjs|hbs)$/.test(f) && !f.includes("/scripts/") && !f.includes("/tests/")).map(f => [f, readFileSync(f, "utf8")]);
for (const [f, text] of sources) {
  for (const m of text.matchAll(/systems\/pokemon-mundo-perfeito\/(templates\/[\w\/.-]+\.hbs)/g)) {
    if (!existsSync(join(root, m[1]))) fail(`${relative(root, f)} referencia template inexistente ${m[1]}`);
  }
  for (const m of text.matchAll(/tpl\("([\w\/.-]+\.hbs)"\)/g)) {
    if (!existsSync(join(root, "templates", m[1]))) fail(`${relative(root, f)} referencia template inexistente ${m[1]}`);
  }
}

// Chaves de i18n literais "PMP.x.y" / "TYPES.x.y"
const lang = JSON.parse(readFileSync(join(root, "lang/pt-BR.json"), "utf8"));
const has = key => key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), lang) !== undefined;
const dynamic = /\.$|\$\{/;
const missing = new Set();
for (const [, text] of sources) {
  for (const m of text.matchAll(/["'`]((?:PMP|TYPES)\.[A-Za-z0-9_.]+)["'`]/g)) {
    const key = m[1];
    if (dynamic.test(key)) continue;
    if (!has(key)) missing.add(key);
  }
}
for (const k of missing) fail(`chave i18n ausente: ${k}`);

// Imports nomeados: cada nome importado de um módulo local precisa ser exportado por ele.
import { dirname, resolve } from "node:path";
const exportsCache = new Map();
function exportsOf(file, seen = new Set()) {
  if (exportsCache.has(file)) return exportsCache.get(file);
  if (seen.has(file)) return new Set();
  seen.add(file);
  const text = readFileSync(file, "utf8");
  const names = new Set();
  for (const m of text.matchAll(/export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([\w$]+)/g)) names.add(m[1]);
  for (const m of text.matchAll(/export\s*\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) names.add(name);
    }
  }
  if (/export\s+default/.test(text)) names.add("default");
  for (const m of text.matchAll(/export\s+\*\s+from\s+["']([^"']+)["']/g)) {
    for (const n of exportsOf(resolve(dirname(file), m[1]), seen)) if (n !== "default") names.add(n);
  }
  exportsCache.set(file, names);
  return names;
}
for (const f of files.filter(f => f.endsWith(".mjs") && !f.includes("node_modules"))) {
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(/import\s+([^;'"]*?)\s+from\s+["'](\.[^"']+)["']/g)) {
    const target = resolve(dirname(f), m[2]);
    if (!existsSync(target)) { fail(`${relative(root, f)} importa arquivo inexistente ${m[2]}`); continue; }
    const clause = m[1];
    if (clause.startsWith("*")) continue;
    const exported = exportsOf(target);
    const named = clause.match(/\{([^}]*)\}/)?.[1];
    const def = clause.replace(/\{[^}]*\}/, "").replace(",", "").trim();
    if (def && !exported.has("default")) fail(`${relative(root, f)}: ${m[2]} não tem export default`);
    for (const part of (named ?? "").split(",")) {
      const name = part.trim().split(/\s+as\s+/)[0]?.trim();
      if (name && !exported.has(name)) fail(`${relative(root, f)}: "${name}" não é exportado por ${m[2]}`);
    }
  }
}

if (errors) { console.error(`\n${errors} problema(s).`); process.exit(1); }
console.log(`✓ ${files.filter(f => f.endsWith(".mjs")).length} módulos, JSON, templates e i18n ok.`);
