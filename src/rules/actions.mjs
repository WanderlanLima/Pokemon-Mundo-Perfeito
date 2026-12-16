/**
 * Ações compartilhadas (Livro de Regras, p. 47): regras puras.
 */

/** Tipos de ação compartilhada: padrão, bônus e reação. */
export const KINDS = Object.freeze(["std", "bonus", "reaction"]);

/**
 * Ações com que um Move/item pode ser usado, pelo texto de ativação ("1 ação", "1 ação / reação",
 * "1 ação bônus") ou, sem texto, pelo tipo. Moves de prioridade: "A partir do nível 10, você também
 * pode utilizar este Move como uma ação bônus".
 * @param {{type?:string, text?:string, description?:string, level?:number}} o
 * @returns {string[]} subconjunto de KINDS, na ordem std, bonus, reaction
 */
export function actionOptions({ type = "", text = "", description = "", level = 1 } = {}) {
  const out = new Set();
  const t = String(text ?? "").toLowerCase()
    .replace(/a[çc][ãa]o\s+b[ôo]nus/g, " §b ")
    .replace(/rea[çc][ãa]o/g, " §r ")
    .replace(/a[çc][ãa]o\s+(?:padr[ãa]o|completa)/g, " ação ");
  if (t.trim()) {
    if (t.includes("§b")) out.add("bonus");
    if (t.includes("§r")) out.add("reaction");
    if (/a[çc][ãa]o/.test(t)) out.add("std");
  } else {
    const map = { action: "std", bonus: "bonus", reaction: "reaction" };
    if (map[type]) out.add(map[type]);
  }
  const plain = String(description ?? "").replace(/<[^>]+>/g, " ");
  const m = plain.match(/A partir do n[íi]vel\s+(\d+),\s*voc[êe] tamb[ée]m pode utilizar este Move como uma a[çc][ãa]o b[ôo]nus/i);
  if (m && level >= Number(m[1]) && out.size) out.add("bonus");
  return KINDS.filter(k => out.has(k));
}

/** "1 ação + ação bônus": o Move gasta as duas. */
export function needsBoth(text = "") {
  return /a[çc][ãa]o\s*\+\s*a[çc][ãa]o\s+b[ôo]nus/i.test(String(text ?? ""));
}
