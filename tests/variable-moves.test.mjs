import { test } from "node:test";
import assert from "node:assert/strict";
import { variableMoveType, typeFromName, naturalGiftDice, NATURAL_GIFT, sunAccuracyPenalty, psychicTerrainBlocks, tierDice } from "../src/rules/variable-moves.mjs";

test("Placas, Drives e Discos pelo nome do item", () => {
  assert.equal(typeFromName("Flame Plate"), "fire");
  assert.equal(typeFromName("Placa de Gelo"), "ice");
  assert.equal(typeFromName("Shock Drive"), "electric");
  assert.equal(typeFromName("Arceus Plate"), null);
  const held = new Set(["arceus-plate"]);
  assert.equal(variableMoveType("judgment", { heldKeys: held, heldNames: { "arceus-plate": "Pixie Plate" } }).type, "fairy");
  assert.equal(variableMoveType("judgment", { heldKeys: held, heldNames: { "arceus-plate": "Arceus Plate" }, userTypes: ["dark"] }).type, "dark");
  assert.equal(variableMoveType("judgment", {}), null);
  assert.equal(variableMoveType("techno-blast", { heldKeys: new Set(["genesect-drives"]), heldNames: { "genesect-drives": "Douse Drive" } }).type, "water");
  assert.equal(variableMoveType("multi-attack", { userTypes: ["steel"] }).type, "steel");
});

test("Weather Ball, Terrain Pulse e formas", () => {
  assert.deepEqual(variableMoveType("weather-ball", { weather: "sand" }), { type: "rock", doubleDice: true, source: "weather" });
  assert.equal(variableMoveType("weather-ball", { weather: "" }), null);
  assert.equal(variableMoveType("terrain-pulse", { terrain: "misty" }).type, "fairy");
  assert.equal(variableMoveType("terrain-pulse", { terrain: "misty", grounded: false }), null);
  assert.equal(variableMoveType("revelation-dance", { species: "oricorio-sensu", userTypes: ["ghost", "flying"] }).type, "ghost");
  assert.equal(variableMoveType("tera-blast", { tera: "stellar" }).type, "stellar");
  assert.equal(variableMoveType("ivy-cudgel", { species: "ogerpon-wellspring-mask", userTypes: ["grass", "water"] }).type, "water");
  assert.equal(variableMoveType("raging-bull", { species: "tauros-paldea-blaze-breed", userTypes: ["fighting", "fire"] }).type, "fire");
});

test("Natural Gift", () => {
  assert.equal(naturalGiftDice("sitrus-berry", 1), "2d6");
  assert.equal(naturalGiftDice("liechi-berry", 10), "3d10");
  assert.equal(naturalGiftDice("kee-berry", 17), "4d8");
  const ng = variableMoveType("natural-gift", { heldKeys: new Set(["occa-berry"]), level: 5 });
  assert.deepEqual(ng, { type: "fire", dice: "3d6", berry: "occa-berry", source: "berry" });
  assert.equal(variableMoveType("natural-gift", {}).fail, "noBerry");
  assert.equal(tierDice({ 1: "1d4", 5: "1d6" }, 4), "1d4");
});

test("Thunder/Hurricane no sol e Psychic Terrain", () => {
  assert.equal(sunAccuracyPenalty("thunder", "sun"), -2);
  assert.equal(sunAccuracyPenalty("thunder", "rain"), 0);
  assert.equal(psychicTerrainBlocks({ terrain: "psychic", activation: "bonus" }), true);
  assert.equal(psychicTerrainBlocks({ terrain: "psychic", activation: "bonus", grounded: false }), false);
});

import { existsSync } from "node:fs";

test("Berries e Moves existem no compêndio", { skip: !existsSync("packs-src/items") && "packs-src fora do repositório" }, async () => {
  const fs = await import("node:fs");
  const read = dir => new Set(fs.readdirSync(dir).map(f => { try { return JSON.parse(fs.readFileSync(`${dir}/${f}`)).system.identifier; } catch { return null; } }));
  const items = read("packs-src/items");
  const moves = read("packs-src/moves");
  assert.deepEqual(Object.keys(NATURAL_GIFT).filter(k => !items.has(k)), []);
  assert.deepEqual(["judgment", "techno-blast", "multi-attack", "weather-ball", "terrain-pulse", "natural-gift", "revelation-dance", "tera-blast", "ivy-cudgel", "raging-bull", "thunder", "hurricane"].filter(k => !moves.has(k)), []);
});
