/**
 * Reprodução, ovos e pesca — Livro de Regras, "Reprodução e Ovos" e "Pescaria".
 */
import { srKey } from "./xp.mjs";

/** CD da reprodução pela soma da Lealdade dos pais (2 → 16, 3 → 14, 4+ → 10; menos de 2 não reproduz). */
export function breedingDC(totalLoyalty) {
  if (totalLoyalty >= 4) return 10;
  if (totalLoyalty === 3) return 14;
  if (totalLoyalty === 2) return 16;
  return null;
}

/** Os pais podem reproduzir? Mesmo Treinador, Lealdade ≥ +1, gêneros opostos e grupo de ovo em comum (Ditto é exceção). */
export function canBreed(a, b) {
  if (!a || !b || a.trainer !== b.trainer) return { ok: false, reason: "trainer" };
  if (a.loyalty < 1 || b.loyalty < 1) return { ok: false, reason: "loyalty" };
  const ditto = a.isDitto || b.isDitto;
  if (!ditto) {
    if (!a.gender || !b.gender || a.gender === b.gender || [a.gender, b.gender].includes("genderless")) return { ok: false, reason: "gender" };
    const shared = (a.eggGroups ?? []).some(g => (b.eggGroups ?? []).includes(g));
    if (!shared) return { ok: false, reason: "eggGroup" };
  }
  if ((a.eggGroups ?? []).includes("Desconhecido") || (b.eggGroups ?? []).includes("Desconhecido")) return { ok: false, reason: "eggGroup" };
  return { ok: true, dc: breedingDC(a.loyalty + b.loyalty) };
}

/** Tempo de eclosão pelo SR do filhote (1/8 → 125 … 15 → 2000). */
export const HATCH_TIME = Object.freeze({
  "1/8": 125, "1/4": 250, "1/2": 500, 1: 600, 2: 700, 3: 800, 4: 900, 5: 1000, 6: 1100, 7: 1200,
  8: 1300, 9: 1400, 10: 1500, 11: 1600, 12: 1700, 13: 1800, 14: 1900, 15: 2000
});

export function hatchTime(sr) {
  return HATCH_TIME[srKey(sr)] ?? 600;
}

/** Estatísticas do ovo (bloco do livro). */
export const EGG_STATS = Object.freeze({ size: "small", ac: 8, hp: 10, abilities: 8 });

/* ---------------------------------------------------------------- Pesca */

export const RODS = Object.freeze({
  old: { maxSR: 5, strBonus: 0, captureDCReduction: 5 },
  good: { maxSR: 10, strBonus: 1, captureDCReduction: 10 },
  super: { maxSR: Infinity, strBonus: 2, captureDCReduction: 15 }
});

/**
 * CD do teste de Sobrevivência para fisgar, por local e vara.
 * Retorna { dc, advantage, guaranteed }.
 */
export function fishingDC(location, rod) {
  const table = {
    river: { old: { dc: 10, advantage: true }, good: { dc: 10 }, super: { guaranteed: true } },
    lake: { old: { dc: 15 }, good: { dc: 10 }, super: { dc: 5 } },
    beach: { old: { dc: 20 }, good: { dc: 15 }, super: { dc: 10 } },
    ocean: { old: { dc: 25 }, good: { dc: 20 }, super: { dc: 15 } }
  };
  const cell = table[location]?.[rod];
  if (!cell) return null;
  return { dc: cell.dc ?? 0, advantage: !!cell.advantage, guaranteed: !!cell.guaranteed };
}

/** Puxar: 3 testes resistidos de Força, precisa vencer 2 (1 se o fisgar foi crítico). */
export function reelSucceeded(wins, { critical = false } = {}) {
  return wins >= (critical ? 1 : 2);
}

/** Tempo de pesca: 1d6 × 5 minutos. Até 3 tentativas por local por dia. */
export const FISHING_TIME = "1d6 * 5";
export const FISHING_TRIES_PER_DAY = 3;
