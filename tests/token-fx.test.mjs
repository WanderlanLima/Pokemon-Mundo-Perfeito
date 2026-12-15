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

import { slices as sl, scaleLabel, fitMenu } from "../src/rules/token-fx.mjs";

test("Fatias com deslocamento, rótulo de escala e encaixe do menu na tela", () => {
  const s = sl(6, 0, -Math.PI / 6);
  assert.ok(Math.abs(s[0].a0 + s[0].a1) < 1e-9);
  assert.equal(scaleLabel(1.5), "large");
  assert.equal(scaleLabel(1), "medium");
  assert.equal(scaleLabel(0.5), "small");
  assert.equal(scaleLabel(3), "huge");
  // Menu mais largo que um celular: encolhe e fica dentro da tela.
  const m = fitMenu({ x: 20, top: 300, bottom: 360 }, { w: 600, h: 60 }, { vw: 360, vh: 700 });
  assert.ok(m.scale < 1);
  assert.ok(m.left >= 8 && m.left + 600 * m.scale <= 352 + 1e-9);
  assert.equal(m.below, false);
  // Sem espaço em cima: vai para baixo do token.
  const b = fitMenu({ x: 180, top: 20, bottom: 80 }, { w: 200, h: 50 }, { vw: 360, vh: 700 });
  assert.equal(b.below, true);
  assert.equal(b.top, 88);
});
