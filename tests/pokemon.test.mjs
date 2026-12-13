import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/rules/index.mjs";

test("XP e nível do Pokémon", () => {
  assert.equal(R.pokemonLevelFromXP(0), 1);
  assert.equal(R.pokemonLevelFromXP(199), 1);
  assert.equal(R.pokemonLevelFromXP(200), 2);
  assert.equal(R.pokemonLevelFromXP(61999), 9);
  assert.equal(R.pokemonLevelFromXP(450000), 20);
  assert.equal(R.xpForNextLevel(1), 200);
  assert.equal(R.xpForNextLevel(20), null);
});

test("proficiência do Pokémon", () => {
  assert.deepEqual([1, 4, 5, 8, 9, 13, 17, 20].map(R.pokemonProficiency), [2, 2, 3, 3, 4, 5, 6, 6]);
});

test("PV: exemplo do Raichu (d10, CON 15 → +8 por nível)", () => {
  assert.equal(R.hitDieAverage(10), 6);
  assert.equal(R.pokemonMaxHP({ baseHP: 30, hitDie: 10, minLevel: 5, level: 6, con: 15 }), 38);
  assert.equal(R.pokemonMaxHP({ baseHP: 30, hitDie: 10, minLevel: 5, level: 5, con: 15 }), 30);
  // Lealdade +2: +⌈nível/2⌉; +3: +nível
  assert.equal(R.pokemonMaxHP({ baseHP: 16, hitDie: 6, level: 1, loyalty: 2 }), 17);
  assert.equal(R.pokemonMaxHP({ baseHP: 16, hitDie: 6, level: 1, loyalty: 3 }), 17);
});

test("PV fixo (Shedinja: dado de vida 0) não cresce", () => {
  assert.equal(R.pokemonMaxHP({ baseHP: 1, hitDie: 0, minLevel: 5, level: 15, con: 18, loyalty: 3 }), 1);
});

test("EV: redistribuição do exemplo do livro (capturado no nível 8)", () => {
  assert.deepEqual(R.evScheduleForCapture(8), { 10: 1, 12: 1, 14: 2, 16: 2, 18: 2, 20: 2 });
  assert.deepEqual(R.evScheduleForCapture(20), {});
  const sched = R.evScheduleForCapture(8);
  assert.equal(Object.values(sched).reduce((a, b) => a + b, 0), 10);
  assert.equal(R.evPointsAtLevel(20), 10);
  assert.ok(R.validateEV({ str: 4, dex: 4, con: 2 }).ok);
  assert.ok(!R.validateEV({ str: 5 }).ok);
});

test("naturezas", () => {
  assert.equal(R.NATURES.length, 20);
  assert.deepEqual(R.natureModifiers("arrogante"), { abilities: { str: 2, dex: -2 }, ac: 0 });
  assert.deepEqual(R.natureModifiers(19), { abilities: { dex: -2 }, ac: 1 });
  const f = R.finalAbilities({ str: 14, dex: 12, con: 10, int: 8, wis: 10, cha: 10 }, { str: 1 }, "arrogante");
  assert.equal(f.str, 17);
  assert.equal(f.dex, 10);
});

test("lealdade", () => {
  assert.equal(R.loyaltySaveBonus(-3), -1);
  assert.equal(R.loyaltySaveBonus(0), 0);
  assert.equal(R.loyaltySaveBonus(2), 1);
  assert.equal(R.loyaltyObeyTarget(-3), 15);
  assert.equal(R.loyaltyObeyTarget(-2), 10);
  assert.equal(R.loyaltyObeyTarget(1), 0);
});

test("shiny e Moves aprendíveis", () => {
  assert.ok(R.isShinyRoll(100));
  assert.ok(!R.isShinyRoll(99));
  assert.ok(R.isShinyRoll(96, { parentShiny: true }));
  const lm = { 1: ["Leer", "Wrap"], 2: ["Poison Sting"], 9: ["Spit Up"] };
  assert.deepEqual(R.learnableMoves(lm, 2), ["Leer", "Wrap", "Poison Sting"]);
});

test("XP por SR e nível", () => {
  assert.equal(R.xpForDefeat(0.5, 1), 80);
  assert.equal(R.xpForDefeat(0.5, 3), 340);
  assert.equal(R.srKey(0.125), "1/8");
  assert.equal(R.srKey(2), "2");
  assert.equal(R.xpForDefeat(15, 1), 26800); // célula vazia → primeiro valor
});
