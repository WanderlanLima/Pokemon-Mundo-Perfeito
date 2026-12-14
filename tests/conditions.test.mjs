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
