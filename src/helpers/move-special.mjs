/**
 * Efeitos especiais dos Moves no Foundry (regras em rules/move-special.mjs): carga, recarga e ação perdida,
 * proteções, recuo, dreno, nocaute instantâneo, troca do usuário e o dano recebido (Counter/Mirror Coat).
 * Configuração: autoMoveSpecial.
 */
import { SYSTEM_ID } from "../config.mjs";
import { UTILITY_FORFEIT, UTILITY_FORFEIT_REACTION } from "../rules/move-utility.mjs";
import { bossOhkoImmune } from "./bosses.mjs";
import {
  chargeStep, CHARGE, RECHARGE, FORFEIT_ACTION, PROTECT, PROTECT_CHAIN, protectChainDice, protectChainPasses,
  protectionBlocks, protectContact, recoilAmount, drainAmount, isDrain, hasRecoil, ohkoResult, SELF_SWITCH, movePriority
} from "../rules/move-special.mjs";
import { ownerCall } from "./socket.mjs";
import { abilityKeys, abilityName, pokemonAround, areAllies } from "./abilities.mjs";
import { heldKeys, heldName, consumeHeld, applyStageMap } from "./held-items.mjs";
import { battleWeather, battleTerrain } from "./battlefield.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

export function specialEnabled() {
  return game.settings.get(SYSTEM_ID, "autoMoveSpecial");
}

const moveId = item => item?.system?.identifier || "";
const inCombat = () => !!game.combat?.started;
const combatId = () => game.combat?.id ?? null;
const round = () => game.combat?.round ?? 0;

async function say(actor, html, rolls = []) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content: html, rolls
  });
}

async function setFlag(doc, key, value) {
  if (doc.isOwner) return doc.setFlag(SYSTEM_ID, key, value);
  return ownerCall(doc, "setFlag", SYSTEM_ID, key, value);
}
async function unsetFlag(doc, key) {
  if (!doc.getFlag(SYSTEM_ID, key)) return;
  if (doc.isOwner) return doc.unsetFlag(SYSTEM_ID, key);
  return ownerCall(doc, "unsetFlag", SYSTEM_ID, key);
}
async function damage(doc, amount, opts = { typeless: true }) {
  if (!amount) return;
  if (doc.isOwner) return doc.applyDamage(amount, opts);
  return ownerCall(doc, "applyDamage", amount, opts);
}

/** Prioridade do Move agora (Grassy Glide depende do terreno). */
export function priorityOf(item) {
  let terrain = "";
  try { terrain = battleTerrain(); } catch { /* sem campo */ }
  return movePriority(moveId(item), { terrain });
}

/* -------------------------------------------- */
/*  Carga (dois turnos)                         */
/* -------------------------------------------- */

/**
 * Antes do Move: prepara (primeiro uso, gasta PP e termina aqui), executa a preparação feita
 * (segundo uso, sem PP) ou executa na hora (sol, chuva, Power Herb).
 * @returns {Promise<{go:boolean, skipPP?:boolean, release?:boolean}>}
 */
export async function chargeBeforeMove(actor, item) {
  const id = moveId(item);
  if (!specialEnabled() || !CHARGE[id] || actor.type !== "pokemon" || !inCombat()) return { go: true };
  let weather = "";
  try { weather = battleWeather(); } catch { /* sem campo */ }
  const charging = actor.getFlag(SYSTEM_ID, "charging");
  const powerHerb = heldKeys(actor).has("power-herb");
  const step = chargeStep(id, { weather, charging, combat: combatId(), round: round(), powerHerb });
  if (step === "release") {
    await unsetFlag(actor, "charging");
    return { go: true, skipPP: true, release: true };
  }
  if (step === "instant") {
    await say(actor, `<p class="hint">${T("PMP.Special.chargeInstant", { name: actor.name, move: item.name })}</p>`);
    return { go: true, instant: true };
  }
  if (step === "herb") {
    const name = await consumeHeld(actor, "power-herb");
    await say(actor, `<p>${T("PMP.Special.powerHerb", { name: actor.name, move: item.name, item: name ?? heldName(actor, "power-herb") })}</p>`);
    return { go: true, instant: true };
  }
  // Preparar: gasta o PP agora e guarda o Move.
  if (game.settings.get(SYSTEM_ID, "autoPP") && item.system.pp.max > 0) {
    await item.update({ "system.pp.value": Math.max(0, item.system.pp.value - 1) });
  }
  await setFlag(actor, "charging", { id, combat: combatId(), round: round(), invulnerable: !!CHARGE[id].invulnerable, name: item.name });
  await say(actor, `<p>${T(CHARGE[id].invulnerable ? "PMP.Special.chargeHide" : "PMP.Special.chargePrepare", { name: actor.name, move: item.name })}</p>`);
  return { go: false, prepared: true };
}

/** Quem está invulnerável (Fly, Dig, Dive… em preparação). */
export function isInvulnerable(actor) {
  const c = actor?.getFlag?.(SYSTEM_ID, "charging");
  return !!c?.invulnerable && c.combat === combatId();
}

/* -------------------------------------------- */
/*  Recarga e ação perdida                      */
/* -------------------------------------------- */

/**
 * Marca: {kind:"recharge"|"forfeit", combat, active}. Recarga bloqueia ação e reações até o fim do
 * próximo turno; "abre mão da ação" bloqueia os Moves de ação no próximo turno.
 */
export async function markLockout(actor, item) {
  const id = moveId(item);
  if (!specialEnabled() || !inCombat() || actor.type !== "pokemon") return;
  const ownTurn = game.combat?.combatant?.actor?.id === actor.id;
  const utilForfeit = UTILITY_FORFEIT.includes(id) || (!ownTurn && UTILITY_FORFEIT_REACTION.includes(id));
  const kind = RECHARGE.has(id) ? "recharge" : (FORFEIT_ACTION.has(id) || utilForfeit) ? "forfeit" : null;
  if (!kind) return;
  const prev = actor.getFlag(SYSTEM_ID, "lockout");
  if (prev?.kind === "recharge" && kind === "forfeit") return;
  await setFlag(actor, "lockout", { kind, combat: combatId(), active: false, move: item.name });
}

/** O Move está bloqueado pela recarga / ação perdida? Retorna o texto do motivo ou null. */
export function lockoutBlocks(actor, item) {
  if (!specialEnabled()) return null;
  const l = actor.getFlag(SYSTEM_ID, "lockout");
  if (!l || l.combat !== combatId()) return null;
  if (l.kind === "recharge") return T("PMP.Special.recharging", { move: l.move });
  const ownTurn = game.combat?.combatant?.actor?.id === actor.id;
  if (l.kind === "forfeit" && l.active && ownTurn && item.system.activation?.type === "action") return T("PMP.Special.forfeit", { move: l.move });
  return null;
}

/* -------------------------------------------- */
/*  Proteções                                   */
/* -------------------------------------------- */

/**
 * Ao usar um Move de proteção (ou Endure): sequência de d6, depois marca a proteção até o início
 * do próximo turno (Mat Block: até o fim).
 */
export async function activateProtection(actor, item) {
  const id = moveId(item);
  if (!specialEnabled() || !(PROTECT[id] || id === "endure") || actor.type !== "pokemon") return;
  const chain = actor.getFlag(SYSTEM_ID, "protectChain");
  const n = inCombat() ? protectChainDice(chain, { round: round(), combat: combatId(), id }) : 0;
  if (n > 0) {
    const r = new foundry.dice.Roll(`${n}d6`);
    await r.evaluate();
    const results = r.dice[0].results.map(x => x.result);
    if (!protectChainPasses(results)) {
      await unsetFlag(actor, "protectChain");
      await say(actor, `<p class="pmp-fail">${T("PMP.Special.protectFailed", { name: actor.name, move: item.name, n })}</p>`, [r]);
      return;
    }
    await say(actor, `<p>${T("PMP.Special.protectChainOk", { name: actor.name, move: item.name, n })}</p>`, [r]);
  }
  if (inCombat() && PROTECT_CHAIN.has(id)) {
    const consecutive = chain && chain.combat === combatId() && round() === (chain.round ?? -9) + 1;
    await setFlag(actor, "protectChain", { id, combat: combatId(), round: round(), count: consecutive ? (chain.count ?? 1) + 1 : 1 });
  }
  if (id === "endure") {
    await setFlag(actor, "enduring", { combat: combatId(), round: round() });
    await say(actor, `<p>${T("PMP.Special.enduring", { name: actor.name })}</p>`);
    return;
  }
  await setFlag(actor, "protection", { id, combat: combatId(), round: round(), untilEnd: !!PROTECT[id].untilEnd, name: item.name });
  await say(actor, `<p>${T("PMP.Special.protected", { name: actor.name, move: item.name })}</p>`);
}

/** Proteções que valem para um alvo: a dele e as de área dos aliados próximos (Wide Guard, Quick Guard…). */
function protectionsOn(target) {
  const out = [];
  const own = target.getFlag?.(SYSTEM_ID, "protection");
  if (own && (!own.combat || own.combat === combatId())) out.push({ id: own.id, by: target, name: own.name });
  for (const { actor: a, distance, ally } of pokemonAround(target)) {
    const p = a.getFlag?.(SYSTEM_ID, "protection");
    const spec = p && PROTECT[p.id];
    if (!spec?.allies || (p.combat && p.combat !== combatId())) continue;
    if (distance <= spec.allies && ally) out.push({ id: p.id, by: a, name: p.name });
  }
  return out;
}

/**
 * Separa os alvos protegidos (proteções e invulnerabilidade de Fly/Dig…).
 * @returns {{allowed:Actor[], blocked:{actor:Actor, id:string, name:string}[]}}
 */
export function protectionFilter(attacker, item, ctx, targets) {
  if (!specialEnabled() || !attacker) return { allowed: targets, blocked: [] };
  const attackerKeys = abilityKeys(attacker);
  const sys = item.system;
  const m = {
    area: !!sys.area?.shape, damaging: !!ctx?.dice || !!ctx?.fixed, status: !ctx?.dice && !ctx?.fixed && !sys.damage?.healing,
    priority: ctx?.priority ?? 0, melee: !!ctx?.melee, ignoresProtect: !!sys.ignoresProtect, attackerKeys
  };
  const allowed = [], blocked = [];
  const noGuard = attackerKeys.has("no-guard");
  for (const t of targets) {
    if (t === attacker || t.uuid === attacker.uuid) { allowed.push(t); continue; }
    if (isInvulnerable(t) && !noGuard && !abilityKeys(t).has("no-guard")) {
      blocked.push({ actor: t, id: "invulnerable", name: t.getFlag(SYSTEM_ID, "charging").name });
      continue;
    }
    const hit = protectionsOn(t).find(p => protectionBlocks(p.id, { ...m, ally: areAllies(attacker, t) }));
    if (hit) { blocked.push({ actor: t, id: hit.id, name: hit.name }); continue; }
    // Armor Tail: o portador e aliados a até 6 m ignoram Moves de Prioridade de inimigos (Mold Breaker ignora).
    const breaker = ["mold-breaker", "teravolt", "turboblaze"].some(k => attackerKeys.has(k));
    if (m.priority > 0 && !breaker && !areAllies(attacker, t)) {
      const tail = [{ actor: t, distance: 0 }, ...pokemonAround(t).filter(n => n.ally)]
        .find(n => n.distance <= 6 && abilityKeys(n.actor).has("armor-tail"));
      if (tail) { blocked.push({ actor: t, id: "armor-tail", name: abilityName(tail.actor, "armor-tail") }); continue; }
    }
    allowed.push(t);
  }
  return { allowed, blocked };
}

/** Mensagem dos alvos protegidos e punição de quem atacou corpo a corpo (Spiky Shield, King's Shield…). */
export async function reportProtected(attacker, blocked, { melee = false, punish = false } = {}) {
  if (!blocked.length) return;
  const lines = blocked.map(b => b.id === "invulnerable"
    ? T("PMP.Special.invulnerableNote", { target: b.actor.name, move: b.name })
    : T("PMP.Special.protectedNote", { target: b.actor.name, move: b.name }));
  await say(attacker, `<p class="hint"><i class="fa-solid fa-shield"></i> ${lines.join(" · ")}</p>`);
  if (!punish || !melee) return;
  for (const b of blocked) {
    const c = protectContact(b.id, { attackerLevel: attacker.system.details?.level ?? 1 });
    if (!c) continue;
    if (c.damage) {
      await damage(attacker, c.damage);
      await say(attacker, `<p>${T("PMP.Special.contactDamage", { name: attacker.name, move: b.name, n: c.damage })}</p>`);
    } else if (c.status) {
      if (attacker.isOwner) await attacker.applyCondition(c.status);
      else await ownerCall(attacker, "applyCondition", c.status);
    } else if (c.stages) {
      await applyStageMap(attacker, c.stages, { by: b.actor.uuid });
      await say(attacker, `<p>${T("PMP.Special.contactStages", { name: attacker.name, move: b.name })}</p>`);
    }
  }
}

/* -------------------------------------------- */
/*  Turnos                                      */
/* -------------------------------------------- */

/** Início do turno: proteções e Endure acabam; a ação perdida/recarga passa a valer neste turno. */
export async function specialStartOfTurn(actor) {
  if (!actor || actor.type !== "pokemon") return;
  const p = actor.getFlag(SYSTEM_ID, "protection");
  if (p && !p.untilEnd) await unsetFlag(actor, "protection");
  await unsetFlag(actor, "enduring");
  const l = actor.getFlag(SYSTEM_ID, "lockout");
  if (l && !l.active) await setFlag(actor, "lockout", { ...l, active: true });
}

/** Fim do turno: Mat Block acaba; recarga/ação perdida já cumprida neste turno acaba. */
export async function specialEndOfTurn(actor) {
  if (!actor || actor.type !== "pokemon") return;
  const p = actor.getFlag(SYSTEM_ID, "protection");
  if (p?.untilEnd && p.round < round()) await unsetFlag(actor, "protection");
  const l = actor.getFlag(SYSTEM_ID, "lockout");
  if (l?.active) await unsetFlag(actor, "lockout");
}

/* -------------------------------------------- */
/*  Recuo, dreno, dano recebido                 */
/* -------------------------------------------- */

/** Guarda o último dano de Move recebido (Counter, Mirror Coat, Metal Burst). */
export async function recordReceived(target, { amount, melee, attackerUuid }) {
  if (!specialEnabled() || !target || amount <= 0 || target.type !== "pokemon") return;
  await setFlag(target, "lastHit", { amount, melee: !!melee, attackerUuid, combat: combatId(), round: round() });
}

/**
 * Depois de aplicar o dano de um Move: dreno (por alvo; Liquid Ooze inverte; Big Root +1d12) e recuo.
 * @param {Actor} attacker
 * @param {string} id  identificador do Move
 * @param {object} o {dealt:[{actor, amount}], rolled, messageId}
 */
export async function recoilAndDrain(attacker, id, { dealt = [], rolled = 0, messageId = null } = {}) {
  if (!specialEnabled() || !attacker || attacker.type !== "pokemon" || !id) return;
  const level = attacker.system.details?.level ?? 1;
  const total = dealt.reduce((n, d) => n + d.amount, 0);
  if (isDrain(id) && total > 0) {
    const ooze = dealt.filter(d => abilityKeys(d.actor).has("liquid-ooze"));
    const normal = total - ooze.reduce((n, d) => n + d.amount, 0);
    if (normal > 0) {
      let bigRoot = 0, rolls = [];
      if (heldKeys(attacker).has("big-root")) {
        const r = new foundry.dice.Roll("1d12");
        await r.evaluate();
        bigRoot = r.total;
        rolls = [r];
      }
      const heal = drainAmount(id, normal, { level, bigRoot });
      const hp = attacker.system.attributes.hp;
      if (heal > 0 && hp.value > 0) {
        await damage(attacker, -heal, {});
        await say(attacker, `<p>${T("PMP.Special.drain", { name: attacker.name, n: heal })}${bigRoot ? ` (${heldName(attacker, "big-root")} +${bigRoot})` : ""}</p>`, rolls);
      }
    }
    for (const o of ooze) {
      const loss = drainAmount(id, o.amount, { level });
      if (loss <= 0) continue;
      await damage(attacker, loss);
      await say(attacker, `<p>${T("PMP.Special.liquidOoze", { name: attacker.name, target: o.actor.name, ability: abilityName(o.actor, "liquid-ooze"), n: loss })}</p>`);
    }
  }
  if (!hasRecoil(id)) return;
  // Recuo pelo total rolado ou pelo nível: uma vez por mensagem de dano.
  const perUse = !["brave-bird", "double-edge", "flare-blitz", "volt-tackle", "wood-hammer", "wave-crash", "head-charge", "submission", "take-down", "wild-charge", "head-smash"].includes(id);
  if (perUse && messageId) {
    if (attacker.getFlag(SYSTEM_ID, "recoilPaid") === messageId) return;
    await setFlag(attacker, "recoilPaid", messageId);
  }
  const res = recoilAmount(id, {
    dealt: total, rolled, level, maxHp: attacker.system.attributes.hp.max, hit: total > 0, keys: abilityKeys(attacker)
  });
  if (res.blockedBy) {
    await say(attacker, `<p class="hint">${T("PMP.Special.recoilBlocked", { name: attacker.name, ability: abilityName(attacker, res.blockedBy) })}</p>`);
    return;
  }
  if (res.amount > 0) {
    await damage(attacker, res.amount);
    await say(attacker, `<p>${T("PMP.Special.recoil", { name: attacker.name, n: res.amount })}</p>`);
  }
}

/* -------------------------------------------- */
/*  Nocaute instantâneo                         */
/* -------------------------------------------- */

/** Guillotine, Fissure, Horn Drill, Sheer Cold: d20 por alvo atingido. Sturdy é imune. */
export async function ohkoOnHit(attacker, hitTargets) {
  const level = attacker.system.details?.level ?? 1;
  for (const t of hitTargets) {
    // Lendário/Mítico: imune a Moves de derrota instantânea.
    if (bossOhkoImmune(t)) {
      await say(attacker, `<p class="hint">${T("PMP.Boss.ohkoImmune", { target: t.name })}</p>`);
      continue;
    }
    if (abilityKeys(t).has("sturdy")) {
      await say(attacker, `<p class="hint">${T("PMP.Special.ohkoSturdy", { target: t.name, ability: abilityName(t, "sturdy") })}</p>`);
      continue;
    }
    const tl = t.system.details?.level ?? 1;
    const pre = ohkoResult(20, { level, targetLevel: tl });
    if (pre.fails) {
      await say(attacker, `<p class="pmp-fail">${T("PMP.Special.ohkoLevel", { target: t.name })}</p>`);
      continue;
    }
    const r = new foundry.dice.Roll("1d20");
    await r.evaluate();
    const res = ohkoResult(r.total, { level, targetLevel: tl });
    if (res.ko) {
      const hp = t.system.attributes.hp;
      await damage(t, (hp.value ?? 0) + (hp.temp ?? 0));
      await say(attacker, `<p>${T("PMP.Special.ohko", { target: t.name, roll: r.total, need: res.need })}</p>`, [r]);
    } else {
      await say(attacker, `<p class="hint">${T("PMP.Special.ohkoMiss", { target: t.name, roll: r.total, need: res.need })}</p>`, [r]);
    }
  }
}

/* -------------------------------------------- */
/*  Troca do usuário                            */
/* -------------------------------------------- */

/** U-turn, Volt Switch (ao usar), Flip Turn (ao acertar), Parting Shot (alvo falhou): aviso com botão. */
export async function selfSwitchPrompt(actor, item, when) {
  const id = moveId(item);
  if (!specialEnabled() || SELF_SWITCH[id] !== when || actor.type !== "pokemon" || !inCombat()) return;
  const key = `${game.combat.id}:${game.combat.round}:${id}`;
  if (actor.getFlag(SYSTEM_ID, "selfSwitchAsked") === key) return;
  await setFlag(actor, "selfSwitchAsked", key);
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${T("PMP.Special.selfSwitch", { name: actor.name, move: item.name })}</p>
      <div class="pmp-card-buttons"><button type="button" data-pmp-special="recall" data-forced="1" data-uuid="${actor.uuid}"><i class="fa-solid fa-arrow-rotate-left"></i> ${T("PMP.Special.recallNow")}</button></div>`,
    flags: { [SYSTEM_ID]: { special: { recall: actor.uuid } } }
  });
}

/** Botões das mensagens de efeitos especiais. */
export function onRenderSpecialMessage(message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || !message.getFlag(SYSTEM_ID, "special")) return;
  root.querySelectorAll("[data-pmp-special]").forEach(btn => btn.addEventListener("click", async ev => {
    ev.preventDefault();
    const a = await fromUuid(btn.dataset.uuid);
    if (!a) return;
    if (btn.dataset.pmpSpecial === "recall") {
      const { recallPokemon } = await import("./switching.mjs");
      await recallPokemon(a, { forced: btn.dataset.forced === "1" });
    } else if (btn.dataset.pmpSpecial === "heal") {
      const { specialHeal } = await import("./extras.mjs");
      await specialHeal(a, btn.dataset.amount);
      btn.disabled = true;
    }
  }));
}
