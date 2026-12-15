import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  BALLS, ballIdOf, ballModifier, ballAfterCapture, captureShakes, captureLocation, ballBonusFromText
} from "../src/rules/capture.mjs";

const b = (id, ctx) => ballModifier(id, ctx).bonus;

test("Catálogo: 20 Pokébolas com ids únicos e visual", () => {
  assert.equal(BALLS.length, 20);
  assert.equal(new Set(BALLS.map(x => x.id)).size, 20);
  for (const x of BALLS) assert.ok(x.look.top && x.look.bottom, x.id);
});

test("Item → id do catálogo (identifier, nome, acentos)", () => {
  assert.equal(ballIdOf({ name: "Great Ball", system: { identifier: "great-ball" } }), "great-ball");
  assert.equal(ballIdOf({ name: "Pokébola", system: {} }), "pokebola");
  assert.equal(ballIdOf({ name: "Poké Ball", system: {} }), "pokebola");
  assert.equal(ballIdOf({ name: "Ultra Ball", system: { identifier: "" } }), "ultra-ball");
  assert.equal(ballIdOf({ name: "Poção", system: {} }), null);
});

test("Bônus fixos e Master Ball", () => {
  assert.equal(b("pokebola"), 0);
  assert.equal(b("great-ball"), 5);
  assert.equal(b("ultra-ball"), 10);
  assert.equal(b("premier-ball"), 5);
  assert.equal(b("heal-ball"), 5);
  assert.equal(b("luxury-ball"), 5);
  assert.equal(ballModifier("master-ball").auto, true);
});

test("Bônus condicionais", () => {
  assert.equal(b("dive-ball", { inWater: true }), 15);
  assert.equal(b("dive-ball", {}), 0);
  assert.equal(b("repeat-ball", { ownsSpecies: true }), 15);
  assert.equal(b("heavy-ball", { size: "small" }), 0);
  assert.equal(b("heavy-ball", { size: "medium" }), 5);
  assert.equal(b("heavy-ball", { size: "huge" }), 15);
  assert.equal(b("heavy-ball", { size: "gargantuan" }), 20);
  assert.equal(b("love-ball", { loveMatch: true }), 30);
  assert.equal(b("net-ball", { types: ["water"] }), 15);
  assert.equal(b("net-ball", { types: ["bug", "flying"] }), 15);
  assert.equal(b("net-ball", { types: ["fire"] }), 0);
  assert.equal(b("dusk-ball", { dark: true }), 15);
  assert.equal(b("quick-ball", { inCombat: true, round: 1 }), 20);
  assert.equal(b("quick-ball", { inCombat: true, round: 2 }), 0);
  assert.equal(b("quick-ball", { inCombat: false }), 0);
  assert.equal(b("lure-ball", { fishedByYou: true }), 20);
  assert.equal(b("moon-ball", { moonStone: true }), 20);
  assert.equal(b("beast-ball", { ultraBeast: true }), 20);
  assert.equal(b("nest-ball", { level: 5 }), 15);
  assert.equal(b("nest-ball", { level: 6 }), 0);
});

test("Level Ball: +10 a cada 5 níveis abaixo do Pokémon ativo, até +30", () => {
  assert.equal(b("level-ball", { level: 10, activeLevel: 14 }), 0);
  assert.equal(b("level-ball", { level: 10, activeLevel: 15 }), 10);
  assert.equal(b("level-ball", { level: 2, activeLevel: 13 }), 20);
  assert.equal(b("level-ball", { level: 1, activeLevel: 20 }), 30);
  assert.equal(b("level-ball", { level: 1 }), 0);
});

test("Timer Ball: +2 por rodada passada, até +20", () => {
  assert.equal(b("timer-ball", { inCombat: true, round: 1 }), 0);
  assert.equal(b("timer-ball", { inCombat: true, round: 4 }), 6);
  assert.equal(b("timer-ball", { inCombat: true, round: 30 }), 20);
  assert.equal(b("timer-ball", {}), 0);
});

test("Efeitos depois da captura", () => {
  assert.deepEqual(ballAfterCapture("heal-ball"), { heal: true, chaBonus: 0, loyalty: null });
  assert.deepEqual(ballAfterCapture("premier-ball"), { heal: false, chaBonus: 2, loyalty: null });
  assert.deepEqual(ballAfterCapture("luxury-ball"), { heal: false, chaBonus: 0, loyalty: 1 });
  assert.deepEqual(ballAfterCapture("pokebola"), { heal: false, chaBonus: 0, loyalty: null });
});

test("Balançadas e destino do capturado", () => {
  assert.equal(captureShakes(true, 20, 15), 3);
  assert.equal(captureShakes(false, 14, 15), 3);
  assert.equal(captureShakes(false, 11, 15), 2);
  assert.equal(captureShakes(false, 7, 15), 1);
  assert.equal(captureShakes(false, 2, 15), 0);
  assert.equal(captureLocation(5), "team");
  assert.equal(captureLocation(6), "box");
});

const PACK = new URL("../packs-src/items/", import.meta.url);
test("Todas as Pokébolas do compêndio estão no catálogo, com o mesmo bônus fixo", { skip: !existsSync(PACK) }, () => {
  const found = new Set();
  for (const f of readdirSync(PACK)) {
    const d = JSON.parse(readFileSync(new URL(f, PACK)));
    if (d.system?.category !== "pokeball") continue;
    const id = ballIdOf(d);
    assert.ok(id, `${d.name} sem id`);
    found.add(id);
    const fixed = ballBonusFromText(d.system.description.replace(/<[^>]+>/g, " ").replace(/Pokébolas\s*$/, ""));
    if (fixed !== null) assert.equal(b(id), fixed, d.name);
  }
  assert.equal(found.size, BALLS.length);
});
