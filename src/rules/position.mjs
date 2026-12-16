/**
 * Regras de posição no combate (Livro de Regras, p. 51–54): cobertura, Esquivar, combate submerso,
 * ataques à distância engajados e voo. Regras puras.
 */

/** Cobertura: bônus na CA e nos testes de DES; total = não pode ser alvo direto (só área). */
export const COVER = Object.freeze({ coverHalf: 2, coverThreeQuarters: 5, coverTotal: Infinity });

const has = (list, k) => (list instanceof Set ? list.has(k) : (list ?? []).includes(k));

/** Maior cobertura do alvo (os graus não se somam). */
export function coverOf(statuses = []) {
  if (has(statuses, "coverTotal")) return { key: "coverTotal", bonus: Infinity };
  if (has(statuses, "coverThreeQuarters")) return { key: "coverThreeQuarters", bonus: 5 };
  if (has(statuses, "coverHalf")) return { key: "coverHalf", bonus: 2 };
  return null;
}

/**
 * Modificadores de posição numa jogada de ataque.
 * @param {object} o
 * @param {boolean} o.melee
 * @param {boolean} [o.area]                 Move de área (cobertura total não impede)
 * @param {string[]} [o.targetStatuses]
 * @param {string[]} [o.attackerStatuses]
 * @param {boolean} [o.targetCanDodge]       o alvo não está incapacitado nem com deslocamento 0
 * @param {boolean} [o.engaged]              há um inimigo a até 1,5 m que vê o atacante e não está incapacitado
 * @param {boolean} [o.attackerFlying]       atacante em voo (mais de 3 m do chão, voando/flutuando)
 * @param {number|null} [o.distance]         distância até o alvo (m)
 * @param {number} [o.range]                 alcance máximo do Move (m)
 * @param {boolean} [o.attackerSwims]        o atacante tem deslocamento de natação
 * @returns {{adv:string[], dis:string[], ac:number, blocked:string|null}}
 */
export function attackPositionMods({
  melee = false, area = false, targetStatuses = [], attackerStatuses = [], targetCanDodge = true,
  engaged = false, attackerFlying = false, distance = null, range = 0, attackerSwims = false
} = {}) {
  const adv = [], dis = [];
  let ac = 0, blocked = null;
  const cover = coverOf(targetStatuses);
  if (cover?.key === "coverTotal") { if (!area) blocked = "coverTotal"; }
  else if (cover) ac += cover.bonus;
  if (has(targetStatuses, "dodging") && targetCanDodge) dis.push("dodging");
  if (!melee && engaged) dis.push("engaged");
  if (!melee && attackerFlying && range > 0 && distance !== null && distance > range / 2) dis.push("flying");
  if (has(attackerStatuses, "submerged") && !attackerSwims) dis.push("submerged");
  if (!melee && has(targetStatuses, "submerged")) dis.push("submergedTarget");
  return { adv, dis, ac, blocked };
}

/**
 * Modificadores de posição num teste de resistência contra um Move.
 * @returns {{adv:string[], dis:string[], bonus:number}}
 */
export function savePositionMods({
  ability, statuses = [], canDodge = true, melee = false, sourceFlying = false, distance = null, range = 0
} = {}) {
  const adv = [], dis = [];
  let bonus = 0;
  const cover = coverOf(statuses);
  if (ability === "dex" && cover && cover.key !== "coverTotal") bonus += cover.bonus;
  if (ability === "dex" && has(statuses, "dodging") && canDodge) adv.push("dodging");
  if (!melee && has(statuses, "submerged")) adv.push("submergedTarget");
  if (!melee && sourceFlying && range > 0 && distance !== null && distance > range / 2) adv.push("flying");
  return { adv, dis, bonus };
}

/** Dano de Fogo em quem está totalmente submerso: resistência (vulnerável passa a normal). */
export function submergedFireFactor({ moveType, statuses = [] } = {}) {
  return moveType === "fire" && has(statuses, "submerged") ? 0.5 : 1;
}
