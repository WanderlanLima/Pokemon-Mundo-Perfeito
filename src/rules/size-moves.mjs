/**
 * Moves que usam escalas de tamanho no dano (Heavy Slam, Heat Crash, Low Kick, Grass Knot) e as Passivas
 * Heavy Metal (+1 escala) e Light Metal (−1 escala).
 */
export const SIZE_ORDER = Object.freeze(["tiny", "small", "medium", "large", "huge", "gargantuan"]);

/** Índice da escala, com Heavy/Light Metal. */
export function sizeIndex(size = "medium", keys = new Set()) {
  let i = SIZE_ORDER.indexOf(size);
  if (i < 0) i = 2;
  if (keys.has?.("heavy-metal")) i += 1;
  if (keys.has?.("light-metal")) i -= 1;
  return i;
}

export const SIZE_MOVES = new Set(["heavy-slam", "heat-crash", "low-kick", "grass-knot"]);

/**
 * Dados a mais (ou a menos) por escala de tamanho.
 * Heavy Slam / Heat Crash: +1 por escala que o usuário esteja acima do alvo.
 * Low Kick / Grass Knot: +1 por escala do alvo acima de médio, −1 por escala abaixo.
 */
export function sizeMoveDice(id, { userSize = "medium", targetSize = "medium", userKeys = new Set(), targetKeys = new Set() } = {}) {
  const u = sizeIndex(userSize, userKeys), t = sizeIndex(targetSize, targetKeys);
  if (id === "heavy-slam" || id === "heat-crash") return Math.max(0, u - t);
  if (id === "low-kick" || id === "grass-knot") return t - 2;
  return 0;
}
