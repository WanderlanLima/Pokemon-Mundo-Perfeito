import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/rules/index.mjs";

test("aplicar status: imunidade, não-volátil único, carência, sonolento → dormindo", () => {
  assert.equal(R.canApplyStatus("burned", { types: ["fire"] }).reason, "typeImmune");
  assert.equal(R.canApplyStatus("paralyzed", { current: ["burned"] }).reason, "nonVolatile");
  assert.ok(R.canApplyStatus("confused", { current: ["burned"] }).ok);
  assert.equal(R.canApplyStatus("burned", { grace: ["burned"] }).reason, "grace");
  assert.equal(R.canApplyStatus("drowsy", { current: ["drowsy"] }).becomes, "asleep");
  assert.equal(R.canApplyStatus("charmed", { gender: "genderless" }).reason, "genderless");
  assert.ok(R.canApplyStatus("charmed", { gender: "male" }).ok);
});

test("dano de queimadura e veneno", () => {
  assert.equal(R.burnDamage(3), 3);
  assert.equal(R.poisonDamage(1), 2);
  assert.equal(R.poisonDamage(5), 3);
  assert.equal(R.poisonDamage(10), 5);
  assert.equal(R.badPoisonDamage(2, 3), 6);
});

test("congelado: 6 no 1º turno, mínimo cai 1 por turno", () => {
  assert.ok(!R.thawCheck(1, 5));
  assert.ok(R.thawCheck(1, 6));
  assert.ok(R.thawCheck(2, 5));
  assert.ok(!R.thawCheck(3, 3));
  assert.ok(R.thawCheck(6, 1));
});

test("dormindo e sonolento", () => {
  assert.ok(!R.wakeCheck(1, 4));
  assert.ok(R.wakeCheck(1, 5));
  assert.ok(R.wakeCheck(2, 4));
  assert.ok(R.wakeCheck(3, 1));
  assert.deepEqual([1, 2, 3, 4, 5].map(R.drowsyCanUseMoves), [true, false, true, false, true]);
});

test("paralisia, confusão e encanto", () => {
  assert.ok(R.paralysisFails(1));
  assert.ok(!R.paralysisFails(2));
  assert.ok(R.confusionFails(5));
  assert.ok(!R.confusionFails(4));
  assert.equal(R.confusionDamage(5, 2), 4);
  assert.equal(R.confusionDamage(1, -1), 1);
  assert.ok(R.charmFails(2));
  assert.ok(!R.charmFails(3));
  assert.equal(R.blocksMoves(["burned", "asleep"]), "asleep");
  assert.equal(R.blocksMoves(["burned"]), null);
});

test("paralisia, sonolência e queimadura fora do Move", async () => {
  const C = await import("../src/rules/conditions.mjs");
  assert.equal(C.statusMovementMult(["paralyzed"]), 0.5);
  assert.equal(C.statusMovementMult(new Set(["drowsy", "burned"])), 0.5);
  assert.equal(C.statusMovementMult(["burned"]), 1);
  assert.equal(C.paralyzedInitiative(15), 7);
  assert.equal(C.paralyzedInitiative(16), 8);
  assert.equal(C.hitDieFormula("d8", { burned: true }), "2d8kl");
  assert.equal(C.hitDieFormula("d8"), "1d8");
});

import * as CE from "../src/rules/condition-effects.mjs";

test("condições no ataque: Caído, Cego, Impedido, Invisível, humano inconsciente", () => {
  const m = (o) => CE.attackConditionMods(o);
  assert.deepEqual(m({ target: ["prone"], adjacent: true }).adv, ["prone"]);
  assert.deepEqual(m({ target: ["prone"], adjacent: false }).dis, ["prone"]);
  assert.deepEqual(m({ attacker: ["blinded"] }).dis, ["blinded"]);
  assert.deepEqual(m({ target: ["frozen"] }).adv, ["frozen"]);
  assert.deepEqual(m({ target: ["asleep"] }).adv, ["asleep"]);
  assert.deepEqual(m({ target: ["invisible"] }).dis, ["invisible"]);
  assert.deepEqual(m({ attacker: ["invisible"] }).adv, ["invisible"]);
  // Paralisia do Pokémon não dá vantagem; a do humano dá, e crítico a até 1,5 m.
  assert.deepEqual(m({ target: ["paralyzed"] }).adv, []);
  assert.equal(m({ target: ["paralyzed"], targetHuman: true, adjacent: true }).autoCrit, "paralyzed");
  assert.equal(m({ targetHuman: true, targetUnconscious: true, adjacent: true }).autoCrit, "fainted");
  assert.equal(m({ targetHuman: true, targetUnconscious: true, adjacent: false }).autoCrit, null);
  assert.deepEqual(m({ grappledByOther: true, exhaustion: 3 }).dis, ["grappled", "exhausted"]);
  assert.equal(CE.combineModes(2, 1), 0);
  assert.equal(CE.combineModes(1, 0), 1);
  assert.equal(CE.combineModes(0, 3), -1);
});

test("condições nos testes de resistência, perícias e deslocamento", () => {
  const s = o => CE.saveConditionMods(o);
  assert.deepEqual(s({ statuses: ["asleep"], ability: "wis" }).dis, ["asleep"]);
  assert.deepEqual(s({ statuses: ["frozen"], ability: "dex" }).dis, ["frozen"]);
  assert.deepEqual(s({ statuses: ["frozen"], ability: "con" }).dis, []);
  assert.deepEqual(s({ statuses: ["restrained"], ability: "dex" }).dis, ["restrained"]);
  assert.deepEqual(s({ statuses: ["badlyPoisoned"], ability: "con" }).dis, ["badlyPoisoned"]);
  assert.equal(s({ statuses: ["stunned"], ability: "dex", human: true }).autoFail, "stunned");
  assert.equal(s({ ability: "str", human: true, unconscious: true }).autoFail, "fainted");
  assert.equal(s({ statuses: ["stunned"], ability: "wis", human: true }).autoFail, null);
  assert.deepEqual(s({ ability: "wis", vsGrappled: true }).adv, ["grappled"]);
  assert.deepEqual(CE.skillConditionDis({ statuses: ["frightened"], ability: "str" }), ["frightened"]);
  assert.deepEqual(CE.skillConditionDis({ exhaustion: 1 }), ["exhausted"]);
  assert.equal(CE.conditionSpeedMult({ statuses: ["grappled"] }), 0);
  assert.equal(CE.conditionSpeedMult({ statuses: ["slowed"] }), 0.5);
  assert.equal(CE.conditionSpeedMult({ exhaustion: 2 }), 0.5);
  assert.equal(CE.conditionSpeedMult({ exhaustion: 5 }), 0);
  assert.equal(R.blocksMoves(["asleep"], "sleep-talk"), null);
  assert.equal(R.blocksMoves(["asleep"], "tackle"), "asleep");
  assert.equal(R.blocksMoves(["fascinated"]), "fascinated");
});

import * as P from "../src/rules/position.mjs";

test("posição: cobertura, Esquivando, engajado, voo e submerso", () => {
  assert.equal(P.attackPositionMods({ targetStatuses: ["coverHalf", "coverThreeQuarters"] }).ac, 5);
  assert.equal(P.attackPositionMods({ targetStatuses: ["coverTotal"] }).blocked, "coverTotal");
  assert.equal(P.attackPositionMods({ targetStatuses: ["coverTotal"], area: true }).blocked, null);
  assert.deepEqual(P.attackPositionMods({ targetStatuses: ["dodging"] }).dis, ["dodging"]);
  assert.deepEqual(P.attackPositionMods({ targetStatuses: ["dodging"], targetCanDodge: false }).dis, []);
  assert.deepEqual(P.attackPositionMods({ engaged: true }).dis, ["engaged"]);
  assert.deepEqual(P.attackPositionMods({ engaged: true, melee: true }).dis, []);
  assert.deepEqual(P.attackPositionMods({ attackerFlying: true, range: 18, distance: 12 }).dis, ["flying"]);
  assert.deepEqual(P.attackPositionMods({ attackerFlying: true, range: 18, distance: 9 }).dis, []);
  assert.deepEqual(P.attackPositionMods({ attackerStatuses: ["submerged"], attackerSwims: true, melee: true }).dis, []);
  assert.deepEqual(P.attackPositionMods({ attackerStatuses: ["submerged"], melee: true }).dis, ["submerged"]);
  assert.deepEqual(P.attackPositionMods({ targetStatuses: ["submerged"] }).dis, ["submergedTarget"]);
  assert.equal(P.savePositionMods({ ability: "dex", statuses: ["coverHalf"] }).bonus, 2);
  assert.equal(P.savePositionMods({ ability: "con", statuses: ["coverHalf"] }).bonus, 0);
  assert.deepEqual(P.savePositionMods({ ability: "dex", statuses: ["dodging"] }).adv, ["dodging"]);
  assert.deepEqual(P.savePositionMods({ ability: "wis", sourceFlying: true, range: 18, distance: 12 }).adv, ["flying"]);
  assert.equal(P.submergedFireFactor({ moveType: "fire", statuses: ["submerged"] }), 0.5);
  assert.equal(P.submergedFireFactor({ moveType: "water", statuses: ["submerged"] }), 1);
});

import * as Z from "../src/rules/size-moves.mjs";
import { buildDamage } from "../src/rules/damage.mjs";

test("Moves de tamanho, Heavy/Light Metal e dados negativos", () => {
  assert.equal(Z.sizeMoveDice("heavy-slam", { userSize: "huge", targetSize: "small" }), 3);
  assert.equal(Z.sizeMoveDice("heavy-slam", { userSize: "small", targetSize: "huge" }), 0);
  assert.equal(Z.sizeMoveDice("heat-crash", { userSize: "large", targetSize: "large", userKeys: new Set(["heavy-metal"]) }), 1);
  assert.equal(Z.sizeMoveDice("low-kick", { targetSize: "huge" }), 2);
  assert.equal(Z.sizeMoveDice("grass-knot", { targetSize: "tiny" }), -2);
  assert.equal(Z.sizeMoveDice("low-kick", { targetSize: "medium", targetKeys: new Set(["light-metal"]) }), -1);
  assert.equal(buildDamage({ dice: "3d4", extraDice: -5 }).count, 1);
  assert.equal(buildDamage({ dice: "2d6", diceMult: 3 }).count, 6);
});
