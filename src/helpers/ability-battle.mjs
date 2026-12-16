/**
 * Passivas ao longo da batalha: entrada (Intimidate, Download, Moody, clima/terreno…), reações que mudam estágios
 * ao ser atingido (Stamina, Justified, Anger Point…) ou ao derrubar (Moxie), fim de turno (Rain Dish, Dry Skin,
 * Speed Boost, Shed Skin…), clima no início do turno, saída (Regenerator, Natural Cure) e iniciativa pelo clima
 * (Swift Swim, Chlorophyll…). Regras em rules/abilities.mjs e rules/battlefield.mjs. Configuração: autoAbilities.
 */
import { tailwindDoubles, contEnabled } from "./continuous-moves.mjs";
import { saveConditions } from "./condition-effects.mjs";
import { formsOnRecall } from "./forms.mjs";
import { SYSTEM_ID } from "../config.mjs";
import {
  hitReactions, koReactions, intimidateDC, downloadStat, moodyStages, ONCE_PER_COMBAT, ENTRY_NOTES, OHKO_MOVES,
  fieldStatMods, regeneratorHeal, endTurnAbilityEffects, weatherGroup
} from "../rules/abilities.mjs";
import { FIELD_ABILITIES, weatherTurnDamage, terrainTurnHeal } from "../rules/battlefield.mjs";
import { NON_VOLATILE, paralyzedInitiative } from "../rules/conditions.mjs";
import { quickFeet, quickClawActs, itemInitiative } from "../rules/extras.mjs";
import { seedsOnTerrain } from "./extras.mjs";
import { effectiveness } from "../rules/types.mjs";
import { maxOf } from "../rules/damage.mjs";
import { emptyStages, speedModifiers } from "../rules/stages.mjs";
import { abilitiesEnabled, abilityKeys, abilityName, abilityChat, nearbyPokemon, battleFlags } from "./abilities.mjs";
import { heldKeys, heldName, consumeHeld } from "./held-items.mjs";
import { ownerCall } from "./socket.mjs";
import { setBattleField, battleWeather, battleTerrain, abilityWeather, grounded, expireBattleField, fieldEnabled } from "./battlefield.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const isGM = () => !!game.users.activeGM?.isSelf;
const alive = a => (a?.system?.attributes?.hp?.value ?? 0) > 0;

/** "+1 Ataque, −1 Defesa". */
export function stagesText(stages) {
  return Object.entries(stages).map(([k, v]) => `${v > 0 ? "+" : "−"}${Math.abs(v)} ${T(CONFIG.PMP.stages[k] ?? k)}`).join(", ");
}

/** Aplica estágios a quem for (dono direto, senão pelo Mestre). `by`: quem causou (para Clear Body, Contrary, Defiant…). */
export async function stagesTo(who, stages, by = null, stack = null) {
  if (who?.type !== "pokemon") return;
  for (const [stat, v] of Object.entries(stages)) {
    if (who.isOwner) await who.changeStage(stat, v, { by: by?.uuid ?? null, stack });
    else await ownerCall(who, "changeStage", stat, v, { by: by?.uuid ?? null, stack });
  }
}

async function d(formula) {
  const r = new foundry.dice.Roll(formula);
  await r.evaluate();
  return r;
}

async function healActor(a, amount) {
  const hp = a.system.attributes.hp;
  if (!amount || hp.value <= 0 || hp.value >= hp.max) return false;
  if (a.isOwner) await a.applyDamage(-amount);
  else await ownerCall(a, "applyDamage", -amount);
  return true;
}

/** Teste de resistência rolado pelo sistema (sem janela): d20 + resistência, desvantagem por condição. */
async function quickSave(actor, ability, source = null) {
  const save = actor.system.abilities?.[ability]?.save ?? actor.system.abilities?.[ability]?.mod ?? 0;
  const c = saveConditions(actor, ability, source);
  const mode = c.adv && !c.dis ? 1 : c.dis && !c.adv ? -1 : 0;
  const r = await d(`${mode > 0 ? "2d20kh" : mode < 0 ? "2d20kl" : "1d20"} + ${save}`);
  // Falha automática (humano atordoado/inconsciente, Petrificado em FOR/DES): o total não alcança nenhuma CD.
  if (c.autoFail) r.pmpAutoFail = true;
  return r;
}

/**
 * Teste em área para baixar estágios (Intimidate, Cotton Down).
 * @returns {Promise<string[]>} linhas do resultado
 */
async function areaStageSave(holder, list, { ability, dc, stages, rolls }) {
  const lines = [];
  for (const n of list) {
    const a = n.actor;
    // Guard Dog: Intimidate aumenta o Ataque.
    if (n.guardDog) {
      await stagesTo(a, { atk: 1 }, a);
      lines.push(T("PMP.Ability.guardDog", { target: esc(a.name), ability: esc(abilityName(a, "guard-dog")) }));
      continue;
    }
    const r = await quickSave(a, ability, holder);
    rolls.push(r);
    const ok = !r.pmpAutoFail && r.total >= dc;
    if (!ok) await stagesTo(a, stages, holder);
    lines.push(T(ok ? "PMP.Ability.saveOk" : "PMP.Ability.saveFail", { target: esc(a.name), roll: r.total, dc, stages: stagesText(stages) }));
  }
  return lines;
}

async function abilityCard(actor, key, lines, rolls = []) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-ability-note"><p><i class="fa-solid fa-star"></i> <strong>${esc(abilityName(actor, key))}</strong></p><p>${lines.join("<br>")}</p></div>`,
    rolls
  });
}

/* -------------------------------------------- */
/*  Entrada em batalha                          */
/* -------------------------------------------- */

function nearest(list) {
  return list.filter(n => n.distance !== null).sort((x, y) => x.distance - y.distance)[0] ?? list[0] ?? null;
}

/** Passivas de quem entra em batalha (início do combate ou troca). Só o Mestre. */
export async function onEnterBattle(actor, combat) {
  if (!abilitiesEnabled() || actor?.type !== "pokemon" || !alive(actor)) return;
  const keys = abilityKeys(actor);
  if (!keys.size) return;
  const once = actor.getFlag(SYSTEM_ID, "abilityOnce");
  const used = new Set(once?.combat === combat?.id ? once.keys : []);
  const markOnce = async k => {
    used.add(k);
    await actor.setFlag(SYSTEM_ID, "abilityOnce", { combat: combat?.id ?? null, keys: [...used] });
  };
  const near = nearbyPokemon(actor).filter(n => !n.self && alive(n.actor));
  const enemies = near.filter(n => !n.ally);
  const allies = near.filter(n => n.ally);
  const within = (list, m) => list.filter(n => n.distance !== null && n.distance <= m);

  // Clima e terreno (Drizzle, Drought, Surges, Primal…).
  for (const [k, f] of Object.entries(FIELD_ABILITIES)) {
    if (keys.has(k) && fieldEnabled()) await setBattleField({ ...f, actorUuid: actor.uuid, source: abilityName(actor, k) });
  }
  // Seeds: entrou num terreno ativo.
  await seedsOnTerrain(battleTerrain(), [actor]);
  // Intimidate: inimigos a até 9 m, teste de SAB.
  if (keys.has("intimidate")) {
    const sys = actor.system;
    const dc = intimidateDC({ prof: sys.attributes.prof, str: sys.abilities.str?.mod, cha: sys.abilities.cha?.mod });
    const list = within(enemies, 9).map(n => ({ ...n, guardDog: abilityKeys(n.actor).has("guard-dog") }));
    const rolls = [];
    const lines = list.length ? await areaStageSave(actor, list, { ability: "wis", dc, stages: { atk: -1 }, rolls }) : [T("PMP.Ability.noTargets")];
    await abilityCard(actor, "intimidate", [T("PMP.Ability.saveDC", { ability: T("PMP.Ability.wis.abbr"), dc }), ...lines], rolls);
  }
  // Download: compara FOR+CON com DES+SAB do inimigo mais próximo.
  if (keys.has("download")) {
    const t = nearest(enemies);
    if (t) {
      const ab = t.actor.system.abilities;
      const stat = downloadStat({ str: ab.str?.mod, con: ab.con?.mod, dex: ab.dex?.mod, wis: ab.wis?.mod });
      await stagesTo(actor, { [stat]: 1 }, actor);
      await abilityCard(actor, "download", [T("PMP.Ability.download", { target: esc(t.actor.name), stages: stagesText({ [stat]: 1 }) })]);
    }
  }
  // Moody: +2 num atributo e −1 noutro, sorteados.
  if (keys.has("moody")) {
    const r1 = await d("1d5"), r2 = await d("1d4");
    const st = moodyStages(r1.total - 1, r2.total - 1);
    await stagesTo(actor, st, actor);
    await abilityCard(actor, "moody", [stagesText(st)], [r1, r2]);
  }
  // Uma vez por combate.
  const onceStages = { "intrepid-sword": { atk: 1 }, "dauntless-shield": { def: 1 } };
  for (const [k, st] of Object.entries(onceStages)) {
    if (!keys.has(k) || used.has(k)) continue;
    await markOnce(k);
    await stagesTo(actor, st, actor);
    await abilityCard(actor, k, [stagesText(st)]);
  }
  if (keys.has("supersweet-syrup") && !used.has("supersweet-syrup")) {
    await markOnce("supersweet-syrup");
    const list = within(enemies, 4.5);
    for (const n of list) await stagesTo(n.actor, { eva: -1 }, actor);
    await abilityCard(actor, "supersweet-syrup", [list.length ? T("PMP.Ability.stagesList", { targets: list.map(n => esc(n.actor.name)).join(", "), stages: stagesText({ eva: -1 }) }) : T("PMP.Ability.noTargets")]);
  }
  // Curious Medicine: zera os estágios dos aliados.
  if (keys.has("curious-medicine")) {
    for (const n of allies) if (n.actor.isOwner) await n.actor.resetStages();
    await abilityCard(actor, "curious-medicine", [T("PMP.Ability.curiousMedicine", { targets: allies.map(n => esc(n.actor.name)).join(", ") || "—" })]);
  }
  // Costar: copia os estágios do aliado mais próximo a até 15 m.
  if (keys.has("costar")) {
    const n = nearest(within(allies, 15));
    if (n) {
      await actor.update({ "system.attributes.stages": { ...emptyStages(), ...(n.actor.system.attributes.stages ?? {}) } });
      await abilityCard(actor, "costar", [T("PMP.Ability.costar", { target: esc(n.actor.name) })]);
    }
  }
  // Frisk: revela o item do inimigo mais próximo.
  if (keys.has("frisk")) {
    const n = nearest(enemies);
    if (n) {
      const items = [...heldKeys(n.actor, { force: true })].map(k => heldName(n.actor, k));
      await abilityCard(actor, "frisk", [T("PMP.Ability.frisk", { target: esc(n.actor.name), items: items.map(esc).join(", ") || T("PMP.Ability.nothing") })]);
    }
  }
  // Anticipation: algum inimigo tem Move super efetivo contra ele ou de nocaute instantâneo?
  if (keys.has("anticipation") && enemies.length) {
    const types = actor.system.defensiveTypes ?? actor.system.typeList ?? [];
    const danger = enemies.some(n => n.actor.items.some(i => i.type === "move" && i.system.hasDamage
      && (OHKO_MOVES.has(i.name.toLowerCase()) || effectiveness(i.system.moveType, types) >= 2)));
    await abilityCard(actor, "anticipation", [T(danger ? "PMP.Ability.anticipationYes" : "PMP.Ability.anticipationNo")]);
  }
  // Forewarn: o Move de maior dano do inimigo mais próximo.
  if (keys.has("forewarn")) {
    const n = nearest(enemies);
    if (n) {
      const lvl = n.actor.system.details?.level ?? 1;
      const best = n.actor.items.filter(i => i.type === "move" && i.system.hasDamage)
        .map(i => ({ i, max: maxOf(i.system.diceAt?.(lvl) ?? "") }))
        .sort((x, y) => y.max - x.max)[0];
      await abilityCard(actor, "forewarn", [T("PMP.Ability.forewarn", { target: esc(n.actor.name), move: esc(best?.i.name ?? T("PMP.Ability.nothing")) })]);
    }
  }
  // Booster Energy: ativa Protosynthesis sem sol / Quark Drive fora do Electric Terrain (até sair de campo).
  const paradox = keys.has("protosynthesis") ? "protosynthesis" : keys.has("quark-drive") ? "quark-drive" : null;
  if (paradox && heldKeys(actor).has("booster-energy") && !actor.getFlag(SYSTEM_ID, "boosterEnergy")) {
    const natural = paradox === "protosynthesis" ? weatherGroup(abilityWeather()) === "sun" : battleTerrain() === "electric";
    if (!natural) {
      const item = await consumeHeld(actor, "booster-energy");
      await actor.setFlag(SYSTEM_ID, "boosterEnergy", true);
      await abilityChat(actor, paradox, "PMP.Ability.boosterEnergy", { item });
    }
  }
  // Slow Start: 5 turnos com metade do deslocamento, da iniciativa e do dano corpo a corpo.
  if (keys.has("slow-start") && combat) await actor.setFlag(SYSTEM_ID, "slowStart", { combat: combat.id, turns: 0 });
  for (const k of ENTRY_NOTES) {
    if (keys.has(k)) await abilityChat(actor, k, `PMP.Ability.entry.${k}`);
  }
}

/* -------------------------------------------- */
/*  Ao ser atingido / ao derrubar               */
/* -------------------------------------------- */

/** Depois do dano de um Move: Stamina, Justified, Anger Point, Seed Sower, Cotton Down… e Moxie de quem derrubou. */
export async function stageReactionsAfterHit(target, attacker, { moveType, crit = false, hpBefore = 0, fainted = false } = {}) {
  if (!abilitiesEnabled() || target?.type !== "pokemon") return;
  const keys = abilityKeys(target);
  const hp = target.system.attributes.hp;
  const list = hitReactions(keys, {
    moveType, crit, hpBefore, hpAfter: hp.value, max: hp.max, fainted, terrain: battleTerrain(), weather: battleWeather({ raw: true })
  });
  for (const r of list) {
    if (r.kind === "stages") {
      await stagesTo(target, r.stages, target);
      await abilityCard(target, r.key, [stagesText(r.stages)]);
    } else if (r.kind === "field") {
      await setBattleField({ weather: r.weather, terrain: r.terrain, actorUuid: target.uuid, source: abilityName(target, r.key) });
    } else if (r.kind === "cottonDown") {
      const sys = target.system;
      const dc = 8 + (sys.attributes.prof ?? 2) + (sys.abilities.con?.mod ?? 0);
      const around = nearbyPokemon(target).filter(n => !n.self && alive(n.actor) && n.distance !== null && n.distance <= 6);
      const rolls = [];
      const lines = around.length ? await areaStageSave(target, around, { ability: "con", dc, stages: { spe: -1 }, rolls }) : [T("PMP.Ability.noTargets")];
      await abilityCard(target, "cotton-down", [T("PMP.Ability.saveDC", { ability: T("PMP.Ability.con.abbr"), dc }), ...lines], rolls);
    }
  }
  if (fainted && attacker && attacker !== target) await koStageReactions(attacker);
}

async function koStageReactions(attacker) {
  const keys = abilityKeys(attacker);
  // Battle Bond: derrubou com Move de dano (o Mestre decide se a batalha continua).
  if (keys.has("battle-bond") && !attacker.system.species?.identifier?.includes("ash")) await abilityChat(attacker, "battle-bond", "PMP.Reminder.battle-bond");
  for (const r of koReactions(keys)) {
    if (r.kind === "stages") {
      await stagesTo(attacker, r.stages, attacker);
      await abilityCard(attacker, r.key, [stagesText(r.stages)]);
    } else {
      // Beast Boost: o atributo mais alto (o Mestre aplica).
      const ab = attacker.system.abilities ?? {};
      const best = Object.entries(ab).sort((x, y) => (y[1].value ?? 0) - (x[1].value ?? 0))[0]?.[0];
      await abilityChat(attacker, r.key, `PMP.Ability.note.${r.key}`, { ability: best ? T(CONFIG.PMP.abilities[best]?.label ?? best) : "" });
    }
  }
}

/* -------------------------------------------- */
/*  Turnos                                      */
/* -------------------------------------------- */

/** Início do turno: dano da tempestade de areia / granizo (Prof do próprio). */
export async function weatherStartOfTurn(actor) {
  if (!fieldEnabled() || actor?.type !== "pokemon" || !alive(actor)) return;
  const weather = battleWeather();
  if (!weather) return;
  const dmg = weatherTurnDamage({
    weather, types: actor.system.typeList ?? [], abilityKeys: abilityKeys(actor), prof: actor.system.attributes.prof, heldKeys: heldKeys(actor)
  });
  if (!dmg) return;
  await actor.applyDamage(dmg, { typeless: true });
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="pmp-status-tick">${T("PMP.Field.weatherDamage", { name: esc(actor.name), damage: dmg, field: T(`PMP.Field.weather.${weather}`) })}</p>`
  });
}

/** Fim do turno, antes do dano de status: Hydration e Shed Skin curam. Devolve true se Poison Heal substitui o dano de veneno. */
export async function abilityCuresBeforeStatus(actor) {
  if (!abilitiesEnabled()) return;
  const keys = abilityKeys(actor);
  if (!keys.size) return;
  const list = endTurnAbilityEffects(keys, { weather: abilityWeather(), statuses: [...actor.statuses] });
  for (const e of list) {
    if (e.kind === "cure") {
      for (const s of e.statuses) await actor.toggleStatusEffect(s, { active: false });
      await abilityChat(actor, e.key, "PMP.Ability.cured", { condition: e.statuses.map(s => T(CONFIG.PMP.conditions[s]?.label ?? s)).join(", ") });
    } else if (e.kind === "cureRoll") {
      const r = await d("1d20");
      const ok = r.total >= e.min;
      if (ok) for (const s of e.statuses) await actor.toggleStatusEffect(s, { active: false });
      await abilityChat(actor, e.key, ok ? "PMP.Ability.cured" : "PMP.Ability.notCured",
        { condition: e.statuses.map(s => T(CONFIG.PMP.conditions[s]?.label ?? s)).join(", "), roll: r.total }, [r]);
    }
  }
}

/** Fim do turno, depois do dano de status: Rain Dish, Ice Body, Dry Skin, Solar Power, Speed Boost, Grassy Terrain, Slow Start. */
export async function abilityEndOfTurn(actor, { phase = "all" } = {}) {
  if (!alive(actor)) return;
  const sys = actor.system;
  const on = p => phase === "all" || phase === p;
  if (abilitiesEnabled()) {
    const keys = abilityKeys(actor);
    const entered = actor.getFlag(SYSTEM_ID, "entered");
    const justEntered = !!entered && entered.combat === game.combat?.id && entered.round === game.combat?.round;
    const list = endTurnAbilityEffects(keys, {
      weather: abilityWeather(), statuses: [...actor.statuses], level: sys.details.level, prof: sys.attributes.prof, justEntered
    });
    for (const e of list) {
      if (!alive(actor)) return;
      if (!on({ heal: "heal", damage: "damage", stages: "counters" }[e.kind])) continue;
      if (e.kind === "heal") {
        if (await healActor(actor, e.amount)) await abilityChat(actor, e.key, "PMP.Ability.healed", { amount: e.amount });
      } else if (e.kind === "damage") {
        if (keys.has("magic-guard")) continue;
        await actor.applyDamage(e.amount, { typeless: true });
        await abilityChat(actor, e.key, "PMP.Ability.selfDamage", { amount: e.amount });
      } else if (e.kind === "stages") {
        await stagesTo(actor, e.stages, actor);
        await abilityChat(actor, e.key, "PMP.Ability.stagesSelf", { stages: stagesText(e.stages) });
      }
    }
    const slow = on("counters") ? actor.getFlag(SYSTEM_ID, "slowStart") : null;
    if (slow && slow.combat === game.combat?.id && slow.turns < 5) {
      const turns = slow.turns + 1;
      await actor.setFlag(SYSTEM_ID, "slowStart", { ...slow, turns });
      if (turns >= 5) await abilityChat(actor, "slow-start", "PMP.Ability.slowStartEnds");
    }
  }
  // Grassy Terrain: cura Prof de quem está no chão.
  if (!on("heal")) return;
  const heal = terrainTurnHeal({ terrain: battleTerrain(), grounded: grounded(actor), prof: sys.attributes.prof });
  if (heal && await healActor(actor, heal)) {
    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor }),
      content: `<p class="pmp-status-tick">${T("PMP.Field.terrainHeal", { name: esc(actor.name), amount: heal, field: T("PMP.Field.terrain.grassy") })}</p>`
    });
  }
}

/* -------------------------------------------- */
/*  Iniciativa pelo clima (próxima rodada)      */
/* -------------------------------------------- */

/** Parte da iniciativa que vem do estágio de Velocidade (±Prof por estágio). */
export function speedStageInitiative(actor) {
  const sys = actor?.system;
  if (!sys?.attributes?.stages) return 0;
  return speedModifiers(sys.attributes.stages, sys.attributes.prof).initiative;
}

/**
 * Iniciativa recalculada no início da rodada:
 *  - estágio de Velocidade ganho/perdido depois da rolagem (vale a partir da rodada seguinte; sem o bônus, volta à original);
 *  - Paralisado (metade);
 *  - Swift Swim/Chlorophyll/Sand Rush/Slush Rush (+2×Prof), Surge Surfer (dobro), Slow Start (metade), Quick Feet, Unburden;
 *  - Quick Claw e Lagging Tail.
 */
export async function adjustFieldInitiative(combat) {
  const abil = abilitiesEnabled();
  const statusOn = game.settings.get(SYSTEM_ID, "autoStatusTurnEffects");
  const heldOn = game.settings.get(SYSTEM_ID, "autoHeldItems");
  const stageOn = game.settings.get(SYSTEM_ID, "autoStages");
  const contOn = contEnabled();
  if (!abil && !statusOn && !heldOn && !stageOn && !contOn) return false;
  const weather = abilityWeather(), terrain = battleTerrain();
  const updates = [];
  const plan = [];
  for (const c of combat.combatants) {
    const a = c.actor;
    if (a?.type !== "pokemon" || c.initiative === null || c.initiative === undefined) continue;
    const f = c.getFlag(SYSTEM_ID, "fieldInit");
    // Iniciativa rolada de novo desde o último ajuste: recomeça da nova.
    const applied = f && f.at === c.initiative ? f.applied : 0;
    const base = c.initiative - applied;
    // Estágio de Velocidade: diferença entre o de agora e o que valia quando a iniciativa foi rolada.
    const rolledSpe = c.getFlag(SYSTEM_ID, "rollSpe");
    const speDelta = stageOn && Number.isFinite(rolledSpe) ? speedStageInitiative(a) - rolledSpe : 0;
    const eff = base + speDelta;
    const m = abil ? fieldStatMods(abilityKeys(a), { weather, terrain, prof: a.system.attributes.prof, slowStart: battleFlags(a).slowStart })
      : { initBonus: 0, initDouble: false, initHalf: false };
    // Quick Feet: com status não volátil, iniciativa ×1,5 e sem a redução da paralisia.
    const qf = quickFeet(abilityKeys(a), a.statuses);
    // Paralisado: iniciativa pela metade (para baixo), atualizada no início da rodada seguinte.
    const half = m.initHalf || (statusOn && a.statuses.has("paralyzed") && !qf.ignorePenalty);
    // Tailwind: iniciativa dobrada para o lado do usuário (a partir da rodada seguinte).
    const tail = contOn && tailwindDoubles(a, combat);
    let want = speDelta + m.initBonus + (m.initDouble || tail ? eff : 0) - (half ? eff - paralyzedInitiative(eff) : 0)
      + (qf.active ? Math.floor(eff / 2) : 0)
      // Unburden: +2×Prof depois de perder o item.
      + (abil && battleFlags(a).unburden ? 2 * a.system.attributes.prof : 0);
    plan.push({ c, a, base, applied, want });
  }
  // Quick Claw (d20 ≥ 17: primeiro na rodada) e Lagging Tail (sempre o último).
  if (heldOn) {
    for (const p of plan) {
      const hk = heldKeys(p.a);
      if (!hk.has("quick-claw") && !hk.has("lagging-tail")) continue;
      const others = combat.combatants.filter(o => o.id !== p.c.id && Number.isFinite(o.initiative)).map(o => {
        const q = plan.find(x => x.c.id === o.id);
        return q ? q.base + q.want : o.initiative;
      });
      let claw = false;
      if (hk.has("quick-claw") && !hk.has("lagging-tail")) {
        const r = await d("1d20");
        claw = quickClawActs(r.total);
        await r.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor: p.a }), flavor: `${heldName(p.a, "quick-claw")}: ${T(claw ? "PMP.Extra.quickClawOk" : "PMP.Extra.quickClawFail")}` });
      }
      const value = itemInitiative({ value: p.base + p.want, others, quickClaw: claw, laggingTail: hk.has("lagging-tail") });
      p.want = value - p.base;
    }
  }
  for (const { c, base, applied, want } of plan) {
    if (want === applied) continue;
    updates.push({ _id: c.id, initiative: base + want, [`flags.${SYSTEM_ID}.fieldInit`]: { applied: want, at: base + want } });
  }
  if (!updates.length) return false;
  await combat.updateEmbeddedDocuments("Combatant", updates, { pmpAdjust: true });
  return true;
}

/* -------------------------------------------- */
/*  Saída e fim do combate                      */
/* -------------------------------------------- */

/** Ao voltar para a Pokébola: Regenerator e Natural Cure. */
export async function abilitiesOnRecall(actor) {
  if (!abilitiesEnabled() || actor?.type !== "pokemon") return;
  const keys = abilityKeys(actor, { ignoreGas: true });
  if (keys.has("natural-cure")) await naturalCure(actor);
  if (keys.has("regenerator") && alive(actor)) {
    const amount = regeneratorHeal(actor.system.details.level);
    if (await healActor(actor, amount)) await abilityChat(actor, "regenerator", "PMP.Ability.healed", { amount });
  }
}

async function naturalCure(actor) {
  const list = NON_VOLATILE.filter(s => actor.statuses.has(s));
  if (!list.length) return;
  for (const s of list) await actor.toggleStatusEffect(s, { active: false });
  await abilityChat(actor, "natural-cure", "PMP.Ability.cured", { condition: list.map(s => T(CONFIG.PMP.conditions[s]?.label ?? s)).join(", ") });
}

export function registerAbilityBattle() {
  // Entrou no meio do combate (troca).
  Hooks.on("createCombatant", async combatant => {
    if (!isGM() || !combatant.combat?.started) return;
    const a = combatant.actor;
    if (a?.type === "pokemon") await onEnterBattle(a, combatant.combat);
  });
  Hooks.on("pmp.pokemonRecalled", async actor => {
    if (!isGM()) return;
    await abilitiesOnRecall(actor);
    await formsOnRecall(actor);
  });
}

/** Início do combate: todos entram, do mais rápido ao mais lento (o clima do mais lento fica). Motor de turnos. */
export async function enterAllOnStart(combat) {
  const seen = new Set();
  for (const c of combat.turns) {
    const a = c.actor;
    if (a?.type !== "pokemon" || seen.has(a.id)) continue;
    seen.add(a.id);
    await onEnterBattle(a, combat);
  }
}

/** Fim do combate: Natural Cure. */
export async function abilitiesOnCombatEnd(actor) {
  if (abilitiesEnabled() && actor?.type === "pokemon" && abilityKeys(actor, { ignoreGas: true }).has("natural-cure")) await naturalCure(actor);
}

/* -------------------------------------------- */
/*  Opportunist                                 */
/* -------------------------------------------- */

/** Um Pokémon aumentou um estágio: oponentes com Opportunist a até 12 m aumentam o mesmo. */
export async function opportunistReact(actor, stat, gained) {
  if (!abilitiesEnabled() || actor?.type !== "pokemon" || !(gained > 0)) return;
  for (const p of nearbyPokemon(actor)) {
    if (p.ally || p.self || !p.keys.has("opportunist") || p.distance === null || p.distance > 12) continue;
    await abilityChat(p.actor, "opportunist", "PMP.Ability.stagesSelf", { stages: `+${gained} ${T(CONFIG.PMP.stages[stat])}` });
    const opts = { by: p.actor.uuid, opportunist: true };
    if (p.actor.isOwner) await p.actor.changeStage(stat, gained, opts);
    else await ownerCall(p.actor, "changeStage", stat, gained, opts);
  }
}
