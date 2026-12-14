/**
 * Berries seguradas (tabela de itens do livro) e as Passivas que mexem nelas:
 * Ripen (dobra cura, redução de dano e estágios; não Lansat, Micle, Custap nem as que curam status),
 * Cheek Pouch (cura 2× nível ao comer), Harvest (d4 3–4 recupera no fim do turno), Unnerve/As One (oponentes não comem).
 */
import { NON_VOLATILE } from "./conditions.mjs";

const NATURE_CONFUSE = {
  "figy-berry": ["serio", "timido", "sereno", "teimoso"],
  "wiki-berry": ["determinado", "alegre", "prudente", "travesso"],
  "mago-berry": ["corajoso", "sabio", "arrogante", "preguicoso"],
  "aguav-berry": ["energetico", "impulsivo", "ingenuo", "curioso"],
  "iapapa-berry": ["apatico", "astuto", "sociavel", "apressado"]
};

/** Berries de cura por PV (limite = fração dos PV máximos que dispara ao cair abaixo). */
export const HP_BERRIES = Object.freeze({
  "oran-berry": { below: 0.5, heal: "2d4 + 2" },
  "sitrus-berry": { below: 0.5, heal: "2d10 + 5" },
  ...Object.fromEntries(Object.keys(NATURE_CONFUSE).map(k => [k, { below: 0.25, heal: "3d10 + 5" }]))
});

/** Berries de estágio quando cai abaixo de 25% dos PV. */
export const PINCH_BERRIES = Object.freeze({
  "liechi-berry": { atk: 1 }, "petaya-berry": { spa: 1 }, "ganlon-berry": { def: 1 }, "apicot-berry": { spd: 1 },
  "salac-berry": { spe: 1 }, "micle-berry": { acc: 2 }, "lansat-berry": { crit: 2 }
});
const STARF = ["atk", "spa", "def", "spd", "spe"];

/** Berries que curam status (Lum: qualquer condição de status negativa). */
export const STATUS_BERRIES = Object.freeze({
  "cheri-berry": ["paralyzed"], "chesto-berry": ["drowsy", "asleep"], "pecha-berry": ["poisoned", "badlyPoisoned"],
  "rawst-berry": ["burned"], "aspear-berry": ["frozen"], "persim-berry": ["confused"],
  "lum-berry": [...NON_VOLATILE, "confused"]
});

/** Berries que reduzem à metade o dano de um tipo. */
export const RESIST_BERRIES = Object.freeze({
  "occa-berry": "fire", "passho-berry": "water", "wacan-berry": "electric", "rindo-berry": "grass", "yache-berry": "ice",
  "chople-berry": "fighting", "kebia-berry": "poison", "shuca-berry": "ground", "coba-berry": "flying", "payapa-berry": "psychic",
  "tanga-berry": "bug", "charti-berry": "rock", "kasib-berry": "ghost", "haban-berry": "dragon", "colbur-berry": "dark",
  "babiri-berry": "steel", "chilan-berry": "normal", "roseli-berry": "fairy"
});

/** Ripen não dobra estas. */
const RIPEN_EXEMPT = new Set(["lansat-berry", "micle-berry", "custap-berry", ...Object.keys(STATUS_BERRIES)]);

export const AUTOMATED_BERRIES = new Set([
  ...Object.keys(HP_BERRIES), ...Object.keys(PINCH_BERRIES), ...Object.keys(STATUS_BERRIES), ...Object.keys(RESIST_BERRIES),
  "starf-berry", "enigma-berry", "kee-berry", "maranga-berry", "leppa-berry", "custap-berry"
]);

export const isBerry = key => /-berry$/.test(String(key ?? ""));
const ripened = (key, ripen) => ripen && !RIPEN_EXEMPT.has(key);

/**
 * Berries que disparam quando os PV caem (cura e estágios), na ordem: cura primeiro.
 * @returns {string[]}
 */
export function pinchBerries(keys, { before = 0, hp = 0, max = 1, gluttony = false } = {}) {
  if (!(hp > 0) || !(max > 0)) return [];
  const crossed = frac => before >= max * frac && hp < max * frac;
  // Gluttony: as berries de 25% são comidas com 50%.
  const quarter = gluttony ? 0.5 : 0.25;
  const out = [];
  for (const [k, b] of Object.entries(HP_BERRIES)) if (keys.has(k) && crossed(b.below === 0.25 ? quarter : b.below)) out.push(k);
  for (const k of [...Object.keys(PINCH_BERRIES), "starf-berry", "custap-berry"]) if (keys.has(k) && crossed(quarter)) out.push(k);
  return out;
}

/** Fórmula de cura da berry (Ripen dobra). */
export function berryHeal(key, { ripen = false } = {}) {
  const f = HP_BERRIES[key]?.heal ?? (key === "enigma-berry" ? "2d10 + 5" : null);
  if (!f) return null;
  return ripened(key, ripen) ? `(${f}) * 2` : f;
}

/** A berry de cura confunde pela Natureza? */
export function berryConfuses(key, nature) {
  return !!NATURE_CONFUSE[key]?.includes(nature);
}

/**
 * Estágios da berry (Ripen dobra, exceto Lansat/Micle). Starf: d6 (6 = role de novo, quem chama repete).
 * @returns {object|null}
 */
export function berryStages(key, { ripen = false, d6 = null } = {}) {
  let map = PINCH_BERRIES[key] ? { ...PINCH_BERRIES[key] } : null;
  if (key === "starf-berry") {
    const stat = STARF[(d6 ?? 0) - 1];
    if (!stat) return null;
    map = { [stat]: 2 };
  }
  if (key === "kee-berry") map = { def: 1 };
  if (key === "maranga-berry") map = { spd: 1 };
  if (!map) return null;
  if (ripened(key, ripen)) for (const k of Object.keys(map)) map[k] *= 2;
  return map;
}

/** Berry que cura o status recebido. */
export function statusBerry(keys, status) {
  for (const [k, list] of Object.entries(STATUS_BERRIES)) if (keys.has(k) && list.includes(status)) return k;
  return null;
}

/** Berry de resistência para o tipo do Move: divisor do dano (2; com Ripen 4). */
export function resistBerry(keys, moveType, { ripen = false } = {}) {
  for (const [k, type] of Object.entries(RESIST_BERRIES)) {
    if (keys.has(k) && type === moveType) return { key: k, divisor: ripened(k, ripen) ? 4 : 2 };
  }
  return null;
}

/** Berries ao receber dano de um ataque: Kee (corpo a corpo), Maranga (à distância), Enigma (super efetivo). */
export function hitBerries(keys, { melee = false, ranged = false, mult = 1 } = {}) {
  const out = [];
  if (keys.has("enigma-berry") && mult > 1) out.push("enigma-berry");
  if (keys.has("kee-berry") && melee) out.push("kee-berry");
  if (keys.has("maranga-berry") && ranged) out.push("maranga-berry");
  return out;
}

/** Leppa: PP recuperados (Ripen dobra). */
export function leppaPP({ ripen = false } = {}) {
  return ripen ? 20 : 10;
}

/** Cheek Pouch: cura igual ao dobro do nível. */
export function cheekPouchHeal(level) {
  return 2 * Math.max(1, Number(level) || 1);
}

/** Harvest: d4 3 ou 4 recupera a berry. */
export function harvestRecovers(d4) {
  return d4 >= 3;
}

/** Unnerve / As One de um oponente impede comer berries seguradas. */
export function unnerveBlocks(opponentKeys = []) {
  return opponentKeys.some(k => k.has("unnerve") || k.has("as-one"));
}

/* -------------------------------------------- */
/*  Berries de atributo (dadas fora de combate) */
/* -------------------------------------------- */

/**
 * Pomeg, Kelpsy, Qualot, Hondew, Grepa, Tomato: −2 no atributo (ou −2 CA, −3 m de deslocamento)
 * e +1 de Lealdade até o próximo descanso longo; acumulam.
 */
export const TRAIT_BERRIES = Object.freeze({
  "pomeg-berry": { abilities: { con: -2 } },
  "kelpsy-berry": { abilities: { str: -2 } },
  "qualot-berry": { ac: -2 },
  "hondew-berry": { abilities: { dex: -2 } },
  "grepa-berry": { abilities: { wis: -2 } },
  "tomato-berry": { speed: -3 }
});

/** Soma o efeito de mais uma berry de atributo aos modificadores guardados. */
export function addTraitBerry(mods = {}, key) {
  const b = TRAIT_BERRIES[key];
  if (!b) return mods;
  const out = { abilities: { ...(mods.abilities ?? {}) }, ac: mods.ac ?? 0, speed: mods.speed ?? 0, loyalty: (mods.loyalty ?? 0) + 1 };
  for (const [k, v] of Object.entries(b.abilities ?? {})) out.abilities[k] = (out.abilities[k] ?? 0) + v;
  out.ac += b.ac ?? 0;
  out.speed += b.speed ?? 0;
  return out;
}

/** Razz Berry segurada por um Pokémon do Treinador em combate: +1 na captura. */
export function razzCaptureBonus(heldSets = []) {
  return heldSets.some(k => k.has("razz-berry")) ? 1 : 0;
}
