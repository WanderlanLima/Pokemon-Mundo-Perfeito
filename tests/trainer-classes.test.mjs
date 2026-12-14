import { test } from "node:test";
import assert from "node:assert/strict";
import { classEffects, buffOptions, ivFromD20, shinyEggThreshold } from "../src/rules/trainer-classes.mjs";

test("efeitos passivos por Habilidade de Classe", () => {
  const none = classEffects([]);
  assert.equal(none.attack, 0);
  assert.equal(none.captureProfMult, 2);
  assert.equal(none.treatFormula, "2d4 + 2");
  const ace = classEffects(["treinador-as", "ritmo-de-combate"]);
  assert.deepEqual([ace.attack, ace.damage, ace.speed], [1, 1, 3]);
  const guru = classEffects(["mente"], { wisMod: 3 });
  assert.equal(guru.wisSave, 3);
  assert.equal(guru.confusionBestOf2, true);
  assert.equal(classEffects(["mente"], { wisMod: -1 }).wisSave, 0);
  const col = classEffects(["colecionador-pokemon", "especialista-em-captura"], { chaMod: 2 });
  assert.deepEqual([col.captureProfMult, col.captureAbility, col.captureHeal], [3, 2, true]);
  assert.equal(classEffects(["enfermeiro"], { level: 7 }).teamTempHP, 7);
  assert.equal(classEffects(["pokechef", "tutor-capacitado"]).treatFormula, "2d8 + 4");
  assert.equal(classEffects(["pokechef", "tutor-capacitado", "tutor-mestre"]).treatFormula, "4d6 + 6");
});

test("efeitos temporários (Mentor, Espírito, Melhores Amigos, Somos Uma Equipe)", () => {
  assert.deepEqual(buffOptions("mentor-pokemon", { chaMod: 0 }).map(o => o.attack ?? o.damage ?? o.ac), [1, 1, 1]);
  assert.deepEqual(buffOptions("espirito", { wisMod: 4 }), [{ key: "attack", attack: 4 }, { key: "damage", damage: 4 }]);
  assert.deepEqual(buffOptions("melhores-amigos"), [{ key: "both", attack: 2, damage: 2 }]);
  assert.equal(buffOptions("somos-uma-equipe")[0].advantage, true);
  assert.equal(buffOptions("pokechef"), null);
});

test("IVs e filhote Brilhante", () => {
  assert.deepEqual([1, 2, 3, 4, 17, 18, 19, 20].map(ivFromD20), [-2, -1, -1, 0, 0, 1, 1, 2]);
  assert.equal(shinyEggThreshold(0), 100);
  assert.equal(shinyEggThreshold(1), 96);
  assert.equal(shinyEggThreshold(2), 91);
  assert.equal(shinyEggThreshold(1, true), 91);
  assert.equal(shinyEggThreshold(2, true), 86);
});

test("reações: custos de Sabotagem, Aumente Suas Defesas e Não Dessa Vez", async () => {
  const R = await import("../src/rules/trainer-classes.mjs");
  assert.equal(R.missCost({ total: 17, ac: 15, natural: 12 }), 3);
  assert.equal(R.missCost({ total: 25, ac: 15, natural: 20 }), null);
  assert.equal(R.missCost({ total: 14, ac: 15, natural: 12 }), null);
  assert.equal(R.passCost({ total: 12, dc: 15, natural: 8 }), 3);
  assert.equal(R.passCost({ total: 5, dc: 15, natural: 1 }), null);
  assert.equal(R.failCost({ total: 17, dc: 15, natural: 10 }), 3);
  assert.equal(R.failCost({ total: 25, dc: 15, natural: 15 }), null);
  assert.deepEqual([4, 2, 1, 0.5, 0].map(R.stepResistance), [2, 1, 0.5, 0, 0]);
});

test("Preparação Estratégica, Capture Styler e controle de SR", async () => {
  const R = await import("../src/rules/trainer-classes.mjs");
  assert.deepEqual([9, 10, 16, 22, 30].map(R.strategicTier), [0, 10, 15, 20, 25]);
  assert.equal(R.stylerHours(14, 15), 0);
  assert.equal(R.stylerHours(15, 15), 1);
  assert.equal(R.stylerHours(25, 15), 3);
  assert.equal(R.controlLoyalty(2, { sr: 3, maxSR: 5 }), 2);
  assert.equal(R.controlLoyalty(2, { sr: 6, maxSR: 5 }), -3);
  assert.equal(R.controlLoyalty(2, { sr: 6, maxSR: 5, guru: true }), -2);
});

test("Corpo, Muitas Faces, Move de Nível Superior e recompensas da Pokédex", async () => {
  const R = await import("../src/rules/trainer-classes.mjs");
  assert.deepEqual(R.bodyPassives({ normals: ["A", "B"], hidden: ["H"], owned: ["A"] }), ["B"]);
  assert.deepEqual(R.bodyPassives({ normals: ["A", "B"], hidden: ["H"], owned: ["H"] }), ["A"]);
  assert.deepEqual(R.bodyPassives({ normals: ["A"], hidden: ["H"], owned: ["H"] }), ["A"]);
  assert.deepEqual(R.bodyPassives({ normals: ["A"], hidden: ["H"], owned: ["A"] }), []);
  assert.deepEqual(R.bodyPassives({ normals: ["A", "B"], hidden: [], owned: ["B"] }), ["A"]);
  assert.equal(R.manyFacesValid([2, 2]), true);
  assert.equal(R.manyFacesValid([9]), true);
  assert.equal(R.manyFacesValid([2]), false);
  assert.equal(R.manyFacesValid([5, 2]), false);
  const lm = { 1: ["Tackle"], 5: ["Sleep Powder", "Take Down"], 7: ["Razor Leaf"] };
  assert.deepEqual(R.nextLevelMoves(lm, 4, ["Tackle"]), ["Sleep Powder", "Take Down"]);
  assert.deepEqual(R.nextLevelMoves(lm, 7, ["Tackle", "Razor Leaf"]), ["Sleep Powder", "Take Down"]);
  assert.equal(R.pokedexRewards(39, 40), 1);
  assert.equal(R.pokedexRewards(40, 79), 0);
  assert.equal(R.pokedexRewards(30, 85), 2);
});

test("herança no ovo: Moves e Habilidade Passiva", async () => {
  const R = await import("../src/rules/trainer-classes.mjs");
  const res = R.inheritedMoves({
    eggMoves: ["Quick Attack", "Ice Fang"], levelMoves: { 1: ["Tackle", "Leer"], 14: ["Crunch"] },
    motherMoves: ["Leer", "Tackle", "Crunch", "Discharge"], fatherMoves: ["Quick Attack", "Tackle", "Pursuit", "Crunch"]
  });
  assert.deepEqual(res.egg, ["Quick Attack"]);
  assert.deepEqual(res.both, ["Tackle", "Crunch"]);
  assert.equal(R.inheritedPassive({ d20: 5, motherPassive: "Rivalry", normals: ["Rivalry", "Intimidate"] }), "Rivalry");
  assert.equal(R.inheritedPassive({ d20: 4, motherPassive: "Rivalry", normals: ["Rivalry", "Intimidate"] }), "Intimidate");
  assert.equal(R.inheritedPassive({ d20: 8, motherPassive: "Guts", motherHidden: true, normals: ["Rivalry", "Intimidate"] }), "Rivalry");
});

test("remédios lidos do texto", async () => {
  const { parseMedicine, healFormula } = await import("../src/rules/medicine.mjs");
  assert.equal(parseMedicine("Restaura 2d4+2 PV.").heal, "2d4+2");
  assert.equal(parseMedicine("Restaura 50 PV.").heal, "50");
  const rev = parseMedicine("Revive um Pokémon desmaiado e cura 4d12+10 PV.");
  assert.equal(rev.revive, true);
  assert.equal(rev.heal, "4d12+10");
  assert.deepEqual(parseMedicine('Cura instantaneamente um Pokémon do status "Envenenado" ou “Gravemente Envenenado”.').cures, ["poisoned", "badlyPoisoned"]);
  assert.equal(parseMedicine("Restaura 8d12+14 PV, cura todas as condições de status").cures, "all");
  assert.equal(parseMedicine("Concede 20 PV temporários por 1 minuto.").tempHP, 20);
  assert.deepEqual([parseMedicine("Restaura 5 PP para todos os Moves.").pp, parseMedicine("Restaura 5 PP para todos os Moves.").ppAll], [5, true]);
  assert.equal(parseMedicine("Aumenta a FOR em +2 por 1 minuto."), null);
  assert.equal(healFormula("2d4+2", { tacticalPoints: 2 }), "2d4+2 + 2d6");
});

test("talentos: só Treinador, só Pokémon ou os dois", async () => {
  const { featAllowed } = await import("../src/rules/trainer-classes.mjs");
  assert.equal(featAllowed("both", "pokemon"), true);
  assert.equal(featAllowed("both", "trainer"), true);
  assert.equal(featAllowed("trainer", "trainer"), true);
  assert.equal(featAllowed("trainer", "npc"), true);
  assert.equal(featAllowed("trainer", "pokemon"), false);
  assert.equal(featAllowed("pokemon", "pokemon"), true);
  assert.equal(featAllowed("pokemon", "trainer"), false);
  assert.equal(featAllowed("", "pokemon"), true);
});

test("tabela de talentos segue os ícones do livro", async () => {
  const { FEAT_TARGET } = await import("../tools/grants.mjs");
  const target = id => FEAT_TARGET[id] ?? "both";
  for (const id of ["curandeiro", "mestre-do-tipo", "pequeno-grande", "sortudo"]) assert.equal(target(id), "trainer", id);
  for (const id of ["alerta", "adepto-de-terreno", "sentinela", "incansavel", "move-extra"]) assert.equal(target(id), "pokemon", id);
  for (const id of ["acrobata", "mente-afiada", "disputador", "explorador-de-cavernas", "aumento-de-ca"]) assert.equal(target(id), "both", id);
  assert.equal(Object.values(FEAT_TARGET).filter(v => v === "trainer").length, 4);
  assert.equal(Object.values(FEAT_TARGET).filter(v => v === "pokemon").length, 14);
});
