import { test } from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/rules/abilities.mjs";
import { buildDamage, damageFormula } from "../src/rules/damage.mjs";

const K = (...k) => new Set(k);

test("moveTags reconhece as listas do livro", () => {
  assert.ok(A.moveTags("Hyper Voice").sound);
  assert.ok(A.moveTags("Icy Wind").wind);
  assert.ok(A.moveTags("Crunch").bite);
  assert.ok(A.moveTags("X-Scissor").slicing);
  assert.ok(A.moveTags("Shadow Ball").ballistic && A.moveTags("Aura Sphere").ballistic);
  assert.ok(A.moveTags("Mach Punch").punch && A.moveTags("Meteor Mash").punch);
  assert.ok(!A.moveTags("Sucker Punch").punch);
  assert.ok(A.moveTags("Dark Pulse").pulse && A.moveTags("Aura Sphere").pulse);
  assert.ok(A.moveTags("Sleep Powder").powder && A.moveTags("Spore").powder);
});

test("tipo efetivo: -ate, Normalize e Liquid Voice", () => {
  assert.deepEqual(A.effectiveMoveType(K("pixilate"), { moveType: "normal", moveName: "Hyper Voice" }), { type: "fairy", ampPoints: 1, source: "pixilate" });
  assert.equal(A.effectiveMoveType(K("pixilate"), { moveType: "normal", moveName: "Growl", damaging: false }).type, "normal");
  assert.deepEqual(A.effectiveMoveType(K("normalize"), { moveType: "fire", moveName: "Ember" }), { type: "normal", ampPoints: 1, source: "normalize" });
  assert.equal(A.effectiveMoveType(K("normalize"), { moveType: "fire", moveName: "Weather Ball" }).type, "fire");
  assert.equal(A.effectiveMoveType(K("liquid-voice"), { moveType: "normal", moveName: "Hyper Voice" }).type, "water");
});

test("Passivas de quem ataca", () => {
  const base = { moveType: "fire", melee: false, damaging: true, hp: 9, hpMax: 30, prof: 4 };
  assert.equal(A.attackerAbilityMods(K("blaze"), base).ampPoints, 2);
  assert.equal(A.attackerAbilityMods(K("blaze"), { ...base, hp: 10, hpMax: 30 }).ampPoints, 0); // exatamente 1/3 não é "abaixo"
  // Adaptability troca o STAB; com Tera do mesmo tipo vira +1 dado.
  const ad = A.attackerAbilityMods(K("adaptability"), { ...base, stab: true, teraBoost: true });
  assert.equal(ad.stab, false); assert.equal(ad.teraBoost, false); assert.equal(ad.ampPoints, 2); assert.equal(ad.extraDice, 1);
  assert.equal(A.attackerAbilityMods(K("adaptability"), { ...base, stab: false }).ampPoints, 0);
  // Technician pelo dano máximo no nível 17.
  assert.equal(A.attackerAbilityMods(K("technician"), { ...base, diceAt17: "5d6" }).ampPoints, 2);
  assert.equal(A.attackerAbilityMods(K("technician"), { ...base, diceAt17: "4d8" }).ampPoints, 0);
  // Corpo a corpo.
  const m = { ...base, moveType: "normal", melee: true };
  assert.deepEqual([A.attackerAbilityMods(K("hustle"), m).ampPoints, A.attackerAbilityMods(K("hustle"), m).attackBonus], [2, -2]);
  assert.equal(A.attackerAbilityMods(K("huge-power"), m).flat, 8);
  assert.equal(A.attackerAbilityMods(K("huge-power"), base).flat, 0);
  const guts = A.attackerAbilityMods(K("guts"), { ...m, statuses: ["burned"] });
  assert.equal(guts.ampPoints, 2); assert.ok(guts.noBurnPenalty);
  // Fire Mane: +metade dos dados; com 1 dado, rola 2×.
  assert.equal(A.attackerAbilityMods(K("fire-mane"), { ...base, dice: "4d6" }).extraDice, 2);
  assert.equal(A.attackerAbilityMods(K("fire-mane"), { ...base, dice: "1d10" }).ampPoints, 1);
  // Crítico e acerto.
  assert.equal(A.attackerAbilityMods(K("super-luck"), base).critBonus, 3);
  assert.equal(A.attackerAbilityMods(K("sniper"), base).critMult, 3);
  assert.deepEqual([A.attackerAbilityMods(K("compound-eyes"), base).attackBonus, A.attackerAbilityMods(K("compound-eyes"), base).dcBonus], [2, 2]);
  // Defeatist e Supreme Overlord.
  assert.equal(A.attackerAbilityMods(K("defeatist"), { ...base, hp: 15, hpMax: 30 }).halvings, 1);
  assert.equal(A.attackerAbilityMods(K("supreme-overlord"), { ...base, faintedAllies: 7 }).flat, 10);
  // Carga elétrica dobra os dados e é gasta.
  const ch = A.attackerAbilityMods(K("electromorphosis"), { ...base, moveType: "electric", flags: { charged: true } });
  assert.ok(ch.doubleDice && ch.consumeCharge);
  // Sheer Force só com efeito adicional.
  assert.equal(A.attackerAbilityMods(K("sheer-force"), { ...base, hasSecondary: true }).ampPoints, 1);
  assert.equal(A.attackerAbilityMods(K("sheer-force"), base).ampPoints, 0);
});

test("Sniper triplica os dados no crítico", () => {
  assert.equal(damageFormula(buildDamage({ dice: "2d6", crit: true, critMult: 3 })), "6d6");
  assert.equal(damageFormula(buildDamage({ dice: "2d6", crit: true })), "4d6");
  // 2 Pontos = "+1 dado a cada 2 dados; sobra 1 dado → +¼ do dado".
  assert.equal(damageFormula(buildDamage({ dice: "3d6", ampPoints: 2 })), "4d6 + 2");
});

test("efetividade com Passivas", () => {
  const e = (t, d, o) => A.abilityEffectiveness(t, d, o).mult;
  assert.equal(e("normal", ["ghost"], {}), 0);
  assert.equal(e("normal", ["ghost"], { attackerKeys: K("scrappy") }), 1);
  assert.equal(e("fire", ["water"], { attackerKeys: K("tinted-lens") }), 1);
  assert.equal(e("fire", ["grass", "water"], { attackerKeys: K("tinted-lens") }), 2);
  assert.equal(e("ice", ["dragon", "flying"], { defenderKeys: K("filter") }), 3);
  assert.equal(e("fire", ["grass"], { defenderKeys: K("solid-rock") }), 1.5);
  assert.equal(e("normal", ["bug", "ghost"], { defenderKeys: K("wonder-guard") }), 0);
  assert.equal(e("fire", ["bug", "ghost"], { defenderKeys: K("wonder-guard") }), 2);
  assert.equal(e("fire", ["grass"], { defenderKeys: K("tera-shell"), defenderFullHP: true }), 0.5);
  assert.equal(e("fire", ["grass"], { defenderKeys: K("tera-shell"), defenderFullHP: false }), 2);
});

test("Passivas de quem recebe", () => {
  const d = (k, o) => A.defenderAbilityMods(K(k), { damaging: true, level: 9, ...o });
  assert.ok(d("levitate", { moveType: "ground" }).immune);
  assert.ok(A.defenderAbilityMods(K("levitate"), { moveType: "ground", damaging: false }).immune); // inclui status
  assert.ok(!A.defenderAbilityMods(K("eelevate"), { moveType: "ground", damaging: false }).immune);
  assert.deepEqual(d("volt-absorb", { moveType: "electric" }).absorb, { key: "volt-absorb", heal: 9 });
  assert.deepEqual(d("water-absorb", { moveType: "water", level: 1 }).absorb.heal, 2);
  assert.deepEqual(d("sap-sipper", { moveType: "grass" }).absorb.stages, { atk: 1 });
  assert.equal(d("flash-fire", { moveType: "fire" }).absorb.flag, "flashFire");
  assert.ok(d("soundproof", { moveType: "normal", moveName: "Hyper Voice" }).immune);
  assert.ok(d("bulletproof", { moveType: "ghost", moveName: "Shadow Ball" }).immune);
  assert.ok(d("telepathy", { moveType: "fire", ally: true }).immune);
  assert.ok(!d("telepathy", { moveType: "fire", ally: false }).immune);
  assert.ok(A.defenderAbilityMods(K("good-as-gold"), { moveType: "normal", damaging: false }).immune);
  assert.equal(d("thick-fat", { moveType: "ice" }).halvings, 1);
  assert.equal(d("fur-coat", { moveType: "normal", melee: true }).halvings, 1);
  assert.equal(d("aura-guard", { moveType: "normal", melee: true, attackerKeys: K("long-reach") }).halvings, 0);
  assert.equal(d("fluffy", { moveType: "fire", melee: true }).halvings, 0);
  assert.equal(d("fluffy", { moveType: "fire", melee: false }).multFactor, 2);
  assert.equal(d("marvel-scale", { moveType: "normal", melee: true, nonVolatile: true, prof: 3 }).flatReduction, 6);
  assert.equal(d("dry-skin", { moveType: "fire" }).ampPoints, 1);
  assert.ok(d("shell-armor", { moveType: "normal", crit: true }).noCrit);
  // Mold Breaker ignora, exceto as que o livro diz que não.
  assert.deepEqual([...A.effectiveDefenderKeys(K("levitate", "prism-armor"), K("mold-breaker"))], ["prism-armor"]);
});

test("dano ao aplicar: Disguise, Multiscale, Sturdy", () => {
  assert.deepEqual(A.incomingDamage(K("disguise"), { amount: 30, hp: 20, max: 20 }), { amount: 0, used: "disguise", breakDisguise: true });
  assert.equal(A.incomingDamage(K("disguise"), { amount: 30, hp: 20, max: 20, disguiseBroken: true }).amount, 30);
  assert.equal(A.incomingDamage(K("multiscale"), { amount: 9, hp: 20, max: 20 }).amount, 4);
  assert.equal(A.incomingDamage(K("multiscale"), { amount: 9, hp: 19, max: 20 }).amount, 9);
  assert.equal(A.incomingDamage(K("sturdy"), { amount: 15, hp: 20, max: 20 }).amount, 7);
  assert.equal(A.incomingDamage(K("sturdy"), { amount: 60, hp: 20, max: 20 }).amount, 19);
  assert.equal(A.incomingDamage(K("sturdy"), { amount: 10, hp: 20, max: 20 }).used, null);
});

test("imunidade a status pelas Passivas", () => {
  const m = A.abilityStatusImmunities(K("immunity", "own-tempo"));
  assert.equal(m.get("poisoned"), "immunity"); assert.equal(m.get("confused"), "own-tempo"); assert.ok(!m.has("burned"));
  assert.ok(A.abilityStatusImmunities(K("leaf-guard"), { weather: "sunCalm" }).has("burned"));
  assert.ok(!A.abilityStatusImmunities(K("leaf-guard"), { weather: "drizzle" }).has("burned"));
  assert.ok(A.abilityStatusImmunities(K("shields-down"), { hp: 10, max: 20 }).has("asleep"));
  assert.ok(!A.abilityStatusImmunities(K("shields-down"), { hp: 9, max: 20 }).has("asleep"));
  assert.ok(A.CURE_AT_END_OF_TURN.has("limber") && !A.CURE_AT_END_OF_TURN.has("purifying-salt"));
});

test("reações ao corpo a corpo", () => {
  const r = (k, o) => A.contactReactions(K(...k), { melee: true, level: 7, ...o });
  assert.deepEqual(r(["static"]), [{ key: "static", kind: "status", min: 15, status: "paralyzed" }]);
  assert.deepEqual(r(["rough-skin"])[0], { key: "rough-skin", kind: "damage", amount: 4 });
  assert.deepEqual(r(["static"], { attackerKeys: K("long-reach") }), []);
  assert.deepEqual(r(["static"], { melee: false }), []);
  assert.equal(r(["effect-spore"], { attackerTypes: ["grass"] }).length, 0);
  assert.equal(r(["cute-charm"], { attackerGender: "male", targetGender: "female" }).length, 1);
  assert.equal(r(["cute-charm"], { attackerGender: "male", targetGender: "male" }).length, 0);
  assert.deepEqual(r(["aftermath"], { fainted: true })[0], { key: "aftermath", kind: "damage", amount: 7 });
  assert.equal(r(["aftermath"], { fainted: true, damp: true }).length, 0);
  assert.equal(r(["innards-out"], { melee: false, fainted: true, hpBefore: 12 })[0].amount, 12);
  // Quem ataca.
  assert.equal(A.attackerOnHit(K("poison-touch"), { melee: true })[0].min, 15);
  assert.equal(A.attackerOnHit(K("stench"), { melee: true, natural: 19 })[0].status, "stunned");
  assert.equal(A.attackerOnHit(K("stench"), { melee: true, natural: 19, heldStun: true }).length, 0);
  assert.equal(A.attackerOnHit(K("toxic-chain"), { viaSave: true, saveNatural: 6 })[0].status, "badlyPoisoned");
  assert.equal(A.attackerOnHit(K("toxic-chain"), { viaSave: true, saveNatural: 7 }).length, 0);
});

test("ataque por alvo e dano por par", () => {
  assert.ok(A.attackPairMods(K("no-guard"), K()).autoHit);
  assert.ok(A.attackPairMods(K(), K("no-guard")).autoHit);
  assert.ok(A.attackPairMods(K("merciless"), K(), { targetStatuses: ["poisoned"] }).crit);
  assert.equal(A.attackPairMods(K(), K("unaware"), { attackerAccuracy: 2 }).bonus, -2);
  assert.equal(A.attackPairMods(K("unaware"), K(), { targetEvasion: 3 }).ac, -3);
  assert.equal(A.attackPairMods(K(), K("wonder-skin"), { statusMove: true }).ac, 5);
  assert.equal(A.damagePairMods(K("neuroforce"), { mult: 2 }).ampPoints, 1);
  assert.equal(A.damagePairMods(K("rivalry"), { attackerGender: "male", targetGender: "female" }).redPoints, 1);
  assert.equal(A.damagePairMods(K("rivalry"), { attackerGender: "male", targetGender: "" }).sources.length, 0);
});

test("auras de quem está em campo", () => {
  const n = (keys, distance, ally = true, self = false) => ({ keys: K(...keys), distance, ally, self });
  assert.equal(A.auraAttackMods([n(["battery"], 6)], { moveType: "fire", melee: false }).ampPoints, 1);
  assert.equal(A.auraAttackMods([n(["battery"], 7.5)], { moveType: "fire", melee: false }).ampPoints, 0);
  assert.equal(A.auraAttackMods([n(["battery"], 0, true, true)], { moveType: "fire", melee: false }).ampPoints, 0);
  assert.equal(A.auraAttackMods([n(["steely-spirit"], 0, true, true), n(["steely-spirit"], 12)], { moveType: "steel" }).ampPoints, 4);
  assert.equal(A.auraAttackMods([n(["dark-aura"], 25, false)], { moveType: "dark" }).ampPoints, 1);
  const broken = A.auraAttackMods([n(["dark-aura"], 25, false), n(["aura-break"], 50)], { moveType: "dark" });
  assert.deepEqual([broken.ampPoints, broken.redPoints], [0, 1]);
  assert.equal(A.auraAttackMods([n(["tablets-of-ruin"], 10, false)], { moveType: "normal", melee: true }).redPoints, 1);
  assert.ok(A.auraAttackMods([n(["plus"], 9)], { melee: false }).plusMinusPartner);
  assert.equal(A.plusMinus(K("minus"), true, { melee: false }), 2);
  assert.equal(A.auraTargetMods([n(["beads-of-ruin"], 12, false)], { melee: false }).ampPoints, 1);
  assert.equal(A.auraTargetMods([n(["beads-of-ruin"], 12, false)], { melee: false, targetKeys: K("beads-of-ruin") }).ampPoints, 0);
  assert.equal(A.auraTargetMods([n(["friend-guard"], 3)], {}).redPoints, 1);
});

test("Sheer Force: o que conta como efeito adicional", () => {
  assert.ok(A.hasSecondaryEffect({ conditions: [{ status: "burned" }] }, "Ember"));
  assert.ok(A.hasSecondaryEffect({ stages: [{ target: "target", stat: "spd", value: -1 }] }, "Bug Buzz"));
  assert.ok(!A.hasSecondaryEffect({ stages: [{ target: "self", stat: "spa", value: -2 }] }, "Overheat"));
  assert.ok(!A.hasSecondaryEffect({ conditions: [{ status: "burned" }] }, "Flare Blitz"));
});
