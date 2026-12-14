import { test } from "node:test";
import assert from "node:assert/strict";
import { abilityMod, pointBuyCost, pointBuyTotal, d20Term, signed } from "../src/rules/core.mjs";
import {
  trainerProgression, trainerMaxHP, trainerAC, trainerLevelFromTable, trainerLevelFromTeam,
  hitDiceRecoveredOnLongRest, TRAINER_PROGRESSION
} from "../src/rules/trainer.mjs";

test("modificador de atributo", () => {
  assert.equal(abilityMod(10), 0);
  assert.equal(abilityMod(11), 0);
  assert.equal(abilityMod(8), -1);
  assert.equal(abilityMod(15), 2);
  assert.equal(abilityMod(1), -5);
  assert.equal(abilityMod(20), 5);
});

test("signed", () => {
  assert.equal(signed(2), "+2");
  assert.equal(signed(0), "+0");
  assert.equal(signed(-1), "-1");
});

test("compra de pontos: 27 pontos, 8–15, 14 e 15 custam 2", () => {
  assert.equal(pointBuyCost(8), 0);
  assert.equal(pointBuyCost(13), 5);
  assert.equal(pointBuyCost(14), 7);
  assert.equal(pointBuyCost(15), 9);
  assert.ok(Number.isNaN(pointBuyCost(16)));
  assert.equal(pointBuyTotal({ a: 15, b: 15, c: 15, d: 8, e: 8, f: 8 }), 27);
});

test("d20 com vantagem/desvantagem", () => {
  assert.equal(d20Term(0), "1d20");
  assert.equal(d20Term(1), "2d20kh");
  assert.equal(d20Term(0, 2), "1d20r<3");
  assert.equal(d20Term(1, 2), "2d20r<3kh");
  assert.equal(d20Term(-1), "2d20kl");
});

test("tabela de progressão: proficiência, Pokéslots e SR controlável", () => {
  assert.equal(TRAINER_PROGRESSION.length, 21);
  assert.deepEqual([1, 5, 9, 13, 17].map(l => trainerProgression(l).prof), [2, 3, 4, 5, 6]);
  // Pokéslot extra nos níveis 5, 10 e 15.
  assert.deepEqual([1, 4, 5, 9, 10, 14, 15, 20].map(l => trainerProgression(l).slots), [3, 3, 4, 4, 5, 5, 6, 6]);
  // SR máximo sobe nos níveis 3, 6, 8, 11, 14 e 17.
  assert.deepEqual([1, 3, 6, 8, 11, 14, 17, 20].map(l => trainerProgression(l).maxSR), [2, 5, 8, 10, 12, 14, 15, 15]);
  // Limites
  assert.equal(trainerProgression(0).level, 1);
  assert.equal(trainerProgression(99).level, 20);
});

test("PV do Treinador: 10 + CON no 1º nível, 2 + CON depois (retroativo)", () => {
  assert.equal(trainerMaxHP(1, 10), 10);
  assert.equal(trainerMaxHP(1, 14), 12);
  assert.equal(trainerMaxHP(5, 12), 11 + 4 * 3);
  // Exemplo do livro: nível 5 passando de CON +1 para +2 ganha +5 PV.
  assert.equal(trainerMaxHP(5, 14) - trainerMaxHP(5, 12), 5);
  assert.equal(trainerMaxHP(3, 1), 1); // nunca abaixo de 1
});

test("CA do Treinador = 10 + DES", () => {
  assert.equal(trainerAC(14), 12);
  assert.equal(trainerAC(9), 9);
});

test("nível pela Pokédex (Opção 2)", () => {
  assert.equal(trainerLevelFromTable("pokedex", 0), 1);
  assert.equal(trainerLevelFromTable("pokedex", 8), 2);
  assert.equal(trainerLevelFromTable("pokedex", 99), 9);
  assert.equal(trainerLevelFromTable("pokedex", 100), 10);
  assert.equal(trainerLevelFromTable("pokedex", 500), 20);
});

test("nível pela equipe (Opção 1) — exemplo do Ash no livro", () => {
  assert.equal(trainerLevelFromTeam([4, 4, 3, 2]), 4);   // 4+4+3 = 11
  assert.equal(trainerLevelFromTeam([5, 4, 3, 2]), 5);   // 12 → nível 5, 4 slots → 14
  assert.equal(trainerLevelFromTeam([]), 1);
});

test("Dados de Vida no descanso longo conforme estilo de vida", () => {
  assert.equal(hitDiceRecoveredOnLongRest(8, "modest"), 4);
  assert.equal(hitDiceRecoveredOnLongRest(8, "poor"), 3);
  assert.equal(hitDiceRecoveredOnLongRest(8, "comfortable"), 5);
  assert.equal(hitDiceRecoveredOnLongRest(8, "wealthy"), 6);
  assert.equal(hitDiceRecoveredOnLongRest(8, "wretched"), 0);
  assert.equal(hitDiceRecoveredOnLongRest(8, "aristocratic"), 8);
  assert.equal(hitDiceRecoveredOnLongRest(1, "modest"), 1);
  assert.equal(hitDiceRecoveredOnLongRest(2, "wealthy"), 2); // nunca acima do máximo
});

test("progressão: situação pela equipe e pela Pokédex", async () => {
  const { trainerLevelProgress } = await import("../src/rules/trainer.mjs");
  // Exemplo do Ash: 5, 4, 3, 2 → nível 5 e passa a somar 4 Pokémon (14).
  assert.deepEqual(trainerLevelProgress("teamLevels", { pokemonLevels: [5, 4, 3, 2] }), { method: "teamLevels", value: 14, suggested: 5, next: 20 });
  assert.deepEqual(trainerLevelProgress("teamLevels", { pokemonLevels: [] }), { method: "teamLevels", value: 0, suggested: 1, next: 3 });
  assert.deepEqual(trainerLevelProgress("pokedex", { pokedex: 25 }), { method: "pokedex", value: 25, suggested: 4, next: 35 });
  assert.equal(trainerLevelProgress("pokedex", { pokedex: 250 }).next, null);
  assert.equal(trainerLevelProgress("gm", {}), null);
});

test("Incremento no Valor de Atributo: +2, +1/+1, limite 20", async () => {
  const { applyASI } = await import("../src/rules/trainer.mjs");
  const scores = { str: 18, dex: 19, con: 20 };
  assert.deepEqual(applyASI(scores, { mode: "double", first: "str" }), { changes: { str: 2 } });
  assert.deepEqual(applyASI(scores, { mode: "double", first: "dex" }), { error: "cap", ability: "dex" });
  assert.deepEqual(applyASI(scores, { mode: "split", first: "str", second: "dex" }), { changes: { str: 1, dex: 1 } });
  assert.deepEqual(applyASI(scores, { mode: "split", first: "str", second: "str" }), { error: "same" });
  assert.deepEqual(applyASI(scores, { mode: "split", first: "str", second: "con" }), { error: "cap", ability: "con" });
  assert.deepEqual(applyASI(scores, { mode: "feat" }), { changes: {} });
});

test("perícia: proficiente vira especialista; benefícios somados", async () => {
  const { skillProficiency, aggregateBenefits } = await import("../src/rules/trainer.mjs");
  assert.equal(skillProficiency({ base: 0, granted: false, upgrades: 1 }), 1);
  assert.equal(skillProficiency({ base: 0, granted: true, upgrades: 1 }), 2);
  assert.equal(skillProficiency({ base: 1, upgrades: 0 }), 1);
  assert.equal(skillProficiency({ base: 0, upgrades: 2 }), 2);
  assert.equal(skillProficiency({ base: 2, upgrades: 1 }), 2);
  const agg = aggregateBenefits([
    { abilityBonuses: { con: 2, str: 1 }, grantedSkills: ["ath"], benefits: { saves: ["con"], ac: 2, movement: { walk: 0 } } },
    { abilityBonuses: { str: 1 }, grantedSkills: [], benefits: { expertise: ["nat", "sur"], movement: { walk: 3 }, rerollLow: 2 } },
    { benefits: { expertise: ["nat"], swimWalk: true } }
  ]);
  assert.deepEqual(agg.abilities, { str: 2, dex: 0, con: 2, int: 0, wis: 0, cha: 0 });
  assert.deepEqual([...agg.skills], ["ath"]);
  assert.deepEqual(agg.upgrades, { nat: 2, sur: 1 });
  assert.deepEqual([...agg.saves], ["con"]);
  assert.equal(agg.ac, 2);
  assert.equal(agg.movement.walk, 3);
  assert.equal(agg.swimWalk, true);
  assert.equal(agg.rerollLow, 2);
});
