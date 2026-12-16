/**
 * Recolher e liberar Pokémon na cena (regras em rules/switching.mjs).
 * "Em campo" = o Pokémon tem um token ligado na cena que está aberta.
 * Criar/apagar tokens e combatentes é feito pelo Mestre ativo (gmRun), porque jogadores não podem.
 */
import { spendAction } from "./actions.mjs";
import { healingWishApply } from "./move-utility.mjs";
import { SYSTEM_ID } from "../config.mjs";
import { gmRun, registerGMHandler } from "./socket.mjs";
import { endDynamax } from "./battle-forms.mjs";
import { clearBattleFlags, releaseCharms } from "./abilities.mjs";
import { canBeSwitched, batonPassApply, releaseTrapsBy } from "./trapping.mjs";
import { RECALL_RANGE_M, RELEASE_RANGE_M, toMeters, recallWarnings, switchPlan, freeCellNear, tokenCells } from "../rules/switching.mjs";
import { carryMoveState } from "./combat-actions.mjs";
import { breakConcentration } from "./concentration.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const Dialog = () => foundry.applications.api.DialogV2;
const auto = () => game.settings.get(SYSTEM_ID, "autoSwitching");

/* -------------------------------------------- */
/*  Consultas                                   */
/* -------------------------------------------- */

/** Token do ator na cena (só tokens ligados ao ator). */
export function fieldToken(actor, scene = canvas?.scene) {
  if (!actor || !scene) return null;
  return scene.tokens.find(t => t.actorLink && t.actorId === actor.id) ?? null;
}

/** O Pokémon está em campo na cena aberta? */
export function onField(actor) {
  return !!fieldToken(actor);
}

/** Pokémon do Treinador que estão em campo na cena aberta. */
export function fieldPokemonOf(trainer) {
  if (!trainer) return [];
  return (game.actors ?? []).filter(a => a.type === "pokemon" && a.system.details.trainer === trainer.id && onField(a));
}

/** Pode usar recolher/liberar: Pokémon com Treinador. */
export function canSwitch(actor) {
  return actor?.type === "pokemon" && !!actor.system.details.trainer && !actor.system.details.wild;
}

function center(td) {
  const size = td.parent?.grid?.size ?? canvas.grid.size;
  return { x: td.x + (td.width * size) / 2, y: td.y + (td.height * size) / 2 };
}

/** Distância em metros entre dois tokens da cena (null se não der para medir). */
function distanceM(a, b) {
  if (!a || !b || !canvas?.grid) return null;
  try {
    const d = canvas.grid.measurePath([center(a), center(b)]).distance;
    return toMeters(d, canvas.scene.grid.units);
  } catch {
    return null;
  }
}

function combatantOf(combat, token) {
  return token ? combat?.combatants.find(c => c.tokenId === token.id) ?? null : null;
}

/** Troca Rápida (Ás 15) com usos restantes. */
function quickSwitchItem(trainer) {
  const item = trainer?.items.find(i => i.system.identifier === "troca-rapida");
  return item && (item.system.uses?.value ?? 0) > 0 ? item : null;
}

/* -------------------------------------------- */
/*  Ações (cliente)                             */
/* -------------------------------------------- */

/** Recolher o Pokémon para a Pokébola. */
export async function recallPokemon(pokemon, { replacing = false, forced = false } = {}) {
  const token = fieldToken(pokemon);
  if (!token) {
    ui.notifications.warn(T("PMP.Switch.notOnField", { name: pokemon.name }));
    return false;
  }
  if (!(await confirmRecall(pokemon, token, { forced }))) return false;
  // Recolher em combate gasta a ação do Treinador (padrão); trocado por efeito (forçado), não.
  if (!replacing && !forced) await spendSwitchAction(pokemon.system.trainerActor, switchPlan({ inCombat: !!combatantOf(game.combat, token) }));
  await gmRun("switch", { sceneId: token.parent.id, actorId: pokemon.id, recallTokenId: token.id });
  if (!replacing) await announce(pokemon.system.trainerActor, { out: pokemon, plan: switchPlan({ inCombat: !!combatantOf(game.combat, token) }) });
  return true;
}

/**
 * Liberar o Pokémon (pergunta se é uma troca, quando há outro em campo).
 * @param {object} [o]
 * @param {{x:number,y:number}} [o.at]  posição do token (canto superior esquerdo), p.ex. pela Pokébola do canvas
 * @param {Actor|null} [o.replace]       troca direta por este Pokémon em campo (sem a pergunta)
 * @returns {Promise<boolean>} liberou?
 */
export async function releasePokemon(pokemon, { at = null, replace: direct = undefined } = {}) {
  const scene = canvas?.scene;
  if (!scene) { ui.notifications.warn(T("PMP.Switch.noScene")); return false; }
  if (onField(pokemon)) { ui.notifications.warn(T("PMP.Switch.alreadyOut", { name: pokemon.name })); return false; }
  const trainer = pokemon.system.trainerActor;
  const combat = game.combat?.scene?.id === scene.id || !game.combat?.scene ? game.combat : null;
  const inCombat = !!combat?.started;
  const out = fieldPokemonOf(trainer).filter(a => a.id !== pokemon.id);
  const quickItem = inCombat ? quickSwitchItem(trainer) : null;

  let replace = null, quick = false;
  if (direct !== undefined) replace = direct && onField(direct) ? direct : null;
  else if (out.length || quickItem) {
    const choice = await askRelease(pokemon, out, quickItem);
    if (!choice) return false;
    replace = choice.replace ? game.actors.get(choice.replace) : null;
    quick = !!choice.quick && !!replace;
  }
  if (replace) {
    const tok = fieldToken(replace);
    if (!(await confirmRecall(replace, tok))) return false;
  }
  const replacedFainted = !!replace && replace.system.attributes.hp.value <= 0;
  const plan = switchPlan({ inCombat, replacing: !!replace, replacedFainted, quick: quick && !replacedFainted });
  const spot = at ?? releaseSpot(pokemon, trainer, replace);
  if (!game.users.activeGM) { ui.notifications.warn(T("PMP.Chat.needGM")); return false; }
  // A troca gasta a ação do plano (padrão; bônus com o item rápido; livre depois de um desmaio).
  await spendSwitchAction(trainer, plan);
  await gmRun("switch", {
    sceneId: scene.id, actorId: pokemon.id,
    recallTokenId: replace ? fieldToken(replace)?.id : null,
    release: { x: spot.x, y: spot.y }, entry: auto() ? plan.entry : "now"
  });
  // Baton Pass: quem entra recebe estágios e confusão.
  await batonPassApply(trainer, pokemon);
  // Healing Wish / Lunar Dance: quem entra volta cheio.
  await healingWishApply(trainer, pokemon);
  if (plan.action === "bonus" && quickItem) {
    await quickItem.update({ "system.uses.value": Math.max(0, quickItem.system.uses.value - 1) });
  }
  await announce(trainer, { out: replace, into: pokemon, plan });
  return true;
}

/** Ação compartilhada da troca, conforme o plano (switchPlan). */
async function spendSwitchAction(trainer, plan) {
  const kind = { action: "std", bonus: "bonus" }[plan?.action];
  if (kind && trainer && game.combat?.started) await spendAction(trainer, kind);
}

async function confirmRecall(pokemon, token, { forced = false } = {}) {
  const trainer = pokemon.system.trainerActor;
  const combat = game.combat;
  const entered = pokemon.getFlag(SYSTEM_ID, "entered");
  const firstTurnDone = combat && entered?.combat === combat.id ? !!entered.done : null;
  const warns = forced ? [] : recallWarnings({
    distance: distanceM(token, fieldToken(trainer)),
    fainted: pokemon.system.attributes.hp.value <= 0,
    firstTurnDone
  });
  // Preso (Mean Look, Arena Trap…): o Treinador não pode trocar (Shed Shell deixa).
  const trap = !forced && combat?.started && pokemon.system.attributes.hp.value > 0 ? canBeSwitched(pokemon) : { can: true };
  const extra = trap.can ? [] : [T("PMP.Trap.warnTrapped", { name: esc(pokemon.name), reason: esc(trap.reason) })];
  if (!warns.length && !extra.length) return true;
  const lines = [...warns.map(w => `<li>${T(`PMP.Switch.warn.${w}`, { name: esc(pokemon.name), range: RECALL_RANGE_M })}</li>`), ...extra.map(e => `<li>${e}</li>`)].join("");
  return Dialog().confirm({
    window: { title: T("PMP.Switch.recall") },
    content: `<ul>${lines}</ul><p>${T("PMP.Switch.continue")}</p>`,
    rejectClose: false
  });
}

async function askRelease(pokemon, out, quickItem) {
  const rows = [`<label class="pmp-choice"><input type="radio" name="replace" value="" ${out.length ? "" : "checked"}> ${T("PMP.Switch.noReplace")}</label>`]
    .concat(out.map((a, i) => {
      const hp = a.system.attributes.hp;
      return `<label class="pmp-choice"><input type="radio" name="replace" value="${a.id}" ${i === 0 ? "checked" : ""}> ${T("PMP.Switch.replace", { name: esc(a.name) })} <small>(${hp.value}/${hp.max} PV)</small></label>`;
    })).join("");
  const quick = quickItem
    ? `<label class="pmp-choice"><input type="checkbox" name="quick"> ${esc(quickItem.name)} <small>(${T("PMP.Switch.quickHint", { uses: quickItem.system.uses.value })})</small></label>`
    : "";
  return Dialog().prompt({
    window: { title: T("PMP.Switch.releaseTitle", { name: pokemon.name }) }, rejectClose: false,
    content: `<div class="pmp-wizard">${rows}${quick}</div>`,
    ok: {
      label: T("PMP.Switch.release"),
      callback: (ev, b) => ({ replace: b.form.querySelector("input[name=replace]:checked")?.value ?? "", quick: !!b.form.elements.quick?.checked })
    }
  });
}

/** Onde o token aparece: no lugar do que sai; senão, casa livre a até 4,5 m do Treinador. */
function releaseSpot(pokemon, trainer, replace) {
  const scene = canvas.scene;
  const size = scene.grid.size;
  const leaving = replace ? fieldToken(replace) : null;
  if (leaving) return { x: leaving.x, y: leaving.y };
  const tt = fieldToken(trainer);
  const proto = pokemon.prototypeToken;
  if (!tt) {
    // Sem Treinador na cena: centro da vista.
    const p = canvas.stage?.pivot ?? { x: scene.dimensions.width / 2, y: scene.dimensions.height / 2 };
    return { x: Math.round(p.x / size) * size, y: Math.round(p.y / size) * size };
  }
  const occupied = new Set(scene.tokens.contents.flatMap(t => tokenCells(t, size)));
  const cellM = toMeters(scene.grid.distance, scene.grid.units) || 1.5;
  const maxCells = Math.max(1, Math.floor(RELEASE_RANGE_M / cellM));
  const origin = { col: Math.round(tt.x / size), row: Math.round(tt.y / size) };
  const cell = freeCellNear(origin, occupied, maxCells, Math.max(1, Math.round(proto.width ?? 1)));
  const c = cell ?? { col: origin.col + 1, row: origin.row };
  return { x: c.col * size, y: c.row * size };
}

async function announce(trainer, { out = null, into = null, plan }) {
  const parts = [];
  if (out) parts.push(T("PMP.Switch.msgRecall", { name: esc(out.name) }));
  if (into) parts.push(T("PMP.Switch.msgRelease", { name: esc(into.name) }));
  let note = "";
  if (plan.action !== "none") note = T(`PMP.Switch.action.${plan.action}`);
  if (plan.entry === "nextRound") note += ` ${T("PMP.Switch.entryNextRound", { name: esc(into?.name ?? "") })}`;
  if (plan.entry === "keep") note += ` ${T("PMP.Switch.entryKeep", { name: esc(into?.name ?? "") })}`;
  const speaker = ChatMessage.implementation.getSpeaker({ actor: trainer ?? into ?? out });
  await ChatMessage.implementation.create({
    speaker,
    content: `<div class="pmp-switch-card"><p><i class="fa-solid fa-circle-dot"></i> ${parts.join(" ")}</p>${note.trim() ? `<p class="hint">${note.trim()}</p>` : ""}</div>`
  });
}

/* -------------------------------------------- */
/*  Mestre: tokens, combatentes e efeitos       */
/* -------------------------------------------- */

/**
 * Efeitos de voltar para a Pokébola: estágios e bônus de itens anulados, trava das Choice solta e
 * Dynamax encerrado ("termina se for substituído"). A Mega Evolução dura a batalha e continua.
 */
export async function onRecalled(actor) {
  // Voltar à Pokébola encerra a concentração (p. 51).
  await breakConcentration(actor, "recalled");
  if (!auto()) return;
  await actor.resetStages();
  if (actor.system.battle.dynamax.active) await endDynamax(actor);
  if (actor.getFlag(SYSTEM_ID, "choiceLock")) await actor.unsetFlag(SYSTEM_ID, "choiceLock");
  if (actor.getFlag(SYSTEM_ID, "entered")) await actor.unsetFlag(SYSTEM_ID, "entered");
  // Condições: a alternância do Sonolento e o contador do Gravemente Envenenado recomeçam;
  // o encanto termina (de quem saiu e de quem ele encantou).
  const turns = { ...(actor.system.attributes.statusTurns ?? {}) };
  if ("drowsy" in turns || "badlyPoisoned" in turns) {
    delete turns.drowsy;
    delete turns.badlyPoisoned;
    await actor.setStatusTurns(turns);
  }
  if (actor.statuses.has("charmed")) await actor.removeCondition("charmed", { grace: false });
  if (actor.getFlag(SYSTEM_ID, "charmedBy")) await actor.unsetFlag(SYSTEM_ID, "charmedBy");
  await releaseCharms(actor);
  // Quem saiu solta quem prendeu e sai das próprias prisões.
  await releaseTrapsBy(actor);
  // Flash Fire e carga elétrica valem enquanto o Pokémon está em batalha; Disguise vale pelo combate todo.
  await clearBattleFlags(actor, { keepDisguise: true });
  Hooks.callAll("pmp.pokemonRecalled", actor);
}

async function gmSwitch({ sceneId, actorId, recallTokenId = null, release = null, entry = "now" }, userId) {
  const scene = game.scenes.get(sceneId);
  const actor = game.actors.get(actorId);
  const user = game.users.get(userId) ?? game.user;
  if (!scene || !actor || !actor.testUserPermission(user, "OWNER")) return;
  const combat = game.combats.find(c => c.active && (!c.scene || c.scene.id === sceneId)) ?? null;
  let wasCombatant = false;

  // Sai: guarda a iniciativa, apaga o combatente e o token.
  let initiative = null;
  let actionsLeft = null;
  let leavingActor = null;
  if (recallTokenId) {
    const td = scene.tokens.get(recallTokenId);
    const leaving = td?.actor;
    if (td && leaving && leaving.testUserPermission(user, "OWNER")) {
      const c = combatantOf(combat, td);
      if (c) {
        initiative = c.initiative;
        actionsLeft = c.getFlag(SYSTEM_ID, "actions") ?? null;
        wasCombatant = true;
        await c.delete();
      }
      leavingActor = leaving;
      await td.delete();
      await onRecalled(leaving);
    }
  }
  if (!release) return;

  // Entra: token na posição pedida.
  const td = await actor.getTokenDocument({ x: release.x, y: release.y, hidden: false, actorLink: true });
  const [created] = await scene.createEmbeddedDocuments("Token", [td.toObject()]);
  if (!created || !combat || !(combat.started || wasCombatant)) return;
  if (entry === "nextRound") {
    const pending = [...(combat.getFlag(SYSTEM_ID, "pendingEntries") ?? []), { tokenId: created.id, sceneId }];
    await combat.setFlag(SYSTEM_ID, "pendingEntries", pending);
    return;
  }
  const keep = entry === "keep" && initiative !== null;
  const [c] = await combat.createEmbeddedDocuments("Combatant", [{
    tokenId: created.id, sceneId, actorId: actor.id,
    initiative: keep ? initiative : null,
    // Substituição: não ganha ações novas (mantém as gastas e a espera da reação de quem saiu).
    flags: wasCombatant
      ? { [SYSTEM_ID]: { ...(keep ? { rerollRound: combat.round + 1 } : {}), actions: { ...(actionsLeft ?? {}), from: null } } }
      : {}
  }]);
  await actor.setFlag(SYSTEM_ID, "entered", { combat: combat.id, round: combat.round, done: false });
  // O deslocamento já percorrido pelo anterior é descontado do substituto (p. 47).
  if (wasCombatant && leavingActor) await carryMoveState(leavingActor, actor);
  if (c && !keep) await combat.rollInitiative([c.id], { updateTurn: true });
}

/**
 * Início de rodada: entram os que esperavam e os que assumiram a iniciativa de outro rolam a própria.
 * Chamado pelo motor de turnos (helpers/combat.mjs). Devolve true se a ordem mudou.
 */
export async function switchingNewRound(combat) {
  if (!auto()) return false;
  const pending = combat.getFlag(SYSTEM_ID, "pendingEntries") ?? [];
  const toRoll = [];
  if (pending.length) {
    await combat.unsetFlag(SYSTEM_ID, "pendingEntries");
    const data = [];
    for (const p of pending) {
      const td = game.scenes.get(p.sceneId)?.tokens.get(p.tokenId);
      if (!td?.actor) continue;
      // Entra no início da rodada: já tem as ações desta rodada.
      data.push({ tokenId: td.id, sceneId: p.sceneId, actorId: td.actorId, flags: { [SYSTEM_ID]: { actions: { from: combat.round } } } });
      await td.actor.setFlag(SYSTEM_ID, "entered", { combat: combat.id, round: combat.round, done: false });
    }
    const created = data.length ? await combat.createEmbeddedDocuments("Combatant", data) : [];
    toRoll.push(...created.map(c => c.id));
  }
  for (const c of combat.combatants) {
    const r = c.getFlag(SYSTEM_ID, "rerollRound");
    if (r && combat.round >= r) {
      toRoll.push(c.id);
      await c.unsetFlag(SYSTEM_ID, "rerollRound");
    }
  }
  if (!toRoll.length) return false;
  await combat.rollInitiative(toRoll, { updateTurn: false });
  return true;
}

/** Fim do primeiro turno completo de quem entrou (motor de turnos). */
export async function markEnteredDone(combat, prev) {
  const entered = prev?.getFlag(SYSTEM_ID, "entered");
  if (entered && entered.combat === combat.id && !entered.done) await prev.setFlag(SYSTEM_ID, "entered", { ...entered, done: true });
}

export function registerSwitching() {
  registerGMHandler("switch", gmSwitch);
  // Fichas abertas acompanham quem está em campo.
  const rerender = td => {
    const a = td.actor;
    if (a?.type !== "pokemon") return;
    a.sheet?.rendered && a.sheet.render();
    const tr = a.system.trainerActor;
    tr?.sheet?.rendered && tr.sheet.render();
  };
  Hooks.on("createToken", rerender);
  Hooks.on("deleteToken", rerender);
  Hooks.on("canvasReady", () => {
    for (const app of foundry.applications.instances?.values?.() ?? []) {
      if (app.document?.documentName === "Actor" && app.rendered) app.render();
    }
  });
}
