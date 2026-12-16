/**
 * Fluxo de uso de Move: verificações de status/lealdade → card no chat → ataque → dano por alvo
 * (STAB, crítico, amplificação, estágios, queimadura, efetividade) → aplicar dano, estágios, condições.
 * Cada passo automático pode ser desligado nas Configurações.
 */
import { SIZE_MOVES, sizeMoveDice } from "../rules/size-moves.mjs";
import { featsAfterAttack } from "../helpers/combat-actions.mjs";
import { utilityBeforeUse, utilityOnUse, utilitySaveFail, utilityOnHit, utilityMoveType, attackHelpOf, holdHandsAC, helpingDamageOf, consumeAttackHelp, consumeDamageHelp, identifiedOf, sportsFactor } from "../helpers/move-utility.mjs";
import { helpingHandDice } from "../rules/move-utility.mjs";
import { transformerOf } from "../helpers/transformer.mjs";
import { contEnabled, contOnUse, contOnAttack, contOnSaveFail, contOnDamaged, contBlocksMove, contDiceMult, contAfterDamageRoll, laserReady, lockedOn, luckyChantShields } from "../helpers/continuous-moves.mjs";
import { attackConditions, attackPosition, savePosition, isFlying } from "../helpers/condition-effects.mjs";
import { combineModes } from "../rules/condition-effects.mjs";
import { submergedFireFactor } from "../rules/position.mjs";
import { actionsEnabled, moveActionKind, spendAction } from "../helpers/actions.mjs";
import { pokemonEffects } from "../helpers/trainer-classes.mjs";
import {
  attackMods, consumeLessons, onFumble, saveMods, damageExtras, payDamageExtras, damageBonusAgainst, disciplinedAmount
} from "../helpers/class-combat.mjs";
import { pool, spend } from "../helpers/class-actions.mjs";
import { SYSTEM_ID } from "../config.mjs";
import { renderTemplate, messageOptions } from "../helpers/compat.mjs";
import { buildDamage, damageFormula, resolveDamage, zMoveDice, maxMoveDice, maxOf, maxMoveSplashDC } from "../rules/damage.mjs";
import { effectiveness, effectivenessLabel, hasStab } from "../rules/types.mjs";
import {
  attackerDamageBonus, defenderDamageReduction, accuracyBonus, critRange, saveFumbleRange
} from "../rules/stages.mjs";
import { loyaltyObeyTarget } from "../rules/pokemon.mjs";
import { paralysisFails, confusionFails, confusionDamage, charmFails, blocksMoves, drowsyCanUseMoves, drowsyTurn, NON_VOLATILE } from "../rules/conditions.mjs";
import { d20Term } from "../rules/core.mjs";
import { weatherBoosts, weatherRangedDisadvantage, WEATHER } from "../rules/weather.mjs";
import {
  attackerModifiers, defenderModifiers, onHitTriggers, lifeOrbRecoil, shellBellHeal
} from "../rules/held-items.mjs";
import { heldKeys, heldName, consumeHeld, heldChat, applyStageMap } from "../helpers/held-items.mjs";
import {
  effectiveMoveType, attackerAbilityMods, defenderAbilityMods, effectiveDefenderKeys, abilityEffectiveness, attackPairMods,
  damagePairMods, auraAttackMods, auraTargetMods, plusMinus, hasSecondaryEffect, moveTags, SOUND_MOVES
} from "../rules/abilities.mjs";
import {
  abilityKeys, abilityName, abilityChat, nearbyPokemon, areAllies, faintedTeammates, battleFlags, afterDamageReactions,
  stenchOnAttack, toxicChainOnSave
} from "../helpers/abilities.mjs";
import { evasionBonus } from "../rules/stages.mjs";
import { fieldDamageMods, fieldTargetReduction, windsEffectiveness, fieldAutoHit, BATTLE_TERRAINS, fieldNoSave } from "../rules/battlefield.mjs";
import { battleWeather, battleTerrain, abilityWeather, naturalWeather, grounded, fieldFromMove, fieldEnabled } from "../helpers/battlefield.mjs";
import { stageReactionsAfterHit, stagesTo } from "../helpers/ability-battle.mjs";
import { dueEffects, hasDue, mergeDue, isManual, needsRoll, rollPasses, envMatches, acupressurePick, acupressureMaxed } from "../rules/move-effects.mjs";
import { moveEffects, moveEffectsEnabled, moveEffectsSync, currentEnv } from "../helpers/move-effects.mjs";
import { formsBeforeMove, moveReminderText } from "../helpers/forms.mjs";
import {
  FIXED_HITS, fixedHitsDice, extraHits, multiHitDie, parentalBondDice, parseDice, fixedDamage, isFixedDamage, FIXED_DAMAGE,
  OHKO, NON_LETHAL, PREP_STAGES
} from "../rules/move-special.mjs";
import { majestyBlocks, afterMoveUsed, afterMoveDamage } from "../helpers/extras.mjs";
import { applyTrapMove, forcedSwitch, batonPassStore } from "../helpers/trapping.mjs";
import { plateTypeOf } from "../helpers/variable-moves.mjs";
import { variableFor, variableDiceAt, variableFails, afterVariableMove, beforeVariableMove, terrainBlocks } from "../helpers/variable-moves.mjs";
import { sunAccuracyPenalty } from "../rules/variable-moves.mjs";
import {
  limitsBlock, recordLastMove, fieldEffectsOnUse, fieldEffectsOnSaveFail, fieldEffectsOnHit, barrierDamageFactor,
  markHazardTemplate, curseAsGhost
} from "../helpers/field-effects.mjs";
import {
  specialEnabled, priorityOf, chargeBeforeMove, markLockout, lockoutBlocks, activateProtection, protectionFilter, reportProtected,
  recordReceived, recoilAndDrain, ohkoOnHit, selfSwitchPrompt
} from "../helpers/move-special.mjs";
import { berriesOnHit, leppaOnEmpty } from "../helpers/berries.mjs";
import { ownerCall } from "../helpers/socket.mjs";
import { moveCardExtras, featAttackBonus, featDamageFields, terrainDamage, POWER } from "../helpers/pokemon-feats.mjs";
import { helpFor, consumeHelp, revealHidden } from "../helpers/combat-actions.mjs";
import { startConcentration, finishConcentration, breakConcentration } from "../helpers/concentration.mjs";
import { bewitchedBlocks } from "../helpers/human-conditions.mjs";
import { bossHas, bossDecide, bossOf } from "../helpers/bosses.mjs";
import { actionValue, armorTurnsMiss, doubleDice } from "../rules/bosses.mjs";
import { solidBlocksDig, terrainEnabled, emergedNow, terrainDamageFactor, terrainAfterHit } from "../helpers/terrain.mjs";
import {
  trainerOptionEffects, typeMasterDieAvailable, markTypeMasterDie, guidanceOnAttack, guidanceOnSave, grapplerAdvantage
} from "../helpers/trainer-options.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const setting = key => game.settings.get(SYSTEM_ID, key);
const NON_VOLATILE_SET = new Set(NON_VOLATILE);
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
  // Passivas: tipo efetivo (Pixilate, Normalize, Liquid Voice…).
  const abilKeys = abilityKeys(actor);
  // Tipo variável: Judgment (Placa), Techno Blast (Drive), Weather Ball, Terrain Pulse, Natural Gift (berry)…
  const variable = !override && specialEnabled() ? variableFor(actor, item) : null;
  const typed = effectiveMoveType(abilKeys, { moveType: variable?.type ?? sys.moveType, moveName: item.name, damaging: damaging && !sys.damage.healing, hangry: !!actor.getFlag?.(SYSTEM_ID, "hangry") });
  const moveType = utilityMoveType(actor, typed.type);
  let stab = setting("autoStab") && damaging && !sys.damage.healing && hasStab(moveType, userTypes, tera);
  // Tera Tipo igual a um tipo original: +1 dado a cada 2 dados (2 Pontos de Amplificação extras).
  let teraBoost = !!tera && tera === moveType && userTypes.includes(moveType) && damaging;
  const acc = setting("autoStages") ? accuracyBonus(stages) : 0;
  let dc = null;
  if (sys.save.ability) {
    const base = setting("saveDCMode") === "stated" && sys.save.statedBase ? sys.save.statedBase : 8 + prof;
    dc = base + mod + acc + (sys.save.dcMod ?? 0);
  }
  if (override?.splash) dc = maxMoveSplashDC(mod);
  // Habilidades de Classe do Treinador (Treinador Ás, Mentor, Espírito, Somos Uma Equipe…).
  const classFx = actor.type === "pokemon" ? pokemonEffects(actor) : pokemonEffects(null);
  const held = attackerModifiers(heldKeys(actor), {
    moveType, melee, ranged: !melee, moveName: item.name, species: asys.species?.identifier ?? "",
    prof, damaging: damaging && !sys.damage.healing, plateType: plateTypeOf(actor)
  });
  if (dc !== null) dc += held.dcBonus;
  // Clima para as Passivas: o de batalha (Rain Dance, Drizzle…), senão o natural. Terreno de batalha.
  const weatherNow = abilityWeather();
  const terrainNow = battleTerrain();
  const abil = attackerAbilityMods(abilKeys, {
    moveType, moveName: item.name, melee, damaging: damaging && !sys.damage.healing,
    hp: asys.attributes?.hp?.value, hpMax: asys.attributes?.hp?.max, statuses: actor.statuses,
    stab, teraBoost, diceAt17: override ? null : (variable?.dice ? variableDiceAt(item, 17) : sys.diceAt(17)), dice: override?.dice ?? variable?.dice ?? sys.diceAt(level), weather: weatherNow, terrain: terrainNow,
    flags: battleFlags(actor), lastInInitiative: !!game.combat?.started && game.combat.turns.at(-1)?.actor?.id === actor.id,
    faintedAllies: abilKeys.has("supreme-overlord") ? faintedTeammates(actor) : 0, prof,
    hasSecondary: hasSecondaryEffect(moveEffectsSync(item), item.name)
  });
  if (typed.ampPoints) { abil.ampPoints += typed.ampPoints; abil.sources.unshift(typed.source); }
  // Weather Ball com clima e Terrain Pulse no terreno: dados dobrados.
  if (variable?.doubleDice) abil.doubleDice = true;
  stab = abil.stab;
  teraBoost = abil.teraBoost;
  // Auras de quem está em campo (Battery, Power Spot, Steely Spirit, Plus/Minus, Dark/Fairy Aura, Ruin).
  const near = abilKeys.size || actor.type === "pokemon" ? nearbyPokemon(actor) : [];
  const aura = damaging && !sys.damage.healing ? auraAttackMods(near, { moveType, melee, weather: weatherNow }) : { ampPoints: 0, redPoints: 0, sources: [] };
  // Clima e terreno de batalha no dano (Rain Dance, Sunny Day, Terrains…).
  const field = damaging && !sys.damage.healing
    ? fieldDamageMods({ weather: umbrellaWeather(actor, battleWeather()), terrain: terrainNow, moveType, moveName: item.name, userGrounded: grounded(actor) })
    : { ampPoints: 0, halvings: 0, noEffect: false, sources: [] };
  const pm = damaging && !sys.damage.healing ? plusMinus(abilKeys, aura.plusMinusPartner, { melee }) : 0;
  if (pm) { aura.ampPoints += pm; aura.sources.push(abilKeys.has("plus") ? "plus" : "minus"); }
  // Victory Star: +1 no acerto e na CD (dele e dos aliados em batalha).
  const star = abilKeys.has("victory-star") || near.some(n => n.ally && !n.self && n.keys.has("victory-star")) ? 1 : 0;
  if (dc !== null) dc += abil.dcBonus + star;
  // Mestre do Tipo (+2 acerto/dano, +2 com STAB) e Pequeno Grande (+1 acerto/CD, + ½ Prof no dano).
  const options = trainerOptionEffects(actor);
  if (dc !== null) dc += options.dc;
  // Move aprimorado pelo Tutor Mestre: +2 no acerto (ou na CD, se não tiver acerto).
  const enhanced = setting("autoClassEffects") && !!item.getFlag?.(SYSTEM_ID, "enhanced");
  const enhancedAttack = enhanced && !!attackKind ? 2 : 0;
  if (enhanced && !attackKind && dc !== null) dc += 2;
  // Clima natural (tabela d100): não vale com clima de batalha ou Cloud Nine/Air Lock.
  const weather = naturalWeather();
  const weatherBoost = !!weather && damaging && weatherBoosts(weather, moveType);
  const weatherDisadvantage = !!weather && !melee && !!attackKind && weatherRangedDisadvantage(weather)
    && !(WEATHER[weather].ignores ?? []).some(t => userTypes.includes(t));
  return {
    level, prof, mod, ability: best?.key ?? null, melee, stab, teraBoost, dc, attackKind, weatherBoost, weatherDisadvantage,
    moveType, abil, aura, field, abilKeys: [...abilKeys],
    special: sys.category !== "standard", baseName: override?.baseName ?? null,
    attackBonus: mod + prof + acc + held.attackBonus + classFx.attack + enhancedAttack + featAttackBonus(actor) + options.attack
      + abil.attackBonus + star + (fieldEnabled() ? sunAccuracyPenalty(sys.identifier, battleWeather()) : 0),
    accuracy: acc,
    classFx,
    trainerOptions: options,
    critMin: Math.min(critRange(stages), sys.effects.crit19 ? 19 : 20) - held.critBonus - abil.critBonus,
    held,
    saveFumbleMax: saveFumbleRange(stages),
    // Future Sight (ataque e dano depois) e Doom Desire (dano depois): o card do uso não oferece rolar agora.
    delayed: contEnabled() && ["future-sight", "doom-desire"].includes(sys.identifier) ? sys.identifier : null,
    dice: override?.dice ?? variable?.dice ?? sys.diceAt(level),
    variable: variable ? { source: variable.source, berry: variable.berry ?? null, fail: variable.fail ?? null } : null,
    // Efeitos especiais: identificador, prioridade e dano fixo (Seismic Toss, Counter…).
    id: sys.identifier || "",
    priority: priorityOf(item),
    fixed: !override && isFixedDamage(sys.identifier) && specialEnabled()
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
  // Recarga (Hyper Beam…) e ação perdida (Protect, Counter…).
  // Dazzling / Queenly Majesty de inimigos próximos: sem Moves de ação bônus ou reação.
  const locked = lockoutBlocks(actor, item) ?? majestyBlocks(actor, item) ?? limitsBlock(actor, item) ?? contBlocksMove(actor, item) ?? terrainBlocks(actor, item) ?? variableFails(actor, item);
  if (locked) {
    await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: locked })}</p>`);
    return false;
  }
  const statuses = actor.statuses ?? new Set();
  const turns = actor.system.attributes.statusTurns ?? {};

  if (setting("autoStatusTurnEffects")) {
    const blocked = blocksMoves([...statuses], item.system.identifier ?? "");
    if (blocked) {
      await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: T(CONFIG.PMP.conditions[blocked]?.label ?? blocked) })}</p>`);
      return false;
    }
    // Confuso: não pode realizar reações.
    if (statuses.has("confused") && item.system.activation?.type === "reaction") {
      await chat(actor, `<p class="pmp-fail">${T("PMP.Move.confusedNoReaction", { name: actor.name })}</p>`);
      return false;
    }
    if (statuses.has("drowsy") && game.combat?.started && !drowsyCanUseMoves(drowsyTurn(turns.drowsy))) {
      await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: T("PMP.Condition.drowsy") })}</p>`);
      return false;
    }
    if (statuses.has("paralyzed")) {
      const r = await quickRoll("1d4");
      if (paralysisFails(r.total)) {
        await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: `${T("PMP.Condition.paralyzed")} (1d4 = 1)` })} ${T("PMP.Move.paralysisStun")}</p>`, [r]);
        // Fica incapacitado e impedido até o início do próximo turno (sem período de carência depois).
        if (game.combat?.started && actor.isOwner && !statuses.has("stunned")) {
          await actor.applyCondition("stunned", { force: true });
          await actor.setStatusTurns({ ...(actor.system.attributes.statusTurns ?? {}), stunnedOwnTurn: 2 });
        }
        return "lose";
      }
    }
    if (statuses.has("confused")) {
      // Mente (Guru 5): rola 2× e fica com o melhor (o menor, já que 5–6 falha).
      const r = await quickRoll(pokemonEffects(actor).confusionBestOf2 ? "2d6kl" : "1d6");
      if (confusionFails(r.total)) {
        const dmg = confusionDamage(actor.system.details.level, actor.system.abilities.str.mod);
        // Confuso (p. 70): perde a concentração antes do dano.
        await breakConcentration(actor, "confused");
        await actor.applyDamage(dmg, { typeless: true });
        await chat(actor, `<p class="pmp-fail">${T("PMP.Move.confusedHit", { name: actor.name, roll: r.total, damage: dmg })}</p>`, [r]);
        return "consume";
      }
    }
    if (statuses.has("charmed")) {
      const r = await quickRoll("1d4");
      if (charmFails(r.total)) {
        await chat(actor, `<p class="pmp-fail">${T("PMP.Move.failedStatus", { name: actor.name, reason: `${T("PMP.Condition.charmed")} (1d4 = ${r.total})` })}</p>`, [r]);
        return "consume";
      }
    }
  }

  if (setting("autoLoyaltyCheck")) {
    const target = loyaltyObeyTarget(actor.system.details.effectiveLoyalty ?? actor.system.details.loyalty);
    if (target > 0) {
      const r = await quickRoll("1d20");
      if (r.total <= target) {
        await chat(actor, `<p class="pmp-fail">${T("PMP.Move.disobeyed", { name: actor.name, roll: r.total, target })}</p>`, [r]);
        return "consume";
      }
    }
  }
  return true;
}

/**
 * Itens segurados antes do Move: Choice Band/Specs/Scarf prendem o Pokémon ao primeiro Move
 * usado no combate; Assault Vest só deixa usar Moves de dano.
 */
async function heldMoveChecks(actor, item) {
  if (actor.type !== "pokemon") return true;
  // Gorilla Tactics: só o primeiro Move escolhido no combate (não vale em Dynamax).
  if (abilityKeys(actor).has("gorilla-tactics") && game.combat?.started && !actor.system.battle?.dynamax?.active) {
    const lock = actor.getFlag(SYSTEM_ID, "choiceLock");
    if (lock?.combat === game.combat.id && lock.move !== item.name) {
      ui.notifications.warn(T("PMP.Held.choiceLocked", { name: actor.name, item: abilityName(actor, "gorilla-tactics"), move: lock.move }));
      return false;
    }
    if (lock?.combat !== game.combat.id) await actor.setFlag(SYSTEM_ID, "choiceLock", { combat: game.combat.id, move: item.name });
  }
  const keys = heldKeys(actor);
  if (!keys.size) return true;
  if (keys.has("assault-vest") && !item.system.hasDamage) {
    ui.notifications.warn(T("PMP.Held.assaultVestBlocks", { name: actor.name, item: heldName(actor, "assault-vest") }));
    return false;
  }
  const choice = ["choice-band", "choice-specs", "choice-scarf"].find(k => keys.has(k));
  if (choice && game.combat?.started) {
    const lock = actor.getFlag(SYSTEM_ID, "choiceLock");
    if (lock?.combat === game.combat.id && lock.move !== item.name) {
      ui.notifications.warn(T("PMP.Held.choiceLocked", { name: actor.name, item: heldName(actor, choice), move: lock.move }));
      return false;
    }
    if (lock?.combat !== game.combat.id) await actor.setFlag(SYSTEM_ID, "choiceLock", { combat: game.combat.id, move: item.name });
  }
  return true;
}

/** Usa o Move: verificações, PP e card. */
export async function useMove(item, { event, kinds: forceKinds = null, skipPP = false } = {}) {
  const actor = item.actor;
  if (!actor) return item.toChat();
  const sys = item.system;

  const releasing = actor.getFlag?.(SYSTEM_ID, "charging")?.id === sys.identifier && !!sys.identifier;
  if (setting("autoPP") && sys.pp.max > 0 && sys.pp.value <= 0 && !releasing && !skipPP && !sys.ppUnlimited) {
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
  if (!(await heldMoveChecks(actor, item))) return null;
  // Enfeitiçado: não mira quem o enfeitiçou com Move nocivo (p. 70).
  const bew = (sys.hasDamage || sys.attack || sys.save?.ability) ? bewitchedBlocks(actor, currentTargets().map(t => t.actor)) : null;
  if (bew) {
    ui.notifications.warn(T("PMP.Human.bewitchedBlocks", { name: actor.name, target: bew.name }));
    return null;
  }
  // Powder, Imprison, Follow Me/Rage Powder, Magic Coat, Snatch.
  if (!(await utilityBeforeUse(actor, item, currentTargets().map(t => t.actor)))) return null;
  // Terreno sólido: Dig não funciona (p. 51).
  if (solidBlocksDig(actor, sys.identifier)) {
    ui.notifications.warn(T("PMP.Terrain.solidDig", { name: actor.name }));
    return null;
  }
  // Escavado: Moves com linha de visão só emergindo (o Mestre decide).
  if (actor.statuses?.has("burrowed") && !sys.range?.self && terrainEnabled()) {
    ui.notifications.warn(T("PMP.Terrain.burrowedMove", { name: actor.name }));
  }
  // Ação compartilhada que o Move gasta (padrão, bônus ou reação; Quick Attack 10+ pergunta).
  // Ataque de oportunidade e Move preparado: usados como reação.
  const kinds = actor.type === "pokemon" && actionsEnabled() && game.combat?.started ? (forceKinds ?? await moveActionKind(actor, item)) : [];
  if (kinds === null) return null;
  const checks = await preMoveChecks(actor, item);
  if (checks !== true) {
    // Confusão, encanto e desobediência gastam a ação; a falha da paralisia já tirou todas (Atordoado).
    if (checks === "consume") for (const k of kinds) await spendAction(actor, k);
    return null;
  }
  for (const k of kinds) await spendAction(actor, k);
  // Moves de dois turnos (Solar Beam, Fly…): o primeiro uso prepara e termina aqui.
  const charge = await chargeBeforeMove(actor, item);
  // Concentração: o Move em preparo executado encerra; um Move de concentração começa (e quebra o anterior).
  if (charge.release) await finishConcentration(actor, sys.identifier);
  else if (sys.concentration && !charge.instant && game.combat?.started) {
    await startConcentration(actor, { id: sys.identifier, name: item.name, itemId: item.id, duration: sys.duration });
  }
  if (!charge.go) {
    if (charge.prepared && PREP_STAGES.has(sys.identifier) && moveEffectsEnabled()) {
      const eff = await moveEffects(item);
      const due = dueEffects(eff, "use", [], dueOptions(actor));
      due.targets = [];
      await applyEffectsDue(actor, item, eff, due);
    }
    return null;
  }
  // Pressure: Move com alvo direto (sem área) num Pokémon com Pressure gasta 2 PP.
  const pressure = !sys.area.shape && currentTargets().some(({ actor: t }) => abilityKeys(t).has("pressure") && !areAllies(actor, t));
  if (setting("autoPP") && sys.pp.max > 0 && !charge.skipPP && !skipPP && !sys.ppUnlimited) {
    await item.update({ "system.pp.value": Math.max(0, sys.pp.value - (pressure ? 2 : 1)) });
    // Leppa Berry: o Move ficou sem PP.
    if (item.system.pp.value <= 0 && actor.type === "pokemon") await leppaOnEmpty(actor, item);
  }
  if (sys.category === "z" && actor.type === "pokemon") {
    await actor.update({ "system.battle.zUsed": (actor.system.battle.zUsed ?? 0) + 1 });
    if (game.combat?.started) await actor.setFlag(SYSTEM_ID, "zCombat", game.combat.id);
  }

  // Stance Change, Protean/Libero: mudam a forma/tipo antes do Move (o STAB já conta).
  await formsBeforeMove(actor, item, override);
  await beforeVariableMove(actor, item);
  const ctx = moveContext(actor, item, override);
  // Efeitos secundários: com a automação, os botões ficam só para os efeitos "manuais".
  const effects = await moveEffects(item);
  const autoEffects = moveEffectsEnabled();
  // Secret Power: só os efeitos do ambiente atual (terreno de batalha ou ambiente da cena).
  const env = currentEnv();
  const inEnv = e => envMatches(e, env);
  const shownConditions = effects.conditions.map((c, i) => ({ ...c, index: i })).filter(c => inEnv(c) && (!autoEffects || isManual(c)));
  const shownStages = effects.stages.map((st, i) => ({ ...st, index: i })).filter(st => inEnv(st) && (!autoEffects || isManual(st)));
  const needsEnv = !env && [...effects.conditions, ...effects.stages].some(e => e.env);
  const autoEffectsText = autoEffects ? [
    ...(sys.identifier === "acupressure" ? [T("PMP.Move.acupressure")] : []),
    ...(needsEnv ? [T("PMP.Move.needsEnv")] : []),
    ...effects.conditions.filter(c => inEnv(c) && !isManual(c)).map(c => `${T(CONFIG.PMP.conditions[c.status]?.label ?? c.status)}${c.target === "self" ? ` (${T("PMP.Move.target.self")})` : ""} — ${triggerLabel(c.trigger)}${rollLabel(c)}`),
    ...effects.stages.filter(st => inEnv(st) && !isManual(st)).map(st => `${T(CONFIG.PMP.stages[st.stat] ?? st.stat)} ${st.value > 0 ? "+" : ""}${st.value}${st.target === "self" ? ` (${T("PMP.Move.target.self")})` : ""} — ${triggerLabel(st.trigger)}${rollLabel(st)}`)
  ].join(" · ") : "";
  const targets = currentTargets().map(({ token, actor: a }) => ({
    uuid: a.uuid, tokenUuid: token.document?.uuid ?? null, name: token.name ?? a.name, img: a.img
  }));
  const content = await renderTemplate(tpl("chat/move-card.hbs"), {
    item, system: sys, ctx,
    typeLabel: T(CONFIG.PMP.types[ctx.moveType]?.label ?? "") + (ctx.moveType !== sys.moveType ? ` (${T(CONFIG.PMP.types[sys.moveType]?.label ?? "")})` : ""),
    typeColor: CONFIG.PMP.types[ctx.moveType]?.color ?? "#888",
    abilityNotes: abilityNotesFor(actor, ctx),
    reminders: moveReminderText(actor, item),
    activation: sys.activation.text || T(CONFIG.PMP.activationTypes[sys.activation.type] ?? ""),
    saveLabel: sys.save.ability ? T(CONFIG.PMP.abilities[sys.save.ability].label) : null,
    conditions: shownConditions.map(c => ({ ...c, label: T(CONFIG.PMP.conditions[c.status]?.label ?? c.status) + (c.target === "self" ? ` (${T("PMP.Move.target.self")})` : ""), trigger: triggerLabel(c.trigger) + rollLabel(c) })),
    stages: shownStages.map(st => ({ ...st, label: T(CONFIG.PMP.stages[st.stat] ?? st.stat), signed: st.value > 0 ? `+${st.value}` : `${st.value}` })),
    autoEffectsText,
    hasArea: !!sys.area.shape && setting("autoAreaTemplate"),
    targets,
    autoConditions: setting("autoMoveConditions"),
    autoStages: setting("autoStages"),
    darkAdvantage: !!ctx.attackKind && actor.type === "pokemon" && !!pool(actor.system.trainerActor, "darkAdvantage"),
    feats: moveCardExtras(actor, item, ctx),
    power: POWER
  });
  const message = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content,
    flags: { [SYSTEM_ID]: { move: { itemUuid: item.uuid, actorUuid: actor.uuid, targets, ctx, override } } }
  });
  // Os estágios da preparação (Meteor Beam, Skull Bash) já foram aplicados.
  if (charge.release && PREP_STAGES.has(sys.identifier)) await message.setFlag(SYSTEM_ID, "useEffectsDone", true);
  // Recarga / ação perdida, proteções (Protect, Wide Guard, Endure) e troca do usuário (U-turn).
  await markLockout(actor, item);
  await recordLastMove(actor, item);
  // Natural Gift consome a berry.
  await afterVariableMove(actor, item);
  await activateProtection(actor, item);
  // Barreiras, Substitute/Shed Tail, Rapid Spin/Defog/Tidy Up.
  await fieldEffectsOnUse(actor, item);
  // Efeitos contínuos (Trick Room, Aqua Ring, Wish, Perish Song, Yawn, Future Sight, Stockpile, frenesi…).
  await contOnUse(actor, item, ctx, currentTargets().map(({ actor: a }) => a));
  // Moves de utilidade sem teste (Camouflage, Refresh, Helping Hand, Destiny Bond, Bide, After You…).
  await utilityOnUse(actor, item, ctx, currentTargets().map(({ actor: a }) => a));
  await selfSwitchPrompt(actor, item, "use");
  // Dancer (lembrete) e Throat Spray.
  await afterMoveUsed(actor, item);
  // Prender ao usar (Block, Fairy Lock, Ingrain, No Retreat) e Baton Pass.
  await applyTrapMove(actor, item, "use", protectionFilter(actor, item, ctx, currentTargets().map(({ actor: a }) => a)).allowed, ctx);
  await batonPassStore(actor, item);
  // Rain Dance, Sunny Day, Terrains…: o campo de batalha muda.
  await fieldFromMove(actor, item);
  // Efeitos "ao usar" (Swords Dance, Yawn…). Nos Moves de dano, saem depois da rolagem de dano (Overheat, Close Combat).
  if (autoEffects && !ctx.dice && !curseAsGhost(actor, item)) {
    const targetActorsNow = protectionFilter(actor, item, ctx, currentTargets().map(({ actor: a }) => a)).allowed.map(a => ({ uuid: a.uuid }));
    await applyEffectsDue(actor, item, effects, dueEffects(effects, "use", targetActorsNow, dueOptions(actor)));
    if (sys.identifier === "acupressure") await acupressure(actor);
  }
  // Move temporário de um uso (Move de Nível Superior, Me First do Capanga): some depois de usar.
  if (item.getFlag(SYSTEM_ID, "tempMove")?.until === "use") {
    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor }),
      content: `<p class="hint">${T("PMP.React.tempMoveGone", { move: item.name })}</p>`
    });
    await item.delete();
  }
  return message;
}

/** Passivas de quem usa que mexeram no Move (para o card). */
function abilityNotesFor(actor, ctx) {
  const names = [...new Set([...(ctx.abil?.sources ?? []).map(k => abilityName(actor, k)), ...(ctx.aura?.sources ?? []).map(k => T(`PMP.Ability.aura.${k}`))])];
  const out = names.join(", ");
  return ctx.abil?.suppressSecondary ? `${out} · ${T("PMP.Ability.sheerForceNote")}` : out;
}

/** " (d6: 1–2)" quando o efeito depende de uma tabela. */
export function rollLabel(effect) {
  if (!needsRoll(effect)) return "";
  const { die, min, max } = effect.roll;
  return ` (d${die}: ${min === max ? min : `${min}–${max}`})`;
}

export function triggerLabel(trigger = {}) {
  switch (trigger.kind) {
    case "saveFail": return T("PMP.Move.trigger.saveFail");
    case "attackNatural": return T("PMP.Move.trigger.attackNatural", { min: trigger.min });
    case "saveNatural": return T("PMP.Move.trigger.saveNatural", { max: trigger.max || trigger.min });
    case "auto": return T("PMP.Move.trigger.auto");
    case "manual": return T("PMP.Move.trigger.manual");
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

/** Alvos alcançáveis: sem os protegidos (Protect, Wide Guard…) e os invulneráveis (Fly, Dig…). */
async function reachableTargets(data, actor, item, ctx, { report = false, punish = false } = {}) {
  const all = await targetActors(data);
  const { allowed, blocked } = protectionFilter(actor, item, ctx, all);
  if (report) await reportProtected(actor, blocked, { melee: ctx.melee, punish });
  // Magic Bounce: Moves de Status contra o portador voltam para quem usou.
  const status = !ctx.dice && !ctx.fixed && !item.system.damage?.healing;
  if (!status || !actor) return allowed;
  const out = [];
  for (const t of allowed) {
    const bounce = t !== actor && !areAllies(actor, t) && defenderKeysFor(t, new Set(ctx.abilKeys ?? [])).has("magic-bounce")
      && !abilityKeys(actor).has("magic-bounce");
    if (!bounce) { out.push(t); continue; }
    if (report) await abilityChat(t, "magic-bounce", "PMP.Extra.magicBounce", { move: item.name, target: actor.name });
    if (!out.includes(actor)) out.push(actor);
  }
  return out;
}

/**
 * Golpes extras no dano: Moves de golpes múltiplos (d8/d20, Skill Link, Loaded Dice), de vários ataques
 * (Double Kick: os dados de cada acerto depois do primeiro; MOVE só se o primeiro acertar) e Parental Bond.
 * Cada golpe extra rola um d20 para o crítico.
 * @returns {Promise<{total:number, note:string, rolls:Roll[]}>}
 */
async function extraHitDamage(actor, item, ctx, data, t, { single = false } = {}) {
  const out = { total: 0, note: "", rolls: [] };
  if (!specialEnabled() || item.system.damage.healing || data.override) return out;
  const dice = parseDice(ctx.dice);
  if (!dice) return out;
  const id = ctx.id;
  const keys = new Set(ctx.abilKeys ?? []);
  const row = data.attack?.rows?.find(r => r.uuid === t.uuid);
  const landed = row ? row.hit : true;
  const critChecks = async n => {
    let c = 0;
    for (let i = 0; i < n; i++) {
      const r = await quickRoll("1d20");
      out.rolls.push(r);
      if (r.total >= ctx.critMin) c++;
    }
    return c;
  };
  let count = 0, minusMod = false;
  const notes = [];
  const die = multiHitDie(id);
  if (die && landed) {
    const r = await quickRoll(`1d${die}`);
    out.rolls.push(r);
    const n = extraHits(id, r.total, { skillLink: keys.has("skill-link"), loadedDice: heldKeys(actor).has("loaded-dice") });
    const crits = await critChecks(n);
    count = (n + crits) * dice.count;
    notes.push(T("PMP.Special.extraHits", { n, die, roll: r.total, crits }));
  } else if (FIXED_HITS[id] && row?.hitSeq) {
    const spec = FIXED_HITS[id];
    const res = fixedHitsDice(spec, row.hitSeq, { skillLink: keys.has("skill-link") });
    const crits = spec.allCrit ? res.extraMult : (row.extraCrits ?? 0);
    count = (res.extraMult + crits) * dice.count;
    minusMod = !res.firstHit && res.landed > 0 && item.system.damage.addMod;
    if (res.landed > 1 || minusMod) notes.push(T("PMP.Special.landedHits", { n: res.landed }));
  } else if (keys.has("parental-bond") && single && landed && !item.system.area?.shape) {
    const n = parentalBondDice(dice.count);
    const crits = await critChecks(1);
    count = n * (crits ? 2 : 1);
    notes.push(T("PMP.Special.parentalBond", { ability: abilityName(actor, "parental-bond"), n }));
  }
  if (count > 0) {
    const r = await quickRoll(`${count}d${dice.faces}`);
    out.rolls.push(r);
    out.total += r.total;
    notes.push(`+${count}d${dice.faces} = ${r.total}`);
  }
  if (minusMod) out.total -= ctx.mod;
  out.note = notes.join(" ");
  return out;
}

/** Testes de resistência deste card (último rolado): alvos que falharam. */
function failedSaveTargets(message) {
  const saves = game.messages.contents.findLast(m => {
    const f = m.getFlag(SYSTEM_ID, "move");
    return f?.saves && f.cardId === message.id;
  })?.getFlag(SYSTEM_ID, "move").saves;
  return saves ? new Set(saves.rows.filter(r => !r.success).map(r => r.uuid)) : null;
}

/**
 * Dano fixo (Seismic Toss, Night Shade, Dragon Rage, Psywave, Super Fang, Counter, Final Gambit, Endeavor):
 * não aumenta nem diminui; só a imunidade de tipo anula.
 */
async function rollFixedDamage(message, data, item, actor, ctx) {
  const id = ctx.id;
  const spec = FIXED_DAMAGE[id];
  let targets = await reachableTargets(data, actor, item, ctx);
  if (data.attack) {
    const hitSet = new Set(data.attack.rows.filter(r => r.hit).map(r => r.uuid));
    targets = targets.filter(t => hitSet.has(t.uuid));
  } else if (item.system.save.ability) {
    const failed = failedSaveTargets(message);
    if (!failed) return ui.notifications.warn(T("PMP.Special.rollSavesFirst"));
    targets = targets.filter(t => failed.has(t.uuid));
  }
  const rolls = [];
  let d6 = 0;
  if (spec.kind === "psywave") {
    const r = await quickRoll("1d6");
    d6 = r.total;
    rolls.push(r);
  }
  const lastHit = actor.getFlag(SYSTEM_ID, "lastHit");
  const received = lastHit && (!lastHit.combat || lastHit.combat === game.combat?.id) ? lastHit : null;
  const userHp = actor.system.attributes.hp.value;
  const rows = [];
  for (const t of targets) {
    const hp = t.system.attributes?.hp ?? { value: 0 };
    let amount = fixedDamage(id, { level: ctx.level, prof: ctx.prof, d6, userHp, targetHp: hp.value, received }) ?? 0;
    const defTypes = t.system.defensiveTypes ?? t.system.typeList ?? [];
    const immune = defTypes.length && effectiveness(ctx.moveType, defTypes) === 0;
    if (immune) amount = 0;
    rows.push({
      uuid: t.uuid, name: t.name, damage: amount, mult: immune ? 0 : 1, multLabel: T(effectivenessLabel(immune ? 0 : 1)),
      steps: [], half: Math.floor(amount / 2), heldNotes: "", abilityNotes: "", rolled: ""
    });
  }
  const formula = spec.kind === "counter" ? T("PMP.Special.counterFormula", { n: received?.amount ?? 0 })
    : spec.kind === "psywave" ? `1d6 = ${d6}` : T("PMP.Special.fixedFormula");
  const content = await renderTemplate(tpl("chat/move-damage.hbs"), {
    item, total: rows[0]?.damage ?? 0, formula, rows, healing: false, crit: false, stab: false, halvings: 0,
    typeColor: CONFIG.PMP.types[ctx.moveType]?.color, note: T("PMP.Special.fixedNote")
  });
  const msg = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content, rolls,
    flags: { [SYSTEM_ID]: { move: { ...data, damage: {
      rows, healing: false, crit: false, moveType: ctx.moveType, fromAttack: !!data.attack, attackerUuid: actor.uuid,
      melee: ctx.melee, lifeOrb: false, base: 0, formula, stab: false, halvings: 0, applied: setting("autoApplyDamage"), moveId: id
    } } } }
  }, messageOptions());
  if (setting("autoApplyDamage")) await applyDamageRows(rows, { moveType: ctx.moveType, attackerUuid: actor.uuid, melee: ctx.melee, messageId: msg.id, fromAttack: !!data.attack, moveId: id });
  // Final Gambit: o usuário desmaia.
  if (spec.kind === "gambit" && rows.length && actor.isOwner) {
    const hp = actor.system.attributes.hp;
    await actor.applyDamage(hp.value + (hp.temp ?? 0), { typeless: true });
  }
  return msg;
}

/** Rolagem de ataque contra a CA de cada alvo. */
export async function rollMoveAttack(message, { event, darkAdvantage = false, power = false } = {}) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item) return;
  const ctx = moveContext(actor, item, data.override);
  const targets = await reachableTargets(data, actor, item, ctx, { report: true, punish: true });
  // Vantagem Sombria (Capanga 5): 3 Pontos Sombrios.
  if (darkAdvantage) {
    const p = pool(actor.system.trainerActor, "darkAdvantage");
    if (!p || !(await spend(p.item, p.cost))) return;
  }
  const cls = attackMods(actor, item, targets);
  // Fontes de vantagem/desvantagem: qualquer vantagem com qualquer desvantagem = rolagem normal.
  let adv = 0, dis = 0;
  if (event?.altKey) adv++;
  else if (event?.ctrlKey || event?.metaKey) dis++;
  if (ctx.weatherDisadvantage) dis++;
  if (ctx.classFx.advantage || darkAdvantage || ctx.abil?.advantage) adv++;
  if (cls.mode > 0) adv++;
  if (cls.mode < 0) dis++;
  // Análise Estratégica (orientar) e Disputador: vantagem contra o alvo analisado / agarrado por você.
  const optNotes = [];
  if (await guidanceOnAttack(actor, targets)) { optNotes.push(T("PMP.TrainerOpt.guidedNote")); adv++; }
  if (grapplerAdvantage(actor, targets)) { optNotes.push(T("PMP.TrainerOpt.grappleNote")); adv++; }
  // Condições por alvo (Caído, Cego, Impedido, Congelado, Dormindo, Invisível…): cada modo rola o seu d20.
  // Posição: cobertura, Esquivando, engajado, voo além da metade do alcance, submerso.
  const posOpts = { melee: !!ctx.melee, area: !!item.system.area?.shape, range: item.system.range?.meters ?? 0 };
  // Ajudar: o 1º ataque contra o inimigo indicado tem vantagem.
  const helped = targets.map(t => helpFor(actor, { target: t })).find(Boolean) ?? null;
  const condBy = new Map(targets.map(t => {
    const c = attackConditions(actor, t), p = attackPosition(actor, t, posOpts);
    const h = helped?.target === t.uuid ? 1 : 0;
    // Emergiu e atacou no mesmo turno: desvantagem contra quem não toca o solo.
    const em = emergedNow(actor) && !grounded(t) ? 1 : 0;
    // Transformer: ataques contra a forma de Ataque com vantagem; Defesa/Velocidade atacam com desvantagem.
    const tfA = transformerOf(actor), tfT = transformerOf(t);
    return [t.uuid, { adv: c.adv + p.adv + h + tfT.attackedAdv, dis: c.dis + p.dis + em + tfA.ownAttackDis, autoCrit: c.autoCrit, ac: p.ac, blocked: p.blocked, notes: [...c.notes, ...p.notes, ...(h ? [T("PMP.Economy.helpNote")] : [])] }];
  }));
  if (helped) await consumeHelp(actor);
  // Atacar revela quem estava escondido.
  await revealHidden(actor);
  const modeFor = t => { const c = condBy.get(t.uuid); return combineModes(adv + (c?.adv ?? 0), dis + (c?.dis ?? 0)); };
  for (const c of condBy.values()) for (const n of c.notes) if (!optNotes.includes(n)) optNotes.push(n);
  // Mestres de Combate: −5 no ataque para +10 no dano.
  // Helping Hand (+1d6) e Hold Hands (+1) no próximo ataque.
  const aHelp = attackHelpOf(actor);
  for (const n of aHelp.notes) optNotes.push(n);
  const attackBonus = `${ctx.attackBonus - (power ? POWER.penalty : 0) + transformerOf(actor).attackBonus + aHelp.flat}${aHelp.formula}`;
  const rollsByMode = new Map();
  const rollFor = async m => {
    if (!rollsByMode.has(m)) rollsByMode.set(m, await quickRoll(`${d20Term(m)} + ${attackBonus}`));
    return rollsByMode.get(m);
  };
  const mode = targets.length ? modeFor(targets[0]) : combineModes(adv, dis);
  const roll = await rollFor(mode);
  for (const t of targets) await rollFor(modeFor(t));
  const natural = roll.dice[0].total;
  const crit = natural >= ctx.critMin;
  const fumble = natural === 1;
  // Analista (+2 na CA do alvo) e Preparação Estratégica (+2 no acerto e na margem de crítico) por alvo.
  // Passivas por alvo: No Guard (acerto garantido), Merciless (crítico contra envenenado), Unaware, Wonder Skin.
  const attKeys = new Set(ctx.abilKeys ?? []);
  const abilNotes = new Set();
  // Thunder e Hurricane acertam com garantia na chuva.
  const rainHit = fieldAutoHit({ weather: battleWeather(), moveName: item.name });
  // Laser Focus: o primeiro ataque no turno seguinte é crítico. Lock-On / Mind Reader: acerto garantido no alvo.
  const laser = laserReady(actor);
  if (laser) optNotes.push(T("PMP.Cont.laserName"));
  if (rainHit) optNotes.push(T(`PMP.Field.weather.${battleWeather()}`));
  const rows = targets.map(t => {
    const m = cls.rows.get(t.uuid) ?? { ac: 0, bonus: 0, crit: 0 };
    const tRoll = rollsByMode.get(modeFor(t)) ?? roll;
    const tNatural = tRoll.dice[0].total;
    const tFumble = tNatural === 1;
    const cond = condBy.get(t.uuid);
    const tk = defenderKeysFor(t, attKeys);
    const ap = attackPairMods(attKeys, tk, {
      targetStatuses: t.statuses ?? [], attackerAccuracy: ctx.accuracy ?? 0,
      targetEvasion: t.system.attributes?.stages ? evasionBonus(t.system.attributes.stages) : 0, statusMove: !item.system.hasDamage
    });
    for (const k of ap.sources) abilNotes.add(abilityName(attKeys.has(k) ? actor : t, k));
    const ac = (t.system.attributes?.ac?.value ?? 10) + m.ac + ap.ac + (cond?.ac ?? 0) + holdHandsAC(t); // já inclui Evasão no Pokémon
    const total = tRoll.total + m.bonus + ap.bonus;
    const rowCrit = !tFumble && tNatural >= ctx.critMin - m.crit;
    // Cobertura total: só Moves de área o atingem.
    const hit = !cond?.blocked && (ap.autoHit || rainHit || lockedOn(actor, t) || (!tFumble && (rowCrit || total >= ac)));
    // Humano paralisado/dormindo/inconsciente a até 1,5 m: todo acerto é crítico.
    return { uuid: t.uuid, name: t.name, ac, hit, total, natural: tNatural, crit: rowCrit || (hit && (ap.crit || laser || !!cond?.autoCrit)) };
  });
  // Armadura Lendária (X/dia): como reação, +1/2/3 de CA se isso fizer o ataque errar.
  for (const r of rows) {
    if (!r.hit || r.crit) continue;
    const ta = targets.find(x => x.uuid === r.uuid);
    const bonus = ta ? actionValue(bossOf(ta), "armor") : 0;
    if (!bonus || !bossHas(ta, "armor") || !armorTurnsMiss({ total: r.total, ac: r.ac, bonus })) continue;
    if (await bossDecide(ta, "armor", { bonus, move: item.name })) { r.hit = false; r.ac += bonus; }
  }
  // Moves de vários ataques (Double Kick, Triple Kick…): com um alvo, rola os ataques seguintes.
  const extraRolls = [];
  const hitsSpec = specialEnabled() ? FIXED_HITS[ctx.id] : null;
  if (hitsSpec && rows.length === 1 && !hitsSpec.oneRoll) {
    const r0 = rows[0];
    if (hitsSpec.autoHit) r0.hit = true;
    r0.hitSeq = [r0.hit];
    r0.extraCrits = 0;
    const perTarget = r0.total - (rollsByMode.get(modeFor(targets[0])) ?? roll).total;
    for (let i = 1; i < hitsSpec.hits; i++) {
      if (hitsSpec.autoHit) { r0.hitSeq.push(true); continue; }
      const rr = await quickRoll(`${d20Term(mode)} + ${ctx.attackBonus - (power ? POWER.penalty : 0)}`);
      extraRolls.push(rr);
      const nat = rr.dice[0].total;
      const h = nat !== 1 && (nat >= ctx.critMin || rr.total + perTarget >= r0.ac);
      r0.hitSeq.push(h);
      if (h && nat >= ctx.critMin) r0.extraCrits += 1;
    }
    r0.hit = hitsSpec.escalate ? r0.hitSeq[0] : r0.hitSeq.some(Boolean);
    optNotes.push(T("PMP.Special.hitsNote", { seq: r0.hitSeq.map(h => (h ? "✓" : "✗")).join(" ") }));
  } else if (hitsSpec) {
    for (const r of rows) {
      if (hitsSpec.autoHit) r.hit = true;
      r.hitSeq = hitsSpec.oneRoll && r.hit ? Array(hitsSpec.hits).fill(true) : [r.hit];
      if (hitsSpec.allCrit && r.hit) r.crit = true;
    }
  }
  if (abilNotes.size) optNotes.push(`${T("PMP.Ability.label")}: ${[...abilNotes].join(", ")}`);
  if (cls.lessons.length) await consumeLessons(cls.lessons);
  if (fumble) await onFumble(actor, targets);
  const content = await renderTemplate(tpl("chat/move-attack.hbs"), {
    item, roll: roll.total, natural, crit, fumble, rows, ctx,
    note: [power ? T("PMP.PokeFeat.powerNote", POWER) : "", ...optNotes].filter(Boolean).join(" · ")
  });
  // Efeitos no acerto / natural do acerto. Nos Moves de dano, saem depois da rolagem de dano.
  const effects = moveEffectsEnabled() ? await moveEffects(item) : null;
  const due = effects ? dueEffects(effects, "attack", rows.map(r => ({ uuid: r.uuid, hit: r.hit, natural: r.natural ?? natural })), dueOptions(actor)) : null;
  const msg = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content, rolls: [...new Set([roll, ...rollsByMode.values()]), ...extraRolls],
    flags: { [SYSTEM_ID]: { move: { ...data, cardId: data.cardId ?? message.id, attack: {
      natural, total: roll.total, crit: crit || rows.some(r => r.crit), fumble, rows, power,
      effects: due && moveDealsDamage(ctx) ? due : null
    } } } }
  }, messageOptions());
  if (due && !moveDealsDamage(ctx)) await applyEffectsDue(actor, item, effects, due);
  await heldAfterAttack(actor, ctx, { natural, rows, targets });
  // Nocaute instantâneo (Guillotine, Fissure…) e Flip Turn (troca ao acertar).
  const hitTargets = targets.filter(t => rows.find(r => r.uuid === t.uuid)?.hit);
  // Fury Cutter, Laser Focus e Lock-On gastos, Smack Down, Throat Chop, Doom Desire.
  await contOnAttack(actor, item, { targets, hitTargets, ctx });
  await utilityOnHit(actor, item, hitTargets, ctx);
  await featsAfterAttack(actor, item, { targets, hitTargets });
  await consumeAttackHelp(actor, targets);
  if (specialEnabled() && OHKO.has(ctx.id) && hitTargets.length) await ohkoOnHit(actor, hitTargets);
  if (hitTargets.length) {
    await selfSwitchPrompt(actor, item, "hit");
    // Anchor Shot, Jaw Lock, Snap Trap… prendem; Dragon Tail e Circle Throw forçam a troca.
    await applyTrapMove(actor, item, "hit", hitTargets, ctx);
    // Brick Break quebra barreiras; Ceaseless Edge, Stone Axe e Fire Spin criam áreas.
    await fieldEffectsOnHit(actor, item, hitTargets);
    await forcedSwitch(actor, item, "hit", hitTargets);
  }
  // Stench: natural 19–20 corpo a corpo atordoa os atingidos.
  if (moveDealsDamage(ctx) && ctx.melee) {
    await stenchOnAttack(actor, targets.filter(t => rows.find(r => r.uuid === t.uuid)?.hit), { melee: true, natural, heldStun: !!ctx.held?.stunOnNatural });
  }
  return msg;
}

/** King's Rock / Razor Fang (natural 19–20 atordoa os alvos atingidos) e Blunder Policy (errou tudo). */
async function heldAfterAttack(actor, ctx, { natural, rows, targets }) {
  const keys = heldKeys(actor);
  if (!keys.size || !rows.length) return;
  const hitRows = rows.filter(r => r.hit);
  if (ctx.held?.stunOnNatural && natural >= ctx.held.stunOnNatural && hitRows.length && moveDealsDamage(ctx)) {
    const key = keys.has("king-s-rock") ? "king-s-rock" : "razor-fang";
    for (const r of hitRows) {
      const t = targets.find(x => x.uuid === r.uuid);
      if (t?.isOwner && await t.applyCondition("stunned")) await heldChat(actor, key, "PMP.Held.stunned", { target: t.name });
    }
  }
  if (keys.has("blunder-policy") && !hitRows.length && natural !== 20) {
    const name = await consumeHeld(actor, "blunder-policy");
    await applyStageMap(actor, { spe: 2 });
    await heldChat(actor, "blunder-policy", "PMP.Held.consumedStages", { item: name, stages: stageText({ spe: 2 }) });
  }
}

const moveDealsDamage = ctx => !!ctx.dice;

function stageText(stages) {
  return Object.entries(stages).map(([k, v]) => `${T(CONFIG.PMP.stages[k] ?? k)} ${v > 0 ? "+" : ""}${v}`).join(", ");
}

/** Testes de resistência dos alvos contra a CD do Move (cada um rola o seu; o Mestre rola por todos). */
export async function rollMoveSaves(message, { event, power = false } = {}) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item?.system.save.ability) return;
  const ctx = moveContext(actor, item, data.override);
  // Mestre de Combate à Distância: −5 na CD para +10 no dano de quem falhar.
  if (power) ctx.dc -= POWER.penalty;
  const ability = item.system.save.ability;
  const rows = [];
  const hailBlizzard = fieldEnabled() && fieldNoSave({ weather: battleWeather(), moveName: item.name });
  // Um Move contra outros também é ataque: revela quem estava escondido (p. 53).
  await revealHidden(actor);
  for (const t of await reachableTargets(data, actor, item, ctx, { report: true })) {
    if (!t.isOwner) continue;
    // Cobertura total: só Moves de área o atingem.
    if (setting("autoStatusTurnEffects") && !item.system.area?.shape && t.statuses?.has("coverTotal")) {
      await chat(actor, `<p class="pmp-fail">${T("PMP.CondFx.coverBlocks", { name: t.name })}</p>`);
      continue;
    }
    // Somos Uma Equipe (Comandante 15): alvos dos Moves danosos resistem com desvantagem.
    // Ajudar: o alvo indicado resiste com desvantagem ao 1º Move do ajudado.
    const helpedSave = !!helpFor(actor, { target: t });
    if (helpedSave) await consumeHelp(actor);
    const disadvantage = (ctx.classFx.saveDisadvantage && item.system.hasDamage) || helpedSave;
    // Analista (+2 contra o analisado) e Especialista em Aprendizado (vantagem no próximo teste).
    const cls = saveMods(actor, item, t);
    // Análise Estratégica (orientar): o aliado resiste com vantagem ao Move do alvo analisado.
    if (await guidanceOnSave(t, actor)) cls.advantage = true;
    // Posição: cobertura (+DES), Esquivando (DES), submerso e voo além da metade do alcance (vantagem).
    const pos = savePosition(t, ability, actor, { melee: !!ctx.melee, range: item.system.range?.meters ?? 0 });
    if (pos.adv) cls.advantage = true;
    // Escavado (exceto Moves de Terra) e alvo fora do solo contra quem acabou de emergir: vantagem.
    if (terrainEnabled() && ((t.statuses?.has("burrowed") && ctx.moveType !== "ground") || (emergedNow(actor) && !grounded(t)))) cls.advantage = true;
    cls.bonus = (cls.bonus ?? 0) + pos.bonus;
    // Transformer: alvo na forma de Ataque resiste com desvantagem; Moves da forma Defesa/Velocidade, alvos com vantagem.
    const tfDis = transformerOf(t).ownSaveDis > 0, tfAdv = transformerOf(actor).targetSaveAdv > 0;
    const sAdv = cls.advantage || tfAdv, sDis = disadvantage || tfDis;
    const mode = sAdv && !sDis ? 1 : sDis && !sAdv ? -1 : (sAdv ? 0 : undefined);
    // Wonder Skin: +5 contra Moves de Status.
    const tk = defenderKeysFor(t, new Set(ctx.abilKeys ?? []));
    const wonder = !item.system.hasDamage && tk.has("wonder-skin") ? 5 : 0;
    const r = await t.rollSavingThrow(ability, { event, mode, bonus: cls.bonus + wonder, source: actor });
    if (!r) continue;
    if (cls.lesson) await consumeLessons([{ target: t, lesson: cls.lesson }]);
    const natural = r.dice[0]?.total;
    const fumbleMax = ctx.saveFumbleMax ?? 1;
    // 20 natural sempre passa; 1 natural (ou faixa da Margem de Crítico do atacante) sempre falha.
    // No Guard (de quem usa ou do alvo): Moves de dano com teste causam dano total, como se o alvo falhasse.
    // Hail: Blizzard causa o dano total (o natural ainda decide o congelamento).
    const noGuard = item.system.hasDamage && (tk.has("no-guard") || (ctx.abilKeys ?? []).includes("no-guard") || hailBlizzard);
    // Falha automática por condição (humano atordoado/paralisado/inconsciente, Petrificado: FOR e DES).
    let success = !noGuard && !r.pmpAutoFail && (natural === 20 || (natural > fumbleMax && r.total >= ctx.dc));
    // Determinação Lendária (X/dia): o chefe pode passar no teste que falhou.
    if (!success && bossHas(t, "determination") && await bossDecide(t, "determination", { move: item.name })) success = true;
    rows.push({ uuid: t.uuid, name: t.name, total: r.total, natural, success, critFail: natural <= fumbleMax });
    if (item.system.hasDamage) await toxicChainOnSave(actor, t, natural);
  }
  if (!rows.length) return ui.notifications.warn(T("PMP.Move.noOwnedTargets"));
  // Efeitos na falha / natural do teste. Se o teste decide o dano (sem ataque), saem depois da rolagem de dano.
  const effects = moveEffectsEnabled() ? await moveEffects(item) : null;
  const due = effects ? dueEffects(effects, "save", rows, dueOptions(actor)) : null;
  const deferSave = !!due && moveDealsDamage(ctx) && !ctx.attackKind;
  if (due && !deferSave) await applyEffectsDue(actor, item, effects, due);
  if (rows.some(r => !r.success)) {
    await selfSwitchPrompt(actor, item, "saveFail");
    // Mean Look, Bind, Octolock… prendem; Roar e Whirlwind forçam a troca.
    const failed = [];
    for (const r of rows.filter(x => !x.success)) { const a = await fromUuid(r.uuid); if (a) failed.push(a); }
    await applyTrapMove(actor, item, "saveFail", failed, ctx);
    await forcedSwitch(actor, item, "saveFail", failed);
    // Taunt, Encore, Disable, Leech Seed, Nightmare, Curse…
    await fieldEffectsOnSaveFail(actor, item, failed);
    await contOnSaveFail(actor, item, failed);
    await utilitySaveFail(actor, item, failed);
  }
  const list = rows.map(r => `<li class="${r.success ? "hit" : "miss"}"><span>${r.name}</span> <small>${r.total} (d20 = ${r.natural})</small> <strong>${T(r.success ? "PMP.Move.saved" : (r.critFail ? "PMP.Move.critFailed" : "PMP.Move.failed"))}</strong></li>`).join("");
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card"><h4>${item.name} — ${T("PMP.Move.dc")} ${ctx.dc} ${T(CONFIG.PMP.abilities[ability].abbr)}</h4><ul class="pmp-target-rows">${list}</ul>${power ? `<p class="pmp-react-note">${T("PMP.PokeFeat.powerSaveNote", POWER)}</p>` : ""}</div>`,
    flags: { [SYSTEM_ID]: { move: { itemUuid: data.itemUuid, actorUuid: data.actorUuid, cardId: message.id, saves: { dc: ctx.dc, ability, rows, power, effects: deferSave ? due : null } } } }
  });
}

/** Pergunta pontos de amplificação/redução e crítico (Shift pula). */
async function damageOptions(event, defaults, extraFields = "") {
  if (event?.shiftKey) return defaults;
  const gemRow = defaults.gemName
    ? `<div class="form-group"><label>${T("PMP.Held.useGem", { item: defaults.gemName })}</label><input type="checkbox" name="gem" checked></div>` : "";
  const content = `
    <div class="pmp-roll-dialog">${gemRow}
      <div class="form-group"><label>${T("PMP.Move.crit")}</label><input type="checkbox" name="crit" ${defaults.crit ? "checked" : ""}></div>
      <div class="form-group"><label>${T("PMP.Move.ampPoints")}</label><input type="number" name="amp" step="0.5" min="0" value="0"></div>
      <div class="form-group"><label>${T("PMP.Move.redPoints")}</label><input type="number" name="red" step="1" min="0" value="0"></div>
      <div class="form-group"><label>${T("PMP.Roll.situationalBonus")}</label><input type="text" name="bonus"></div>
      ${extraFields}
    </div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: T("PMP.Move.damageRoll") },
    content, rejectClose: false,
    ok: {
      label: T("PMP.Move.damageRoll"), icon: "fa-solid fa-burst",
      callback: (ev, button) => {
        const f = button.form.elements;
        return {
          crit: f.crit.checked, amp: Number(f.amp.value) || 0, red: Number(f.red.value) || 0, bonus: f.bonus.value.trim(), gem: !!f.gem?.checked,
          classExtras: { tactical: Number(f.tactical?.value) || 0, aimed: !!f.aimed?.checked, double: !!f.double?.checked },
          charge: !!f.charge?.checked,
          typeDie: !!f.typeDie?.checked
        };
      }
    }
  });
}

/** Rolagem de dano (ou cura) e cálculo por alvo. */
export async function rollMoveDamage(message, { event } = {}) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item) return;
  const ctx = moveContext(actor, item, data.override);
  if (ctx.fixed) return rollFixedDamage(message, data, item, actor, ctx);
  if (!ctx.dice) return;
  const held = ctx.held ?? {};
  const gemName = held.gem ? heldName(actor, held.gem) : null;
  const healing = item.system.damage.healing;
  const extras = damageExtras(actor, item, { healing });
  const typeDie = !healing && typeMasterDieAvailable(actor, ctx.moveType);
  const typeDieField = typeDie ? `<div class="form-group"><label>${T("PMP.TrainerOpt.typeMasterDie")}</label><input type="checkbox" name="typeDie"></div>` : "";
  const opts = await damageOptions(event, { crit: !!data.attack?.crit, amp: 0, red: 0, bonus: "", gemName, gem: !!gemName }, extras.fields + (healing ? "" : featDamageFields(actor, ctx)) + typeDieField);
  if (!opts) return;
  const paid = await payDamageExtras(actor, opts.classExtras);
  const useGem = !!gemName && opts.gem && !healing;
  const abil = healing ? {} : (ctx.abil ?? {});
  const aura = healing ? { ampPoints: 0, redPoints: 0, sources: [] } : (ctx.aura ?? { ampPoints: 0, redPoints: 0, sources: [] });
  const field = healing ? { ampPoints: 0, halvings: 0, noEffect: false, sources: [] } : (ctx.field ?? { ampPoints: 0, halvings: 0, noEffect: false, sources: [] });
  const baseAmp = opts.amp + (ctx.teraBoost ? 2 : 0) + (ctx.weatherBoost ? 1 : 0) + (healing ? 0 : (held.ampPoints ?? 0)) + (useGem ? 1 : 0) + field.ampPoints
    // Espírito de Cura (Enfermeiro 9): cura rola 2× e fica com o maior = 1 Ponto de Amplificação.
    + (healing && ctx.classFx.healBestOf2 ? 1 : 0)
    + (abil.ampPoints ?? 0) + aura.ampPoints;
  const baseRed = opts.red + (abil.redPoints ?? 0) + aura.redPoints;
  const useTypeDie = typeDie && opts.typeDie;
  // Stockpile (Spit Up/Swallow), Charge, Defense Curl, Fury Cutter, Echoed Voice.
  const contMult = contDiceMult(actor, item, { damaging: !healing, moveType: ctx.moveType });
  /** Dados do Move; `amp`/`red`/`crit` mudam por alvo (Dry Skin, Rivalry, Friend Guard, Shell Armor…). */
  const buildWith = ({ amp = 0, red = 0, crit = opts.crit, size = 0 } = {}) => buildDamage({
    dice: ctx.dice, mod: item.system.damage.addMod ? ctx.mod : 0, crit, critMult: abil.critMult ?? 2, stab: ctx.stab && !healing,
    ampPoints: baseAmp + amp, redPoints: baseRed + red, prof: ctx.prof, stabMode: setting("stabMode"),
    lifeOrb: !healing && !!held.lifeOrb, doubleDice: !healing && (!!held.doubleDice || paid.double || !!abil.doubleDice),
    extraDice: (useTypeDie ? 1 : 0) + (abil.extraDice ?? 0) + size, diceMult: contMult
  });
  // Helping Hand no dano: +1 dado a cada 2 (uma vez por ajuda, de usuários diferentes).
  let built = buildWith();
  if (!healing) for (let i = 0; i < helpingDamageOf(actor); i++) built = helpingHandDice(built);
  if (!healing && helpingDamageOf(actor)) await consumeDamageHelp(actor);
  await contAfterDamageRoll(actor, item, { moveType: ctx.moveType, damaging: !healing });
  if (useTypeDie) await markTypeMasterDie(actor);
  // Bônus fixos (somados depois dos dados): itens, Classes, opções do Treinador, Passivas, talentos.
  let tail = "";
  if (!healing && held.flat) tail += ` + ${held.flat}`;
  if (!healing && ctx.classFx.damage) tail += ` + ${ctx.classFx.damage}`;
  if (!healing && abil.flat) tail += ` + ${abil.flat}`;
  const optDamage = healing ? 0 : (ctx.trainerOptions?.damage ?? 0) + (ctx.stab ? ctx.trainerOptions?.stabDamage ?? 0 : 0);
  if (optDamage) tail += ` + ${optDamage}`;
  if (opts.bonus) tail += ` + ${opts.bonus}`;
  // Investida Poderosa (+5) e Adepto de Terreno (+proficiência, uma vez por turno).
  const featNotes = [];
  if (!healing && opts.charge) { tail += " + 5"; featNotes.push(T("PMP.PokeFeat.charge")); }
  const terrainBonus = healing ? 0 : await terrainDamage(actor);
  if (terrainBonus) { tail += ` + ${terrainBonus}`; featNotes.push(T("PMP.PokeFeat.terrainDamage", { n: terrainBonus })); }
  // Mestres de Combate: +10 nos alvos atingidos (ataque) ou que falharam (CD).
  const powerTargets = healing ? null : powerTargetsFor(message, data);
  // Tático: +1d6 por Ponto Tático na cura.
  if (healing && paid.tactical) tail += ` + ${paid.tactical}d6`;
  // Regra opcional (p. 69): dados de dano e de cura base dobrados.
  const formula = damageFormula(setting("doubleDice") ? doubleDice(built) : built) + tail;
  if (useGem) {
    await consumeHeld(actor, held.gem);
    await heldChat(actor, held.gem, "PMP.Held.consumed", { item: gemName });
  }
  // Golpe Direcionado (Tático 5) e Move aprimorado (Tutor Mestre): rola duas vezes, fica com o maior.
  const twice = paid.aimed || extras.enhanced;
  const rollFormula = async f => {
    let r = await quickRoll(f, actor.getRollData());
    if (twice) {
      const second = await quickRoll(f, actor.getRollData());
      if (second.total > r.total) r = second;
    }
    return r;
  };
  const roll = await rollFormula(formula);
  const rolls = [roll];
  const groups = new Map([["0|0|0", { roll, built, formula }]]);
  const groupFor = async ({ amp = 0, red = 0, noCrit = false, size = 0 }) => {
    const key = `${amp}|${red}|${noCrit ? 1 : 0}|${size}`;
    if (!groups.has(key)) {
      const b = buildWith({ amp, red, crit: opts.crit && !noCrit, size });
      const f = damageFormula(b) + tail;
      const r = await rollFormula(f);
      rolls.push(r);
      groups.set(key, { roll: r, built: b, formula: f });
    }
    return groups.get(key);
  };
  if (abil.consumeCharge && actor.isOwner) await actor.unsetFlag(SYSTEM_ID, "charged");

  const hitSet = data.attack ? new Set(data.attack.rows.filter(r => r.hit).map(r => r.uuid)) : null;
  const targets = await reachableTargets(data, actor, item, ctx);
  const burned = actor.statuses?.has("burned") && ctx.melee && !abil.noBurnPenalty;
  const atkStages = actor.system.attributes?.stages ?? {};
  const attKeys = new Set(ctx.abilKeys ?? []);
  const weatherNow = abilityWeather();
  const fieldWeather = battleWeather(), fieldTerrain = battleTerrain();
  const rows = [];
  if (field.sources.length) featNotes.push(`${T("PMP.Field.label")}: ${[...new Set(field.sources)].map(k => T(BATTLE_TERRAINS.includes(k) ? `PMP.Field.terrain.${k}` : `PMP.Field.weather.${k}`)).join(", ")}`);
  for (const t of targets.filter(x => !hitSet || hitSet.has(x.uuid))) {
    if (healing) { rows.push({ uuid: t.uuid, name: t.name, damage: roll.total, healing: true }); continue; }
    const defTypes = t.system.defensiveTypes ?? t.system.typeList ?? [];
    const def = defenderModifiers(heldKeys(t), {
      moveType: ctx.moveType, melee: ctx.melee, ranged: !ctx.melee, moveName: item.name,
      species: t.system.species?.identifier ?? "", prof: t.system.attributes?.prof ?? 2,
      evolvable: (t.system.details?.evolutionStage ?? 1) < (t.system.details?.evolutionStages ?? 1)
    });
    // Passivas do alvo (Mold Breaker ignora a maioria).
    const tk = defenderKeysFor(t, attKeys);
    const hp = t.system.attributes?.hp ?? { value: 1, max: 1 };
    const da = defenderAbilityMods(tk, {
      moveType: ctx.moveType, moveName: item.name, melee: ctx.melee, damaging: true, ally: areAllies(actor, t),
      level: t.system.details?.level ?? 1, weather: weatherNow, crit: opts.crit, attackerKeys: attKeys,
      nonVolatile: [...(t.statuses ?? [])].some(st => NON_VOLATILE_SET.has(st)), prof: t.system.attributes?.prof ?? 2
    });
    let mult = 1, multSources = [];
    if (setting("autoEffectiveness") && defTypes.length) {
      const e = abilityEffectiveness(ctx.moveType, defTypes, { attackerKeys: attKeys, defenderKeys: tk, defenderFullHP: hp.value >= hp.max, identified: identifiedOf(t) });
      mult = e.mult * sportsFactor(ctx.moveType);
      multSources = e.sources;
    }
    if (def.immune || da.immune || field.noEffect) mult = 0;
    mult = windsEffectiveness(mult, { weather: fieldWeather, moveType: ctx.moveType, defTypes });
    mult *= da.multFactor ?? 1;
    // Totalmente submerso: resistência a Fogo. Elevado (em voo a mais de 3 m): Moves de Terra não o afetam.
    if (setting("autoStatusTurnEffects")) {
      mult *= submergedFireFactor({ moveType: ctx.moveType, statuses: t.statuses ?? [] });
      if (ctx.moveType === "ground" && ctx.id !== "thousand-arrows" && isFlying(t)) mult = 0;
    }
    // Stakeout: dano dobrado contra quem acabou de entrar na troca (até o fim do primeiro turno dele).
    const entered = t.getFlag?.(SYSTEM_ID, "entered");
    const stakeout = attKeys.has("stakeout") && !!entered && entered.combat === game.combat?.id && !entered.done && !areAllies(actor, t);
    if (stakeout) mult *= 2;
    // Snowscape (Gelo reduz Prof no corpo a corpo) e Grass Pelt (2×Prof no Grassy Terrain).
    const tProf = t.system.attributes?.prof ?? 2;
    const fieldRed = fieldTargetReduction({ weather: fieldWeather, melee: ctx.melee, types: defTypes, prof: tProf })
      + (tk.has("grass-pelt") && fieldTerrain === "grassy" && ctx.melee ? 2 * tProf : 0);
    const pair = damagePairMods(attKeys, { attackerGender: actor.system.details?.gender ?? "", targetGender: t.system.details?.gender ?? "", mult });
    const auraT = auraTargetMods(nearbyPokemon(t), { melee: ctx.melee, targetKeys: tk, weather: weatherNow });
    const g = await groupFor({
      amp: da.ampPoints + pair.ampPoints + auraT.ampPoints,
      red: da.redPoints + pair.redPoints + auraT.redPoints,
      noCrit: (da.noCrit || luckyChantShields(t)) && opts.crit,
      // Heavy Slam, Heat Crash, Low Kick, Grass Knot (com Heavy/Light Metal).
      size: specialEnabled() && SIZE_MOVES.has(ctx.id)
        ? sizeMoveDice(ctx.id, { userSize: actor.system.attributes?.size, targetSize: t.system.attributes?.size ?? "medium", userKeys: attKeys, targetKeys: tk })
        : 0
    });
    const useStages = setting("autoStages");
    // Golpes extras (Bullet Seed, Double Kick, Parental Bond).
    const extra = await extraHitDamage(actor, item, ctx, data, t, { single: targets.length === 1 });
    rolls.push(...extra.rolls);
    const args = {
      // Preparação Estratégica: +2 de dano contra o alvo estudado.
      total: g.roll.total + extra.total + damageBonusAgainst(actor, t) + (powerTargets?.has(t.uuid) ? POWER.damage : 0),
      halvings: g.built.halvings + def.halvings + da.halvings + (abil.halvings ?? 0) + field.halvings,
      flatReduction: def.flatReduction + da.flatReduction + fieldRed,
      // Unaware: ignora os estágios do outro lado.
      attackerStageBonus: useStages && !tk.has("unaware") ? attackerDamageBonus(atkStages, { melee: ctx.melee, prof: ctx.prof, crit: opts.crit && !da.noCrit }) : 0,
      burnedMelee: setting("autoStatusTurnEffects") && burned,
      defenderStageBonus: useStages && t.system.attributes?.stages && !attKeys.has("unaware")
        ? defenderDamageReduction(t.system.attributes.stages, { melee: ctx.melee, prof: t.system.attributes.prof ?? 2, crit: opts.crit && !da.noCrit }) : 0,
      effectiveness: mult
    };
    const res = resolveDamage(args);
    // False Swipe e Hold Back: nunca derrubam.
    // Reflect, Light Screen, Aurora Veil: ½ (ou ⅔ ampliado); crítico e Infiltrator ignoram.
    const barrier = barrierDamageFactor(actor, item, t, { melee: ctx.melee, crit: opts.crit && !da.noCrit });
    if (barrier.factor < 1) res.damage = Math.floor(res.damage * barrier.factor);
    if (specialEnabled() && NON_LETHAL.has(ctx.id)) res.damage = Math.min(res.damage, Math.max(0, (hp.value ?? 0) + (hp.temp ?? 0) - 1));
    const heldNotes = def.sources.map(k => heldName(t, k)).join(", ");
    const abilityNotes = [...new Set([
      ...[...da.sources, ...multSources].map(k => abilityName(t, k)),
      ...pair.sources.map(k => abilityName(actor, k)),
      ...(stakeout ? [abilityName(actor, "stakeout")] : []),
      ...(tk.has("grass-pelt") && fieldTerrain === "grassy" && ctx.melee ? [abilityName(t, "grass-pelt")] : []),
      ...auraT.sources.map(k => T(`PMP.Ability.aura.${k}`)),
      ...barrier.names
    ])].join(", ");
    rows.push({
      uuid: t.uuid, name: t.name, damage: res.damage, mult, multLabel: T(effectivenessLabel(mult)), steps: res.steps,
      half: Math.floor(res.damage / 2), heldNotes, abilityNotes, args,
      rolled: [g.roll.total !== roll.total || g.formula !== formula ? `${g.formula} = ${g.roll.total}` : "", extra.note].filter(Boolean).join(" · "),
      absorb: da.absorb, charge: da.chargeOnHit
    });
  }

  const content = await renderTemplate(tpl("chat/move-damage.hbs"), {
    item, total: roll.total, formula, rows, healing, crit: opts.crit, stab: ctx.stab, halvings: built.halvings,
    heldNotes: [...(held.sources ?? []).map(k => heldName(actor, k)), ...(useGem ? [gemName] : [])].join(", "),
    abilityNotes: healing ? "" : abilityNotesFor(actor, ctx),
    typeColor: CONFIG.PMP.types[ctx.moveType]?.color,
    note: [paid.aimed ? T("PMP.React.aimedNote") : "", extras.enhanced ? T("PMP.React.enhancedNote") : "", paid.double ? T("PMP.React.doubleNote") : "",
      ...featNotes, powerTargets?.size ? T("PMP.PokeFeat.powerDamage", { n: POWER.damage, targets: [...powerTargets].map(u => targets.find(t => t.uuid === u)?.name).filter(Boolean).join(", ") }) : ""
    ].filter(Boolean).join(" · ")
  });
  const msg = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), content, rolls,
    flags: { [SYSTEM_ID]: { move: { ...data, damage: {
      rows, healing, crit: opts.crit, moveType: ctx.moveType, fromAttack: !!data.attack,
      attackerUuid: actor.uuid, melee: ctx.melee, lifeOrb: !healing && !!held.lifeOrb,
      base: roll.total, formula, stab: ctx.stab, halvings: built.halvings, applied: setting("autoApplyDamage"), moveId: ctx.id
    } } } }
  }, messageOptions());
  if (setting("autoApplyDamage")) await applyDamageRows(rows, { healing, crit: opts.crit, moveType: ctx.moveType, attackerUuid: actor.uuid, melee: ctx.melee, lifeOrb: !healing && !!held.lifeOrb, messageId: msg.id, fromAttack: !!data.attack, moveId: ctx.id, base: roll.total });
  if (!healing) await effectsAfterDamage(message, data, item, actor, targets);
  return msg;
}

/**
 * Depois da rolagem de dano: efeitos guardados do ataque/teste e os "ao usar" dos Moves de dano
 * (Overheat, Close Combat). Uma vez por mensagem de origem (rolar o dano de novo não repete).
 */
async function effectsAfterDamage(message, data, item, actor, targets) {
  if (!moveEffectsEnabled()) return;
  const effects = await moveEffects(item);
  const mark = async (msg, flag) => {
    if (!msg) return;
    if (msg.isOwner) await msg.setFlag(SYSTEM_ID, flag, true);
    else await ownerCall(msg, "setFlag", SYSTEM_ID, flag, true);
  };
  let due = null;
  // "Ao usar": uma vez por card do Move.
  const card = game.messages.get(data.cardId ?? message.id) ?? message;
  if (!card.getFlag(SYSTEM_ID, "useEffectsDone")) {
    due = dueEffects(effects, "use", targets.map(t => ({ uuid: t.uuid })), dueOptions(actor));
    await mark(card, "useEffectsDone");
  }
  // Do ataque (esta mensagem) ou do teste (mensagem de testes deste card): uma vez por mensagem de origem.
  let source = null, stored = null;
  if (data.attack) { source = message; stored = data.attack.effects; }
  else {
    source = game.messages.contents.findLast(m => m.getFlag(SYSTEM_ID, "move")?.saves && m.getFlag(SYSTEM_ID, "move").cardId === message.id) ?? null;
    stored = source?.getFlag(SYSTEM_ID, "move").saves.effects ?? null;
  }
  if (stored && !source.getFlag(SYSTEM_ID, "effectsDone")) {
    due = due ? mergeDue(due, stored) : stored;
    await mark(source, "effectsDone");
  }
  if (due) await applyEffectsDue(actor, item, effects, due);
}

/**
 * Alvos que recebem +10 dos Mestres de Combate: os atingidos por um ataque com −5, ou os que
 * falharam no teste de um Move com CD −5 (último teste rolado a partir deste card).
 */
function powerTargetsFor(message, data) {
  if (data.attack) return data.attack.power ? new Set(data.attack.rows.filter(r => r.hit).map(r => r.uuid)) : null;
  const saves = game.messages.contents.findLast(m => {
    const f = m.getFlag(SYSTEM_ID, "move");
    return f?.saves && f.cardId === message.id;
  })?.getFlag(SYSTEM_ID, "move").saves;
  return saves?.power ? new Set(saves.rows.filter(r => !r.success).map(r => r.uuid)) : null;
}

/** Aplica o dano de linhas (todas ou uma). */
export async function applyDamageRows(rows, {
  healing = false, crit = false, moveType = null, factor = 1, attackerUuid = null, melee = false, lifeOrb = false, messageId = null,
  fromAttack = true, moveId = null, base = 0
} = {}) {
  const attacker = attackerUuid ? await fromUuid(attackerUuid) : null;
  const attackerKeys = attacker ? [...abilityKeys(attacker)] : [];
  // O Move (Substitute: som e "ignora Substitute" atravessam).
  const moveItem = moveId ? attacker?.items?.find(i => i.system.identifier === moveId) ?? null : null;
  let dealt = false;
  const dealtList = [];
  for (const r of rows) {
    const a = await fromUuid(r.uuid);
    if (!a) continue;
    if (!a.isOwner) { ui.notifications.warn(T("PMP.Chat.notOwner", { name: a.name })); continue; }
    // Passiva que absorve o Move (Volt Absorb, Flash Fire, Sap Sipper…): cura / estágios / marca, sem dano.
    if (!healing && r.absorb) {
      await absorbMove(a, r.absorb);
      continue;
    }
    // Ataques Disciplinados (Colecionador 15): pode deixar o Pokémon com 1 PV.
    // Terreno lamacento: Elétrico pela metade.
    const tf = healing ? 1 : terrainDamageFactor(a, moveType);
    const amount = healing ? Math.floor(r.damage * factor) : await disciplinedAmount(attacker, a, Math.floor(r.damage * factor * tf));
    const hpBefore = a.system.attributes?.hp?.value ?? 0;
    const tempBefore = a.system.attributes?.hp?.temp ?? 0;
    await a.applyDamage(healing ? -amount : amount, { critical: crit, moveType, fromMove: !healing, attackerKeys, melee, moveName: moveItem?.name ?? "", ignoresSub: !!moveItem?.system.ignoresSubstitute });
    if (!healing && amount > 0) {
      dealt = true;
      // Dano de fato (dreno, recuo) e o último golpe recebido (Counter, Mirror Coat).
      const lost = Math.max(0, hpBefore + tempBefore - (a.system.attributes?.hp?.value ?? 0) - (a.system.attributes?.hp?.temp ?? 0));
      dealtList.push({ actor: a, amount: lost });
      if (lost > 0) await recordReceived(a, { amount: lost, melee, attackerUuid });
      await heldOnDamaged(a, attacker, { moveType, mult: r.mult ?? 1, damage: amount, melee });
      // Enigma (super efetivo), Kee (corpo a corpo), Maranga (ataque à distância).
      await berriesOnHit(a, { melee: fromAttack && melee, ranged: fromAttack && !melee, mult: r.mult ?? 1 });
      const fainted = hpBefore > 0 && (a.system.attributes?.hp?.value ?? 0) <= 0;
      await afterDamageReactions(a, attacker, {
        melee, fainted, hpBefore, charge: !!r.charge && !fainted, fromAttack,
        applyStages: (who, stages, by) => stagesTo(who, stages, by)
      });
      // Stamina, Justified, Anger Point, Seed Sower, Cotton Down… e Moxie de quem derrubou.
      await stageReactionsAfterHit(a, attacker, { moveType, crit, hpBefore, fainted });
      // Rage: +1 Ataque ao sofrer dano de um ataque de alvo único.
      await contOnDamaged(a, attacker, { single: rows.length === 1, fromAttack });
      // Terreno: Elétrico em molhado espalha, Gelo prende, Fogo solta, escorregadio empurra.
      await terrainAfterHit(a, attacker, { moveType, single: rows.length === 1, amount: lost, melee: fromAttack && melee });
      // Spicy Spray, Emergency Exit/Wimp Out, Eject Button, Magician/Thief/Covet.
      await afterMoveDamage(a, attacker, { hpBefore, melee, moveId, fromAttack });
    }
  }
  if (dealt && attacker) await heldOnDealtDamage(attacker, { lifeOrb, messageId });
  // Dreno (Giga Drain…) e recuo (Double-Edge…).
  if (!healing && attacker && moveId) await recoilAndDrain(attacker, moveId, { dealt: dealtList, rolled: base, messageId });
}

/** Passiva que absorve o Move: cura pelo nível, estágios (Sap Sipper, Motor Drive…) ou Flash Fire. */
async function absorbMove(target, absorb) {
  if (absorb.heal) {
    const hp = target.system.attributes.hp;
    if (hp.value > 0 && hp.value < hp.max) await target.applyDamage(-absorb.heal);
    await abilityChat(target, absorb.key, "PMP.Ability.absorbHeal", { amount: absorb.heal });
  } else if (absorb.stages) {
    await applyStageMap(target, absorb.stages, { by: target.uuid });
    await abilityChat(target, absorb.key, "PMP.Ability.absorbStages", { stages: stageText(absorb.stages) });
  } else if (absorb.flag) {
    await target.setFlag(SYSTEM_ID, absorb.flag, true);
    await abilityChat(target, absorb.key, "PMP.Ability.flashFire");
  } else {
    await abilityChat(target, absorb.key, "PMP.Ability.immune");
  }
}

/** Reações do item de quem recebeu o dano. */
async function heldOnDamaged(target, attacker, { moveType, mult, damage, melee }) {
  const keys = heldKeys(target);
  if (!keys.size) return;
  for (const t of onHitTriggers(keys, { moveType, mult, damage })) {
    const name = await consumeHeld(target, t.key);
    await applyStageMap(target, t.stages);
    await heldChat(target, t.key, "PMP.Held.consumedStages", { item: name, stages: stageText(t.stages) });
  }
  if (keys.has("air-balloon")) {
    const name = await consumeHeld(target, "air-balloon");
    await heldChat(target, "air-balloon", "PMP.Held.balloonPopped", { item: name });
  }
  if (keys.has("rocky-helmet") && melee && attacker && attacker !== target) {
    const dmg = target.system.attributes?.prof ?? 2;
    if (attacker.isOwner) await attacker.applyDamage(dmg, { typeless: true });
    await heldChat(target, "rocky-helmet", "PMP.Held.rockyHelmet", { target: attacker.name, damage: dmg });
  }
}

/** Reações do item de quem causou o dano: Life Orb (recuo, 1 vez por Move) e Shell Bell (1 vez por rodada). */
async function heldOnDealtDamage(attacker, { lifeOrb, messageId }) {
  const keys = heldKeys(attacker);
  if (!keys.size || !attacker.isOwner) return;
  const level = attacker.system.details?.level ?? 1;
  if (lifeOrb && keys.has("life-orb") && (!messageId || attacker.getFlag(SYSTEM_ID, "lifeOrbPaid") !== messageId)) {
    if (messageId) await attacker.setFlag(SYSTEM_ID, "lifeOrbPaid", messageId);
    const dmg = lifeOrbRecoil(level);
    await attacker.applyDamage(dmg, { typeless: true });
    await heldChat(attacker, "life-orb", "PMP.Held.lifeOrb", { damage: dmg });
  }
  if (keys.has("shell-bell")) {
    const round = game.combat?.started ? `${game.combat.id}:${game.combat.round}` : null;
    if (!round || attacker.getFlag(SYSTEM_ID, "shellBellRound") !== round) {
      if (round) await attacker.setFlag(SYSTEM_ID, "shellBellRound", round);
      const heal = shellBellHeal(level);
      await attacker.applyDamage(-heal);
      await heldChat(attacker, "shell-bell", "PMP.Held.healed", { amount: heal });
    }
  }
}

/**
 * Passivas que barram o efeito do Move num alvo: Shield Dust (efeitos adicionais de Moves de dano),
 * imunidades a Moves de status (Volt Absorb, Soundproof, Good as Gold…). Retorna a chave ou null.
 */
function abilityBlocksEffect(actor, item, target) {
  if (target === actor) return null;
  // Covert Cloak: ignora os efeitos adicionais dos Moves de dano de outros.
  if (item.system.hasDamage && heldKeys(target).has("covert-cloak")) return "covert-cloak";
  const attKeys = abilityKeys(actor);
  // Mycelium Might: Moves de Status ignoram as Passivas de quem recebe.
  if (!item.system.hasDamage && attKeys.has("mycelium-might")) return null;
  const tk = defenderKeysFor(target, attKeys);
  if (!tk.size) return null;
  if (item.system.hasDamage) return tk.has("shield-dust") ? "shield-dust" : null;
  const type = effectiveMoveType(attKeys, { moveType: item.system.moveType, moveName: item.name, damaging: false, hangry: !!actor.getFlag?.(SYSTEM_ID, "hangry") }).type;
  const da = defenderAbilityMods(tk, { moveType: type, moveName: item.name, damaging: false, self: false, ally: areAllies(actor, target) });
  return da.immune ? da.sources[0] : null;
}

/** Utility Umbrella: os Moves do portador ignoram chuva e sol. */
function umbrellaWeather(actor, weather) {
  // Mega Sol: os Moves do portador agem como sob luz solar intensa.
  if (abilityKeys(actor).has("mega-sol")) return "sun";
  return ["rain", "sun", "primalRain", "primalSun"].includes(weather) && heldKeys(actor).has("utility-umbrella") ? "" : weather;
}

/** Passivas do defensor, com Mold Breaker (Ability Shield protege). */
function defenderKeysFor(target, attackerKeys) {
  const keys = abilityKeys(target);
  return heldKeys(target).has("ability-shield") ? keys : effectiveDefenderKeys(keys, attackerKeys);
}

/** Mensagem de efeito barrado por Passiva ou pelo Covert Cloak. */
async function blockedChat(target, key, item) {
  if (key === "covert-cloak") return heldChat(target, key, "PMP.Extra.covertCloak", { move: item.name });
  return abilityChat(target, key, "PMP.Ability.blocksEffect", { move: item.name });
}

/** Fonte do estágio para as regras opcionais de acúmulo: Move de status (não causa dano direto) ou de dano. */
const stackOf = item => ({ key: item.name, kind: item.system.hasDamage ? "damage" : "status" });

/** Sheer Force: Moves de dano com efeito adicional não provocam o efeito. */
async function sheerForceBlocks(actor, item) {
  if (!item.system.hasDamage || !abilityKeys(actor).has("sheer-force") || !hasSecondaryEffect(moveEffectsSync(item), item.name)) return false;
  await abilityChat(actor, "sheer-force", "PMP.Ability.sheerForceBlocked", { move: item.name });
  return true;
}

/** Aplica as mudanças de estágio do Move pelo botão (com a automação ligada, só as que ficam no botão). */
export async function applyMoveStages(message) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item) return;
  const effects = await moveEffects(item);
  const auto = moveEffectsEnabled();
  const targets = await targetActors(data);
  const sheer = await sheerForceBlocks(actor, item);
  const env = currentEnv();
  for (const s of effects.stages) {
    if ((auto && !isManual(s)) || !envMatches(s, env)) continue;
    // Sheer Force só suprime estágio negativo no alvo ou positivo no usuário.
    if (sheer && (s.target === "self" ? s.value > 0 : s.value < 0)) continue;
    const list = s.target === "self" ? [actor] : targets;
    for (const a of list) {
      if (a?.type !== "pokemon") continue;
      const block = s.target === "self" ? null : abilityBlocksEffect(actor, item, a);
      if (block) { await blockedChat(a, block, item); continue; }
      await stagesTo(a, { [s.stat]: s.value }, actor, stackOf(item));
    }
  }
}

/** Aplica uma condição do Move pelo botão (a quem ela se destina: alvos ou o próprio usuário). */
export async function applyMoveCondition(message, index) {
  const { data, item, actor } = await resolveFromMessage(message);
  if (!item) return;
  const cond = (await moveEffects(item)).conditions[index];
  if (!cond) return;
  if (actor && cond.target !== "self" && await sheerForceBlocks(actor, item)) return;
  const list = cond.target === "self" ? [actor] : await targetActors(data);
  for (const a of list) {
    if (!a) continue;
    const block = actor && cond.target !== "self" ? abilityBlocksEffect(actor, item, a) : null;
    if (block) { await blockedChat(a, block, item); continue; }
    await giveCondition(a, cond.status, cond.target === "self" ? null : actor, item);
  }
}

/** Condição a quem for: dono aplica (com imunidades); senão, pelo Mestre. */
async function giveCondition(a, status, source = null, item = null) {
  const opts = source ? { source: source.uuid } : {};
  // Moves de som e os que ignoram Substitute atravessam o escudo.
  if (item && (item.system.ignoresSubstitute || SOUND_MOVES.has(item.name.toLowerCase()))) opts.bypassSub = true;
  if (a.isOwner) return a.applyCondition(status, opts);
  await ownerCall(a, "applyCondition", status, opts);
  return true;
}

/**
 * Aplica os efeitos que dispararam (automação): condições e estágios nos alvos e no usuário,
 * respeitando Sheer Force, Shield Dust e as imunidades. Um resumo vai para o chat.
 * @param {object} due   rules/move-effects.mjs dueEffects
 */
export async function applyEffectsDue(actor, item, effects, due) {
  if (!hasDue(due)) return;
  const lines = [];
  const useConditions = setting("autoMoveConditions"), useStages = setting("autoStages");
  // Sheer Force: Moves de dano não provocam os efeitos adicionais (condição/estágio negativo no alvo, estágio positivo no usuário).
  const sheer = item.system.hasDamage && abilityKeys(actor).has("sheer-force") && hasSecondaryEffect(effects, item.name);
  const condLabel = c => T(CONFIG.PMP.conditions[c.status]?.label ?? c.status);
  const rolls = [];
  const apply = async (who, idx, isSelf) => {
    const parts = [];
    // Tabelas (Tri Attack d6, Diamond Storm d4): um dado por tamanho para cada criatura.
    const results = {};
    const passes = async e => {
      if (!needsRoll(e)) return true;
      const die = e.roll.die;
      if (results[die] === undefined) {
        const r = await new foundry.dice.Roll(`1d${die}`).evaluate();
        results[die] = r.total;
        rolls.push(r);
        parts.push(`d${die} = ${r.total}`);
      }
      return rollPasses(e, results[die]);
    };
    const block = isSelf ? null : abilityBlocksEffect(actor, item, who);
    if (block) {
      await blockedChat(who, block, item);
      return;
    }
    if (useConditions) {
      for (const i of idx.conditions) {
        const c = effects.conditions[i];
        if (!c || (sheer && !isSelf) || !(await passes(c))) continue;
        if (await giveCondition(who, c.status, actor, item)) parts.push(condLabel(c));
      }
    }
    if (useStages && who.type === "pokemon") {
      const map = {};
      for (const i of idx.stages) {
        const s = effects.stages[i];
        if (!s || (sheer && (isSelf ? s.value > 0 : s.value < 0)) || !(await passes(s))) continue;
        map[s.stat] = (map[s.stat] ?? 0) + s.value;
      }
      if (Object.keys(map).length) {
        await stagesTo(who, map, actor, stackOf(item));
        parts.push(stageText(map));
      }
    }
    if (parts.length) lines.push(`<strong>${foundry.utils.escapeHTML(who.name)}</strong>: ${parts.join(", ")}`);
  };
  if (due.self.conditions.length || due.self.stages.length) await apply(actor, due.self, true);
  for (const t of due.targets) {
    const a = await fromUuid(t.uuid);
    if (a && a !== actor) await apply(a, t, false);
  }
  if (sheer) lines.push(T("PMP.Ability.sheerForceBlocked", { move: foundry.utils.escapeHTML(item.name) }));
  if (!lines.length) return;
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-move-effects"><p><i class="fa-solid fa-wand-magic-sparkles"></i> ${T("PMP.Move.effectsApplied", { move: foundry.utils.escapeHTML(item.name) })}</p><p>${lines.join("<br>")}</p></div>`,
    rolls
  });
}

/** Acupressure: +2 num estágio sorteado no d8 (8 ou atributo em +6 = rola de novo), em si ou num aliado alvo. */
async function acupressure(actor) {
  const ally = currentTargets().map(t => t.actor).find(a => a && a !== actor && areAllies(actor, a));
  const who = ally ?? actor;
  const stages = who.system.attributes?.stages ?? {};
  if (acupressureMaxed(stages)) return;
  const rolls = [];
  let stat = null;
  for (let i = 0; i < 40 && !stat; i++) {
    const r = await new foundry.dice.Roll("1d8").evaluate();
    rolls.push(r.total);
    stat = acupressurePick(r.total, stages);
  }
  if (!stat) return;
  if (who.isOwner) await stagesTo(who, { [stat]: 2 }, actor);
  else await ownerCall(who, "changeStage", stat, 2, { by: actor.uuid });
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-move-effects"><p><i class="fa-solid fa-hand-dots"></i> ${T("PMP.Move.acupressureDone", {
      name: foundry.utils.escapeHTML(who.name), rolls: rolls.join(", "), stat: T(CONFIG.PMP.stages[stat] ?? stat) })}</p></div>`
  });
}

/** Serene Grace dobra as faixas de natural. */
function dueOptions(actor) {
  return { sereneGrace: abilityKeys(actor).has("serene-grace"), env: currentEnv() };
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
  // Spikes, Stealth Rock, Toxic Spikes, Sticky Web: a área vira armadilha.
  await markHazardTemplate(doc, actor, item);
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
          case "attackDark": await rollMoveAttack(message, { event: ev, darkAdvantage: true }); break;
          case "attackPower": await rollMoveAttack(message, { event: ev, power: true }); break;
          case "savePower": await rollMoveSaves(message, { event: ev, power: true }); break;
          case "save": await rollMoveSaves(message, { event: ev }); break;
          case "damage": await rollMoveDamage(message, { event: ev }); break;
          case "stages": await applyMoveStages(message); break;
          case "condition": await applyMoveCondition(message, Number(btn.dataset.index)); break;
          case "area": await placeMoveArea(message); break;
          case "applyAll": case "applyHalfAll": {
            const d = flags.damage;
            await applyDamageRows(d.rows, { ...d, messageId: message.id, factor: action === "applyHalfAll" ? 0.5 : 1 });
            break;
          }
          case "applyOne": {
            const d = flags.damage;
            const row = d.rows.find(r => r.uuid === btn.dataset.uuid);
            if (row) await applyDamageRows([row], { ...d, messageId: message.id, factor: Number(btn.dataset.factor ?? 1) });
            break;
          }
        }
      } finally {
        btn.disabled = false;
      }
    });
  });
}
