/**
 * Captura — Livro de Regras, "Arremessar Pokébola".
 * Teste: 1d20 + 2×Prof + bônus da Pokébola contra
 * CD = 10 + ⌊SR base⌋ + nível + ⌊PV atual / 10⌋.
 */

/** Status que dão vantagem no arremesso. */
export const CAPTURE_ADVANTAGE_STATUSES = Object.freeze([
  "poisoned", "badlyPoisoned", "burned", "paralyzed", "frozen", "drowsy", "asleep", "confused", "charmed", "restrained"
]);

export function captureDC({ sr = 0, level = 1, hp = 0 }) {
  return 10 + Math.floor(Number(sr) || 0) + (Number(level) || 0) + Math.floor(Math.max(0, Number(hp) || 0) / 10);
}

export function captureBonus({ prof = 2, ballBonus = 0, misc = 0, profMult = 2 }) {
  // Colecionador Pokémon: Prof ×3 em vez de ×2.
  return profMult * prof + (Number(ballBonus) || 0) + (Number(misc) || 0);
}

export function captureHasAdvantage(statuses = []) {
  return [...statuses].some(s => CAPTURE_ADVANTAGE_STATUSES.includes(s));
}

/** Lê o bônus de uma Pokébola a partir do texto de efeito ("+5 para Rolagens de Captura"). */
export function ballBonusFromText(text = "") {
  const m = String(text).match(/^\s*([+-]\s*\d+)\s*(para|nas?)\s+Rolagens de Captura\.?\s*$/i);
  return m ? Number(m[1].replace(/\s/g, "")) : null;
}

/** XP de captura = 1/5 do XP normal (arredondado para baixo). */
export function captureXP(xp) {
  return Math.floor((Number(xp) || 0) / 5);
}

export function captureSucceeds(total, dc) {
  return total >= dc;
}
