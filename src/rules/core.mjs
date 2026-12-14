/**
 * Regras centrais puras (sem dependência do Foundry) — Livro de Regras, cap. "Como Jogar"
 * e "Atributos, Perícias e Características Básicas".
 */

/** Modificador de atributo: (valor - 10) / 2, arredondado para baixo. */
export function abilityMod(score) {
  return Math.floor((Number(score) - 10) / 2);
}

/** Limita um número a [min, max]. */
export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/** Formata modificador com sinal: 2 → "+2", -1 → "-1", 0 → "+0". */
export function signed(n) {
  n = Number(n) || 0;
  return n >= 0 ? `+${n}` : `${n}`;
}

/**
 * Converte o nível de proficiência de uma perícia em multiplicador.
 * 0 = não treinado, 1 = proficiente, 2 = especialista.
 */
export function proficiencyMultiplier(level) {
  return [0, 1, 2][clamp(Number(level) || 0, 0, 2)];
}

/**
 * Custo do sistema de compra de pontos (27 pontos, atributos de 8 a 15 antes da Região).
 * Até 13 custa 1 por aumento; 13→14 e 14→15 custam 2 cada.
 */
export const POINT_BUY = Object.freeze({ budget: 27, min: 8, max: 15 });

export function pointBuyCost(score) {
  score = Number(score);
  if (score < POINT_BUY.min || score > POINT_BUY.max) return NaN;
  let cost = Math.min(score, 13) - 8;
  if (score > 13) cost += (score - 13) * 2;
  return cost;
}

export function pointBuyTotal(scores) {
  return Object.values(scores).reduce((sum, s) => sum + pointBuyCost(s), 0);
}

/**
 * Fórmula de rolagem d20 com vantagem/desvantagem.
 * @param {number} mode  1 = vantagem, -1 = desvantagem, 0 = normal
 */
export function d20Term(mode = 0, rerollBelow = 0) {
  // rerollBelow = N: rola de novo (uma vez) resultados de 1 até N (ex.: Kalos, "Bonne Chance").
  const r = rerollBelow > 0 ? `r<${rerollBelow + 1}` : "";
  if (mode > 0) return `2d20${r}kh`;
  if (mode < 0) return `2d20${r}kl`;
  return `1d20${r}`;
}
