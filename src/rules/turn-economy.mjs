/**
 * Economia do turno (Livro de Regras, p. 47–50, 54): ação de movimento, Disparada, ataque de oportunidade,
 * Surpresa e alcance de comando. Regras puras.
 */

/** Alcance corpo a corpo: Grande ou menor 1,5 m; maior que Grande 3 m (p. 54). */
export const reachOf = size => (["huge", "gargantuan"].includes(size) ? 3 : 1.5);

/** Um Treinador só comanda um Pokémon a até 30 m (p. 47). */
export const COMMAND_RANGE_M = 30;

/** Deslocamento do turno: cada Disparada soma o deslocamento outra vez; surpreso não se move. */
export function movementBudget({ speed = 0, dashes = 0, surprised = false } = {}) {
  if (surprised) return 0;
  return Math.max(0, Number(speed) || 0) * (1 + Math.max(0, Math.trunc(Number(dashes) || 0)));
}

/** Passou do deslocamento? (meio passo de tolerância para arredondamento da grade) */
export const overBudget = (used, budget) => (Number(used) || 0) > (Number(budget) || 0) + 0.01;

/** Saiu do alcance: estava dentro antes e ficou fora depois. */
export const leftReach = ({ before, after, reach }) => before !== null && after !== null && before <= reach + 0.01 && after > reach + 0.01;

/** Movimentos que contam como voluntários (arrastar ou teclado); API, configuração e desfazer não. */
export const VOLUNTARY_METHODS = new Set(["dragging", "keyboard", "paste"]);

/**
 * Surpresa (p. 48): a criatura nota a ameaça se a Percepção passiva dela alcança a Furtividade de pelo
 * menos um dos furtivos do outro lado; senão está surpresa. Alerta: nunca surpreso enquanto consciente.
 */
export function isSurprised({ passive = 10, stealths = [], alert = false } = {}) {
  if (alert || !stealths.length) return false;
  return stealths.every(s => passive < s);
}

/** Ajudar (p. 49): "check" = próximo teste da atividade; "attack" = 1º ataque contra o alvo (ou o alvo resiste com desvantagem). */
export const HELP_MODES = Object.freeze(["check", "attack"]);

/** Ações de Combate (p. 49–50) e a ação compartilhada que gastam. */
export const COMBAT_ACTIONS = Object.freeze({
  dash: "std", disengage: "std", dodge: "std", help: "std", hide: "std", search: "std", ready: "std",
  // Agarrão, Empurrão, Arremesso (p. 53–54); soltar é livre na própria vez (reação fora dela).
  aid: "std", extinguish: "std", shake: "std", grapple: "std", escape: "std", danger: "std", shove: "std", throw: "std", unarmed: "std", release: "free"
});
