/**
 * Agarrão, Empurrão e Arremesso (Livro de Regras, p. 53–54). Regras puras.
 */
import { SIZE_ORDER } from "./size-moves.mjs";
import { jumpDistances } from "./terrain.mjs";

const idx = s => Math.max(0, SIZE_ORDER.indexOf(s ?? "medium"));

/** O alvo tem no máximo uma categoria acima (Agarrar e Empurrar fora de Moves). */
export const sizeAllows = (userSize, targetSize) => idx(targetSize) <= idx(userSize) + 1;

/** Fantasma é imune ao agarrão, ao empurrão e ao dano de arremesso, salvo quem faz ser Fantasma ou Sombrio. */
export function ghostImmune(targetTypes = [], userTypes = []) {
  const t = new Set(targetTypes), u = new Set(userTypes);
  return t.has("ghost") && !u.has("ghost") && !u.has("dark");
}

/** Teste resistido: quem age precisa superar; empate mantém como estava. */
export const contestWon = (actorTotal, defenderTotal) => Number(actorTotal) > Number(defenderTotal);

/**
 * Limite de deslocamento arrastando (p. 54): metade do deslocamento com o mesmo tamanho,
 * ±3 m por categoria de diferença; nunca acima do deslocamento normal nem abaixo de 0.
 * Com duas criaturas, use a maior.
 */
export function dragLimit(speed, userSize, heldSizes = []) {
  const s = Math.max(0, Number(speed) || 0);
  if (!heldSizes.length) return s;
  const biggest = Math.max(...heldSizes.map(idx));
  const v = s / 2 + 3 * (idx(userSize) - biggest);
  return Math.max(0, Math.min(s, v));
}

/** Quantas criaturas pode agarrar: 2 se todas forem 2+ categorias menores, senão 1. */
export function grappleSlots(userSize, heldSizes = []) {
  const small = heldSizes.every(s => idx(userSize) - idx(s) >= 2);
  return small ? 2 : 1;
}

/** Distância do arremesso: salto em distância sem corrida exigida; contra a vontade, metade. */
export const throwDistance = (strMod, { unwilling = false } = {}) => jumpDistances(strMod, { running: true }).long / (unwilling ? 2 : 1);

/** Dados do dano do arremesso: 1d6 + 1d6 por categoria em que o arremessado é maior que o alvo. */
export const throwDice = (thrownSize, targetSize) => 1 + Math.max(0, idx(thrownSize) - idx(targetSize));

/** Ataque desarmado do Treinador: 1d4 + FOR. */
export const UNARMED_DIE = "1d4";
