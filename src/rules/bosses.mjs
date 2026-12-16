/**
 * Batalhas contra Lendários e Chefes (Livro de Regras, p. 69).
 *
 * Configuração do chefe (flags.boss do ator, só o Mestre edita):
 *   { rank: ""|"legendary"|"mythical", trainers: 0, actions: { [key]: true | X/dia | nível }, used: { [key]: n },
 *     stacks: { [status]: n }, turn: { combat, round, std, reaction, attackNext } }
 * Os poderes do rank valem enquanto o Pokémon não é capturado (sem Treinador).
 */

/** Ranks: atributos, PV, PP, acúmulos para o status pegar. */
export const BOSS_RANKS = Object.freeze({
  legendary: { ability: 10, hp: 5, pp: "unlimited", stacks: 5 },
  mythical: { ability: 5, hp: 2, pp: "double", stacks: 2 }
});

/**
 * Ações lendárias. `limit`: "day" = X/dia (número de usos), "level" = nível (1–3 ou 1–2), "flag" = sim/não.
 * `kind`: como o sistema trata.
 */
export const LEGENDARY_ACTIONS = Object.freeze({
  determination: { limit: "day", kind: "save" },     // passar num teste de resistência que falhou
  resilience: { limit: "flag", kind: "action" },     // gastar a ação para tirar um efeito negativo
  resistance: { limit: "day", kind: "damage" },      // metade do dano de um ataque
  attack: { limit: "level", max: 3, kind: "action" },// 1: troca a ação por 2 ataques no próximo turno; 2: 2 ataques; 3: Move característico 2×
  energy: { limit: "level", max: 2, kind: "action" },// 1: gasta a ação e recupera os PP de um Move; 2: PP em dobro
  dexterity: { limit: "flag", kind: "move" },        // move sem ataque de oportunidade
  speed: { limit: "day", kind: "move" },             // dobra o deslocamento
  vitality: { limit: "flag", kind: "derived" },      // PV pelo máximo dos dados de vida
  reflexes: { limit: "flag", kind: "reaction" },     // 2 reações por rodada
  armor: { limit: "day", kind: "reaction" },         // +1/2/3 de CA como reação se fizer o ataque errar
  knowledge: { limit: "flag", kind: "none" }         // aprende qualquer Move da lista (fora do combate)
});

/** Valor configurado de uma ação lendária (0/false = não tem). */
export const actionValue = (boss, key) => {
  const v = boss?.actions?.[key];
  return v === true ? 1 : Math.max(0, Number(v) || 0);
};

/** Usos restantes de uma ação X/dia. As que não têm limite ficam em Infinity. */
export function usesLeft(boss, key) {
  const def = LEGENDARY_ACTIONS[key];
  const v = actionValue(boss, key);
  if (!def || !v) return 0;
  if (def.limit !== "day") return Infinity;
  return Math.max(0, v - (Number(boss?.used?.[key]) || 0));
}

/** Modificadores do rank (Lendário/Mítico) enquanto não capturado. */
export function bossMods(boss, { captured = false } = {}) {
  const r = !captured && BOSS_RANKS[boss?.rank];
  if (!r) return { ability: 0, hpMult: 1, pp: null, stacks: 0, frightImmune: false, ohkoImmune: false };
  const trainers = Math.max(0, Math.floor(Number(boss.trainers) || 0));
  // Lendário: PV × 5 ou × o número de Treinadores (se o Mestre informar).
  const hpMult = boss.rank === "legendary" && trainers > 0 ? trainers : r.hp;
  return { ability: r.ability, hpMult, pp: r.pp, stacks: r.stacks, frightImmune: true, ohkoImmune: true };
}

/** Resistência a Condições de Status: soma um acúmulo; só pega ao chegar ao necessário. */
export function statusStack(current, need) {
  const n = (Number(current) || 0) + 1;
  if (!need || n >= need) return { applies: true, stacks: 0 };
  return { applies: false, stacks: n };
}

/** PP máximo pelo rank/Energia Lendária 2: dobro (ilimitado não consome). */
export function bossPPMax(max, { pp = null, energy = 0 } = {}) {
  const m = Number(max) || 0;
  return pp === "double" || energy >= 2 ? m * 2 : m;
}

/** Armadura Lendária: a reação faz errar se o total ficar abaixo da CA + bônus. */
export const armorTurnsMiss = ({ total, ac, bonus, crit = false }) => !crit && total >= ac && total < ac + (Number(bonus) || 0);

/** Regra opcional: dados de dano e de cura base dobrados (p. 69). */
export function doubleDice(built) {
  if (!built) return built;
  return { ...built, count: built.count * 2, bestOfRest: (built.bestOfRest ?? 0) * 2 };
}
