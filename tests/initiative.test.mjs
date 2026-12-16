import { test } from "node:test";
import assert from "node:assert/strict";
import { compareInitiative, untilNextTurnExpired } from "../src/rules/initiative.mjs";

const sort = list => [...list].sort(compareInitiative).map(c => c.id);

test("iniciativa: maior primeiro; empate pela Destreza; depois pelo sorteio", () => {
  assert.deepEqual(sort([
    { id: "a", initiative: 12, dex: 14, tiebreak: 0.1 },
    { id: "b", initiative: 15, dex: 10, tiebreak: 0.1 },
    { id: "c", initiative: 12, dex: 18, tiebreak: 0.1 },
    { id: "d", initiative: 12, dex: 14, tiebreak: 0.9 },
    { id: "e", initiative: null, dex: 20, tiebreak: 0.9 }
  ]), ["b", "c", "d", "a", "e"]);
});

test("efeitos 'até o seu próximo turno' do Treinador vencem na mesma contagem da rodada seguinte", () => {
  const mark = { combatId: "c1", round: 2, turn: 1, init: 14 };
  const now = (round, init, turn = 0) => ({ started: true, combatId: "c1", round, turn, init });
  assert.equal(untilNextTurnExpired(mark, now(2, 9)), false); // mesma rodada
  assert.equal(untilNextTurnExpired(mark, now(3, 18)), false); // rodada seguinte, antes da contagem
  assert.equal(untilNextTurnExpired(mark, now(3, 14)), true); // mesma contagem
  assert.equal(untilNextTurnExpired(mark, now(3, 7)), true); // a contagem passou (o combatente saiu)
  assert.equal(untilNextTurnExpired(mark, now(4, 20)), true); // duas rodadas depois
  assert.equal(untilNextTurnExpired(mark, { ...now(3, 14), combatId: "c2" }), true); // outro combate
  assert.equal(untilNextTurnExpired({ ...mark, init: null }, now(3, null, 1)), true); // sem iniciativa: pelo índice
  assert.equal(untilNextTurnExpired(null, now(3, 1)), false);
});

import { actionOptions, needsBoth } from "../src/rules/actions.mjs";

test("ações dos Moves pelo texto de ativação", () => {
  assert.deepEqual(actionOptions({ text: "1 ação" }), ["std"]);
  assert.deepEqual(actionOptions({ text: "1 reação" }), ["reaction"]);
  assert.deepEqual(actionOptions({ text: "1 ação / reação" }), ["std", "reaction"]);
  assert.deepEqual(actionOptions({ text: "1 reação / ação" }), ["std", "reaction"]);
  assert.deepEqual(actionOptions({ text: "1 ação bônus" }), ["bonus"]);
  assert.deepEqual(actionOptions({ text: "1 ação bônus / reação" }), ["bonus", "reaction"]);
  assert.deepEqual(actionOptions({ text: "1 ação, recarga" }), ["std"]);
  assert.deepEqual(actionOptions({ type: "bonus" }), ["bonus"]);
  assert.deepEqual(actionOptions({ type: "move" }), []);
  const quick = { text: "1 ação / reação", description: "<p>A partir do nível 10, você também pode utilizar este Move como uma ação bônus.</p>" };
  assert.deepEqual(actionOptions({ ...quick, level: 9 }), ["std", "reaction"]);
  assert.deepEqual(actionOptions({ ...quick, level: 10 }), ["std", "bonus", "reaction"]);
  assert.equal(needsBoth("1 ação + ação bônus"), true);
  assert.equal(needsBoth("1 ação / ação bônus"), false);
});

import * as C from "../src/rules/continuous-moves.mjs";

test("Moves contínuos: janelas, multiplicadores e Perish Song", () => {
  assert.deepEqual(C.roundWindow(3, { rounds: 5, nextRound: true }), { from: 4, until: 8 });
  assert.deepEqual(C.roundWindow(3, { rounds: 5 }), { from: 3, until: 7 });
  assert.ok(C.activeIn({ from: 4, until: 8 }, 8));
  assert.ok(!C.activeIn({ from: 4, until: 8 }, 3));
  assert.equal(C.stockpileMult(0), 1);
  assert.equal(C.stockpileMult(5), 3);
  assert.equal(C.furyCutterNow({ round: 2, mult: 2 }, 3), 4);
  assert.equal(C.furyCutterNow({ round: 2, mult: 4 }, 3), 4);
  assert.equal(C.furyCutterNow({ round: 1, mult: 4 }, 3), 1);
  assert.equal(C.echoedVoiceMult({ round: 2, mult: 4 }, 3), 5);
  assert.equal(C.echoedVoiceMult({ round: 2, mult: 5 }, 3), 5);
  assert.equal(C.echoedVoiceMult({ round: 3, mult: 2 }, 3), 2);
  assert.equal(C.echoedVoiceMult({ round: 1, mult: 3 }, 3), 1);
  assert.deepEqual(C.perishOutcome({ userLevel: 5, targetLevel: 8 }), { faint: false, loss: 40 });
  assert.equal(C.perishOutcome({ userLevel: 8, targetLevel: 8 }).faint, true);
  assert.equal(C.continuousDiceMult({ id: "spit-up", stockpile: 2 }), 2);
  assert.equal(C.continuousDiceMult({ id: "thunderbolt", moveType: "electric", damaging: true, charge: true }), 2);
  assert.equal(C.continuousDiceMult({ id: "rollout", defenseCurl: true }), 2);
  assert.equal(C.trickRoomInitiative(12), -12);
  assert.equal(C.trickRoomInitiative(null), null);
});

import * as X from "../src/rules/x-items.mjs";

test("Itens-X: estágios, não acumulam, Guard Spec 5 rodadas", () => {
  assert.deepEqual(X.X_ITEMS["x-attack"], { stat: "atk", value: 2 });
  assert.equal(X.X_ITEMS["dire-hit"].stat, "crit");
  assert.equal(X.xItemBlocked("x-attack", ["x-attack"]), "stack");
  assert.equal(X.xItemBlocked("x-attack", ["x-speed"]), null);
  assert.equal(X.guardSpecUntil(3), 7);
  assert.ok(X.guardSpecActive({ until: 7 }, 7));
  assert.ok(!X.guardSpecActive({ until: 7 }, 8));
});

import { batonPassCont } from "../src/rules/trapping.mjs";

test("Baton Pass passa só os efeitos contínuos do livro", () => {
  const cont = { aquaRing: true, ingrain: { mod: 3 }, perish: { until: 4 }, roost: { round: 2 }, stockpile: 2, lockOn: { target: "x", round: 1 } };
  assert.deepEqual(Object.keys(batonPassCont(cont)).sort(), ["aquaRing", "ingrain", "lockOn", "perish"]);
  assert.deepEqual(batonPassCont({}), {});
});

import * as E from "../src/rules/turn-economy.mjs";

test("economia do turno: alcance, deslocamento, Surpresa", () => {
  assert.equal(E.reachOf("large"), 1.5);
  assert.equal(E.reachOf("huge"), 3);
  assert.equal(E.movementBudget({ speed: 9 }), 9);
  assert.equal(E.movementBudget({ speed: 9, dashes: 1 }), 18);
  assert.equal(E.movementBudget({ speed: 9, surprised: true }), 0);
  assert.ok(E.overBudget(10.5, 9));
  assert.ok(!E.overBudget(9, 9));
  assert.ok(E.leftReach({ before: 1.5, after: 3, reach: 1.5 }));
  assert.ok(!E.leftReach({ before: 3, after: 4.5, reach: 1.5 }));
  assert.ok(!E.leftReach({ before: 1.5, after: 1.5, reach: 1.5 }));
  assert.ok(E.isSurprised({ passive: 12, stealths: [15, 14] }));
  assert.ok(!E.isSurprised({ passive: 14, stealths: [15, 14] }));
  assert.ok(!E.isSurprised({ passive: 5, stealths: [15], alert: true }));
  assert.ok(!E.isSurprised({ passive: 5, stealths: [] }));
});

import { attackConditionMods } from "../src/rules/condition-effects.mjs";
test("Escondido e Alerta", () => {
  assert.ok(attackConditionMods({ attacker: ["hidden"] }).adv.includes("hidden"));
  assert.ok(!attackConditionMods({ attacker: ["hidden"], targetAlert: true }).adv.includes("hidden"));
  assert.ok(attackConditionMods({ target: ["hidden"] }).dis.includes("hidden"));
});

import * as Conc from "../src/rules/concentration.mjs";
test("concentração: CD, quebras e duração", () => {
  assert.equal(Conc.concentrationDC(7), 10);
  assert.equal(Conc.concentrationDC(25), 12);
  assert.equal(Conc.concentrationDC(40), 20);
  assert.equal(Conc.breaksConcentration(["asleep"]), "asleep");
  assert.equal(Conc.breaksConcentration(["paralyzed"]), null);
  assert.equal(Conc.breaksConcentration(["paralyzed"], { human: true }), "paralyzed");
  assert.equal(Conc.concentrationRounds("1 rodada, Concentração"), 1);
  assert.equal(Conc.concentrationRounds("3 rodadas, Concentração"), 3);
  assert.equal(Conc.concentrationRounds("Concentração"), null);
  assert.ok(Conc.concentrationExpired({ startRound: 2, rounds: 1, round: 3 }));
  assert.ok(!Conc.concentrationExpired({ startRound: 2, rounds: 3, round: 4 }));
  assert.ok(!Conc.concentrationExpired({ startRound: 2, rounds: null, round: 9 }));
});

import * as Ter from "../src/rules/terrain.mjs";
test("terreno, queda, salto e voo", () => {
  assert.equal(Ter.segmentExtra(1.5, { difficult: true }), 1.5);
  assert.equal(Ter.segmentExtra(1.5, { difficult: true, prone: true }), 3);
  assert.equal(Ter.segmentExtra(1.5, { difficult: true, flying: true }), 0);
  assert.equal(Ter.segmentExtra(1.5, { climbNoSpeed: true, difficult: true }), 3);
  assert.ok(Ter.sizeGapFree("tiny", "medium"));
  assert.ok(!Ter.sizeGapFree("small", "medium"));
  assert.equal(Ter.flightDistance(9, 3), 10.5);
  assert.equal(Ter.flightDistance(0, 6), 6);
  assert.equal(Ter.standCost(9), 4.5);
  assert.equal(Ter.standCost(9, true), 1.5);
  assert.ok(Ter.quicksandStuck(0));
  assert.ok(!Ter.quicksandStuck(1.5));
  assert.deepEqual(Ter.jumpDistances(3), { long: 5, high: 2.5 });
  assert.deepEqual(Ter.jumpDistances(2, { running: false }), { long: 2, high: 1 });
  assert.equal(Ter.fallDice(2), 0);
  assert.equal(Ter.fallDice(3), 1);
  assert.equal(Ter.fallDice(5.9), 1);
  assert.equal(Ter.fallDice(6), 2);
  assert.equal(Ter.fallDice(150), 20);
  assert.equal(Ter.fallDice(3, 6), 0);
  assert.equal(Ter.mudFactor("electric", new Set(["muddy"])), 0.5);
});

import * as Gr from "../src/rules/grapple.mjs";
test("agarrão, empurrão e arremesso", () => {
  assert.ok(Gr.sizeAllows("medium", "large"));
  assert.ok(!Gr.sizeAllows("medium", "huge"));
  assert.ok(Gr.ghostImmune(["ghost"], ["normal"]));
  assert.ok(!Gr.ghostImmune(["ghost"], ["dark"]));
  assert.ok(!Gr.ghostImmune(["fire"], ["normal"]));
  assert.ok(!Gr.contestWon(12, 12));
  assert.ok(Gr.contestWon(13, 12));
  assert.equal(Gr.dragLimit(9, "medium", ["medium"]), 4.5);
  assert.equal(Gr.dragLimit(9, "large", ["medium"]), 7.5);
  assert.equal(Gr.dragLimit(9, "medium", ["large"]), 1.5);
  assert.equal(Gr.dragLimit(9, "huge", ["tiny"]), 9);
  assert.equal(Gr.dragLimit(9, "medium", []), 9);
  assert.equal(Gr.grappleSlots("large", ["tiny"]), 2);
  assert.equal(Gr.grappleSlots("large", ["medium"]), 1);
  assert.equal(Gr.throwDistance(3), 5);
  assert.equal(Gr.throwDistance(3, { unwilling: true }), 2.5);
  assert.equal(Gr.throwDice("large", "small"), 3);
  assert.equal(Gr.throwDice("small", "large"), 1);
});

import { nonMoveImmunity, isInstantDeath } from "../src/rules/damage.mjs";
import { saveConditionMods } from "../src/rules/condition-effects.mjs";
test("dano fora de Moves, morte instantânea e alvos ocultos", () => {
  assert.equal(nonMoveImmunity({ types: ["ghost"], nonMove: "trainer" }), "ghost");
  assert.equal(nonMoveImmunity({ types: ["fire"], nonMove: "environment", envType: "fire" }), "ownType");
  assert.equal(nonMoveImmunity({ types: ["fire"], nonMove: "object", envType: "fire" }), null);
  assert.equal(nonMoveImmunity({ types: ["ghost"], nonMove: null }), null);
  assert.ok(isInstantDeath(6, 12, 18));
  assert.ok(!isInstantDeath(6, 12, 17));
  assert.ok(saveConditionMods({ statuses: ["hidden"], ability: "dex", sourceStatuses: [] }).adv.includes("hidden"));
  assert.ok(saveConditionMods({ statuses: [], ability: "dex", sourceStatuses: ["blinded"] }).adv.includes("blinded"));
  assert.equal(saveConditionMods({ statuses: [], ability: "dex", sourceStatuses: [] }).adv.length, 0);
});
