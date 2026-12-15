/**
 * Etapa 4 no Foundry: barreiras, armadilhas de área e redemoinhos (MeasuredTemplates marcados),
 * Moves limitadores, Substitute, Leech Seed, Nightmare e Curse. Regras puras em rules/field-effects.mjs.
 * Configuração: autoMoveSpecial.
 *
 * Templates: flags.pmp.field = {kind:"barrier"|"hazard"|"vortex", id, by, disposition, expanded, until, combat}.
 * Ator: flags.pmp.limits, substitute {hp}, leechSeed {by, trainer, name}, nightmare, cursed, lastMove.
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  BARRIERS, barrierRounds, BARRIER_BREAKERS, barrierFactor, barrierAllowed, HAZARDS, HAZARD_RADIUS, HAZARD_MAX,
  hazardEffect, HAZARD_CLEARERS, VORTEX_MOVES, VORTEX_ROUNDS, VORTEX_RADIUS, insideCircle, entered,
  LIMIT_MOVES, limitBlocks, healBlocked, substituteCost, substituteAbsorb, bypassesSubstitute,
  leechSeedDamage, levelDamage, curseCost
} from "../rules/field-effects.mjs";
import { trapDamage } from "../rules/trapping.mjs";
import { isFixedDamage } from "../rules/move-special.mjs";
import { SOUND_MOVES } from "../rules/abilities.mjs";
import { toMeters } from "../rules/switching.mjs";
import { ownerCall, gmRun, registerGMHandler } from "./socket.mjs";
import { abilityKeys, abilityName, tokenOf } from "./abilities.mjs";
import { heldKeys, heldName } from "./held-items.mjs";
import { grounded, battleWeather, weatherSuppressed } from "./battlefield.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const alive = a => (a?.system?.attributes?.hp?.value ?? 0) > 0;
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
export const fieldEffectsEnabled = () => game.settings.get(SYSTEM_ID, "autoMoveSpecial");
const moveId = item => item?.system?.identifier || "";
const flag = (doc, key) => doc?.getFlag?.(SYSTEM_ID, key);

async function say(actor, html) {
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }), content: html });
}

/* -------------------------------------------- */
/*  Geometria                                   */
/* -------------------------------------------- */

const tokenCenter = (td, pos = null) => {
  const size = td.parent?.grid?.size ?? canvas.grid.size;
  const x = pos?.x ?? td.x, y = pos?.y ?? td.y;
  return { x: x + (td.width * size) / 2, y: y + (td.height * size) / 2 };
};

function metersBetween(a, b) {
  try {
    return toMeters(canvas.grid.measurePath([a, b]).distance, canvas.scene.grid.units);
  } catch {
    return Infinity;
  }
}

/** Metros → unidades da cena. */
function sceneUnits(m) {
  const per = toMeters(1, canvas.scene.grid.units) || 1;
  return m / per;
}

const templateRadiusM = tpl => toMeters(tpl.distance, canvas.scene.grid.units) ?? 0;
const insideTemplate = (tpl, point) => insideCircle(metersBetween({ x: tpl.x, y: tpl.y }, point), templateRadiusM(tpl) + 0.01);

/** Templates de campo ativos da cena (kind opcional). */
function fieldTemplates(kind = null) {
  const scene = canvas?.scene;
  if (!scene) return [];
  return scene.templates.filter(t => {
    const f = t.getFlag(SYSTEM_ID, "field");
    return f && (!kind || f.kind === kind);
  });
}

async function createTemplate(center, radiusM, color, field) {
  const [doc] = await canvas.scene.createEmbeddedDocuments("MeasuredTemplate", [{
    t: "circle", user: game.user.id, x: center.x, y: center.y, distance: sceneUnits(radiusM), direction: 0,
    fillColor: color, flags: { [SYSTEM_ID]: { field } }
  }]);
  return doc;
}

/** Apaga templates (pede ao Mestre quando não é dono). */
async function deleteTemplates(docs) {
  const ids = docs.map(d => d.id);
  if (!ids.length) return;
  if (game.user.isGM || docs.every(d => d.isOwner)) return canvas.scene.deleteEmbeddedDocuments("MeasuredTemplate", ids);
  return gmRun("fieldDelete", { sceneId: canvas.scene.id, ids });
}

const typeColor = item => CONFIG.PMP.types[item?.system?.moveType]?.color ?? game.user.color;

/* -------------------------------------------- */
/*  Barreiras                                   */
/* -------------------------------------------- */

/** Reflect, Light Screen, Aurora Veil: template no usuário. */
async function createBarrier(user, item) {
  const id = moveId(item);
  const spec = BARRIERS[id];
  const td = tokenOf(user);
  if (!spec || !td) return;
  if (!barrierAllowed(id, { weather: battleWeather(), suppressed: weatherSuppressed() })) {
    return say(user, `<p class="pmp-fail">${T("PMP.FieldFx.auroraNeedsSnow", { move: esc(item.name) })}</p>`);
  }
  // Não reinicia a duração: se já há uma deste usuário, nada muda.
  if (fieldTemplates("barrier").some(t => t.getFlag(SYSTEM_ID, "field").id === id && t.getFlag(SYSTEM_ID, "field").by === user.uuid)) {
    return say(user, `<p class="hint">${T("PMP.FieldFx.barrierActive", { move: esc(item.name) })}</p>`);
  }
  const clay = heldKeys(user).has("light-clay");
  const round = game.combat?.started ? game.combat.round : 0;
  await createTemplate(tokenCenter(td), spec.radius, typeColor(item), {
    kind: "barrier", id, name: item.name, by: user.uuid, disposition: td.disposition, expanded: false,
    until: round + barrierRounds(clay), combat: game.combat?.id ?? null
  });
  const msg = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: user }),
    content: `<p><i class="fa-solid fa-shield"></i> ${T("PMP.FieldFx.barrierUp", { move: esc(item.name), n: barrierRounds(clay) })}${clay ? ` (${esc(heldName(user, "light-clay"))})` : ""}</p>
      <div class="pmp-card-buttons"><button type="button" data-pmp-fieldfx="expand" data-by="${user.uuid}" data-id="${id}"><i class="fa-solid fa-expand"></i> ${T("PMP.FieldFx.expand")}</button></div>`
  });
  return msg;
}

/** Barreiras que protegem o alvo agora. */
export function barriersOn(target) {
  const td = tokenOf(target);
  if (!td) return [];
  const round = game.combat?.started ? game.combat.round : 0;
  const c = tokenCenter(td);
  return fieldTemplates("barrier").map(t => ({ t, f: t.getFlag(SYSTEM_ID, "field") })).filter(({ t, f }) => {
    if (f.until && round > f.until && game.combat?.started) return false;
    if (!f.expanded) return f.by === target.uuid;
    return td.disposition === f.disposition && insideTemplate(t, c);
  });
}

/**
 * Fator do dano das barreiras para este alvo (chamado por alvo no dano dos Moves).
 * @returns {{factor:number, names:string[]}}
 */
export function barrierDamageFactor(attacker, item, target, { melee, crit }) {
  if (!fieldEffectsEnabled()) return { factor: 1, names: [] };
  const list = barriersOn(target);
  if (!list.length) return { factor: 1, names: [] };
  const factor = barrierFactor(list.map(x => x.f), {
    melee, crit, infiltrator: abilityKeys(attacker).has("infiltrator"), breaker: BARRIER_BREAKERS.has(moveId(item))
  });
  return { factor, names: factor < 1 ? [...new Set(list.map(x => x.f.name))] : [] };
}

/** Brick Break, Psychic Fangs, Raging Bull: desfazem as barreiras do alvo atingido. */
export async function breakBarriers(attacker, item, targets) {
  if (!fieldEffectsEnabled() || !BARRIER_BREAKERS.has(moveId(item))) return;
  const docs = new Set();
  for (const t of targets) for (const { t: tpl } of barriersOn(t)) docs.add(tpl);
  if (!docs.size) return;
  const names = [...docs].map(d => d.getFlag(SYSTEM_ID, "field").name);
  await deleteTemplates([...docs]);
  await say(attacker, `<p>${T("PMP.FieldFx.barrierBroken", { move: esc(item.name), list: esc([...new Set(names)].join(", ")) })}</p>`);
}

/** Botão "Ampliar escudo": alterna ½ (só o usuário) e ⅔ (aliados no raio). */
async function toggleExpand(byUuid, id) {
  const tpl = fieldTemplates("barrier").find(t => t.getFlag(SYSTEM_ID, "field").by === byUuid && t.getFlag(SYSTEM_ID, "field").id === id);
  if (!tpl) return ui.notifications.warn(T("PMP.FieldFx.noBarrier"));
  const f = tpl.getFlag(SYSTEM_ID, "field");
  const upd = { [`flags.${SYSTEM_ID}.field.expanded`]: !f.expanded };
  if (tpl.isOwner) await tpl.update(upd);
  else await gmRun("fieldUpdate", { sceneId: canvas.scene.id, id: tpl.id, upd });
  ui.notifications.info(T(!f.expanded ? "PMP.FieldFx.expanded" : "PMP.FieldFx.contracted", { move: f.name }));
}

/* -------------------------------------------- */
/*  Armadilhas de área e redemoinhos            */
/* -------------------------------------------- */

/** Marca o template recém-colocado de um Move de armadilha (Spikes…) e mantém no máximo 2 por usuário. */
export async function markHazardTemplate(doc, actor, item) {
  const spec = HAZARDS[moveId(item)];
  if (!fieldEffectsEnabled() || !spec || spec.when || !doc) return;
  await registerHazard(doc, actor, item, spec.kind);
}

async function registerHazard(doc, actor, item, kind) {
  const f = { kind: "hazard", id: kind, name: item.name, by: actor.uuid, created: Date.now(), combat: game.combat?.id ?? null };
  if (doc.isOwner) await doc.update({ [`flags.${SYSTEM_ID}.field`]: f });
  else await gmRun("fieldUpdate", { sceneId: canvas.scene.id, id: doc.id, upd: { [`flags.${SYSTEM_ID}.field`]: f } });
  const mine = fieldTemplates("hazard").filter(t => t.id !== doc.id && t.getFlag(SYSTEM_ID, "field").by === actor.uuid && t.getFlag(SYSTEM_ID, "field").id === kind)
    .sort((a, b) => a.getFlag(SYSTEM_ID, "field").created - b.getFlag(SYSTEM_ID, "field").created);
  const excess = mine.length + 1 - HAZARD_MAX;
  if (excess > 0) await deleteTemplates(mine.slice(0, excess));
  await say(actor, `<p><i class="fa-solid fa-triangle-exclamation"></i> ${T("PMP.FieldFx.hazardUp", { move: esc(item.name) })}</p>`);
}

/** Ceaseless Edge (no alvo) e Stone Axe (no usuário) criam a área ao acertar; redemoinhos (Fire Spin…) também. */
export async function areasOnHit(attacker, item, hitTargets) {
  if (!fieldEffectsEnabled() || !canvas?.scene || !hitTargets.length) return;
  const id = moveId(item);
  const spec = HAZARDS[id];
  if (spec?.when === "hit") {
    const at = tokenOf(spec.self ? attacker : hitTargets[0]);
    if (at) {
      const doc = await createTemplate(tokenCenter(at), HAZARD_RADIUS, typeColor(item), { kind: "hazard", id: spec.kind });
      if (doc) await registerHazard(doc, attacker, item, spec.kind);
    }
  }
  if (VORTEX_MOVES.has(id)) {
    const round = game.combat?.started ? game.combat.round : 0;
    for (const t of hitTargets) {
      const td = tokenOf(t);
      if (!td) continue;
      await createTemplate(tokenCenter(td), VORTEX_RADIUS, typeColor(item), {
        kind: "vortex", id, name: item.name, by: attacker.uuid, until: round + VORTEX_ROUNDS, combat: game.combat?.id ?? null
      });
    }
    await say(attacker, `<p>${T("PMP.FieldFx.vortexUp", { move: esc(item.name), n: VORTEX_ROUNDS })}</p>`);
  }
}

/** Efeito de quem entra numa armadilha (ou surge nela ao ser trocado). GM. */
async function enterHazard(actor, tpl) {
  const f = tpl.getFlag(SYSTEM_ID, "field");
  if (f.kind === "vortex") {
    if (abilityKeys(actor).has("magic-guard")) return;
    const dmg = trapDamage(actor.system.details.level);
    await actor.applyDamage(dmg, { typeless: true });
    return say(actor, `<p>${T("PMP.FieldFx.vortexDamage", { name: esc(actor.name), move: esc(f.name), n: dmg })}</p>`);
  }
  const keys = abilityKeys(actor);
  const fx = hazardEffect(f.id, {
    level: actor.system.details.level, types: actor.system.typeList ?? [], grounded: grounded(actor),
    boots: heldKeys(actor).has("heavy-duty-boots"), magicGuard: keys.has("magic-guard")
  });
  if (!fx) return;
  if (fx.absorb) {
    await canvas.scene.deleteEmbeddedDocuments("MeasuredTemplate", [tpl.id]);
    return say(actor, `<p>${T("PMP.FieldFx.toxicAbsorbed", { name: esc(actor.name), move: esc(f.name) })}</p>`);
  }
  if (fx.damage) {
    // Stealth Rock: dano do tipo Pedra (com efetividade).
    await actor.applyDamage(fx.damage, fx.type ? { moveType: fx.type } : { typeless: true });
    return say(actor, `<p>${T("PMP.FieldFx.hazardDamage", { name: esc(actor.name), move: esc(f.name), n: fx.damage })}</p>`);
  }
  if (fx.status) {
    await actor.applyCondition(fx.status);
    return say(actor, `<p>${T("PMP.FieldFx.hazardStatus", { name: esc(actor.name), move: esc(f.name) })}</p>`);
  }
  if (fx.stage) {
    for (const [k, v] of Object.entries(fx.stage)) await actor.changeStage(k, v, { by: f.by });
  }
}

/** Movimento de token (Mestre): entrou numa área? Redemoinho também pune quem sai. */
async function onTokenMoved(td, from) {
  const actor = td.actor;
  if (!actor || actor.type !== "pokemon" || !alive(actor) || !game.combat?.started) return;
  const before = tokenCenter(td, from), after = tokenCenter(td);
  for (const tpl of fieldTemplates()) {
    const f = tpl.getFlag(SYSTEM_ID, "field");
    if (f.kind === "barrier") continue;
    const a = insideTemplate(tpl, before), b = insideTemplate(tpl, after);
    if (entered(a, b) || (f.kind === "vortex" && a && !b)) await enterHazard(actor, tpl);
  }
}

/** Pokémon surgiu (troca): armadilhas sob ele; Screen Cleaner desfaz barreiras a 18 m. */
async function onTokenCreated(td) {
  const actor = td.actor;
  if (!actor || actor.type !== "pokemon" || !game.combat?.started) return;
  const c = tokenCenter(td);
  for (const tpl of fieldTemplates("hazard")) if (insideTemplate(tpl, c)) await enterHazard(actor, tpl);
  if (abilityKeys(actor).has("screen-cleaner")) {
    const near = fieldTemplates("barrier").filter(t => metersBetween({ x: t.x, y: t.y }, c) <= 18);
    if (near.length) {
      await canvas.scene.deleteEmbeddedDocuments("MeasuredTemplate", near.map(t => t.id));
      await say(actor, `<p>${T("PMP.FieldFx.screenCleaner", { name: esc(actor.name), ability: esc(abilityName(actor, "screen-cleaner")) })}</p>`);
    }
  }
}

/** Rapid Spin, Mortal Spin, Defog, Tidy Up. */
async function clearFieldMove(user, item) {
  const spec = HAZARD_CLEARERS[moveId(item)];
  const td = tokenOf(user);
  if (!spec || !td) return;
  const c = tokenCenter(td);
  const reach = tpl => spec.radius
    ? metersBetween({ x: tpl.x, y: tpl.y }, c) - templateRadiusM(tpl) <= spec.radius
    : insideTemplate(tpl, c);
  const kinds = new Set(["hazard", ...(spec.radius === 0 ? ["vortex"] : []), ...(spec.barriers ? ["barrier", "vortex"] : [])]);
  const gone = fieldTemplates().filter(t => kinds.has(t.getFlag(SYSTEM_ID, "field").kind) && reach(t));
  const names = [...new Set(gone.map(t => t.getFlag(SYSTEM_ID, "field").name ?? t.getFlag(SYSTEM_ID, "field").id))];
  if (gone.length) await deleteTemplates(gone);
  // Liberta o usuário de agarrões e do Leech Seed.
  if (spec.free) {
    const { releaseGrapples } = await import("./trapping.mjs");
    await releaseGrapples(user);
    if (flag(user, "leechSeed")) await call(user, "unsetFlag", SYSTEM_ID, "leechSeed");
  }
  // Defog: desfaz os terrenos.
  if (spec.terrain) await gmRun("battlefield", { clear: "terrain", source: item.name });
  // Tidy Up: dissipa os Substitutes a até 15 m.
  if (spec.substitute) {
    for (const t of canvas.scene.tokens) {
      const a = t.actor;
      if (a?.type === "pokemon" && flag(a, "substitute") && metersBetween(tokenCenter(t), c) <= spec.radius) {
        await call(a, "unsetFlag", SYSTEM_ID, "substitute");
        names.push(T("PMP.FieldFx.substituteOf", { name: a.name }));
      }
    }
  }
  if (names.length) await say(user, `<p>${T("PMP.FieldFx.cleared", { move: esc(item.name), list: esc(names.join(", ")) })}</p>`);
}

/* -------------------------------------------- */
/*  Moves limitadores                           */
/* -------------------------------------------- */

const isDamaging = item => Object.keys(item?.system?.damage?.tiers ?? {}).length > 0 || isFixedDamage(moveId(item));

/** Taunt, Encore, Disable, Torment impedem este Move? Retorna o motivo (texto) ou null. */
export function limitsBlock(actor, item) {
  if (!fieldEffectsEnabled() || actor?.type !== "pokemon") return null;
  const limits = flag(actor, "limits") ?? {};
  const why = limitBlocks(limits, { id: moveId(item), damaging: isDamaging(item), last: flag(actor, "lastMove")?.id ?? "" });
  return why ? (limits[why]?.name ?? why) : null;
}

/** Depois de usar: último Move (Disable/Torment) e o Move preso do Encore. */
export async function recordLastMove(actor, item) {
  if (actor?.type !== "pokemon" || !actor.isOwner) return;
  const id = moveId(item);
  await actor.setFlag(SYSTEM_ID, "lastMove", { id, name: item.name, combat: game.combat?.id ?? null });
  const limits = flag(actor, "limits");
  if (limits?.encore && !limits.encore.move) await actor.setFlag(SYSTEM_ID, "limits", { ...limits, encore: { ...limits.encore, move: id, moveName: item.name } });
}

async function applyLimit(user, item, target) {
  const id = moveId(item);
  const spec = LIMIT_MOVES[id];
  if (!spec || !alive(target)) return null;
  const limits = { ...(flag(target, "limits") ?? {}) };
  const entry = { name: item.name, left: spec.turns };
  if (id === "disable") {
    const last = flag(target, "lastMove");
    if (!last?.id || last.id === "struggle") return say(user, `<p class="pmp-fail">${T("PMP.FieldFx.disableNoMove", { name: esc(target.name) })}</p>`);
    entry.move = last.id;
    entry.name = `${item.name} (${last.name})`;
  }
  if (id === "encore") {
    entry.move = null;
    // A contagem começa quando o próximo Move é usado; se já usou um, ele é o repetido.
  }
  limits[id] = entry;
  await call(target, "setFlag", SYSTEM_ID, "limits", limits);
  return say(target, `<p>${T(`PMP.FieldFx.limit.${id}`, { name: esc(target.name), move: esc(entry.name) })}</p>`);
}

/** Fim do turno do alvo: contagens das limitações. */
async function limitsEndOfTurn(actor) {
  const limits = flag(actor, "limits");
  if (!limits) return;
  const next = {};
  const ended = [];
  for (const [k, v] of Object.entries(limits)) {
    if (v.left === null || v.left === undefined) { next[k] = v; continue; }
    // Encore conta a partir do turno em que o Move é repetido.
    if (k === "encore" && !v.move) { next[k] = v; continue; }
    const left = v.left - 1;
    if (left > 0) next[k] = { ...v, left };
    else ended.push(v.name);
  }
  if (!ended.length) return;
  await actor.setFlag(SYSTEM_ID, "limits", next);
  await say(actor, `<p class="hint">${T("PMP.FieldFx.limitEnded", { name: esc(actor.name), list: esc(ended.join(", ")) })}</p>`);
}

/** Heal Block / Substitute: pode recuperar PV? */
export function healingBlocked(actor) {
  if (!fieldEffectsEnabled() || actor?.type !== "pokemon") return null;
  if (healBlocked(flag(actor, "limits"))) return flag(actor, "limits")["heal-block"].name;
  if (flag(actor, "substitute")) return T("PMP.FieldFx.substitute");
  return null;
}

/* -------------------------------------------- */
/*  Substitute e Shed Tail                      */
/* -------------------------------------------- */

async function makeSubstitute(user, item) {
  const hp = user.system.attributes.hp;
  const id = moveId(item);
  if (id === "shed-tail") {
    const cost = Math.ceil(hp.max / 2);
    if (flag(user, "substitute") || hp.value <= cost) return say(user, `<p class="pmp-fail">${T("PMP.FieldFx.substituteFails", { name: esc(user.name) })}</p>`);
    await call(user, "update", { "system.attributes.hp.value": hp.value - cost });
    const trainer = user.system.trainerActor;
    if (trainer) await call(trainer, "setFlag", SYSTEM_ID, "batonPass", { stages: {}, confused: false, substitute: Math.floor(hp.max / 4), combat: game.combat?.id ?? null, from: user.name });
    return say(user, `<p>${T("PMP.FieldFx.shedTail", { name: esc(user.name), cost, n: Math.floor(hp.max / 4) })}</p>`);
  }
  const cost = substituteCost({ hp: hp.value, max: hp.max, active: !!flag(user, "substitute") });
  if (!cost) return say(user, `<p class="pmp-fail">${T("PMP.FieldFx.substituteFails", { name: esc(user.name) })}</p>`);
  await call(user, "update", { "system.attributes.hp.value": hp.value - cost });
  await call(user, "setFlag", SYSTEM_ID, "substitute", { hp: cost });
  return say(user, `<p><i class="fa-solid fa-user-shield"></i> ${T("PMP.FieldFx.substituteUp", { name: esc(user.name), n: cost })}</p>`);
}

/**
 * Dano de Move contra quem tem Substitute: o escudo absorve tudo (o excedente some).
 * Chamado em _applyPokemonDamage. Retorna o dano que passa (0 se absorveu).
 */
export async function substituteTakes(actor, amount, { moveName = "", attackerKeys = [], ignores = false } = {}) {
  const sub = flag(actor, "substitute");
  if (!sub || !fieldEffectsEnabled() || amount <= 0) return amount;
  const bypass = bypassesSubstitute({ sound: SOUND_MOVES.has(String(moveName).toLowerCase()), infiltrator: new Set(attackerKeys).has("infiltrator"), ignores });
  if (bypass) return amount;
  const { left, broken } = substituteAbsorb(sub.hp, amount);
  if (broken) await actor.unsetFlag(SYSTEM_ID, "substitute");
  else await actor.setFlag(SYSTEM_ID, "substitute", { hp: left });
  await say(actor, `<p>${T(broken ? "PMP.FieldFx.substituteBroke" : "PMP.FieldFx.substituteHit", { name: esc(actor.name), n: Math.min(amount, sub.hp), left })}</p>`);
  return 0;
}

/** O escudo impede condições e reduções de estágio vindas de outros (Infiltrator atravessa). */
export function substituteShields(actor, source) {
  if (!fieldEffectsEnabled() || !flag(actor, "substitute") || !source) return false;
  const src = typeof source === "string" ? fromUuidSync(source) : source;
  if (!src || src.uuid === actor.uuid) return false;
  return !abilityKeys(src).has("infiltrator");
}

/* -------------------------------------------- */
/*  Leech Seed, Nightmare, Curse                */
/* -------------------------------------------- */

async function seed(user, item, target) {
  if ((target.system.typeList ?? []).includes("grass")) {
    return say(user, `<p class="hint">${T("PMP.FieldFx.leechImmune", { name: esc(target.name) })}</p>`);
  }
  // Só uma criatura semeada por vez por usuário.
  for (const t of canvas?.scene?.tokens ?? []) {
    const a = t.actor;
    if (a && a.uuid !== target.uuid && flag(a, "leechSeed")?.by === user.uuid) await call(a, "unsetFlag", SYSTEM_ID, "leechSeed");
  }
  await call(target, "setFlag", SYSTEM_ID, "leechSeed", { by: user.uuid, trainer: user.system.trainerActor?.uuid ?? null, name: item.name });
  return say(user, `<p><i class="fa-solid fa-seedling"></i> ${T("PMP.FieldFx.seeded", { name: esc(target.name) })}</p>`);
}

/** Quem recebe a cura do Leech Seed: o usuário em batalha, senão outro Pokémon ativo do Treinador. */
function seedReceiver(f) {
  const user = fromUuidSync(f.by);
  if (user && alive(user) && tokenOf(user)) return user;
  const trainer = f.trainer ? fromUuidSync(f.trainer) : null;
  if (!trainer) return null;
  for (const t of canvas?.scene?.tokens ?? []) {
    const a = t.actor;
    if (a?.type === "pokemon" && alive(a) && a.system.trainerActor?.uuid === trainer.uuid) return a;
  }
  return null;
}

async function nightmare(user, item, target) {
  if (!target.statuses?.has("asleep")) return say(user, `<p class="pmp-fail">${T("PMP.FieldFx.nightmareAwake", { name: esc(target.name) })}</p>`);
  await call(target, "setFlag", SYSTEM_ID, "nightmare", { name: item.name });
  return say(target, `<p>${T("PMP.FieldFx.nightmare", { name: esc(target.name) })}</p>`);
}

const isGhost = a => (a?.system?.typeList ?? []).includes("ghost");

async function curse(user, item, target) {
  const cost = curseCost({ userLevel: user.system.details.level, targetLevel: target.system.details.level });
  if (cost === null) return say(user, `<p class="pmp-fail">${T("PMP.FieldFx.curseFails", { name: esc(target.name) })}</p>`);
  await call(target, "setFlag", SYSTEM_ID, "cursed", { name: item.name, by: user.uuid });
  await say(user, `<p>${T("PMP.FieldFx.cursed", { name: esc(user.name), target: esc(target.name), n: cost })}</p>`);
  await call(user, "applyDamage", cost, { typeless: true });
}

/** Curse de quem é Fantasma não aplica os estágios (Ataque/Defesa/Velocidade). */
export const curseAsGhost = (actor, item) => moveId(item) === "curse" && isGhost(actor);

/** Fim do turno: Leech Seed, Nightmare, Curse, limitações, redemoinho sob o Pokémon. */
export async function fieldEffectsEndOfTurn(actor) {
  if (!fieldEffectsEnabled() || actor?.type !== "pokemon" || !alive(actor)) return;
  const magicGuard = abilityKeys(actor).has("magic-guard");
  const level = actor.system.details.level;
  // Redemoinhos ativos sob o Pokémon.
  const td = tokenOf(actor);
  if (td) {
    const c = tokenCenter(td);
    for (const tpl of fieldTemplates("vortex")) if (insideTemplate(tpl, c)) await enterHazard(actor, tpl);
  }
  const ls = flag(actor, "leechSeed");
  if (ls && !magicGuard && alive(actor)) {
    const dmg = Math.min(leechSeedDamage({ level, types: actor.system.typeList ?? [] }), actor.system.attributes.hp.value + (actor.system.attributes.hp.temp ?? 0));
    if (dmg > 0) {
      await actor.applyDamage(dmg, { typeless: true });
      const to = seedReceiver(ls);
      let line = T("PMP.FieldFx.leechDamage", { name: esc(actor.name), n: dmg });
      if (to) {
        if (abilityKeys(actor).has("liquid-ooze")) {
          await to.applyDamage(dmg, { typeless: true });
          line += ` ${T("PMP.FieldFx.leechOoze", { name: esc(to.name), n: dmg, ability: esc(abilityName(actor, "liquid-ooze")) })}`;
        } else if (!healingBlocked(to)) {
          await to.applyDamage(-dmg);
          line += ` ${T("PMP.FieldFx.leechHeal", { name: esc(to.name), n: dmg })}`;
        }
      }
      await say(actor, `<p><i class="fa-solid fa-seedling"></i> ${line}</p>`);
    }
  }
  const nm = flag(actor, "nightmare");
  if (nm) {
    if (!actor.statuses.has("asleep")) await actor.unsetFlag(SYSTEM_ID, "nightmare");
    else if (!magicGuard && alive(actor)) {
      const dmg = levelDamage(level);
      await actor.applyDamage(dmg, { typeless: true });
      await say(actor, `<p>${T("PMP.FieldFx.nightmareDamage", { name: esc(actor.name), n: dmg })}</p>`);
    }
  }
  if (flag(actor, "cursed") && !magicGuard && alive(actor)) {
    const dmg = levelDamage(level);
    await actor.applyDamage(dmg, { typeless: true });
    await say(actor, `<p>${T("PMP.FieldFx.curseDamage", { name: esc(actor.name), n: dmg })}</p>`);
  }
  await limitsEndOfTurn(actor);
}

/** Nova rodada (Mestre): barreiras e redemoinhos vencidos somem. */
export async function fieldEffectsNewRound(combat) {
  if (!canvas?.scene) return;
  const old = fieldTemplates().filter(t => {
    const f = t.getFlag(SYSTEM_ID, "field");
    return f.until && (f.combat === combat.id || !f.combat) && combat.round > f.until;
  });
  if (!old.length) return;
  await canvas.scene.deleteEmbeddedDocuments("MeasuredTemplate", old.map(t => t.id));
  const names = [...new Set(old.map(t => t.getFlag(SYSTEM_ID, "field").name))];
  await ChatMessage.implementation.create({ content: `<p class="hint">${T("PMP.FieldFx.expired", { list: esc(names.join(", ")) })}</p>` });
}

/** Fim do combate (Mestre): barreiras, armadilhas e redemoinhos saem da cena. */
export async function fieldEffectsCombatEnd() {
  const all = fieldTemplates();
  if (all.length) await canvas.scene.deleteEmbeddedDocuments("MeasuredTemplate", all.map(t => t.id));
}

/* -------------------------------------------- */
/*  Pontos de entrada do fluxo do Move          */
/* -------------------------------------------- */

/** Ao usar: barreiras, Substitute/Shed Tail, limpeza de campo. */
export async function fieldEffectsOnUse(user, item) {
  if (!fieldEffectsEnabled() || !game.combat?.started) return;
  const id = moveId(item);
  if (BARRIERS[id]) await createBarrier(user, item);
  if (id === "substitute" || id === "shed-tail") await makeSubstitute(user, item);
  if (HAZARD_CLEARERS[id]) await clearFieldMove(user, item);
}

/** Alvos que falharam no teste: Taunt, Encore, Disable, Torment, Heal Block, Leech Seed, Nightmare, Curse (Fantasma). */
export async function fieldEffectsOnSaveFail(user, item, targets) {
  if (!fieldEffectsEnabled() || !game.combat?.started) return;
  const id = moveId(item);
  for (const t of targets) {
    if (!t || t.type !== "pokemon") continue;
    if (LIMIT_MOVES[id]) await applyLimit(user, item, t);
    else if (id === "leech-seed") await seed(user, item, t);
    else if (id === "nightmare") await nightmare(user, item, t);
    else if (id === "curse" && isGhost(user)) await curse(user, item, t);
  }
}

/** Ataque acertou: quebrar barreiras, áreas criadas no acerto. */
export async function fieldEffectsOnHit(user, item, hitTargets) {
  if (!fieldEffectsEnabled() || !game.combat?.started) return;
  await breakBarriers(user, item, hitTargets);
  await areasOnHit(user, item, hitTargets);
}

/* -------------------------------------------- */
/*  Registro                                    */
/* -------------------------------------------- */

export function onRenderFieldFxMessage(message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  root?.querySelectorAll("[data-pmp-fieldfx]").forEach(btn => btn.addEventListener("click", async ev => {
    ev.preventDefault();
    if (btn.dataset.pmpFieldfx === "expand") await toggleExpand(btn.dataset.by, btn.dataset.id);
  }));
}

export function registerFieldEffects() {
  registerGMHandler("fieldDelete", async ({ sceneId, ids }) => {
    const scene = game.scenes.get(sceneId);
    if (scene) await scene.deleteEmbeddedDocuments("MeasuredTemplate", ids.filter(id => scene.templates.get(id)?.getFlag(SYSTEM_ID, "field")));
  });
  registerGMHandler("fieldUpdate", async ({ sceneId, id, upd }, userId) => {
    const tpl = game.scenes.get(sceneId)?.templates.get(id);
    if (!tpl) return;
    // Só as marcas do sistema.
    const safe = Object.fromEntries(Object.entries(upd).filter(([k]) => k.startsWith(`flags.${SYSTEM_ID}.field`)));
    if (Object.keys(safe).length) await tpl.update(safe);
  });
  Hooks.on("preUpdateToken", (td, changes, options) => {
    if ("x" in changes || "y" in changes) options.pmpFrom = { x: td.x, y: td.y };
  });
  Hooks.on("updateToken", async (td, changes, options) => {
    if (!game.users.activeGM?.isSelf || !options?.pmpFrom || !fieldEffectsEnabled()) return;
    if (!("x" in changes || "y" in changes) || td.parent !== canvas?.scene) return;
    await onTokenMoved(td, options.pmpFrom);
  });
  Hooks.on("createToken", async td => {
    if (!game.users.activeGM?.isSelf || !fieldEffectsEnabled() || td.parent !== canvas?.scene) return;
    await onTokenCreated(td);
  });
}
