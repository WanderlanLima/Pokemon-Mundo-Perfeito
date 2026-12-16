/**
 * Ações compartilhadas entre o Treinador e seus Pokémon (Livro de Regras, p. 47).
 *
 *  - Por rodada, o conjunto tem 1 ação padrão, 1 ação bônus e 1 reação para cada Pokémon em campo no
 *    início da rodada. O que um usa o outro perde (só daquele Pokémon).
 *  - Padrão e bônus renovam no início de cada rodada; a reação usada volta no início do próximo turno
 *    do Pokémon correspondente.
 *  - Um Pokémon a mais que entra durante a rodada só tem as ações na rodada seguinte; uma substituição
 *    mantém as ações já gastas de quem saiu.
 *  - Atordoado (e a falha da paralisia) faz perder as ações restantes e a reação.
 *
 * Estado: flag `actions` do combatente = { std, bonus, reaction, from } (true = gasta; `from` = rodada
 * a partir da qual as ações valem). Só avisa quando falta a ação: o Mestre decide (autoSharedActions).
 */
import { SYSTEM_ID } from "../config.mjs";
import { bossExtraAction } from "./bosses.mjs";
import { ownerCall } from "./socket.mjs";
import { inWindow, windowCombatant, trainerOfCombatant, windowEnabled } from "./trainer-window.mjs";
import { actionOptions, needsBoth, KINDS } from "../rules/actions.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export const actionsEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoSharedActions"); } catch { return false; }
};

const activeCombat = () => (game.combat?.started ? game.combat : null);

/** Combatente do Pokémon no combate ativo. */
export function combatantOfActor(actor, combat = activeCombat()) {
  if (!combat || !actor) return null;
  const tok = actor.token?.id ?? actor.getActiveTokens?.()[0]?.document?.id ?? null;
  return combat.combatants.find(c => (tok && c.tokenId === tok) || (c.actorId === actor.id && c.actor?.id === actor.id)) ?? null;
}

/** Estado das ações de um combatente (true = gasta ou indisponível nesta rodada). */
export function actionState(c, combat = c?.combat ?? c?.parent) {
  const f = c?.getFlag?.(SYSTEM_ID, "actions") ?? {};
  const waiting = Number.isFinite(f.from) && (combat?.round ?? 0) < f.from;
  return {
    std: waiting || !!f.std, bonus: waiting || !!f.bonus, reaction: waiting || !!f.reaction, waiting
  };
}

async function writeState(c, patch) {
  const cur = c.getFlag(SYSTEM_ID, "actions") ?? {};
  return ownerCall(c, "setFlag", SYSTEM_ID, "actions", { ...cur, ...patch });
}

/** Nota no chat quando falta a ação (só avisa; o Mestre decide). */
async function warn(actor, kind, reason) {
  const text = T(`PMP.Actions.warn.${reason}`, { name: esc(actor.name), kind: T(`PMP.Actions.${kind}`) });
  ui.notifications.warn(text.replace(/<[^>]+>/g, ""));
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="pmp-fail pmp-actions-warn"><i class="fa-solid fa-hourglass-end"></i> ${text}</p>`,
    whisper: game.users.filter(u => u.isGM).map(u => u.id)
  });
}

/** Pokémon cujas ações o Treinador pode usar agora (padrão/bônus: o da janela; reação: qualquer um em campo). */
function trainerPools(trainer, kind, combat) {
  const mine = combat.combatants.filter(c => trainerOfCombatant(c)?.id === trainer.id && !c.isDefeated);
  if (kind === "reaction") return mine;
  const w = windowCombatant(trainer, combat);
  return w ? [w] : [];
}

/**
 * Gasta uma ação compartilhada.
 * @param {Actor} actor   quem age (Pokémon ou Treinador)
 * @param {"std"|"bonus"|"reaction"} kind
 * @returns {Promise<boolean>} se havia a ação (falso = só avisou)
 */
export async function spendAction(actor, kind) {
  const combat = activeCombat();
  if (!actionsEnabled() || !combat || !actor || !KINDS.includes(kind)) return true;
  // Confuso não reage (Livro de Regras, p. 70).
  if (kind === "reaction" && actor.statuses?.has("confused")) {
    await warn(actor, kind, "confused");
    return false;
  }
  // Enjoado: ação padrão OU movimento na rodada (aviso).
  if (kind === "std" && actor.statuses?.has("nauseated")) {
    const mv = actor.getFlag(SYSTEM_ID, "turnMove");
    if (mv && mv.combat === combat.id && mv.round === combat.round && (mv.moved ?? mv.used ?? 0) > 0) await warn(actor, kind, "nauseated");
  }
  // Surpreso: não age no 1º turno e não reage até ele acabar (Livro de Regras, p. 48).
  if (actor.statuses?.has("surprised")) {
    await warn(actor, kind, "surprised");
    return false;
  }
  let pools;
  if (actor.type === "pokemon") {
    const c = combatantOfActor(actor, combat);
    if (!c) return true;
    if (kind !== "reaction" && combat.combatant?.id !== c.id) {
      await warn(actor, kind, "notTurn");
    }
    pools = [c];
  } else {
    // Sem a regra da janela (Treinador com turno próprio) ou sem Pokémon no combate: fica por conta do Mestre.
    if (!windowEnabled() || !combat.combatants.some(c => trainerOfCombatant(c)?.id === actor.id)) return true;
    if (kind !== "reaction" && !inWindow(actor, combat)) {
      await warn(actor, kind, "notWindow");
      return false;
    }
    pools = trainerPools(actor, kind, combat);
  }
  const free = pools.filter(c => !actionState(c, combat)[kind]);
  if (!free.length) {
    // Ataque Lendário 2/3 (segunda ação padrão) e Reflexos Lendários (segunda reação).
    if (actor.type === "pokemon" && await bossExtraAction(actor, kind, combat)) return true;
    const waiting = pools.some(c => actionState(c, combat).waiting);
    await warn(actor, kind, waiting ? "waiting" : "used");
    return false;
  }
  let c = free[0];
  // Reação do Treinador com mais de um Pokémon disponível: escolhe de qual sai.
  if (free.length > 1 && actor.type !== "pokemon") {
    const opts = free.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
    const id = await foundry.applications.api.DialogV2.prompt({
      window: { title: T("PMP.Actions.chooseTitle") }, rejectClose: false,
      content: `<div class="pmp-wizard"><p>${T("PMP.Actions.choose", { kind: T(`PMP.Actions.${kind}`) })}</p><select name="c">${opts}</select></div>`,
      ok: { callback: (ev, b) => b.form.elements.c.value }
    });
    c = combat.combatants.get(id) ?? c;
  }
  await writeState(c, { [kind]: true });
  return true;
}

/** Atordoado / falha da paralisia: perde as ações restantes e a reação deste Pokémon. */
export async function loseActions(actor) {
  const c = actionsEnabled() ? combatantOfActor(actor) : null;
  if (c) await writeState(c, { std: true, bonus: true, reaction: true });
}

/**
 * Quais ações um Move gasta agora, pelo texto de ativação ("1 ação / reação", "1 ação bônus"…):
 * no próprio turno, a padrão (ou a bônus, se for a única livre ou o Move só usar bônus); fora dele, a
 * reação. "1 ação + ação bônus" gasta as duas.
 * @returns {Promise<string[]|null>} ações a gastar ([] = nenhuma; null = o jogador cancelou)
 */
export async function moveActionKind(actor, item) {
  const combat = activeCombat();
  const sys = item.system ?? {};
  if (needsBoth(sys.activation?.text)) return ["std", "bonus"];
  const options = actionOptions({
    type: sys.activation?.type, text: sys.activation?.text,
    description: sys.description, level: actor.system?.details?.level ?? 1
  });
  if (!options.length) return [];
  const c = combatantOfActor(actor, combat);
  const ownTurn = !!c && combat?.combatant?.id === c.id;
  if (!ownTurn) return [options.includes("reaction") ? "reaction" : options[0]];
  const turnOpts = options.filter(k => k !== "reaction");
  if (!turnOpts.length) return ["reaction"];
  if (turnOpts.length === 1) return turnOpts;
  const st = actionState(c, combat);
  const free = turnOpts.filter(k => !st[k]);
  if (free.length === 1) return free;
  if (!free.length) return [turnOpts[0]];
  // Padrão e bônus livres (Quick Attack no nível 10+…): pergunta.
  const pick = await foundry.applications.api.DialogV2.wait({
    window: { title: item.name }, rejectClose: false,
    content: `<p>${T("PMP.Actions.moveAs", { move: esc(item.name) })}</p>`,
    buttons: free.map((k, i) => ({ action: k, label: T(`PMP.Actions.${k}`), default: i === 0 }))
  });
  return pick ? [pick] : null;
}

/* -------------------------------------------- */
/*  Rodadas, turnos e entradas                  */
/* -------------------------------------------- */

/** Início de rodada: padrão e bônus voltam (a espera da reação continua). Motor de turnos. */
export async function renewActions(combat) {
  if (!actionsEnabled()) return;
  const updates = [];
  for (const c of combat.combatants) {
    const f = c.getFlag(SYSTEM_ID, "actions");
    if (!f || (!f.std && !f.bonus)) continue;
    updates.push({ _id: c.id, [`flags.${SYSTEM_ID}.actions`]: { ...f, std: false, bonus: false } });
  }
  if (updates.length) await combat.updateEmbeddedDocuments("Combatant", updates, { pmpAdjust: true });
}

/** Início do turno do Pokémon: a reação dele volta. Motor de turnos. */
export async function renewReaction(combat, c) {
  if (!actionsEnabled() || !c) return;
  const f = c.getFlag(SYSTEM_ID, "actions");
  if (f?.reaction) await c.setFlag(SYSTEM_ID, "actions", { ...f, reaction: false });
}

/**
 * Entrou no meio da rodada: um Pokémon a mais só tem ações na rodada seguinte.
 * (A substituição chega com as ações de quem saiu: ver helpers/switching.mjs.)
 */
function onPreCreateCombatant(combatant, data) {
  if (!actionsEnabled()) return;
  const combat = combatant.combat ?? combatant.parent;
  if (!combat?.started || foundry.utils.hasProperty(data, `flags.${SYSTEM_ID}.actions`)) return;
  combatant.updateSource({ [`flags.${SYSTEM_ID}.actions`]: { std: false, bonus: false, reaction: false, from: (combat.round ?? 0) + 1 } });
}

/** Marcadores Padrão/Bônus/Reação no tracker (clique do dono ou do Mestre alterna). */
function onRenderCombatTracker(app, html) {
  if (!actionsEnabled()) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const combat = app?.viewed ?? game.combat;
  if (!root || !combat?.started) return;
  for (const li of root.querySelectorAll("[data-combatant-id]")) {
    const c = combat.combatants.get(li.dataset.combatantId);
    if (!c || c.actor?.type !== "pokemon") continue;
    const st = actionState(c, combat);
    const box = document.createElement("span");
    box.className = "pmp-action-pips";
    for (const k of KINDS) {
      const pip = document.createElement("a");
      pip.className = `pmp-pip pmp-pip-${k}${st[k] ? " used" : ""}`;
      pip.dataset.tooltip = `${T(`PMP.Actions.${k}`)}: ${T(st.waiting ? "PMP.Actions.waitingShort" : st[k] ? "PMP.Actions.usedShort" : "PMP.Actions.freeShort")}`;
      pip.textContent = T(`PMP.Actions.short.${k}`);
      if (c.isOwner && !st.waiting) {
        pip.addEventListener("click", async ev => {
          ev.preventDefault(); ev.stopPropagation();
          await writeState(c, { [k]: !actionState(c, combat)[k] });
        });
      }
      box.append(pip);
    }
    (li.querySelector(".token-name, .name, h4") ?? li).append(box);
  }
}

export function registerActions() {
  Hooks.on("preCreateCombatant", onPreCreateCombatant);
  Hooks.on("renderCombatTracker", onRenderCombatTracker);
  Hooks.on("updateCombatant", (c, changed) => {
    if (foundry.utils.hasProperty(changed, `flags.${SYSTEM_ID}.actions`)) ui.combat?.render?.();
  });
}
