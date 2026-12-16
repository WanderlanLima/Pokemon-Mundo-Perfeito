/**
 * Ligação das condições com as rolagens (rules/condition-effects.mjs): ataque por alvo, testes de
 * resistência, perícias e nível de exaustão. Faz parte de autoStatusTurnEffects (condições automáticas).
 */
import { ingrainDexDis } from "./continuous-moves.mjs";
import { sightOf, perceivesInvisible, blindProof } from "./environment.mjs";
import { lightAttackMods } from "../rules/environment.mjs";
import { SYSTEM_ID } from "../config.mjs";
import { attackConditionMods, saveConditionMods, skillConditionDis, exhaustionOf } from "../rules/condition-effects.mjs";
import { attackPositionMods, savePositionMods, coverOf } from "../rules/position.mjs";
import { tokenOf, meters } from "./abilities.mjs";
import { spotlit } from "./concentration.mjs";
import { flightDistance } from "../rules/terrain.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

export const conditionsEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoStatusTurnEffects"); } catch { return false; }
};

export const isHuman = a => !!a && a.type !== "pokemon";
const unconscious = a => isHuman(a) && (a.system?.attributes?.hp?.value ?? 1) <= 0;

/** Nível de exaustão (1–6; com a condição e sem nível marcado, 1). */
export function exhaustionLevel(actor) {
  return exhaustionOf(actor);
}

/** Pergunta o nível de exaustão (0 remove). */
export async function promptExhaustion(actor) {
  const cur = exhaustionLevel(actor);
  const opts = [0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}"${n === (cur || 1) ? " selected" : ""}>${n} — ${T(`PMP.CondFx.exhaustion.${n}`)}</option>`).join("");
  const lv = await foundry.applications.api.DialogV2.prompt({
    window: { title: T("PMP.Condition.exhausted") }, rejectClose: false,
    content: `<div class="pmp-wizard"><div class="form-group"><label>${T("PMP.CondFx.exhaustionLevel")}</label><select name="lv">${opts}</select></div></div>`,
    ok: { callback: (ev, b) => Number(b.form.elements.lv.value) }
  });
  if (lv === null || lv === undefined) return;
  await setExhaustion(actor, lv);
}

/** Quem agarra este ator (uuids): Disputador do Treinador e Moves que agarram (Bind, Octolock…). */
export function grapplersOf(actor) {
  const out = new Set();
  if (!actor?.statuses?.has?.("grappled")) return out;
  const by = actor.getFlag?.(SYSTEM_ID, "grappledBy");
  if (by) out.add(by);
  for (const t of actor.getFlag?.(SYSTEM_ID, "traps") ?? []) if (t.grapple === "grappled" && t.by && t.by !== actor.uuid) out.add(t.by);
  return out;
}

/** Distância de borda a borda (m) entre dois atores em cena; null sem tokens. */
export function edgeMeters(a, b) {
  const ta = tokenOf(a), tb = tokenOf(b);
  if (!ta || !tb) return null;
  const d = meters(ta, tb);
  if (d === null) return null;
  const cell = canvas?.scene?.grid?.distance ?? 1.5;
  const ft = (canvas?.scene?.grid?.units ?? "m").toLowerCase().startsWith("f");
  const step = ft ? 1.5 : cell;
  const flat = Math.max(0, d - ((Math.max(ta.width, ta.height) - 1) + (Math.max(tb.width, tb.height) - 1)) / 2 * step);
  // Com altura (p. 52): maior (horizontal, vertical) + metade da menor.
  const dz = Math.abs((ta.elevation ?? 0) - (tb.elevation ?? 0)) * (ft ? 0.3 : 1);
  return dz > 0 ? flightDistance(flat, dz) : flat;
}

const label = k => T(CONFIG.PMP.conditions[k]?.label ?? k);

/**
 * Vantagem/desvantagem e crítico automático de um ataque contra um alvo, pelas condições.
 * @returns {{adv:number, dis:number, autoCrit:boolean, notes:string[]}}
 */
export function attackConditions(attacker, target) {
  const none = { adv: 0, dis: 0, autoCrit: false, notes: [] };
  if (!conditionsEnabled() || !attacker || !target) return none;
  const dist = edgeMeters(attacker, target);
  const grapplers = grapplersOf(attacker);
  // Sentidos (p. 63): Percepção às Cegas/Visão Verdadeira veem o Invisível; às cegas, o Cego não atrapalha.
  const d0 = dist ?? 0;
  const attSt = [...(attacker.statuses ?? [])].filter(k => !(k === "invisible" && perceivesInvisible(target, d0)) && !(k === "blinded" && blindProof(attacker, d0)));
  const tgtSt = [...(target.statuses ?? [])].filter(k => !(k === "invisible" && perceivesInvisible(attacker, d0)) && !(k === "blinded" && blindProof(target, d0)));
  const m = attackConditionMods({
    attacker: attSt, target: tgtSt,
    targetHuman: isHuman(target), targetUnconscious: unconscious(target),
    adjacent: dist !== null && dist <= 1.5,
    grappledByOther: grapplers.size > 0 && !grapplers.has(target.uuid),
    exhaustion: exhaustionLevel(attacker),
    targetAlert: (target.items ?? []).some(i => i.type === "feat" && i.system.identifier === "alerta")
  });
  const notes = [
    ...m.adv.map(k => `${label(k)} (${T("PMP.CondFx.adv")})`),
    ...m.dis.map(k => `${label(k)} (${T("PMP.CondFx.dis")})`)
  ];
  if (m.autoCrit) notes.push(`${label(m.autoCrit)} (${T("PMP.CondFx.autoCrit")})`);
  // Spotlight: ataques contra o alvo têm vantagem.
  const spot = spotlit(target);
  if (spot) notes.push(`${T("PMP.Conc.spotlightName")} (${T("PMP.CondFx.adv")})`);
  // Luz (p. 63): quem não enxerga o outro por escuridão efetiva.
  const lm = lightAttackMods({ attackerSees: sightOf(attacker, target, d0), targetSees: sightOf(target, attacker, d0) });
  if (lm.dis) notes.push(`${T("PMP.Env.darkness")} (${T("PMP.CondFx.dis")})`);
  if (lm.adv) notes.push(`${T("PMP.Env.unseen")} (${T("PMP.CondFx.adv")})`);
  return { adv: m.adv.length + (spot ? 1 : 0) + lm.adv, dis: m.dis.length + lm.dis, autoCrit: !!m.autoCrit, notes };
}

/**
 * Condições num teste de resistência.
 * @param {Actor} actor quem resiste
 * @param {string} ability
 * @param {Actor|null} [source] quem causou o teste (agarrado por outro → o alvo resiste com vantagem)
 */
export function saveConditions(actor, ability, source = null) {
  if (!conditionsEnabled() || !actor) return { adv: 0, dis: 0, autoFail: null, notes: [] };
  const grapplers = source ? grapplersOf(source) : new Set();
  const m = saveConditionMods({
    statuses: actor.statuses ?? [], ability, human: isHuman(actor), unconscious: unconscious(actor),
    exhaustion: exhaustionLevel(actor), vsGrappled: grapplers.size > 0 && !grapplers.has(actor.uuid),
    sourceStatuses: source && source !== actor ? (source.statuses ?? []) : null
  });
  // Ingrain: desvantagem nos testes de DES.
  const ingrain = ingrainDexDis(actor, ability);
  // Spotlight: desvantagem em todos os testes de resistência.
  const spot = spotlit(actor);
  return {
    adv: m.adv.length, dis: m.dis.length + (ingrain ? 1 : 0) + (spot ? 1 : 0), autoFail: m.autoFail,
    notes: [...m.adv.map(k => `${label(k)} (${T("PMP.CondFx.adv")})`), ...m.dis.map(k => `${label(k)} (${T("PMP.CondFx.dis")})`),
      ...(ingrain ? [`${T("PMP.Cont.ingrainName")} (${T("PMP.CondFx.dis")})`] : []),
      ...(spot ? [`${T("PMP.Conc.spotlightName")} (${T("PMP.CondFx.dis")})`] : [])]
  };
}

/** Condições num teste de perícia (fontes de desvantagem). */
export function skillConditions(actor, ability) {
  if (!conditionsEnabled() || !actor) return [];
  return skillConditionDis({ statuses: actor.statuses ?? [], ability, human: isHuman(actor), exhaustion: exhaustionLevel(actor) });
}

/** Ajusta o nível de exaustão (0 remove a condição). */
export async function setExhaustion(actor, level) {
  level = Math.max(0, Math.min(6, Math.trunc(Number(level) || 0)));
  if (level === 0) {
    if (actor.statuses.has("exhausted")) await actor.toggleStatusEffect("exhausted", { active: false });
    return actor.unsetFlag(SYSTEM_ID, "exhaustion");
  }
  await actor.setFlag(SYSTEM_ID, "exhaustion", level);
  if (!actor.statuses.has("exhausted")) await actor.toggleStatusEffect("exhausted", { active: true });
  if (level >= 6 && isHuman(actor)) await actor.toggleStatusEffect("dead", { active: true, overlay: true });
}

/**
 * Sangrando: no início do turno (do Treinador, na janela), teste de CON CD 15. Falha: perde 1d6 PV e
 * continua sangrando; sucesso: a condição acaba.
 */
export async function bleedingStart(actor) {
  if (!conditionsEnabled() || !actor?.statuses?.has?.("bleeding") || (actor.system?.attributes?.hp?.value ?? 0) <= 0) return;
  const save = actor.system.abilities?.con?.save ?? actor.system.abilities?.con?.mod ?? 0;
  const c = saveConditions(actor, "con");
  const mode = c.adv && !c.dis ? 1 : c.dis && !c.adv ? -1 : 0;
  const r = await new foundry.dice.Roll(`${mode > 0 ? "2d20kh" : mode < 0 ? "2d20kl" : "1d20"} + ${save}`).evaluate();
  const speaker = ChatMessage.implementation.getSpeaker({ actor });
  if (r.total >= 15) {
    await actor.toggleStatusEffect("bleeding", { active: false });
    return ChatMessage.implementation.create({ speaker, rolls: [r], content: `<p class="pmp-status-tick">${T("PMP.CondFx.bleedOk", { name: actor.name, roll: r.total })}</p>` });
  }
  const dmg = await new foundry.dice.Roll("1d6").evaluate();
  await actor.applyDamage(dmg.total, { typeless: true });
  return ChatMessage.implementation.create({ speaker, rolls: [r, dmg], content: `<p class="pmp-status-tick">${T("PMP.CondFx.bleedFail", { name: actor.name, roll: r.total, damage: dmg.total })}</p>` });
}

/* -------------------------------------------- */
/*  Posição (rules/position.mjs)                */
/* -------------------------------------------- */

const INCAPACITATED = ["frozen", "asleep", "stunned", "petrified", "incapacitated", "fascinated", "fainted"];

function speedOf(actor, kind) {
  return actor?.system?.attributes?.speed?.[kind] ?? actor?.system?.attributes?.speeds?.[kind] ?? 0;
}
function incapacitated(actor) {
  const st = actor?.statuses ?? new Set();
  if ((actor?.system?.attributes?.hp?.value ?? 1) <= 0) return true;
  return INCAPACITATED.some(k => st.has(k)) || (isHuman(actor) && st.has("paralyzed"));
}
/** Pode se esquivar: não incapacitado e com deslocamento acima de 0. */
function canDodge(actor) {
  return !incapacitated(actor) && Object.values(actor?.system?.attributes?.speed ?? actor?.system?.attributes?.speeds ?? { walk: 1 }).some(v => v > 0);
}

/** Em voo: mais de 3 m acima do chão (elevação do token) com deslocamento de voo. */
export function isFlying(actor) {
  const td = tokenOf(actor);
  if (!td || !(speedOf(actor, "fly") > 0)) return false;
  const units = (canvas?.scene?.grid?.units ?? "m").toLowerCase();
  const m = units.startsWith("f") ? (td.elevation ?? 0) * 0.3 : (td.elevation ?? 0);
  return m > 3;
}

/** Um inimigo a até 1,5 m que vê o atacante e não está incapacitado (ataque à distância engajado). */
export function engagedBy(actor) {
  const me = tokenOf(actor);
  const scene = canvas?.scene;
  if (!me || !scene) return null;
  const D = CONST.TOKEN_DISPOSITIONS;
  for (const td of scene.tokens) {
    const a = td.actor;
    if (!a || td.id === me.id || td.hidden) continue;
    const hostile = (me.disposition === D.FRIENDLY && td.disposition === D.HOSTILE) || (me.disposition === D.HOSTILE && td.disposition === D.FRIENDLY);
    if (!hostile || incapacitated(a) || a.statuses?.has("blinded")) continue;
    const d = edgeMeters(actor, a);
    if (d !== null && d <= 1.5) return a;
  }
  return null;
}

const posLabel = k => (k in (CONFIG.PMP.conditions ?? {}) ? label(k) : T(`PMP.CondFx.${k}`));

/**
 * Posição num ataque contra um alvo: cobertura (CA), cobertura total (bloqueia sem área), Esquivando,
 * engajado, voo além da metade do alcance, submerso.
 */
export function attackPosition(attacker, target, { melee = false, area = false, range = 0 } = {}) {
  const none = { adv: 0, dis: 0, ac: 0, blocked: null, notes: [] };
  if (!conditionsEnabled() || !attacker || !target) return none;
  const m = attackPositionMods({
    melee, area, range,
    targetStatuses: target.statuses ?? [], attackerStatuses: attacker.statuses ?? [],
    targetCanDodge: canDodge(target), engaged: !melee && !!engagedBy(attacker),
    attackerFlying: isFlying(attacker), distance: edgeMeters(attacker, target), attackerSwims: speedOf(attacker, "swim") > 0
  });
  const notes = [
    ...m.adv.map(k => `${posLabel(k)} (${T("PMP.CondFx.adv")})`),
    ...m.dis.map(k => `${posLabel(k)} (${T("PMP.CondFx.dis")})`)
  ];
  const cover = coverOf(target.statuses ?? []);
  if (cover && m.ac) notes.push(`${label(cover.key)} (+${m.ac} CA)`);
  return { adv: m.adv.length, dis: m.dis.length, ac: m.ac, blocked: m.blocked, notes };
}

/** Posição num teste de resistência contra o Move de `source`. */
export function savePosition(actor, ability, source = null, { melee = false, range = 0 } = {}) {
  if (!conditionsEnabled() || !actor) return { adv: 0, dis: 0, bonus: 0, notes: [] };
  const m = savePositionMods({
    ability, statuses: actor.statuses ?? [], canDodge: canDodge(actor), melee,
    sourceFlying: !!source && isFlying(source), distance: source ? edgeMeters(source, actor) : null, range
  });
  return { adv: m.adv.length, dis: m.dis.length, bonus: m.bonus, notes: m.adv.map(k => `${posLabel(k)} (${T("PMP.CondFx.adv")})`) };
}

/** Esquivar acaba no início do próximo turno de quem se esquivou (ou da janela do Treinador). */
export async function endDodge(actor) {
  if (!actor?.statuses?.has?.("dodging")) return;
  await actor.toggleStatusEffect("dodging", { active: false });
}
