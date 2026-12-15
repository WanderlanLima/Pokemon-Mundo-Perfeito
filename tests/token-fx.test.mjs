import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHpInput, stageDelta, donutSlice, slices, page, menuScale } from "../src/rules/token-fx.mjs";

test("Campo rápido de HP", () => {
  assert.deepEqual(parseHpInput("30", 40), { amount: 10 });
  assert.deepEqual(parseHpInput("45", 40), { amount: -5 });
  assert.deepEqual(parseHpInput("+5", 40), { amount: -5 });
  assert.deepEqual(parseHpInput("-10", 40), { amount: 10 });
  assert.equal(parseHpInput("40", 40), null);
  assert.equal(parseHpInput("abc", 40), null);
  assert.equal(parseHpInput("", 40), null);
});

test("Estágio para um valor e geometria das fatias", () => {
  assert.equal(stageDelta(2, -1), -3);
  assert.equal(stageDelta(0, 9), 6);
  assert.equal(slices(6).length, 6);
  assert.match(donutSlice(100, 100, 50, 90, 0, 1), /^M .* Z$/);
  assert.deepEqual(page([1, 2, 3, 4, 5, 6, 7], 1), { items: [7], index: 1, pages: 2 });
  assert.equal(menuScale(5), 1.4);
});

import { AURA_PRESETS, AURA_ENGINES, AURA_CATEGORIES, LINK_STYLES, clampAura, gridDistance, auraPreset } from "../src/rules/aura-catalog.mjs";

test("Catálogo de auras e vínculos", () => {
  assert.equal(AURA_CATEGORIES.length, 10);
  assert.equal(AURA_PRESETS.length, 100);
  assert.equal(AURA_ENGINES.length, 10);
  assert.equal(new Set(AURA_PRESETS.map(p => p.id)).size, 100);
  assert.ok(AURA_PRESETS.every(p => AURA_ENGINES.includes(p.engine)));
  assert.equal(Object.keys(LINK_STYLES).length, 20);
  assert.equal(auraPreset("ki-dourado").engine, "ki-aura");
  const c = clampAura({ engine: "x", particles: 500, opacity: 3 });
  assert.equal(c.engine, "ki-aura");
  assert.equal(c.particles, 120);
  assert.equal(c.opacity, 1);
  assert.equal(gridDistance({ x: 0, y: 0 }, { x: 300, y: 100 }, { size: 100, distance: 1.5 }), 4.5);
});
