import { test } from "node:test";
import assert from "node:assert/strict";
import {
  talentsAtLevel, expectedTalents, capturedAtMax, maxKnownMoves, countsTowardLimit, explorerCheck, terrainActive
} from "../src/rules/pokemon-feats.mjs";

test("talentos por nível sem redistribuição", () => {
  assert.deepEqual([3, 4, 8, 12, 16, 20].map(l => talentsAtLevel(l)), [0, 1, 1, 1, 1, 1]);
  assert.equal(expectedTalents(9), 2);
  assert.equal(expectedTalents(20), 5);
});

test("capturado no nível 8: 2 talentos divididos entre 12, 16 e 20 (os altos primeiro)", () => {
  assert.deepEqual([4, 8, 12, 16, 20].map(l => talentsAtLevel(l, 8)), [0, 0, 1, 2, 2]);
  assert.equal(expectedTalents(20, 8), 5);
  assert.equal(expectedTalents(12, 8), 1);
});

test("outras capturas: nível 4, 12, 17 e 20", () => {
  assert.deepEqual([8, 12, 16, 20].map(l => talentsAtLevel(l, 4)), [1, 1, 1, 2]);
  assert.deepEqual([16, 20].map(l => talentsAtLevel(l, 12)), [2, 3]);
  assert.equal(talentsAtLevel(20, 17), 5);
  assert.equal(talentsAtLevel(20, 20), 0);
  assert.equal(capturedAtMax(20), true);
  assert.equal(capturedAtMax(19), false);
  assert.equal(expectedTalents(3, 2), 0);
});

test("limite de Moves com Move Extra e Exploradores", () => {
  assert.equal(maxKnownMoves(), 4);
  assert.equal(maxKnownMoves({ moveExtra: true }), 5);
  assert.equal(countsTowardLimit({ alwaysKnown: true }), false);
  assert.equal(countsTowardLimit({ alwaysKnown: true }, { moveExtra: true }), true);
  assert.equal(countsTowardLimit({}), true);
});

test("pré-requisitos dos Exploradores", () => {
  const ok = explorerCheck("explorador-dos-mares", { level: 8, movement: { swim: 9 }, learnable: ["Surf", "Dive"] });
  assert.deepEqual(ok, { ok: true, moves: ["Dive"], missing: [] });
  const bad = explorerCheck("explorador-dos-ceus", { level: 5, movement: { walk: 9 }, learnable: [] });
  assert.deepEqual(bad.missing, ["level", "speed", "move"]);
  assert.equal(explorerCheck("alerta", {}).ok, true);
});

test("Adepto de Terreno: só no terreno escolhido e fora de Ginásio", () => {
  assert.equal(terrainActive("forest", { terrain: "forest" }), true);
  assert.equal(terrainActive("forest", { terrain: "forest", gym: true }), false);
  assert.equal(terrainActive("forest", { terrain: "cave" }), false);
  assert.equal(terrainActive("", { terrain: "" }), false);
});
