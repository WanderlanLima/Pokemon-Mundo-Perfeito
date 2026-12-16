/**
 * Regras do Pokémon — Livro de Regras, "Aprimorando seu Pokémon", "Natureza", "Lealdade",
 * "Pokémon Brilhantes".
 */
import { abilityMod, clamp } from "./core.mjs";

export const POKEMON_MAX_LEVEL = 20;

/** XP total necessário para cada nível (índice = nível). */
export const POKEMON_XP = Object.freeze([
  0, 0, 200, 800, 2000, 6000, 12000, 20000, 30000, 44000, 62000,
  82000, 104000, 128000, 158000, 194000, 234000, 278000, 326000, 382000, 450000
]);

export function pokemonLevelFromXP(xp) {
  let level = 1;
  for (let l = 2; l <= POKEMON_MAX_LEVEL; l++) if (xp >= POKEMON_XP[l]) level = l;
  return level;
}

export function xpForNextLevel(level) {
  return level >= POKEMON_MAX_LEVEL ? null : POKEMON_XP[level + 1];
}

/** Bônus de proficiência do Pokémon pelo nível (tabela de progressão). */
export function pokemonProficiency(level) {
  return 2 + Math.floor((clamp(level, 1, 20) - 1) / 4);
}

export const TALENT_LEVELS = Object.freeze([4, 8, 12, 16, 20]);
export const DAMAGE_TIER_LEVELS = Object.freeze([5, 10, 17]);
export const EV_MAX_PER_ABILITY = 4;
export const EV_TOTAL = 10;

/** Pontos de EV ganhos até o nível (1 por nível par). */
export function evPointsAtLevel(level) {
  return Math.floor(clamp(level, 1, 20) / 2);
}

/**
 * Pontos de EV por nível para um Pokémon capturado num nível alto: os pontos perdidos
 * são divididos entre os níveis pares restantes; o que sobra vai primeiro aos mais altos.
 * @returns {Record<number, number>} nível → pontos recebidos naquele nível
 */
export function evScheduleForCapture(captureLevel) {
  const remaining = [];
  for (let l = captureLevel + 1; l <= 20; l++) if (l % 2 === 0) remaining.push(l);
  const lost = evPointsAtLevel(captureLevel);
  const schedule = {};
  if (!remaining.length) return schedule; // nível 20: 1 EV por batalha (tratado à parte)
  const each = Math.floor(lost / remaining.length);
  let extra = lost - each * remaining.length;
  for (const l of remaining) schedule[l] = 1 + each;
  for (const l of [...remaining].reverse()) {
    if (extra <= 0) break;
    schedule[l] += 1;
    extra--;
  }
  return schedule;
}

/** Valida uma distribuição de EV {str:2, dex:1,...} para o nível. */
export function validateEV(ev = {}, available = EV_TOTAL) {
  const values = Object.values(ev).map(Number);
  const spent = values.reduce((a, b) => a + (b || 0), 0);
  return {
    spent,
    available,
    ok: spent <= available && values.every(v => v >= 0 && v <= EV_MAX_PER_ABILITY)
  };
}

/** Média do dado de vida: metade + 1. */
export function hitDieAverage(faces) {
  return Math.floor(faces / 2) + 1;
}

/**
 * PV máximo. O bloco da espécie vale para o nível mínimo; a cada nível acima soma
 * (metade do dado + 1 + mod. de CON), retroativo com a CON atual.
 * Lealdade +2 soma ⌈nível/2⌉; +3 soma o nível. Dado de vida 0 = PV fixo.
 */
export function pokemonMaxHP({ baseHP, hitDie, minLevel = 1, level = 1, con = 10, loyalty = 0, bonus = 0, maxDice = false }) {
  // Sem dado de vida (Shedinja): PV fixo do bloco, não cresce com nível, CON nem lealdade.
  if (!Number(hitDie)) return Math.max(1, Number(baseHP) || 1);
  const levels = Math.max(0, level - Math.max(1, minLevel));
  // Resistência Lendária (vitalidade): o máximo do dado em cada nível.
  let hp = Number(baseHP) + levels * ((maxDice ? Number(hitDie) : hitDieAverage(hitDie)) + abilityMod(con));
  hp += loyaltyHPBonus(loyalty, level);
  return Math.max(1, hp + (Number(bonus) || 0));
}

/** Evolução: o PV máximo novo é o PV atual + 2×nível, e passa a usar o novo dado. */
export function evolutionHPGain(level) {
  return 2 * level;
}

/** 20 Naturezas (d20). `ac` = bônus de CA. */
export const NATURES = Object.freeze([
  { roll: 1, key: "arrogante", name: "Arrogante", plus: "str", minus: "dex" },
  { roll: 2, key: "impulsivo", name: "Impulsivo", plus: "str", minus: "con" },
  { roll: 3, key: "corajoso", name: "Corajoso", plus: "str", minus: "wis" },
  { roll: 4, key: "serio", name: "Sério", plus: "str", minus: "cha" },
  { roll: 5, key: "determinado", name: "Determinado", plus: "dex", minus: "str" },
  { roll: 6, key: "apressado", name: "Apressado", plus: "dex", minus: "con" },
  { roll: 7, key: "energetico", name: "Energético", plus: "dex", minus: "cha" },
  { roll: 8, key: "curioso", name: "Curioso", plus: "dex", minus: "wis" },
  { roll: 9, key: "sereno", name: "Sereno", plus: "con", minus: "dex" },
  { roll: 10, key: "teimoso", name: "Teimoso", plus: "con", minus: "wis" },
  { roll: 11, key: "apatico", name: "Apático", plus: "con", minus: "cha" },
  { roll: 12, key: "preguicoso", name: "Preguiçoso", plus: "con", minus: "str" },
  { roll: 13, key: "prudente", name: "Prudente", plus: "wis", minus: "str" },
  { roll: 14, key: "sabio", name: "Sábio", plus: "wis", minus: "con" },
  { roll: 15, key: "travesso", name: "Travesso", plus: "wis", minus: "cha" },
  { roll: 16, key: "alegre", name: "Alegre", plus: "cha", minus: "str" },
  { roll: 17, key: "sociavel", name: "Sociável", plus: "cha", minus: "dex" },
  { roll: 18, key: "ingenuo", name: "Ingênuo", plus: "cha", minus: "wis" },
  { roll: 19, key: "timido", name: "Tímido", plus: null, minus: "dex", ac: 1 },
  { roll: 20, key: "astuto", name: "Astuto", plus: null, minus: "str", ac: 1 }
]);

export function getNature(key) {
  return NATURES.find(n => n.key === key || n.roll === Number(key)) ?? null;
}

/** Modificadores de atributo/CA da natureza: {abilities:{str:+2,dex:-2}, ac:0}. */
export function natureModifiers(key) {
  const n = getNature(key);
  const abilities = {};
  if (!n) return { abilities, ac: 0 };
  if (n.plus) abilities[n.plus] = 2;
  if (n.minus) abilities[n.minus] = (abilities[n.minus] ?? 0) - 2;
  return { abilities, ac: n.ac ?? 0 };
}

/** Atributos finais = base da espécie + EV + natureza. */
export function finalAbilities(base = {}, ev = {}, natureKey = null) {
  const { abilities: nat } = natureModifiers(natureKey);
  const out = {};
  for (const k of ["str", "dex", "con", "int", "wis", "cha"]) {
    out[k] = (Number(base[k]) || 10) + (Number(ev[k]) || 0) + (nat[k] ?? 0);
  }
  return out;
}

/** Lealdade (−3 a +3). */
export const LOYALTY = Object.freeze({
  "-3": { key: "disloyal", save: -1, obey: 15 },
  "-2": { key: "indifferent", save: -1, obey: 10 },
  "-1": { key: "upset", save: -1, obey: 0 },
  "0": { key: "neutral", save: 0, obey: 0 },
  "1": { key: "content", save: 1, obey: 0 },
  "2": { key: "satisfied", save: 1, obey: 0, extraSkill: true },
  "3": { key: "loyal", save: 1, obey: 0, extraSkill: true, expertise: true }
});

export function loyaltyInfo(value) {
  return LOYALTY[String(clamp(Math.trunc(Number(value) || 0), -3, 3))];
}

export function loyaltySaveBonus(value) {
  return loyaltyInfo(value).save;
}

/** O d20 de obediência precisa ser MAIOR que este valor (0 = obedece sempre). */
export function loyaltyObeyTarget(value) {
  return loyaltyInfo(value).obey;
}

export function loyaltyHPBonus(value, level) {
  const v = clamp(Math.trunc(Number(value) || 0), -3, 3);
  if (v >= 3) return level;
  if (v === 2) return Math.ceil(level / 2);
  return 0;
}

/** Shiny: 1d100 = 100 (selvagem) ou ≥ 96 se um dos pais for brilhante. */
export function isShinyRoll(d100, { parentShiny = false } = {}) {
  return parentShiny ? d100 >= 96 : d100 === 100;
}

/** Número máximo de Moves aprendidos ao mesmo tempo. */
export const MAX_KNOWN_MOVES = 4;

/** Moves que a espécie pode aprender até o nível: levelMoves = [{level, moves:[id]}] ou {nivel:[ids]}. */
export function learnableMoves(levelMoves, level) {
  const out = [];
  if (Array.isArray(levelMoves)) {
    for (const e of levelMoves) if ((e.level ?? 1) <= level) out.push(...(e.moves ?? [e.move]).filter(Boolean));
  } else if (levelMoves) {
    for (const [lv, ids] of Object.entries(levelMoves)) if (Number(lv) <= level) out.push(...ids);
  }
  return [...new Set(out)];
}
