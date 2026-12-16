/**
 * Efeitos mecânicos das condições (Livro de Regras, "Condições", p. 70–72): vantagem/desvantagem em
 * ataques e testes, falha automática, crítico automático e deslocamento. Regras puras.
 *
 * "Impedido" vem embutido em Congelado, Dormindo e Atordoado (Pokémon): ataques contra têm vantagem,
 * os ataques dele têm desvantagem e os testes de DES, desvantagem.
 */

/** Condições que deixam a criatura impedida (restrained). */
export const RESTRAINED_LIKE = Object.freeze(["restrained", "frozen", "asleep", "stunned", "petrified"]);

/** Humanos (Treinadores): condições que fazem falhar FOR/DES e que dão crítico a até 1,5 m. */
const HUMAN_AUTOFAIL = Object.freeze(["stunned", "paralyzed", "petrified", "asleep"]);
const HUMAN_ADJ_CRIT = Object.freeze(["paralyzed", "asleep"]);

const has = (list, k) => (list instanceof Set ? list.has(k) : (list ?? []).includes(k));

/**
 * Modificadores de uma jogada de ataque por condições.
 * @param {object} o
 * @param {string[]|Set<string>} o.attacker  condições de quem ataca
 * @param {string[]|Set<string>} o.target    condições do alvo
 * @param {boolean} [o.targetHuman]          alvo é um Treinador/humano
 * @param {boolean} [o.targetUnconscious]    alvo humano com 0 PV (inconsciente)
 * @param {boolean} [o.adjacent]             atacante a até 1,5 m do alvo
 * @param {boolean} [o.grappledByOther]      o atacante está agarrado por alguém que não é o alvo
 * @param {number}  [o.exhaustion]           nível de exaustão de quem ataca
 * @returns {{adv:string[], dis:string[], autoCrit:string|null}} fontes de vantagem/desvantagem (chaves das condições)
 */
export function attackConditionMods({
  attacker = [], target = [], targetHuman = false, targetUnconscious = false, adjacent = false,
  grappledByOther = false, exhaustion = 0, targetAlert = false
} = {}) {
  const adv = [], dis = [];
  // Quem ataca.
  for (const k of ["blinded", "prone", "frightened", ...RESTRAINED_LIKE]) if (has(attacker, k)) dis.push(k);
  if (grappledByOther) dis.push("grappled");
  if (exhaustion >= 3) dis.push("exhausted");
  if (has(attacker, "invisible")) adv.push("invisible");
  // Escondido (Ação de Combate Esconder): Alerta anula a vantagem contra quem tem o talento.
  if (has(attacker, "hidden") && !targetAlert) adv.push("hidden");
  // O alvo.
  for (const k of ["blinded", ...RESTRAINED_LIKE]) if (has(target, k)) adv.push(k);
  if (targetHuman && has(target, "paralyzed")) adv.push("paralyzed");
  if (targetUnconscious) adv.push("fainted");
  if (has(target, "prone")) (adjacent ? adv : dis).push("prone");
  if (has(target, "invisible")) dis.push("invisible");
  if (has(target, "hidden")) dis.push("hidden");
  if (has(target, "burrowed")) dis.push("burrowed");
  let autoCrit = null;
  if (targetHuman && adjacent) {
    if (targetUnconscious) autoCrit = "fainted";
    else autoCrit = HUMAN_ADJ_CRIT.find(k => has(target, k)) ?? null;
  }
  return { adv: [...new Set(adv)], dis: [...new Set(dis)], autoCrit };
}

/**
 * Modificadores de um teste de resistência por condições.
 * @param {object} o
 * @param {string[]|Set<string>} o.statuses
 * @param {string} o.ability            str, dex, con, int, wis, cha
 * @param {boolean} [o.human]
 * @param {boolean} [o.unconscious]     humano com 0 PV
 * @param {number}  [o.exhaustion]
 * @param {boolean} [o.vsGrappled]      o Move/efeito vem de quem está agarrado por outro (o alvo não o agarra)
 * @returns {{adv:string[], dis:string[], autoFail:string|null}}
 */
export function saveConditionMods({ statuses = [], ability, human = false, unconscious = false, exhaustion = 0, vsGrappled = false, sourceStatuses = null } = {}) {
  const adv = [], dis = [];
  let autoFail = null;
  const physical = ability === "str" || ability === "dex";
  if (human) {
    if (physical) autoFail = unconscious ? "fainted" : HUMAN_AUTOFAIL.find(k => has(statuses, k)) ?? null;
  } else {
    if (has(statuses, "asleep")) dis.push("asleep");
    if (ability === "dex" && has(statuses, "paralyzed")) dis.push("paralyzed");
    if (ability === "con" && (has(statuses, "poisoned") || has(statuses, "badlyPoisoned"))) dis.push(has(statuses, "poisoned") ? "poisoned" : "badlyPoisoned");
    if (physical && has(statuses, "petrified")) autoFail = "petrified";
  }
  if (ability === "dex") for (const k of RESTRAINED_LIKE) if (has(statuses, k) && !dis.includes(k)) dis.push(k);
  if (exhaustion >= 3) dis.push("exhausted");
  if (vsGrappled) adv.push("grappled");
  // Alvos ocultos (p. 53): quem não é visto pela fonte (escondido, invisível ou fonte cega) resiste com vantagem.
  if (sourceStatuses) {
    const unseen = ["hidden", "invisible"].find(k => has(statuses, k)) ?? (has(sourceStatuses, "blinded") ? "blinded" : null);
    if (unseen) adv.push(unseen);
  }
  return { adv: [...new Set(adv)], dis: [...new Set(dis)], autoFail };
}

/**
 * Desvantagem em testes de perícia por condições.
 * @returns {string[]} fontes
 */
/** Desanimado (INT/SAB/CAR) e Fraco (FOR/DES/CON): desvantagem em testes desses atributos e nas perícias deles. */
export function checkConditionDis({ statuses = [], ability } = {}) {
  const dis = [];
  if (has(statuses, "dispirited") && ["int", "wis", "cha"].includes(ability)) dis.push("dispirited");
  if (has(statuses, "weakened") && ["str", "dex", "con"].includes(ability)) dis.push("weakened");
  return dis;
}

export function skillConditionDis({ statuses = [], ability, human = false, exhaustion = 0 } = {}) {
  const dis = [...checkConditionDis({ statuses, ability })];
  for (const k of ["frightened", "nauseated"]) if (has(statuses, k)) dis.push(k);
  if (!human && (has(statuses, "poisoned") || has(statuses, "badlyPoisoned"))) dis.push("poisoned");
  if (!human && ability === "dex" && has(statuses, "paralyzed")) dis.push("paralyzed");
  if (exhaustion >= 1) dis.push("exhausted");
  return [...new Set(dis)];
}

/**
 * Multiplicador do deslocamento por condições: 0 (Agarrado, Impedido, Congelado, Dormindo, Atordoado,
 * Petrificado, Exaustão 5), ½ (Lento, Exaustão 2; Paralisado e Sonolento ficam em statusMovementMult).
 */
export function conditionSpeedMult({ statuses = [], exhaustion = 0 } = {}) {
  if (["grappled", ...RESTRAINED_LIKE].some(k => has(statuses, k)) || exhaustion >= 5) return 0;
  return has(statuses, "slowed") || exhaustion >= 2 ? 0.5 : 1;
}

/** Junta as fontes: qualquer vantagem com qualquer desvantagem = rolagem normal. */
export function combineModes(adv = 0, dis = 0) {
  if (adv && !dis) return 1;
  if (dis && !adv) return -1;
  return 0;
}

/** Nível de exaustão de um ator (flag pmp.exhaustion; com a condição e sem nível, 1). */
export function exhaustionOf(actor) {
  if (!actor?.statuses?.has?.("exhausted")) return 0;
  return Math.max(1, Math.min(6, Number(actor.flags?.["pokemon-mundo-perfeito"]?.exhaustion) || 1));
}
