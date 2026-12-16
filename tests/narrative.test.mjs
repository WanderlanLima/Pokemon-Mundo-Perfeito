import { test } from "node:test";
import assert from "node:assert/strict";
import { sensePresence, SENSES, sunHours, skillActionResult } from "../src/rules/narrative.mjs";

test("sentidos: tipo e raio, sem direção", () => {
  const around = [{ types: ["ghost", "poison"], distance: 12 }, { types: ["dragon"], distance: 59 }, { types: ["ghost"], distance: 20 }];
  assert.deepEqual(sensePresence(around, SENSES.mistico), { found: true, count: 1 });
  assert.deepEqual(sensePresence(around, SENSES["domador-de-dragoes"]), { found: true, count: 1 });
  assert.equal(sensePresence([{ types: ["dragon"], distance: 61 }], SENSES["domador-de-dragoes"]).found, false);
});

test("Mente Afiada: horas até o nascer e o pôr do sol", () => {
  assert.deepEqual(sunHours(12), { sunrise: 18, sunset: 6, day: true });
  assert.deepEqual(sunHours(20), { sunrise: 10, sunset: 22, day: false });
  assert.equal(sunHours(6).sunrise, 24);
});

test("Acrobata CD 15; Dedos Rápidos sem CD fixa", () => {
  assert.equal(skillActionResult("acrobata", 15), true);
  assert.equal(skillActionResult("acrobata", 14), false);
  assert.equal(skillActionResult("dedos-rapidos", 30), null);
});
