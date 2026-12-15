import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/rules/move-special.mjs";

test("recuo: fração do dano, total rolado, nível; Rock Head e Magic Guard", () => {
  assert.deepEqual(S.recoilAmount("double-edge", { dealt: 20 }), { amount: 6, blockedBy: null });
  assert.equal(S.recoilAmount("head-smash", { dealt: 21 }).amount, 10);
  assert.equal(S.recoilAmount("take-down", { dealt: 9 }).amount, 2);
  assert.equal(S.recoilAmount("light-of-ruin", { rolled: 31 }).amount, 15);
  assert.equal(S.recoilAmount("mind-blown", { level: 1 }).amount, 4);
  assert.equal(S.recoilAmount("steel-beam", { level: 7 }).amount, 14);
  assert.equal(S.recoilAmount("struggle", { hit: true, maxHp: 30, keys: new Set(["rock-head"]) }).amount, 7);
  assert.equal(S.recoilAmount("brave-bird", { dealt: 30, keys: new Set(["rock-head"]) }).blockedBy, "rock-head");
  assert.equal(S.recoilAmount("brave-bird", { dealt: 30, keys: new Set(["magic-guard"]) }).blockedBy, "magic-guard");
  assert.equal(S.recoilAmount("tackle", { dealt: 30 }).amount, 0);
});

test("dreno: metade (para baixo ou para cima), 3/4, teto do Parabolic Charge, Big Root", () => {
  assert.equal(S.drainAmount("giga-drain", 9), 4);
  assert.equal(S.drainAmount("absorb", 9), 5);
  assert.equal(S.drainAmount("oblivion-wing", 10), 7);
  assert.equal(S.drainAmount("parabolic-charge", 100, { level: 3 }), 15);
  assert.equal(S.drainAmount("mega-drain", 8, { bigRoot: 7 }), 11);
  assert.equal(S.drainAmount("tackle", 8), 0);
});

test("golpes múltiplos: tabelas d8/d20, Skill Link, Loaded Dice", () => {
  assert.deepEqual([1, 3, 4, 6, 7, 8].map(S.extraHitsD8), [1, 1, 2, 2, 3, 4]);
  assert.deepEqual([1, 2, 3, 5, 7, 12, 13, 20].map(S.extraHitsD20), [0, 0, 1, 2, 3, 8, 9, 9]);
  assert.equal(S.extraHits("bullet-seed", 2), 1);
  assert.equal(S.extraHits("bullet-seed", 2, { skillLink: true }), 4);
  assert.equal(S.extraHits("bullet-seed", 2, { loadedDice: true }), 3);
  assert.equal(S.extraHits("population-bomb", 1, { skillLink: true }), 9);
  assert.equal(S.extraHits("tackle", 5), null);
  assert.equal(S.multiHitDie("population-bomb"), 20);
});

test("vários ataques: dados extras, MOVE só no primeiro acerto, escalada do Triple Kick", () => {
  const two = S.FIXED_HITS["double-kick"];
  assert.deepEqual(S.fixedHitsDice(two, [true, true]), { landed: 2, extraMult: 1, firstHit: true });
  assert.deepEqual(S.fixedHitsDice(two, [false, true]), { landed: 1, extraMult: 0, firstHit: false });
  const tk = S.FIXED_HITS["triple-kick"];
  assert.deepEqual(S.fixedHitsDice(tk, [true, true, true]), { landed: 3, extraMult: 5, firstHit: true });
  assert.deepEqual(S.fixedHitsDice(tk, [true, false, true]), { landed: 1, extraMult: 0, firstHit: true });
  assert.deepEqual(S.fixedHitsDice(tk, [true, false, false], { skillLink: true }).landed, 3);
  assert.equal(S.parentalBondDice(2), 1);
  assert.equal(S.parentalBondDice(8), 2);
  assert.deepEqual(S.parseDice("2d6"), { count: 2, faces: 6 });
});

test("carga: prepara, executa no turno seguinte, sol, chuva e Power Herb", () => {
  assert.equal(S.chargeStep("tackle"), null);
  assert.equal(S.chargeStep("solar-beam", { combat: "c", round: 2 }), "prepare");
  assert.equal(S.chargeStep("solar-beam", { weather: "sun" }), "instant");
  assert.equal(S.chargeStep("electro-shot", { weather: "rain" }), "instant");
  assert.equal(S.chargeStep("sky-attack", { powerHerb: true }), "herb");
  assert.equal(S.chargeStep("fly", { powerHerb: true }), "prepare");
  const charging = { id: "solar-beam", combat: "c", round: 2 };
  assert.equal(S.chargeStep("solar-beam", { charging, combat: "c", round: 3 }), "release");
  assert.equal(S.chargeStep("solar-beam", { charging, combat: "c", round: 2 }), "prepare");
});

test("proteção: sequência de d6, o que cada uma bloqueia, punição no contato", () => {
  assert.equal(S.protectChainDice(null, { round: 3, combat: "c", id: "protect" }), 0);
  assert.equal(S.protectChainDice({ id: "protect", combat: "c", round: 2, count: 1 }, { round: 3, combat: "c", id: "detect" }), 1);
  assert.equal(S.protectChainDice({ id: "protect", combat: "c", round: 1, count: 1 }, { round: 3, combat: "c", id: "protect" }), 0);
  assert.equal(S.protectChainDice({ id: "wide-guard", combat: "c", round: 2, count: 1 }, { round: 3, combat: "c", id: "quick-guard" }), 0);
  assert.equal(S.protectChainPasses([5, 6]), true);
  assert.equal(S.protectChainPasses([5, 4]), false);
  assert.equal(S.protectionBlocks("protect", { area: false }), true);
  assert.equal(S.protectionBlocks("protect", { area: true }), false);
  assert.equal(S.protectionBlocks("protect", { ignoresProtect: true }), false);
  assert.equal(S.protectionBlocks("protect", { melee: true, attackerKeys: new Set(["unseen-fist"]) }), false);
  assert.equal(S.protectionBlocks("king-s-shield", { damaging: false }), false);
  assert.equal(S.protectionBlocks("wide-guard", { area: true }), true);
  assert.equal(S.protectionBlocks("quick-guard", { priority: 1 }), true);
  assert.equal(S.protectionBlocks("crafty-shield", { status: true }), true);
  assert.equal(S.protectionBlocks("crafty-shield", { status: true, ally: true }), false);
  assert.deepEqual(S.protectContact("spiky-shield", { attackerLevel: 7 }), { damage: 4 });
  assert.deepEqual(S.protectContact("spiky-shield", { attackerLevel: 1 }), { damage: 2 });
  assert.deepEqual(S.protectContact("king-s-shield"), { stages: { atk: -2 } });
});

test("dano fixo, nocaute instantâneo e prioridade", () => {
  assert.equal(S.fixedDamage("seismic-toss", { level: 8, prof: 3 }), 11);
  assert.equal(S.fixedDamage("dragon-rage"), 8);
  assert.deepEqual([1, 3, 5].map(d6 => S.fixedDamage("psywave", { level: 9, d6 })), [4, 9, 13]);
  assert.equal(S.fixedDamage("super-fang", { level: 5, targetHp: 40 }), 10);
  assert.equal(S.fixedDamage("super-fang", { level: 5, targetHp: 15 }), 7);
  assert.equal(S.fixedDamage("counter", { level: 5, received: { amount: 8, melee: true } }), 16);
  assert.equal(S.fixedDamage("counter", { level: 5, received: { amount: 8, melee: false } }), 0);
  assert.equal(S.fixedDamage("metal-burst", { level: 2, received: { amount: 20, melee: false } }), 10);
  assert.equal(S.fixedDamage("endeavor", { level: 5, userHp: 3, targetHp: 40 }), 25);
  assert.equal(S.fixedDamage("final-gambit", { userHp: 17 }), 17);
  assert.deepEqual(S.ohkoResult(15, { level: 5, targetLevel: 5 }), { fails: false, ko: true, need: 15 });
  assert.deepEqual(S.ohkoResult(13, { level: 9, targetLevel: 5 }), { fails: false, ko: true, need: 13 });
  assert.equal(S.ohkoResult(20, { level: 4, targetLevel: 5 }).fails, true);
  assert.equal(S.movePriority("fake-out"), 3);
  assert.equal(S.movePriority("grassy-glide"), 0);
  assert.equal(S.movePriority("grassy-glide", { terrain: "grassy" }), 1);
});
