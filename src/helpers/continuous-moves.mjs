/**
 * Moves de efeito contínuo no Foundry (regras puras em rules/continuous-moves.mjs). Configuração: autoMoveSpecial.
 *
 * Ator: flags.pmp.cont = {
 *   aquaRing, ingrain {mod}, wish {round, mod}, perish {until, userLevel, name}, yawn {round},
 *   laser {round}, lockOn {target, round}, stockpile, fury {round, mult}, rampage {left},
 *   magnetRise {until}, telekinesis {until}, smackDown, roost {round}, embargo {until},
 *   throatChop {until}, charge {round}, defenseCurl, rage {round}, future [{kind, round|turns, by, name, attack, dice, mod, type}]
 * }  — sai na troca e no fim do combate (BATTLE_FLAGS).
 * Combate: flags.pmp.cont = { trickRoom/gravity/magicRoom/wonderRoom {from, until, name}, sides {[disposição]: {safeguard, mist, luckyChant, tailwind}}, echoed {round, mult} }.
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  GLOBAL_MOVES, SIDE_MOVES, roundWindow, activeIn, RAMPAGE, STOCKPILE_MAX, furyCutterNow, rolloutNow, echoedVoiceMult,
  perishOutcome, continuousDiceMult
} from "../rules/continuous-moves.mjs";
import { SOUND_MOVES } from "../rules/abilities.mjs";
import { NON_VOLATILE, VOLATILE } from "../rules/conditions.mjs";
import { effectiveness } from "../rules/types.mjs";
import { ownerCall, gmRun, registerGMHandler } from "./socket.mjs";
import { tokenOf, meters, abilityKeys } from "./abilities.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const alive = a => (a?.system?.attributes?.hp?.value ?? 0) > 0;
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const moveId = item => item?.system?.identifier || "";
const round = () => game.combat?.started ? game.combat.round : null;
const STATUS = new Set([...NON_VOLATILE, ...VOLATILE]);

export const contEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoMoveSpecial"); } catch { return false; }
};

/* -------------------------------------------- */
/*  Estado                                      */
/* -------------------------------------------- */

export const contOf = actor => actor?.flags?.[SYSTEM_ID]?.cont ?? {};

async function setCont(actor, patch) {
  if (!actor) return;
  return call(actor, "update", { [`flags.${SYSTEM_ID}.cont`]: patch });
}
async function unsetCont(actor, ...keys) {
  if (!actor || !keys.some(k => k in contOf(actor))) return;
  const upd = Object.fromEntries(keys.map(k => [`flags.${SYSTEM_ID}.cont.-=${k}`, null]));
  return call(actor, "update", upd);
}

const combatCont = (combat = game.combat) => combat?.flags?.[SYSTEM_ID]?.cont ?? {};
const sideOf = actor => tokenOf(actor)?.disposition ?? null;

/** Efeito de campo inteiro ativo nesta rodada (Trick Room, Gravity, Magic Room, Wonder Room). */
export function globalActive(key, combat = game.combat) {
  if (!contEnabled() || !combat?.started) return false;
  return activeIn(combatCont(combat)[key], combat.round);
}
/** Efeito do lado deste ator ativo nesta rodada (Safeguard, Mist, Lucky Chant, Tailwind). */
export function sideActive(actor, key, combat = game.combat) {
  if (!contEnabled() || !combat?.started) return false;
  const side = sideOf(actor);
  return side !== null && activeIn(combatCont(combat).sides?.[side]?.[key], combat.round);
}

async function chat(actor, html, { whisper = false } = {}) {
  return ChatMessage.implementation.create({
    speaker: actor ? ChatMessage.implementation.getSpeaker({ actor }) : undefined,
    content: `<div class="pmp-cont">${html}</div>`,
    whisper: whisper ? ChatMessage.getWhisperRecipients("GM") : undefined
  });
}

/* -------------------------------------------- */
/*  Consultas (síncronas)                       */
/* -------------------------------------------- */

/** Itens segurados suprimidos: Magic Room ou Embargo. */
export function heldSuppressed(actor) {
  if (!contEnabled() || !game.combat?.started) return false;
  const e = contOf(actor).embargo;
  return globalActive("magicRoom") || (!!e && game.combat.round <= e.until);
}

/** No chão (true), elevado (false) ou sem efeito (null): Gravity, Smack Down, Ingrain, Roost, Magnet Rise, Telekinesis. */
export function groundedOverride(actor) {
  if (!contEnabled() || !game.combat?.started || !actor) return null;
  const c = contOf(actor);
  if (globalActive("gravity") || c.smackDown || c.ingrain || c.roost) return true;
  if (c.magnetRise || c.telekinesis) return false;
  return null;
}

/** Multiplicador de deslocamento dos efeitos contínuos: Ingrain (0) e Tailwind (×2). */
export function contSpeedMult(actor) {
  if (!contEnabled() || !game.combat?.started || !actor) return 1;
  if (contOf(actor).ingrain) return 0;
  return sideActive(actor, "tailwind") ? 2 : 1;
}

/** Ingrain: desvantagem nos testes de DES. */
export const ingrainDexDis = (actor, ability) => contEnabled() && ability === "dex" && !!contOf(actor).ingrain;

/** Roost: perde o tipo Voador até o início do próximo turno. */
export const roosting = actor => contEnabled() && !!contOf(actor).roost;

/** Laser Focus: o primeiro ataque no turno seguinte é crítico. */
export function laserReady(actor) {
  const l = contOf(actor).laser;
  return contEnabled() && !!l && game.combat?.started && game.combat.round > l.round;
}
/** Lock-On / Mind Reader: o próximo ataque contra este alvo acerta. */
export function lockedOn(actor, target) {
  const l = contOf(actor).lockOn;
  return contEnabled() && !!l && !!target && l.target === target.uuid && game.combat?.started && game.combat.round > l.round;
}

/** Lucky Chant: o alvo não sofre o dano extra do crítico. */
export const luckyChantShields = target => sideActive(target, "luckyChant");

/** Safeguard: novas Condições de Status vindas de outro são bloqueadas. */
export function safeguardBlocks(target, status, source = null) {
  if (!STATUS.has(status) || !sideActive(target, "safeguard")) return false;
  const src = typeof source === "string" ? fromUuidSync(source) : source;
  return !src || src.uuid !== target.uuid;
}

/** Mist: inimigos não reduzem os estágios do protegido. */
export function mistBlocks(target, source, delta) {
  if (!(delta < 0) || !source || source.uuid === target.uuid || !sideActive(target, "mist")) return false;
  return sideOf(source) !== sideOf(target);
}

/** Tailwind: iniciativa dobrada (a partir da rodada seguinte ao uso). */
export const tailwindDoubles = (actor, combat) => sideActive(actor, "tailwind", combat);

/** Throat Chop impede Moves de som. */
export function contBlocksMove(actor, item) {
  if (!contEnabled() || !game.combat?.started) return null;
  const tc = contOf(actor).throatChop;
  if (tc && game.combat.round <= tc.until && SOUND_MOVES.has(String(item?.name ?? "").toLowerCase())) return T("PMP.Cont.throatChopName");
  return null;
}

/** Multiplicador dos dados deste Move (Stockpile, Charge, Defense Curl, Fury Cutter, Echoed Voice). */
export function contDiceMult(actor, item, { damaging = true, moveType = "" } = {}) {
  if (!contEnabled() || !actor) return 1;
  const c = contOf(actor), r = round();
  const ev = combatCont().echoed;
  return continuousDiceMult({
    id: moveId(item), moveType, damaging, stockpile: c.stockpile ?? 0,
    charge: !!c.charge, defenseCurl: !!c.defenseCurl,
    fury: c.fury && r !== null && c.fury.round === r ? c.fury.mult : 1,
    echoed: ev && r !== null && ev.round === r ? ev.mult : 1,
    rollout: c.rollout && r !== null && c.rollout.round === r ? c.rollout.mult : 1
  });
}

/** Depois de rolar o dano: Spit Up/Swallow gastam o Stockpile; Charge acaba no Move Elétrico. */
export async function contAfterDamageRoll(actor, item, { moveType = "", damaging = true } = {}) {
  if (!contEnabled() || !actor) return;
  const id = moveId(item), c = contOf(actor);
  if ((id === "spit-up" || id === "swallow") && c.stockpile) await unsetCont(actor, "stockpile");
  if (c.charge && damaging && moveType === "electric") await unsetCont(actor, "charge");
}

/* -------------------------------------------- */
/*  Ao usar                                     */
/* -------------------------------------------- */

const setCombatCont = (path, value) => gmRun("contCombat", { combatId: game.combat?.id, path, value });

async function useGlobal(actor, item, spec) {
  const combat = game.combat, now = combatCont(combat)[spec.key];
  // Usar de novo com o efeito ativo (Trick Room, Magic Room, Wonder Room) o encerra.
  if (spec.toggle && now && combat.round <= now.until) {
    // Trick Room acaba no fim desta rodada (a ordem não muda no meio dela); os outros, já.
    await setCombatCont(spec.key, spec.nextRound ? { ...now, until: combat.round } : null);
    return chat(actor, `<p>${T("PMP.Cont.globalEnded", { move: esc(item.name) })}</p>`);
  }
  const w = roundWindow(combat.round, spec);
  await setCombatCont(spec.key, { ...w, name: item.name });
  return chat(actor, `<p>${T(spec.nextRound ? "PMP.Cont.globalNext" : "PMP.Cont.global", { move: esc(item.name), from: w.from, until: w.until })}</p>`);
}

async function useSide(actor, item, spec) {
  const side = sideOf(actor);
  if (side === null) return;
  const w = roundWindow(game.combat.round, spec);
  await setCombatCont(`sides.${side}.${spec.key}`, w);
  return chat(actor, `<p>${T(spec.nextRound ? "PMP.Cont.sideNext" : "PMP.Cont.side", { name: esc(actor.name), move: esc(item.name), from: w.from, until: w.until })}</p>`);
}

/** Criaturas do combate a até `radius` m do usuário (incluindo ele). */
function creaturesWithin(actor, radius) {
  const me = tokenOf(actor);
  const out = [];
  for (const c of game.combat?.combatants ?? []) {
    const a = c.actor;
    if (!a || !alive(a)) continue;
    if (a === actor) { out.push(a); continue; }
    const td = c.token;
    if (!me || !td) continue;
    const d = meters(me, td);
    if (d !== null && d <= radius) out.push(a);
  }
  return out;
}

/**
 * Depois de usar o Move (cartão criado): estados contínuos.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ctx moveContext
 * @param {Actor[]} targets alvos marcados
 */
export async function contOnUse(actor, item, ctx, targets = []) {
  if (!contEnabled() || !game.combat?.started || !actor) return;
  const id = moveId(item), r = game.combat.round, c = contOf(actor);
  if (GLOBAL_MOVES[id]) return useGlobal(actor, item, GLOBAL_MOVES[id]);
  if (SIDE_MOVES[id]) return useSide(actor, item, SIDE_MOVES[id]);
  const mod = ctx?.mod ?? 0;
  const say = (key, data = {}) => chat(actor, `<p>${T(`PMP.Cont.${key}`, { name: esc(actor.name), move: esc(item.name), ...data })}</p>`);
  switch (id) {
    case "aqua-ring": await setCont(actor, { aquaRing: true }); return say("aquaRing");
    case "ingrain": await setCont(actor, { ingrain: { mod } }); return say("ingrain");
    case "wish": await setCont(actor, { wish: { round: r, mod } }); return say("wish");
    case "laser-focus": await setCont(actor, { laser: { round: r } }); return say("laser");
    // Uproar: repete nos 2 turnos seguintes (sem PP); acorda e impede de dormir a até 9 m.
    case "uproar": {
      if (!c.uproar) await setCont(actor, { uproar: { until: r + 2 } });
      const { uproarWake } = await import("./concentration.mjs");
      await uproarWake(actor);
      return c.uproar ? null : say("uproar");
    }
    case "charge": await setCont(actor, { charge: { round: r } }); return say("charge");
    case "defense-curl": await setCont(actor, { defenseCurl: true }); return null;
    case "rage": await setCont(actor, { rage: { round: r } }); return say("rage");
    case "roost": await setCont(actor, { roost: { round: r } }); return say("roost");
    case "magnet-rise": await setCont(actor, { magnetRise: { until: r + 4 } }); return say("magnetRise", { until: r + 4 });
    case "stockpile": {
      const n = c.stockpile ?? 0;
      if (n >= STOCKPILE_MAX) return say("stockpileFull");
      await setCont(actor, { stockpile: n + 1 });
      return say("stockpile", { n: n + 1 });
    }
    case "spit-up": case "swallow":
      if (!c.stockpile) return say("stockpileEmpty");
      return null;
    case "echoed-voice": {
      const mult = echoedVoiceMult(combatCont().echoed, r);
      await setCombatCont("echoed", { round: r, mult });
      return mult > 1 ? say("echoed", { mult }) : null;
    }
    case "lock-on": case "mind-reader": {
      const t = targets.find(a => a && a !== actor);
      if (!t) return null;
      await setCont(actor, { lockOn: { target: t.uuid, round: r } });
      return say("lockOn", { target: esc(t.name) });
    }
    case "yawn":
      for (const t of targets) if (t && t !== actor && alive(t)) await setCont(t, { yawn: { round: r } });
      return targets.length ? say("yawn", { round: r + 1 }) : null;
    case "perish-song": {
      // Soundproof: não ouve a canção.
      const list = creaturesWithin(actor, item.system.range?.meters || 18).filter(a => !abilityKeys(a).has("soundproof"));
      const userLevel = actor.system.details?.level ?? 1;
      for (const a of list) await setCont(a, { perish: { until: r + 2, userLevel, name: item.name } });
      return say("perish", { list: list.map(a => esc(a.name)).join(", "), round: r + 2 });
    }
    case "future-sight": {
      const t = targets.find(a => a && a !== actor);
      if (!t) return null;
      const entry = { kind: "future", round: r + 2, by: actor.uuid, name: item.name, attack: ctx?.attackBonus ?? 0, dice: ctx?.dice ?? "3d8", mod, type: ctx?.moveType ?? "psychic" };
      await setCont(t, { future: [...(contOf(t).future ?? []), entry] });
      return say("future", { target: esc(t.name), round: r + 2 });
    }
  }
  // Frenesi (Outrage, Thrash, Petal Dance): este turno e mais 1d2; no fim, confuso.
  if (RAMPAGE.has(id)) {
    if (!c.rampage) {
      const roll = await new Roll("1d2").evaluate();
      await setCont(actor, { rampage: { left: roll.total } });
      return say("rampage", { n: roll.total });
    }
    const left = (c.rampage.left ?? 1) - 1;
    if (left > 0) return setCont(actor, { rampage: { left } });
    await unsetCont(actor, "rampage");
    await actor.applyCondition?.("confused", { source: actor });
    return say("rampageEnd");
  }
  return null;
}

/** Resultado do ataque: Fury Cutter, Laser Focus e Lock-On gastos, Smack Down, Throat Chop, Doom Desire. */
export async function contOnAttack(actor, item, { targets = [], hitTargets = [], ctx = null } = {}) {
  if (!contEnabled() || !game.combat?.started || !actor) return;
  const id = moveId(item), r = game.combat.round, c = contOf(actor);
  if (id === "fury-cutter") {
    if (hitTargets.length) await setCont(actor, { fury: { round: r, mult: furyCutterNow(c.fury, r) } });
    else await unsetCont(actor, "fury");
  }
  // Rollout / Ice Ball: rodadas seguidas dobram (até 16×); um erro zera.
  if (id === "rollout" || id === "ice-ball") {
    if (hitTargets.length && hitTargets.length === targets.length) await setCont(actor, { rollout: { round: r, mult: rolloutNow(c.rollout, r) } });
    else await unsetCont(actor, "rollout");
  }
  if (laserReady(actor)) await unsetCont(actor, "laser");
  if (c.lockOn && targets.some(t => t.uuid === c.lockOn.target) && r > c.lockOn.round) await unsetCont(actor, "lockOn");
  for (const t of hitTargets) {
    if (id === "smack-down") {
      await setCont(t, { smackDown: true });
      // Derrubado: volta ao chão (elevação 0).
      const td = tokenOf(t);
      if (td && (td.elevation ?? 0) > 0) await call(td, "update", { elevation: 0 });
    }
    if (id === "throat-chop") await setCont(t, { throatChop: { until: r + 2 } });
    if (id === "doom-desire") {
      const entry = { kind: "doom", turns: 0, by: actor.uuid, name: item.name, dice: ctx?.dice ?? "3d10", mod: ctx?.mod ?? 0, type: ctx?.moveType ?? "steel" };
      await setCont(t, { future: [...(contOf(t).future ?? []), entry] });
      await chat(actor, `<p>${T("PMP.Cont.doom", { name: esc(actor.name), target: esc(t.name) })}</p>`);
    }
  }
}

/** Falhou no teste: Telekinesis (elevado) e Embargo (sem itens). */
export async function contOnSaveFail(actor, item, failed = []) {
  if (!contEnabled() || !game.combat?.started) return;
  const id = moveId(item), r = game.combat.round;
  for (const t of failed) {
    if (!t) continue;
    if (id === "telekinesis") {
      // Flutua Impedido; o Impedido sai junto quando o efeito acaba (só se foi o Telekinesis que pôs).
      const added = !t.statuses?.has("restrained");
      await setCont(t, { telekinesis: { until: r + 2, restrained: added, by: actor.uuid } });
      if (added) await call(t, "toggleStatusEffect", "restrained", { active: true });
    }
    // Spotlight: até o início do próximo turno de quem usou e enquanto ele mantiver a concentração.
    if (id === "spotlight") {
      await setCont(t, { spotlight: { until: r + 1, by: actor.uuid } });
      await chat(t, `<p>${T("PMP.Conc.spotlight", { name: esc(t.name), user: esc(actor.name) })}</p>`);
    }
    if (id === "embargo") {
      await setCont(t, { embargo: { until: r + 4 } });
      await chat(t, `<p>${T("PMP.Cont.embargo", { name: esc(t.name), until: r + 4 })}</p>`);
    }
  }
}

/** Sofreu dano de um ataque de alvo único: Rage +1 Ataque. */
export async function contOnDamaged(actor, attacker, { single = false, fromAttack = true } = {}) {
  if (!contEnabled() || !single || !fromAttack || !attacker || attacker === actor) return;
  if (!contOf(actor).rage || !alive(actor)) return;
  await actor.changeStage?.("atk", 1, { by: actor.uuid });
}

/* -------------------------------------------- */
/*  Turnos (Mestre)                             */
/* -------------------------------------------- */

async function heal(actor, amount, label) {
  const hp = actor.system.attributes?.hp;
  if (!hp || hp.value <= 0 || hp.value >= hp.max || amount <= 0) return;
  const { healingBlocked } = await import("./field-effects.mjs");
  if (healingBlocked(actor)) return;
  await actor.applyDamage(-amount);
  await chat(actor, `<p>${T("PMP.Cont.healed", { name: esc(actor.name), move: esc(label), amount })}</p>`);
}

/** Fim do turno: cura (Aqua Ring, Ingrain, Wish) e contagens (Perish Song, durações). */
export async function contEndOfTurn(actor, { phase = "all" } = {}) {
  if (!contEnabled() || !actor || !game.combat?.started) return;
  const c = contOf(actor), r = game.combat.round;
  if (phase === "heal" || phase === "all") {
    if (c.aquaRing) await heal(actor, actor.system.attributes?.prof ?? 2, T("PMP.Cont.aquaRingName"));
    if (c.ingrain) {
      const roll = await new Roll(`1d6 + ${c.ingrain.mod ?? 0}`).evaluate();
      await heal(actor, roll.total, T("PMP.Cont.ingrainName"));
    }
    if (c.wish && r > c.wish.round) {
      const roll = await new Roll(`2d6 + ${c.wish.mod ?? 0}`).evaluate();
      await unsetCont(actor, "wish");
      await heal(actor, roll.total, T("PMP.Cont.wishName"));
    }
  }
  if (phase === "counters" || phase === "all") {
    if (c.perish && r >= c.perish.until && alive(actor)) {
      await unsetCont(actor, "perish");
      const o = perishOutcome({ userLevel: c.perish.userLevel, targetLevel: actor.system.details?.level ?? 1 });
      if (o.faint) {
        const hp = actor.system.attributes.hp;
        await actor.applyDamage((hp.value ?? 0) + (hp.temp ?? 0), { typeless: true });
        await chat(actor, `<p class="pmp-fail">${T("PMP.Cont.perishFaint", { name: esc(actor.name) })}</p>`);
      } else {
        await actor.applyDamage(o.loss, { typeless: true });
        await chat(actor, `<p>${T("PMP.Cont.perishLoss", { name: esc(actor.name), amount: o.loss })}</p>`);
      }
    }
    const ended = [];
    for (const k of ["magnetRise", "telekinesis", "embargo", "throatChop", "uproar"]) if (c[k] && r >= c[k].until) ended.push(k);
    if (c.spotlight && r > c.spotlight.until) ended.push("spotlight");
    if (c.charge && r > c.charge.round) ended.push("charge");
    if (ended.length) {
      if (ended.includes("telekinesis") && c.telekinesis?.restrained && actor.statuses?.has("restrained")) {
        await actor.toggleStatusEffect("restrained", { active: false });
      }
      await unsetCont(actor, ...ended);
      await chat(actor, `<p class="hint">${T("PMP.Cont.ended", { name: esc(actor.name), list: ended.map(k => T(`PMP.Cont.${k}Name`)).join(", ") })}</p>`);
    }
  }
}

async function resolveFuture(actor, e) {
  const by = e.by ? await fromUuid(e.by) : null;
  let hit = true, html = "";
  if (e.kind === "future") {
    const atk = await new Roll(`1d20 + ${e.attack ?? 0}`).evaluate();
    const ac = actor.system.attributes?.ac?.value ?? 10;
    const nat = atk.dice[0]?.total ?? 0;
    hit = nat !== 1 && (nat === 20 || atk.total >= ac);
    html += `<p>${T("PMP.Cont.futureRoll", { total: atk.total, ac })}</p>`;
  }
  if (!hit) return chat(by ?? actor, `<p><strong>${esc(e.name)}</strong> → ${esc(actor.name)}</p>${html}<p class="pmp-fail">${T("PMP.Move.miss")}</p>`);
  const dmg = await new Roll(`${e.dice} + ${e.mod ?? 0}`).evaluate();
  const types = actor.type === "pokemon" ? (actor.system.defensiveTypes ?? []) : [];
  const mult = types.length ? effectiveness(e.type, types) : 1;
  const amount = Math.floor(dmg.total * mult);
  await actor.applyDamage(amount, { moveType: e.type, fromMove: true, moveName: e.name });
  return chat(by ?? actor, `<p><strong>${esc(e.name)}</strong> → ${esc(actor.name)}</p>${html}<p>${T("PMP.Cont.futureHit", { amount, dice: dmg.total, mult })}</p>`);
}

/** Início do turno: Roost e Rage acabam; Laser Focus/Lock-On expiram; Future Sight e Doom Desire chegam. */
export async function contStartOfTurn(actor) {
  if (!contEnabled() || !actor || !game.combat?.started) return;
  const c = contOf(actor), r = game.combat.round;
  const drop = [];
  if (c.roost) drop.push("roost");
  if (c.rage) drop.push("rage");
  if (c.laser && r > c.laser.round + 1) drop.push("laser");
  if (c.lockOn && r > c.lockOn.round + 1) drop.push("lockOn");
  if (drop.length) await unsetCont(actor, ...drop);
  if (!c.future?.length) return;
  const keep = [], due = [];
  for (const e of c.future) {
    if (e.kind === "doom") {
      const turns = (e.turns ?? 0) + 1;
      (turns >= 3 ? due : keep).push({ ...e, turns });
    } else (r >= e.round ? due : keep).push(e);
  }
  if (keep.length) await setCont(actor, { future: keep });
  else await unsetCont(actor, "future");
  for (const e of due) if (alive(actor)) await resolveFuture(actor, e);
}

/**
 * Nova rodada: Yawn adormece; efeitos de campo e de lado expiram.
 * @returns {Promise<boolean>} se a ordem de iniciativa mudou (Trick Room começou ou acabou)
 */
export async function contNewRound(combat) {
  if (!contEnabled()) return false;
  const r = combat.round;
  for (const cb of combat.combatants) {
    const a = cb.actor, y = contOf(a).yawn;
    if (!y || r < y.round + 2) continue;
    await unsetCont(a, "yawn");
    if (!alive(a)) continue;
    if (a.statuses?.has("drowsy")) await a.toggleStatusEffect("drowsy", { active: false });
    if (await a.applyCondition?.("asleep")) await chat(a, `<p>${T("PMP.Cont.yawnSleep", { name: esc(a.name) })}</p>`);
  }
  const cc = combatCont(combat), upd = {}, names = [];
  let reorder = false;
  for (const spec of Object.values(GLOBAL_MOVES)) {
    const w = cc[spec.key];
    if (!w) continue;
    if (spec.key === "trickRoom" && (w.from === r || w.until === r - 1)) reorder = true;
    if (r > w.until) { upd[`flags.${SYSTEM_ID}.cont.-=${spec.key}`] = null; names.push(w.name ?? spec.key); }
  }
  for (const [side, effs] of Object.entries(cc.sides ?? {})) {
    for (const [k, w] of Object.entries(effs ?? {})) {
      if (k === "tailwind" && (w.from === r || w.until === r - 1)) reorder = true;
      if (w && r > w.until) { upd[`flags.${SYSTEM_ID}.cont.sides.${side}.-=${k}`] = null; names.push(T(`PMP.Cont.${k}Name`)); }
    }
  }
  if (Object.keys(upd).length) {
    await combat.update(upd, { pmpSkipTurnEffects: true });
    await chat(null, `<p class="hint">${T("PMP.Cont.fieldEnded", { list: esc([...new Set(names)].join(", ")) })}</p>`);
  }
  return reorder;
}

/** Marcas de combate do Treinador/Pokémon (Mestre). */
async function gmCombatCont({ combatId, path, value }) {
  const combat = game.combats.get(combatId);
  if (!combat) return;
  const key = `flags.${SYSTEM_ID}.cont.${path}`;
  if (value === null) {
    const parts = key.split(".");
    const last = parts.pop();
    await combat.update({ [`${parts.join(".")}.-=${last}`]: null }, { pmpSkipTurnEffects: true });
  } else await combat.update({ [key]: value }, { pmpSkipTurnEffects: true });
  ui.combat?.render();
}

export function registerContinuousMoves() {
  registerGMHandler("contCombat", gmCombatCont);
}
