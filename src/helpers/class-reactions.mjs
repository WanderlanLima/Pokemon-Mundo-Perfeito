/**
 * Reações das Habilidades de Classe nos cards do chat (botões para o dono do Treinador):
 * Mestre de Batalha (+1d6 no ataque/dano), Apoiador (+1d6 em resistência/perícia), Sabotagem e
 * Aumente Suas Defesas (fazer o ataque errar / passar no teste), Não Dessa Vez (CD +até 5),
 * Evasão Sinistra (um nível de resistência), Especialista em Aprendizado (orientar), dado do Tutor Mestre.
 */
import { SYSTEM_ID } from "../config.mjs";
import { renderTemplate, messageOptions } from "./compat.mjs";
import { resolveDamage } from "../rules/damage.mjs";
import { effectivenessLabel } from "../rules/types.mjs";
import { missCost, passCost, failCost, stepResistance } from "../rules/trainer-classes.mjs";
import { pool, spend } from "./class-actions.mjs";
import { ownerCall } from "./socket.mjs";
import { spendAction } from "./actions.mjs";
import { trainerD20Reactions, trainerAttackReactions, trainerSaveReactions, trainerDamageReactions } from "./trainer-reactions.mjs";
import { enabled as trainerOptionsOn } from "./trainer-options.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const tpl = path => `systems/${SYSTEM_ID}/templates/${path}`;
const enabled = () => game.settings.get(SYSTEM_ID, "autoClassEffects");

function sync(uuid) {
  try { return uuid ? fromUuidSync(uuid, { strict: false }) : null; } catch { return null; }
}
/** Treinador de um Pokémon (ou o próprio, se for Treinador). */
function trainerOf(actor) {
  if (!actor) return null;
  return actor.type === "pokemon" ? actor.system.trainerActor : actor;
}
/** O usuário controla o Treinador e a reação está disponível com pontos suficientes. */
function available(actor, key, cost = null) {
  const trainer = trainerOf(actor);
  if (!trainer?.isOwner) return null;
  const p = pool(trainer, key);
  if (!p) return null;
  const need = cost ?? p.cost ?? 1;
  return p.value >= need ? { ...p, need, trainer } : null;
}

/** Sabotagem, Evasão Sinistra e Aumente Suas Defesas são "como reação": gastam a reação compartilhada (só aviso). */
async function spendReaction(p) {
  if (p?.trainer && game.combat?.started) await spendAction(p.trainer, "reaction");
}

async function d6() {
  const r = new foundry.dice.Roll("1d6");
  await r.evaluate();
  return r;
}

/* -------------------------------------------- */
/*  Botões                                      */
/* -------------------------------------------- */

/** Monta os botões de reação no card (hook renderChatMessageHTML). */
export function addReactionButtons(message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || (!enabled() && !trainerOptionsOn())) return;
  const buttons = reactionList(message);
  if (!buttons.length) return;
  const bar = document.createElement("div");
  bar.className = "pmp-reactions";
  for (const b of buttons) {
    const el = document.createElement("button");
    el.type = "button";
    el.innerHTML = `<i class="fa-solid ${b.icon}"></i> ${esc(b.label)}`;
    if (b.tooltip) el.dataset.tooltip = b.tooltip;
    el.addEventListener("click", async ev => {
      ev.preventDefault();
      el.disabled = true;
      try { await b.run(); } finally { el.disabled = false; }
    });
    bar.append(el);
  }
  (root.querySelector(".message-content") ?? root).append(bar);
}

function reactionList(message) {
  const move = message.getFlag(SYSTEM_ID, "move");
  const cls = fn => (enabled() ? fn() : []);
  // Opções do Treinador (Sortudo, Treinador Mestre, reduções…): rules/trainer-options.mjs.
  const api = { repostAttack, repostDamage };
  if (move?.damage) return [...cls(() => damageReactions(message, move)), ...trainerDamageReactions(message, move, api)];
  if (move?.saves) return [...cls(() => saveReactions(message, move)), ...trainerSaveReactions(message, move)];
  if (move?.attack) return [...cls(() => attackReactions(message, move)), ...trainerAttackReactions(message, move, api)];
  const roll = message.getFlag(SYSTEM_ID, "roll");
  if (roll && ["save", "skill", "ability"].includes(roll.type)) return [...cls(() => d20Reactions(message, roll)), ...trainerD20Reactions(message, roll)];
  return [];
}

const label = (key, data) => T(`PMP.React.${key}`, data);

function attackReactions(message, move) {
  const out = [];
  const attacker = sync(move.actorUuid);
  const atk = move.attack;
  const battle = attacker?.type === "pokemon" && available(attacker, "battleDie");
  if (battle) out.push({ icon: "fa-dice-six", label: label("battleDie", { left: battle.value }), run: () => battleDieAttack(message, battle) });
  for (const row of atk.rows ?? []) {
    if (!row.hit) continue;
    const target = sync(row.uuid);
    if (target?.type !== "pokemon") continue;
    const cost = missCost({ total: row.total ?? atk.total, ac: row.ac, natural: atk.natural });
    if (cost === null) continue;
    const sab = available(target, "sabotage", cost);
    if (sab) out.push({ icon: "fa-mask", label: label("sabotage", { name: row.name, cost }), run: () => makeMiss(message, row.uuid, sab, "sabotage") });
    const def = available(target, "raiseDefenses", cost);
    if (def) out.push({ icon: "fa-shield-halved", label: label("raiseDefenses", { name: row.name, cost }), run: () => makeMiss(message, row.uuid, def, "raiseDefenses") });
  }
  return out;
}

function damageReactions(message, move) {
  const out = [];
  const dmg = move.damage;
  const attacker = sync(dmg.attackerUuid ?? move.actorUuid);
  if (!dmg.healing && dmg.base !== undefined) {
    const battle = attacker?.type === "pokemon" && available(attacker, "battleDie");
    if (battle) out.push({ icon: "fa-dice-six", label: label("battleDie", { left: battle.value }), run: () => battleDieDamage(message, battle) });
  }
  if (dmg.healing) return out;
  for (const row of dmg.rows ?? []) {
    const target = sync(row.uuid);
    if (target?.type !== "pokemon") continue;
    const ev = row.args && row.mult > 0 && available(target, "sinisterEvasion");
    if (ev) out.push({ icon: "fa-ghost", label: label("sinisterEvasion", { name: row.name, cost: ev.need }), run: () => sinisterEvasion(message, row.uuid, ev) });
    const lesson = available(target, "lesson");
    if (lesson) out.push({ icon: "fa-graduation-cap", label: label("lesson", { name: row.name }), run: () => teachLesson(message, row.uuid, lesson) });
  }
  return out;
}

function saveReactions(message, move) {
  const out = [];
  const saves = move.saves;
  const attacker = sync(move.actorUuid);
  for (const row of saves.rows ?? []) {
    const target = sync(row.uuid);
    if (!target) continue;
    if (!row.success) {
      const sup = target.type === "pokemon" && available(target, "supportDie");
      if (sup) out.push({ icon: "fa-dice-six", label: label("supportDie", { name: row.name, left: sup.value }), run: () => addToSave(message, row.uuid, { pool: sup, key: "supportDie" }) });
      const die = target.isOwner && target.getFlag(SYSTEM_ID, "bonusDie");
      if (die) out.push({ icon: "fa-dice-six", label: label("bonusDie", { name: row.name, die }), run: () => addToSave(message, row.uuid, { bonusDie: die, actor: target }) });
      const cost = target.type === "pokemon" ? passCost({ total: row.total, dc: saves.dc, natural: row.natural }) : null;
      const def = cost !== null && available(target, "raiseDefenses", cost);
      if (def) out.push({ icon: "fa-shield-halved", label: label("raiseDefensesSave", { name: row.name, cost }), run: () => passSave(message, row.uuid, def) });
    } else if (attacker?.type === "pokemon") {
      const cost = failCost({ total: row.total, dc: saves.dc, natural: row.natural });
      const ntt = cost !== null && available(attacker, "notThisTime", cost);
      if (ntt) out.push({ icon: "fa-hand", label: label("notThisTime", { name: row.name, cost }), run: () => failSave(message, row.uuid, ntt) });
    }
  }
  return out;
}

function d20Reactions(message, roll) {
  const out = [];
  const actor = ChatMessage.implementation.getSpeakerActor?.(message.speaker);
  if (actor?.type !== "pokemon" || roll.type === "ability") return out;
  const sup = available(actor, "supportDie");
  if (sup) out.push({ icon: "fa-dice-six", label: label("supportDieRoll", { left: sup.value }), run: () => addToRoll(message, { pool: sup }) });
  const die = actor.isOwner && actor.getFlag(SYSTEM_ID, "bonusDie");
  if (die) out.push({ icon: "fa-dice-six", label: label("bonusDieRoll", { die }), run: () => addToRoll(message, { bonusDie: die, actor }) });
  return out;
}

/* -------------------------------------------- */
/*  Ataque                                      */
/* -------------------------------------------- */

/** Novo card de ataque com as linhas recalculadas (o botão de dano usa este). */
async function repostAttack(message, attack, note) {
  const move = message.getFlag(SYSTEM_ID, "move");
  const item = sync(move.itemUuid);
  const actor = sync(move.actorUuid);
  const content = await renderTemplate(tpl("chat/move-attack.hbs"), {
    item: item ?? { name: "" }, roll: attack.total, natural: attack.natural, crit: attack.crit, fumble: attack.fumble,
    rows: attack.rows, ctx: move.ctx ?? {}, note
  });
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content,
    flags: { [SYSTEM_ID]: { move: { ...move, attack } } }
  }, messageOptions());
}

/** Mestre de Batalha: +1d6 no ataque depois de rolar. */
async function battleDieAttack(message, p) {
  if (!(await spend(p.item, 1))) return;
  const move = message.getFlag(SYSTEM_ID, "move");
  const atk = foundry.utils.deepClone(move.attack);
  const r = await d6();
  atk.total += r.total;
  for (const row of atk.rows) {
    row.total = (row.total ?? move.attack.total) + r.total;
    row.hit = !atk.fumble && ((row.crit ?? atk.crit) || row.total >= row.ac);
  }
  await repostAttack(message, atk, T("PMP.React.battleDieNote", { trainer: esc(p.trainer.name), roll: r.total }));
}

/** Sabotagem / Aumente Suas Defesas: gasta pontos e o ataque erra esse alvo. */
async function makeMiss(message, uuid, p, key) {
  const move = message.getFlag(SYSTEM_ID, "move");
  const atk = foundry.utils.deepClone(move.attack);
  const row = atk.rows.find(r => r.uuid === uuid);
  if (!row?.hit) return;
  if (!(await spend(p.item, p.need))) return;
  await spendReaction(p);
  row.hit = false;
  row.crit = false;
  if (key === "raiseDefenses") row.ac += p.need;
  await repostAttack(message, atk, T(`PMP.React.${key}Note`, { trainer: esc(p.trainer.name), name: esc(row.name), cost: p.need }));
}

/* -------------------------------------------- */
/*  Dano                                        */
/* -------------------------------------------- */

/** Recalcula uma linha de dano com novo total e/ou efetividade. */
function recompute(row, { extra = 0, mult = null } = {}) {
  const args = { ...row.args, total: row.args.total + extra };
  if (mult !== null) args.effectiveness = mult;
  const res = resolveDamage(args);
  const m = mult ?? row.mult;
  return { ...row, args, damage: res.damage, steps: res.steps, half: Math.floor(res.damage / 2), mult: m, multLabel: T(effectivenessLabel(m)) };
}

/** Novo card de dano; se o dano já tinha sido aplicado sozinho, aplica só a diferença. */
async function repostDamage(message, rows, { extra = 0, note = "" } = {}) {
  const move = message.getFlag(SYSTEM_ID, "move");
  const dmg = move.damage;
  const item = sync(move.itemUuid);
  const actor = sync(move.actorUuid);
  const total = (dmg.base ?? 0) + extra;
  const content = await renderTemplate(tpl("chat/move-damage.hbs"), {
    item: item ?? { name: "" }, total, formula: `${dmg.formula ?? ""}${extra ? ` + ${extra}` : ""}`, rows, healing: dmg.healing,
    crit: dmg.crit, stab: dmg.stab, halvings: dmg.halvings, typeColor: CONFIG.PMP.types[dmg.moveType]?.color, note
  });
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content,
    flags: { [SYSTEM_ID]: { move: { ...move, damage: { ...dmg, base: total, rows, formula: `${dmg.formula ?? ""}${extra ? ` + ${extra}` : ""}` } } } }
  }, messageOptions());
  if (!dmg.applied) return;
  for (const row of rows) {
    const old = dmg.rows.find(r => r.uuid === row.uuid);
    const diff = row.damage - (old?.damage ?? 0);
    if (!diff) continue;
    const target = await fromUuid(row.uuid);
    if (!target) continue;
    if (diff > 0) await ownerCall(target, "applyDamage", diff, { critical: dmg.crit, moveType: dmg.moveType });
    else {
      const hp = target.system.attributes.hp;
      await ownerCall(target, "update", { "system.attributes.hp.value": Math.min(hp.max, hp.value - diff) });
    }
  }
}

/** Mestre de Batalha: +1d6 no dano depois de rolar. */
async function battleDieDamage(message, p) {
  if (!(await spend(p.item, 1))) return;
  const dmg = message.getFlag(SYSTEM_ID, "move").damage;
  const r = await d6();
  const rows = dmg.rows.map(row => (row.args ? recompute(row, { extra: r.total }) : row));
  await repostDamage(message, rows, { extra: r.total, note: T("PMP.React.battleDieNote", { trainer: esc(p.trainer.name), roll: r.total }) });
}

/** Evasão Sinistra (Capanga 9): um nível de resistência contra o Move. */
async function sinisterEvasion(message, uuid, p) {
  const dmg = message.getFlag(SYSTEM_ID, "move").damage;
  const row = dmg.rows.find(r => r.uuid === uuid);
  if (!row?.args) return;
  if (!(await spend(p.item, p.need))) return;
  await spendReaction(p);
  const rows = dmg.rows.map(r => (r.uuid === uuid ? recompute(r, { mult: stepResistance(r.mult) }) : r));
  await repostDamage(message, rows, { note: T("PMP.React.sinisterEvasionNote", { trainer: esc(p.trainer.name), name: esc(row.name) }) });
}

/** Especialista em Aprendizado (Pesquisador 9): vantagem no próximo teste / desvantagem no próximo ataque do mesmo Move. */
async function teachLesson(message, uuid, p) {
  const move = message.getFlag(SYSTEM_ID, "move");
  const target = await fromUuid(uuid);
  const item = sync(move.itemUuid);
  if (!target || !item) return;
  if (!(await spend(p.item, 1))) return;
  const kind = move.attack ? "attack" : "save";
  const lessons = (target.getFlag(SYSTEM_ID, "lessons") ?? []).filter(l => !(l.move === item.name && l.attacker === move.actorUuid));
  await ownerCall(target, "setFlag", SYSTEM_ID, "lessons", [...lessons, { move: item.name, attacker: move.actorUuid, kind }]);
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: p.trainer }),
    content: `<div class="pmp-chat-card"><p>${T(kind === "attack" ? "PMP.React.lessonAttack" : "PMP.React.lessonSave", { name: esc(target.name), move: esc(item.name) })}</p></div>`
  });
}

/* -------------------------------------------- */
/*  Testes de resistência                       */
/* -------------------------------------------- */

async function sayLine(actor, html) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content: `<div class="pmp-chat-card">${html}</div>`
  }, messageOptions());
}

/** Apoiador / dado do Tutor Mestre num teste do card de resistências. */
async function addToSave(message, uuid, { pool: p = null, bonusDie = null, actor = null }) {
  const saves = message.getFlag(SYSTEM_ID, "move").saves;
  const row = saves.rows.find(r => r.uuid === uuid);
  if (!row) return;
  if (p && !(await spend(p.item, 1))) return;
  const r = new foundry.dice.Roll(bonusDie ?? "1d6");
  await r.evaluate();
  if (bonusDie && actor) await actor.unsetFlag(SYSTEM_ID, "bonusDie");
  const total = row.total + r.total;
  const success = row.natural !== 1 && total >= saves.dc;
  await r.toMessage({
    speaker: ChatMessage.implementation.getSpeaker({ actor: p?.trainer ?? actor }),
    flavor: `<div class="pmp-roll-flavor"><strong>${esc(p?.item.name ?? T("PMP.React.tutorDie"))}</strong></div>
      <p class="${success ? "pmp-capture-success" : "pmp-fail"}">${T("PMP.React.saveNow", { name: esc(row.name), total, dc: saves.dc })} ${T(success ? "PMP.Move.saved" : "PMP.Move.failed")}</p>`
  }, messageOptions());
}

/** Aumente Suas Defesas (Tático 9): soma pontos ao teste para passar. */
async function passSave(message, uuid, p) {
  const saves = message.getFlag(SYSTEM_ID, "move").saves;
  const row = saves.rows.find(r => r.uuid === uuid);
  if (!row || !(await spend(p.item, p.need))) return;
  await spendReaction(p);
  await sayLine(p.trainer, `<p class="pmp-capture-success">${T("PMP.React.raiseDefensesSaveNote", { trainer: esc(p.trainer.name), name: esc(row.name), cost: p.need, total: row.total + p.need })}</p>`);
}

/** Não Dessa Vez (Tático 15): aumenta a CD para o alvo falhar. */
async function failSave(message, uuid, p) {
  const saves = message.getFlag(SYSTEM_ID, "move").saves;
  const row = saves.rows.find(r => r.uuid === uuid);
  if (!row || !(await spend(p.item, p.need))) return;
  await sayLine(p.trainer, `<p class="pmp-fail">${T("PMP.React.notThisTimeNote", { trainer: esc(p.trainer.name), name: esc(row.name), dc: saves.dc + p.need })}</p>`);
}

/** Apoiador / dado do Tutor Mestre numa rolagem avulsa do Pokémon. */
async function addToRoll(message, { pool: p = null, bonusDie = null, actor = null }) {
  if (p && !(await spend(p.item, 1))) return;
  const r = new foundry.dice.Roll(bonusDie ?? "1d6");
  await r.evaluate();
  if (bonusDie && actor) await actor.unsetFlag(SYSTEM_ID, "bonusDie");
  const before = message.rolls?.[0]?.total ?? 0;
  await r.toMessage({
    speaker: message.speaker,
    flavor: `<div class="pmp-roll-flavor"><strong>${esc(p?.item.name ?? T("PMP.React.tutorDie"))}</strong>: ${T("PMP.React.newTotal", { total: before + r.total })}</div>`
  }, messageOptions());
}
