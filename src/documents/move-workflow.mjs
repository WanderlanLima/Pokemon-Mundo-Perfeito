/**
 * Fluxo de uso de Move: verificações de status/lealdade → card no chat → ataque → dano por alvo
 * (STAB, crítico, amplificação, estágios, queimadura, efetividade) → aplicar dano, estágios, condições.
 * Cada passo automático pode ser desligado nas Configurações.
 */
import { SYSTEM_ID } from "../config.mjs";
import { renderTemplate, messageOptions } from "../helpers/compat.mjs";
import { buildDamage, damageFormula, resolveDamage, zMoveDice, maxMoveDice, maxOf, maxMoveSplashDC } from "../rules/damage.mjs";
import { effectiveness, effectivenessLabel, hasStab } from "../rules/types.mjs";
import {
  attackerDamageBonus, defenderDamageReduction, accuracyBonus, critRange, saveFumbleRange
} from "../rules/stages.mjs";
import { loyaltyObeyTarget } from "../rules/pokemon.mjs";
import { paralysisFails, confusionFails, confusionDamage, charmFails, blocksMoves, drowsyCanUseMoves } from "../rules/conditions.mjs";
import { d20Term } from "../rules/core.mjs";
import { weatherBoosts, weatherRangedDisadvantage, WEATHER } from "../rules/weather.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const setting = key => game.settings.get(SYSTEM_ID, key);
const tpl = path => `systems/${SYSTEM_ID}/templates/${path}`;

/** Atores dos tokens alvo do usuário atual. */
function currentTargets() {
  return [...(game.user.targets ?? [])].map(t => t.actor ? { token: t, actor: t.actor } : null).filter(Boolean);
}

async function quickRoll(formula, data = {}) {
  const r = new foundry.dice.Roll(formula, data);
  await r.evaluate();
  return r;
}

async function chat(actor, content, rolls = []) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content, rolls
  }, messageOptions());
}

/** Contexto numérico do Move para o ator. */
export function moveContext(actor, item, override = null) {
  const sys = item.system;
  const asys = actor.system;
  const level = asys.details?.level ?? 1;
  const prof = asys.attributes?.prof ?? 2;
  const best = override?.ability ? { key: override.ability, mod: actor.system.abilities[override.ability]?.mod ?? 0 } : sys.bestAbility(actor);
  const mod = best?.mod ?? 0;
  const stages = asys.attributes?.stages ?? {};
  const attackKind = override ? override.attack : sys.attack;
  const melee = override ? override.melee : (sys.attack === "melee" || (!sys.attack && sys.range.melee));
  const userTypes = asys.typeList ?? [];
  const tera = asys.battle?.terastal ? asys.types?.tera : null;
  const damaging = override ? !!override.dice : sys.hasDamage;
  const stab = setting("autoStab") && damaging && !sys.damage.healing && hasStab(sys.moveType, userTypes, tera);
  // Tera Tipo igual a um tipo original: +1 dado a cada 2 dados (2 Pontos de Amplificação extras).
  const teraBoost = !!tera && tera === sys.moveType && userTypes.includes(sys.moveType) && damaging;
  const acc = setting("autoStages") ? accuracyBonus(stages) : 0;
  let dc = null;
  if (sys.save.ability) {
    const base = setting("saveDCMode") === "stated" && sys.save.statedBase ? sys.save.statedBase : 8 + prof;
    dc = base + mod + acc + (sys.save.dcMod ?? 0);
  }
  if (override?.splash) dc = maxMoveSplashDC(mod);
  const weather = setting("weatherEffects") ? game.settings.get(SYSTEM_ID, "currentWeather") : "";
  const weatherBoost = !!weather && damaging && weatherBoosts(weather, sys.moveType);
  const weatherDisadvantage = !!weather && !melee && !!attackKind && weatherRangedDisadvantage(weather)
    && !(WEATHER[weather].ignores ?? []).some(t => userTypes.includes(t));
  return {
    level, prof, mod, ability: best?.key ?? null, melee, stab, teraBoost, dc, attackKind, weatherBoost, weatherDisadvantage,
    special: sys.category !== "standard", baseName: override?.baseName ?? null,
    attackBonus: mod + prof + acc,
    critMin: Math.min(critRange(stages), sys.effects.crit19 ? 19 : 20),
    saveFumbleMax: saveFumbleRange(stages),
    dice: override?.dice ?? sys.diceAt(level)
  };
}

/**
 * Z-Move / Max Move: escolhe o Move base (aprendido, do mesmo tipo para Max Moves) e calcula
 * os dados pela tabela do dano máximo dos dados atuais do Move base.
 */
async function chooseBaseMove(actor, item) {
  const sys = item.system;
  const isMax = sys.category === "max" || sys.category === "gmax";
  const level = actor.system.details?.level ?? 1;
  const candidates = actor.items.filter(i => i.type === "move" && i.system.category === "standard" && i.system.known
    && (isMax ? (i.system.hasDamage ? i.system.moveType === sys.moveType : sys.identifier === "max-guard") : i.system.moveType === sys.moveType));
  if (!candidates.length) {
    ui.notifications.warn(T("PMP.Move.noBaseMove", { type: T(CONFIG.PMP.types[sys.moveType]?.label ?? "") }));
    return null;
  }
  let base = candidates[0];
  if (candidates.length > 1) {
    const options = candidates.map(c => `<option value="${c.id}">${c.name} (${c.system.diceAt(level) ?? "—"})</option>`).join("");
    const id = await foundry.applications.api.DialogV2.prompt({
      window: { title: T("PMP.Move.chooseBase", { name: item.name }) },
      content: `<div class="form-group"><label>${T("PMP.Move.baseMove")}</label><select name="base">${options}</select></div>`,
      rejectClose: false,
      ok: { label: T("PMP.Move.use"), callback: (ev, button) => button.form.elements.base.value }
    });
    if (!id) return null;
    base = actor.items.get(id);
  }
  const baseDice = base.system.diceAt(level);
  const max = maxOf(baseDice);
  const dice = baseDice ? (isMax ? maxMoveDice(max, sys.moveType) : zMoveDice(max)) : null;
  const baseMelee = base.system.attack === "melee" || (!base.system.attack && base.system.range.melee);
  return {
    baseName: base.name, baseUuid: base.uuid, dice,
    ability: base.system.bestAbility(actor)?.key ?? null,
    melee: baseMelee,
    attack: isMax ? "" : base.system.attack, // Max Moves acertam sempre
    splash: isMax && !!dice
  };
}

/** Verificações antes do Move (paralisia → confusão → encanto; lealdade). Retorna false se falhar. */
async function preMoveChecks(actor, item) {
  if (actor.type !== "pokemon") return true;
  const statuses = actor.statuses ?? new Set();
  const turns = actor.system.attributes.statusTurns ?? {};

  if (setting("autoStatusTurnEffects")) {
    const blocked = blocksMoves([...statuses]);
    if (blocked) {
      await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: T(CONFIG.PMP.conditions[blocked]?.label ?? blocked) })}</p>`);
      return false;
    }
    if (statuses.has("drowsy") && game.combat?.started && !drowsyCanUseMoves(turns.drowsy ?? 1)) {
      await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: T("PMP.Condition.drowsy") })}</p>`);
      return false;
    }
    if (statuses.has("paralyzed")) {
      const r = await quickRoll("1d4");
      if (paralysisFails(r.total)) {
        await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: `${T("PMP.Condition.paralyzed")} (1d4 = 1)` })}</p>`, [r]);
        return false;
      }
    }
    if (statuses.has("confused")) {
      const r = await quickRoll("1d6");
      if (confusionFails(r.total)) {
        const dmg = confusionDamage(actor.system.details.level, actor.system.abilities.str.mod);
        await actor.applyDamage(dmg, { typeless: true });
        await chat(actor, `<p class="pmp-fail">${T("PMP.Move.confusedHit", { name: actor.name, roll: r.total, damage: dmg })}</p>`, [r]);
        return false;
      }
    }
    if (statuses.has("charmed")) {
      const r = await quickRoll("1d4");
      if (charmFails(r.total)) {
        await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: `${T("PMP.Condition.charmed")} (1d4 = ${r.total})` })}</p>`, [r]);
        return false;
      }
    }
  }

  if (setting("autoLoyaltyCheck")) {
    const target = loyaltyObeyTarget(actor.system.details.loyalty);
    if (target > 0) {
      const r = await quickRoll("1d20");
      if (r.total <= target) {
        await chat(actor, `<p class="pmp-fail">${T("PMP.Move.disobeyed", { name: actor.name, roll: r.total, target })}</p>`, [r]);
        return false;
      }
    }
  }
  return true;
}

/** Usa o Move: verificações, PP e card. */
export async function useMove(item, { event } = {}) {
  const actor = item.actor;
  if (!actor) return item.toChat();
  const sys = item.system;

  if (setting("autoPP") && sys.pp.max > 0 && sys.pp.value <= 0) {
    ui.notifications.warn(T("PMP.Move.noPP", { name: item.name }));
    return null;
  }
  let override = null;
  if (sys.category !== "standard" && actor.type === "pokemon") {
    if (sys.category === "z" && setting("autoPP")) {
      if ((actor.system.battle.zUsed ?? 0) >= 2) return ui.notifications.warn(T("PMP.Move.zLimit"));
      if (game.combat?.started && actor.getFlag(SYSTEM_ID, "zCombat") === game.combat.id) return ui.notifications.warn(T("PMP.Move.zCombatLimit"));
    }
    if ((sys.category === "max" || sys.category === "gmax") && !actor.system.battle.dynamax.active) {
      ui.notifications.warn(T("PMP.Move.needsDynamax"));
    }
    override = await chooseBaseMove(actor, item);
    if (!override) return null;
  }
  if (!(await preMoveChecks(actor, item))) return null;
  if (setting("autoPP") && sys.pp.max > 0) await item.update({ "system.pp.value": sys.pp.value - 1 });
  if (sys.category === "z" && actor.type === "pokemon") {
    await actor.update({ "system.battle.zUsed": (actor.system.battle.zUsed ?? 0) + 1 });
    if (game.combat?.started) await actor.setFlag(SYSTEM_ID, "zCombat", game.combat.id);
  }

  const ctx = moveContext(actor, item, override);
  const targets = currentTargets().map(({ token, actor: a }) => ({
    uuid: a.uuid, tokenUuid: token.document?.uuid ?? null, name: token.name ?? a.name, img: a.img
  }));
  const content = await renderTemplate(tpl("chat/move-card.hbs"), {
    item, system: sys, ctx,
    typeLabel: T(CONFIG.PMP.types[sys.moveType]?.label ?? ""),
    typeColor: CONFIG.PMP.types[sys.moveType]?.color ?? "#888",
    activation: sys.activation.text || T(CONFIG.PMP.activationTypes[sys.activation.type] ?? ""),
    saveLabel: sys.save.ability ? T(CONFIG.PMP.abilities[sys.save.ability].label) : null,
    conditions: sys.effects.conditions.map((c, i) => ({ ...c, index: i, label: T(CONFIG.PMP.conditions[c.status]?.label ?? c.status), trigger: triggerLabel(c.trigger) })),
    stages: sys.effects.stages.map(s => ({ ...s, label: T(CONFIG.PMP.stages[s.stat] ?? s.stat), signed: s.value > 0 ? `+${s.value}` : `${s.value}` })),
    hasArea: !!sys.area.shape && setting("autoAreaTemplate"),
    targets,
    autoConditions: setting("autoMoveConditions"),
    autoStages: setting("autoStages")
  });
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content,
    flags: { [SYSTEM_ID]: { move: { itemUuid: item.uuid, actorUuid: actor.uuid, targets, ctx, override } } }
  });
}

function triggerLabel(trigger = {}) {
  switch (trigger.kind) {
    case "saveFail": return T("PMP.Move.trigger.saveFail");
    case "attackNatural": return T("PMP.Move.trigger.attackNatural", { min: trigger.min });
    case "saveNatural": return T("PMP.Move.trigger.saveNatural", { max: trigger.max || trigger.min });
    case "auto": return T("PMP.Move.trigger.auto");
    default: return T("PMP.Move.trigger.hit");
  }
}

/* ---------------------------------------------------------------- Ações do card */

async function resolveFromMessage(message) {
  const data = message.getFlag(SYSTEM_ID, "move");
  if (!data) return {};
  const item = await fromUuid(data.itemUuid);
  const actor = item?.actor ?? (await fromUuid(data.actorUuid));
  return { data, item, actor };
}

/** Alvos: os do card; se não houver, os alvos atuais do usuário. */
async function targetActors(data) {
  const list = data.targets?.length ? data.targets : currentTargets().map(({ actor }) => ({ uuid: actor.uuid, name: actor.name }));
  const out = [];
  for (const t of list) {
    const a = await fromUuid(t.uuid);
    if (a) out.push(a);
  }
  return out;
}

/** Rolagem de ataque contra a CA de cada alvo. */
export async function rollMoveAttack(message, { event } = {}) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item) return;
  const ctx = moveContext(actor, item, data.override);
  let mode = event?.altKey ? 1 : (event?.ctrlKey || event?.metaKey) ? -1 : 0;
  if (ctx.weatherDisadvantage) mode = mode > 0 ? 0 : -1;
  const roll = await quickRoll(`${d20Term(mode)} + ${ctx.attackBonus}`);
  const natural = roll.dice[0].total;
  const crit = natural >= ctx.critMin;
  const fumble = natural === 1;
  const targets = await targetActors(data);
  const rows = targets.map(t => {
    const ac = t.system.attributes?.ac?.value ?? 10; // já inclui Evasão no Pokémon
    const hit = !fumble && (crit || roll.total >= ac);
    return { uuid: t.uuid, name: t.name, ac, hit };
  });
  const content = await renderTemplate(tpl("chat/move-attack.hbs"), { item, roll: roll.total, natural, crit, fumble, rows, ctx });
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content, rolls: [roll],
    flags: { [SYSTEM_ID]: { move: { ...data, attack: { natural, total: roll.total, crit, fumble, rows } } } }
  }, messageOptions());
}

/** Testes de resistência dos alvos contra a CD do Move (cada um rola o seu; o Mestre rola por todos). */
export async function rollMoveSaves(message, { event } = {}) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item?.system.save.ability) return;
  const ctx = moveContext(actor, item, data.override);
  const ability = item.system.save.ability;
  const rows = [];
  for (const t of await targetActors(data)) {
    if (!t.isOwner) continue;
    const r = await t.rollSavingThrow(ability, { event });
    if (!r) continue;
    const natural = r.dice[0]?.total;
    const fumbleMax = ctx.saveFumbleMax ?? 1;
    // 20 natural sempre passa; 1 natural (ou faixa da Margem de Crítico do atacante) sempre falha.
    const success = natural === 20 || (natural > fumbleMax && r.total >= ctx.dc);
    rows.push({ name: t.name, total: r.total, natural, success, critFail: natural <= fumbleMax });
  }
  if (!rows.length) return ui.notifications.warn(T("PMP.Move.noOwnedTargets"));
  const list = rows.map(r => `<li class="${r.success ? "hit" : "miss"}"><span>${r.name}</span> <small>${r.total} (d20 = ${r.natural})</small> <strong>${T(r.success ? "PMP.Move.saved" : (r.critFail ? "PMP.Move.critFailed" : "PMP.Move.failed"))}</strong></li>`).join("");
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card"><h4>${item.name} — ${T("PMP.Move.dc")} ${ctx.dc} ${T(CONFIG.PMP.abilities[ability].abbr)}</h4><ul class="pmp-target-rows">${list}</ul></div>`
  });
}

/** Pergunta pontos de amplificação/redução e crítico (Shift pula). */
async function damageOptions(event, defaults) {
  if (event?.shiftKey) return defaults;
  const content = `
    <div class="pmp-roll-dialog">
      <div class="form-group"><label>${T("PMP.Move.crit")}</label><input type="checkbox" name="crit" ${defaults.crit ? "checked" : ""}></div>
      <div class="form-group"><label>${T("PMP.Move.ampPoints")}</label><input type="number" name="amp" step="0.5" min="0" value="0"></div>
      <div class="form-group"><label>${T("PMP.Move.redPoints")}</label><input type="number" name="red" step="1" min="0" value="0"></div>
      <div class="form-group"><label>${T("PMP.Roll.situationalBonus")}</label><input type="text" name="bonus"></div>
    </div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: T("PMP.Move.damageRoll") },
    content, rejectClose: false,
    ok: {
      label: T("PMP.Move.damageRoll"), icon: "fa-solid fa-burst",
      callback: (ev, button) => {
        const f = button.form.elements;
        return { crit: f.crit.checked, amp: Number(f.amp.value) || 0, red: Number(f.red.value) || 0, bonus: f.bonus.value.trim() };
      }
    }
  });
}

/** Rolagem de dano (ou cura) e cálculo por alvo. */
export async function rollMoveDamage(message, { event } = {}) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item) return;
  const ctx = moveContext(actor, item, data.override);
  if (!ctx.dice) return;
  const opts = await damageOptions(event, { crit: !!data.attack?.crit, amp: 0, red: 0, bonus: "" });
  if (!opts) return;
  const healing = item.system.damage.healing;
  const built = buildDamage({
    dice: ctx.dice, mod: item.system.damage.addMod ? ctx.mod : 0, crit: opts.crit, stab: ctx.stab && !healing,
    ampPoints: opts.amp + (ctx.teraBoost ? 2 : 0) + (ctx.weatherBoost ? 1 : 0), redPoints: opts.red, prof: ctx.prof, stabMode: setting("stabMode")
  });
  let formula = damageFormula(built);
  if (opts.bonus) formula += ` + ${opts.bonus}`;
  const roll = await quickRoll(formula, actor.getRollData());

  const hitSet = data.attack ? new Set(data.attack.rows.filter(r => r.hit).map(r => r.uuid)) : null;
  const targets = await targetActors(data);
  const burned = actor.statuses?.has("burned") && ctx.melee;
  const atkStages = actor.system.attributes?.stages ?? {};
  const rows = targets.filter(t => !hitSet || hitSet.has(t.uuid)).map(t => {
    if (healing) return { uuid: t.uuid, name: t.name, damage: roll.total, healing: true };
    const defTypes = t.system.defensiveTypes ?? t.system.typeList ?? [];
    const mult = setting("autoEffectiveness") && defTypes.length ? effectiveness(item.system.moveType, defTypes) : 1;
    const useStages = setting("autoStages");
    const res = resolveDamage({
      total: roll.total,
      halvings: built.halvings,
      attackerStageBonus: useStages ? attackerDamageBonus(atkStages, { melee: ctx.melee, prof: ctx.prof, crit: opts.crit }) : 0,
      burnedMelee: setting("autoStatusTurnEffects") && burned,
      defenderStageBonus: useStages && t.system.attributes?.stages
        ? defenderDamageReduction(t.system.attributes.stages, { melee: ctx.melee, prof: t.system.attributes.prof ?? 2, crit: opts.crit }) : 0,
      effectiveness: mult
    });
    return { uuid: t.uuid, name: t.name, damage: res.damage, mult, multLabel: T(effectivenessLabel(mult)), steps: res.steps, half: Math.floor(res.damage / 2) };
  });

  const content = await renderTemplate(tpl("chat/move-damage.hbs"), {
    item, total: roll.total, formula, rows, healing, crit: opts.crit, stab: ctx.stab, halvings: built.halvings,
    typeColor: CONFIG.PMP.types[item.system.moveType]?.color
  });
  const msg = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content, rolls: [roll],
    flags: { [SYSTEM_ID]: { move: { ...data, damage: { rows, healing, crit: opts.crit, moveType: item.system.moveType } } } }
  }, messageOptions());
  if (setting("autoApplyDamage")) await applyDamageRows(rows, { healing, crit: opts.crit, moveType: item.system.moveType });
  return msg;
}

/** Aplica o dano de linhas (todas ou uma). */
export async function applyDamageRows(rows, { healing = false, crit = false, moveType = null, factor = 1 } = {}) {
  for (const r of rows) {
    const a = await fromUuid(r.uuid);
    if (!a) continue;
    if (!a.isOwner) { ui.notifications.warn(T("PMP.Chat.notOwner", { name: a.name })); continue; }
    const amount = Math.floor(r.damage * factor);
    await a.applyDamage(healing ? -amount : amount, { critical: crit, moveType });
  }
}

/** Aplica as mudanças de estágio do Move (usuário e/ou alvos). */
export async function applyMoveStages(message) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item) return;
  const targets = await targetActors(data);
  for (const s of item.system.effects.stages) {
    const list = s.target === "self" ? [actor] : targets;
    for (const a of list) {
      if (a?.type !== "pokemon") continue;
      if (!a.isOwner) { ui.notifications.warn(T("PMP.Chat.notOwner", { name: a.name })); continue; }
      await a.changeStage(s.stat, s.value);
    }
  }
}

/** Aplica uma condição do Move aos alvos. */
export async function applyMoveCondition(message, index) {
  const { data, item } = await resolveFromMessage(message);
  const cond = item?.system.effects.conditions[index];
  if (!cond) return;
  for (const a of await targetActors(data)) {
    if (!a.isOwner) { ui.notifications.warn(T("PMP.Chat.notOwner", { name: a.name })); continue; }
    await a.applyCondition(cond.status);
  }
}

/** Posiciona o template de área do Move. */
export async function placeMoveArea(message) {
  const { item, actor } = await resolveFromMessage(message);
  if (!item?.system.area.shape || !canvas?.scene) return;
  const { shape, size } = item.system.area;
  const t = { radius: "circle", cone: "cone", line: "ray", cube: "rect" }[shape] ?? "circle";
  const token = actor.getActiveTokens?.()[0];
  const center = token?.center ?? canvas.scene.dimensions?.sceneRect?.center ?? { x: 0, y: 0 };
  const data = {
    t, user: game.user.id, x: center.x, y: center.y, distance: size, direction: 0,
    angle: t === "cone" ? 53.13 : undefined, width: t === "ray" ? 1.5 : undefined,
    fillColor: CONFIG.PMP.types[item.system.moveType]?.color ?? game.user.color,
    flags: { [SYSTEM_ID]: { itemUuid: item.uuid } }
  };
  const [doc] = await canvas.scene.createEmbeddedDocuments("MeasuredTemplate", [data]);
  ui.notifications.info(T("PMP.Move.areaPlaced"));
  return doc;
}

/** Ligações dos botões dos cards (hook renderChatMessageHTML). */
export function onRenderChatMessage(message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || !message.getFlag(SYSTEM_ID, "move")) return;
  root.querySelectorAll("[data-pmp-action]").forEach(btn => {
    btn.addEventListener("click", async ev => {
      ev.preventDefault();
      btn.disabled = true;
      try {
        const action = btn.dataset.pmpAction;
        const flags = message.getFlag(SYSTEM_ID, "move");
        switch (action) {
          case "attack": await rollMoveAttack(message, { event: ev }); break;
          case "save": await rollMoveSaves(message, { event: ev }); break;
          case "damage": await rollMoveDamage(message, { event: ev }); break;
          case "stages": await applyMoveStages(message); break;
          case "condition": await applyMoveCondition(message, Number(btn.dataset.index)); break;
          case "area": await placeMoveArea(message); break;
          case "applyAll": case "applyHalfAll": {
            const d = flags.damage;
            await applyDamageRows(d.rows, { ...d, factor: action === "applyHalfAll" ? 0.5 : 1 });
            break;
          }
          case "applyOne": {
            const d = flags.damage;
            const row = d.rows.find(r => r.uuid === btn.dataset.uuid);
            if (row) await applyDamageRows([row], { ...d, factor: Number(btn.dataset.factor ?? 1) });
            break;
          }
        }
      } finally {
        btn.disabled = false;
      }
    });
  });
}
