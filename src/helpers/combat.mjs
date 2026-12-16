/**
 * Motor de turnos do combate (Livro de Regras, "A Ordem de Combate", p. 48).
 * Uma fila única trata cada troca de turno, nesta ordem:
 *  1. fim do turno de quem saiu (cura → dano → contadores → condições de status);
 *  2. na rodada nova: clima/barreiras vencidos, trocas pendentes e iniciativa recalculada
 *     (estágio de Velocidade, Paralisado, Passivas de clima, Quick Claw…), que já vale nesta rodada;
 *  3. início do turno de quem entrou (clima, Congelado, prisões…) e depois a janela do Treinador.
 * Só o Mestre ativo executa, para não duplicar.
 */
import { contEndOfTurn, contStartOfTurn, contNewRound } from "./continuous-moves.mjs";
import { environmentStartOfTurn } from "./environment.mjs";
import { clearTeamBuff } from "./trainer-classes.mjs";
import { windowTurnStart, windowTurnEnd, windowCombatStart, combatTrainers, markExpired, windowEnabled } from "./trainer-window.mjs";
import { humanStartOfTurn, humanEndOfTurn } from "./human-conditions.mjs";
import { switchingNewRound, markEnteredDone } from "./switching.mjs";
import { renewActions, renewReaction } from "./actions.mjs";
import { economyStartOfTurn, economyEndOfTurn, surpriseAtStart, moveState } from "./combat-actions.mjs";
import { terrainEndOfTurn, checkAirborne } from "./terrain.mjs";
import { concentrationStartOfTurn } from "./concentration.mjs";
import { bleedingStart, endDodge } from "./condition-effects.mjs";
import { adjustFieldInitiative, enterAllOnStart, speedStageInitiative } from "./ability-battle.mjs";
import { clearCombatMarks } from "./class-combat.mjs";
import { SYSTEM_ID } from "../config.mjs";
import { burnDamage, poisonDamage, badPoisonDamage, thawCheck, wakeCheck, drowsyCanUseMoves, drowsyTurn } from "../rules/conditions.mjs";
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
import { clearBattleField, battleWeather, expireBattleField } from "./battlefield.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const setting = key => game.settings.get(SYSTEM_ID, key);
const alive = a => (a?.system?.attributes?.hp?.value ?? 0) > 0;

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

/**
 * Fim do turno de um Pokémon, na ordem do livro ("Final do Turno", p. 48):
 *  1. efeitos de cura; 2. efeitos de dano; 3. contadores finais;
 *  e os efeitos das condições de status por último ("ocorrem sempre após qualquer outro efeito de final
 *  de turno de outras fontes", p. 72). O dano de status só vale para o status que já existia quando o
 *  turno terminou (Flame Orb/Toxic Orb aplicam o status agora; o dano vem no próximo turno).
 */
export async function endOfTurn(actor) {
  if (actor?.type !== "pokemon" || !alive(actor)) return;
  const statusOn = setting("autoStatusTurnEffects");
  const had = new Set(actor.statuses);
  const step = async fn => { if (alive(actor)) await fn(); };

  // 1. Cura: Leftovers, Black Sludge (Venenoso), Rain Dish, Ice Body, Dry Skin (chuva), Grassy Terrain,
  //    Aqua Ring, Ingrain, Wish.
  if (statusOn) {
    await step(() => heldEndOfTurn(actor, "heal"));
    await step(() => abilityEndOfTurn(actor, { phase: "heal" }));
  }
  await step(() => contEndOfTurn(actor, { phase: "heal" }));
  // 2. Dano: Black Sludge, Solar Power, Dry Skin (sol), prisões, redemoinhos, Leech Seed, Nightmare, Curse, Bad Dreams.
  if (statusOn) {
    await step(() => heldEndOfTurn(actor, "damage"));
    await step(() => abilityEndOfTurn(actor, { phase: "damage" }));
  }
  await step(() => trapsEndOfTurn(actor, { phase: "damage" }));
  await step(() => fieldEffectsEndOfTurn(actor, { phase: "damage" }));
  if (statusOn) await step(() => extrasEndOfTurn(actor, { phase: "damage" }));
  // 3. Contadores: proteções/recarga, estágios das prisões, Taunt/Encore/Disable, Dynamax, Speed Boost,
  //    Slow Start, curas das Passivas (Immunity, Hydration, Shed Skin…), orbes, Hunger Switch, Harvest, Healer.
  await step(() => specialEndOfTurn(actor));
  await step(() => trapsEndOfTurn(actor, { phase: "counters" }));
  await step(() => fieldEffectsEndOfTurn(actor, { phase: "counters" }));
  // Perish Song, Magnet Rise, Telekinesis, Embargo, Throat Chop, Charge.
  await step(() => contEndOfTurn(actor, { phase: "counters" }));
  if (!statusOn) return;
  await step(() => tickDynamax(actor));
  await step(() => abilityEndOfTurn(actor, { phase: "counters" }));
  await step(() => abilityEndOfTurnCures(actor));
  await step(() => abilityCuresBeforeStatus(actor));
  await step(() => heldEndOfTurn(actor, "condition"));
  await step(() => formsEndOfTurn(actor));
  await step(() => harvestEndOfTurn(actor));
  await step(() => extrasEndOfTurn(actor, { phase: "counters" }));
  // 4. Condições de status.
  await step(() => statusEndOfTurn(actor, had));
}

/** Efeitos das condições de status no fim do turno (dano e contadores). */
async function statusEndOfTurn(actor, had) {
  const prof = actor.system.attributes.prof;
  const st = new Set([...actor.statuses].filter(s => had.has(s)));
  let turns = { ...(actor.system.attributes.statusTurns ?? {}) };
  const keys = abilityKeys(actor);

  // Magic Guard: sem dano indireto. Heatproof: queimadura causa ½ Prof (mín. 1).
  if (st.has("burned") && !keys.has("magic-guard")) {
    const dmg = keys.has("heatproof") ? Math.max(1, Math.floor(prof / 2)) : burnDamage(prof);
    await actor.applyDamage(dmg, { typeless: true });
    await say(actor, "PMP.Status.burnTick", { damage: dmg });
  }
  const poisonHeal = poisonHealAmount(keys, { statuses: [...st], level: actor.system.details.level });
  if (poisonHeal) {
    // Poison Heal: cura em vez de sofrer o dano do veneno.
    const hp = actor.system.attributes.hp;
    if (hp.value > 0 && hp.value < hp.max) {
      await actor.applyDamage(-poisonHeal);
      await abilityChat(actor, "poison-heal", "PMP.Ability.healed", { amount: poisonHeal });
    }
    if (st.has("badlyPoisoned")) turns.badlyPoisoned = (turns.badlyPoisoned ?? 0) + 1;
  } else if (keys.has("magic-guard") || actor.statuses.has("petrified")) {
    // Magic Guard: sem dano de envenenamento. Petrificado: o veneno fica suspenso.
  } else if (st.has("badlyPoisoned") && alive(actor)) {
    turns.badlyPoisoned = (turns.badlyPoisoned ?? 0) + 1;
    const dmg = badPoisonDamage(prof, turns.badlyPoisoned);
    await actor.applyDamage(dmg, { typeless: true });
    await say(actor, "PMP.Status.poisonTick", { damage: dmg });
  } else if (st.has("poisoned") && alive(actor)) {
    const dmg = poisonDamage(actor.system.details.level);
    await actor.applyDamage(dmg, { typeless: true });
    await say(actor, "PMP.Status.poisonTick", { damage: dmg });
  }
  if (!alive(actor)) return;
  // Contadores podem ter sido mudados pelos passos anteriores: parte do valor atual + o veneno grave.
  turns = { ...(actor.system.attributes.statusTurns ?? {}), ...(turns.badlyPoisoned ? { badlyPoisoned: turns.badlyPoisoned } : {}) };

  if (actor.statuses.has("asleep") && !turns.sleepAtStart) {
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
  if (actor.statuses.has("drowsy")) turns.drowsy = (turns.drowsy ?? 0) + 1;
  if (actor.statuses.has("confused")) {
    turns.confused = (turns.confused ?? 0) + 1;
    if (turns.confused >= (turns.confusedDuration ?? 99)) {
      await actor.setStatusTurns(turns);
      await actor.removeCondition("confused");
      await say(actor, "PMP.Status.confusionEnds");
      turns = { ...(actor.system.attributes.statusTurns ?? {}) };
    }
  }
  // Atordoado fora do próprio turno: até o fim deste turno. No próprio turno: até o início do próximo.
  if (actor.statuses.has("stunned") && !turns.stunnedOwnTurn) {
    await actor.removeCondition("stunned");
    turns = { ...(actor.system.attributes.statusTurns ?? {}) };
  }
  await actor.setStatusTurns(turns);

  // Fim do período de carência ("até o final de seu próximo turno").
  const grace = actor.effects.find(e => e.statuses?.has("gracePeriod"));
  if (grace) {
    const until = grace.getFlag(SYSTEM_ID, "graceUntilRound") ?? 0;
    if ((game.combat?.round ?? 0) >= until) await grace.delete();
  }
}

/** Itens segurados no fim do turno: Leftovers, Black Sludge (cura/dano), Flame Orb, Toxic Orb (condição). */
async function heldEndOfTurn(actor, phase = "all") {
  const keys = heldKeys(actor);
  if (!keys.size || actor.system.attributes.hp.value <= 0) return;
  const effects = endOfTurnEffects(keys, {
    types: actor.system.typeList ?? [], prof: actor.system.attributes.prof, level: actor.system.details.level
  });
  const kind = e => (e.heal ? "heal" : e.damage ? "damage" : "condition");
  for (const e of effects) {
    if (phase !== "all" && kind(e) !== phase) continue;
    if (!alive(actor)) return;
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
  // Sangrando: teste de CON CD 15.
  await bleedingStart(actor);
  if (actor.system.attributes.hp.value <= 0) return;
  // Dormindo depois de um turno sem Moves pela sonolência: o teste de acordar é no início do turno (p. 72).
  const st0 = actor.system.attributes.statusTurns ?? {};
  if (actor.statuses.has("asleep") && st0.sleepAtStart) {
    const eb = earlyBird(abilityKeys(actor));
    const turns = { ...st0, asleep: (st0.asleep ?? 0) + eb.step };
    const r = await d(eb.formula);
    if (wakeCheck(turns.asleep, r.total)) {
      delete turns.sleepAtStart;
      await actor.setStatusTurns(turns);
      await actor.removeCondition("asleep");
      await say(actor, "PMP.Status.woke", { roll: r.total }, [r]);
    } else {
      await actor.setStatusTurns(turns);
      await say(actor, "PMP.Status.stillAsleep", { roll: r.total }, [r]);
    }
  }
  // Sonolento num turno sem Moves: o Move de preparação (Fly, Dig…) é interrompido.
  const charging = actor.getFlag(SYSTEM_ID, "charging");
  if (actor.statuses.has("drowsy") && charging && !drowsyCanUseMoves(drowsyTurn(st0.drowsy))) {
    await actor.unsetFlag(SYSTEM_ID, "charging");
    await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }), content: `<p class="pmp-fail">${game.i18n.format("PMP.Human.chargeInterrupted", { name: actor.name, move: charging.name ?? "" })}</p>` });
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

/* -------------------------------------------- */
/*  Motor de turnos                             */
/* -------------------------------------------- */

/**
 * Uma fila só para todas as trocas de turno: cada troca termina (fim do turno anterior, início de
 * rodada, início do turno novo) antes da próxima começar, mesmo com cliques rápidos em "próximo turno".
 */
let queue = Promise.resolve();
function enqueue(fn) {
  queue = queue.then(fn).catch(err => console.error(`${SYSTEM_ID} | motor de turnos`, err));
  return queue;
}

/** Fim do turno de um combatente. */
async function endOfCombatantTurn(combat, c) {
  const actor = c?.actor;
  if (!actor) return;
  await markEnteredDone(combat, actor);
  if (actor.type === "pokemon") await endOfTurn(actor);
  // Surpreso: acaba no fim do 1º turno.
  await economyEndOfTurn(combat, actor);
  // Treinador com turno próprio (sem a regra da janela): Em Chamas, Envenenado.
  if (actor.type !== "pokemon" && !windowEnabled()) await humanEndOfTurn(actor);
  // Terreno: movediço prende quem ficou parado; gelo solta; Disparada escorregadia.
  await terrainEndOfTurn(combat, actor, moveState(actor, combat).moved ?? 0);
  await windowTurnEnd(combat, c);
}

/** Início do turno de um combatente. */
async function startOfCombatantTurn(combat, c) {
  const actor = c?.actor;
  // Efeitos do Treinador "até o seu próximo turno" vencem na mesma contagem de iniciativa da rodada seguinte.
  for (const t of combatTrainers(combat)) {
    const buff = t.getFlag(SYSTEM_ID, "teamBuff");
    if (buff && markExpired(buff, combat)) await clearTeamBuff(t);
  }
  if (!actor) return;
  // A reação compartilhada deste Pokémon volta no início do turno dele; Esquivar acaba.
  await renewReaction(combat, c);
  await endDodge(actor);
  // Ajudar e Preparar vencem; aviso do alcance de comando (30 m).
  await economyStartOfTurn(combat, actor);
  // Concentração: venceu a duração? Uproar oferece a repetição.
  await concentrationStartOfTurn(combat, actor);
  // Em voo sem sustentação: cai.
  await checkAirborne(actor);
  // Encrenca em Dobro: "atacado com vantagem" acaba no início do próximo turno do exposto.
  const exposed = actor.getFlag(SYSTEM_ID, "exposed");
  if (exposed && !(exposed.round === combat.round && exposed.turn === combat.turn)) await actor.unsetFlag(SYSTEM_ID, "exposed");
  if (actor.type === "pokemon") {
    // Proteções, Endure, recarga e ação perdida; prisões.
    await specialStartOfTurn(actor);
    await trapsStartOfTurn(actor);
    // Roost/Rage acabam; Future Sight e Doom Desire chegam.
    await contStartOfTurn(actor);
    if (setting("autoStatusTurnEffects")) {
      await startOfTurn(actor);
      await extrasStartOfTurn(actor, battleWeather());
    }
  }
  // Treinador com turno próprio (sem a regra da janela): Confuso.
  if (actor.type !== "pokemon" && !windowEnabled()) await humanStartOfTurn(actor);
  // Sem ar (asfixia) e Sufocado.
  if (actor.type === "pokemon" || !windowEnabled()) await environmentStartOfTurn(actor);
  // Depois dos efeitos de início do turno: a janela do Treinador.
  await windowTurnStart(combat, c);
}

/** Primeiro combatente que pode agir (pula os derrotados, se o combate pular). */
function firstTurnIndex(combat) {
  const skip = combat.settings?.skipDefeated ?? false;
  const i = combat.turns.findIndex(t => !(skip && t.isDefeated));
  return i < 0 ? 0 : i;
}

/** Início de rodada: barreiras/clima vencidos, trocas pendentes, iniciativa recalculada. */
async function newRound(combat, { starting = false } = {}) {
  let reordered = false;
  if (starting) {
    await windowCombatStart(combat);
    await enterAllOnStart(combat);
    // Surpresa: o Mestre marca quem tentou ser furtivo.
    await surpriseAtStart(combat);
    reordered = true;
  } else {
    await expireBattleField(combat);
    await fieldEffectsNewRound(combat);
    // Ações compartilhadas: padrão e bônus voltam (a espera da reação continua).
    await renewActions(combat);
    reordered = await switchingNewRound(combat);
    // Yawn adormece; Trick Room, Gravity, Safeguard, Tailwind… expiram (Trick Room/Tailwind mudam a ordem).
    if (await contNewRound(combat)) {
      // Sem mudar a iniciativa: tocar os combatentes faz todos os clientes reordenarem a lista.
      await combat.updateEmbeddedDocuments("Combatant", combat.combatants.map(c => ({ _id: c.id, [`flags.${SYSTEM_ID}.sortRound`]: combat.round })), { pmpAdjust: true });
      reordered = true;
    }
  }
  reordered = (await adjustFieldInitiative(combat)) || reordered;
  // A nova ordem vale já nesta rodada: o turno volta ao primeiro da fila sem disparar efeitos de turno.
  if (reordered) {
    const first = firstTurnIndex(combat);
    if (combat.turn !== first) await combat.update({ turn: first }, { pmpSkipTurnEffects: true });
  }
  return reordered;
}

async function onTurnChange(combat, snap) {
  if (!game.combats.has(combat.id)) return;
  // Voltar turno/rodada (desfazer do Mestre) não repete efeitos.
  const backwards = snap.round < snap.prevRound || (snap.round === snap.prevRound && snap.turn < snap.prevTurn);
  if (backwards) return;
  const starting = snap.round >= 1 && snap.prevRound === 0;
  const roundChanged = snap.round > snap.prevRound;
  if (!starting && snap.prevId && (snap.prevId !== snap.currentId || roundChanged)) {
    await endOfCombatantTurn(combat, combat.combatants.get(snap.prevId));
  }
  const reordered = roundChanged ? await newRound(combat, { starting }) : false;
  // Com a ordem refeita, o turno que começa é o do primeiro da fila nova; senão, o da troca registrada.
  const current = reordered ? combat.turns[firstTurnIndex(combat)] : combat.combatants.get(snap.currentId);
  if (current) await startOfCombatantTurn(combat, current);
}

/** Ganchos do combate: um só caminho para as trocas de turno. */
export function registerCombatHooks() {
  // Estágios fora de combate: duram 1 minuto de tempo de jogo; num combate, até o fim dele (p. 73).
  Hooks.on("updateWorldTime", async worldTime => {
    if (!game.users.activeGM?.isSelf) return;
    const inCombat = a => game.combats.some(c => c.started && c.combatants.some(x => x.actor?.id === a.id));
    const actors = new Set([...game.actors.filter(a => a.type === "pokemon"), ...(canvas.scene?.tokens ?? []).map(t => t.actor).filter(a => a?.type === "pokemon")]);
    for (const a of actors) {
      const until = a.getFlag(SYSTEM_ID, "stagesUntil");
      if (!Number.isFinite(until)) continue;
      if (inCombat(a)) { await a.unsetFlag(SYSTEM_ID, "stagesUntil"); continue; }
      if (worldTime >= until) {
        await a.resetStages();
        await say(a, "PMP.Stage.expired");
      }
    }
  });
  // Guarda o estado anterior antes da mudança.
  Hooks.on("preUpdateCombat", (combat, changed, options) => {
    if (("turn" in changed) || ("round" in changed)) {
      options.pmpPrevious = { combatantId: combat.combatant?.id ?? null, round: combat.round ?? 0, turn: combat.turn ?? 0 };
    }
  });
  Hooks.on("updateCombat", (combat, changed, options) => {
    if (!game.users.activeGM?.isSelf || options?.pmpSkipTurnEffects) return;
    if (!("turn" in changed) && !("round" in changed)) return;
    const prev = options?.pmpPrevious ?? combat.previous ?? {};
    const snap = {
      prevId: prev.combatantId ?? null, prevRound: prev.round ?? 0, prevTurn: prev.turn ?? 0,
      round: combat.round ?? 0, turn: combat.turn ?? 0, currentId: combat.combatant?.id ?? null
    };
    enqueue(() => onTurnChange(combat, snap));
  });
  // Iniciativa rolada: guarda o estágio de Velocidade que ela já inclui (para o ajuste das rodadas seguintes).
  const stampRoll = (combatant, changes, options) => {
    if (options?.pmpAdjust || !("initiative" in changes) || changes.initiative === null) return;
    const a = combatant.actor;
    if (a?.type !== "pokemon") return;
    foundry.utils.setProperty(changes, `flags.${SYSTEM_ID}.rollSpe`, speedStageInitiative(a));
  };
  Hooks.on("preUpdateCombatant", stampRoll);
  Hooks.on("preCreateCombatant", (combatant, data, options) => {
    const upd = {};
    if (!foundry.utils.hasProperty(data, `flags.${SYSTEM_ID}.tiebreak`)) upd[`flags.${SYSTEM_ID}.tiebreak`] = Math.random();
    if (Number.isFinite(data.initiative) && !options?.pmpAdjust && combatant.actor?.type === "pokemon") {
      upd[`flags.${SYSTEM_ID}.rollSpe`] = speedStageInitiative(combatant.actor);
    }
    if (!foundry.utils.isEmpty(upd)) combatant.updateSource(upd);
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
    // Os Treinadores ficam fora da iniciativa: os efeitos deles acabam com o combate.
    for (const t of combatTrainers(combat)) await clearTeamBuff(t);
    for (const c of combat.combatants) {
      const a = c.actor;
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
