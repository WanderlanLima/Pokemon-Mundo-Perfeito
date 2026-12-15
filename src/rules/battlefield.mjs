/**
 * Clima e terreno de batalha — Moves Rain Dance, Sunny Day, Sandstorm, Hail, Snowscape e os quatro Terrains,
 * e as Passivas que os criam (Drizzle, Drought, Sand Stream, Snow Warning, Surges, Primal).
 * Duram 5 rodadas; o clima Primal (Primordial Sea, Desolate Land, Delta Stream) dura enquanto o portador estiver em batalha.
 * O sistema trata o clima/terreno de batalha como valendo para o campo todo (o raio de 15 m dos Moves cobre o combate).
 */
import { NON_VOLATILE } from "./conditions.mjs";

export const FIELD_DURATION = 5;

/** Climas de batalha → grupo usado pelas Passivas. */
export const BATTLE_WEATHER = Object.freeze({
  rain: { group: "rain" }, sun: { group: "sun" }, sand: { group: "sand" }, hail: { group: "snow" }, snow: { group: "snow" },
  primalRain: { group: "rain", primal: true }, primalSun: { group: "sun", primal: true }, winds: { group: "", primal: true }
});
export const BATTLE_TERRAINS = Object.freeze(["electric", "grassy", "misty", "psychic"]);

/** Moves que criam clima/terreno. */
export const FIELD_MOVES = Object.freeze({
  "rain-dance": { weather: "rain" }, "sunny-day": { weather: "sun" }, sandstorm: { weather: "sand" }, hail: { weather: "hail" },
  snowscape: { weather: "snow" },
  "chilly-reception": { weather: "snow" },
  "electric-terrain": { terrain: "electric" }, "grassy-terrain": { terrain: "grassy" },
  "misty-terrain": { terrain: "misty" }, "psychic-terrain": { terrain: "psychic" }
});

/** Passivas que criam clima/terreno ao entrar em batalha. */
export const FIELD_ABILITIES = Object.freeze({
  drizzle: { weather: "rain" }, drought: { weather: "sun" }, "sand-stream": { weather: "sand" }, "snow-warning": { weather: "hail" },
  "orichalcum-pulse": { weather: "sun" },
  "primordial-sea": { weather: "primalRain" }, "desolate-land": { weather: "primalSun" }, "delta-stream": { weather: "winds" },
  "electric-surge": { terrain: "electric" }, "hadron-engine": { terrain: "electric" }, "grassy-surge": { terrain: "grassy" },
  "misty-surge": { terrain: "misty" }, "psychic-surge": { terrain: "psychic" }
});

/**
 * Pode trocar o clima? Mesmo clima não reinicia; clima Primal só é trocado por outro Primal.
 * @returns {"set"|"same"|"blocked"}
 */
export function weatherChange(current, next) {
  if (current?.key === next) return "same";
  if (BATTLE_WEATHER[current?.key]?.primal && !BATTLE_WEATHER[next]?.primal) return "blocked";
  return "set";
}

/** Rodada final (inclusive) de um efeito de 5 rodadas criado na rodada `round`. */
export function fieldUntil(round) {
  return (Number(round) || 1) + FIELD_DURATION - 1;
}

/** O efeito acabou ao começar a rodada `round`? */
export function fieldExpired(entry, round) {
  return !!entry && entry.until !== null && entry.until !== undefined && Number(round) > entry.until;
}

/** Está no chão? (não Voador, sem Levitate/Eelevate, sem Air Balloon) */
export function isGrounded({ types = [], abilityKeys = new Set(), heldKeys = new Set() } = {}) {
  if (types.includes("flying")) return false;
  if (abilityKeys.has("levitate") || abilityKeys.has("eelevate")) return false;
  if (heldKeys.has("air-balloon")) return false;
  return true;
}

const lc = s => String(s ?? "").toLowerCase();
const SOLAR = new Set(["solar beam", "solar blade"]);
const QUAKE = new Set(["earthquake", "magnitude", "bulldoze"]);

/**
 * Clima e terreno no dano de um Move.
 * @param {object} c {weather, terrain, moveType, moveName, userGrounded, targetGrounded}
 * @returns {{ampPoints:number, halvings:number, noEffect:boolean, sources:string[]}}
 */
export function fieldDamageMods({ weather = "", terrain = "", moveType, moveName = "", userGrounded = true } = {}) {
  const out = { ampPoints: 0, halvings: 0, noEffect: false, sources: [] };
  const n = lc(moveName);
  const add = (src, fn) => { fn(); out.sources.push(src); };
  if (weather === "rain" || weather === "primalRain") {
    if (moveType === "water") add(weather, () => { out.ampPoints += 2; });
    if (moveType === "fire") add(weather, () => { if (weather === "primalRain") out.noEffect = true; else out.halvings += 1; });
    else if (SOLAR.has(n)) add(weather, () => { out.halvings += 1; });
  }
  if (weather === "sun" || weather === "primalSun") {
    if (moveType === "fire") add(weather, () => { out.ampPoints += 2; });
    if (moveType === "water") add(weather, () => { if (weather === "primalSun") out.noEffect = true; else out.halvings += 1; });
  }
  if ((weather === "sand" || weather === "hail") && SOLAR.has(n)) add(weather, () => { out.halvings += 1; });
  if (terrain === "electric" && moveType === "electric" && userGrounded) add("electric", () => { out.ampPoints += 1; });
  if (terrain === "grassy" && moveType === "grass") add("grassy", () => { out.ampPoints += 1; });
  if (terrain === "grassy" && QUAKE.has(n)) add("grassy", () => { out.halvings += 1; });
  if (terrain === "misty" && moveType === "dragon") add("misty", () => { out.halvings += 1; });
  if (terrain === "psychic" && moveType === "psychic") add("psychic", () => { out.ampPoints += 1; });
  return out;
}

/** Snowscape: Pokémon do tipo Gelo reduzem o dano corpo a corpo em Prof. */
export function fieldTargetReduction({ weather = "", melee = false, types = [], prof = 2 } = {}) {
  return weather === "snow" && melee && types.includes("ice") ? Number(prof) || 2 : 0;
}

/** Ventos fortes (Delta Stream): Elétrico, Gelo e Pedra não são super efetivos contra Voador. */
export function windsEffectiveness(mult, { weather = "", moveType, defTypes = [] } = {}) {
  if (weather !== "winds" || !defTypes.includes("flying") || !["electric", "ice", "rock"].includes(moveType)) return mult;
  return mult / 2;
}

/** Thunder e Hurricane acertam com garantia na chuva. */
export function fieldAutoHit({ weather = "", moveName = "" } = {}) {
  return (weather === "rain" || weather === "primalRain") && ["thunder", "hurricane"].includes(lc(moveName));
}

/** Blizzard no granizo: sem teste de resistência (dano total). */
export function fieldNoSave({ weather = "", moveName = "" } = {}) {
  return weather === "hail" && lc(moveName) === "blizzard";
}

/** Tempestade de areia: Pokémon do tipo Pedra têm vantagem nos testes de resistência. */
export function fieldSaveAdvantage({ weather = "", types = [] } = {}) {
  return weather === "sand" && types.includes("rock");
}

/**
 * Status impedidos pelo campo.
 * @returns {string|null} o motivo ("sun", "electric", "misty") ou null
 */
export function fieldBlocksStatus(status, { weather = "", terrain = "", grounded = true } = {}) {
  if (status === "frozen" && (weather === "sun" || weather === "primalSun")) return "sun";
  if (grounded && terrain === "electric" && (status === "drowsy" || status === "asleep")) return "electric";
  if (grounded && terrain === "misty" && (NON_VOLATILE.includes(status) || ["confused", "charmed", "stunned"].includes(status))) return "misty";
  return null;
}

/** Passivas que protegem do dano do clima. */
const SAND_SAFE = new Set(["sand-veil", "sand-rush", "sand-force", "overcoat", "magic-guard"]);
const HAIL_SAFE = new Set(["ice-body", "snow-cloak", "slush-rush", "overcoat", "magic-guard"]);

/** Dano do clima no início do turno (tempestade de areia e granizo): Prof do próprio Pokémon. */
export function weatherTurnDamage({ weather = "", types = [], abilityKeys = new Set(), prof = 2, heldKeys = new Set() } = {}) {
  if (heldKeys.has("safety-goggles")) return 0;
  if (weather === "sand") {
    if (types.some(t => ["rock", "steel", "ground"].includes(t)) || [...abilityKeys].some(k => SAND_SAFE.has(k))) return 0;
    return Number(prof) || 2;
  }
  if (weather === "hail") {
    if (types.includes("ice") || [...abilityKeys].some(k => HAIL_SAFE.has(k))) return 0;
    return Number(prof) || 2;
  }
  return 0;
}

/** Grassy Terrain: cura Prof no fim do turno de quem está no chão. */
export function terrainTurnHeal({ terrain = "", grounded = true, prof = 2 } = {}) {
  return terrain === "grassy" && grounded ? Number(prof) || 2 : 0;
}
