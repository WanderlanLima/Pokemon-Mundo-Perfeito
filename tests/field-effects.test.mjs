import { test } from "node:test";
import assert from "node:assert/strict";
import {
  barrierFactor, barrierAllowed, barrierRounds, hazardEffect, limitBlocks, healBlocked, substituteCost, substituteAbsorb,
  bypassesSubstitute, leechSeedDamage, levelDamage, curseCost, entered, HAZARDS, HAZARD_CLEARERS, VORTEX_MOVES, LIMIT_MOVES
} from "../src/rules/field-effects.mjs";

test("Barreiras: ½ só no usuário, ⅔ ampliada; crítico, Infiltrator e Brick Break ignoram", () => {
  assert.equal(barrierFactor([{ id: "reflect" }], { melee: true }), 0.5);
  assert.equal(barrierFactor([{ id: "reflect" }], { melee: false }), 1);
  assert.equal(barrierFactor([{ id: "light-screen", expanded: true }], { melee: false }), 2 / 3);
  assert.equal(barrierFactor([{ id: "aurora-veil", expanded: true }, { id: "reflect" }], { melee: true }), 0.5);
  assert.equal(barrierFactor([{ id: "reflect" }], { melee: true, crit: true }), 1);
  assert.equal(barrierFactor([{ id: "reflect" }], { melee: true, infiltrator: true }), 1);
  assert.equal(barrierAllowed("aurora-veil", { weather: "snow" }), true);
  assert.equal(barrierAllowed("aurora-veil", { weather: "rain" }), false);
  assert.equal(barrierAllowed("aurora-veil", { weather: "snow", suppressed: true }), false);
  assert.equal(barrierRounds(true), 8);
});

test("Armadilhas de área", () => {
  assert.deepEqual(hazardEffect("spikes", { level: 7 }), { damage: 4 });
  assert.equal(hazardEffect("spikes", { grounded: false }), null);
  assert.deepEqual(hazardEffect("stealth-rock", { level: 1, grounded: false }), { damage: 2, type: "rock" });
  assert.equal(hazardEffect("stealth-rock", { boots: true }), null);
  assert.deepEqual(hazardEffect("toxic-spikes", { types: ["poison"] }), { absorb: true });
  assert.deepEqual(hazardEffect("toxic-spikes", {}), { status: "poisoned" });
  assert.equal(hazardEffect("sticky-web", { types: ["flying"] }), null);
  assert.equal(entered(false, true), true);
  assert.equal(entered(true, true), false);
});

test("Taunt, Encore, Disable, Torment e Heal Block", () => {
  assert.equal(limitBlocks({ taunt: {} }, { id: "swords-dance", damaging: false }), "taunt");
  assert.equal(limitBlocks({ taunt: {} }, { id: "tackle", damaging: true }), null);
  assert.equal(limitBlocks({ encore: { move: "tackle" } }, { id: "ember" }), "encore");
  assert.equal(limitBlocks({ encore: { move: null } }, { id: "ember" }), null);
  assert.equal(limitBlocks({ disable: { move: "ember" } }, { id: "ember" }), "disable");
  assert.equal(limitBlocks({ torment: {} }, { id: "ember", last: "ember" }), "torment");
  assert.equal(limitBlocks({ taunt: {} }, { id: "struggle" }), null);
  assert.equal(healBlocked({ "heal-block": {} }), true);
});

test("Substitute, Leech Seed, Nightmare e Curse", () => {
  assert.equal(substituteCost({ hp: 40, max: 40 }), 10);
  assert.equal(substituteCost({ hp: 10, max: 40 }), null);
  assert.equal(substituteCost({ hp: 40, max: 40, active: true }), null);
  assert.deepEqual(substituteAbsorb(10, 4), { left: 6, broken: false });
  assert.deepEqual(substituteAbsorb(10, 30), { left: 0, broken: true });
  assert.equal(bypassesSubstitute({ sound: true }), true);
  assert.equal(leechSeedDamage({ level: 5, types: ["grass"] }), 0);
  assert.equal(leechSeedDamage({ level: 5 }), 3);
  assert.equal(levelDamage(1), 2);
  assert.equal(curseCost({ userLevel: 5, targetLevel: 6 }), null);
  assert.equal(curseCost({ userLevel: 1, targetLevel: 1 }), 4);
});

import { existsSync } from "node:fs";

test("Identificadores existem no compêndio", { skip: !existsSync("packs-src/moves") && "packs-src fora do repositório" }, async () => {
  const fs = await import("node:fs");
  const ids = new Set(fs.readdirSync("packs-src/moves").map(f => { try { return JSON.parse(fs.readFileSync(`packs-src/moves/${f}`)).system.identifier; } catch { return null; } }));
  const all = [...Object.keys(HAZARDS), ...Object.keys(HAZARD_CLEARERS), ...VORTEX_MOVES, ...Object.keys(LIMIT_MOVES),
    "reflect", "light-screen", "aurora-veil", "brick-break", "psychic-fangs", "raging-bull", "substitute", "shed-tail", "leech-seed", "nightmare", "curse"];
  assert.deepEqual(all.filter(k => !ids.has(k)), []);
});

test("áreas: fortalecer Spikes/Toxic Spikes, atravessar e alcances", async () => {
  const F = await import("../src/rules/field-effects.mjs");
  assert.equal(F.spikesDamage(7, 0), 4);
  assert.equal(F.spikesDamage(7, 1), 6);
  assert.equal(F.spikesDamage(7, 2), 7);
  assert.equal(F.spikesDamage(1, 2), 2);
  assert.deepEqual(F.hazardEffect("spikes", { level: 10, power: 1 }), { damage: 8 });
  assert.deepEqual(F.hazardEffect("toxic-spikes", { power: 1 }), { status: "badlyPoisoned" });
  assert.equal(F.canStrengthen("spikes", 1), true);
  assert.equal(F.canStrengthen("spikes", 2), false);
  assert.equal(F.canStrengthen("toxic-spikes", 1), false);
  assert.equal(F.canStrengthen("stealth-rock", 0), false);
  assert.equal(F.segmentCrossesCircle({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 1 }, 2), true);
  assert.equal(F.segmentCrossesCircle({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 3 }, 2), false);
  assert.equal(F.teleportRange(3), 13.5);
  assert.equal(F.teleportRange(-1), 9);
});
