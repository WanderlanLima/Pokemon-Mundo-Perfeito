/**
 * Lembretes de Passivas que dependem da narrativa ou de escolha do jogador (o sistema só avisa).
 */

/** Moves que drenam PV (Triage). */
export const DRAIN_MOVES = new Set([
  "absorb", "mega-drain", "giga-drain", "drain-punch", "leech-life", "horn-leech", "parabolic-charge",
  "draining-kiss", "oblivion-wing", "dream-eater", "bitter-blade", "matcha-gotcha"
]);

/**
 * Passivas a lembrar no card do Move.
 * @returns {string[]} chaves
 */
export function moveReminders(keys, { identifier = "", moveType = "", status = false, healing = false, fullHP = false } = {}) {
  const out = [];
  if (keys.has("prankster") && status) out.push("prankster");
  if (keys.has("gale-wings") && moveType === "flying" && fullHP) out.push("gale-wings");
  if (keys.has("triage") && (healing || DRAIN_MOVES.has(identifier))) out.push("triage");
  if (keys.has("gulp-missile") && (identifier === "surf" || identifier === "dive")) out.push("gulp-missile");
  return out;
}

/** Truant: a partir da entrada, age num turno e fica parado no seguinte (turno 1 = age). */
export function truantLoafs(turn) {
  return turn > 0 && turn % 2 === 0;
}
