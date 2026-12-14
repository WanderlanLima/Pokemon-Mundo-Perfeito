/**
 * Talentos dos Pokémon (Livro de Regras, "Talentos dos Pokémon" e "Talentos").
 * Funções puras: talentos por nível (com a redistribuição de quem foi capturado em nível alto),
 * limite de Moves, pré-requisitos dos Exploradores e terrenos do Adepto de Terreno.
 */
import { TALENT_LEVELS } from "./pokemon.mjs";

/**
 * Talentos ganhos ao chegar no nível `level`.
 * Capturado em nível alto: os talentos dos níveis já passados (≤ nível da captura) são divididos
 * entre os níveis restantes; o que sobrar vai para os níveis mais altos primeiro.
 */
export function talentsAtLevel(level, capturedLevel = null) {
  if (!TALENT_LEVELS.includes(level)) return 0;
  const cap = Number(capturedLevel) || 0;
  if (cap && level <= cap) return 0;
  const missed = cap ? TALENT_LEVELS.filter(l => l <= cap).length : 0;
  const remaining = TALENT_LEVELS.filter(l => l > cap);
  if (!missed || !remaining.length) return 1;
  const base = Math.floor(missed / remaining.length);
  const extra = missed % remaining.length;
  const fromTop = [...remaining].reverse().indexOf(level);
  return 1 + base + (fromTop < extra ? 1 : 0);
}

/** Talentos que o Pokémon já deveria ter no nível atual. */
export function expectedTalents(level, capturedLevel = null) {
  return TALENT_LEVELS.filter(l => l <= level).reduce((n, l) => n + talentsAtLevel(l, capturedLevel), 0);
}

/** Capturado no nível 20: ganha 1 Talento por descanso longo (após vencer uma batalha) até ter 5. */
export const capturedAtMax = capturedLevel => Number(capturedLevel) >= TALENT_LEVELS[TALENT_LEVELS.length - 1];

/** Moves conhecidos ao mesmo tempo: 4, ou 5 com Move Extra. */
export function maxKnownMoves({ moveExtra = false } = {}) {
  return moveExtra ? 5 : 4;
}

/**
 * Moves que contam no limite. Os dos Exploradores ficam "além dos outros Moves", mas não se
 * acumulam com Move Extra: com ele, contam no limite de 5.
 */
export function countsTowardLimit(move, { moveExtra = false } = {}) {
  return !move.alwaysKnown || moveExtra;
}

/** Exploradores: nível 8, deslocamento do tipo e um dos Moves aprendível (nível ou TM). */
export const EXPLORERS = Object.freeze({
  "explorador-dos-ceus": { speed: "fly", moves: ["Fly"] },
  "explorador-dos-mares": { speed: "swim", moves: ["Waterfall", "Dive"] },
  "explorador-das-profundezas": { speed: "burrow", moves: ["Dig", "Strength"] }
});
export const EXPLORER_LEVEL = 8;

/**
 * Confere o pré-requisito de um Explorador. Retorna { ok, moves, missing[] }.
 * @param {string} id identificador do talento
 * @param {{level, movement, learnable: string[]}} pokemon learnable = Moves por nível + TMs
 */
export function explorerCheck(id, { level = 1, movement = {}, learnable = [] }) {
  const def = EXPLORERS[id];
  if (!def) return { ok: true, moves: [], missing: [] };
  const can = new Set(learnable.map(n => n.toLowerCase()));
  const moves = def.moves.filter(m => can.has(m.toLowerCase()));
  const missing = [];
  if (level < EXPLORER_LEVEL) missing.push("level");
  if (!(Number(movement[def.speed]) > 0)) missing.push("speed");
  if (!moves.length) missing.push("move");
  return { ok: !missing.length, moves: moves.length ? moves : def.moves, missing };
}

/** Terrenos do Adepto de Terreno. */
export const TERRAINS = Object.freeze([
  "beach", "ocean", "river", "swamp", "forest", "jungle", "field", "savanna", "hill", "mountain",
  "canyon", "cave", "desert", "snow", "volcano", "ruins", "city"
]);

/** Adepto de Terreno vale no terreno escolhido e fora de batalhas de Ginásio. */
export function terrainActive(featTerrain, scene = {}) {
  return !!featTerrain && featTerrain === scene.terrain && !scene.gym;
}

/** Perícias com +2 no terreno do Adepto (Natureza, Percepção, Sobrevivência). */
export const TERRAIN_SKILLS = Object.freeze(["nat", "prc", "sur"]);

/** Mestres de Combate: −5 no ataque (ou na CD) e +10 no dano. */
export const POWER_ATTACK = Object.freeze({ penalty: 5, damage: 10 });

/** Dado de Vida: o talento Resistente garante 2× o modificador de CON (mínimo 2). */
export function hitDieHealing(total, { tough = false, conMod = 0 } = {}) {
  const healed = Math.max(0, Number(total) || 0);
  return tough ? Math.max(healed, Math.max(2, 2 * conMod)) : healed;
}
