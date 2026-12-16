#!/usr/bin/env node
/**
 * Varredura (fora do pacote): lista Passivas, Moves, itens segurados e Talentos dos compêndios cujo
 * identificador não aparece em nenhum lugar do código (src/), nem na forma com hífen, nem com espaço.
 * Moves cobertos só pelos dados (efeitos/estágios/condições estruturados) não entram na lista.
 *
 *   node tools/sweep-combat.mjs            resumo por categoria
 *   node tools/sweep-combat.mjs --list     lista completa
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const walk = dir => readdirSync(dir).flatMap(f => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith(".mjs") ? [p] : [];
});
const code = walk(join(ROOT, "src")).map(f => readFileSync(f, "utf8")).join("\n").toLowerCase();

const COMBAT = /\b(ataque|dano|teste de resist|vantagem|desvantagem|\bca\b|estágio|condi[cç][aã]o|turno|rodada|rea[cç][aã]o|cura|pv)\b/i;
const strip = html => String(html ?? "").replace(/<[^>]+>/g, " ");

function sweep(pack, { filter = () => true } = {}) {
  const dir = join(ROOT, "packs-src", pack);
  const out = [];
  for (const f of readdirSync(dir).filter(x => x.endsWith(".json"))) {
    const d = JSON.parse(readFileSync(join(dir, f), "utf8"));
    if (!filter(d)) continue;
    const id = String(d.system?.identifier || d.name || "").toLowerCase();
    if (!id) continue;
    const forms = new Set([id, id.replace(/-/g, " "), id.replace(/ /g, "-"), String(d.name).toLowerCase()]);
    const desc = strip(d.system?.description);
    if (!COMBAT.test(desc)) continue;
    if ([...forms].some(k => code.includes(`"${k}"`) || code.includes(`'${k}'`) || code.includes(`${k}:`))) continue;
    out.push(d.name);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

const structured = d => {
  const e = d.system?.effects ?? {};
  return !((e.conditions?.length ?? 0) || (e.stages?.length ?? 0) || Object.keys(d.system?.damage?.tiers ?? {}).length);
};
const report = {
  "Passivas": sweep("abilities"),
  "Moves (sem dano nem efeito estruturado)": sweep("moves", { filter: structured }),
  "Itens segurados": sweep("items", { filter: d => /segur|hold/i.test(JSON.stringify(d.system?.category ?? d.system?.kind ?? "")) || /segura/i.test(strip(d.system?.description)) }),
  "Talentos": sweep("feats")
};
const list = process.argv.includes("--list");
let total = 0;
for (const [k, v] of Object.entries(report)) {
  total += v.length;
  console.log(`${k}: ${v.length}`);
  if (list) for (const n of v) console.log(`  - ${n}`);
}
console.log(`Total sem referência no código: ${total}`);
