import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/rules/index.mjs";

test("efetividade de tipos", () => {
  assert.equal(R.effectiveness("ice", ["dragon", "flying"]), 4);
  assert.equal(R.effectiveness("grass", ["dragon", "flying"]), 0.25);
  assert.equal(R.effectiveness("normal", ["ghost"]), 0);
  assert.equal(R.effectiveness("electric", ["ground", "flying"]), 0);
  assert.equal(R.effectiveness("fire", ["water"]), 0.5);
  assert.equal(R.effectiveness("fire", ["grass", "grass"]), 2);
  assert.equal(R.effectiveness("fairy", ["dragon"]), 2);
  const p = R.defensiveProfile(["ghost"]);
  assert.deepEqual(p.immune.sort(), ["fighting", "normal"]);
});

test("efetividade aplicada depois dos modificadores (exemplo do livro)", () => {
  const r = R.resolveDamage({ total: 25, flatReduction: 5, effectiveness: 0.5 });
  assert.equal(r.damage, 10);
});

test("faixas de dano por nível", () => {
  const tiers = { 1: "1d4", 5: "1d6", 10: "1d8", 17: "1d10" };
  assert.equal(R.tierDice(tiers, 1), "1d4");
  assert.equal(R.tierDice(tiers, 9), "1d6");
  assert.equal(R.tierDice(tiers, 17), "1d10");
});

test("amplificação: exemplos do livro (4d8 e 1d8)", () => {
  const d = { count: 4, faces: 8 };
  assert.deepEqual(R.amplify(d, 1), { count: 4, faces: 8, flat: 0, keepHighest: true });
  assert.equal(R.amplify(d, 2).count, 6);
  assert.deepEqual(R.amplify(d, 3), { count: 6, faces: 8, flat: 0, keepHighest: true });
  assert.equal(R.amplify(d, 4).count, 9);
  assert.equal(R.amplify(d, 5).keepHighest, true);
  const one = { count: 1, faces: 8 };
  assert.equal(R.amplify(one, 2).flat, 2);
  assert.equal(R.amplify(one, 4).flat, 4);
  assert.equal(R.amplify(one, 4).count, 1);
  // 0,5 ponto: metade da Prof, mínimo 1
  assert.equal(R.amplify(d, 0.5, 2).flat, 1);
  assert.equal(R.amplify(d, 0.5, 5).flat, 2);
  assert.equal(R.amplify(d, 1.5, 4).flat, 2);
});

test("redução: ímpar rola 2× e fica com o menor; cada 2 pontos corta pela metade", () => {
  assert.deepEqual(R.reductionPlan(3), { keepLowest: true, halvings: 1 });
  const halve = n => R.resolveDamage({ total: 40, halvings: n }).damage;
  assert.equal(halve(1), 20);
  assert.equal(halve(2), 10);
  assert.equal(halve(3), 5);
});

test("fórmula de dano com STAB, crítico e amplificação contra redução", () => {
  assert.equal(R.damageFormula(R.buildDamage({ dice: "2d6", mod: 3 })), "2d6 + 3");
  assert.equal(R.damageFormula(R.buildDamage({ dice: "2d6", mod: 3, stab: true })), "{2d6, 2d6}kh + 3");
  assert.equal(R.damageFormula(R.buildDamage({ dice: "2d6", mod: 3, crit: true })), "4d6 + 3");
  // 4d8 com 2 amp e 2 red → 6d8, dano final pela metade
  const b = R.buildDamage({ dice: "4d8", ampPoints: 2, redPoints: 2 });
  assert.equal(R.damageFormula(b), "6d8");
  assert.equal(b.halvings, 1);
  // STAB + 1 ponto = 2 pontos → +1 dado a cada 2
  assert.equal(R.damageFormula(R.buildDamage({ dice: "4d8", stab: true, ampPoints: 1 })), "6d8");
});

test("queimadura e estágios na resolução", () => {
  const r = R.resolveDamage({ total: 20, attackerStageBonus: 4, burnedMelee: true, defenderStageBonus: 2, effectiveness: 2 });
  assert.equal(r.damage, 20); // (20+4)/2 = 12, −2 = 10, ×2 = 20
});

test("Z-Move pelo dano máximo do Move base", () => {
  assert.equal(R.zMoveDice(R.maxOf("2d10") + 5), "5d10");
  assert.equal(R.zMoveDice(32), "6d10");
  assert.equal(R.zMoveDice(59), "9d10");
  assert.equal(R.zMoveDice(65), "8d12");
  assert.equal(R.zMoveDice(80), "10d10");
});

test("estágios", () => {
  assert.equal(R.addStage("atk", 5, 3), 6);
  assert.equal(R.addStage("atk", 2, -3), -1);
  assert.equal(R.addStage("crit", 0, -2), 0);
  assert.equal(R.attackerDamageBonus({ atk: 2 }, { melee: true, prof: 3 }), 6);
  assert.equal(R.attackerDamageBonus({ spa: -2 }, { melee: false, prof: 3, crit: true }), 0);
  assert.equal(R.defenderDamageReduction({ def: 2 }, { melee: true, prof: 2, crit: true }), 0);
  assert.equal(R.defenderDamageReduction({ spd: -1 }, { melee: false, prof: 2 }), -2);
  assert.deepEqual(R.speedModifiers({ spe: 2 }, 3), { meters: 3, initiative: 6 });
  assert.equal(R.critRange({ crit: 1 }), 17);
  assert.equal(R.saveFumbleRange({ crit: 2 }), 7);
  const s = R.applyStageChanges({}, [{ stat: "atk", delta: 2 }, { stat: "eva", delta: -1 }]);
  assert.equal(s.atk, 2);
  assert.equal(s.eva, -1);
});

test("captura: exemplo do Pikachu", () => {
  assert.equal(R.captureDC({ sr: 0.5, level: 3, hp: 15 }), 14);
  assert.equal(R.captureBonus({ prof: 3, ballBonus: 5 }), 11);
  assert.ok(R.captureHasAdvantage(["poisoned"]));
  assert.equal(R.ballBonusFromText("+10 para Rolagens de Captura."), 10);
  assert.equal(R.captureXP(99), 19);
});

test("imunidade de status por tipo", () => {
  assert.ok(R.isImmuneToStatus("burned", ["fire"]));
  assert.ok(R.isImmuneToStatus("poisoned", ["steel", "flying"]));
  assert.ok(!R.isImmuneToStatus("paralyzed", ["water"]));
});

test("Max Move pelo dano máximo do Move base", () => {
  assert.equal(R.maxMoveDice(12, "fire"), "4d12");
  assert.equal(R.maxMoveDice(40, "fire"), "8d8");
  assert.equal(R.maxMoveDice(80, "water"), "6d12");
  assert.equal(R.maxMoveDice(12, "fighting"), "3d12");
  assert.equal(R.maxMoveDice(33, "poison"), "5d8");
  assert.equal(R.maxMoveSplashDC(3), 18);
});

test("clima", () => {
  assert.equal(R.weatherFromRoll("springSummer", 1), "sunCalm");
  assert.equal(R.weatherFromRoll("springSummer", 66), "cloudyWindy");
  assert.equal(R.weatherFromRoll("springSummer", 100), "storm");
  assert.equal(R.weatherFromRoll("autumnWinter", 85), "lightSnow");
  assert.ok(R.weatherBoosts("sunWindy", "dragon"));
  assert.ok(!R.weatherBoosts("foggy", "fire"));
  assert.ok(R.weatherRangedDisadvantage("hail"));
});
