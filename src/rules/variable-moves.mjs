/**
 * Moves de tipo variável (Judgment, Techno Blast, Multi-Attack, Weather Ball, Terrain Pulse, Natural Gift,
 * Revelation Dance, Tera Blast, Ivy Cudgel, Raging Bull) e restos do campo de batalha
 * (Thunder/Hurricane no sol, Psychic Terrain sem ações bônus).
 */

const TYPES = ["normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison", "ground", "flying", "psychic",
  "bug", "rock", "ghost", "dragon", "dark", "steel", "fairy"];

/** Nomes das Placas de Arceus, dos Drives e palavras em pt-BR → tipo (o item segurado é genérico no compêndio). */
const NAME_TYPES = [
  [/flame|fire|fogo|burn|queima/i, "fire"], [/splash|water|água|agua|douse|encharc/i, "water"],
  [/zap|electric|elétric|eletric|shock|choque/i, "electric"], [/meadow|grass|grama/i, "grass"],
  [/icicle|ice\b|gelo|chill|congel/i, "ice"], [/fist|fighting|lutador/i, "fighting"], [/toxic|poison|venen/i, "poison"],
  [/earth|ground|terra\b/i, "ground"], [/sky|flying|voador/i, "flying"], [/mind|psychic|psíquic|psiquic/i, "psychic"],
  [/insect|bug|inseto/i, "bug"], [/stone|rock|pedra/i, "rock"], [/spooky|ghost|fantasma/i, "ghost"],
  [/draco|dragon|dragão|dragao/i, "dragon"], [/dread|dark|sombri/i, "dark"], [/iron|steel|aço|aco\b/i, "steel"],
  [/pixie|fairy|fada/i, "fairy"]
];

/** Tipo indicado pelo nome de um item ("Flame Plate", "Burn Drive", "Fire Memory", "Placa de Fogo"…). */
export function typeFromName(name = "") {
  for (const [re, type] of NAME_TYPES) if (re.test(name)) return type;
  return null;
}

const DRIVES = { fire: true, ice: true, water: true, electric: true };

/** Weather Ball: clima → tipo (com clima, dados dobrados). */
const WEATHER_TYPE = { sun: "fire", primalSun: "fire", rain: "water", primalRain: "water", sand: "rock", hail: "ice", snow: "ice", winds: "normal" };
/** Terrain Pulse: terreno → tipo (no chão, dados dobrados). */
const TERRAIN_TYPE = { electric: "electric", grassy: "grass", misty: "fairy", psychic: "psychic" };

/** Natural Gift: berry → [tipo, faixa de dano 1–3]. */
export const NATURAL_GIFT = Object.freeze({
  "chilan-berry": ["normal", 1],
  "cheri-berry": ["fire", 1], "occa-berry": ["fire", 1],
  "chesto-berry": ["water", 1], "passho-berry": ["water", 1],
  "pecha-berry": ["electric", 1], "wacan-berry": ["electric", 1],
  "rawst-berry": ["grass", 1], "rindo-berry": ["grass", 1], "liechi-berry": ["grass", 2],
  "aspear-berry": ["ice", 1], "yache-berry": ["ice", 1], "pomeg-berry": ["ice", 2], "ganlon-berry": ["ice", 3],
  "leppa-berry": ["fighting", 1], "chople-berry": ["fighting", 1], "kelpsy-berry": ["fighting", 2], "salac-berry": ["fighting", 3],
  "oran-berry": ["poison", 1], "kebia-berry": ["poison", 1], "qualot-berry": ["poison", 2], "petaya-berry": ["poison", 3],
  "persim-berry": ["ground", 1], "shuca-berry": ["ground", 1], "hondew-berry": ["ground", 2], "apicot-berry": ["ground", 3],
  "lum-berry": ["flying", 1], "coba-berry": ["flying", 1], "grepa-berry": ["flying", 2], "lansat-berry": ["flying", 3],
  "sitrus-berry": ["psychic", 1], "payapa-berry": ["psychic", 1], "starf-berry": ["psychic", 3],
  "figy-berry": ["bug", 1], "tanga-berry": ["bug", 1], "enigma-berry": ["bug", 3],
  "wiki-berry": ["rock", 1], "charti-berry": ["rock", 1], "micle-berry": ["rock", 3],
  "mago-berry": ["ghost", 1], "kasib-berry": ["ghost", 1], "custap-berry": ["ghost", 3],
  "aguav-berry": ["dragon", 1], "haban-berry": ["dragon", 1],
  "iapapa-berry": ["dark", 1], "colbur-berry": ["dark", 1], "maranga-berry": ["dark", 3],
  "razz-berry": ["steel", 1], "babiri-berry": ["steel", 1],
  "kee-berry": ["fairy", 3]
});

/** Dados do Natural Gift por faixa e nível. */
const NG_TIERS = {
  1: { 1: "2d6", 5: "3d6", 10: "3d8", 17: "5d6" },
  2: { 1: "2d8", 5: "2d10", 10: "3d10", 17: "3d12" },
  3: { 1: "4d4", 5: "4d4", 10: "4d6", 17: "4d8" }
};

export function tierDice(tiers, level = 1) {
  let out = null;
  for (const [lv, d] of Object.entries(tiers).sort((a, b) => Number(a[0]) - Number(b[0]))) if (Number(level) >= Number(lv)) out = d;
  return out;
}

export function naturalGiftDice(berry, level = 1) {
  const e = NATURAL_GIFT[berry];
  return e ? tierDice(NG_TIERS[e[1]], level) : null;
}

/**
 * Hidden Power: d20 de tipo (tabela do livro em duas colunas: 1–10 e 11–20); 19 e 20 = role de novo.
 */
export const HIDDEN_POWER_TABLE = Object.freeze([
  "normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison", "ground", "flying",
  "psychic", "bug", "rock", "ghost", "dragon", "dark", "steel", "fairy", null, null
]);
/** Tipo do Hidden Power pelo d20 (null = rolar de novo). */
export const hiddenPowerType = d20 => HIDDEN_POWER_TABLE[(Number(d20) || 1) - 1] ?? null;

export const VARIABLE_MOVES = new Set(["hidden-power", "judgment", "techno-blast", "multi-attack", "weather-ball", "terrain-pulse", "natural-gift",
  "revelation-dance", "tera-blast", "ivy-cudgel", "raging-bull"]);

/**
 * Tipo do Move variável.
 * @param {string} id
 * @param {object} o {heldKeys:Set, heldNames:object (key→nome), weather, terrain, grounded, userTypes, tera, species}
 * @returns {null|{type:string, doubleDice?:boolean, dice?:string, berry?:string, source:string, fail?:string}}
 */
export function variableMoveType(id, {
  heldKeys = new Set(), heldNames = {}, weather = "", terrain = "", grounded = true, userTypes = [], tera = null, species = "", level = 1,
  hiddenPower = null
} = {}) {
  const primary = userTypes[0] ?? "normal";
  switch (id) {
    case "hidden-power":
      return hiddenPower ? { type: hiddenPower, source: "d20" } : null;
    case "judgment": {
      if (!heldKeys.has("arceus-plate")) return null;
      return { type: typeFromName(heldNames["arceus-plate"]) ?? primary, source: "arceus-plate" };
    }
    case "multi-attack": {
      // "do seu tipo atual": o Disco de Memória muda o tipo do Silvally.
      const t = heldKeys.has("memory-disc") ? typeFromName(heldNames["memory-disc"]) : null;
      return { type: t ?? primary, source: heldKeys.has("memory-disc") ? "memory-disc" : "type" };
    }
    case "techno-blast": {
      if (!heldKeys.has("genesect-drives")) return null;
      const t = typeFromName(heldNames["genesect-drives"]);
      return t && DRIVES[t] ? { type: t, source: "genesect-drives" } : null;
    }
    case "weather-ball": {
      const t = WEATHER_TYPE[weather];
      return t ? { type: t, doubleDice: true, source: "weather" } : null;
    }
    case "terrain-pulse": {
      const t = grounded ? TERRAIN_TYPE[terrain] : null;
      return t ? { type: t, doubleDice: true, source: "terrain" } : null;
    }
    case "natural-gift": {
      const berry = [...heldKeys].find(k => NATURAL_GIFT[k]);
      if (!berry) return { type: "normal", fail: "noBerry", source: "berry" };
      return { type: NATURAL_GIFT[berry][0], dice: naturalGiftDice(berry, level), berry, source: "berry" };
    }
    case "revelation-dance":
      return species.startsWith("oricorio") ? { type: primary, source: "form" } : null;
    case "tera-blast":
      return tera ? { type: tera, source: "tera" } : null;
    case "ivy-cudgel":
      return species.startsWith("ogerpon") && userTypes[1] ? { type: userTypes[1], source: "form" } : null;
    case "raging-bull":
      return species.startsWith("tauros-paldea") ? { type: userTypes.at(-1), source: "form" } : null;
    default: return null;
  }
}

/** Thunder e Hurricane sob sol intenso: −5 em vez de −3 (−2 extra). */
export function sunAccuracyPenalty(id, weather = "") {
  return ["thunder", "hurricane"].includes(id) && (weather === "sun" || weather === "primalSun") ? -2 : 0;
}

/** Psychic Terrain: quem está no chão não usa ações bônus. */
export const psychicTerrainBlocks = ({ terrain = "", grounded = true, activation = "" } = {}) =>
  terrain === "psychic" && grounded && activation === "bonus";

export const isType = t => TYPES.includes(t);
