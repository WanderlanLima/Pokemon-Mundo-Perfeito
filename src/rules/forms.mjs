/**
 * Formas e tipos que mudam em batalha pelas Passivas (texto do livro):
 *  - Zen Mode (Darmanitan): abaixo de 50% dos PV → Fogo/Psíquico (Galar: Gelo/Fogo), +4 CA, FOR ↔ SAB.
 *  - Shields Down (Minior): abaixo de 50% → Forma Núcleo (+6 DES, −4 CA) até um descanso curto.
 *  - Schooling (Wishiwashi, nível 5+): começa o turno acima de 25% → School Form (+5 CA, +7 FOR/DES/CON;
 *    a CON extra não muda os PV); abaixo de 25% volta a Solo e só pode de novo após um descanso curto.
 *  - Ice Face (Eiscue): o primeiro golpe corpo a corpo não causa dano → Noice Face (−2 CA, −4 FOR, +7 DES);
 *    volta a Ice Face quando começa granizo/neve; desfeita no fim da batalha.
 *  - Stance Change (Aegislash): King's Shield → Forma Escudo (CA = maior entre CA e DES);
 *    Move de dano → Forma Lâmina (DES = maior entre DES e CA).
 *  - Forecast (Castform): Água na chuva, Fogo no sol, Gelo na neve/granizo, senão Normal.
 *  - Mimicry: tipo do terreno (Electric → Elétrico, Grassy → Grama, Misty → Fada, Psychic → Psíquico).
 *  - Protean/Libero: antes de usar um Move, vira do tipo dele (uma vez por entrada em campo).
 *  - Color Change: atingido por Move de dano de outro tipo, vira desse tipo.
 *  - Hunger Switch (Morpeko): alterna no fim do turno; no Hangry Mode, Aura Wheel é Sombrio.
 */
import { weatherGroup } from "./abilities.mjs";

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/**
 * Modificadores de cada forma, sobre a forma padrão (texto da Passiva; Herói tirado das fichas de Palafin).
 * `species`: fichas que já são essa forma (criadas direto nela) — nelas o modificador não se soma.
 */
export const FORMS = Object.freeze({
  zen: { ac: 4, swap: ["str", "wis"], species: ["darmanitan-modo-zen", "darmanitan-de-galar-modo-zen"] },
  core: { ac: -4, abilities: { dex: 6 }, species: ["minior-forma-nucleo"] },
  school: { ac: 5, abilities: { str: 7, dex: 7, con: 7 }, conNoHP: true, species: ["wishiwashi-forma-cardume"] },
  noice: { ac: -2, abilities: { str: -4, dex: 7 }, species: ["eiscue-cara-derretida"] },
  hero: { ac: 2, abilities: { str: 7, dex: 2, wis: 1 }, species: ["palafin-forma-heroi"] },
  // Aegislash: Escudo = CA fica com o maior entre CA e DES; Lâmina = DES fica com o maior.
  shield: { stance: "shield" },
  blade: { stance: "blade" }
});

/** Passiva que controla cada forma. */
export const FORM_ABILITY = Object.freeze({
  zen: "zen-mode", core: "shields-down", school: "schooling", noice: "ice-face", hero: "zero-to-hero",
  shield: "stance-change", blade: "stance-change"
});

/** Tipos do Zen Mode. */
export function zenTypes(speciesId = "") {
  return String(speciesId).includes("galar") ? ["ice", "fire"] : ["fire", "psychic"];
}

/** Forecast: tipo pelo clima. */
export function forecastType(weather = "") {
  return { rain: "water", sun: "fire", snow: "ice" }[weatherGroup(weather)] ?? "normal";
}

/** Mimicry: tipo pelo terreno (null sem terreno). */
export function mimicryType(terrain = "") {
  return { electric: "electric", grassy: "grass", misty: "fairy", psychic: "psychic" }[terrain] ?? null;
}

/**
 * Tipos em batalha, por precedência: troca por Move/Passiva (Protean, Color Change) > forma (Zen) >
 * Forecast/Mimicry > tipos da espécie.
 */
export function battleTypes(base = [], { keys = new Set(), override = null, form = null, speciesId = "", weather = "", terrain = "" } = {}) {
  if (override?.length) return [...override];
  if (form === "zen") return zenTypes(speciesId);
  if (keys.has("forecast")) return [forecastType(weather)];
  if (keys.has("mimicry")) {
    const t = mimicryType(terrain);
    if (t) return [t];
  }
  return [...base];
}

/**
 * Forma depois de mudar os PV (dano/cura) — Zen Mode, Shields Down, Schooling.
 * @param {object} s {form, hp, max, needsRest}
 * @returns {{form:string|null, needsRest:boolean, changed:boolean}}
 */
export function formAfterHP(keys, { form = null, hp = 0, max = 1, needsRest = false } = {}) {
  const ratio = num(hp) / Math.max(1, num(max, 1));
  let next = form, rest = needsRest;
  if (keys.has("zen-mode")) next = ratio < 0.5 && hp > 0 ? "zen" : (form === "zen" ? null : form);
  if (keys.has("shields-down") && form !== "core" && ratio < 0.5 && hp > 0) next = "core";
  if (keys.has("schooling") && form === "school" && ratio < 0.25) { next = null; rest = true; }
  return { form: next, needsRest: rest, changed: next !== form || rest !== needsRest };
}

/** Schooling no início do turno: nível 5+, acima de 25% e sem precisar de descanso. */
export function schoolingStarts(keys, { form = null, hp = 0, max = 1, level = 1, needsRest = false } = {}) {
  return keys.has("schooling") && form !== "school" && !needsRest && num(level) >= 5 && num(hp) / Math.max(1, num(max, 1)) > 0.25;
}

/** Ice Face: golpe corpo a corpo de um Move na Forma Ice Face não causa dano. */
export function iceFaceBlocks(keys, { form = null, melee = false, fromMove = false } = {}) {
  return keys.has("ice-face") && form !== "noice" && melee && fromMove;
}

/** Protean/Libero: muda para o tipo do Move? (uma vez por entrada; não se já for só desse tipo) */
export function proteanType(keys, { moveType, current = [], used = false } = {}) {
  if (used || !moveType || (!keys.has("protean") && !keys.has("libero"))) return null;
  if (current.length === 1 && current[0] === moveType) return null;
  return moveType;
}

/** Color Change: atingido por Move de dano de um tipo que não é o seu. */
export function colorChangeType(keys, { moveType, current = [] } = {}) {
  if (!keys.has("color-change") || !moveType || current.includes(moveType)) return null;
  return moveType;
}

/**
 * Aplica a forma aos valores de atributo (antes dos modificadores).
 * @param {object} abilities  system.abilities (com .total)
 * @param {string|null} form
 * @param {object} [o]  {species: identificador da ficha, acBase: CA base}
 * @returns {{ac:number, conNoHP:number}}  CA a somar; CON que não conta para os PV
 */
export function applyFormAbilities(abilities, form, { species = "", acBase = 10 } = {}) {
  const f = FORMS[form];
  const out = { ac: 0, conNoHP: 0 };
  if (!f || f.species?.includes(species)) return out;
  if (f.stance) {
    // Troca CA e DES quando a forma pede o maior valor no outro lado.
    const dex = abilities.dex;
    if (!dex) return out;
    const swap = f.stance === "shield" ? dex.total > acBase : acBase > dex.total;
    if (swap) {
      out.ac = dex.total - acBase;
      dex.total = acBase;
    }
    return out;
  }
  for (const [k, v] of Object.entries(f.abilities ?? {})) {
    if (!abilities[k]) continue;
    abilities[k].total += v;
    if (k === "con" && f.conNoHP) out.conNoHP = v;
  }
  if (f.swap) {
    const [a, b] = f.swap;
    if (abilities[a] && abilities[b]) [abilities[a].total, abilities[b].total] = [abilities[b].total, abilities[a].total];
  }
  out.ac = f.ac ?? 0;
  return out;
}

/** Formas desfeitas no fim do combate (Shields Down e Schooling esperam o descanso; Stance Change volta a Escudo). */
export function formAfterCombat(form) {
  if (form === "noice" || form === "hero" || form === "zen" || form === "blade") return form === "blade" ? "shield" : null;
  return form;
}

/** Stance Change ao usar um Move: King's Shield → Escudo; Move de dano → Lâmina. */
export function stanceForMove(keys, { identifier = "", damaging = false, form = null } = {}) {
  if (!keys.has("stance-change")) return form;
  if (identifier === "king-s-shield") return "shield";
  if (damaging) return "blade";
  return form;
}

/** Atributo mais alto (empate: o primeiro na ordem FOR, DES, CON, INT, SAB, CAR). Protosynthesis/Quark Drive. */
export function highestAbility(abilities = {}) {
  let best = null;
  for (const k of ["str", "dex", "con", "int", "wis", "cha"]) {
    if (!abilities[k]) continue;
    if (!best || abilities[k].total > abilities[best].total) best = k;
  }
  return best;
}

/**
 * Megas cuja Passiva o livro ainda não lançou ("[ainda a ser lançada]"): o Mestre escolhe uma Passiva do
 * compêndio ao Mega Evoluir. Sugestões = as que aparecem para essas Megas nos jogos (fontes divergem).
 */
export const PENDING_MEGA_ABILITY = Object.freeze({
  heatranite: ["filter", "flash-fire", "flame-body", "water-compaction"],
  darkranite: ["dark-aura", "bad-dreams"],
  zeraorite: ["volt-absorb"],
  magearnite: ["soul-heart"],
  tatsugirinite: ["drizzle", "commander"],
  zygardite: ["aura-break", "power-construct"]
});

/** A Mega tem Passiva "ainda a ser lançada"? Devolve as sugestões (lista vazia se não for o caso). */
export function pendingMegaAbility(id = "", delta = {}) {
  if (delta?.ability) return null;
  const pending = (delta?.choices ?? []).some(c => /ainda a ser lan[çc]ada/i.test(String(c)));
  if (!pending && !(id in PENDING_MEGA_ABILITY)) return null;
  return [...(PENDING_MEGA_ABILITY[id] ?? [])];
}

/**
 * Transformer (p. Passivas): formas Ataque, Defesa e Velocidade, trocadas com ação bônus.
 *  - Ataque: +5 no ataque; ataques contra ele com vantagem; desvantagem nos testes de resistência dele.
 *  - Defesa: +3 de CA; ataques dele com desvantagem; alvos dos Moves de teste com vantagem.
 *  - Velocidade: uma ação de ataque a mais por turno; ataques dele com desvantagem; alvos com vantagem.
 */
export const TRANSFORMER_FORMS = Object.freeze(["attack", "defense", "speed"]);
export function transformerMods(form) {
  return {
    attackBonus: form === "attack" ? 5 : 0,
    attackedAdv: form === "attack" ? 1 : 0,
    ownSaveDis: form === "attack" ? 1 : 0,
    ac: form === "defense" ? 3 : 0,
    ownAttackDis: form === "defense" || form === "speed" ? 1 : 0,
    targetSaveAdv: form === "defense" || form === "speed" ? 1 : 0,
    extraAttack: form === "speed" ? 1 : 0
  };
}
