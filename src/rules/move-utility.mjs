/**
 * Moves de utilidade, reação, ordem e troca (etapas 10 e 13). Regras puras; o Foundry fica em
 * helpers/move-utility.mjs.
 */

/** Faixa de nível dos dados dos Moves: 1, 5, 10, 17 → 0..3. */
export const tierIndex = level => (level >= 17 ? 3 : level >= 10 ? 2 : level >= 5 ? 1 : 0);

/* Cura pelo clima: Moonlight, Morning Sun, Synthesis -------------------------------------------- */

const SUN_HEAL = Object.freeze({
  none: ["2d6", "2d10", "4d8", "4d12"],
  sun: ["3d6", "3d10", "5d8", "5d12"],
  bad: ["1d6", "1d10", "2d8", "2d12"]
});
/** Grupo do clima para a cura: sol, chuva/granizo/areia/neve (ruim) ou nenhum. */
export function healWeatherGroup(weather = "") {
  const w = String(weather);
  if (/sun|harsh/.test(w)) return "sun";
  if (/rain|hail|snow|sand|storm/.test(w)) return "bad";
  return "none";
}
export const WEATHER_HEAL_MOVES = Object.freeze({ moonlight: "day", "morning-sun": "night", synthesis: "night" });
/** Dados de cura; `halved` = de dia (Moonlight) ou de noite (Morning Sun, Synthesis). */
export function weatherHeal(level, weather, { halved = false } = {}) {
  return { formula: SUN_HEAL[healWeatherGroup(weather)][tierIndex(level)], halved };
}

/* Present ------------------------------------------------------------------------------------- */

const PRESENT = [
  { max: 8, dice: ["2d4", "1d12", "4d4", "2d10"] },
  { max: 14, dice: ["4d4", "4d6", "4d8", "4d10"] },
  { max: 16, dice: ["3d8", "6d6", "6d8", "6d10"] },
  { max: 20, dice: ["1d6", "1d10", "2d8", "2d12"], heal: true }
];
export function presentResult(d20, level) {
  const row = PRESENT.find(r => d20 <= r.max) ?? PRESENT.at(-1);
  return { formula: row.dice[tierIndex(level)], heal: !!row.heal };
}

/* Fling --------------------------------------------------------------------------------------- */

const FLING_GROUPS = [
  [["1d4", "1d4", "1d6", "1d6"], "air-balloon big-root choice-band choice-scarf choice-specs electric-seed focus-band grassy-seed leftovers metal-powder misty-seed muscle-band psychic-seed silk-scarf silver-powder smooth-rock soft-sand soothe-bell smoke-ball soul-dew wide-lens wise-glasses"],
  [["1d6", "1d10", "1d12", "2d8"], "black-belt black-glasses black-sludge charcoal deep-sea-scale eject-button everstone fairy-feather flame-orb float-stone king-s-rock life-orb light-ball lucky-egg magnet metal-coat miracle-seed mystic-water never-melt-ice razor-fang scope-lens shell-bell spell-tag toxic-orb twisted-spoon"],
  [["2d4", "1d12", "4d4", "2d10"], "icy-rock eviolite lucky-punch"],
  [["1d10", "2d8", "2d10", "4d6"], "sharp-beak"],
  [["2d6", "3d6", "3d8", "5d6"], "adamant-orb damp-rock griseous-orb heat-rock lustrous-orb rocky-helmet terrain-extender"],
  [["2d8", "1d20", "3d10", "3d12"], "dragon-fang poison-barb douse-drive shock-drive burn-drive chill-drive"],
  [["4d4", "4d6", "4d8", "4d10"], "assault-vest quick-claw razor-claw safety-goggles"],
  [["3d6", "3d10", "3d12", "4d12"], "deep-sea-tooth thick-club"],
  [["2d10", "5d6", "5d8", "5d10"], "hard-stone"]
];
/** Efeito secundário do item arremessado. */
export const FLING_STATUS = Object.freeze({ "flame-orb": "burned", "king-s-rock": "stunned", "light-ball": "paralyzed", "poison-barb": "poisoned", "razor-fang": "stunned", "toxic-orb": "badlyPoisoned" });
export function flingDice(key, level) {
  const k = String(key ?? "");
  if (/-plate$/.test(k)) return FLING_GROUPS[7][0][tierIndex(level)]; // Placas de Arceus
  const g = FLING_GROUPS.find(([, list]) => list.split(" ").includes(k));
  return (g ?? FLING_GROUPS[0])[0][tierIndex(level)];
}

/* Tipos --------------------------------------------------------------------------------------- */

/** Camouflage pelo terreno de batalha (o resto, o Mestre escolhe). */
export const CAMOUFLAGE_TERRAIN = Object.freeze({ grassy: "grass", misty: "fairy", electric: "electric", psychic: "psychic" });
/** Forest's Curse / Trick-or-Treat: acrescenta o tipo; um substitui o do outro. */
export function addCurseType(types = [], add, { replace = null } = {}) {
  const list = types.filter(t => t && t !== add && t !== replace);
  return [...list, add];
}
export const SINGLE_TYPE_MOVES = Object.freeze({ soak: "water", "magic-powder": "psychic" });

/* Passivas ------------------------------------------------------------------------------------ */

export const ABILITY_MOVES = Object.freeze(["entrainment", "role-play", "simple-beam", "skill-swap", "doodle", "gastro-acid"]);

/* Estágios ------------------------------------------------------------------------------------ */

const NO_CRIT = ["atk", "spa", "def", "spd", "spe", "acc", "eva"];
/** Topsy-Turvy: inverte (o crítico não muda). */
export function invertStages(stages = {}) {
  const out = { ...stages };
  for (const k of NO_CRIT) if (k in out) out[k] = -(Number(out[k]) || 0) || 0;
  return out;
}
/** Psych Up: copia os estágios do alvo (sem o crítico). */
export function copyStages(mine = {}, theirs = {}) {
  const out = { ...mine };
  for (const k of NO_CRIT) out[k] = Number(theirs[k]) || 0;
  return out;
}

/* Valores ------------------------------------------------------------------------------------- */

/** Pain Split: média dos PV atuais (máx. de PV perdidos = 5 × nível de quem perde). */
export function painSplit({ a, aMax, aLevel, b, bMax, bLevel }) {
  const avg = Math.floor((a + b) / 2);
  const clamp = (cur, max, level) => Math.min(max, Math.max(cur - 5 * level, avg));
  return { a: clamp(a, aMax, aLevel), b: clamp(b, bMax, bLevel) };
}
export const averageFloor = (x, y) => Math.floor(((Number(x) || 0) + (Number(y) || 0)) / 2);

/** Comeuppance: 1,5× o dano recebido (máx. 5 × nível). */
export const comeuppanceDamage = (received, level) => Math.min(Math.floor((Number(received) || 0) * 1.5), 5 * (Number(level) || 1));
/** Bide: o dobro do dano acumulado. */
export const bideDamage = stored => 2 * (Number(stored) || 0);
/** Powder: dano sem tipo igual ao nível de quem usou fogo (mínimo 2). */
export const powderDamage = level => Math.max(2, Number(level) || 0);

/** Helping Hand no dano: +1 dado a cada 2; sobrando 1, + ¼ do máximo do dado (para cima). */
export function helpingHandDice(built) {
  if (!built) return built;
  const extra = Math.floor(built.count / 2);
  const flat = built.count % 2 ? Math.ceil(built.faces / 4) : 0;
  return { ...built, count: built.count + extra, flat: (built.flat ?? 0) + flat };
}

/** Moves de reação/ação que fazem abrir mão da ação padrão no próximo turno. */
export const UTILITY_FORFEIT = Object.freeze(["comeuppance", "destiny-bond", "follow-me", "rage-powder", "helping-hand", "magic-coat", "snatch", "spite"]);
/** Só quando usados como reação (fora do próprio turno). */
export const UTILITY_FORFEIT_REACTION = Object.freeze(["electrify", "ion-deluge"]);

/** Moves de Snatch que não podem ser roubados. */
export const SNATCH_IMMUNE = Object.freeze(["acupressure", "psych-up", "curse", "protect", "detect", "helping-hand", "taunt"]);
