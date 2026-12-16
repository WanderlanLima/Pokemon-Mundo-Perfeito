/**
 * Itens-X (Livro de Regras, p. 81): reforços de batalha. Ação padrão do Treinador, corpo a corpo do Pokémon;
 * não são cumulativos entre si e se dissipam quando o Pokémon volta à Pokébola ou o combate acaba.
 */
export const X_ITEMS = Object.freeze({
  "x-attack": { stat: "atk", value: 2 },
  "x-defense": { stat: "def", value: 2 },
  "x-special-attack": { stat: "spa", value: 2 },
  "x-special-defense": { stat: "spd", value: 2 },
  "x-speed": { stat: "spe", value: 2 },
  "x-accuracy": { stat: "acc", value: 2 },
  "dire-hit": { stat: "crit", value: 1 },
  "guard-spec": { guardRounds: 5 }
});

/** Pode usar este Item-X no Pokémon? (o mesmo item não acumula) */
export function xItemBlocked(id, active = []) {
  if (!X_ITEMS[id]) return "unknown";
  return active.includes(id) ? "stack" : null;
}

/** Guard Spec: reduções de estágio bloqueadas até o fim da rodada `until`. */
export const guardSpecUntil = round => round + X_ITEMS["guard-spec"].guardRounds - 1;
export const guardSpecActive = (g, round) => !!g && round <= g.until;
