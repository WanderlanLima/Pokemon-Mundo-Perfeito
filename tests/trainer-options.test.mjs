import { test } from "node:test";
import assert from "node:assert/strict";
import {
  specDie, reductionDie, floorNatural, matchesRoll, situationalOptions, typeMasterEffects, littleBigEffects,
  nextEvolutionLevel, healerFormula, metalProtectionFormula, elementReductionFormula, swapD20, analysisDC
} from "../src/rules/trainer-options.mjs";
import { buildDamage } from "../src/rules/damage.mjs";

test("1d4 da Especialização por rank", () => {
  assert.deepEqual(specDie(1), { die: "1d4", advantageOnce: false, floor10: false });
  assert.deepEqual(specDie(2), { die: "1d4", advantageOnce: true, floor10: false });
  assert.deepEqual(specDie(3), { die: "1d4", advantageOnce: true, floor10: true });
  assert.equal(floorNatural(1), 1);
  assert.equal(floorNatural(2), 10);
  assert.equal(floorNatural(9), 10);
  assert.equal(floorNatural(10), 10);
  assert.equal(floorNatural(17), 17);
});

test("dado de redução 1d4 → 1d6 → 1d10 e fórmulas", () => {
  assert.deepEqual([1, 2, 3].map(reductionDie), ["1d4", "1d6", "1d10"]);
  assert.equal(elementReductionFormula(2, 3), "1d6 + 3");
  assert.equal(metalProtectionFormula(1, 3), "1d4 + 1");
  assert.equal(healerFormula(5), "1d6 + 4 + 5");
  assert.equal(analysisDC(7), 17);
  assert.equal(swapD20(15, 8, 17), 24);
});

test("em que rolagem cada opção vale", () => {
  assert.equal(matchesRoll({ skills: ["ath"] }, { kind: "skill", key: "ath", ability: "str" }), true);
  assert.equal(matchesRoll({ skills: ["ath"] }, { kind: "save", key: "str" }), false);
  assert.equal(matchesRoll({ abilities: ["cha"] }, { kind: "skill", key: "per", ability: "cha" }), true);
  assert.equal(matchesRoll({ abilities: ["cha"] }, { kind: "ability", key: "cha" }), true);
  assert.equal(matchesRoll({ saves: "any" }, { kind: "save", key: "dex" }), true);
  assert.equal(matchesRoll({ saves: ["wis"] }, { kind: "save", key: "dex" }), false);
  assert.equal(matchesRoll({ any: true }, { kind: "save", key: "dex" }), false);
});

test("opções situacionais do Treinador", () => {
  const items = [
    { type: "specialization", identifier: "alpinista", rank: 2 },
    { type: "region", identifier: "hoenn", environment: "forest" },
    { type: "feature", identifier: "pessoa-de-muitos-talentos", uses: 0 },
    { type: "feat", identifier: "ator" }
  ];
  const ath = situationalOptions(items, { kind: "skill", key: "ath", ability: "str" });
  assert.deepEqual(ath.map(o => o.id), ["alpinista"]);
  assert.equal(ath[0].advantageOnce, true);
  assert.equal(ath[0].floor10, false);
  // Hoenn: só a vantagem geral do ambiente (a de escalada é da Montanha).
  assert.deepEqual(situationalOptions(items, { kind: "save", key: "con" }).map(o => o.id), ["hoenn"]);
  // Unova sem usos não aparece; Ator vale em Enganação.
  assert.deepEqual(situationalOptions(items, { kind: "skill", key: "dec", ability: "cha" }).map(o => o.id), ["ator"]);
  // Vantagem do rank 2 já gasta.
  const used = situationalOptions([{ type: "specialization", identifier: "alpinista", rank: 3, advUsed: true }], { kind: "skill", key: "acr", ability: "dex" });
  assert.equal(used[0].advantageOnce, false);
  assert.equal(used[0].floor10, true);
});

test("Mestre do Tipo", () => {
  assert.equal(typeMasterEffects("fire", ["water"]), null);
  assert.equal(typeMasterEffects("", ["fire"]), null);
  assert.deepEqual(typeMasterEffects("fire", ["fire", "flying"]), { type: "fire", attack: 2, damage: 2, stabDamage: 2, skillDie: "1d4", extraDie: true });
});

test("Pequeno Grande", () => {
  // Bulbasaur nível 6 (próxima evolução no 6), dois estágios até Venusaur.
  const b = littleBigEffects({ stage: 1, stages: 3, level: 6, nextEvoLevel: 6, prof: 3 });
  assert.deepEqual(b, { stagesLeft: 2, attack: 1, dc: 1, damage: 2, hp: 12, ac: 2, finalFormMoves: true });
  // Ainda não alcançou o nível da evolução.
  assert.equal(littleBigEffects({ stage: 1, stages: 3, level: 5, nextEvoLevel: 6 }), null);
  // Um estágio até a forma final.
  assert.equal(littleBigEffects({ stage: 2, stages: 3, level: 11, nextEvoLevel: 11, prof: 4 }).hp, 11);
  // Forma final: nada.
  assert.equal(littleBigEffects({ stage: 3, stages: 3, level: 20 }), null);
  // Evolução sem requisito de nível (Eevee): vale já.
  assert.equal(littleBigEffects({ stage: 1, stages: 2, level: 1, nextEvoLevel: 0 }).ac, 1);
  assert.equal(nextEvolutionLevel([{ level: 6 }, { level: null }, { level: 4 }]), 4);
  assert.equal(nextEvolutionLevel([{ level: null }]), 0);
});

test("dado extra de dano antes do crítico", () => {
  assert.equal(buildDamage({ dice: "2d6", extraDice: 1 }).count, 3);
  assert.equal(buildDamage({ dice: "2d6", extraDice: 1, crit: true }).count, 6);
});
