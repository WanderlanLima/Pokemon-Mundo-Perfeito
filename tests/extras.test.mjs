import { test } from "node:test";
import assert from "node:assert/strict";
import * as X from "../src/rules/extras.mjs";
import { stageChangeMods } from "../src/rules/abilities.mjs";

test("Quick Feet, Early Bird, Bad Dreams, Healer, Spicy Spray", () => {
  assert.deepEqual(X.quickFeet(new Set(["quick-feet"]), ["paralyzed"]), { active: true, initMult: 1.5, moveBonus: 1.5, ignorePenalty: true });
  assert.equal(X.quickFeet(new Set(["quick-feet"]), ["confused"]).active, false);
  assert.equal(X.quickFeet(new Set(), ["burned"]).active, false);
  assert.deepEqual(X.earlyBird(new Set(["early-bird"])), { step: 2, formula: "2d6kh" });
  assert.deepEqual(X.earlyBird(new Set()), { step: 1, formula: "1d6" });
  assert.equal(X.badDreamsDamage(1), 2);
  assert.equal(X.badDreamsDamage(7), 4);
  assert.equal(X.healerCures(15), true);
  assert.equal(X.healerCures(14), false);
  assert.equal(X.spicySprayDC({ prof: 3, dex: 1, con: 2 }), 13);
});

test("Emergency Exit, Honey Gather, Receiver e Dancer", () => {
  assert.equal(X.crossedHalf(20, 9, 20), true);
  assert.equal(X.crossedHalf(9, 5, 20), false);
  assert.equal(X.crossedHalf(20, 0, 20), false);
  assert.equal(X.honeyGatherNeed(1), 20);
  assert.equal(X.honeyGatherNeed(5), 18);
  assert.equal(X.NO_COPY.has("wonder-guard"), true);
  assert.equal(X.NO_COPY.has("intimidate"), false);
  assert.equal(X.DANCE_MOVES.has("swords-dance"), true);
});

test("itens: pedras de clima, Terrain Extender, Quick Claw, Lagging Tail, White Herb", () => {
  assert.equal(X.fieldExtension(new Set(["damp-rock"]), { weather: "rain" }), 3);
  assert.equal(X.fieldExtension(new Set(["damp-rock"]), { weather: "sun" }), 0);
  assert.equal(X.fieldExtension(["icy-rock"], { weather: "snow" }), 3);
  assert.equal(X.fieldExtension(new Set(["terrain-extender"]), { terrain: "grassy" }), 3);
  assert.deepEqual(X.TERRAIN_SEEDS.misty, ["misty-seed", "spd"]);
  assert.equal(X.quickClawActs(17), true);
  assert.equal(X.quickClawActs(16), false);
  assert.equal(X.itemInitiative({ value: 5, others: [12, 9], quickClaw: true }), 13);
  assert.equal(X.itemInitiative({ value: 20, others: [12, 9], laggingTail: true }), 8);
  assert.equal(X.itemInitiative({ value: 5, others: [12] }), 5);
  assert.deepEqual(X.whiteHerbReset({ atk: -2, def: 1, spe: -1 }), { atk: 2, spe: 1 });
  assert.equal(X.whiteHerbReset({ atk: 1 }), null);
});

test("Illuminate impede que outros reduzam a Precisão", () => {
  assert.equal(stageChangeMods(new Set(["illuminate"]), { stat: "acc", delta: -1, byOther: true }).blocked, "illuminate");
  assert.equal(stageChangeMods(new Set(["illuminate"]), { stat: "acc", delta: -1, byOther: false }).blocked, null);
});
