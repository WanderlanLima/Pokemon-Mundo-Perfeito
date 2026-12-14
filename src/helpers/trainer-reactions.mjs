/**
 * Reações das opções do Treinador nos cards do chat (configuração "autoTrainerOptions"):
 * Sortudo (d20 extra nos testes e contra ataques), Caminho da Serenidade (Johto) e Artista Marcial
 * (rolar de novo), Bonne Chance (Kalos, 19 = crítico), Treinador Mestre (evitar o Move / passar no
 * teste), reduções de dano (Corpo e Mente de Sinnoh, Piromaníaco, Esquiador, proteção do Metalúrgico)
 * e o 1d4 do Jogador de Equipe num Treinador.
 */
import { SYSTEM_ID } from "../config.mjs";
import { swapD20, elementReductionFormula, ELEMENT_REDUCTION } from "../rules/trainer-options.mjs";
import { spend } from "./class-actions.mjs";
import { ownerCall } from "./socket.mjs";
import { messageOptions } from "./compat.mjs";
import { enabled, itemOf, specRank, trainerOf } from "./trainer-options.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const label = (key, data) => T(`PMP.TrainerReact.${key}`, data);

function sync(uuid) {
  try { return uuid ? fromUuidSync(uuid, { strict: false }) : null; } catch { return null; }
}

/** Item com usos disponíveis (Talento ou Habilidade) do ator, se o usuário o controla. */
function usable(actor, type, id) {
  if (!actor?.isOwner) return null;
  const item = itemOf(actor, type, id);
  return item && (item.system.uses?.value ?? 0) > 0 ? item : null;
}

async function roll(formula, data = {}) {
  const r = new foundry.dice.Roll(formula, data);
  await r.evaluate();
  return r;
}

async function post(actor, r, title, html) {
  const opts = {
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    flavor: `<div class="pmp-roll-flavor"><strong>${esc(title)}</strong></div>${html}`
  };
  if (r) return r.toMessage(opts, messageOptions());
  return ChatMessage.implementation.create({ ...opts, content: `<div class="pmp-chat-card">${opts.flavor}</div>`, flavor: undefined }, messageOptions());
}

/* -------------------------------------------- */
/*  Testes (rolagem d20 no chat)                */
/* -------------------------------------------- */

/** Botões numa rolagem de teste do próprio Treinador. */
export function trainerD20Reactions(message, info) {
  if (!enabled()) return [];
  const actor = ChatMessage.implementation.getSpeakerActor?.(message.speaker);
  if (!actor?.isOwner) return [];
  const out = [];
  const r = message.rolls?.[0];
  const natural = info.natural ?? r?.dice?.[0]?.total;
  const total = r?.total ?? 0;
  const kind = info.type;
  const ability = kind === "skill" ? actor.system.skills?.[info.key]?.ability : info.key;
  const testKinds = ["skill", "save"];

  // Jogador de Equipe num Treinador (no Pokémon, o botão do dado de bônus já existe).
  const die = actor.type !== "pokemon" && actor.getFlag(SYSTEM_ID, "bonusDie");
  if (die && kind === "skill") out.push({ icon: "fa-dice-four", label: label("bonusDie", { die }), run: () => bonusDie(message, actor, die, total) });

  if (actor.type === "pokemon") return out;
  const lucky = testKinds.includes(kind) && usable(actor, "feat", "sortudo");
  if (lucky) out.push({ icon: "fa-clover", label: label("lucky", { left: lucky.system.uses.value }), run: () => luckyTest(message, actor, lucky, total, natural) });
  const serenity = testKinds.includes(kind) && ["wis", "cha"].includes(ability) && usable(actor, "feature", "caminho-da-serenidade");
  if (serenity) out.push({ icon: "fa-rotate", label: label("reroll", { name: serenity.name }), run: () => rerollTest(message, actor, serenity, total) });
  const martial = testKinds.includes(kind) && usable(actor, "feature", "artista-marcial-refazer");
  if (martial) out.push({ icon: "fa-rotate", label: label("reroll", { name: martial.name }), run: () => rerollTest(message, actor, martial, total) });
  const chance = testKinds.includes(kind) && natural === 19 && usable(actor, "feature", "bonne-chance");
  if (chance) out.push({ icon: "fa-star", label: label("bonneChance"), run: () => bonneChance(actor, chance) });
  return out;
}

async function bonusDie(message, actor, die, total) {
  const r = await roll(die);
  await actor.unsetFlag(SYSTEM_ID, "bonusDie");
  await post(actor, r, T("PMP.TrainerReact.bonusDieTitle"), `<p>${T("PMP.React.newTotal", { total: total + r.total })}</p>`);
}

async function luckyTest(message, actor, item, total, natural) {
  if (!(await spend(item, 1))) return;
  const r = await roll("1d20");
  const alt = swapD20(total, natural, r.total);
  await post(actor, r, item.name, `<p>${T("PMP.TrainerReact.luckyResult", { d20: r.total, alt, total })}</p>`);
}

async function rerollTest(message, actor, item, total) {
  const first = message.rolls?.[0]?.dice?.[0];
  if (!first || !(await spend(item, 1))) return;
  const r = await roll(first.formula);
  const alt = total - first.total + r.total;
  await post(actor, r, item.name, `<p>${T("PMP.TrainerReact.rerollResult", { total: alt })}</p>`);
}

async function bonneChance(actor, item) {
  if (!(await spend(item, 1))) return;
  await post(actor, null, item.name, `<p class="pmp-capture-success">${T("PMP.TrainerReact.bonneChanceNote")}</p>`);
}

/* -------------------------------------------- */
/*  Moves: ataque, resistência e dano           */
/* -------------------------------------------- */

/** Treinador Mestre (nível 20) do alvo (ele mesmo ou o Treinador do Pokémon). */
function masterTrainer(target) {
  return usable(trainerOf(target), "feature", "treinador-mestre");
}

/** Botões nas linhas de ataque. api: { repostAttack }. */
export function trainerAttackReactions(message, move, api) {
  if (!enabled()) return [];
  const out = [];
  const atk = move.attack;
  for (const row of atk.rows ?? []) {
    if (!row.hit) continue;
    const target = sync(row.uuid);
    if (!target) continue;
    const master = masterTrainer(target);
    if (master) out.push({ icon: "fa-crown", label: label("masterAvoid", { name: row.name, left: master.system.uses.value }), run: () => avoidAttack(message, row.uuid, master, api) });
    const lucky = target.type !== "pokemon" && usable(target, "feat", "sortudo");
    if (lucky) out.push({ icon: "fa-clover", label: label("luckyAttack", { name: row.name, left: lucky.system.uses.value }), run: () => luckyDefense(message, row.uuid, lucky, api) });
  }
  return out;
}

async function avoidAttack(message, uuid, item, api) {
  const atk = foundry.utils.deepClone(message.getFlag(SYSTEM_ID, "move").attack);
  const row = atk.rows.find(r => r.uuid === uuid);
  if (!row?.hit || !(await spend(item, 1))) return;
  row.hit = false;
  row.crit = false;
  await api.repostAttack(message, atk, T("PMP.TrainerReact.masterAvoidNote", { name: esc(row.name), source: esc(item.name) }));
}

async function luckyDefense(message, uuid, item, api) {
  const atk = foundry.utils.deepClone(message.getFlag(SYSTEM_ID, "move").attack);
  const row = atk.rows.find(r => r.uuid === uuid);
  if (!row?.hit || !(await spend(item, 1))) return;
  const r = await roll("1d20");
  const total = swapD20(row.total ?? atk.total, atk.natural, r.total);
  // O defensor escolhe a jogada que lhe for melhor: se a nova erra, o ataque erra.
  const misses = r.total !== 20 && (r.total === 1 || total < row.ac);
  if (misses) {
    row.hit = false;
    row.crit = false;
    row.total = total;
  }
  await r.toMessage({
    speaker: ChatMessage.implementation.getSpeaker({ actor: item.actor }),
    flavor: `<div class="pmp-roll-flavor"><strong>${esc(item.name)}</strong></div><p>${T(misses ? "PMP.TrainerReact.luckyMiss" : "PMP.TrainerReact.luckyStill", { name: esc(row.name), total })}</p>`
  }, messageOptions());
  if (misses) await api.repostAttack(message, atk, T("PMP.TrainerReact.luckyMiss", { name: esc(row.name), total }));
}

/** Botões nas linhas de teste de resistência contra o Move. */
export function trainerSaveReactions(message, move) {
  if (!enabled()) return [];
  const out = [];
  const saves = move.saves;
  for (const row of saves.rows ?? []) {
    if (row.success) continue;
    const target = sync(row.uuid);
    if (!target) continue;
    const master = masterTrainer(target);
    if (master) out.push({ icon: "fa-crown", label: label("masterSave", { name: row.name, left: master.system.uses.value }), run: () => autoSave(row, master) });
    const lucky = target.type !== "pokemon" && usable(target, "feat", "sortudo");
    if (lucky) out.push({ icon: "fa-clover", label: label("luckySave", { name: row.name, left: lucky.system.uses.value }), run: () => luckySave(row, saves.dc, lucky) });
  }
  return out;
}

async function autoSave(row, item) {
  if (!(await spend(item, 1))) return;
  await post(item.actor, null, item.name, `<p class="pmp-capture-success">${T("PMP.TrainerReact.masterSaveNote", { name: esc(row.name) })}</p>`);
}

async function luckySave(row, dc, item) {
  if (!(await spend(item, 1))) return;
  const r = await roll("1d20");
  const total = swapD20(row.total, row.natural, r.total);
  const ok = r.total !== 1 && total >= dc;
  await post(item.actor, r, item.name, `<p class="${ok ? "pmp-capture-success" : "pmp-fail"}">${T("PMP.React.saveNow", { name: esc(row.name), total, dc })} ${T(ok ? "PMP.Move.saved" : "PMP.Move.failed")}</p>`);
}

/** Botões nas linhas de dano (reduções). api: { repostDamage }. */
export function trainerDamageReactions(message, move, api) {
  if (!enabled()) return [];
  const out = [];
  const dmg = move.damage;
  if (dmg.healing) return out;
  for (const row of dmg.rows ?? []) {
    if (!(row.damage > 0)) continue;
    const target = sync(row.uuid);
    if (!target?.isOwner && !trainerOf(target)?.isOwner) continue;
    // Proteção do Metalúrgico (você ou um Pokémon).
    const metal = target.getFlag(SYSTEM_ID, "metalProtection");
    if (metal) out.push({ icon: "fa-shield", label: label("reduce", { name: row.name, source: T("PMP.TrainerReact.metal"), formula: metal.formula }), run: () => reduce(message, row.uuid, metal.formula, T("PMP.TrainerReact.metal"), api, () => ownerCall(target, "unsetFlag", SYSTEM_ID, "metalProtection")) });
    if (target.type === "pokemon" || !target.isOwner) continue;
    const body = usable(target, "feature", "corpo-e-mente");
    if (body) out.push({ icon: "fa-shield-heart", label: label("reduce", { name: row.name, source: body.name, formula: body.system.formula || "1d12 + @abilities.con.mod" }), run: () => reduce(message, row.uuid, body.system.formula || "1d12 + @abilities.con.mod", body.name, api, () => spend(body, 1), target) });
    for (const [spec, type] of Object.entries(ELEMENT_REDUCTION)) {
      const rank = specRank(target, spec);
      if (!rank || dmg.moveType !== type) continue;
      const formula = elementReductionFormula(rank, target.system.attributes.prof);
      const name = itemOf(target, "specialization", spec).name;
      out.push({ icon: "fa-shield", label: label("reduce", { name: row.name, source: name, formula }), run: () => reduce(message, row.uuid, formula, name, api) });
    }
  }
  return out;
}

async function reduce(message, uuid, formula, source, api, pay = null, actor = null) {
  const dmg = message.getFlag(SYSTEM_ID, "move").damage;
  const row = dmg.rows.find(r => r.uuid === uuid);
  if (!row) return;
  if (pay && (await pay()) === false) return;
  const r = await roll(formula, (actor ?? sync(uuid))?.getRollData?.() ?? {});
  const damage = Math.max(0, row.damage - r.total);
  const rows = dmg.rows.map(x => (x.uuid === uuid ? { ...x, damage, half: Math.floor(damage / 2) } : x));
  await r.toMessage({
    speaker: ChatMessage.implementation.getSpeaker({ actor: actor ?? sync(uuid) }),
    flavor: `<div class="pmp-roll-flavor"><strong>${esc(source)}</strong></div>`
  }, messageOptions());
  await api.repostDamage(message, rows, { note: T("PMP.TrainerReact.reduceNote", { name: esc(row.name), amount: r.total, source: esc(source) }) });
}
