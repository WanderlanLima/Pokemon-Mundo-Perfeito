/**
 * Regras da criação de Treinador (Livro de Regras, "Criando um Treinador").
 * Puras: sem Foundry, para os testes.
 */

/** Compra de pontos: começa com 8 em tudo e 27 pontos; até 13 custa 1 por ponto, 14 e 15 custam 2. */
export const POINT_BUY_TOTAL = 27;
export const POINT_BUY_MIN = 8;
export const POINT_BUY_MAX = 15;
export const POINT_BUY_COST = Object.freeze({ 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 });

/** Pontos gastos por um conjunto de valores (fora da faixa conta como inválido: Infinity). */
export function pointsSpent(scores) {
  let total = 0;
  for (const v of Object.values(scores)) {
    const c = POINT_BUY_COST[v];
    if (c === undefined) return Infinity;
    total += c;
  }
  return total;
}

/** Pode subir/descer este atributo na compra de pontos? */
export function canRaise(scores, key) {
  const v = scores[key];
  if (v >= POINT_BUY_MAX) return false;
  return pointsSpent({ ...scores, [key]: v + 1 }) <= POINT_BUY_TOTAL;
}
export const canLower = (scores, key) => scores[key] > POINT_BUY_MIN;

/** Perícias que o Treinador escolhe no 1º nível (duas). */
export const STARTING_SKILL_OPTIONS = Object.freeze(["acr", "ani", "ath", "ste", "itm", "inv", "med", "nat", "prc", "per", "slt", "sur"]);
export const STARTING_SKILL_COUNT = 2;

/**
 * Quantas perícias o jogador escolhe: as 2 de base + 1 para cada perícia repetida entre as fontes
 * ("Caso mais de uma fonte dê a mesma perícia, você pode substituí-la").
 * @param {string[][]} sources listas de perícias concedidas (Região, Origem, Especialização…)
 */
export function skillPicks(sources) {
  const seen = new Set();
  let repeated = 0;
  for (const list of sources) for (const k of new Set(list)) {
    if (seen.has(k)) repeated++;
    else seen.add(k);
  }
  return { granted: [...seen], count: STARTING_SKILL_COUNT + repeated, repeated };
}

/** Pokémon inicial: não evoluído (estágio 1) e SR 1/2 ou menos. */
export const starterEligible = ({ sr = 99, stage = 1 } = {}) => Number(sr) <= 0.5 && Number(stage || 1) <= 1;

/** Equipamento inicial do livro (além do da Origem). */
export const STARTING_GEAR = Object.freeze([
  { name: "Pokébola", quantity: 5 },
  { name: "Poção", quantity: 1 },
  { name: "Pokédex", quantity: 1 }
]);
export const STARTING_PACKS = Object.freeze(["Pacote de Aventureiro", "Pacote de Explorador", "Pacote de Socorrista", "Pacote de Biólogo", "Pacote de Mergulhador"]);

/** Dinheiro inicial: ₽1000 + ₽100 × 4d4 (a Origem Nobre fixa um valor). */
export const startingMoney = (fourD4Total, fixed = 0) => (fixed > 0 ? fixed : 1000 + 100 * fourD4Total);
