/**
 * Lendários, Míticos e Chefes (Livro de Regras, p. 69). Configuração: autoBosses.
 *
 * O Mestre marca o Pokémon na ficha (botão "Chefe/Lendário" no cabeçalho): rank, nº de Treinadores e as
 * Ações Lendárias. Atributos, PV e PP vêm do modelo de dados; aqui ficam as decisões em jogo:
 *  - acúmulos de status (5/2 aplicações para pegar), imunidade a Amedrontado e a derrota instantânea;
 *  - Determinação (falha → sucesso), Resistência (metade do dano), Armadura (CA como reação): o Mestre
 *    confirma quando a rolagem é dele; na de um jogador, é usada sozinha enquanto houver usos;
 *  - Ataque, Energia, Resiliência e Velocidade: botões nas Ações de Combate do chefe;
 *  - Reflexos (2 reações) e ataques extras: o gasto de ação aceita o uso a mais;
 *  - Destreza: o movimento não provoca ataque de oportunidade.
 */
import { SYSTEM_ID } from "../config.mjs";
import { transformerOf } from "./transformer.mjs";
import { LEGENDARY_ACTIONS, BOSS_RANKS, actionValue, usesLeft, statusStack } from "../rules/bosses.mjs";
import { ownerCall } from "./socket.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const Dialog = () => foundry.applications.api.DialogV2;

export const bossesEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoBosses"); } catch { return false; }
};

/** Configuração de chefe do ator (ou null). */
export const bossOf = actor => (actor?.type === "pokemon" ? actor.getFlag?.(SYSTEM_ID, "boss") ?? null : null);
const captured = actor => !!actor?.system?.details?.trainer;

/** O ator tem esta Ação Lendária (e usos, se for X/dia)? */
export function bossHas(actor, key) {
  if (!bossesEnabled()) return false;
  const boss = bossOf(actor);
  return !!boss && usesLeft(boss, key) > 0;
}

async function writeBoss(actor, patch) {
  const next = foundry.utils.mergeObject(foundry.utils.deepClone(bossOf(actor) ?? {}), patch, { inplace: false });
  if (actor.isOwner) return actor.setFlag(SYSTEM_ID, "boss", next);
  return ownerCall(actor, "setFlag", SYSTEM_ID, "boss", next);
}

async function chat(actor, key, data = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="pmp-boss"><i class="fa-solid fa-crown"></i> ${T(key, { name: esc(actor.name), ...data })}</p>`
  });
}

/** Gasta um uso X/dia. */
async function spendUse(actor, key) {
  const boss = bossOf(actor);
  if (LEGENDARY_ACTIONS[key]?.limit !== "day") return;
  await writeBoss(actor, { used: { [key]: (Number(boss?.used?.[key]) || 0) + 1 } });
}

/**
 * Decide usar uma Ação Lendária reativa (Determinação, Resistência, Armadura): o Mestre confirma; se a
 * rolagem for de um jogador, é usada sozinha (o chefe sempre quer).
 */
export async function bossDecide(actor, key, data = {}) {
  if (!bossHas(actor, key)) return false;
  const boss = bossOf(actor);
  const left = usesLeft(boss, key);
  if (game.user.isGM) {
    const ok = await Dialog().confirm({
      window: { title: T(`PMP.Boss.action.${key}`) }, rejectClose: false,
      content: `<p>${T(`PMP.Boss.ask.${key}`, { name: esc(actor.name), ...data })}</p><p class="hint">${T("PMP.Boss.usesLeft", { n: Number.isFinite(left) ? left : "∞" })}</p>`
    });
    if (!ok) return false;
  }
  await spendUse(actor, key);
  await chat(actor, `PMP.Boss.used.${key}`, data);
  return true;
}

/**
 * Resistência a Condições de Status (Lendário 5 / Mítico 2) e imunidade a Amedrontado.
 * @returns {Promise<boolean>} true = a condição é aplicada agora
 */
export async function bossConditionGate(actor, status, { statusKeys = [] } = {}) {
  if (!bossesEnabled()) return true;
  const boss = bossOf(actor);
  const rank = !captured(actor) && BOSS_RANKS[boss?.rank];
  if (!rank) return true;
  if (status === "frightened") {
    ui.notifications.info(T("PMP.Boss.frightImmune", { name: actor.name }));
    return false;
  }
  if (!statusKeys.includes(status)) return true;
  const res = statusStack(boss?.stacks?.[status], rank.stacks);
  await writeBoss(actor, { stacks: { [status]: res.stacks } });
  if (!res.applies) await chat(actor, "PMP.Boss.stack", { condition: T(CONFIG.PMP.conditions[status]?.label ?? status), n: res.stacks, need: rank.stacks });
  return res.applies;
}

/** Imune a Moves de derrota instantânea (Lendário/Mítico não capturado). */
export function bossOhkoImmune(actor) {
  return bossesEnabled() && !captured(actor) && !!BOSS_RANKS[bossOf(actor)?.rank];
}

/* -------------------------------------------- */
/*  Turno: ataques e reações extras             */
/* -------------------------------------------- */

const turnOf = (actor, combat) => {
  const t = bossOf(actor)?.turn ?? {};
  return t.combat === combat?.id && t.round === combat?.round ? t : { combat: combat?.id, round: combat?.round, std: 0, reaction: 0, attackNext: t.attackNext ?? null };
};

/**
 * Uma ação a mais nesta rodada? Ataque Lendário 2/3 (ou o 1 preparado na rodada anterior): segunda ação
 * padrão. Reflexos Lendários: segunda reação. Chamado quando a ação já foi gasta.
 */
export async function bossExtraAction(actor, kind, combat) {
  // Transformer (forma Velocidade): uma ação de ataque a mais por turno.
  const tfExtra = kind === "std" ? transformerOf(actor).extraAttack : 0;
  if (!tfExtra && (!bossesEnabled() || !bossOf(actor))) return false;
  const boss = bossOf(actor) ?? {};
  const t = turnOf(actor, combat);
  let allowed = tfExtra;
  if (kind === "std") {
    const lvl = actionValue(boss, "attack");
    if (bossesEnabled() && (lvl >= 2 || (lvl === 1 && t.attackNext === combat.round))) allowed += 1;
  } else if (kind === "reaction" && bossesEnabled() && actionValue(boss, "reflexes")) allowed = 1;
  if ((t[kind] ?? 0) >= allowed) return false;
  await writeBoss(actor, { turn: { ...t, [kind]: (t[kind] ?? 0) + 1 } });
  await chat(actor, kind === "std" && tfExtra && (t.std ?? 0) < tfExtra ? "PMP.Transformer.extra" : `PMP.Boss.extra.${kind}`);
  return true;
}

/** Destreza Lendária: o movimento não provoca ataque de oportunidade. */
export const bossNoOpportunity = actor => bossHas(actor, "dexterity");

/** Velocidade Lendária: metros a mais neste turno (marcados pelo botão). */
export function bossSpeedBonus(actor, combat = game.combat) {
  const t = bossOf(actor)?.turn;
  return t && t.combat === combat?.id && t.round === combat?.round ? Number(t.speed) || 0 : 0;
}

/* -------------------------------------------- */
/*  Ações nos botões                            */
/* -------------------------------------------- */

/** Botões de Ações Lendárias disponíveis para este ator. */
export function bossButtons(actor) {
  if (!bossesEnabled() || !bossOf(actor)) return [];
  const boss = bossOf(actor);
  const out = [];
  if (actionValue(boss, "attack") === 1) out.push("legAttack");
  if (actionValue(boss, "energy") >= 1) out.push("legEnergy");
  if (actionValue(boss, "resilience")) out.push("legResilience");
  if (usesLeft(boss, "speed") > 0) out.push("legSpeed");
  return out;
}

export async function bossButton(actor, key, { spendAction, speedOf } = {}) {
  const combat = game.combat?.started ? game.combat : null;
  const boss = bossOf(actor);
  if (key === "legAttack") {
    // Sacrifica a ação agora: dois ataques no próximo turno.
    if (combat) await spendAction(actor, "std");
    await writeBoss(actor, { turn: { ...turnOf(actor, combat), attackNext: (combat?.round ?? 0) + 1 } });
    return chat(actor, "PMP.Boss.used.attack");
  }
  if (key === "legEnergy") {
    const moves = actor.items.filter(i => i.type === "move" && i.system.pp.max > 0 && i.system.pp.value < i.system.pp.max);
    if (!moves.length) return ui.notifications.info(T("PMP.Boss.noPP"));
    const id = await Dialog().prompt({
      window: { title: T("PMP.Boss.action.energy") }, rejectClose: false,
      content: `<div class="form-group"><select name="m">${moves.map(m => `<option value="${m.id}">${esc(m.name)} (${m.system.pp.value}/${m.system.pp.max})</option>`).join("")}</select></div>`,
      ok: { callback: (ev, b) => b.form.elements.m.value }
    });
    const move = id && actor.items.get(id);
    if (!move) return null;
    if (combat) await spendAction(actor, "std");
    await move.update({ "system.pp.value": move.system.pp.max });
    return chat(actor, "PMP.Boss.used.energy", { move: esc(move.name) });
  }
  if (key === "legResilience") {
    const bad = [...actor.statuses].filter(s => CONFIG.PMP.conditions[s] && !["gracePeriod", "dodging", "concentrating", "hidden", "invisible", "burrowed", "coverHalf", "coverThreeQuarters", "coverTotal", "fainted"].includes(s));
    if (!bad.length) return ui.notifications.info(T("PMP.Boss.noNegative", { name: actor.name }));
    const s = await Dialog().prompt({
      window: { title: T("PMP.Boss.action.resilience") }, rejectClose: false,
      content: `<div class="form-group"><select name="s">${bad.map(k => `<option value="${k}">${esc(T(CONFIG.PMP.conditions[k].label))}</option>`).join("")}</select></div>`,
      ok: { callback: (ev, b) => b.form.elements.s.value }
    });
    if (!s) return null;
    if (combat) await spendAction(actor, "std");
    await actor.removeCondition(s);
    return chat(actor, "PMP.Boss.used.resilience", { condition: esc(T(CONFIG.PMP.conditions[s].label)) });
  }
  if (key === "legSpeed") {
    if (!(usesLeft(boss, "speed") > 0)) return null;
    await spendUse(actor, "speed");
    const extra = speedOf ? speedOf(actor) : 0;
    await writeBoss(actor, { turn: { ...turnOf(actor, combat), speed: extra } });
    return chat(actor, "PMP.Boss.used.speed", { m: extra });
  }
  return null;
}

/** Descanso longo / novo dia: usos X/dia e acúmulos voltam. */
export async function bossRest(actor) {
  if (!bossOf(actor)) return;
  const boss = foundry.utils.deepClone(bossOf(actor));
  boss.used = {}; boss.stacks = {}; boss.turn = {};
  if (actor.isOwner) await actor.setFlag(SYSTEM_ID, "boss", boss);
}

/* -------------------------------------------- */
/*  Configuração (Mestre)                       */
/* -------------------------------------------- */

export async function configureBoss(actor) {
  if (!game.user.isGM || actor?.type !== "pokemon") return null;
  const boss = bossOf(actor) ?? {};
  const a = boss.actions ?? {};
  const row = key => {
    const def = LEGENDARY_ACTIONS[key];
    const label = T(`PMP.Boss.action.${key}`), hint = T(`PMP.Boss.hint.${key}`);
    const v = a[key];
    const input = def.limit === "flag"
      ? `<input type="checkbox" name="a.${key}" ${v ? "checked" : ""}>`
      : `<input type="number" name="a.${key}" min="0" max="${def.limit === "level" ? def.max : 99}" step="1" value="${Number(v) || 0}" style="width:4em">`;
    return `<div class="form-group"><label data-tooltip="${esc(hint)}">${esc(label)}${def.limit === "day" ? ` <small>(${T("PMP.Boss.perDay")})</small>` : def.limit === "level" ? ` <small>(${T("PMP.Boss.level")} 0–${def.max})</small>` : ""}</label><div class="form-fields">${input}</div></div>`;
  };
  const content = `
    <div class="form-group"><label>${T("PMP.Boss.rank")}</label><div class="form-fields"><select name="rank">
      ${["", "legendary", "mythical"].map(r => `<option value="${r}" ${boss.rank === r || (!boss.rank && !r) ? "selected" : ""}>${T(`PMP.Boss.ranks.${r || "none"}`)}</option>`).join("")}
    </select></div><p class="hint">${T("PMP.Boss.rankHint")}</p></div>
    <div class="form-group"><label>${T("PMP.Boss.trainers")}</label><div class="form-fields"><input type="number" name="trainers" min="0" step="1" value="${Number(boss.trainers) || 0}" style="width:4em"></div><p class="hint">${T("PMP.Boss.trainersHint")}</p></div>
    <hr><p class="hint">${T("PMP.Boss.actionsHint")}</p>
    ${Object.keys(LEGENDARY_ACTIONS).map(row).join("")}`;
  const data = await Dialog().prompt({
    window: { title: T("PMP.Boss.title", { name: actor.name }) }, position: { width: 480 }, rejectClose: false, content,
    ok: { label: T("PMP.Boss.save"), callback: (ev, b) => new foundry.applications.ux.FormDataExtended(b.form).object }
  });
  if (!data) return null;
  const actions = {};
  for (const [key, def] of Object.entries(LEGENDARY_ACTIONS)) {
    const v = data[`a.${key}`];
    actions[key] = def.limit === "flag" ? !!v : Math.max(0, Math.min(def.limit === "level" ? def.max : 99, Number(v) || 0));
  }
  const next = { ...boss, rank: data.rank || "", trainers: Math.max(0, Number(data.trainers) || 0), actions, used: boss.used ?? {}, stacks: boss.stacks ?? {} };
  const hpBefore = actor.system.attributes.hp;
  await actor.setFlag(SYSTEM_ID, "boss", next);
  // Ao virar chefe com PV cheios, enche o novo máximo.
  if (hpBefore.value === hpBefore.max) await actor.update({ "system.attributes.hp.value": actor.system.attributes.hp.max });
  return next;
}

export function registerBosses() {
  if (globalThis.pmp) Object.assign(globalThis.pmp, { configureBoss, bossRest });
}
