import { test } from "node:test";
import assert from "node:assert/strict";
import * as F from "../src/rules/forms.mjs";

const K = (...k) => new Set(k);
const abil = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { total: v }]));

test("tipos em batalha", () => {
  assert.deepEqual(F.battleTypes(["normal"], { keys: K("forecast"), weather: "rain" }), ["water"]);
  assert.deepEqual(F.battleTypes(["normal"], { keys: K("forecast"), weather: "sun" }), ["fire"]);
  assert.deepEqual(F.battleTypes(["normal"], { keys: K("forecast"), weather: "hail" }), ["ice"]);
  assert.deepEqual(F.battleTypes(["normal"], { keys: K("forecast"), weather: "sandstorm" }), ["normal"]);
  assert.deepEqual(F.battleTypes(["bug", "steel"], { keys: K("mimicry"), terrain: "misty" }), ["fairy"]);
  assert.deepEqual(F.battleTypes(["bug", "steel"], { keys: K("mimicry"), terrain: "" }), ["bug", "steel"]);
  assert.deepEqual(F.battleTypes(["fire"], { form: "zen", speciesId: "darmanitan" }), ["fire", "psychic"]);
  assert.deepEqual(F.battleTypes(["ice"], { form: "zen", speciesId: "darmanitan-de-galar" }), ["ice", "fire"]);
  // Soak/Protean por cima do Mimicry.
  assert.deepEqual(F.battleTypes(["bug"], { keys: K("mimicry"), terrain: "grassy", override: ["water"] }), ["water"]);
});

test("formas pelos PV", () => {
  const zen = F.formAfterHP(K("zen-mode"), { hp: 40, max: 100 });
  assert.equal(zen.form, "zen");
  assert.equal(F.formAfterHP(K("zen-mode"), { form: "zen", hp: 60, max: 100 }).form, null);
  assert.equal(F.formAfterHP(K("shields-down"), { hp: 49, max: 100 }).form, "core");
  assert.equal(F.formAfterHP(K("shields-down"), { form: "core", hp: 100, max: 100 }).form, "core"); // só no descanso
  const solo = F.formAfterHP(K("schooling"), { form: "school", hp: 20, max: 100 });
  assert.deepEqual([solo.form, solo.needsRest], [null, true]);
  assert.ok(!F.formAfterHP(K("schooling"), { form: "school", hp: 30, max: 100 }).changed);
  assert.ok(F.schoolingStarts(K("schooling"), { hp: 30, max: 100, level: 5 }));
  assert.ok(!F.schoolingStarts(K("schooling"), { hp: 30, max: 100, level: 4 }));
  assert.ok(!F.schoolingStarts(K("schooling"), { hp: 30, max: 100, level: 5, needsRest: true }));
  assert.ok(!F.schoolingStarts(K("schooling"), { hp: 25, max: 100, level: 5 }));
});

test("modificadores das formas", () => {
  const a = abil({ str: 17, dex: 18, con: 18, wis: 12 });
  assert.equal(F.applyFormAbilities(a, "zen", { species: "darmanitan" }).ac, 4);
  assert.deepEqual([a.str.total, a.wis.total], [12, 17]);
  // Ficha criada já na forma: não soma de novo.
  assert.equal(F.applyFormAbilities(abil({ str: 12, wis: 17 }), "zen", { species: "darmanitan-modo-zen" }).ac, 0);
  const w = abil({ str: 8, dex: 9, con: 10 });
  assert.deepEqual(F.applyFormAbilities(w, "school"), { ac: 5, conNoHP: 7 });
  assert.equal(w.dex.total, 16);
  // Aegislash Escudo (CA 20, DES 15) → Lâmina: DES 20, CA 15.
  const g = abil({ dex: 15 });
  assert.equal(F.applyFormAbilities(g, "blade", { acBase: 20 }).ac, -5);
  assert.equal(g.dex.total, 20);
  const h = abil({ dex: 15 });
  assert.equal(F.applyFormAbilities(h, "shield", { acBase: 20 }).ac, 0);
});

test("Ice Face, Protean, Color Change, Stance Change", () => {
  assert.ok(F.iceFaceBlocks(K("ice-face"), { melee: true, fromMove: true }));
  assert.ok(!F.iceFaceBlocks(K("ice-face"), { form: "noice", melee: true, fromMove: true }));
  assert.ok(!F.iceFaceBlocks(K("ice-face"), { melee: false, fromMove: true }));
  assert.equal(F.proteanType(K("protean"), { moveType: "fire", current: ["water"] }), "fire");
  assert.equal(F.proteanType(K("libero"), { moveType: "fire", current: ["fire"] }), null);
  assert.equal(F.proteanType(K("protean"), { moveType: "fire", current: ["water"], used: true }), null);
  assert.equal(F.colorChangeType(K("color-change"), { moveType: "fire", current: ["normal"] }), "fire");
  assert.equal(F.colorChangeType(K("color-change"), { moveType: "fire", current: ["fire", "flying"] }), null);
  assert.equal(F.stanceForMove(K("stance-change"), { identifier: "king-s-shield" }), "shield");
  assert.equal(F.stanceForMove(K("stance-change"), { damaging: true, form: "shield" }), "blade");
  assert.equal(F.stanceForMove(K("stance-change"), { form: "blade" }), "blade");
  assert.equal(F.formAfterCombat("blade"), "shield");
  assert.equal(F.formAfterCombat("core"), "core");
  assert.equal(F.formAfterCombat("noice"), null);
});

test("lembretes, Hunger Switch e Shields Down", async () => {
  const R = await import("../src/rules/reminders.mjs");
  const A = await import("../src/rules/abilities.mjs");
  assert.deepEqual(R.moveReminders(K("prankster"), { status: true }), ["prankster"]);
  assert.deepEqual(R.moveReminders(K("prankster"), { status: false }), []);
  assert.deepEqual(R.moveReminders(K("gale-wings"), { moveType: "flying", fullHP: true }), ["gale-wings"]);
  assert.deepEqual(R.moveReminders(K("gale-wings"), { moveType: "flying", fullHP: false }), []);
  assert.deepEqual(R.moveReminders(K("triage"), { identifier: "drain-punch" }), ["triage"]);
  assert.deepEqual(R.moveReminders(K("gulp-missile"), { identifier: "surf" }), ["gulp-missile"]);
  assert.deepEqual([1, 2, 3, 4].map(R.truantLoafs), [false, true, false, true]);
  assert.equal(A.effectiveMoveType(K("hunger-switch"), { moveType: "electric", moveName: "Aura Wheel", hangry: true }).type, "dark");
  assert.equal(A.effectiveMoveType(K("hunger-switch"), { moveType: "electric", moveName: "Aura Wheel" }).type, "electric");
  assert.ok(A.abilityStatusImmunities(K("shields-down"), { hp: 80, max: 100 }).has("burned"));
  assert.ok(!A.abilityStatusImmunities(K("shields-down"), { hp: 80, max: 100, form: "core" }).has("burned"));
});

test("Protosynthesis: atributo mais alto", () => {
  assert.equal(F.highestAbility(abil({ str: 15, dex: 18, con: 18, int: 6, wis: 10, cha: 10 })), "dex");
});

test("Megas com Passiva ainda não lançada: sugestões e detecção", async () => {
  const { pendingMegaAbility } = await import("../src/rules/forms.mjs");
  assert.deepEqual(pendingMegaAbility("heatranite", { ability: null, choices: ["Sua habilidade passiva muda para [ainda a ser lançada]"] }).slice(0, 1), ["filter"]);
  assert.ok(pendingMegaAbility("zygardite", { choices: ["Ganha a habilidade [ainda a ser lançada]"] }).includes("aura-break"));
  assert.equal(pendingMegaAbility("venusaurite", { ability: "Thick Fat", choices: [] }), null);
  assert.deepEqual(pendingMegaAbility("nova-pedra", { choices: ["muda para [ainda a ser lançada]"] }), []);
});
