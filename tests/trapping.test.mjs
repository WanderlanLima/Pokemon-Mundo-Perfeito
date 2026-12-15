import { test } from "node:test";
import assert from "node:assert/strict";
import {
  abilityTraps, trapDamage, fleeCheck, switchCheck, forcedSwitchBlocked, fleeWins, groupFleeWins, wildFlees, batonPassData, TRAP_MOVES
} from "../src/rules/trapping.mjs";

test("Passivas que prendem respeitam alcance, chão, tipo e Fantasma", () => {
  assert.equal(abilityTraps("arena-trap", { distance: 10, types: ["fire"], grounded: true }), true);
  assert.equal(abilityTraps("arena-trap", { distance: 10, types: ["fire"], grounded: false }), false);
  assert.equal(abilityTraps("arena-trap", { distance: 16, types: ["fire"] }), false);
  assert.equal(abilityTraps("shadow-tag", { distance: 18, types: ["ghost"] }), false);
  assert.equal(abilityTraps("shadow-tag", { distance: 5, keys: new Set(["shadow-tag"]) }), false);
  assert.equal(abilityTraps("magnet-pull", { distance: 5, types: ["water"] }), false);
  assert.equal(abilityTraps("magnet-pull", { distance: 5, types: ["steel", "water"] }), true);
});

test("Fugir e trocar estando preso", () => {
  assert.deepEqual(fleeCheck({ trapped: "Mean Look" }), { can: false, auto: false, reason: "Mean Look" });
  assert.equal(fleeCheck({ trapped: "Mean Look", runAway: true }).auto, true);
  assert.equal(fleeCheck({ smokeBall: true, wild: true }).auto, true);
  assert.equal(fleeCheck({ smokeBall: true, wild: false }).auto, false);
  assert.equal(switchCheck({ trapped: "Arena Trap" }).can, false);
  assert.equal(switchCheck({ trapped: "Arena Trap", shedShell: true }).can, true);
  assert.equal(forcedSwitchBlocked({ suctionCups: true }), "suction-cups");
  assert.equal(forcedSwitchBlocked({ ingrain: true }), "ingrain");
  assert.equal(forcedSwitchBlocked({}), null);
});

test("Fuga contestada e em grupo", () => {
  assert.equal(fleeWins(12, 12), true);
  assert.equal(fleeWins(11, 12), false);
  assert.equal(groupFleeWins([true, true, false]), true);
  assert.equal(groupFleeWins([true, false]), false);
});

test("Trocas forçadas em batalha selvagem dependem do nível", () => {
  assert.equal(wildFlees("roar", { userLevel: 10, targetLevel: 10 }), true);
  assert.equal(wildFlees("whirlwind", { userLevel: 10, targetLevel: 10 }), false);
  assert.equal(wildFlees("dragon-tail", { userLevel: 10, targetLevel: 9 }), true);
});

test("Dano de prisão, Baton Pass e tabela de Moves", () => {
  assert.equal(trapDamage(1), 2);
  assert.equal(trapDamage(7), 4);
  assert.deepEqual(batonPassData({ atk: 2, def: 0, spe: -1 }, ["confused"]), { stages: { atk: 2, spe: -1 }, confused: true });
  assert.equal(TRAP_MOVES["jaw-lock"].mutual, true);
});
