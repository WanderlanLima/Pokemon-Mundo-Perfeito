/**
 * Concentração (Livro de Regras, p. 60; Preparar p. 50; Pokébola p. 51; Confuso p. 70; Sufocado p. 72). Regras puras.
 */

/** CD do teste de CON ao sofrer dano: 10 ou metade do dano, o que for maior. */
export const concentrationDC = damage => Math.max(10, Math.floor((Number(damage) || 0) / 2));

/** Condições que deixam incapacitado e quebram a concentração. */
export const CONCENTRATION_BREAKERS = Object.freeze(["incapacitated", "stunned", "petrified", "asleep", "frozen", "fainted", "fascinated"]);

/** Quebra pela condição? (humano paralisado também fica incapacitado) */
export function breaksConcentration(statuses = [], { human = false } = {}) {
  const s = new Set(statuses);
  return CONCENTRATION_BREAKERS.find(k => s.has(k)) ?? (human && s.has("paralyzed") ? "paralyzed" : null);
}

/** Rodadas da duração ("1 rodada, Concentração" → 1); sem número = até o fim do combate (null). */
export function concentrationRounds(duration = "") {
  const m = String(duration).match(/(\d+)\s*rodada/i);
  return m ? Number(m[1]) : null;
}

/** A concentração venceu pela duração? (no início do turno de quem concentra) */
export const concentrationExpired = ({ startRound, rounds, round }) => rounds !== null && rounds !== undefined && round >= startRound + rounds;

/** Uproar: raio que acorda e impede de dormir (9 m). */
export const UPROAR_RADIUS_M = 9;
/** Condições que o Uproar impede. */
export const UPROAR_BLOCKS = Object.freeze(["asleep", "drowsy"]);
