/**
 * Remédios (Livro de Regras, "Restauradores e Medicamentos Básicos"): lê o efeito do texto do item.
 * Ex.: "Restaura 2d4+2 PV", "Revive um Pokémon desmaiado e cura 4d12+10 PV", "Cura … "Queimado"".
 */

const STATUS_WORDS = Object.freeze({
  envenenado: ["poisoned", "badlyPoisoned"],
  "gravemente envenenado": ["badlyPoisoned"],
  queimado: ["burned"],
  congelado: ["frozen"],
  paralisado: ["paralyzed"],
  sonolento: ["drowsy"],
  dormindo: ["asleep"]
});

/**
 * @param {string} text descrição sem HTML
 * @returns {{heal: string|null, revive: boolean, cures: string[]|"all", tempHP: number, pp: number, ppAll: boolean}|null}
 */
export function parseMedicine(text = "") {
  const t = String(text).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const out = { heal: null, revive: false, cures: [], tempHP: 0, pp: 0, ppAll: false };
  const heal = t.match(/(?:Restaura|cura)\s+(\d+(?:d\d+)?(?:\s*\+\s*\d+)?)\s*PV/i);
  if (heal) out.heal = heal[1].replace(/\s+/g, "");
  if (/Revive um Pokémon desmaiado/i.test(t)) out.revive = true;
  if (/todas as condições de status/i.test(t)) out.cures = "all";
  else {
    const quoted = [...t.matchAll(/["“”]([^"“”]+)["“”]/g)].map(m => m[1].toLowerCase().trim());
    const set = new Set();
    for (const q of quoted) for (const s of STATUS_WORDS[q] ?? []) set.add(s);
    out.cures = [...set];
  }
  const temp = t.match(/Concede\s+(\d+)\s+PV tempor/i);
  if (temp) out.tempHP = Number(temp[1]);
  const pp = t.match(/Restaura\s+(\d+)\s+PP/i);
  if (pp) {
    out.pp = Number(pp[1]);
    out.ppAll = /todos os Moves/i.test(t);
  }
  const useful = out.heal || out.revive || out.cures === "all" || out.cures.length || out.tempHP || out.pp;
  return useful ? out : null;
}

/** Rola a cura duas vezes e fica com a maior (Espírito de Cura) somando +Nd6 (Pontos Táticos). */
export function healFormula(heal, { tacticalPoints = 0 } = {}) {
  if (!heal) return null;
  return tacticalPoints > 0 ? `${heal} + ${tacticalPoints}d6` : heal;
}
