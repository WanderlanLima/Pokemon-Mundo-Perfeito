/**
 * Habilidades de Classe dentro do fluxo dos Moves (move-workflow.mjs):
 * Analista e Preparação Estratégica (alvos marcados), Especialista em Aprendizado (lições),
 * Encrenca em Dobro (1 natural), Vantagem Sombria, Golpe Direcionado, Dano Dobrado,
 * Pontos Táticos na cura, Move aprimorado (Tutor Mestre) e Ataques Disciplinados.
 */
import { SYSTEM_ID } from "../config.mjs";
import { pool, spend, feature } from "./class-actions.mjs";
import { ownerCall } from "./socket.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const enabled = () => game.settings.get(SYSTEM_ID, "autoClassEffects");

const trainerOf = a => (a?.type === "pokemon" ? a.system.trainerActor : a) ?? null;
const listFlag = (trainer, key) => (trainer?.getFlag(SYSTEM_ID, key) ?? []);

/** O alvo foi estudado (Preparação Estratégica) pelo Treinador do atacante: ele mesmo ou o Treinador dele. */
function studied(attacker, target) {
  const list = listFlag(trainerOf(attacker), "studied");
  if (!list.length) return false;
  const targetTrainer = target?.type === "pokemon" ? target.system.trainerActor : null;
  return list.includes(target.uuid) || (!!targetTrainer && list.includes(targetTrainer.uuid));
}

/** O atacante foi analisado (Analista) pelo Treinador do alvo. */
function analyzed(attacker, target) {
  return listFlag(trainerOf(target), "analyzed").includes(attacker.uuid);
}

/** Ajustes da rolagem de ataque por alvo e no modo (vantagem/desvantagem). */
export function attackMods(attacker, item, targets) {
  const none = { mode: 0, rows: new Map(), lessons: [] };
  if (!enabled() || !attacker) return none;
  const rows = new Map();
  let adv = false;
  let dis = false;
  const lessons = [];
  const now = combatMoment();
  for (const t of targets) {
    rows.set(t.uuid, {
      ac: analyzed(attacker, t) ? 2 : 0,
      bonus: studied(attacker, t) ? 2 : 0,
      crit: studied(attacker, t) ? 2 : 0
    });
    // Especialista em Aprendizado: o próximo ataque deste Move contra o Pokémon orientado tem desvantagem.
    const l = (t.getFlag?.(SYSTEM_ID, "lessons") ?? []).find(x => x.kind === "attack" && x.move === item.name && x.attacker === attacker.uuid);
    if (l) { dis = true; lessons.push({ target: t, lesson: l }); }
  }
  // Encrenca em Dobro: quem tirou 1 natural contra um Pokémon de Capanga é atacado com vantagem.
  if (targets.some(t => isExposed(t, now))) adv = true;
  return { mode: adv && !dis ? 1 : dis && !adv ? -1 : 0, rows, lessons };
}

function combatMoment() {
  const c = game.combat;
  return c?.started ? { combatId: c.id, round: c.round, turn: c.turn } : null;
}
function isExposed(actor, now) {
  const e = actor.getFlag?.(SYSTEM_ID, "exposed");
  return !!e && !!now && e.combatId === now.combatId;
}

/** Remove as lições usadas. */
export async function consumeLessons(lessons) {
  for (const { target, lesson } of lessons) {
    const rest = (target.getFlag(SYSTEM_ID, "lessons") ?? []).filter(x => !(x.move === lesson.move && x.attacker === lesson.attacker && x.kind === lesson.kind));
    await ownerCall(target, "setFlag", SYSTEM_ID, "lessons", rest);
  }
}

/** Encrenca em Dobro (Capanga 5): 1 natural contra Pokémon de Capanga devolve 1 Ponto Sombrio e expõe o atacante. */
export async function onFumble(attacker, targets) {
  if (!enabled()) return;
  const trainers = new Set(targets.map(t => (t.type === "pokemon" ? t.system.trainerActor : null))
    .filter(tr => tr && feature(tr, "encrenca-em-dobro")));
  if (!trainers.size) return;
  for (const tr of trainers) {
    const item = feature(tr, "capanga");
    const max = item?.system.uses?.maxValue ?? item?.system.uses?.value ?? 0;
    if (item && item.system.uses.value < max) await ownerCall(item, "update", { "system.uses.value": item.system.uses.value + 1 });
  }
  const now = combatMoment();
  if (now && attacker.isOwner) await attacker.setFlag(SYSTEM_ID, "exposed", now);
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: attacker }),
    content: `<div class="pmp-chat-card"><p>${T("PMP.React.doubleTrouble", { name: esc(attacker.name) })}</p></div>`
  });
}

/** Ajustes do teste de resistência do alvo contra o Move: bônus (Analista) e vantagem (lição). */
export function saveMods(attacker, item, target) {
  if (!enabled() || !attacker) return { bonus: 0, advantage: false, lesson: null };
  const lesson = (target.getFlag?.(SYSTEM_ID, "lessons") ?? []).find(x => x.kind === "save" && x.move === item.name && x.attacker === attacker.uuid) ?? null;
  return { bonus: analyzed(attacker, target) ? 2 : 0, advantage: !!lesson, lesson };
}

/* -------------------------------------------- */
/*  Dano                                        */
/* -------------------------------------------- */

/** Opções extras da janela de dano conforme o Treinador do atacante. */
export function damageExtras(actor, item, { healing }) {
  const out = { fields: "", enhanced: false };
  if (!enabled() || actor?.type !== "pokemon") return out;
  const trainer = actor.system.trainerActor;
  out.enhanced = !healing && !!item.getFlag(SYSTEM_ID, "enhanced");
  const rows = [];
  if (healing) {
    const tac = pool(trainer, "tacticalHeal");
    if (tac?.value > 0) rows.push(`<div class="form-group"><label>${T("PMP.React.tacticalHeal", { left: tac.value })}</label><input type="number" name="tactical" min="0" max="${tac.value}" value="0"></div>`);
  } else {
    const aim = pool(trainer, "aimedStrike");
    if (aim && aim.value >= aim.cost) rows.push(`<div class="form-group"><label>${T("PMP.React.aimedStrike", { left: aim.value })}</label><input type="checkbox" name="aimed"></div>`);
    const showMe = feature(trainer, "mostre-me-o-que-voce-tem");
    if (showMe && !showMe.getFlag(SYSTEM_ID, "doubleUsed")) rows.push(`<div class="form-group"><label>${T("PMP.React.doubleDamage")}</label><input type="checkbox" name="double"></div>`);
  }
  if (out.enhanced) rows.push(`<p class="hint">${T("PMP.React.enhancedHint")}</p>`);
  out.fields = rows.join("");
  return out;
}

/** Lê e paga as opções escolhidas. */
export async function payDamageExtras(actor, form) {
  const res = { tactical: 0, aimed: false, double: false };
  if (!form || actor?.type !== "pokemon") return res;
  const trainer = actor.system.trainerActor;
  const tactical = Number(form.tactical) || 0;
  if (tactical > 0) {
    const tac = pool(trainer, "tacticalHeal");
    if (tac && await spend(tac.item, tactical)) res.tactical = tactical;
  }
  if (form.aimed) {
    const aim = pool(trainer, "aimedStrike");
    if (aim && await spend(aim.item, aim.cost)) res.aimed = true;
  }
  if (form.double) {
    const showMe = feature(trainer, "mostre-me-o-que-voce-tem");
    if (showMe) {
      await showMe.setFlag(SYSTEM_ID, "doubleUsed", true);
      res.double = true;
    }
  }
  return res;
}

/** Bônus de dano por alvo (Preparação Estratégica: +2). */
export function damageBonusAgainst(attacker, target) {
  return enabled() && studied(attacker, target) ? 2 : 0;
}

/** Ataques Disciplinados (Colecionador 15): o golpe que desmaiaria pode deixar o Pokémon com 1 PV. */
export async function disciplinedAmount(attacker, target, amount) {
  if (!enabled() || amount <= 0 || target?.type !== "pokemon") return amount;
  const trainer = trainerOf(attacker);
  if (!trainer?.isOwner || !feature(trainer, "ataques-disciplinados")) return amount;
  const hp = target.system.attributes.hp;
  const room = hp.value + hp.temp;
  if (hp.value <= 0 || amount < room) return amount;
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: T("PMP.React.disciplined") },
    content: `<p>${T("PMP.React.disciplinedAsk", { name: esc(target.name) })}</p>`,
    rejectClose: false
  });
  return ok ? Math.max(0, room - 1) : amount;
}

/** Fim de combate: marcas do Analista/Preparação e "exposto" acabam. */
export async function clearCombatMarks(actor) {
  if (!actor) return;
  for (const key of ["analyzed", "studied", "exposed"]) if (actor.getFlag(SYSTEM_ID, key)) await actor.unsetFlag(SYSTEM_ID, key);
}
