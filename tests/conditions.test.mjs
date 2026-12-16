import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/rules/index.mjs";

test("aplicar status: imunidade, não-volátil único, carência, sonolento → dormindo", () => {
  assert.equal(R.canApplyStatus("burned", { types: ["fire"] }).reason, "typeImmune");
  assert.equal(R.canApplyStatus("paralyzed", { current: ["burned"] }).reason, "nonVolatile");
  assert.ok(R.canApplyStatus("confused", { current: ["burned"] }).ok);
  assert.equal(R.canApplyStatus("burned", { grace: ["burned"] }).reason, "grace");
  assert.equal(R.canApplyStatus("drowsy", { current: ["drowsy"] }).becomes, "asleep");
  assert.equal(R.canApplyStatus("charmed", { gender: "genderless" }).reason, "genderless");
  assert.ok(R.canApplyStatus("charmed", { gender: "male" }).ok);
});

test("dano de queimadura e veneno", () => {
  assert.equal(R.burnDamage(3), 3);
  assert.equal(R.poisonDamage(1), 2);
  assert.equal(R.poisonDamage(5), 3);
  assert.equal(R.poisonDamage(10), 5);
  assert.equal(R.badPoisonDamage(2, 3), 6);
});

test("congelado: 6 no 1º turno, mínimo cai 1 por turno", () => {
  assert.ok(!R.thawCheck(1, 5));
  assert.ok(R.thawCheck(1, 6));
  assert.ok(R.thawCheck(2, 5));
  assert.ok(!R.thawCheck(3, 3));
  assert.ok(R.thawCheck(6, 1));
});

test("dormindo e sonolento", () => {
  assert.ok(!R.wakeCheck(1, 4));
  assert.ok(R.wakeCheck(1, 5));
  assert.ok(R.wakeCheck(2, 4));
  assert.ok(R.wakeCheck(3, 1));
  assert.deepEqual([1, 2, 3, 4, 5].map(R.drowsyCanUseMoves), [true, false, true, false, true]);
});

test("paralisia, confusão e encanto", () => {
  assert.ok(R.paralysisFails(1));
  assert.ok(!R.paralysisFails(2));
  assert.ok(R.confusionFails(5));
  assert.ok(!R.confusionFails(4));
  assert.equal(R.confusionDamage(5, 2), 4);
  assert.equal(R.confusionDamage(1, -1), 1);
  assert.ok(R.charmFails(2));
  assert.ok(!R.charmFails(3));
  assert.equal(R.blocksMoves(["burned", "asleep"]), "asleep");
  assert.equal(R.blocksMoves(["burned"]), null);
});

test("paralisia, sonolência e queimadura fora do Move", async () => {
  const C = await import("../src/rules/conditions.mjs");
  assert.equal(C.statusMovementMult(["paralyzed"]), 0.5);
  assert.equal(C.statusMovementMult(new Set(["drowsy", "burned"])), 0.5);
  assert.equal(C.statusMovementMult(["burned"]), 1);
  assert.equal(C.paralyzedInitiative(15), 7);
  assert.equal(C.paralyzedInitiative(16), 8);
  assert.equal(C.hitDieFormula("d8", { burned: true }), "2d8kl");
  assert.equal(C.hitDieFormula("d8"), "1d8");
});

import * as CE from "../src/rules/condition-effects.mjs";

test("condições no ataque: Caído, Cego, Impedido, Invisível, humano inconsciente", () => {
  const m = (o) => CE.attackConditionMods(o);
  assert.deepEqual(m({ target: ["prone"], adjacent: true }).adv, ["prone"]);
  assert.deepEqual(m({ target: ["prone"], adjacent: false }).dis, ["prone"]);
  assert.deepEqual(m({ attacker: ["blinded"] }).dis, ["blinded"]);
  assert.deepEqual(m({ target: ["frozen"] }).adv, ["frozen"]);
  assert.deepEqual(m({ target: ["asleep"] }).adv, ["asleep"]);
  assert.deepEqual(m({ target: ["invisible"] }).dis, ["invisible"]);
  assert.deepEqual(m({ attacker: ["invisible"] }).adv, ["invisible"]);
  // Paralisia do Pokémon não dá vantagem; a do humano dá, e crítico a até 1,5 m.
  assert.deepEqual(m({ target: ["paralyzed"] }).adv, []);
  assert.equal(m({ target: ["paralyzed"], targetHuman: true, adjacent: true }).autoCrit, "paralyzed");
  assert.equal(m({ targetHuman: true, targetUnconscious: true, adjacent: true }).autoCrit, "fainted");
  assert.equal(m({ targetHuman: true, targetUnconscious: true, adjacent: false }).autoCrit, null);
  assert.deepEqual(m({ grappledByOther: true, exhaustion: 3 }).dis, ["grappled", "exhausted"]);
  assert.equal(CE.combineModes(2, 1), 0);
  assert.equal(CE.combineModes(1, 0), 1);
  assert.equal(CE.combineModes(0, 3), -1);
});

test("condições nos testes de resistência, perícias e deslocamento", () => {
  const s = o => CE.saveConditionMods(o);
  assert.deepEqual(s({ statuses: ["asleep"], ability: "wis" }).dis, ["asleep"]);
  assert.deepEqual(s({ statuses: ["frozen"], ability: "dex" }).dis, ["frozen"]);
  assert.deepEqual(s({ statuses: ["frozen"], ability: "con" }).dis, []);
  assert.deepEqual(s({ statuses: ["restrained"], ability: "dex" }).dis, ["restrained"]);
  assert.deepEqual(s({ statuses: ["badlyPoisoned"], ability: "con" }).dis, ["badlyPoisoned"]);
  assert.equal(s({ statuses: ["stunned"], ability: "dex", human: true }).autoFail, "stunned");
  assert.equal(s({ ability: "str", human: true, unconscious: true }).autoFail, "fainted");
  assert.equal(s({ statuses: ["stunned"], ability: "wis", human: true }).autoFail, null);
  assert.deepEqual(s({ ability: "wis", vsGrappled: true }).adv, ["grappled"]);
  assert.deepEqual(CE.skillConditionDis({ statuses: ["frightened"], ability: "str" }), ["frightened"]);
  assert.deepEqual(CE.skillConditionDis({ exhaustion: 1 }), ["exhausted"]);
  assert.equal(CE.conditionSpeedMult({ statuses: ["grappled"] }), 0);
  assert.equal(CE.conditionSpeedMult({ statuses: ["slowed"] }), 0.5);
  assert.equal(CE.conditionSpeedMult({ exhaustion: 2 }), 0.5);
  assert.equal(CE.conditionSpeedMult({ exhaustion: 5 }), 0);
  assert.equal(R.blocksMoves(["asleep"], "sleep-talk"), null);
  assert.equal(R.blocksMoves(["asleep"], "tackle"), "asleep");
  assert.equal(R.blocksMoves(["fascinated"]), "fascinated");
});

import * as P from "../src/rules/position.mjs";

test("posição: cobertura, Esquivando, engajado, voo e submerso", () => {
  assert.equal(P.attackPositionMods({ targetStatuses: ["coverHalf", "coverThreeQuarters"] }).ac, 5);
  assert.equal(P.attackPositionMods({ targetStatuses: ["coverTotal"] }).blocked, "coverTotal");
  assert.equal(P.attackPositionMods({ targetStatuses: ["coverTotal"], area: true }).blocked, null);
  assert.deepEqual(P.attackPositionMods({ targetStatuses: ["dodging"] }).dis, ["dodging"]);
  assert.deepEqual(P.attackPositionMods({ targetStatuses: ["dodging"], targetCanDodge: false }).dis, []);
  assert.deepEqual(P.attackPositionMods({ engaged: true }).dis, ["engaged"]);
  assert.deepEqual(P.attackPositionMods({ engaged: true, melee: true }).dis, []);
  assert.deepEqual(P.attackPositionMods({ attackerFlying: true, range: 18, distance: 12 }).dis, ["flying"]);
  assert.deepEqual(P.attackPositionMods({ attackerFlying: true, range: 18, distance: 9 }).dis, []);
  assert.deepEqual(P.attackPositionMods({ attackerStatuses: ["submerged"], attackerSwims: true, melee: true }).dis, []);
  assert.deepEqual(P.attackPositionMods({ attackerStatuses: ["submerged"], melee: true }).dis, ["submerged"]);
  assert.deepEqual(P.attackPositionMods({ targetStatuses: ["submerged"] }).dis, ["submergedTarget"]);
  assert.equal(P.savePositionMods({ ability: "dex", statuses: ["coverHalf"] }).bonus, 2);
  assert.equal(P.savePositionMods({ ability: "con", statuses: ["coverHalf"] }).bonus, 0);
  assert.deepEqual(P.savePositionMods({ ability: "dex", statuses: ["dodging"] }).adv, ["dodging"]);
  assert.deepEqual(P.savePositionMods({ ability: "wis", sourceFlying: true, range: 18, distance: 12 }).adv, ["flying"]);
  assert.equal(P.submergedFireFactor({ moveType: "fire", statuses: ["submerged"] }), 0.5);
  assert.equal(P.submergedFireFactor({ moveType: "water", statuses: ["submerged"] }), 1);
});

import * as Z from "../src/rules/size-moves.mjs";
import { buildDamage } from "../src/rules/damage.mjs";

test("Moves de tamanho, Heavy/Light Metal e dados negativos", () => {
  assert.equal(Z.sizeMoveDice("heavy-slam", { userSize: "huge", targetSize: "small" }), 3);
  assert.equal(Z.sizeMoveDice("heavy-slam", { userSize: "small", targetSize: "huge" }), 0);
  assert.equal(Z.sizeMoveDice("heat-crash", { userSize: "large", targetSize: "large", userKeys: new Set(["heavy-metal"]) }), 1);
  assert.equal(Z.sizeMoveDice("low-kick", { targetSize: "huge" }), 2);
  assert.equal(Z.sizeMoveDice("grass-knot", { targetSize: "tiny" }), -2);
  assert.equal(Z.sizeMoveDice("low-kick", { targetSize: "medium", targetKeys: new Set(["light-metal"]) }), -1);
  assert.equal(buildDamage({ dice: "3d4", extraDice: -5 }).count, 1);
  assert.equal(buildDamage({ dice: "2d6", diceMult: 3 }).count, 6);
});

test("etapa 8: Sonolento 1-based, humanos, Desanimado/Fraco, Petrificado", async () => {
  const R = await import("../src/rules/conditions.mjs");
  const C = await import("../src/rules/condition-effects.mjs");
  // 0 turnos completos = 1º turno (age); 1 completo = 2º turno (sem Moves).
  assert.equal(R.drowsyCanUseMoves(R.drowsyTurn(0)), true);
  assert.equal(R.drowsyCanUseMoves(R.drowsyTurn(1)), false);
  assert.equal(R.drowsyCanUseMoves(R.drowsyTurn(2)), true);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(R.humanConfusion), ["wander", "wander", "idle", "idle", "end", "end"]);
  assert.equal(R.compass(1), "N");
  assert.equal(R.compass(8), "NO");
  assert.deepEqual(C.checkConditionDis({ statuses: ["dispirited"], ability: "wis" }), ["dispirited"]);
  assert.deepEqual(C.checkConditionDis({ statuses: ["dispirited"], ability: "str" }), []);
  assert.deepEqual(C.checkConditionDis({ statuses: ["weakened"], ability: "con" }), ["weakened"]);
  assert.ok(C.skillConditionDis({ statuses: ["weakened"], ability: "dex" }).includes("weakened"));
  assert.equal(R.petrifiedDamage(25), 12);
});

test("etapa 9: regras opcionais de acúmulo de estágios", async () => {
  const S = await import("../src/rules/stages.mjs");
  const f = S.stackedDelta;
  assert.equal(f("normal", { current: 2, delta: 2, kind: "status" }).delta, 2);
  // Sem acúmulo: Swords Dance de novo não faz nada; 1 depois 2 → 2; reduzido a −2, volta a 0.
  assert.equal(f("none", { current: 2, delta: 2, kind: "status" }).delta, 0);
  assert.equal(f("none", { current: 1, delta: 2, kind: "status" }).delta, 1);
  assert.equal(f("none", { current: 2, delta: 1, kind: "status" }).delta, 0);
  assert.equal(f("none", { current: -2, delta: 2, kind: "ability" }).delta, 2);
  assert.equal(f("none", { current: 0, delta: -1, kind: "damage" }).delta, -1);
  assert.equal(f("none", { current: -1, delta: -1, kind: "damage" }).delta, 0);
  // Fontes diferentes: Work Up 0 → +1 (cap 1); repetido não faz nada; reduzido a −2, repõe até +1.
  const a = f("sources", { current: 0, delta: 1, kind: "status", cap: null });
  assert.deepEqual(a, { delta: 1, cap: 1 });
  assert.equal(f("sources", { current: 1, delta: 1, kind: "status", cap: 1 }).delta, 0);
  assert.equal(f("sources", { current: -2, delta: 1, kind: "status", cap: 1 }).delta, 1);
  assert.equal(f("sources", { current: 0, delta: 1, kind: "status", cap: 1 }).delta, 1);
  // Moves de dano e Passivas acumulam.
  assert.equal(f("sources", { current: 3, delta: 1, kind: "damage", cap: 1 }).delta, 1);
  // Margem de Crítico não fica negativa.
  assert.equal(S.addStage("crit", 1, -3), 0);
});

test("etapa 11: Lendários, Míticos e Ações Lendárias", async () => {
  const B = await import("../src/rules/bosses.mjs");
  const P = await import("../src/rules/pokemon.mjs");
  assert.deepEqual(B.bossMods({ rank: "legendary" }), { ability: 10, hpMult: 5, pp: "unlimited", stacks: 5, frightImmune: true, ohkoImmune: true });
  assert.equal(B.bossMods({ rank: "legendary", trainers: 4 }).hpMult, 4);
  assert.equal(B.bossMods({ rank: "mythical" }).hpMult, 2);
  assert.equal(B.bossMods({ rank: "legendary" }, { captured: true }).ability, 0);
  assert.deepEqual(B.statusStack(3, 5), { applies: false, stacks: 4 });
  assert.deepEqual(B.statusStack(4, 5), { applies: true, stacks: 0 });
  assert.equal(B.usesLeft({ actions: { determination: 3 }, used: { determination: 1 } }, "determination"), 2);
  assert.equal(B.usesLeft({ actions: { reflexes: true } }, "reflexes"), Infinity);
  assert.equal(B.usesLeft({ actions: {} }, "armor"), 0);
  assert.equal(B.bossPPMax(10, { pp: "double" }), 20);
  assert.equal(B.bossPPMax(10, { energy: 2 }), 20);
  assert.equal(B.armorTurnsMiss({ total: 16, ac: 15, bonus: 2 }), true);
  assert.equal(B.armorTurnsMiss({ total: 17, ac: 15, bonus: 2 }), false);
  assert.equal(B.doubleDice({ count: 2, faces: 6, bestOfRest: 0 }).count, 4);
  const avg = P.pokemonMaxHP({ baseHP: 10, hitDie: 8, level: 3, con: 10 });
  const max = P.pokemonMaxHP({ baseHP: 10, hitDie: 8, level: 3, con: 10, maxDice: true });
  assert.ok(max > avg);
});

test("etapa 12: Transformer", async () => {
  const F = await import("../src/rules/forms.mjs");
  assert.equal(F.transformerMods("attack").attackBonus, 5);
  assert.equal(F.transformerMods("defense").ac, 3);
  assert.equal(F.transformerMods("speed").extraAttack, 1);
  assert.equal(F.transformerMods(null).ac, 0);
});

test("etapa 7: queda, asfixia, sentidos e luz", async () => {
  const E = await import("../src/rules/environment.mjs");
  assert.equal(E.fallDiceIn(3, 0), 1);
  assert.equal(E.fallDiceIn(6, 0), 2);
  assert.equal(E.fallDiceIn(8, 0, { liquid: true }), 0);
  assert.equal(E.fallDiceIn(9, 0, { liquid: true }), 1);
  assert.equal(E.fallDiceIn(200, 0), 20);
  assert.equal(E.cushionDice(14, 15), 0);
  assert.equal(E.cushionDice(15, 15), 1);
  assert.equal(E.cushionDice(25, 15), 3);
  assert.equal(E.sinkDepth(25, false), 4.5);
  assert.equal(E.breathSeconds(2), 180);
  assert.equal(E.breathSeconds(-3), 30);
  assert.equal(E.chokeRounds(0), 1);
  assert.deepEqual(E.parseSenses("Visão no Escuro 18m, Visão Verdadeira 30m"), { darkvision: 18, truesight: 30 });
  assert.deepEqual(E.parseSenses("Sentido Sísmico 24 m"), { tremorsense: 24 });
  assert.equal(E.effectiveLight("dark", { darkvision: 18 }, 10), "dim");
  assert.equal(E.effectiveLight("dark", { darkvision: 18 }, 20), "dark");
  assert.equal(E.effectiveLight("dark", { truesight: 9 }, 5), "bright");
  assert.equal(E.seesInvisible({ blindsight: 3 }, 2), true);
  assert.deepEqual(E.lightAttackMods({ attackerSees: "dark", targetSees: "dark" }), { dis: 1, adv: 1 });
  assert.equal(E.naturalWeatherSaveAdv("sandstorm", ["steel"]), true);
});

test("etapas 10 e 13: Moves de utilidade", async () => {
  const U = await import("../src/rules/move-utility.mjs");
  const A = await import("../src/rules/abilities.mjs");
  assert.equal(U.weatherHeal(1, "").formula, "2d6");
  assert.equal(U.weatherHeal(10, "harsh-sunlight").formula, "5d8");
  assert.equal(U.weatherHeal(17, "rain").formula, "2d12");
  assert.deepEqual(U.presentResult(20, 5), { formula: "1d10", heal: true });
  assert.deepEqual(U.presentResult(3, 1), { formula: "2d4", heal: false });
  assert.equal(U.flingDice("hard-stone", 17), "5d10");
  assert.equal(U.flingDice("berry-desconhecida", 1), "1d4");
  assert.equal(U.flingDice("flame-plate", 10), "3d12");
  assert.deepEqual(U.addCurseType(["water"], "grass"), ["water", "grass"]);
  assert.deepEqual(U.addCurseType(["water", "ghost"], "grass", { replace: "ghost" }), ["water", "grass"]);
  assert.deepEqual(U.invertStages({ atk: 2, eva: -1, crit: 1 }), { atk: -2, eva: 1, crit: 1 });
  assert.deepEqual(U.painSplit({ a: 10, aMax: 50, aLevel: 5, b: 40, bMax: 40, bLevel: 5 }), { a: 25, b: 25 });
  assert.deepEqual(U.painSplit({ a: 2, aMax: 50, aLevel: 1, b: 40, bMax: 40, bLevel: 1 }), { a: 21, b: 35 });
  assert.equal(U.comeuppanceDamage(30, 5), 25);
  assert.equal(U.bideDamage(12), 24);
  assert.equal(U.powderDamage(1), 2);
  assert.deepEqual(U.helpingHandDice({ count: 3, faces: 8, flat: 0 }), { count: 4, faces: 8, flat: 2 });
  // Foresight: Normal atinge Fantasma; Miracle Eye: Psíquico atinge Sombrio.
  assert.equal(A.abilityEffectiveness("normal", ["ghost"]).mult, 0);
  assert.equal(A.abilityEffectiveness("normal", ["ghost"], { identified: { ghost: true } }).mult, 1);
  assert.equal(A.abilityEffectiveness("psychic", ["dark"], { identified: { dark: true } }).mult, 1);
});

test("criação: compra de pontos (27, máx. 15, 14 e 15 custam 2)", async () => {
  const { pointsSpent, canRaise, canLower } = await import("../src/rules/creator.mjs");
  const base = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 };
  assert.equal(pointsSpent(base), 0);
  assert.equal(pointsSpent({ ...base, str: 15, dex: 15, con: 15 }), 27);
  assert.equal(pointsSpent({ ...base, str: 16 }), Infinity);
  assert.equal(canRaise({ ...base, str: 15, dex: 15, con: 15 }, "int"), false);
  assert.equal(canRaise({ ...base, str: 15 }, "str"), false);
  assert.equal(canRaise({ ...base, str: 13, dex: 15, con: 15 }, "str"), true); // 23 + 2 = 25
  assert.equal(canRaise({ ...base, str: 13, dex: 15, con: 15, int: 10, wis: 9 }, "str"), false); // 26 + 2 = 28
  assert.equal(canLower(base, "str"), false);
});

test("criação: perícias repetidas viram escolhas extras e Pokémon inicial", async () => {
  const { skillPicks, starterEligible, startingMoney } = await import("../src/rules/creator.mjs");
  assert.deepEqual(skillPicks([["nat"], ["sur", "nat"], []]), { granted: ["nat", "sur"], count: 3, repeated: 1 });
  assert.equal(skillPicks([["inv"], ["his"]]).count, 2);
  assert.equal(starterEligible({ sr: 0.5, stage: 1 }), true);
  assert.equal(starterEligible({ sr: 1, stage: 1 }), false);
  assert.equal(starterEligible({ sr: 0.25, stage: 2 }), false);
  assert.equal(startingMoney(10), 2000);
  assert.equal(startingMoney(10, 2600), 2600);
});
