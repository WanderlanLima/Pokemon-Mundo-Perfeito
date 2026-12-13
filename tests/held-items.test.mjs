import { test } from "node:test";
import assert from "node:assert/strict";
import * as H from "../src/rules/held-items.mjs";
import { buildDamage, damageFormula } from "../src/rules/damage.mjs";

const keys = (...k) => new Set(k);

test("itemKey segue os identificadores dos compêndios", () => {
  assert.equal(H.itemKey("Choice Band"), "choice-band");
  assert.equal(H.itemKey("King's Rock"), "king-s-rock");
  assert.equal(H.itemKey("Máscara Nascente"), "mascara-nascente");
});

test("itens de tipo e Choice Band/Specs como Pontos de Amplificação", () => {
  assert.equal(H.attackerModifiers(keys("charcoal"), { moveType: "fire", melee: true }).ampPoints, 1);
  assert.equal(H.attackerModifiers(keys("charcoal"), { moveType: "water", melee: true }).ampPoints, 0);
  assert.equal(H.attackerModifiers(keys("choice-band"), { moveType: "normal", melee: true }).ampPoints, 2);
  assert.equal(H.attackerModifiers(keys("choice-band"), { moveType: "normal", ranged: true }).ampPoints, 0);
  assert.equal(H.attackerModifiers(keys("choice-specs"), { moveType: "normal", ranged: true }).ampPoints, 2);
  // nada para Moves sem dano
  assert.equal(H.attackerModifiers(keys("charcoal"), { moveType: "fire", melee: true, damaging: false }).ampPoints, 0);
});

test("bônus fixos: Muscle Band, Wise Glasses, Punching Glove, Light Ball, Thick Club", () => {
  assert.equal(H.attackerModifiers(keys("muscle-band"), { melee: true, prof: 3 }).flat, 1);
  assert.equal(H.attackerModifiers(keys("wise-glasses"), { ranged: true, prof: 6 }).flat, 3);
  assert.equal(H.attackerModifiers(keys("punching-glove"), { melee: true, moveName: "Fire Punch", prof: 4 }).flat, 4);
  assert.equal(H.attackerModifiers(keys("punching-glove"), { melee: true, moveName: "Meteor Mash", prof: 4 }).flat, 4);
  assert.equal(H.attackerModifiers(keys("punching-glove"), { melee: true, moveName: "Tackle", prof: 4 }).flat, 0);
  assert.equal(H.attackerModifiers(keys("light-ball"), { ranged: true, species: "pikachu", prof: 3 }).flat, 6);
  assert.equal(H.attackerModifiers(keys("light-ball"), { ranged: true, species: "raichu", prof: 3 }).flat, 0);
  assert.equal(H.attackerModifiers(keys("thick-club"), { melee: true, species: "marowak-de-alola", prof: 2 }).flat, 4);
});

test("precisão, crítico, atordoar e Gem", () => {
  const m = H.attackerModifiers(keys("wide-lens", "scope-lens", "king-s-rock", "fire-gem"), { moveType: "fire", melee: true });
  assert.equal(m.attackBonus, 1);
  assert.equal(m.dcBonus, 1);
  assert.equal(m.critBonus, 3);
  assert.equal(m.stunOnNatural, 19);
  assert.equal(m.gem, "fire-gem");
  assert.equal(H.attackerModifiers(keys("fire-gem"), { moveType: "water" }).gem, null);
});

test("defesa: Assault Vest, Eviolite, Air Balloon, Safety Goggles, Metal Powder", () => {
  assert.equal(H.defenderModifiers(keys("assault-vest"), { ranged: true, prof: 3 }).flatReduction, 3);
  assert.equal(H.defenderModifiers(keys("assault-vest"), { melee: true, prof: 3 }).flatReduction, 0);
  assert.equal(H.defenderModifiers(keys("eviolite"), { melee: true, prof: 2, evolvable: true }).flatReduction, 2);
  assert.equal(H.defenderModifiers(keys("eviolite"), { melee: true, prof: 2, evolvable: false }).flatReduction, 0);
  assert.equal(H.defenderModifiers(keys("air-balloon"), { moveType: "ground" }).immune, true);
  assert.equal(H.defenderModifiers(keys("safety-goggles"), { moveName: "Sleep Powder" }).immune, true);
  assert.equal(H.defenderModifiers(keys("metal-powder"), { melee: true, species: "ditto" }).halvings, 1);
});

test("gatilhos ao ser atingido", () => {
  assert.deepEqual(H.onHitTriggers(keys("weakness-policy"), { mult: 2, damage: 5 }).map(t => t.key), ["weakness-policy"]);
  assert.deepEqual(H.onHitTriggers(keys("weakness-policy"), { mult: 1, damage: 5 }), []);
  assert.deepEqual(H.onHitTriggers(keys("absorb-bulb"), { moveType: "water", damage: 1 })[0].stages, { spa: 1 });
  assert.deepEqual(H.onHitTriggers(keys("cell-battery"), { moveType: "electric", damage: 0 }), []);
});

test("ficha: Bright Powder, Choice Scarf, Iron Ball", () => {
  assert.deepEqual(H.sheetModifiers(keys("bright-powder")), { ac: 1, saves: 1, init: 0, speedMeters: 0, speedMult: 1 });
  assert.deepEqual(H.sheetModifiers(keys("choice-scarf"), { prof: 3 }), { ac: 0, saves: 0, init: 3, speedMeters: 1.5, speedMult: 1 });
  assert.deepEqual(H.sheetModifiers(keys("iron-ball"), { prof: 3 }), { ac: 0, saves: 0, init: -6, speedMeters: 0, speedMult: 0.5 });
});

test("fim do turno: Leftovers, Black Sludge, Orbs", () => {
  assert.deepEqual(H.endOfTurnEffects(keys("leftovers"), { prof: 3 }), [{ key: "leftovers", heal: 3 }]);
  assert.deepEqual(H.endOfTurnEffects(keys("black-sludge"), { types: ["poison"], prof: 3 }), [{ key: "black-sludge", heal: 3 }]);
  assert.deepEqual(H.endOfTurnEffects(keys("black-sludge"), { types: ["water"], level: 7 }), [{ key: "black-sludge", damage: 4 }]);
  assert.deepEqual(H.endOfTurnEffects(keys("toxic-orb")), [{ key: "toxic-orb", condition: "badlyPoisoned" }]);
});

test("Life Orb, Shell Bell, Focus Sash e Focus Band", () => {
  assert.equal(H.lifeOrbRecoil(3), 2);
  assert.equal(H.lifeOrbRecoil(9), 4);
  assert.equal(H.shellBellHeal(9), 5);
  // Focus Sash: PV cheios e dano > metade → metade; se ainda desmaiaria, fica com 1
  assert.deepEqual(H.survivalItems(keys("focus-sash"), { amount: 30, hp: 20, max: 20 }), { amount: 15, used: "focus-sash" });
  assert.deepEqual(H.survivalItems(keys("focus-sash"), { amount: 50, hp: 20, max: 20 }), { amount: 19, used: "focus-sash" });
  assert.deepEqual(H.survivalItems(keys("focus-sash"), { amount: 8, hp: 20, max: 20 }), { amount: 8, used: null });
  assert.deepEqual(H.survivalItems(keys("focus-band"), { amount: 30, hp: 10, max: 20, bandRoll: 19 }), { amount: 9, used: "focus-band" });
  assert.deepEqual(H.survivalItems(keys("focus-band"), { amount: 30, hp: 10, max: 20, bandRoll: 18 }), { amount: 30, used: null });
});

test("Life Orb no dano: +1 dado a cada 3, o resto rola 2×", () => {
  assert.equal(damageFormula(buildDamage({ dice: "3d6", lifeOrb: true })), "4d6");
  assert.equal(damageFormula(buildDamage({ dice: "4d6", lifeOrb: true })), "4d6 + {1d6, 1d6}kh");
  assert.equal(damageFormula(buildDamage({ dice: "2d6", lifeOrb: true })), "{2d6, 2d6}kh");
  // acumulado com STAB: conta 1 ponto (STAB 1 + Life Orb 1 = +1 dado a cada 2)
  assert.equal(damageFormula(buildDamage({ dice: "2d6", lifeOrb: true, stab: true })), "3d6");
  assert.equal(damageFormula(buildDamage({ dice: "2d8", doubleDice: true })), "4d8");
});

test("Lucky Egg e Lucky Punch/Stick", () => {
  assert.equal(H.luckyEggXP(keys("lucky-egg"), 100), 120);
  assert.equal(H.luckyEggXP(keys(), 100), 100);
  assert.deepEqual(H.battleStartStages(keys("stick"), "farfetch-d"), { key: "stick", stages: { crit: 2 } });
  assert.equal(H.battleStartStages(keys("stick"), "pidgey"), null);
});
