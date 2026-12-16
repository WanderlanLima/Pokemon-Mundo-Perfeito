/**
 * Recursos do Treinador que dependiam só da narrativa, agora com uso pela ficha (regras puras).
 *  - Sentidos: Místico (Fantasma/sobrenatural a 15 m, concentração de 1 minuto) e Domador de Dragões
 *    (Dragão a 60 m). Só dizem se há presença, nunca a direção.
 *  - Ações bônus com teste: Acrobata (Acrobacia CD 15 → terreno difícil sem custo até o fim do turno),
 *    Dedos Rápidos (Prestidigitação contra a Percepção de quem observa).
 *  - Mente Afiada: norte e horas até o próximo nascer/pôr do sol.
 *  - Lembretes (cartão no chat): Sorrateiro, Esquivo, Musculoso, Atenção Aguçada.
 */

/** Sentidos de presença por Especialização. */
export const SENSES = Object.freeze({
  mistico: { type: "ghost", range: 15, concentration: true },
  "domador-de-dragoes": { type: "dragon", range: 60, concentration: false }
});

/**
 * Há presença do tipo no raio? (Pokémon sem token na cena não contam.)
 * @param {{types: string[], distance: number|null}[]} around
 * @returns {{found: boolean, count: number}}
 */
export function sensePresence(around = [], { type, range } = {}) {
  const hits = around.filter(p => p.distance !== null && p.distance !== undefined && p.distance <= range
    && (p.types ?? []).includes(type));
  return { found: hits.length > 0, count: hits.length };
}

/** Ações bônus com teste de perícia. */
export const SKILL_ACTIONS = Object.freeze({
  acrobata: { skill: "acr", dc: 15 },
  "dedos-rapidos": { skill: "slt", dc: null }
});

/** Resultado do teste das ações bônus (CD fixa) — null quando a CD é de quem observa. */
export function skillActionResult(id, total) {
  const a = SKILL_ACTIONS[id];
  if (!a || a.dc === null) return null;
  return Number(total) >= a.dc;
}

/** Nascer e pôr do sol (hora do dia) usados pela Mente Afiada. */
export const SUNRISE = 6;
export const SUNSET = 18;

/**
 * Horas até o próximo nascer e pôr do sol, a partir da hora do dia (0–24, com frações).
 * @returns {{sunrise: number, sunset: number, day: boolean}}
 */
export function sunHours(hour = 12) {
  const h = ((Number(hour) % 24) + 24) % 24;
  const until = t => Math.round((((t - h) % 24) + 24) % 24 * 10) / 10 || 24;
  return { sunrise: until(SUNRISE), sunset: until(SUNSET), day: h >= SUNRISE && h < SUNSET };
}

/** Lembretes que viram cartão no chat ao usar o Talento/Habilidade. */
export const NOTE_FEATURES = Object.freeze(["sorrateiro", "esquivo", "musculoso", "atencao-agucada"]);
