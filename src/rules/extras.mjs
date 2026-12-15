/**
 * Passivas e itens segurados que faltavam (etapa 2): Quick Feet, Early Bird, Bad Dreams, Healer, Spicy Spray,
 * Unburden, Synchronize, Emergency Exit/Wimp Out, Honey Gather, Receiver/Power of Alchemy, Dancer;
 * pedras de clima, Terrain Extender, Seeds, Quick Claw, White Herb.
 */

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const NON_VOLATILE = ["burned", "frozen", "paralyzed", "poisoned", "badlyPoisoned", "asleep", "drowsy"];

/** Quick Feet com status não volátil: iniciativa ×1,5, +1,5 m e sem as reduções da paralisia/sonolência. */
export function quickFeet(keys, statuses = []) {
  const s = new Set(statuses);
  const active = !!keys?.has?.("quick-feet") && NON_VOLATILE.some(x => s.has(x));
  return { active, initMult: active ? 1.5 : 1, moveBonus: active ? 1.5 : 0, ignorePenalty: active };
}

/** Early Bird: o sono conta uma rodada a mais e a rolagem para acordar tem vantagem. */
export function earlyBird(keys) {
  const on = !!keys?.has?.("early-bird");
  return { step: on ? 2 : 1, formula: on ? "2d6kh" : "1d6" };
}

/** Bad Dreams: metade do nível de quem dorme (para cima), mínimo 2. */
export function badDreamsDamage(level) {
  return Math.max(2, Math.ceil(num(level, 1) / 2));
}

/** Healer: d20 ≥ 15 cura a condição. */
export const healerCures = d20 => num(d20) >= 15;

/** Spicy Spray: CD 8 + Prof + o maior entre DES e CON. */
export function spicySprayDC({ prof = 2, dex = 0, con = 0 } = {}) {
  return 8 + num(prof) + Math.max(num(dex), num(con));
}

/** Synchronize: estes status voltam para quem os causou. */
export const SYNC_STATUSES = new Set(["burned", "paralyzed", "poisoned", "badlyPoisoned"]);

/** Emergency Exit / Wimp Out: o golpe levou de metade ou mais para menos da metade (e não desmaiou). */
export function crossedHalf(before, after, max) {
  const m = num(max, 1) || 1;
  return num(before) >= m / 2 && num(after) < m / 2 && num(after) > 0;
}

/** Honey Gather: d20 ≥ 20, com +1 na margem a cada 2 níveis acima do 1º. */
export function honeyGatherNeed(level) {
  return Math.max(2, 20 - Math.floor((num(level, 1) - 1) / 2));
}

/** Receiver / Power of Alchemy não copiam estas Passivas. */
export const NO_COPY = new Set([
  "receiver", "power-of-alchemy", "trace", "forecast", "flower-gift", "multitype", "illusion", "wonder-guard", "zen-mode",
  "imposter", "stance-change", "power-construct", "schooling", "comatose", "shields-down", "disguise", "rks-system",
  "battle-bond", "wandering-spirit", "as-one", "zero-to-hero", "commander", "ice-face", "protosynthesis", "quark-drive",
  "poison-puppeteer"
]);

/** Moves de dança (Dancer). */
export const DANCE_MOVES = new Set([
  "dragon-dance", "swords-dance", "quiver-dance", "feather-dance", "petal-dance", "teeter-dance", "lunar-dance",
  "fiery-dance", "revelation-dance", "victory-dance", "clangorous-soul", "aqua-step"
]);

/* -------------------------------------------- */
/*  Itens segurados                             */
/* -------------------------------------------- */

/** Pedras de clima (+3 rodadas no clima criado pelo portador). */
export const WEATHER_ROCKS = Object.freeze({ rain: "damp-rock", sun: "heat-rock", hail: "icy-rock", snow: "icy-rock", sand: "smooth-rock" });

/** Duração extra do clima/terreno criado pelo portador. */
export function fieldExtension(held, { weather = null, terrain = null } = {}) {
  const keys = held instanceof Set ? held : new Set(held ?? []);
  if (weather && keys.has(WEATHER_ROCKS[weather])) return 3;
  if (terrain && keys.has("terrain-extender")) return 3;
  return 0;
}

/** Seeds: terreno → [item, estágio]. */
export const TERRAIN_SEEDS = Object.freeze({
  electric: ["electric-seed", "def"], grassy: ["grassy-seed", "def"], misty: ["misty-seed", "spd"], psychic: ["psychic-seed", "spd"]
});

/** Quick Claw: d20 ≥ 17 age primeiro na rodada. */
export const quickClawActs = d20 => num(d20) >= 17;

/** White Herb: estágios negativos voltam a 0. @returns {object|null} mudanças ou null se não houver negativos */
export function whiteHerbReset(stages = {}) {
  const out = {};
  for (const [k, v] of Object.entries(stages)) if (num(v) < 0) out[k] = -num(v);
  return Object.keys(out).length ? out : null;
}

/** Iniciativa ajustada pelos itens: Quick Claw (primeiro) e Lagging Tail (último). */
export function itemInitiative({ value, others = [], quickClaw = false, laggingTail = false } = {}) {
  if (laggingTail && others.length) return Math.min(...others) - 1;
  if (quickClaw && others.length) return Math.max(value, Math.max(...others) + 1);
  return value;
}
