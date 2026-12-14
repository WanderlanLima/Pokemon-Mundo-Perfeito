import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "../src/rules/berries.mjs";

const K = (...k) => new Set(k);

test("berries ao cair de PV", () => {
  assert.deepEqual(B.pinchBerries(K("sitrus-berry"), { before: 60, hp: 40, max: 100 }), ["sitrus-berry"]);
  assert.deepEqual(B.pinchBerries(K("sitrus-berry"), { before: 45, hp: 40, max: 100 }), []); // já estava abaixo
  assert.deepEqual(B.pinchBerries(K("sitrus-berry"), { before: 60, hp: 0, max: 100 }), []); // desmaiou
  assert.deepEqual(B.pinchBerries(K("figy-berry", "liechi-berry", "oran-berry"), { before: 30, hp: 20, max: 100 }), ["figy-berry", "liechi-berry"]);
  assert.deepEqual(B.pinchBerries(K("oran-berry", "salac-berry"), { before: 100, hp: 10, max: 100 }), ["oran-berry", "salac-berry"]);
});

test("cura, Natureza e Ripen", () => {
  assert.equal(B.berryHeal("oran-berry"), "2d4 + 2");
  assert.equal(B.berryHeal("sitrus-berry", { ripen: true }), "(2d10 + 5) * 2");
  assert.equal(B.berryHeal("enigma-berry"), "2d10 + 5");
  assert.ok(B.berryConfuses("figy-berry", "timido"));
  assert.ok(!B.berryConfuses("figy-berry", "alegre"));
  assert.deepEqual(B.berryStages("liechi-berry"), { atk: 1 });
  assert.deepEqual(B.berryStages("liechi-berry", { ripen: true }), { atk: 2 });
  assert.deepEqual(B.berryStages("lansat-berry", { ripen: true }), { crit: 2 }); // Ripen não afeta
  assert.deepEqual(B.berryStages("micle-berry", { ripen: true }), { acc: 2 });
  assert.deepEqual(B.berryStages("starf-berry", { d6: 3 }), { def: 2 });
  assert.deepEqual(B.berryStages("starf-berry", { d6: 5, ripen: true }), { spe: 4 });
  assert.equal(B.berryStages("starf-berry", { d6: 6 }), null);
  assert.deepEqual(B.berryStages("kee-berry"), { def: 1 });
  assert.equal(B.leppaPP(), 10);
  assert.equal(B.leppaPP({ ripen: true }), 20);
});

test("status, resistência e golpes", () => {
  assert.equal(B.statusBerry(K("rawst-berry"), "burned"), "rawst-berry");
  assert.equal(B.statusBerry(K("pecha-berry"), "badlyPoisoned"), "pecha-berry");
  assert.equal(B.statusBerry(K("lum-berry"), "confused"), "lum-berry");
  assert.equal(B.statusBerry(K("cheri-berry"), "burned"), null);
  assert.deepEqual(B.resistBerry(K("occa-berry"), "fire"), { key: "occa-berry", divisor: 2 });
  assert.deepEqual(B.resistBerry(K("occa-berry"), "fire", { ripen: true }), { key: "occa-berry", divisor: 4 });
  assert.equal(B.resistBerry(K("occa-berry"), "water"), null);
  assert.deepEqual(B.hitBerries(K("enigma-berry", "kee-berry", "maranga-berry"), { melee: true, mult: 2 }), ["enigma-berry", "kee-berry"]);
  assert.deepEqual(B.hitBerries(K("maranga-berry"), { ranged: true }), ["maranga-berry"]);
});

test("Passivas das berries", () => {
  assert.equal(B.cheekPouchHeal(7), 14);
  assert.deepEqual([1, 2, 3, 4].map(B.harvestRecovers), [false, false, true, true]);
  assert.ok(B.unnerveBlocks([K("intimidate"), K("unnerve")]));
  assert.ok(B.unnerveBlocks([K("as-one")]));
  assert.ok(!B.unnerveBlocks([K("intimidate")]));
});

test("Gluttony", () => {
  assert.deepEqual(B.pinchBerries(K("liechi-berry", "figy-berry"), { before: 60, hp: 45, max: 100, gluttony: true }), ["figy-berry", "liechi-berry"]);
  assert.deepEqual(B.pinchBerries(K("oran-berry"), { before: 60, hp: 45, max: 100, gluttony: true }), ["oran-berry"]);
  assert.deepEqual(B.pinchBerries(K("liechi-berry"), { before: 60, hp: 45, max: 100 }), []);
});

test("berries de atributo e Razz", () => {
  let m = B.addTraitBerry({}, "pomeg-berry");
  assert.deepEqual(m, { abilities: { con: -2 }, ac: 0, speed: 0, loyalty: 1 });
  m = B.addTraitBerry(m, "pomeg-berry");
  m = B.addTraitBerry(m, "qualot-berry");
  m = B.addTraitBerry(m, "tomato-berry");
  assert.deepEqual(m, { abilities: { con: -4 }, ac: -2, speed: -3, loyalty: 4 });
  assert.deepEqual(B.addTraitBerry(m, "oran-berry"), m);
  assert.equal(B.razzCaptureBonus([K("leftovers"), K("razz-berry")]), 1);
  assert.equal(B.razzCaptureBonus([K("leftovers")]), 0);
});
