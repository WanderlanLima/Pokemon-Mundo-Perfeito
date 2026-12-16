/**
 * Itens segurados (Livro de Regras, "Itens Seguráveis"; Geração 8 e 9).
 *
 * Funções puras: recebem as chaves dos itens que o Pokémon segura (identificador do item, ex.:
 * "choice-band") e devolvem os modificadores. Quem aplica é o sistema (ficha, fluxo de Move,
 * aplicação de dano, fim do turno). Itens que dependem de decisão do Mestre (Eject Button,
 * Shed Shell, Mental Herb, durações de clima/terreno...) ficam só no texto.
 */

import { AUTOMATED_BERRIES } from "./berries.mjs";

/** "Choice Band" / "Life Orb" → "choice-band" / "life-orb" (mesmo formato dos compêndios). */
export function itemKey(name) {
  return String(name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Itens do tipo "rolar os dados de dano de Moves do tipo X duas vezes" (1 Ponto de Amplificação). */
export const TYPE_BOOSTERS = Object.freeze({
  "black-belt": "fighting", "black-glasses": "dark", charcoal: "fire", "dragon-fang": "dragon",
  "fairy-feather": "fairy", "hard-stone": "rock", magnet: "electric", "metal-coat": "steel",
  "miracle-seed": "grass", "mystic-water": "water", "never-melt-ice": "ice", "poison-barb": "poison",
  "sharp-beak": "flying", "silk-scarf": "normal", "silver-powder": "bug", "soft-sand": "ground",
  "spell-tag": "ghost", "twisted-spoon": "psychic"
});

/** Gems: consumidas para rolar o dano 2× (1 Ponto de Amplificação) em Moves do tipo. */
export const GEMS = Object.freeze({
  "fire-gem": "fire", "water-gem": "water", "grass-gem": "grass", "electric-gem": "electric",
  "ice-gem": "ice", "fighting-gem": "fighting", "poison-gem": "poison", "ground-gem": "ground",
  "flying-gem": "flying", "psychic-gem": "psychic", "bug-gem": "bug", "rock-gem": "rock",
  "ghost-gem": "ghost", "dragon-gem": "dragon", "dark-gem": "dark", "steel-gem": "steel",
  "normal-gem": "normal", "fairy-gem": "fairy"
});

/** Itens de espécie: tipos que rolam o dano 2× para as espécies indicadas. */
const SPECIES_BOOSTERS = Object.freeze({
  "soul-dew": { species: ["latios", "latias"], types: ["psychic", "dragon"] },
  "adamant-orb": { species: ["dialga"], types: ["steel", "dragon"] },
  "lustrous-orb": { species: ["palkia"], types: ["water", "dragon"] },
  "griseous-orb": { species: ["giratina"], types: ["ghost", "dragon"] },
  "mascara-nascente": { species: ["ogerpon"], types: null },
  "mascara-fornalha": { species: ["ogerpon"], types: null },
  "mascara-alicerce": { species: ["ogerpon"], types: null }
});

/** Moves de soco (Punching Glove). */
const PUNCH_EXTRA = new Set(["double iron bash", "hammer arm", "headlong rush", "ice hammer", "meteor mash",
  "plasma fists", "rage fist", "surging strikes", "wicked blow"]);
export function isPunchMove(name) {
  const n = String(name ?? "").toLowerCase();
  return /\bpunch\b/.test(n) || PUNCH_EXTRA.has(n);
}

/** Moves de pó/esporo (Safety Goggles). */
export function isPowderMove(name) {
  return /powder|spore/i.test(String(name ?? ""));
}

const speciesIs = (species, list) => list.some(s => String(species ?? "").startsWith(s));
const halfProf = prof => Math.max(1, Math.floor((Number(prof) || 2) / 2));

/** Gatilhos ao receber dano: estágios e consumo do item. */
export const ON_HIT_TRIGGERS = Object.freeze({
  "weakness-policy": { when: ({ mult }) => mult > 1, stages: { atk: 2, spa: 2 } },
  "absorb-bulb": { when: ({ moveType }) => moveType === "water", stages: { spa: 1 } },
  "cell-battery": { when: ({ moveType }) => moveType === "electric", stages: { atk: 1 } },
  "luminous-moss": { when: ({ moveType }) => moveType === "water", stages: { spd: 1 } },
  snowball: { when: ({ moveType }) => moveType === "ice", stages: { atk: 1 } }
});

/** Itens com efeito automático (para a ficha marcar como "automatizado"). */
export const AUTOMATED = new Set([
  ...Object.keys(TYPE_BOOSTERS), ...Object.keys(GEMS), ...Object.keys(SPECIES_BOOSTERS), ...Object.keys(ON_HIT_TRIGGERS),
  "choice-band", "choice-specs", "choice-scarf", "life-orb", "muscle-band", "wise-glasses", "punching-glove",
  "light-ball", "thick-club", "deep-sea-tooth", "deep-sea-scale", "metal-powder", "wide-lens", "razor-claw",
  "scope-lens", "king-s-rock", "razor-fang", "assault-vest", "eviolite", "air-balloon", "safety-goggles",
  "bright-powder", "iron-ball", "rocky-helmet", "focus-sash", "focus-band", "leftovers", "black-sludge",
  "flame-orb", "toxic-orb", "shell-bell", "blunder-policy", "lucky-egg", "everstone", "lucky-punch", "stick",
  ...AUTOMATED_BERRIES, "booster-energy"
]);

/**
 * Modificadores de quem usa o Move.
 * @returns {{ampPoints:number, lifeOrb:boolean, flat:number, doubleDice:boolean, attackBonus:number,
 *            dcBonus:number, critBonus:number, stunOnNatural:number|null, gem:string|null, choice:boolean,
 *            damagingOnly:boolean, sources:string[]}}
 */
export function attackerModifiers(keys, { moveType, melee = false, ranged = false, moveName = "", species = "", prof = 2, damaging = true, plateType = null } = {}) {
  const has = k => keys.has(k);
  const out = { ampPoints: 0, lifeOrb: false, flat: 0, doubleDice: false, attackBonus: 0, dcBonus: 0, critBonus: 0,
    stunOnNatural: null, gem: null, choice: false, damagingOnly: false, sources: [] };
  const add = (k, fn) => { if (has(k)) { fn(); out.sources.push(k); } };
  for (const [k, type] of Object.entries(TYPE_BOOSTERS)) if (damaging && type === moveType) add(k, () => { out.ampPoints += 1; });
  for (const [k, s] of Object.entries(SPECIES_BOOSTERS)) {
    if (damaging && speciesIs(species, s.species) && (!s.types || s.types.includes(moveType))) add(k, () => { out.ampPoints += 1; });
  }
  // Arceus Plate: Moves do tipo da Placa rolam o dano 2× e ficam com o maior (1 Ponto de Amplificação).
  if (damaging && plateType && plateType === moveType) add("arceus-plate", () => { out.ampPoints += 1; });
  for (const [k, type] of Object.entries(GEMS)) if (damaging && type === moveType && has(k)) out.gem = k;
  if (damaging && melee) add("choice-band", () => { out.ampPoints += 2; });
  if (damaging && ranged) add("choice-specs", () => { out.ampPoints += 2; });
  out.choice = has("choice-band") || has("choice-specs") || has("choice-scarf");
  if (damaging) add("life-orb", () => { out.lifeOrb = true; });
  if (damaging && melee) add("muscle-band", () => { out.flat += halfProf(prof); });
  if (damaging && ranged) add("wise-glasses", () => { out.flat += halfProf(prof); });
  if (damaging && isPunchMove(moveName)) add("punching-glove", () => { out.flat += Number(prof) || 2; });
  if (damaging && (melee || ranged) && speciesIs(species, ["pikachu"])) add("light-ball", () => { out.flat += 2 * (Number(prof) || 2); });
  if (damaging && melee && speciesIs(species, ["cubone", "marowak"])) add("thick-club", () => { out.flat += 2 * (Number(prof) || 2); });
  if (damaging && ranged && speciesIs(species, ["clamperl"])) add("deep-sea-tooth", () => { out.doubleDice = true; });
  add("wide-lens", () => { out.attackBonus += 1; out.dcBonus += 1; });
  if (has("razor-claw") || has("scope-lens")) { out.critBonus = 3; out.sources.push(has("razor-claw") ? "razor-claw" : "scope-lens"); }
  if (has("king-s-rock") || has("razor-fang")) out.stunOnNatural = 19;
  out.damagingOnly = has("assault-vest");
  return out;
}

/**
 * Modificadores de quem recebe o dano de um Move.
 * @returns {{immune:boolean, flatReduction:number, halvings:number, sources:string[]}}
 */
export function defenderModifiers(keys, { moveType, melee = false, ranged = false, moveName = "", species = "", prof = 2, evolvable = false } = {}) {
  const has = k => keys.has(k);
  const out = { immune: false, flatReduction: 0, halvings: 0, sources: [] };
  const add = (k, fn) => { if (has(k)) { fn(); out.sources.push(k); } };
  if (moveType === "ground") add("air-balloon", () => { out.immune = true; });
  if (isPowderMove(moveName)) add("safety-goggles", () => { out.immune = true; });
  if (ranged) add("assault-vest", () => { out.flatReduction += Number(prof) || 2; });
  if ((melee || ranged) && evolvable) add("eviolite", () => { out.flatReduction += Number(prof) || 2; });
  if (melee && speciesIs(species, ["ditto"])) add("metal-powder", () => { out.halvings += 1; });
  if (ranged && speciesIs(species, ["clamperl"])) add("deep-sea-scale", () => { out.halvings += 1; });
  return out;
}

/** Estágios dos gatilhos ao ser atingido. @returns {{key:string, stages:object}[]} */
export function onHitTriggers(keys, { moveType, mult = 1, damage = 0 } = {}) {
  if (!(damage > 0)) return [];
  return Object.entries(ON_HIT_TRIGGERS)
    .filter(([k, t]) => keys.has(k) && t.when({ moveType, mult }))
    .map(([key, t]) => ({ key, stages: t.stages }));
}

/** Ajustes da ficha: CA, testes, iniciativa, deslocamento. */
export function sheetModifiers(keys, { prof = 2 } = {}) {
  const out = { ac: 0, saves: 0, init: 0, speedMeters: 0, speedMult: 1 };
  if (keys.has("bright-powder")) { out.ac += 1; out.saves += 1; }
  if (keys.has("choice-scarf")) { out.init += Number(prof) || 2; out.speedMeters += 1.5; }
  if (keys.has("iron-ball")) { out.init -= 2 * (Number(prof) || 2); out.speedMult = 0.5; }
  return out;
}

/** Fim do turno: cura, dano e condição. */
export function endOfTurnEffects(keys, { types = [], prof = 2, level = 1 } = {}) {
  const out = [];
  if (keys.has("leftovers")) out.push({ key: "leftovers", heal: Number(prof) || 2 });
  if (keys.has("black-sludge")) {
    out.push(types.includes("poison")
      ? { key: "black-sludge", heal: Number(prof) || 2 }
      : { key: "black-sludge", damage: Math.max(2, Math.ceil((Number(level) || 1) / 2)) });
  }
  if (keys.has("flame-orb")) out.push({ key: "flame-orb", condition: "burned" });
  if (keys.has("toxic-orb")) out.push({ key: "toxic-orb", condition: "badlyPoisoned" });
  return out;
}

/** Life Orb: recuo de metade do nível (para baixo, mínimo 2). */
export function lifeOrbRecoil(level) {
  return Math.max(2, Math.floor((Number(level) || 1) / 2));
}

/** Shell Bell: cura de metade do nível (para cima, mínimo 2). */
export function shellBellHeal(level) {
  return Math.max(2, Math.ceil((Number(level) || 1) / 2));
}

/**
 * Focus Sash (PV cheios e dano > metade do máximo → metade; se ainda desmaiaria, fica com 1 PV)
 * e Focus Band (dano que desmaiaria + d20 ≥ 19 → fica com 1 PV).
 * @returns {{amount:number, used:string|null}}
 */
export function survivalItems(keys, { amount, hp, max, bandRoll = null }) {
  if (keys.has("focus-sash") && hp === max && amount > max / 2) {
    let a = Math.floor(amount / 2);
    if (a >= hp) a = hp - 1;
    return { amount: Math.max(0, a), used: "focus-sash" };
  }
  if (keys.has("focus-band") && amount >= hp && hp > 1 && bandRoll !== null && bandRoll >= 19) {
    return { amount: hp - 1, used: "focus-band" };
  }
  return { amount, used: null };
}

/** XP com Lucky Egg (+20%). */
export function luckyEggXP(keys, xp) {
  return keys.has("lucky-egg") ? Math.floor(xp * 1.2) : xp;
}

/** Ao entrar em batalha: Lucky Punch (Chansey) e Stick (Farfetch'd) dão +2 estágios de Margem de Crítico. */
export function battleStartStages(keys, species) {
  if (keys.has("lucky-punch") && speciesIs(species, ["chansey"])) return { key: "lucky-punch", stages: { crit: 2 } };
  if (keys.has("stick") && speciesIs(species, ["farfetch-d"])) return { key: "stick", stages: { crit: 2 } };
  return null;
}
