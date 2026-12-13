/**
 * Mudanças de Status (estágios −6 a +6) — Livro de Regras, "Mudanças de Status".
 */
import { clamp } from "./core.mjs";

export const STAGE_KEYS = Object.freeze(["atk", "spa", "def", "spd", "spe", "acc", "eva", "crit"]);
export const STAGE_MIN = -6;
export const STAGE_MAX = 6;

/** Soma uma mudança a um estágio, limitado a −6..+6. Margem de Crítico nunca fica negativa. */
export function addStage(key, current, delta) {
  const next = clamp((Number(current) || 0) + (Number(delta) || 0), STAGE_MIN, STAGE_MAX);
  return key === "crit" ? Math.max(0, next) : next;
}

/** Estágios vazios. */
export function emptyStages() {
  return Object.fromEntries(STAGE_KEYS.map(k => [k, 0]));
}

/**
 * Bônus de dano do atacante: Ataque (corpo a corpo) ou At. Especial (à distância — tudo que não é
 * corpo a corpo, incluindo Moves com teste de resistência). Usa a Prof do atacante.
 * Num crítico, estágios negativos do atacante são ignorados.
 */
export function attackerDamageBonus(stages = {}, { melee, prof, crit = false }) {
  let n = Number(melee ? stages.atk : stages.spa) || 0;
  if (crit && n < 0) n = 0;
  return n * prof;
}

/**
 * Redução de dano do defensor: Defesa (corpo a corpo) ou Def. Especial (à distância).
 * Usa a Prof de quem tem o estágio. Positivo reduz o dano; negativo aumenta.
 * Num crítico, estágios positivos do defensor são ignorados.
 */
export function defenderDamageReduction(stages = {}, { melee, prof, crit = false }) {
  let n = Number(melee ? stages.def : stages.spd) || 0;
  if (crit && n > 0) n = 0;
  return n * prof;
}

/** Precisão: ±n no ataque e na CD dos Moves. */
export function accuracyBonus(stages = {}) {
  return Number(stages.acc) || 0;
}

/** Evasão: ±n na CA e nos testes de resistência. */
export function evasionBonus(stages = {}, { crit = false } = {}) {
  const n = Number(stages.eva) || 0;
  return crit && n > 0 ? 0 : n;
}

/** Velocidade: ±1,5 m por estágio (todos os deslocamentos) e ±Prof×n na iniciativa. */
export function speedModifiers(stages = {}, prof = 2) {
  const n = Number(stages.spe) || 0;
  return { meters: n * 1.5, initiative: n * prof };
}

/**
 * Faixa de crítico. Ataques: crítico com d20 ≥ (20 − 3×estágio).
 * Testes de resistência (o crítico é do alvo que falha): d20 ≤ (1 + 3×estágio).
 */
export function critRange(stages = {}, base = 20) {
  const n = Math.max(0, Number(stages.crit) || 0);
  return Math.max(2, base - 3 * n);
}

export function saveFumbleRange(stages = {}) {
  const n = Math.max(0, Number(stages.crit) || 0);
  return Math.min(19, 1 + 3 * n);
}

/** Aplica uma lista de mudanças [{stat, delta}] a um objeto de estágios (retorna novo objeto). */
export function applyStageChanges(stages = {}, changes = []) {
  const out = { ...emptyStages(), ...stages };
  for (const { stat, delta } of changes) {
    if (!STAGE_KEYS.includes(stat)) continue;
    out[stat] = addStage(stat, out[stat], delta);
  }
  return out;
}
