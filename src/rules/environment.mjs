/**
 * Ambiente (Livro de Regras, p. 62–63, 68, 71): queda, asfixia, Sufocado, luz e visão, clima natural.
 */
import { jumpDistances } from "./terrain.mjs";

/* Queda ---------------------------------------------------------------------------------------- */

/**
 * Dados da queda. Líquido profundo: a altura segura triplica (9 m ou 3× o salto em altura).
 * @returns {number} quantidade de d6 (0 = sem dano)
 */
export function fallDiceIn(height, strMod = 0, { liquid = false } = {}) {
  const h = Math.max(0, Number(height) || 0);
  const k = liquid ? 3 : 1;
  const start = Math.max(3 * k, jumpDistances(strMod).high * k);
  if (h + 0.01 < start) return 0;
  return Math.min(20, 1 + Math.floor((h - start) / 3 + 0.001));
}

/** Amortecer Queda (CD 15) / entrar no líquido (CD 10): −1d6, mais 1d6 a cada 5 acima da CD. */
export function cushionDice(total, dc) {
  const t = Number(total) || 0;
  if (t < dc) return 0;
  return 1 + Math.floor((t - dc) / 5);
}

/** Profundidade no líquido: sem dano, 1,5 m + 1,5 m a cada 10 m de altura; com dano, 1,5 m. */
export const sinkDepth = (height, damaged) => (damaged ? 1.5 : 1.5 + 1.5 * Math.floor((Number(height) || 0) / 10));

/** Queda livre: até 150 m por turno. */
export const FREE_FALL_PER_TURN = 150;

/* Asfixia -------------------------------------------------------------------------------------- */

/** Fôlego: 1 + mod. CON minutos (mínimo 30 s), em segundos. */
export const breathSeconds = conMod => Math.max(30, (1 + (Number(conMod) || 0)) * 60);
/** Sem ar: aguenta rodadas iguais ao mod. CON (mínimo 1); no início do turno seguinte cai a 0 PV. */
export const chokeRounds = conMod => Math.max(1, Number(conMod) || 0);
/** Sufocado: intervalo do teste de exaustão = 1 + mod. CON minutos (mínimo 1), em segundos. */
export const suffocateInterval = conMod => Math.max(1, 1 + (Number(conMod) || 0)) * 60;

/* Sentidos ------------------------------------------------------------------------------------- */

const SENSE_NAMES = [
  ["darkvision", /vis[aã]o\s+no\s+escuro/i],
  ["truesight", /vis[aã]o\s+verdadeira/i],
  ["blindsight", /percep[cç][aã]o\s+[àa]s\s+cegas/i],
  ["tremorsense", /sentido\s+s[ií]smico/i]
];

/** "Visão no Escuro 18m, Visão Verdadeira 30m" → { darkvision: 18, truesight: 30 } (metros). */
export function parseSenses(text = "") {
  const out = {};
  for (const part of String(text ?? "").split(/[,;\n]+/)) {
    for (const [key, re] of SENSE_NAMES) {
      if (!re.test(part)) continue;
      const m = part.match(/(\d+(?:[.,]\d+)?)\s*(m|metros?|p[eé]s|ft)?/i);
      let v = m ? Number(m[1].replace(",", ".")) : 0;
      if (m && /p[eé]s|ft/i.test(m[2] ?? "")) v = Math.round(v * 0.3 * 10) / 10;
      out[key] = Math.max(out[key] ?? 0, v);
    }
  }
  return out;
}

/* Luz ------------------------------------------------------------------------------------------ */

export const LIGHT_LEVELS = Object.freeze(["bright", "dim", "dark"]);

/**
 * Como a criatura enxerga um ponto com esta luz, a esta distância.
 * @returns {"bright"|"dim"|"dark"} luz efetiva (dark = efetivamente cega para ver aquilo)
 */
export function effectiveLight(light, senses = {}, distance = 0) {
  if (light === "bright") return "bright";
  const within = r => (Number(r) || 0) > 0 && distance <= r + 0.01;
  if (within(senses.truesight) || within(senses.blindsight)) return "bright";
  if (light === "dark" && within(senses.darkvision)) return "dim";
  return light;
}

/** Percebe o Invisível (tangível): percepção às cegas ou visão verdadeira no alcance. */
export const seesInvisible = (senses = {}, distance = 0) =>
  ["truesight", "blindsight"].some(k => (Number(senses[k]) || 0) > 0 && distance <= senses[k] + 0.01);

/**
 * Ataque com luz: o atacante não enxerga o alvo (escuridão efetiva) → desvantagem; o alvo não enxerga
 * o atacante → vantagem.
 */
export function lightAttackMods({ attackerSees = "bright", targetSees = "bright" } = {}) {
  return { dis: attackerSees === "dark" ? 1 : 0, adv: targetSees === "dark" ? 1 : 0 };
}

/* Clima natural (p. 68) ------------------------------------------------------------------------- */

/** Visibilidade do granizo/areia natural pela intensidade: 9, 6 ou 3 m. */
export const NATURAL_VISIBILITY = Object.freeze({ light: 9, moderate: 6, heavy: 3 });

/** Vantagem nos testes de resistência contra o clima natural: Gelo (granizo); Terra/Pedra/Aço (areia). */
export function naturalWeatherSaveAdv(weather, types = []) {
  const t = new Set(types);
  if (weather === "hail" || weather === "snow") return t.has("ice");
  if (weather === "sandstorm") return t.has("ground") || t.has("rock") || t.has("steel");
  return false;
}
