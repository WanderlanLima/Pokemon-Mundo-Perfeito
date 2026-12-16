/**
 * Prender, fugir e trocas forçadas no Foundry (regras em rules/trapping.mjs).
 * Marca no alvo: flags.pmp.traps = [{id, name, by, combat, dc, grapple, escape, endDamage, endStages, until, untilUserTurn}].
 * Configuração: autoMoveSpecial (Moves) e autoAbilities (Arena Trap, Shadow Tag, Magnet Pull, Run Away, Suction Cups).
 */
import { SYSTEM_ID } from "../config.mjs";
import { combatTrainers } from "./trainer-window.mjs";
import {
  TRAP_ABILITIES, abilityTraps, TRAP_MOVES, trapDamage, fleeCheck, switchCheck, forcedSwitchBlocked, fleeWins,
  groupFleeWins, FORCE_SWITCH, wildFlees, batonPassData, batonPassCont
} from "../rules/trapping.mjs";
import { ownerCall } from "./socket.mjs";
import { abilityKeys, abilityName, abilityChat, pokemonAround, tokenOf } from "./abilities.mjs";
import { heldKeys, heldName } from "./held-items.mjs";
import { grounded } from "./battlefield.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const alive = a => (a?.system?.attributes?.hp?.value ?? 0) > 0;
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const enabled = () => game.settings.get(SYSTEM_ID, "autoMoveSpecial");
const moveId = item => item?.system?.identifier || "";

async function say(actor, html, rolls = []) {
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }), content: html, rolls });
}
async function roll(formula) {
  const r = new foundry.dice.Roll(formula);
  await r.evaluate();
  return r;
}

/** Quem está em campo: token na cena e PV > 0. */
const inBattle = a => !!a && alive(a) && !!tokenOf(a);

/** Marcas de prisão ainda válidas (quem prendeu continua em batalha; dentro do combate). */
export function activeTraps(actor) {
  const list = actor?.getFlag?.(SYSTEM_ID, "traps") ?? [];
  const combat = game.combat?.id ?? null;
  return list.filter(t => {
    if (t.combat && t.combat !== combat) return false;
    if (t.by === actor.uuid) return true;
    return inBattle(fromUuidSync(t.by));
  });
}

/**
 * Motivo pelo qual o Pokémon não pode fugir nem ser trocado (ou null).
 * Passivas de inimigos (Arena Trap, Shadow Tag, Magnet Pull) e marcas dos Moves.
 */
export function trappedReason(actor) {
  if (actor?.type !== "pokemon") return null;
  const t = activeTraps(actor).find(x => x.trap);
  if (t) return t.name;
  const types = actor.system.typeList ?? [];
  const keys = abilityKeys(actor);
  for (const n of pokemonAround(actor)) {
    if (n.ally || !alive(n.actor)) continue;
    const ek = abilityKeys(n.actor);
    for (const k of Object.keys(TRAP_ABILITIES)) {
      if (ek.has(k) && abilityTraps(k, { distance: n.distance, types, grounded: grounded(actor), keys })) {
        return `${abilityName(n.actor, k)} (${n.actor.name})`;
      }
    }
  }
  return null;
}

/** Pode ser trocado pelo Treinador? {can, reason} */
export function canBeSwitched(actor) {
  return switchCheck({ trapped: trappedReason(actor), shedShell: heldKeys(actor).has("shed-shell") });
}

/* -------------------------------------------- */
/*  Moves que prendem                           */
/* -------------------------------------------- */

export async function addTrap(target, entry) {
  const list = (target.getFlag(SYSTEM_ID, "traps") ?? []).filter(t => !(t.id === entry.id && t.by === entry.by));
  list.push(entry);
  await call(target, "setFlag", SYSTEM_ID, "traps", list);
  if (entry.grapple && !target.statuses.has(entry.grapple)) await call(target, "toggleStatusEffect", entry.grapple, { active: true });
}

/** Tira marcas (e a condição de agarrão, se nenhuma outra a mantém). */
export async function removeTraps(target, pred) {
  const list = target.getFlag(SYSTEM_ID, "traps") ?? [];
  const keep = list.filter(t => !pred(t));
  if (keep.length === list.length) return;
  const gone = list.filter(pred);
  await call(target, "setFlag", SYSTEM_ID, "traps", keep);
  for (const g of gone) {
    if (g.grapple && !keep.some(k => k.grapple === g.grapple) && target.statuses.has(g.grapple)) {
      await call(target, "toggleStatusEffect", g.grapple, { active: false });
    }
  }
}

/**
 * Aplica o Move que prende nos alvos desta fase.
 * @param {Actor} user
 * @param {Item} item
 * @param {"use"|"hit"|"saveFail"} when
 * @param {Actor[]} targets
 * @param {object} ctx contexto do Move (dc, prof, mod)
 */
export async function applyTrapMove(user, item, when, targets, ctx = {}) {
  const id = moveId(item);
  const spec = TRAP_MOVES[id];
  if (!enabled() || !spec || spec.when !== when || !game.combat?.started) return;
  const dc = ctx.dc ?? 8 + (ctx.prof ?? 2) + (ctx.mod ?? 0);
  const base = {
    id, name: item.name, by: user.uuid, combat: game.combat.id, dc, trap: !!spec.trap, grapple: spec.grapple ?? null,
    escape: !!spec.escape, endDamage: !!spec.endDamage, endStages: spec.endStages ?? null,
    until: spec.rounds ? game.combat.round + spec.rounds : null, untilUserTurn: !!spec.untilUserTurn, noForced: !!spec.noForced
  };
  let list = spec.self ? [user] : targets;
  if (spec.area) list = pokemonAround(user).filter(n => n.distance <= spec.area).map(n => n.actor);
  const names = [];
  for (const t of list) {
    if (!t || t.type !== "pokemon" || !alive(t)) continue;
    if (spec.ghost && (t.system.typeList ?? []).includes("ghost")) continue;
    await addTrap(t, base);
    names.push(t.name);
  }
  if (spec.mutual) {
    for (const t of targets) if (t && alive(t)) await addTrap(user, { ...base, by: t.uuid, escape: false });
  }
  if (names.length) await say(user, `<p><i class="fa-solid fa-link"></i> ${T(spec.trap ? "PMP.Trap.trapped" : "PMP.Trap.grappled", { targets: esc(names.join(", ")), move: esc(item.name) })}</p>`);
}

/** Quem saiu de batalha solta quem prendeu (e sai das próprias prisões). */
export async function releaseTrapsBy(actor) {
  if (!actor) return;
  for (const t of canvas?.scene?.tokens ?? []) {
    const a = t.actor;
    // Treinadores também podem estar agarrados (Agarrar fora de Moves).
    if (!a || a.uuid === actor.uuid) continue;
    if ((a.getFlag(SYSTEM_ID, "traps") ?? []).some(x => x.by === actor.uuid)) await removeTraps(a, x => x.by === actor.uuid);
  }
  if ((actor.getFlag?.(SYSTEM_ID, "traps") ?? []).length) await removeTraps(actor, () => true);
}

/** Rapid Spin / Mortal Spin: solta os agarrões (Bind, Wrap, Clamp…) do usuário. */
export async function releaseGrapples(actor) {
  await removeTraps(actor, t => !!t.grapple && t.by !== actor.uuid);
}

/** Início do turno: teste de FOR para escapar; Fairy Lock do próprio usuário acaba; Thunder Cage expira. */
export async function trapsStartOfTurn(actor) {
  if (actor?.type !== "pokemon") return;
  // Fairy Lock: termina no início do próximo turno de quem usou.
  for (const t of canvas?.scene?.tokens ?? []) {
    const a = t.actor;
    if (!a || a.type !== "pokemon") continue;
    if ((a.getFlag(SYSTEM_ID, "traps") ?? []).some(x => x.by === actor.uuid && x.untilUserTurn)) {
      await removeTraps(a, x => x.by === actor.uuid && x.untilUserTurn);
    }
  }
  if (!alive(actor)) return;
  const round = game.combat?.round ?? 0;
  const list = activeTraps(actor);
  // Prisões de quem saiu de batalha ou de outro combate.
  const all = actor.getFlag(SYSTEM_ID, "traps") ?? [];
  if (all.length !== list.length) await removeTraps(actor, x => !list.includes(x));
  for (const t of list) {
    if (t.until && round > t.until) {
      await removeTraps(actor, x => x.id === t.id && x.by === t.by);
      await say(actor, `<p class="hint">${T("PMP.Trap.ended", { name: esc(actor.name), move: esc(t.name) })}</p>`);
      continue;
    }
    if (!t.escape) continue;
    const save = actor.system.abilities?.str?.save ?? actor.system.abilities?.str?.mod ?? 0;
    const r = await roll(`1d20 + ${save}`);
    const ok = r.total >= t.dc;
    if (ok) await removeTraps(actor, x => x.id === t.id && x.by === t.by);
    await say(actor, `<p>${T(ok ? "PMP.Trap.escaped" : "PMP.Trap.stillHeld", { name: esc(actor.name), move: esc(t.name), roll: r.total, dc: t.dc })}</p>`, [r]);
  }
}

/** Fim do turno: dano das prisões (Bind, Snap Trap, Thunder Cage) e estágios do Octolock. */
export async function trapsEndOfTurn(actor, { phase = "all" } = {}) {
  if (actor?.type !== "pokemon" || !alive(actor)) return;
  const dmgPhase = phase === "all" || phase === "damage";
  const countPhase = phase === "all" || phase === "counters";
  for (const t of activeTraps(actor)) {
    if (!alive(actor)) return;
    if (dmgPhase && t.endDamage && !abilityKeys(actor).has("magic-guard")) {
      const dmg = trapDamage(actor.system.details.level);
      await actor.applyDamage(dmg, { typeless: true });
      await say(actor, `<p>${T("PMP.Trap.damage", { name: esc(actor.name), move: esc(t.name), n: dmg })}</p>`);
    }
    if (countPhase && t.endStages) {
      for (const [k, v] of Object.entries(t.endStages)) await actor.changeStage(k, v, { by: t.by });
    }
  }
}

/* -------------------------------------------- */
/*  Fuga                                        */
/* -------------------------------------------- */

const dexMod = a => a?.system?.abilities?.dex?.mod ?? 0;

/** Oponente com a maior DES no combate (o lado contrário pela disposição do token). */
function bestOpponent(actor) {
  const me = tokenOf(actor);
  const combat = game.combat;
  if (!combat || !me) return null;
  let best = null;
  for (const c of combat.combatants) {
    const a = c.actor;
    const td = c.token;
    if (!a || !td || td.disposition === me.disposition || !alive(a)) continue;
    if (!best || dexMod(a) > dexMod(best)) best = a;
  }
  return best;
}

/**
 * Tentar fugir (ação). Pokémon selvagem: teste individual. Treinador: o grupo de Treinadores do mesmo lado.
 */
export async function attemptFlee(actor) {
  if (!game.combat?.started) return ui.notifications.warn(T("PMP.Trap.noCombat"));
  // Falhou: sem nova tentativa até o próximo turno (p. 52).
  const last = actor.getFlag(SYSTEM_ID, "fleeTried");
  if (last && last.combat === game.combat.id && last.round === game.combat.round) return ui.notifications.warn(T("PMP.Trap.fleeAgain", { name: actor.name }));
  if (actor.isOwner) await actor.setFlag(SYSTEM_ID, "fleeTried", { combat: game.combat.id, round: game.combat.round });
  if (actor.type === "pokemon") return pokemonFlee(actor);
  return trainerGroupFlee(actor);
}

async function pokemonFlee(actor) {
  const keys = abilityKeys(actor);
  const wild = actor.system.details.wild || !actor.system.details.trainer;
  const chk = fleeCheck({ trapped: trappedReason(actor), runAway: keys.has("run-away"), smokeBall: heldKeys(actor).has("smoke-ball"), wild });
  if (!chk.can) return say(actor, `<p class="pmp-fail">${T("PMP.Trap.cantFlee", { name: esc(actor.name), reason: esc(chk.reason) })}</p>`);
  if (chk.auto) {
    const by = chk.reason === "run-away" ? abilityName(actor, "run-away") : heldName(actor, "smoke-ball");
    await say(actor, `<p>${T("PMP.Trap.fledAuto", { name: esc(actor.name), by: esc(by) })}</p>`);
    return fled(actor);
  }
  const opp = bestOpponent(actor);
  const a = await roll(`1d20 + ${dexMod(actor)}`);
  const b = opp ? await roll(`1d20 + ${dexMod(opp)}`) : null;
  const ok = !b || fleeWins(a.total, b.total);
  await say(actor, `<p>${T(ok ? "PMP.Trap.fled" : "PMP.Trap.failedFlee", { name: esc(actor.name), roll: a.total, opp: esc(opp?.name ?? "—"), oppRoll: b?.total ?? "—" })}</p>`, b ? [a, b] : [a]);
  if (ok) await fled(actor);
}

async function trainerGroupFlee(actor) {
  const me = tokenOf(actor);
  const combat = game.combat;
  const trainers = combatTrainers(combat).filter(a => alive(a) && (!me || tokenOf(a)?.disposition === me.disposition));
  if (!trainers.length) trainers.push(actor);
  const opp = bestOpponent(actor);
  const b = opp ? await roll(`1d20 + ${dexMod(opp)}`) : null;
  const rolls = b ? [b] : [];
  const lines = [];
  const results = [];
  for (const t of trainers) {
    const r = await roll(`1d20 + ${dexMod(t)}`);
    rolls.push(r);
    const ok = !b || fleeWins(r.total, b.total);
    results.push(ok);
    lines.push(`${esc(t.name)}: ${r.total} ${ok ? "✓" : "✗"}`);
  }
  const ok = groupFleeWins(results);
  await say(actor, `<p><strong>${T("PMP.Trap.groupFlee")}</strong> — ${opp ? `${esc(opp.name)}: ${b.total}` : ""}</p><p>${lines.join("<br>")}</p><p>${T(ok ? "PMP.Trap.groupFled" : "PMP.Trap.groupFailed")}</p>`, rolls);
}

/** Saiu da batalha: o Mestre tira o combatente. */
export async function fled(actor) {
  if (!game.user.isGM) return;
  const c = game.combat?.combatants.find(x => x.actor?.uuid === actor.uuid);
  if (c) await c.delete();
}

/* -------------------------------------------- */
/*  Trocas forçadas                             */
/* -------------------------------------------- */

/**
 * Roar, Whirlwind, Dragon Tail, Circle Throw: selvagem foge (pelo nível); de Treinador, aviso de troca.
 * Suction Cups e Ingrain impedem.
 */
export async function forcedSwitch(user, item, when, targets) {
  const id = moveId(item);
  const spec = FORCE_SWITCH[id];
  if (!enabled() || !spec || spec.when !== when || !game.combat?.started) return;
  const { switchPrompt } = await import("./extras.mjs");
  for (const t of targets) {
    if (!t || t.type !== "pokemon" || !alive(t)) continue;
    const blocked = forcedSwitchBlocked({ suctionCups: abilityKeys(t).has("suction-cups"), ingrain: activeTraps(t).some(x => x.noForced) });
    if (blocked) {
      const label = blocked === "suction-cups" ? abilityName(t, "suction-cups") : T("PMP.Trap.ingrain");
      await say(t, `<p class="hint">${T("PMP.Trap.forcedBlocked", { name: esc(t.name), by: esc(label) })}</p>`);
      continue;
    }
    if (spec.frighten) await call(t, "applyCondition", "frightened");
    const wild = t.system.details.wild || !t.system.details.trainer;
    if (wild) {
      const flees = wildFlees(id, { userLevel: user.system.details?.level ?? 1, targetLevel: t.system.details.level });
      await say(t, `<p>${T(flees ? "PMP.Trap.forcedFlee" : "PMP.Trap.forcedStay", { name: esc(t.name), move: esc(item.name) })}</p>`);
      if (flees) await fled(t);
    } else {
      await switchPrompt(t, T("PMP.Trap.forcedSwitch", { name: esc(t.name), move: esc(item.name) }), { forced: true });
    }
  }
}

/* -------------------------------------------- */
/*  Baton Pass                                  */
/* -------------------------------------------- */

/** Guarda estágios e confusão no Treinador para o próximo Pokémon que entrar. */
export async function batonPassStore(user, item) {
  if (!enabled() || moveId(item) !== "baton-pass" || !game.combat?.started) return;
  const trainer = user.system.trainerActor;
  if (!trainer) return;
  const data = batonPassData(user.system.attributes.stages, [...user.statuses]);
  // Substitute passa com os PV restantes.
  const sub = user.getFlag(SYSTEM_ID, "substitute");
  // Também passam: Aqua Ring, Ingrain, Magnet Rise, Perish Song, Embargo, Lock-On (flags.cont), Curse, Leech Seed,
  // Heal Block e as prisões (as que prendem o usuário e as que ele impôs a outros).
  const healBlock = user.getFlag(SYSTEM_ID, "limits")?.["heal-block"] ?? null;
  const imposed = [];
  for (const c of game.combat.combatants) {
    const a = c.actor;
    if (!a || a === user) continue;
    for (const t of a.getFlag(SYSTEM_ID, "traps") ?? []) if (t.by === user.uuid) imposed.push({ target: a.uuid, entry: t });
  }
  await call(trainer, "setFlag", SYSTEM_ID, "batonPass", {
    ...data, substitute: sub?.hp ?? 0, combat: game.combat.id, from: user.name, fromUuid: user.uuid,
    cont: batonPassCont(user.flags?.[SYSTEM_ID]?.cont ?? {}),
    cursed: user.getFlag(SYSTEM_ID, "cursed") ?? null,
    leechSeed: user.getFlag(SYSTEM_ID, "leechSeed") ?? null,
    healBlock,
    traps: user.getFlag(SYSTEM_ID, "traps") ?? [],
    imposed
  });
}

/** Quem entra recebe o que foi passado. */
export async function batonPassApply(trainer, pokemon) {
  const d = trainer?.getFlag?.(SYSTEM_ID, "batonPass");
  if (!d || d.combat !== game.combat?.id) return;
  await call(trainer, "unsetFlag", SYSTEM_ID, "batonPass");
  const update = Object.fromEntries(Object.entries(d.stages ?? {}).map(([k, v]) => [`system.attributes.stages.${k}`, v]));
  if (Object.keys(update).length) await call(pokemon, "update", update);
  if (d.confused) await call(pokemon, "applyCondition", "confused", { force: true });
  if (d.substitute > 0) await call(pokemon, "setFlag", SYSTEM_ID, "substitute", { hp: d.substitute });
  if (d.cont && Object.keys(d.cont).length) await call(pokemon, "update", { [`flags.${SYSTEM_ID}.cont`]: d.cont });
  if (d.cursed) await call(pokemon, "setFlag", SYSTEM_ID, "cursed", d.cursed);
  if (d.leechSeed) await call(pokemon, "setFlag", SYSTEM_ID, "leechSeed", d.leechSeed);
  if (d.healBlock) await call(pokemon, "setFlag", SYSTEM_ID, "limits", { ...(pokemon.getFlag(SYSTEM_ID, "limits") ?? {}), "heal-block": d.healBlock });
  if (d.traps?.length) await call(pokemon, "setFlag", SYSTEM_ID, "traps", d.traps);
  // Prisões impostas pelo que saiu passam a ser do que entrou.
  for (const { target, entry } of d.imposed ?? []) {
    const a = await fromUuid(target);
    if (!a) continue;
    const list = (a.getFlag(SYSTEM_ID, "traps") ?? []).filter(t => !(t.id === entry.id && (t.by === entry.by || t.by === pokemon.uuid)));
    await call(a, "setFlag", SYSTEM_ID, "traps", [...list, { ...entry, by: pokemon.uuid }]);
  }
  await say(pokemon, `<p>${T("PMP.Trap.batonPass", { name: esc(pokemon.name), from: esc(d.from) })}</p>`);
}
