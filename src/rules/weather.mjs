/**
 * Clima — Livro de Regras, "Clima". Tabela d100 por estação; os tipos afetados
 * rolam o dano 2× e ficam com o maior (regra opcional = 1 Ponto de Amplificação).
 */
const SUN = ["grass", "ground", "fire"];
const SUN_WIND = [...SUN, "flying", "dragon", "psychic"];
const CLOUD = ["normal", "rock", "fairy", "fighting", "poison"];
const CLOUD_WIND = [...CLOUD, "flying", "dragon", "psychic"];
const FOG = ["dark", "ghost"];
const RAIN = ["water", "electric", "bug"];
const SNOW = ["ice", "steel"];

export const WEATHER = Object.freeze({
  sunCalm: { name: "Sol Forte, Calmo", types: SUN },
  sunWindy: { name: "Sol Forte, Ventoso", types: SUN_WIND },
  cloudyCalm: { name: "Nublado, Calmo", types: CLOUD },
  cloudyWindy: { name: "Nublado, Ventoso", types: CLOUD_WIND },
  foggy: { name: "Nebuloso", types: FOG },
  drizzle: { name: "Garoa Leve", types: RAIN },
  heavyRain: { name: "Chuva Forte", types: RAIN },
  storm: { name: "Tempestade Perigosa", types: RAIN },
  lightSnow: { name: "Neve Leve", types: SNOW },
  blizzard: { name: "Nevasca Forte", types: SNOW },
  snowstorm: { name: "Tempestade de Neve", types: SNOW },
  hail: { name: "Granizo", types: [], rangedDisadvantage: true, ignores: ["ice"] },
  sandstorm: { name: "Tempestade de Areia", types: [], rangedDisadvantage: true, ignores: ["ground", "rock", "steel"] }
});

/** Faixas d100 por estação. */
export const WEATHER_TABLES = Object.freeze({
  springSummer: [[25, "sunCalm"], [35, "sunWindy"], [65, "cloudyCalm"], [75, "cloudyWindy"], [80, "foggy"], [90, "drizzle"], [99, "heavyRain"], [100, "storm"]],
  autumnWinter: [[15, "sunCalm"], [25, "sunWindy"], [40, "cloudyCalm"], [50, "cloudyWindy"], [60, "foggy"], [70, "drizzle"], [80, "heavyRain"], [90, "lightSnow"], [99, "blizzard"], [100, "snowstorm"]]
});

export function weatherFromRoll(season, d100) {
  const table = WEATHER_TABLES[season] ?? WEATHER_TABLES.springSummer;
  return table.find(([max]) => d100 <= max)?.[1] ?? table.at(-1)[1];
}

/** O clima favorece o tipo do Move? */
export function weatherBoosts(weatherKey, moveType) {
  return !!WEATHER[weatherKey]?.types.includes(moveType);
}

/** Granizo/Tempestade de Areia naturais: ataques à distância com desvantagem. */
export function weatherRangedDisadvantage(weatherKey) {
  return !!WEATHER[weatherKey]?.rangedDisadvantage;
}
