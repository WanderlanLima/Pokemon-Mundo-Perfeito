/**
 * Economia do turno no Foundry (regras puras em rules/turn-economy.mjs). Configuração: autoSharedActions.
 *
 *  - Deslocamento do turno: o gancho `moveToken` (v13) mede o custo do caminho dos movimentos voluntários
 *    (arrastar/teclado) e soma em `flags.turnMove` = {combat, round, used, dashes, disengaged, warned}.
 *    Pokémon: no próprio turno. Treinador: na janela. Passar do limite só avisa (o Mestre decide).
 *  - Ataque de oportunidade: sair do alcance de um inimigo que o vê oferece a reação ao dono dele.
 *  - Ações de Combate (p. 49–50): Disparada, Desengajar, Esquivar, Ajudar, Esconder, Procurar, Preparar.
 *  - Surpresa (p. 48): diálogo do Mestre no início do combate.
 *  - Alcance de comando (30 m) e ordem de lançamento dos Treinadores.
 */
import { SYSTEM_ID } from "../config.mjs";
import { environmentStartOfTurn, toggleHoldBreath } from "./environment.mjs";
import { hasTransformer, transformerAction } from "./transformer.mjs";
import { bossSpeedBonus, bossNoOpportunity, bossButtons, bossButton } from "./bosses.mjs";
import {
  reachOf, COMMAND_RANGE_M, movementBudget, overBudget, leftReach, VOLUNTARY_METHODS, isSurprised, COMBAT_ACTIONS
} from "../rules/turn-economy.mjs";
import { toMeters } from "../rules/switching.mjs";
import { actionOptions } from "../rules/actions.mjs";
import { ownerCall } from "./socket.mjs";
import { tokenOf } from "./abilities.mjs";
import { edgeMeters } from "./condition-effects.mjs";
import { actionsEnabled, spendAction } from "./actions.mjs";
import { inWindow, trainerOfCombatant, combatTrainers, windowEnabled } from "./trainer-window.mjs";
import { startConcentration, finishConcentration } from "./concentration.mjs";
import { extinguishAction, shakeAction, frightenedMoveCheck, humanStartOfTurn, humanEndOfTurn } from "./human-conditions.mjs";
import { grappleAction, escapeAction, releaseAction, dangerAction, shoveAction, throwAction, unarmedAction, grappleEntries, heldBy, dragBudget } from "./grapple.mjs";
import { pathCost, afterMove, terrainEnabled, actorTerrain, dashOnSlippery, standUpCost, jumpInfo, toggleMount } from "./terrain.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const alive = a => (a?.system?.attributes?.hp?.value ?? 0) > 0;
const Dialog = () => foundry.applications.api.DialogV2;
const INCAPACITATED = ["frozen", "asleep", "stunned", "petrified", "incapacitated", "fascinated", "fainted"];
const incapacitated = a => !alive(a) || INCAPACITATED.some(k => a?.statuses?.has(k));
const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);

export const economyEnabled = () => actionsEnabled();
const activeCombat = () => (game.combat?.started ? game.combat : null);

/* -------------------------------------------- */
/*  Deslocamento do turno                       */
/* -------------------------------------------- */

/** Deslocamento máximo do ator (o maior entre seus tipos de deslocamento). */
export function speedOf(actor) {
  const s = actor?.system?.attributes?.speed ?? actor?.system?.attributes?.speeds ?? {};
  return Math.max(0, ...Object.values(s).map(v => Number(v) || 0));
}

/** Estado do deslocamento nesta rodada (zerado ao virar a rodada). */
export function moveState(actor, combat = activeCombat()) {
  const f = actor?.getFlag?.(SYSTEM_ID, "turnMove");
  if (!combat || !f || f.combat !== combat.id || f.round !== combat.round) return { combat: combat?.id ?? null, round: combat?.round ?? 0, used: 0, moved: 0, dashes: 0, disengaged: false, warned: false, hazard: false };
  return f;
}
async function setMoveState(actor, patch) {
  const cur = moveState(actor);
  return call(actor, "setFlag", SYSTEM_ID, "turnMove", { ...cur, ...patch });
}

/** É a vez de agir deste ator? (Pokémon: o próprio turno; Treinador: a janela, ou o turno dele sem a regra da janela.) */
export function actingNow(actor, combat = activeCombat()) {
  if (!combat || !actor) return false;
  if (actor.type === "pokemon") return combat.combatant?.actor?.id === actor.id;
  if (windowEnabled() && combat.combatants.some(c => trainerOfCombatant(c)?.id === actor.id)) return inWindow(actor, combat);
  return combat.combatant?.actor?.id === actor.id;
}

/** Deslocamento total do turno (com Disparadas; surpreso = 0). */
export function moveBudget(actor) {
  const st = moveState(actor);
  // Velocidade Lendária: o deslocamento dobra neste turno.
  const total = movementBudget({ speed: speedOf(actor), dashes: st.dashes, surprised: actor?.statuses?.has("surprised") }) + bossSpeedBonus(actor);
  // Arrastando um agarrado: limite pelo tamanho (sem Disparada).
  const drag = dragBudget(actor, speedOf(actor));
  return drag === null ? total : Math.min(total, drag);
}

async function warnGM(actor, html) {
  ui.notifications.warn(html.replace(/<[^>]+>/g, ""));
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="pmp-fail pmp-actions-warn"><i class="fa-solid fa-shoe-prints"></i> ${html}</p>`,
    whisper: gmIds()
  });
}

/** Movimento de um token (gancho moveToken do v13). Conta na vez de quem se move; fora dela, avisa. */
async function onMoveToken(doc, movement, operation, user) {
  if (!economyEnabled() || !activeCombat()) return;
  const actor = doc.actor;
  if (!actor || !["pokemon", "trainer"].includes(actor.type)) return;
  const voluntary = VOLUNTARY_METHODS.has(movement?.method);
  // Ataque de oportunidade: o Mestre ativo verifica.
  if (voluntary && game.users.activeGM?.isSelf) await checkOpportunity(doc, movement);
  if (!voluntary || user?.id !== game.user.id) return;
  // Custo pelo caminho: distância + terreno difícil, rastejar, nadar/escalar sem deslocamento, espaço de criaturas.
  const cost = pathCost(doc, movement);
  const dist = cost.meters + (terrainEnabled() ? cost.extra : 0);
  if (!(dist > 0)) return;
  await afterMove(doc, cost, moveState(actor), patch => setMoveState(actor, patch));
  // Amedrontado não se aproxima da fonte; Enjoado faz padrão OU movimento.
  await frightenedMoveCheck(actor, movement.origin);
  if (actor.statuses?.has("nauseated") && stdSpent(actor)) await warnGM(actor, T("PMP.Human.nauseated", { name: esc(actor.name) }));
  if (!actingNow(actor)) {
    if (!game.user.isGM) await warnGM(actor, T("PMP.Economy.notTurn", { name: esc(actor.name) }));
    return;
  }
  const st = moveState(actor);
  const used = Math.round((st.used + dist) * 100) / 100;
  const budget = moveBudget(actor);
  const over = overBudget(used, budget);
  await setMoveState(actor, { used, moved: Math.round(((st.moved ?? 0) + cost.meters) * 100) / 100, warned: st.warned || over });
  if (over && !st.warned) await warnGM(actor, T("PMP.Economy.over", { name: esc(actor.name), used, budget }));
}

/** Substituição no mesmo turno: o deslocamento do anterior é descontado do novo (p. 47). */
export async function carryMoveState(fromActor, toActor) {
  if (!economyEnabled() || !fromActor || !toActor) return;
  const st = moveState(fromActor);
  if (st.used || st.dashes) await call(toActor, "setFlag", SYSTEM_ID, "turnMove", { ...st });
}

/* -------------------------------------------- */
/*  Ataque de oportunidade (p. 54)              */
/* -------------------------------------------- */

function cellStep(scene) {
  const ft = (scene?.grid?.units ?? "m").toLowerCase().startsWith("f");
  return ft ? 1.5 : (scene?.grid?.distance ?? 1.5);
}
/** Distância borda a borda entre um token (numa posição) e outro. */
function edgeAt(td, pos, other) {
  const scene = td.parent;
  const size = scene?.grid?.size ?? canvas.grid.size;
  const c = (d, p) => ({ x: (p?.x ?? d.x) + (d.width * size) / 2, y: (p?.y ?? d.y) + (d.height * size) / 2 });
  try {
    const raw = canvas.grid.measurePath([c(td, pos), c(other)]).distance;
    const m = toMeters(raw, scene.grid.units);
    return Math.max(0, m - ((Math.max(td.width, td.height) - 1) + (Math.max(other.width, other.height) - 1)) / 2 * cellStep(scene));
  } catch { return null; }
}
const hostile = (a, b) => {
  const D = CONST.TOKEN_DISPOSITIONS;
  return (a.disposition === D.FRIENDLY && b.disposition === D.HOSTILE) || (a.disposition === D.HOSTILE && b.disposition === D.FRIENDLY);
};

const hasFeat = (actor, id) => (actor?.items ?? []).some(i => i.type === "feat" && i.system.identifier === id);

async function checkOpportunity(doc, movement) {
  const actor = doc.actor;
  const disengaged = moveState(actor).disengaged;
  // Mobilidade: depois de um Move corpo a corpo danoso, as criaturas atacadas não fazem ataque de oportunidade.
  const mobile = actor.getFlag(SYSTEM_ID, "mobileVs");
  const combatNow = activeCombat();
  const spared = mobile && mobile.combat === combatNow?.id && mobile.round === combatNow?.round ? new Set(mobile.targets ?? []) : new Set();
  // Destreza Lendária: move sem provocar ataque de oportunidade.
  if (bossNoOpportunity(actor)) return;
  const origin = movement.origin ?? { x: doc.x, y: doc.y };
  const combat = activeCombat();
  for (const c of combat.combatants) {
    const td = c.token;
    const foe = c.actor;
    if (!td || !foe || td.id === doc.id || td.parent?.id !== doc.parent?.id || !hostile(td, doc)) continue;
    // Desengajar não protege de quem tem Sentinela.
    if (disengaged && !hasFeat(foe, "sentinela")) continue;
    if (spared.has(foe.uuid)) continue;
    if (incapacitated(foe) || foe.statuses?.has("blinded") || foe.statuses?.has("confused")) continue;
    if (doc.actor?.statuses?.has("invisible") || doc.actor?.statuses?.has("hidden")) continue;
    const reach = reachOf(foe.system?.attributes?.size ?? "medium");
    const before = edgeAt(doc, origin, td), after = edgeAt(doc, null, td);
    if (!leftReach({ before, after, reach })) continue;
    const owners = game.users.filter(u => !u.isGM && foe.testUserPermission(u, "OWNER")).map(u => u.id);
    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: foe }),
      content: `<div class="pmp-chat-card pmp-oa-card"><p><i class="fa-solid fa-person-running"></i> ${T("PMP.Economy.oaOffer", { mover: esc(actor.name), foe: esc(foe.name) })}</p>
        <button type="button" data-pmp-oa="${foe.uuid}" data-pmp-oa-target="${doc.uuid}"><i class="fa-solid fa-bolt"></i> ${T("PMP.Economy.oaButton")}</button></div>`,
      whisper: [...new Set([...gmIds(), ...owners])],
      flags: { [SYSTEM_ID]: { oa: true } }
    });
  }
}

/** Moves que servem para o ataque de oportunidade: corpo a corpo, danosos, "1 ação". */
function oaMoves(actor) {
  return actor.items.filter(i => i.type === "move" && i.system.range?.melee && i.system.hasDamage
    && actionOptions({ type: i.system.activation?.type, text: i.system.activation?.text }).includes("std")
    && (!(i.system.pp?.max > 0) || i.system.pp.value > 0));
}

async function runOpportunity(foeUuid, targetUuid) {
  const foe = await fromUuid(foeUuid), td = await fromUuid(targetUuid);
  if (!foe || !td) return;
  let moves = oaMoves(foe);
  if (!moves.length) {
    const struggle = foe.items.find(i => i.type === "move" && (i.system.identifier === "struggle"));
    if (struggle) moves = [struggle];
  }
  if (!moves.length) return ui.notifications.warn(T("PMP.Economy.oaNoMove", { name: foe.name }));
  let item = moves[0];
  if (moves.length > 1) {
    const id = await Dialog().prompt({
      window: { title: T("PMP.Economy.oaButton") }, rejectClose: false,
      content: `<div class="form-group"><label>${T("PMP.Economy.oaPick")}</label><select name="m">${moves.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join("")}</select></div>`,
      ok: { callback: (ev, b) => b.form.elements.m.value }
    });
    if (!id) return;
    item = foe.items.get(id);
  }
  // Sentinela: se o ataque acertar, o deslocamento do alvo vai a 0 (ver sentinelOnHit).
  if (hasFeat(foe, "sentinela")) await foe.setFlag(SYSTEM_ID, "oaPending", { target: td.actor?.uuid ?? null, round: activeCombat()?.round ?? 0 });
  // Mira em quem saiu do alcance e usa como reação.
  const tok = td.object;
  if (tok) tok.setTarget(true, { releaseOthers: true, groupSelection: false });
  const { useMove } = await import("../documents/move-workflow.mjs");
  return useMove(item, { kinds: ["reaction"] });
}

/* -------------------------------------------- */
/*  Ações de Combate (p. 49–50)                 */
/* -------------------------------------------- */

const LABELS = ["dash", "disengage", "dodge", "help", "hide", "search", "ready", "aid"];
/** Agarrão e afins: escapar só se agarrado; soltar e Perigo só se agarra alguém; desarmado no Treinador. */
/** Std já gasto nesta rodada (Enjoado). */
function stdSpent(actor) {
  const combat = activeCombat();
  if (!combat) return false;
  const c = combat.combatants.find(x => x.actor?.id === actor.id);
  return !!c?.getFlag(SYSTEM_ID, "actions")?.std;
}
const HUMAN_LABELS = actor => [
  ...(actor.statuses?.has("onFire") ? ["extinguish"] : []),
  ...((tokenOf(actor)?.parent?.tokens ?? []).some(t => t.actor?.statuses?.has("fascinated") && t.actor !== actor) ? ["shake"] : [])
];
const GRAPPLE_LABELS = actor => [
  "grapple", "shove", "throw",
  ...(grappleEntries(actor).length ? ["escape"] : []),
  ...(heldBy(actor).length ? ["release", "danger"] : []),
  ...(actor.type === "trainer" ? ["unarmed"] : [])
];
/** Primeiros socorros (p. 59): Medicina CD 10 estabiliza um Treinador a 0 PV; o Curandeiro dá 1 PV. */
async function firstAidAction(actor) {
  const near = (tokenOf(actor)?.parent?.tokens ?? []).map(t => t.actor)
    .filter(a => a && a !== actor && a.type !== "pokemon" && (a.system?.attributes?.hp?.value ?? 1) <= 0 && !a.system?.attributes?.death?.stable && !a.statuses?.has("dead"));
  const reach = near.filter(a => { const d = tokenOf(a) && tokenOf(actor) ? edgeAt(tokenOf(actor), null, tokenOf(a)) : null; return d === null || d <= 1.5; });
  if (!reach.length) return ui.notifications.warn(T("PMP.Economy.aidNone"));
  let target = reach[0];
  if (reach.length > 1) {
    const uuid = await Dialog().prompt({
      window: { title: T("PMP.Economy.action.aid") }, rejectClose: false,
      content: `<div class="form-group"><select name="t">${reach.map(a => `<option value="${a.uuid}">${esc(a.name)}</option>`).join("")}</select></div>`,
      ok: { callback: (ev, b) => b.form.elements.t.value }
    });
    target = uuid ? fromUuidSync(uuid) : null;
  }
  if (!target) return null;
  if (activeCombat()) await spendAction(actor, "std");
  const r = await actor.rollSkill("med");
  if (!r) return null;
  const ok = r.total >= 10;
  const healer = (actor.items ?? []).some(i => i.type === "feat" && i.system.identifier === "curandeiro");
  if (ok) {
    const update = { "system.attributes.death.success": 0, "system.attributes.death.failure": 0 };
    if (healer) Object.assign(update, { "system.attributes.hp.value": 1, "system.attributes.death.stable": false });
    else update["system.attributes.death.stable"] = true;
    await call(target, "update", update);
  }
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="${ok ? "pmp-success" : "pmp-fail"}"><i class="fa-solid fa-kit-medical"></i> ${T(ok ? (healer ? "PMP.Economy.aidHealer" : "PMP.Economy.aidOk") : "PMP.Economy.aidFail", { name: esc(actor.name), target: esc(target.name), total: r.total })}</p>`
  });
}

const GRAPPLE_HANDLERS = {
  aid: firstAidAction, extinguish: extinguishAction, shake: shakeAction,
  grapple: grappleAction, escape: escapeAction, release: releaseAction, danger: dangerAction,
  shove: shoveAction, throw: throwAction, unarmed: unarmedAction
};
/** Extras fora das Ações de Combate (não gastam ação): salto; montar (Treinador). */
const EXTRAS = actor => ["jump", "breath", ...(actor.type === "trainer" ? ["mount"] : [])];

/** Janela das Ações de Combate do ator. */
export async function openCombatActions(actor) {
  if (!actor) return null;
  const st = moveState(actor);
  const pick = await Dialog().wait({
    window: { title: T("PMP.Economy.title", { name: actor.name }) }, rejectClose: false,
    content: `<p class="hint">${T("PMP.Economy.moveLine", { used: st.used, budget: moveBudget(actor) })}</p>`,
    buttons: [...[...LABELS, ...GRAPPLE_LABELS(actor), ...HUMAN_LABELS(actor)].map(k => ({ action: k, label: T(`PMP.Economy.action.${k}`) })),
      ...EXTRAS(actor).map(k => ({ action: k, label: T(`PMP.Economy.extra.${k}`) })),
      ...(hasTransformer(actor) ? [{ action: "transformer", label: T("PMP.Transformer.button"), icon: "fa-solid fa-gears" }] : []),
      ...bossButtons(actor).map(k => ({ action: k, label: T(`PMP.Boss.button.${k}`), icon: "fa-solid fa-crown" }))]
  });
  if (!pick) return null;
  if (pick === "jump") return jumpInfo(actor);
  if (pick === "mount") return toggleMount(actor);
  if (pick === "breath") return toggleHoldBreath(actor);
  if (pick === "transformer") return transformerAction(actor, { spendAction });
  if (pick.startsWith("leg")) return bossButton(actor, pick, { spendAction, speedOf });
  return combatAction(actor, pick);
}

/** Executa uma Ação de Combate (gasta a ação; o uso a mais só avisa). */
export async function combatAction(actor, key) {
  if (!COMBAT_ACTIONS[key] || !actor) return null;
  const say = (k, data = {}) => ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-hand"></i> ${T(`PMP.Economy.done.${k}`, { name: esc(actor.name), ...data })}</p>`
  });
  if (GRAPPLE_HANDLERS[key]) return GRAPPLE_HANDLERS[key](actor);
  if (key === "help") return helpAction(actor);
  if (key === "ready") return readyAction(actor);
  if (activeCombat()) await spendAction(actor, COMBAT_ACTIONS[key]);
  switch (key) {
    case "dash": {
      // Lento não usa Disparada (p. 71).
      if (actor.statuses?.has("slowed")) await warnGM(actor, T("PMP.Human.slowedDash", { name: esc(actor.name) }));
      // Arrastando um agarrado não dá para usar Disparada (p. 54).
      if (heldBy(actor).length) await warnGM(actor, T("PMP.Grapple.noDash", { name: esc(actor.name) }));
      await setMoveState(actor, { dashes: moveState(actor).dashes + 1, warned: false });
      // Escorregadio: Acrobacia CD 15 ao final do turno, ou Caído.
      const slip = await dashOnSlippery(actor);
      return say(slip ? "dashSlip" : "dash", { budget: moveBudget(actor) });
    }
    case "disengage": await setMoveState(actor, { disengaged: true }); return say("disengage");
    case "dodge": if (!actor.statuses.has("dodging")) await actor.toggleStatusEffect("dodging", { active: true }); return say("dodge");
    case "hide": {
      if (terrainEnabled() && actorTerrain(actor).kinds.has("concealing")) await say("hideTerrain");
      const r = await actor.rollSkill("ste");
      if (r) {
        await actor.setFlag(SYSTEM_ID, "hiddenDC", r.total);
        if (!actor.statuses.has("hidden")) await actor.toggleStatusEffect("hidden", { active: true });
      }
      return r;
    }
    case "search": {
      const skill = await Dialog().wait({
        window: { title: T("PMP.Economy.action.search") }, rejectClose: false,
        buttons: ["prc", "inv"].map(k => ({ action: k, label: T(CONFIG.PMP.skills[k].label) }))
      });
      return skill ? actor.rollSkill(skill) : null;
    }
  }
  return null;
}

/** Ajudar: o aliado tem vantagem no próximo teste, ou no 1º ataque contra um inimigo a 1,5 m de você. */
async function helpAction(actor) {
  const combat = activeCombat();
  const mine = tokenOf(actor);
  const others = (combat?.combatants ?? []).map(c => c.actor).filter(a => a && a !== actor && alive(a));
  for (const t of combatTrainers(combat ?? { combatants: [] })) if (t !== actor && !others.includes(t)) others.push(t);
  const allies = others.filter(a => { const td = tokenOf(a); return !mine || !td || !hostile(mine, td); });
  const foes = others.filter(a => { const td = tokenOf(a); return mine && td && hostile(mine, td) && edgeAt(mine, null, td) <= 1.5; });
  if (!allies.length) return ui.notifications.warn(T("PMP.Economy.noAlly"));
  const opt = list => list.map(a => `<option value="${a.uuid}">${esc(a.name)}</option>`).join("");
  const res = await Dialog().prompt({
    window: { title: T("PMP.Economy.action.help") }, rejectClose: false,
    content: `<div class="pmp-wizard">
      <div class="form-group"><label>${T("PMP.Economy.helpAlly")}</label><select name="ally">${opt(allies)}</select></div>
      <div class="form-group"><label>${T("PMP.Economy.helpMode")}</label><select name="mode">
        <option value="check">${T("PMP.Economy.helpCheck")}</option>
        ${foes.length ? `<option value="attack">${T("PMP.Economy.helpAttack")}</option>` : ""}</select></div>
      ${foes.length ? `<div class="form-group"><label>${T("PMP.Economy.helpFoe")}</label><select name="foe">${opt(foes)}</select></div>` : ""}
    </div>`,
    ok: { callback: (ev, b) => ({ ally: b.form.elements.ally.value, mode: b.form.elements.mode.value, foe: b.form.elements.foe?.value ?? null }) }
  });
  if (!res) return null;
  const ally = await fromUuid(res.ally);
  if (!ally) return null;
  if (combat) await spendAction(actor, "std");
  const foe = res.mode === "attack" && res.foe ? await fromUuid(res.foe) : null;
  await call(ally, "setFlag", SYSTEM_ID, "helped", { by: actor.uuid, mode: foe ? "attack" : "check", target: foe?.uuid ?? null, combat: combat?.id ?? null });
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-handshake-angle"></i> ${T(foe ? "PMP.Economy.done.helpAttack" : "PMP.Economy.done.helpCheck", { name: esc(actor.name), ally: esc(ally.name), foe: esc(foe?.name ?? "") })}</p>`
  });
}

/** Ajuda ativa para este teste/ataque (e quem consome). */
export function helpFor(actor, { target = null, check = false } = {}) {
  const h = actor?.getFlag?.(SYSTEM_ID, "helped");
  if (!h || !economyEnabled()) return null;
  if (check) return h.mode === "check" ? h : null;
  return h.mode === "attack" && target && h.target === target.uuid ? h : null;
}
export async function consumeHelp(actor) {
  if (actor?.getFlag?.(SYSTEM_ID, "helped")) await call(actor, "unsetFlag", SYSTEM_ID, "helped");
}
/** Início do turno de quem ajudou: a ajuda que ninguém usou acaba. */
async function expireHelpsBy(actor, combat) {
  for (const c of combat.combatants) {
    const a = c.actor;
    if (a?.getFlag(SYSTEM_ID, "helped")?.by === actor.uuid) await a.unsetFlag(SYSTEM_ID, "helped");
  }
  for (const t of combatTrainers(combat)) if (t.getFlag(SYSTEM_ID, "helped")?.by === actor.uuid) await t.unsetFlag(SYSTEM_ID, "helped");
}

/** Preparar: escolhe o Move (PP pago agora) e o gatilho; vira reação até o início do próximo turno. */
async function readyAction(actor) {
  const moves = actor.items.filter(i => i.type === "move" && (!(i.system.pp?.max > 0) || i.system.pp.value > 0));
  if (!moves.length) return ui.notifications.warn(T("PMP.Economy.oaNoMove", { name: actor.name }));
  const res = await Dialog().prompt({
    window: { title: T("PMP.Economy.action.ready") }, rejectClose: false,
    content: `<div class="pmp-wizard">
      <div class="form-group"><label>${T("PMP.Economy.readyMove")}</label><select name="m">${moves.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join("")}</select></div>
      <div class="form-group"><label>${T("PMP.Economy.readyTrigger")}</label><input type="text" name="trigger" placeholder="${T("PMP.Economy.readyExample")}"></div>
    </div>`,
    ok: { callback: (ev, b) => ({ id: b.form.elements.m.value, trigger: b.form.elements.trigger.value }) }
  });
  if (!res) return null;
  const item = actor.items.get(res.id);
  if (!item) return null;
  if (activeCombat()) await spendAction(actor, "std");
  if (item.system.pp?.max > 0 && game.settings.get(SYSTEM_ID, "autoPP")) await item.update({ "system.pp.value": Math.max(0, item.system.pp.value - 1) });
  await actor.setFlag(SYSTEM_ID, "readied", { itemId: item.id, trigger: res.trigger, combat: game.combat?.id ?? null, round: game.combat?.round ?? 0 });
  // Preparar exige concentração (p. 50): se quebrar, o Move e o PP se perdem.
  await startConcentration(actor, { id: `ready:${item.id}`, name: T("PMP.Economy.readyConc", { move: item.name }), itemId: item.id, kind: "readied" });
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card"><p><i class="fa-solid fa-hourglass-start"></i> ${T("PMP.Economy.done.ready", { name: esc(actor.name), move: esc(item.name), trigger: esc(res.trigger || "—") })}</p>
      <button type="button" data-pmp-readied="${actor.uuid}"><i class="fa-solid fa-bolt"></i> ${T("PMP.Economy.readyUse", { move: esc(item.name) })}</button></div>`,
    flags: { [SYSTEM_ID]: { readied: true } }
  });
}

async function useReadied(actorUuid) {
  const actor = await fromUuid(actorUuid);
  const r = actor?.getFlag(SYSTEM_ID, "readied");
  const item = r && actor.items.get(r.itemId);
  if (!item) return ui.notifications.warn(T("PMP.Economy.readyGone"));
  await actor.unsetFlag(SYSTEM_ID, "readied");
  await finishConcentration(actor, `ready:${item.id}`);
  const { useMove } = await import("../documents/move-workflow.mjs");
  return useMove(item, { kinds: ["reaction"], skipPP: true });
}

/** Esconder: atacar (ou usar Move contra alguém) revela a posição. */
export async function revealHidden(actor) {
  if (actor?.statuses?.has("hidden")) {
    await call(actor, "toggleStatusEffect", "hidden", { active: false });
    await call(actor, "unsetFlag", SYSTEM_ID, "hiddenDC");
  }
}

/* -------------------------------------------- */
/*  Surpresa (p. 48)                            */
/* -------------------------------------------- */

const hasAlert = a => (a?.items ?? []).some(i => i.type === "feat" && i.system.identifier === "alerta") && alive(a);
const passivePerception = a => a?.system?.skills?.prc?.passive ?? 10 + (a?.system?.skills?.prc?.total ?? 0);

/** Início do combate (Mestre): quem tentou ser furtivo, Furtividade × Percepção passiva, quem está surpreso. */
export async function surpriseAtStart(combat) {
  if (!economyEnabled() || !game.user.isGM) return;
  const creatures = [...combat.combatants.map(c => c.actor).filter(Boolean), ...combatTrainers(combat)];
  const list = [...new Set(creatures)];
  if (list.length < 2) return;
  const row = a => `<label class="pmp-check"><input type="checkbox" name="s" value="${a.uuid}"> ${esc(a.name)}</label>`;
  const sneakers = await Dialog().wait({
    window: { title: T("PMP.Economy.surpriseTitle") }, rejectClose: false,
    content: `<div class="pmp-wizard"><p>${T("PMP.Economy.surpriseAsk")}</p><div class="pmp-check-list">${list.map(row).join("")}</div></div>`,
    buttons: [
      { action: "none", label: T("PMP.Economy.surpriseNone"), default: true },
      { action: "roll", label: T("PMP.Economy.surpriseRoll"), callback: (ev, b) => [...b.form.querySelectorAll("[name=s]:checked")].map(i => i.value) }
    ]
  });
  if (!Array.isArray(sneakers) || !sneakers.length) return;
  // Furtividade de cada furtivo (rolagem pública da perícia).
  const stealth = new Map();
  for (const uuid of sneakers) {
    const a = await fromUuid(uuid);
    const r = a && await a.rollSkill("ste");
    if (r) stealth.set(a, r.total);
  }
  const sideOf = a => tokenOf(a)?.disposition ?? null;
  const surprised = [];
  for (const a of list) {
    if (stealth.has(a)) continue;
    const vs = [...stealth.entries()].filter(([s]) => sideOf(s) !== null && sideOf(a) !== null && hostile(tokenOf(s), tokenOf(a))).map(([, v]) => v);
    if (isSurprised({ passive: passivePerception(a), stealths: vs, alert: hasAlert(a) })) surprised.push(a);
  }
  // Confirmação do Mestre.
  const confirm = await Dialog().wait({
    window: { title: T("PMP.Economy.surpriseTitle") }, rejectClose: false,
    content: `<div class="pmp-wizard"><p>${T("PMP.Economy.surpriseConfirm")}</p><div class="pmp-check-list">${list.filter(a => !stealth.has(a)).map(a =>
      `<label class="pmp-check"><input type="checkbox" name="s" value="${a.uuid}" ${surprised.includes(a) ? "checked" : ""}> ${esc(a.name)} <small>(${T("PMP.Economy.passive")} ${passivePerception(a)})</small></label>`).join("")}</div></div>`,
    buttons: [{ action: "ok", label: T("PMP.Economy.surpriseApply"), default: true, callback: (ev, b) => [...b.form.querySelectorAll("[name=s]:checked")].map(i => i.value) }]
  });
  if (!Array.isArray(confirm) || !confirm.length) return;
  const names = [];
  for (const uuid of confirm) {
    const a = await fromUuid(uuid);
    if (!a) continue;
    if (!a.statuses.has("surprised")) await a.toggleStatusEffect("surprised", { active: true });
    names.push(a.name);
  }
  await ChatMessage.implementation.create({ content: `<p><i class="fa-solid fa-exclamation"></i> ${T("PMP.Economy.surprised", { list: esc(names.join(", ")) })}</p>` });
}

/** Fim do 1º turno (Pokémon) ou da 1ª janela (Treinador): a surpresa acaba. */
export async function endSurprise(actor) {
  if (actor?.statuses?.has("surprised")) await actor.toggleStatusEffect("surprised", { active: false });
}

/* -------------------------------------------- */
/*  Turno: comando, ajuda e preparação          */
/* -------------------------------------------- */

/** Início do turno (Mestre): ajuda e Move preparado expiram; aviso de alcance de comando. */
export async function economyStartOfTurn(combat, actor) {
  if (!economyEnabled() || !actor) return;
  await expireHelpsBy(actor, combat);
  const r = actor.getFlag(SYSTEM_ID, "readied");
  if (r && (r.combat !== combat.id || combat.round > r.round)) {
    await actor.unsetFlag(SYSTEM_ID, "readied");
    await finishConcentration(actor, `ready:${r.itemId}`);
  }
  // Um Treinador só comanda um Pokémon a até 30 m (p. 47).
  const trainer = actor.type === "pokemon" ? actor.system.trainerActor : null;
  const a = tokenOf(actor), b = trainer && tokenOf(trainer);
  if (a && b && a.parent?.id === b.parent?.id) {
    const d = edgeAt(a, null, b);
    if (d !== null && d > COMMAND_RANGE_M) {
      await ChatMessage.implementation.create({
        speaker: ChatMessage.implementation.getSpeaker({ actor }),
        content: `<p class="hint"><i class="fa-solid fa-tower-broadcast"></i> ${T("PMP.Economy.commandRange", { name: esc(actor.name), trainer: esc(trainer.name), d: Math.round(d) })}</p>`,
        whisper: [...new Set([...gmIds(), ...game.users.filter(u => trainer.testUserPermission(u, "OWNER")).map(u => u.id)])]
      });
    }
  }
}

/** Fim do turno (Mestre): a surpresa do Pokémon acaba. */
export async function economyEndOfTurn(combat, actor) {
  if (!economyEnabled() || !actor) return;
  await endSurprise(actor);
}

/* -------------------------------------------- */
/*  Ordem de lançamento (p. 48, opcional)       */
/* -------------------------------------------- */

/** Cada Treinador rola iniciativa; o menor lança o Pokémon primeiro. */
export async function launchOrder() {
  const trainers = [...new Set((canvas.scene?.tokens ?? []).map(t => t.actor).filter(a => a?.type === "trainer"))];
  if (trainers.length < 2) return ui.notifications.info(T("PMP.Economy.launchNeed"));
  const rows = [];
  for (const t of trainers) {
    const r = await new Roll(`1d20 + ${t.system.attributes?.init?.value ?? t.system.abilities?.dex?.mod ?? 0}`).evaluate();
    rows.push({ t, total: r.total });
  }
  rows.sort((a, b) => a.total - b.total);
  return ChatMessage.implementation.create({
    content: `<div class="pmp-chat-card"><p><strong>${T("PMP.Economy.launchTitle")}</strong></p><ol>${rows.map(r => `<li>${esc(r.t.name)} (${r.total})</li>`).join("")}</ol><p class="hint">${T("PMP.Economy.launchHint")}</p></div>`
  });
}

/* -------------------------------------------- */
/*  Registro                                    */
/* -------------------------------------------- */

function onRenderTracker(app, html) {
  if (!economyEnabled()) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const combat = app?.viewed ?? game.combat;
  if (!root || !combat) return;
  // Ordem de lançamento (Mestre, antes de começar).
  if (game.user.isGM && !combat.started && !root.querySelector(".pmp-launch-btn")) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pmp-launch-btn"; b.title = T("PMP.Economy.launchTitle");
    b.innerHTML = `<i class="fa-solid fa-flag-checkered"></i> ${T("PMP.Economy.launchTitle")}`;
    b.addEventListener("click", ev => { ev.preventDefault(); launchOrder(); });
    (root.querySelector(".combat-tracker-header, header") ?? root).append(b);
  }
  if (!combat.started) return;
  for (const li of root.querySelectorAll("[data-combatant-id]")) {
    const c = combat.combatants.get(li.dataset.combatantId);
    const name = li.querySelector(".token-name, .name, h4") ?? li;
    const actors = [];
    if (c?.actor?.isOwner && combat.combatant?.id === c.id) actors.push(c.actor);
    const trainer = trainerOfCombatant(c);
    if (trainer?.isOwner && inWindow(trainer, combat) && combat.combatant?.id === c.id) actors.push(trainer);
    for (const a of actors) {
      const st = moveState(a, combat);
      const b = document.createElement("button");
      b.type = "button"; b.className = "pmp-econ-btn";
      b.title = `${T("PMP.Economy.title", { name: a.name })} · ${T("PMP.Economy.moveLine", { used: st.used, budget: moveBudget(a) })}`;
      b.innerHTML = `<i class="fa-solid fa-${a.type === "trainer" ? "user" : "paw"}"></i> ${st.used}/${moveBudget(a)} m`;
      b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); openCombatActions(a); });
      name.append(b);
    }
  }
}

function onRenderChat(message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  root.querySelectorAll("[data-pmp-oa]").forEach(btn => btn.addEventListener("click", ev => {
    ev.preventDefault();
    runOpportunity(btn.dataset.pmpOa, btn.dataset.pmpOaTarget);
  }));
  root.querySelectorAll("[data-pmp-readied]").forEach(btn => btn.addEventListener("click", ev => {
    ev.preventDefault();
    useReadied(btn.dataset.pmpReadied);
  }));
}

/** Levantar-se (tirar Caído) na própria vez custa metade do deslocamento (Atleta: 1,5 m). */
async function onDeleteEffect(effect, options, userId) {
  const actor = effect.parent;
  if (!economyEnabled() || userId !== game.user.id || !(actor instanceof Actor) || !effect.statuses?.has("prone")) return;
  if (!activeCombat() || !actingNow(actor) || options?.pmpForced) return;
  const st = moveState(actor);
  const c = standUpCost(actor, speedOf(actor));
  const budget = moveBudget(actor);
  if (st.used + c > budget + 0.01) await warnGM(actor, T("PMP.Economy.standShort", { name: esc(actor.name), cost: c, left: Math.max(0, budget - st.used) }));
  await setMoveState(actor, { used: Math.round((st.used + c) * 100) / 100 });
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="hint"><i class="fa-solid fa-person-arrow-up-from-line"></i> ${T("PMP.Economy.stand", { name: esc(actor.name), cost: c })}</p>`
  });
}

export function registerCombatActions() {
  Hooks.on("moveToken", onMoveToken);
  Hooks.on("deleteActiveEffect", onDeleteEffect);
  Hooks.on("renderCombatTracker", onRenderTracker);
  Hooks.on("renderChatMessageHTML", onRenderChat);
  // Treinador: a surpresa acaba no fim da 1ª janela.
  Hooks.on("pmp.trainerWindowEnd", async (trainer, combatant, combat) => {
    if (!game.users.activeGM?.isSelf) return;
    await endSurprise(trainer);
    // Efeitos de fim de turno do humano acontecem no fim da janela (Em Chamas, Envenenado).
    await humanEndOfTurn(trainer);
    const { terrainEndOfTurn } = await import("./terrain.mjs");
    if (combat) await terrainEndOfTurn(combat, trainer, moveState(trainer, combat).moved ?? 0);
  });
  Hooks.on("pmp.trainerWindow", async (trainer, combatant, combat) => {
    if (game.users.activeGM?.isSelf && combat) {
      await economyStartOfTurn(combat, trainer);
      // Início da janela: Confuso (humano), asfixia e Sufocado.
      await humanStartOfTurn(trainer);
      await environmentStartOfTurn(trainer);
    }
  });
  if (globalThis.pmp) Object.assign(globalThis.pmp, { combatAction, openCombatActions, launchOrder });
}

/**
 * Depois do ataque (move-workflow):
 *  - Sentinela: o ataque de oportunidade que acertou zera o deslocamento do alvo neste turno.
 *  - Mobilidade: Move corpo a corpo danoso → sem ataque de oportunidade dos alvos pelo resto do turno.
 *  - Sentinela (reação): criatura a 1,5 m ataca outro alvo → quem tem Sentinela pode reagir (aviso).
 */
export async function featsAfterAttack(attacker, item, { targets = [], hitTargets = [] } = {}) {
  const combat = activeCombat();
  if (!economyEnabled() || !combat || !attacker) return;
  const oa = attacker.getFlag(SYSTEM_ID, "oaPending");
  if (oa) {
    await attacker.unsetFlag(SYSTEM_ID, "oaPending");
    const hit = hitTargets.find(t => t.uuid === oa.target);
    if (hit) {
      await setMoveState(hit, { used: 9999 });
      await ChatMessage.implementation.create({
        speaker: ChatMessage.implementation.getSpeaker({ actor: hit }),
        content: `<p class="pmp-fail">${T("PMP.Economy.sentinelStop", { name: esc(hit.name), by: esc(attacker.name) })}</p>`
      });
    }
  }
  if (hasFeat(attacker, "mobilidade") && item.system.hasDamage && (item.system.attack === "melee" || item.system.range?.melee)) {
    await attacker.setFlag(SYSTEM_ID, "mobileVs", { combat: combat.id, round: combat.round, targets: targets.map(t => t.uuid) });
  }
  const me = tokenOf(attacker);
  for (const t of me?.parent?.tokens ?? []) {
    const s = t.actor;
    if (!s || s === attacker || targets.includes(s) || !hasFeat(s, "sentinela") || hasFeat(attacker, "sentinela")) continue;
    if (!hostile(t, me) || (edgeMeters(s, attacker) ?? 99) > 1.5 || incapacitated(s)) continue;
    const owners = game.users.filter(u => !u.isGM && s.testUserPermission(u, "OWNER")).map(u => u.id);
    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: s }),
      content: `<div class="pmp-chat-card pmp-oa-card"><p><i class="fa-solid fa-shield-halved"></i> ${T("PMP.Economy.sentinelOffer", { name: esc(s.name), foe: esc(attacker.name) })}</p>
        <button type="button" data-pmp-oa="${s.uuid}" data-pmp-oa-target="${me.uuid}"><i class="fa-solid fa-bolt"></i> ${T("PMP.Economy.oaButton")}</button></div>`,
      whisper: [...new Set([...gmIds(), ...owners])]
    });
  }
}
