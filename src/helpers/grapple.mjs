/**
 * Agarrão, Empurrão, Arremesso e ataque desarmado (regras puras em rules/grapple.mjs).
 * Configuração: autoSharedActions (são Ações de Combate).
 *
 * O agarrão geral é uma marca em `flags.traps` do alvo: {id: "grapple", by, combat, grapple: "grappled"}.
 * Assim recolher, desmaiar, o fim do combate e a desvantagem por estar agarrado já valem (helpers/trapping.mjs).
 *
 *  - Agarrar: ação padrão; alvo a alcance, até 1 categoria maior, Fantasma imune; Atletismo contra o melhor
 *    entre Atletismo e Acrobacia do alvo; empate não muda nada. Até 2 criaturas 2 categorias menores.
 *  - Escapar: ação padrão; um teste contra o agarrador de maior Atletismo; vencer solta todos.
 *  - Soltar: livre na própria vez; reação fora dela.
 *  - Perigo: ação padrão e novo teste para erguer, derrubar do voo ou levar a queda/água/dano.
 *  - Mover: os agarrados vão junto; limite pelo tamanho; sem Disparada. Sair do alcance solta;
 *    o agarrador incapacitado solta.
 *  - Empurrão: teste resistido; derruba ou empurra 1,5 m. Arremesso: salto em distância (metade contra a
 *    vontade, com novo teste); ataque 1d20+FOR; 1d6+FOR (+1d6 por categoria acima do alvo), sem tipo.
 *  - Treinador desarmado: 1d4 + FOR; aviso ao atacar Treinador ou Pokémon de Treinador.
 */
import { SYSTEM_ID } from "../config.mjs";
import { sizeAllows, ghostImmune, contestWon, dragLimit, grappleSlots, throwDistance, throwDice, UNARMED_DIE } from "../rules/grapple.mjs";
import { reachOf } from "../rules/turn-economy.mjs";
import { CONCENTRATION_BREAKERS } from "../rules/concentration.mjs";
import { SIZE_ORDER } from "../rules/size-moves.mjs";
import { ownerCall } from "./socket.mjs";
import { tokenOf } from "./abilities.mjs";
import { addTrap, removeTraps } from "./trapping.mjs";
import { edgeMeters } from "./condition-effects.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const Dialog = () => foundry.applications.api.DialogV2;
const isGM = () => !!game.users.activeGM?.isSelf;
const sizeOf = a => a?.system?.attributes?.size ?? "medium";
const typesOf = a => a?.system?.typeList ?? [];
const skillTotal = (a, k) => a?.system?.skills?.[k]?.total ?? a?.system?.abilities?.[k === "acr" ? "dex" : "str"]?.mod ?? 0;
const GRAPPLE = "grapple";

async function chat(actor, html, rolls = []) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-grapple">${html}</div>`, rolls
  });
}
const spend = async (actor, kind = "std") => {
  if (!game.combat?.started) return true;
  const { spendAction } = await import("./actions.mjs");
  return spendAction(actor, kind);
};

/* -------------------------------------------- */
/*  Estado                                      */
/* -------------------------------------------- */

/** Agarrões gerais sobre este ator (não os dos Moves). */
export const grappleEntries = actor => (actor?.getFlag?.(SYSTEM_ID, "traps") ?? []).filter(t => t.id === GRAPPLE);

/** Criaturas que este ator agarra (Agarrar geral), na cena. */
export function heldBy(actor) {
  if (!actor) return [];
  const out = [];
  for (const td of tokenOf(actor)?.parent?.tokens ?? []) {
    const a = td.actor;
    if (a && a !== actor && grappleEntries(a).some(t => t.by === actor.uuid)) out.push(a);
  }
  return out;
}

/** Limite de deslocamento ao arrastar (null se não arrasta ninguém). */
export function dragBudget(actor, speed) {
  const held = heldBy(actor);
  if (!held.length) return null;
  return dragLimit(speed, sizeOf(actor), held.map(sizeOf));
}

/** Alvo escolhido (o primeiro marcado pelo usuário, que não seja o próprio ator). */
function pickTarget(actor) {
  const t = [...(game.user.targets ?? [])].map(tk => tk.actor).find(a => a && a !== actor);
  if (!t) ui.notifications.warn(T("PMP.Grapple.needTarget"));
  // Enfeitiçado não ataca quem o enfeitiçou.
  if (t && actor.statuses?.has("bewitched") && actor.getFlag(SYSTEM_ID, "bewitchedBy") === t.uuid) {
    ui.notifications.warn(T("PMP.Human.bewitchedBlocks", { name: actor.name, target: t.name }));
    return null;
  }
  return t ?? null;
}
function inReach(actor, target) {
  const d = edgeMeters(actor, target);
  return d === null || d <= reachOf(sizeOf(actor)) + 0.01;
}

/* -------------------------------------------- */
/*  Teste resistido                             */
/* -------------------------------------------- */

/** Atletismo de quem age contra o melhor entre Atletismo e Acrobacia de quem resiste. */
async function contest(actor, defender, { actorSkills = ["ath"], defenderSkills = ["ath", "acr"] } = {}) {
  const best = (a, list) => list.reduce((b, k) => (skillTotal(a, k) > skillTotal(a, b) ? k : b), list[0]);
  const ka = best(actor, actorSkills), kd = best(defender, defenderSkills);
  const ra = await actor.rollSkill(ka, { event: { shiftKey: true } });
  const rd = await defender.rollSkill(kd, { event: { shiftKey: true } });
  if (!ra || !rd) return null;
  return { won: contestWon(ra.total, rd.total), tie: ra.total === rd.total, a: ra.total, d: rd.total };
}

/* -------------------------------------------- */
/*  Ações                                       */
/* -------------------------------------------- */

/** Checagens comuns de Agarrar/Empurrar. */
function canTouch(actor, target, key) {
  if (!inReach(actor, target)) return T("PMP.Grapple.outOfReach", { name: target.name });
  if (!sizeAllows(sizeOf(actor), sizeOf(target))) return T("PMP.Grapple.tooBig", { name: target.name });
  if (ghostImmune(typesOf(target), typesOf(actor))) return T("PMP.Grapple.ghost", { name: target.name, action: T(`PMP.Economy.action.${key}`) });
  return null;
}

export async function grappleAction(actor) {
  const target = pickTarget(actor);
  if (!target) return null;
  const why = canTouch(actor, target, "grapple");
  if (why) return ui.notifications.warn(why);
  if (grappleEntries(target).some(t => t.by === actor.uuid)) return ui.notifications.info(T("PMP.Grapple.already", { name: target.name }));
  const held = heldBy(actor);
  if (held.length && held.length >= grappleSlots(sizeOf(actor), [...held, target].map(sizeOf))) {
    await chat(actor, `<p class="pmp-fail">${T("PMP.Grapple.slots", { name: esc(actor.name) })}</p>`);
  }
  await spend(actor);
  const r = await contest(actor, target);
  if (!r) return null;
  if (r.won) {
    await addTrap(target, { id: GRAPPLE, name: T("PMP.Grapple.name"), by: actor.uuid, combat: game.combat?.id ?? null, grapple: "grappled", trap: false, escape: false });
  }
  return chat(actor, `<p class="${r.won ? "pmp-success" : "pmp-fail"}">${T(r.won ? "PMP.Grapple.grabbed" : r.tie ? "PMP.Grapple.tie" : "PMP.Grapple.missed", { name: esc(actor.name), target: esc(target.name), a: r.a, d: r.d })}</p>`);
}

export async function escapeAction(actor) {
  const entries = grappleEntries(actor);
  if (!entries.length) return ui.notifications.warn(T("PMP.Grapple.notHeld", { name: actor.name }));
  const grabbers = entries.map(e => fromUuidSync(e.by)).filter(Boolean);
  // Vários agarrões fora de Moves: um teste contra o de maior Atletismo.
  const top = grabbers.reduce((b, g) => (skillTotal(g, "ath") > skillTotal(b, "ath") ? g : b), grabbers[0]);
  if (!top) {
    await removeTraps(actor, t => t.id === GRAPPLE);
    return null;
  }
  await spend(actor);
  const r = await contest(actor, top, { actorSkills: ["ath", "acr"], defenderSkills: ["ath"] });
  if (!r) return null;
  if (r.won) await removeTraps(actor, t => t.id === GRAPPLE);
  return chat(actor, `<p class="${r.won ? "pmp-success" : "pmp-fail"}">${T(r.won ? "PMP.Grapple.escaped" : "PMP.Grapple.stillHeld", { name: esc(actor.name), target: esc(top.name), a: r.a, d: r.d })}</p>`);
}

async function chooseHeld(actor) {
  const held = heldBy(actor);
  if (!held.length) { ui.notifications.warn(T("PMP.Grapple.holdsNone", { name: actor.name })); return null; }
  if (held.length === 1) return held[0];
  const uuid = await Dialog().prompt({
    window: { title: T("PMP.Grapple.name") }, rejectClose: false,
    content: `<div class="form-group"><label>${T("PMP.Grapple.which")}</label><select name="h">${held.map(h => `<option value="${h.uuid}">${esc(h.name)}</option>`).join("")}</select></div>`,
    ok: { callback: (ev, b) => b.form.elements.h.value }
  });
  return uuid ? fromUuidSync(uuid) : null;
}

export async function releaseAction(actor) {
  const target = await chooseHeld(actor);
  if (!target) return null;
  // Fora da própria vez, soltar gasta a reação.
  const { actingNow } = await import("./combat-actions.mjs");
  if (game.combat?.started && !actingNow(actor)) await spend(actor, "reaction");
  await removeTraps(target, t => t.id === GRAPPLE && t.by === actor.uuid);
  return chat(actor, `<p>${T("PMP.Grapple.released", { name: esc(actor.name), target: esc(target.name) })}</p>`);
}

/** Perigo: erguer, derrubar do voo, levar a queda, água ou dano exige ação padrão e novo teste. */
export async function dangerAction(actor) {
  const target = await chooseHeld(actor);
  if (!target) return null;
  await spend(actor);
  const r = await contest(actor, target);
  if (!r) return null;
  return chat(actor, `<p class="${r.won ? "pmp-success" : "pmp-fail"}">${T(r.won ? "PMP.Grapple.dangerOk" : "PMP.Grapple.dangerFail", { name: esc(actor.name), target: esc(target.name), a: r.a, d: r.d })}</p>`);
}

/** Move o token uma casa para longe de outro (sem atravessar parede). */
async function pushAway(td, fromTd, cells = 1) {
  const size = td.parent.grid.size;
  const c = d => ({ x: d.x + (d.width * size) / 2, y: d.y + (d.height * size) / 2 });
  const a = c(fromTd), b = c(td);
  const dx = Math.sign(Math.round((b.x - a.x) / size)), dy = Math.sign(Math.round((b.y - a.y) / size));
  if (!dx && !dy) return false;
  const to = { x: b.x + dx * size * cells, y: b.y + dy * size * cells };
  if (CONFIG.Canvas.polygonBackends?.move?.testCollision?.(b, to, { type: "move", mode: "any" })) return false;
  await call(td, "update", { x: td.x + dx * size * cells, y: td.y + dy * size * cells });
  return true;
}

export async function shoveAction(actor) {
  const target = pickTarget(actor);
  if (!target) return null;
  const why = canTouch(actor, target, "shove");
  if (why) return ui.notifications.warn(why);
  await spend(actor);
  const r = await contest(actor, target);
  if (!r) return null;
  if (!r.won) return chat(actor, `<p class="pmp-fail">${T("PMP.Grapple.shoveFail", { name: esc(actor.name), target: esc(target.name), a: r.a, d: r.d })}</p>`);
  const how = await Dialog().wait({
    window: { title: T("PMP.Economy.action.shove") }, rejectClose: false,
    buttons: [
      { action: "push", label: T("PMP.Grapple.push"), icon: "fa-solid fa-arrow-right", default: true },
      { action: "prone", label: T("PMP.Grapple.knock"), icon: "fa-solid fa-person-falling" }
    ]
  }) ?? "push";
  if (how === "prone") {
    if (!target.statuses.has("prone")) await call(target, "toggleStatusEffect", "prone", { active: true });
  } else {
    const ok = tokenOf(target) && tokenOf(actor) ? await pushAway(tokenOf(target), tokenOf(actor)) : false;
    if (!ok) await chat(actor, `<p class="hint">${T("PMP.Grapple.pushBlocked", { target: esc(target.name) })}</p>`);
  }
  return chat(actor, `<p class="pmp-success">${T(how === "prone" ? "PMP.Grapple.knocked" : "PMP.Grapple.pushed", { name: esc(actor.name), target: esc(target.name), a: r.a, d: r.d })}</p>`);
}

/** Arremessar um agarrado, uma criatura voluntária/inconsciente ou um objeto, opcionalmente contra um alvo. */
export async function throwAction(actor) {
  const me = tokenOf(actor);
  const held = heldBy(actor);
  const near = (me?.parent?.tokens ?? []).map(t => t.actor).filter(a => a && a !== actor && !held.includes(a) && inReach(actor, a));
  const opt = (v, l) => `<option value="${v}">${esc(l)}</option>`;
  const sizes = SIZE_ORDER.map(s => opt(`obj:${s}`, `${T("PMP.Grapple.object")} (${T(CONFIG.PMP.sizes?.[s] ?? s)})`)).join("");
  const targets = (me?.parent?.tokens ?? []).map(t => t.actor).filter(a => a && a !== actor);
  const pre = [...(game.user.targets ?? [])].map(t => t.actor).find(a => a && a !== actor && !held.includes(a));
  const res = await Dialog().prompt({
    window: { title: T("PMP.Economy.action.throw") }, rejectClose: false,
    content: `<div class="pmp-wizard">
      <div class="form-group"><label>${T("PMP.Grapple.thrown")}</label><select name="what">
        ${held.map(a => opt(`held:${a.uuid}`, `${a.name} (${T("PMP.Grapple.heldTag")})`)).join("")}
        ${near.map(a => opt(`free:${a.uuid}`, `${a.name} (${T("PMP.Grapple.willingTag")})`)).join("")}
        ${sizes}</select></div>
      <div class="form-group"><label>${T("PMP.Grapple.hitTarget")}</label><select name="at"><option value="">—</option>
        ${targets.map(a => `<option value="${a.uuid}" ${a === pre ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
    </div>`,
    ok: { callback: (ev, b) => ({ what: b.form.elements.what.value, at: b.form.elements.at.value }) }
  });
  if (!res?.what) return null;
  const [kind, ref] = res.what.split(/:(.*)/s);
  const thrown = kind === "obj" ? null : fromUuidSync(ref);
  const thrownSize = kind === "obj" ? ref : sizeOf(thrown);
  const target = res.at ? fromUuidSync(res.at) : null;
  await spend(actor);
  const str = actor.system?.abilities?.str?.mod ?? 0;
  // Contra a vontade: novo teste de agarrão; metade da distância.
  const unwilling = kind === "held" && (thrown?.system?.attributes?.hp?.value ?? 0) > 0;
  if (unwilling) {
    const r = await contest(actor, thrown);
    if (!r) return null;
    if (!r.won) return chat(actor, `<p class="pmp-fail">${T("PMP.Grapple.throwFail", { name: esc(actor.name), target: esc(thrown.name), a: r.a, d: r.d })}</p>`);
  }
  const dist = throwDistance(str, { unwilling });
  if (kind === "held") await removeTraps(thrown, t => t.id === GRAPPLE && t.by === actor.uuid);
  let html = `<p>${T("PMP.Grapple.thrownLine", { name: esc(actor.name), what: esc(thrown?.name ?? T("PMP.Grapple.object")), m: dist })}</p>`;
  const rolls = [];
  if (target) {
    const atk = await new Roll(`1d20 + ${str}`).evaluate();
    rolls.push(atk);
    const ac = target.system?.attributes?.ac?.value ?? 10;
    const nat = atk.dice[0]?.total;
    const hit = nat === 20 || (nat !== 1 && atk.total >= ac);
    html += `<p>${T("PMP.Grapple.throwAttack", { target: esc(target.name), total: atk.total, ac })}</p>`;
    if (hit) {
      const immune = ghostImmune(typesOf(target), thrown ? typesOf(thrown) : []);
      if (immune) html += `<p class="hint">${T("PMP.Grapple.ghost", { name: esc(target.name), action: T("PMP.Economy.action.throw") })}</p>`;
      else {
        const dice = throwDice(thrownSize, sizeOf(target));
        const dmg = await new Roll(`${dice}d6 + ${str}`).evaluate();
        rolls.push(dmg);
        const amount = Math.max(0, dmg.total);
        await call(target, "applyDamage", amount, { typeless: true, nonMove: "object" });
        html += `<p class="pmp-success">${T("PMP.Grapple.throwHit", { target: esc(target.name), dice, amount })}</p>`;
      }
    } else html += `<p class="pmp-fail">${T("PMP.Grapple.throwMiss")}</p>`;
    // O arremessado para junto do ponto de impacto.
    const ttd = tokenOf(target), thd = thrown && tokenOf(thrown);
    if (thd && ttd && me) await placeNear(thd, ttd, me);
  }
  return chat(actor, html, rolls);
}

/** Coloca o token arremessado ao lado do alvo, do lado de quem arremessou. */
async function placeNear(td, targetTd, fromTd) {
  const size = td.parent.grid.size;
  const dx = Math.sign(Math.round((fromTd.x - targetTd.x) / size)), dy = Math.sign(Math.round((fromTd.y - targetTd.y) / size));
  await call(td, "update", { x: targetTd.x + dx * size * Math.max(1, targetTd.width), y: targetTd.y + dy * size * Math.max(1, targetTd.height), elevation: targetTd.elevation ?? 0 });
}

/** Treinador desarmado: ataque FOR + proficiência; 1d4 + FOR. */
export async function unarmedAction(actor) {
  const target = pickTarget(actor);
  if (!target) return null;
  if (!inReach(actor, target)) return ui.notifications.warn(T("PMP.Grapple.outOfReach", { name: target.name }));
  // Treinador não ataca Treinador nem Pokémon de Treinador (o Mestre decide).
  const owned = target.type === "trainer" || (target.type === "pokemon" && !!target.system?.details?.trainer);
  if (owned) await chat(actor, `<p class="pmp-fail">${T("PMP.Grapple.unarmedWarn", { name: esc(actor.name), target: esc(target.name) })}</p>`);
  await spend(actor);
  const str = actor.system?.abilities?.str?.mod ?? 0;
  const prof = actor.system?.attributes?.prof ?? actor.system?.proficiency ?? 0;
  const atk = await new Roll(`1d20 + ${str} + ${prof}`).evaluate();
  const ac = target.system?.attributes?.ac?.value ?? 10;
  const nat = atk.dice[0]?.total;
  const hit = nat === 20 || (nat !== 1 && atk.total >= ac);
  const rolls = [atk];
  let html = `<p>${T("PMP.Grapple.unarmed", { name: esc(actor.name), target: esc(target.name), total: atk.total, ac })}</p>`;
  if (hit) {
    const dmg = await new Roll(`${nat === 20 ? "2d4" : UNARMED_DIE} + ${str}`).evaluate();
    rolls.push(dmg);
    const amount = Math.max(1, dmg.total);
    await call(target, "applyDamage", amount, { typeless: true, nonMove: "trainer" });
    html += `<p class="pmp-success">${T("PMP.Grapple.unarmedHit", { amount })}</p>`;
  } else html += `<p class="pmp-fail">${T("PMP.Grapple.throwMiss")}</p>`;
  return chat(actor, html, rolls);
}

/* -------------------------------------------- */
/*  Mover junto, alcance e incapacitação        */
/* -------------------------------------------- */

async function onMoveToken(doc, movement) {
  if (!isGM()) return;
  const actor = doc.actor;
  if (!actor) return;
  const blink = (movement.passed?.waypoints ?? []).some(w => w.action === "blink");
  const origin = movement.origin ?? null;
  // Quem agarra arrasta os agarrados (o limite de deslocamento é cobrado na medição do movimento).
  if (origin && !blink) {
    const dx = doc.x - origin.x, dy = doc.y - origin.y;
    if (dx || dy) for (const h of heldBy(actor)) {
      const htd = tokenOf(h);
      if (htd && htd.parent?.id === doc.parent?.id) await htd.update({ x: htd.x + dx, y: htd.y + dy });
    }
  }
  // Fora do alcance de quem agarra: o agarrão termina (vale para os dois lados).
  for (const e of grappleEntries(actor)) {
    const g = fromUuidSync(e.by);
    if (g && !inReach(g, actor)) {
      await removeTraps(actor, t => t.id === GRAPPLE && t.by === e.by);
      await chat(actor, `<p class="hint">${T("PMP.Grapple.leftReach", { name: esc(actor.name), target: esc(g.name) })}</p>`);
    }
  }
  for (const h of heldBy(actor)) {
    if (!inReach(actor, h)) {
      await removeTraps(h, t => t.id === GRAPPLE && t.by === actor.uuid);
      await chat(h, `<p class="hint">${T("PMP.Grapple.leftReach", { name: esc(h.name), target: esc(actor.name) })}</p>`);
    }
  }
}

function onCreateEffect(effect) {
  if (!isGM()) return;
  const actor = effect.parent;
  if (!(actor instanceof Actor)) return;
  if (![...(effect.statuses ?? [])].some(s => CONCENTRATION_BREAKERS.includes(s))) return;
  // Quem agarra ficou incapacitado: solta todos.
  for (const h of heldBy(actor)) removeTraps(h, t => t.id === GRAPPLE && t.by === actor.uuid);
}

export function registerGrapple() {
  Hooks.on("moveToken", onMoveToken);
  Hooks.on("createActiveEffect", onCreateEffect);
}
