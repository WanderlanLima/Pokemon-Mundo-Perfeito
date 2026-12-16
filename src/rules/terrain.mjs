/**
 * Movimento, terreno e queda (Livro de Regras, p. 50–53 e 62). Regras puras.
 */
import { SIZE_ORDER } from "./size-moves.mjs";

/** Tipos de terreno (comportamento "Terreno" das Regiões). water/climb: nadar/escalar sem deslocamento próprio custa o dobro. */
export const TERRAIN_KINDS = Object.freeze([
  "difficult", "hazardous", "soft", "solid", "slippery", "concealing", "wet", "muddy", "quicksand", "water", "climb"
]);

/**
 * Custo extra de um trecho (além da própria distância). Os acréscimos somam:
 * difícil +1×, rastejar (Caído) +1×, nadar/escalar sem deslocamento próprio +1×.
 * Voo e levitação ignoram o terreno difícil do chão.
 */
export function segmentExtra(distance, { difficult = false, flying = false, prone = false, swimNoSpeed = false, climbNoSpeed = false } = {}) {
  const d = Math.max(0, Number(distance) || 0);
  let k = 0;
  if (difficult && !flying) k++;
  if (prone) k++;
  if (swimNoSpeed) k++;
  if (climbNoSpeed) k++;
  return d * k;
}

/** Atravessar/ocupar o espaço de outra criatura: livre (sem terreno difícil) só com 2+ categorias de diferença. */
export function sizeGapFree(sizeA = "medium", sizeB = "medium") {
  const a = SIZE_ORDER.indexOf(sizeA), b = SIZE_ORDER.indexOf(sizeB);
  if (a < 0 || b < 0) return false;
  return Math.abs(a - b) >= 2;
}

/** Distância com altura: maior (horizontal, vertical) + metade da menor, em passos de 1,5 m. */
export function flightDistance(h, v, step = 1.5) {
  const H = Math.max(0, Number(h) || 0), V = Math.max(0, Number(v) || 0);
  const hi = Math.max(H, V), lo = Math.min(H, V);
  return hi + Math.round(lo / 2 / step) * step;
}

/** Levantar-se: metade do deslocamento (Atleta: 1,5 m). */
export const standCost = (speed, athlete = false) => (athlete ? 1.5 : Math.max(0, Number(speed) || 0) / 2);

/** Terreno perigoso: dano igual ao nível, uma vez por turno. */
export const hazardDamage = level => Math.max(1, Math.trunc(Number(level) || 1));

/** Terreno movediço: parado (menos de 1,5 m no turno) fica Impedido. */
export const quicksandStuck = moved => (Number(moved) || 0) < 1.5 - 0.01;

/** Salto (p. 52): distância e altura pela FOR; sem 3 m de corrida, metade. */
export function jumpDistances(strMod = 0, { running = true } = {}) {
  const s = Math.max(0, Math.trunc(Number(strMod) || 0));
  const f = running ? 1 : 0.5;
  return { long: (2 + s) * f, high: (1 + 0.5 * s) * f };
}

/**
 * Queda (p. 62): a partir do maior entre 3 m e a altura de salto, 1d6; +1d6 a cada 3 m completos
 * além disso; máximo 20d6. Terreno macio: metade do dano.
 */
export function fallDice(height, strMod = 0) {
  const h = Math.max(0, Number(height) || 0);
  const start = Math.max(3, jumpDistances(strMod).high);
  if (h + 0.01 < start) return 0;
  return Math.min(20, 1 + Math.floor((h - start) / 3 + 0.001));
}

/** Terreno molhado: Elétrico de alvo único espalha a 1,5 m (DES CD 10, metade); Gelo: FOR CD 10 ou Impedido. */
export const WET = Object.freeze({ spreadRadius: 1.5, spreadDC: 10, iceDC: 10 });
/** Terreno lamacento: Elétrico pela metade. */
export const mudFactor = (moveType, kinds) => (moveType === "electric" && kinds?.has?.("muddy") ? 0.5 : 1);
