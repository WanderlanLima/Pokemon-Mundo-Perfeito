/**
 * Efetividade de tipos — Livro de Regras, "Tabela de super Efetivos / não Efetivos".
 * O livro traz a tabela como imagem; usamos a tabela canônica de 18 tipos (Gen 6+),
 * que é a mesma reproduzida no livro.
 */

export const TYPES = Object.freeze([
  "normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison", "ground",
  "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark", "steel", "fairy"
]);

/** Ataque → { defensor: multiplicador } (só o que difere de 1). */
const CHART = {
  normal: { rock: 0.5, ghost: 0, steel: 0.5 },
  fire: { fire: 0.5, water: 0.5, grass: 2, ice: 2, bug: 2, rock: 0.5, dragon: 0.5, steel: 2 },
  water: { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
  electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
  grass: { fire: 0.5, water: 2, grass: 0.5, poison: 0.5, ground: 2, flying: 0.5, bug: 0.5, rock: 2, dragon: 0.5, steel: 0.5 },
  ice: { fire: 0.5, water: 0.5, grass: 2, ice: 0.5, ground: 2, flying: 2, dragon: 2, steel: 0.5 },
  fighting: { normal: 2, ice: 2, poison: 0.5, flying: 0.5, psychic: 0.5, bug: 0.5, rock: 2, ghost: 0, dark: 2, steel: 2, fairy: 0.5 },
  poison: { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0, fairy: 2 },
  ground: { fire: 2, electric: 2, grass: 0.5, poison: 2, flying: 0, bug: 0.5, rock: 2, steel: 2 },
  flying: { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
  psychic: { fighting: 2, poison: 2, psychic: 0.5, dark: 0, steel: 0.5 },
  bug: { fire: 0.5, grass: 2, fighting: 0.5, poison: 0.5, flying: 0.5, psychic: 2, ghost: 0.5, dark: 2, steel: 0.5, fairy: 0.5 },
  rock: { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
  ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
  dragon: { dragon: 2, steel: 0.5, fairy: 0 },
  dark: { fighting: 0.5, psychic: 2, ghost: 2, dark: 0.5, fairy: 0.5 },
  steel: { fire: 0.5, water: 0.5, electric: 0.5, ice: 2, rock: 2, steel: 0.5, fairy: 2 },
  fairy: { fire: 0.5, fighting: 2, poison: 0.5, dragon: 2, dark: 2, steel: 0.5 }
};

/** Multiplicador de um tipo de ataque contra um único tipo defensor. */
export function typeMultiplier(attackType, defenseType) {
  return CHART[attackType]?.[defenseType] ?? 1;
}

/**
 * Multiplicador total contra 1–2 tipos (×4, ×2, ×1, ×½, ×¼ ou 0).
 * @param {string} attackType
 * @param {string[]} defenseTypes  tipos do alvo (Tera: passe só o Tera Tipo)
 */
export function effectiveness(attackType, defenseTypes = []) {
  const unique = [...new Set(defenseTypes.filter(Boolean))];
  return unique.reduce((m, t) => m * typeMultiplier(attackType, t), 1);
}

/** Chave i18n do rótulo de efetividade. */
export function effectivenessLabel(mult) {
  if (mult === 0) return "PMP.Effect.immune";
  if (mult >= 4) return "PMP.Effect.x4";
  if (mult >= 2) return "PMP.Effect.x2";
  if (mult <= 0.25) return "PMP.Effect.quarter";
  if (mult < 1) return "PMP.Effect.half";
  return "PMP.Effect.normal";
}

/**
 * Aplica a efetividade ao dano final (sempre o último passo da ordem de dano).
 * Divisões arredondam para baixo.
 */
export function applyEffectiveness(damage, mult) {
  if (mult === 0) return 0;
  return Math.floor(Math.max(0, damage) * mult);
}

/** Fraquezas/resistências/imunidades de uma combinação de tipos (para a ficha). */
export function defensiveProfile(defenseTypes = []) {
  const out = { x4: [], x2: [], half: [], quarter: [], immune: [] };
  for (const atk of TYPES) {
    const m = effectiveness(atk, defenseTypes);
    if (m === 0) out.immune.push(atk);
    else if (m >= 4) out.x4.push(atk);
    else if (m >= 2) out.x2.push(atk);
    else if (m <= 0.25) out.quarter.push(atk);
    else if (m < 1) out.half.push(atk);
  }
  return out;
}

/** STAB: o tipo do Move é um dos tipos do usuário (ou o Tera Tipo ativo). */
export function hasStab(moveType, userTypes = [], teraType = null) {
  return userTypes.includes(moveType) || (!!teraType && teraType === moveType);
}

/** Imunidades de status por tipo (Livro de Regras, Condições). */
export const STATUS_TYPE_IMMUNITY = Object.freeze({
  burned: ["fire"],
  frozen: ["ice"],
  paralyzed: ["electric"],
  poisoned: ["poison", "steel"],
  badlyPoisoned: ["poison", "steel"]
});

export function isImmuneToStatus(status, types = []) {
  return (STATUS_TYPE_IMMUNITY[status] ?? []).some(t => types.includes(t));
}
