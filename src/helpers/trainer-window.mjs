/**
 * Janela de atuação do Treinador (Livro de Regras, "Turnos e atuação do Treinador", p. 47).
 *
 * O Treinador não tem turno próprio nem iniciativa. Em cada rodada ele escolhe o turno de um de
 * seus Pokémon como sua única janela de atuação, depois dos efeitos de início do turno do Pokémon.
 * Sem escolha, a janela é o último turno dos seus Pokémon naquela rodada.
 *
 * Estado: flag `windows` no combate = { [trainerId]: { round, combatantId, auto } }.
 * Configuração: autoTrainerWindow (desligada, o Treinador volta a ser um combatente comum).
 */
import { SYSTEM_ID } from "../config.mjs";
import { registerGMHandler, gmRun } from "./socket.mjs";
import { messageOptions } from "./compat.mjs";
import { untilNextTurnExpired } from "../rules/initiative.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export const windowEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoTrainerWindow"); } catch { return false; }
};
const isTrainer = a => !!a && a.type !== "pokemon";

/** Treinador de um combatente Pokémon (ou null). */
export function trainerOfCombatant(c) {
  const a = c?.actor;
  return a?.type === "pokemon" ? a.system.trainerActor ?? null : null;
}

/** Treinadores envolvidos no combate: combatentes humanos + Treinadores dos Pokémon em combate. */
export function combatTrainers(combat) {
  const out = new Map();
  for (const c of combat?.combatants ?? []) {
    const a = c.actor;
    if (isTrainer(a)) out.set(a.id, a);
    const t = trainerOfCombatant(c);
    if (t) out.set(t.id, t);
  }
  return [...out.values()];
}

/** Combatentes Pokémon do Treinador. */
function pokemonCombatants(combat, trainer) {
  return (combat?.combatants ?? []).filter(c => trainerOfCombatant(c)?.id === trainer.id);
}

/** Janela usada pelo Treinador nesta rodada (ou null). */
export function windowOf(combat, trainer) {
  const w = combat?.getFlag(SYSTEM_ID, "windows")?.[trainer?.id];
  return w && w.round === combat.round ? w : null;
}

/** O Treinador está na janela agora (o turno atual é o do Pokémon escolhido)? */
export function inWindow(trainer, combat = game.combat) {
  if (!combat?.started || !trainer) return false;
  if (!windowEnabled()) return combat.combatant?.actor?.id === trainer.id;
  const w = windowOf(combat, trainer);
  return !!w && w.combatantId === combat.combatant?.id;
}

/** Combatente cuja vez abriga a janela do Treinador nesta rodada (ou null). */
export function windowCombatant(trainer, combat = game.combat) {
  const w = windowOf(combat, trainer);
  return w ? combat.combatants.get(w.combatantId) ?? null : null;
}

/** É o último turno (ainda nesta rodada) entre os Pokémon do Treinador? */
function isLastTurnOf(combat, trainer, combatant) {
  const turns = combat.turns ?? [];
  const idx = turns.findIndex(t => t.id === combatant.id);
  if (idx < 0) return true;
  return !turns.slice(idx + 1).some(t => trainerOfCombatant(t)?.id === trainer.id && !t.isDefeated);
}

async function card(trainer, html, { whisperOwners = false } = {}) {
  const whisper = whisperOwners
    ? game.users.filter(u => u.isGM || trainer.testUserPermission(u, "OWNER")).map(u => u.id)
    : [];
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }),
    content: `<div class="pmp-chat-card pmp-window-card">${html}</div>`,
    whisper,
    flags: { [SYSTEM_ID]: { trainerWindow: true } }
  }, messageOptions());
}

function deathLine(trainer) {
  const hp = trainer.system?.attributes?.hp;
  const death = trainer.system?.attributes?.death;
  if (!hp || hp.value > 0 || !death || death.stable || trainer.statuses?.has("dead")) return "";
  let on = false;
  try { on = game.settings.get(SYSTEM_ID, "autoDeathRules") && !game.settings.get(SYSTEM_ID, "optionalNoDeath"); } catch { /* */ }
  if (!on) return "";
  return `<p class="pmp-fail">${T("PMP.Window.deathSave", { name: esc(trainer.name) })}</p>
    <button type="button" data-pmp-window="death" data-uuid="${trainer.uuid}"><i class="fa-solid fa-skull"></i> ${T("PMP.Death.title")}</button>`;
}

/** Abre a janela (só o Mestre ativo grava). */
async function gmOpenWindow({ combatId, trainerId, combatantId, auto = false }, userId) {
  const combat = game.combats.get(combatId);
  const trainer = game.actors.get(trainerId);
  const user = game.users.get(userId) ?? game.user;
  if (!combat?.started || !trainer || !trainer.testUserPermission(user, "OWNER")) return;
  const c = combat.combatants.get(combatantId);
  if (!c || combat.combatant?.id !== c.id || trainerOfCombatant(c)?.id !== trainer.id) {
    ui.notifications.warn(T("PMP.Window.notNow", { name: trainer.name }));
    return;
  }
  if (windowOf(combat, trainer)) return;
  const windows = { ...(combat.getFlag(SYSTEM_ID, "windows") ?? {}) };
  windows[trainer.id] = { round: combat.round, combatantId: c.id, auto };
  await combat.setFlag(SYSTEM_ID, "windows", windows);
  await card(trainer, `<p><i class="fa-solid fa-person-walking"></i> ${T(auto ? "PMP.Window.openedAuto" : "PMP.Window.opened", {
    name: esc(trainer.name), pokemon: esc(c.name)
  })}</p>${deathLine(trainer)}`);
  // Efeitos periódicos de início de turno do Treinador acontecem no início da janela.
  const { bleedingStart, endDodge } = await import("./condition-effects.mjs");
  await endDodge(trainer);
  await bleedingStart(trainer);
  Hooks.callAll("pmp.trainerWindow", trainer, c, combat);
  refreshTokens();
}

function refreshTokens() {
  for (const t of canvas?.tokens?.placeables ?? []) t.pmpFx?.updateState?.();
  ui.combat?.render?.();
}

/** Pede para abrir a janela do Treinador no turno atual. */
export function requestWindow(trainer, combat = game.combat) {
  if (!combat?.started || !trainer) return null;
  const c = combat.combatant;
  return gmRun("trainerWindow", { combatId: combat.id, trainerId: trainer.id, combatantId: c?.id });
}

/**
 * Início do turno de um combatente (motor de turnos, depois dos efeitos de início do turno):
 * no último turno dos Pokémon do Treinador sem janela, ela abre sozinha; antes disso, oferece o botão.
 */
export async function windowTurnStart(combat, combatant) {
  if (!windowEnabled() || !combat?.started) return;
  const trainer = trainerOfCombatant(combatant);
  if (!trainer || windowOf(combat, trainer)) return;
  if (isLastTurnOf(combat, trainer, combatant)) {
    return gmOpenWindow({ combatId: combat.id, trainerId: trainer.id, combatantId: combatant.id, auto: true }, game.user.id);
  }
  await card(trainer, `<p>${T("PMP.Window.offer", { name: esc(trainer.name), pokemon: esc(combatant.name) })}</p>
    <button type="button" data-pmp-window="open" data-combat="${combat.id}" data-combatant="${combatant.id}" data-trainer="${trainer.id}">
      <i class="fa-solid fa-person-walking"></i> ${T("PMP.Window.button", { name: esc(trainer.name) })}</button>`, { whisperOwners: true });
}

/** Fim do turno de um combatente: termina a janela de quem agiu nele. */
export async function windowTurnEnd(combat, combatant) {
  if (!windowEnabled() || !combat) return;
  for (const t of combatTrainers(combat)) {
    const w = windowOf(combat, t);
    if (w?.combatantId === combatant?.id) Hooks.callAll("pmp.trainerWindowEnd", t, combatant, combat);
  }
}

/** Efeitos "até o seu próximo turno" do Treinador (regra pura em rules/initiative.mjs). */
export function markExpired(mark, combat = game.combat) {
  return untilNextTurnExpired(mark, {
    started: !!combat?.started, combatId: combat?.id ?? null, round: combat?.round ?? 0,
    turn: combat?.turn ?? 0, init: combat?.combatant?.initiative ?? null
  });
}

/** Momento atual do combate, para marcar efeitos "até o seu próximo turno". */
export function combatMark(combat = game.combat) {
  return {
    combatId: combat?.id ?? null, round: combat?.round ?? null, turn: combat?.turn ?? null,
    init: combat?.combatant?.initiative ?? null
  };
}

/* -------------------------------------------- */
/*  Treinador fora da iniciativa                */
/* -------------------------------------------- */

/** O Treinador tem algum Pokémon neste combate? */
function hasPokemonIn(combat, trainer) {
  return pokemonCombatants(combat, trainer).length > 0;
}

function onPreCreateCombatant(combatant, data, options, userId) {
  if (!windowEnabled() || options?.pmpForce) return;
  const actor = combatant.actor;
  const combat = combatant.combat ?? combatant.parent;
  if (!isTrainer(actor) || !combat) return;
  // Sem Pokémon no combate (um humano lutando sozinho), o Mestre pode pô-lo na iniciativa.
  if (!hasPokemonIn(combat, actor)) return;
  if (userId === game.user.id) ui.notifications.info(T("PMP.Window.noInitiative", { name: actor.name }));
  return false;
}

/** Um Pokémon entrou: o Treinador dele sai da iniciativa. */
async function onCreateCombatant(combatant) {
  if (!windowEnabled() || !game.users.activeGM?.isSelf) return;
  const trainer = trainerOfCombatant(combatant);
  const combat = combatant.combat ?? combatant.parent;
  if (!trainer || !combat) return;
  const own = combat.combatants.filter(c => c.actor?.id === trainer.id);
  if (!own.length) return;
  await combat.deleteEmbeddedDocuments("Combatant", own.map(c => c.id));
  await card(trainer, `<p class="hint">${T("PMP.Window.removed", { name: esc(trainer.name) })}</p>`);
}

/** Marcador da janela no tracker de combate. */
function onRenderCombatTracker(app, html) {
  if (!windowEnabled()) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const combat = app?.viewed ?? game.combat;
  if (!root || !combat?.started) return;
  for (const li of root.querySelectorAll("[data-combatant-id]")) {
    const c = combat.combatants.get(li.dataset.combatantId);
    const trainer = trainerOfCombatant(c);
    if (!trainer) continue;
    const w = windowOf(combat, trainer);
    const name = li.querySelector(".token-name, .name, h4") ?? li;
    if (w?.combatantId === c.id) {
      const tag = document.createElement("span");
      tag.className = "pmp-window-tag";
      tag.title = T("PMP.Window.tag", { name: trainer.name });
      tag.innerHTML = `<i class="fa-solid fa-person-walking"></i> ${esc(trainer.name)}`;
      name.append(tag);
    } else if (!w && combat.combatant?.id === c.id && trainer.isOwner) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pmp-window-btn";
      b.title = T("PMP.Window.button", { name: trainer.name });
      b.innerHTML = `<i class="fa-solid fa-person-walking"></i>`;
      b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); requestWindow(trainer, combat); });
      name.append(b);
    }
  }
}

function onRenderChat(message, html) {
  if (!message.getFlag(SYSTEM_ID, "trainerWindow")) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  root?.querySelectorAll("[data-pmp-window]").forEach(btn => btn.addEventListener("click", async ev => {
    ev.preventDefault();
    if (btn.dataset.pmpWindow === "death") {
      const a = await fromUuid(btn.dataset.uuid);
      if (a?.isOwner) await a.rollDeathSave({ event: ev });
      return;
    }
    const combat = game.combats.get(btn.dataset.combat);
    const trainer = game.actors.get(btn.dataset.trainer);
    if (!combat || !trainer) return;
    if (combat.combatant?.id !== btn.dataset.combatant) return ui.notifications.warn(T("PMP.Window.notNow", { name: trainer.name }));
    if (windowOf(combat, trainer)) return ui.notifications.info(T("PMP.Window.used", { name: trainer.name }));
    btn.disabled = true;
    await gmRun("trainerWindow", { combatId: combat.id, trainerId: trainer.id, combatantId: btn.dataset.combatant });
  }));
}

/** Início do combate: Treinadores com Pokémon no combate saem da iniciativa. */
export async function windowCombatStart(combat) {
  if (!windowEnabled()) return;
  const ids = combat.combatants.filter(c => isTrainer(c.actor) && hasPokemonIn(combat, c.actor)).map(c => c.id);
  if (ids.length) await combat.deleteEmbeddedDocuments("Combatant", ids);
}

export function registerTrainerWindow() {
  registerGMHandler("trainerWindow", gmOpenWindow);
  Hooks.on("preCreateCombatant", onPreCreateCombatant);
  Hooks.on("createCombatant", onCreateCombatant);
  Hooks.on("renderCombatTracker", onRenderCombatTracker);
  Hooks.on("renderChatMessageHTML", onRenderChat);
}
