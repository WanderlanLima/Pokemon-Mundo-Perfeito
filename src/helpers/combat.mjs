/**
 * Efeitos de status ligados ao turno (hook updateCombat):
 *  - início do turno: Congelado (d6 para descongelar), contadores;
 *  - fim do turno: Queimado / Envenenado / Gravemente Envenenado (dano), Dormindo (d6 para acordar),
 *    Confuso (duração), fim do período de carência.
 * Só o GM ativo executa, para não duplicar.
 */
import { clearTeamBuff } from "./trainer-classes.mjs";
import { clearCombatMarks } from "./class-combat.mjs";
import { SYSTEM_ID } from "../config.mjs";
import { burnDamage, poisonDamage, badPoisonDamage, thawCheck, wakeCheck } from "../rules/conditions.mjs";
import { tickDynamax, revertMega, endDynamax } from "./battle-forms.mjs";
import { endOfTurnEffects, battleStartStages } from "../rules/held-items.mjs";
import { heldKeys, heldChat, applyStageMap } from "./held-items.mjs";
import { abilityKeys, abilityEndOfTurnCures, clearBattleFlags, abilityChat } from "./abilities.mjs";
import { specialStartOfTurn, specialEndOfTurn } from "./move-special.mjs";
import { extrasEndOfTurn, extrasStartOfTurn, honeyGather } from "./extras.mjs";
import { trapsStartOfTurn, trapsEndOfTurn, releaseTrapsBy } from "./trapping.mjs";
import { fieldEffectsEndOfTurn, fieldEffectsNewRound, fieldEffectsCombatEnd } from "./field-effects.mjs";
import { earlyBird } from "../rules/extras.mjs";
import { poisonHealAmount } from "../rules/abilities.mjs";
import { abilityCuresBeforeStatus, abilityEndOfTurn, weatherStartOfTurn, abilitiesOnCombatEnd } from "./ability-battle.mjs";
import { formsStartOfTurn, formsEndOfTurn, formsOnCombatEnd } from "./forms.mjs";
import { harvestEndOfTurn, berriesOnCombatEnd } from "./berries.mjs";
import { clearBattleField, battleWeather } from "./battlefield.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

async function d(formula) {
  const r = new foundry.dice.Roll(formula);
  await r.evaluate();
  return r;
}

async function say(actor, key, data, rolls = []) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="pmp-status-tick">${T(key, { name: actor.name, ...data })}</p>`,
    rolls
  });
}

function bump(actor, status) {
  const turns = { ...(actor.system.attributes.statusTurns ?? {}) };
  turns[status] = (turns[status] ?? 0) + 1;
  return turns;
}

/** Fim do turno do combatente. */
export async function endOfTurn(actor) {
  if (actor?.type !== "pokemon" || actor.system.attributes.hp.value <= 0) return;
  await tickDynamax(actor);
  const prof = actor.system.attributes.prof;
  // Passivas que curam o status de que são imunes (Immunity, Limber, Own Tempo…), antes do dano da condição.
  await abilityEndOfTurnCures(actor);
  // Hydration (chuva) e Shed Skin (d20 ≥ 15) curam antes do dano de queimadura/veneno.
  await abilityCuresBeforeStatus(actor);
  const st = actor.statuses;
  let turns = { ...(actor.system.attributes.statusTurns ?? {}) };
  const keys = abilityKeys(actor);

  // Magic Guard: sem dano indireto. Heatproof: queimadura causa ½ Prof (mín. 1).
  if (st.has("burned") && keys.has("magic-guard")) {
    // sem dano
  } else if (st.has("burned")) {
    const dmg = keys.has("heatproof") ? Math.max(1, Math.floor(prof / 2)) : burnDamage(prof);
    await actor.applyDamage(dmg, { typeless: true });
    await say(actor, "PMP.Status.burnTick", { damage: dmg });
  }
  const poisonHeal = poisonHealAmount(keys, { statuses: [...st], level: actor.system.details.level });
  if (poisonHeal) {
    // Poison Heal: cura em vez de sofrer o dano do veneno.
    const hp = actor.system.attributes.hp;
    if (hp.value < hp.max) {
      await actor.applyDamage(-poisonHeal);
      await abilityChat(actor, "poison-heal", "PMP.Ability.healed", { amount: poisonHeal });
    }
    if (st.has("badlyPoisoned")) turns.badlyPoisoned = (turns.badlyPoisoned ?? 0) + 1;
  } else if (keys.has("magic-guard")) {
    // Magic Guard: sem dano de envenenamento.
  } else if (st.has("badlyPoisoned")) {
    turns.badlyPoisoned = (turns.badlyPoisoned ?? 0) + 1;
    const dmg = badPoisonDamage(prof, turns.badlyPoisoned);
    await actor.applyDamage(dmg, { typeless: true });
    await say(actor, "PMP.Status.poisonTick", { damage: dmg });
  } else if (st.has("poisoned")) {
    const dmg = poisonDamage(actor.system.details.level);
    await actor.applyDamage(dmg, { typeless: true });
    await say(actor, "PMP.Status.poisonTick", { damage: dmg });
  }
  if (actor.system.attributes.hp.value <= 0) return;

  if (st.has("asleep")) {
    // Early Bird: o sono conta uma rodada a mais e a rolagem tem vantagem.
    const eb = earlyBird(keys);
    turns.asleep = (turns.asleep ?? 0) + eb.step;
    const r = await d(eb.formula);
    if (wakeCheck(turns.asleep, r.total)) {
      await actor.setStatusTurns(turns);
      await actor.removeCondition("asleep");
      await say(actor, "PMP.Status.woke", { roll: r.total }, [r]);
      turns = { ...(actor.system.attributes.statusTurns ?? {}) };
    } else {
      await say(actor, "PMP.Status.stillAsleep", { roll: r.total }, [r]);
    }
  }
  if (st.has("drowsy")) turns.drowsy = (turns.drowsy ?? 0) + 1;
  if (st.has("confused")) {
    turns.confused = (turns.confused ?? 0) + 1;
    if (turns.confused >= (turns.confusedDuration ?? 99)) {
      await actor.setStatusTurns(turns);
      await actor.removeCondition("confused");
      await say(actor, "PMP.Status.confusionEnds");
      turns = { ...(actor.system.attributes.statusTurns ?? {}) };
    }
  }
  // Atordoado fora do próprio turno: até o fim deste turno. No próprio turno: até o início do próximo.
  if (st.has("stunned") && !turns.stunnedOwnTurn) {
    await actor.removeCondition("stunned");
    turns = { ...(actor.system.attributes.statusTurns ?? {}) };
  }
  await actor.setStatusTurns(turns);
  await heldEndOfTurn(actor);
  // Rain Dish, Ice Body, Dry Skin, Solar Power, Speed Boost, Grassy Terrain, contador do Slow Start.
  await abilityEndOfTurn(actor);
  // Hunger Switch, Power Construct, Harvest.
  await formsEndOfTurn(actor);
  await harvestEndOfTurn(actor);

  // Fim do período de carência ("até o final de seu próximo turno").
  const grace = actor.effects.find(e => e.statuses?.has("gracePeriod"));
  if (grace) {
    const until = grace.getFlag(SYSTEM_ID, "graceUntilRound") ?? 0;
    if ((game.combat?.round ?? 0) >= until) await grace.delete();
  }
}

/** Itens segurados no fim do turno: Leftovers, Black Sludge, Flame Orb, Toxic Orb. */
async function heldEndOfTurn(actor) {
  const keys = heldKeys(actor);
  if (!keys.size || actor.system.attributes.hp.value <= 0) return;
  const effects = endOfTurnEffects(keys, {
    types: actor.system.typeList ?? [], prof: actor.system.attributes.prof, level: actor.system.details.level
  });
  for (const e of effects) {
    if (e.heal) {
      if (actor.system.attributes.hp.value >= actor.system.attributes.hp.max) continue;
      await actor.applyDamage(-e.heal);
      await heldChat(actor, e.key, "PMP.Held.healed", { amount: e.heal });
    } else if (e.damage) {
      await actor.applyDamage(e.damage, { typeless: true });
      await heldChat(actor, e.key, "PMP.Held.damaged", { amount: e.damage });
    } else if (e.condition && !actor.statuses.has(e.condition)) {
      if (await actor.applyCondition(e.condition)) {
        await heldChat(actor, e.key, "PMP.Held.condition", { condition: T(CONFIG.PMP.conditions[e.condition]?.label ?? e.condition) });
      }
    }
  }
}

/** Início do turno do combatente. */
export async function startOfTurn(actor) {
  if (actor?.type !== "pokemon" || actor.system.attributes.hp.value <= 0) return;
  // Tempestade de areia / granizo de batalha: dano igual à Prof no início do turno.
  await weatherStartOfTurn(actor);
  if (actor.system.attributes.hp.value <= 0) return;
  // Atordoado no próprio turno anterior (ou falha da paralisia): termina agora.
  const stunTurns = actor.system.attributes.statusTurns ?? {};
  if (stunTurns.stunnedOwnTurn) {
    if (actor.statuses.has("stunned")) await actor.removeCondition("stunned", { grace: stunTurns.stunnedOwnTurn !== 2 });
    const next = { ...(actor.system.attributes.statusTurns ?? {}) };
    delete next.stunnedOwnTurn;
    await actor.setStatusTurns(next);
  }
  // Schooling, Truant.
  await formsStartOfTurn(actor);
  if (actor.statuses.has("frozen")) {
    const turns = bump(actor, "frozen");
    await actor.setStatusTurns(turns);
    const r = await d("1d6");
    if (thawCheck(turns.frozen, r.total)) {
      await actor.removeCondition("frozen");
      await say(actor, "PMP.Status.thawed", { roll: r.total }, [r]);
    } else {
      await say(actor, "PMP.Status.stillFrozen", { roll: r.total, need: 7 - turns.frozen }, [r]);
    }
  }
}

/** Hook updateCombat: detecta troca de turno e chama fim/início. */
export function registerCombatHooks() {
  Hooks.on("updateCombat", async (combat, changed, options) => {
    if (!game.users.activeGM?.isSelf || options?.pmpSkipTurnEffects) return;
    if (!("turn" in changed) && !("round" in changed)) return;
    // Efeitos "até o seu próximo turno" do Treinador (Mentor, Espírito…) terminam agora.
    const starting = combat.combatant?.actor;
    if (starting && starting.type !== "pokemon") {
      const buff = starting.getFlag(SYSTEM_ID, "teamBuff");
      const sameMoment = buff?.combatId === combat.id && buff?.round === combat.round && buff?.turn === combat.turn;
      if (buff && !sameMoment) await clearTeamBuff(starting);
    }
    // Encrenca em Dobro: "atacado com vantagem" acaba no início do próximo turno do exposto.
    if (starting?.getFlag(SYSTEM_ID, "exposed")) {
      const e = starting.getFlag(SYSTEM_ID, "exposed");
      if (!(e.round === combat.round && e.turn === combat.turn)) await starting.unsetFlag(SYSTEM_ID, "exposed");
    }
    // Efeitos especiais dos Moves: proteções, Endure, recarga e ação perdida.
    {
      const prev = options?.pmpPrevious?.combatantId ?? combat.previous?.combatantId;
      if (prev && (prev !== combat.combatant?.id || "round" in changed)) {
        await specialEndOfTurn(combat.combatants.get(prev)?.actor);
        await trapsEndOfTurn(combat.combatants.get(prev)?.actor);
        // Leech Seed, Nightmare, Curse, redemoinhos, contagem de Taunt/Encore/Disable.
        await fieldEffectsEndOfTurn(combat.combatants.get(prev)?.actor);
      }
      // Barreiras e redemoinhos vencidos.
      if ("round" in changed) await fieldEffectsNewRound(combat);
      await specialStartOfTurn(combat.combatant?.actor);
      await trapsStartOfTurn(combat.combatant?.actor);
    }
    if (!game.settings.get(SYSTEM_ID, "autoStatusTurnEffects")) return;
    // Combatente que terminou o turno: pelas opções (mesmo cliente) ou por combat.previous.
    const prevId = options?.pmpPrevious?.combatantId ?? combat.previous?.combatantId;
    if (prevId && (prevId !== combat.combatant?.id || "round" in changed)) {
      const c = combat.combatants.get(prevId);
      if (c?.actor) await endOfTurn(c.actor);
      if (c?.actor) await extrasEndOfTurn(c.actor);
    }
    const current = combat.combatant;
    if (current?.actor) await startOfTurn(current.actor);
    if (current?.actor) await extrasStartOfTurn(current.actor, battleWeather());
  });
  // Guarda o combatente anterior antes da mudança.
  Hooks.on("preUpdateCombat", (combat, changed, options) => {
    if (("turn" in changed) || ("round" in changed)) {
      options.pmpPrevious = { combatantId: combat.combatant?.id ?? null };
    }
  });
  // Entrada em batalha: Lucky Punch (Chansey) e Stick (Farfetch'd).
  Hooks.on("createCombatant", async combatant => {
    if (!game.users.activeGM?.isSelf) return;
    const a = combatant.actor;
    if (a?.type !== "pokemon") return;
    const res = battleStartStages(heldKeys(a), a.system.species?.identifier ?? "");
    if (!res) return;
    await applyStageMap(a, res.stages);
    await heldChat(a, res.key, "PMP.Held.battleStart");
  });
  // Fim de combate: status voláteis terminam; Gravemente Envenenado vira Envenenado; estágios zeram.
  Hooks.on("deleteCombat", async combat => {
    if (!game.users.activeGM?.isSelf) return;
    for (const c of combat.combatants) {
      const a = c.actor;
      if (a && a.type !== "pokemon") await clearTeamBuff(a);
      // Analista, Preparação Estratégica e Encrenca em Dobro valem até o fim do combate.
      await clearCombatMarks(a);
      if (a?.type === "pokemon") await clearCombatMarks(a.system.trainerActor);
      if (a?.type !== "pokemon") continue;
      for (const s of ["confused", "stunned", "charmed", "gracePeriod"]) if (a.statuses.has(s)) await a.toggleStatusEffect(s, { active: false });
      if (a.statuses.has("badlyPoisoned")) {
        await a.toggleStatusEffect("badlyPoisoned", { active: false });
        await a.toggleStatusEffect("poisoned", { active: true });
      }
      await a.resetStages();
      if (a.system.battle.mega) await revertMega(a);
      if (a.system.battle.dynamax.active) await endDynamax(a);
      if (a.system.battle.terastal) await a.update({ "system.battle.terastal": false });
      if (a.getFlag(SYSTEM_ID, "choiceLock")) await a.unsetFlag(SYSTEM_ID, "choiceLock");
      // Prisões (e a condição de agarrão que vinha delas).
      await releaseTrapsBy(a);
      // Passivas: Flash Fire, carga elétrica e Disguise valem por combate. Natural Cure cura ao fim do combate.
      await clearBattleFlags(a);
      if (a.getFlag(SYSTEM_ID, "abilityOnce")) await a.unsetFlag(SYSTEM_ID, "abilityOnce");
      await abilitiesOnCombatEnd(a);
      await formsOnCombatEnd(a);
      await berriesOnCombatEnd(a);
      await honeyGather(a);
    }
    // O clima e o terreno de batalha acabam com o combate; barreiras e armadilhas também.
    await clearBattleField();
    await fieldEffectsCombatEnd();
  });
}
