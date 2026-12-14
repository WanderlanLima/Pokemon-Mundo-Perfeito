import { test } from "node:test";
import assert from "node:assert/strict";
import * as F from "../src/rules/battlefield.mjs";
import * as A from "../src/rules/abilities.mjs";

const K = (...k) => new Set(k);

test("troca de clima: mesmo clima não reinicia; Primal só cai para outro Primal", () => {
  assert.equal(F.weatherChange(null, "rain"), "set");
  assert.equal(F.weatherChange({ key: "rain" }, "rain"), "same");
  assert.equal(F.weatherChange({ key: "rain" }, "sun"), "set");
  assert.equal(F.weatherChange({ key: "primalRain" }, "sun"), "blocked");
  assert.equal(F.weatherChange({ key: "primalRain" }, "primalSun"), "set");
});

test("duração de 5 rodadas", () => {
  assert.equal(F.fieldUntil(3), 7);
  assert.ok(!F.fieldExpired({ until: 7 }, 7));
  assert.ok(F.fieldExpired({ until: 7 }, 8));
  assert.ok(!F.fieldExpired({ until: null }, 99));
});

test("no chão", () => {
  assert.ok(F.isGrounded({ types: ["fire"] }));
  assert.ok(!F.isGrounded({ types: ["fire", "flying"] }));
  assert.ok(!F.isGrounded({ types: ["ghost"], abilityKeys: K("levitate") }));
  assert.ok(!F.isGrounded({ types: ["steel"], heldKeys: K("air-balloon") }));
});

test("clima e terreno no dano", () => {
  assert.equal(F.fieldDamageMods({ weather: "rain", moveType: "water" }).ampPoints, 2);
  assert.equal(F.fieldDamageMods({ weather: "rain", moveType: "fire" }).halvings, 1);
  assert.ok(F.fieldDamageMods({ weather: "primalRain", moveType: "fire" }).noEffect);
  assert.ok(F.fieldDamageMods({ weather: "primalSun", moveType: "water" }).noEffect);
  assert.equal(F.fieldDamageMods({ weather: "sand", moveType: "grass", moveName: "Solar Beam" }).halvings, 1);
  assert.equal(F.fieldDamageMods({ terrain: "electric", moveType: "electric", userGrounded: false }).ampPoints, 0);
  assert.equal(F.fieldDamageMods({ terrain: "electric", moveType: "electric" }).ampPoints, 1);
  assert.equal(F.fieldDamageMods({ terrain: "grassy", moveType: "ground", moveName: "Earthquake" }).halvings, 1);
  assert.equal(F.fieldDamageMods({ terrain: "misty", moveType: "dragon" }).halvings, 1);
  assert.equal(F.fieldTargetReduction({ weather: "snow", melee: true, types: ["ice"], prof: 3 }), 3);
  assert.equal(F.fieldTargetReduction({ weather: "snow", melee: false, types: ["ice"], prof: 3 }), 0);
  assert.equal(F.windsEffectiveness(2, { weather: "winds", moveType: "rock", defTypes: ["flying"] }), 1);
  assert.equal(F.windsEffectiveness(4, { weather: "winds", moveType: "ice", defTypes: ["dragon", "flying"] }), 2);
  assert.ok(F.fieldAutoHit({ weather: "rain", moveName: "Thunder" }));
  assert.ok(!F.fieldAutoHit({ weather: "sun", moveName: "Thunder" }));
});

test("status bloqueados pelo campo", () => {
  assert.equal(F.fieldBlocksStatus("frozen", { weather: "sun" }), "sun");
  assert.equal(F.fieldBlocksStatus("asleep", { terrain: "electric" }), "electric");
  assert.equal(F.fieldBlocksStatus("asleep", { terrain: "electric", grounded: false }), null);
  assert.equal(F.fieldBlocksStatus("burned", { terrain: "misty" }), "misty");
  assert.equal(F.fieldBlocksStatus("burned", { terrain: "psychic" }), null);
});

test("dano e cura do campo no turno", () => {
  assert.equal(F.weatherTurnDamage({ weather: "sand", types: ["fire"], prof: 3 }), 3);
  assert.equal(F.weatherTurnDamage({ weather: "sand", types: ["rock"], prof: 3 }), 0);
  assert.equal(F.weatherTurnDamage({ weather: "sand", types: ["fire"], abilityKeys: K("sand-veil"), prof: 3 }), 0);
  assert.equal(F.weatherTurnDamage({ weather: "hail", types: ["ice"], prof: 3 }), 0);
  assert.equal(F.weatherTurnDamage({ weather: "hail", types: ["fire"], heldKeys: K("safety-goggles"), prof: 3 }), 0);
  assert.equal(F.weatherTurnDamage({ weather: "rain", types: ["fire"], prof: 3 }), 0);
  assert.equal(F.terrainTurnHeal({ terrain: "grassy", prof: 4 }), 4);
  assert.equal(F.terrainTurnHeal({ terrain: "grassy", grounded: false, prof: 4 }), 0);
});

test("Passivas de clima: velocidade, CA e fim do turno", () => {
  const sw = A.fieldStatMods(K("swift-swim"), { weather: "rain", prof: 3 });
  assert.deepEqual([sw.moveMult, sw.initBonus], [2, 6]);
  assert.equal(A.fieldStatMods(K("swift-swim"), { weather: "drizzle", prof: 3 }).moveMult, 2); // garoa natural também é chuva
  assert.equal(A.fieldStatMods(K("chlorophyll"), { weather: "rain", prof: 3 }).moveMult, 1);
  assert.ok(A.fieldStatMods(K("surge-surfer"), { terrain: "electric" }).initDouble);
  assert.deepEqual([A.fieldStatMods(K("sand-veil"), { weather: "sand" }).ac, A.fieldStatMods(K("sand-veil"), { weather: "sand" }).saves], [2, 2]);
  const ss = A.fieldStatMods(K("slow-start"), { slowStart: true });
  assert.deepEqual([ss.moveMult, ss.initHalf], [0.5, true]);
  const e = (k, o) => A.endTurnAbilityEffects(K(...k), { level: 9, prof: 4, ...o });
  assert.deepEqual(e(["rain-dish"], { weather: "rain" }), [{ key: "rain-dish", kind: "heal", amount: 4 }]);
  assert.deepEqual(e(["dry-skin"], { weather: "sun" }), [{ key: "dry-skin", kind: "damage", amount: 5 }]);
  assert.deepEqual(e(["hydration"], { weather: "rain", statuses: ["burned", "confused"] })[0], { key: "hydration", kind: "cure", statuses: ["burned"] });
  assert.equal(e(["shed-skin"], { statuses: ["paralyzed"] })[0].kind, "cureRoll");
  assert.equal(e(["speed-boost"]).length, 1);
  assert.equal(e(["speed-boost"], { justEntered: true }).length, 0);
  assert.equal(A.poisonHealAmount(K("poison-heal"), { statuses: ["badlyPoisoned"], level: 3 }), 2);
  assert.equal(A.poisonHealAmount(K("poison-heal"), { statuses: ["burned"], level: 3 }), 0);
  assert.equal(A.regeneratorHeal(1), 3);
  assert.equal(A.regeneratorHeal(9), 13);
});

test("Passivas de ataque com clima/terreno", () => {
  const base = { moveType: "normal", damaging: true, hp: 10, hpMax: 10, prof: 3 };
  assert.equal(A.attackerAbilityMods(K("protosynthesis"), { ...base, weather: "sun" }).ampPoints, 1);
  assert.equal(A.attackerAbilityMods(K("quark-drive"), { ...base, terrain: "electric" }).ampPoints, 1);
  assert.ok(A.attackerAbilityMods(K("orichalcum-pulse"), { ...base, weather: "sun", melee: true }).advantage);
  assert.ok(!A.attackerAbilityMods(K("hadron-engine"), { ...base, terrain: "electric", melee: true }).advantage);
  assert.equal(A.attackerAbilityMods(K("slow-start"), { ...base, melee: true, flags: { slowStart: true } }).halvings, 1);
  const near = [{ keys: K("flower-gift"), distance: 3, ally: true, self: false }];
  assert.equal(A.auraAttackMods(near, { melee: true, weather: "sun" }).ampPoints, 2);
  assert.equal(A.auraTargetMods(near, { melee: false, weather: "sun" }).redPoints, 1);
  assert.equal(A.auraTargetMods(near, { melee: false, weather: "rain" }).redPoints, 0);
});

test("mudanças de estágio recebidas", () => {
  const m = (k, o) => A.stageChangeMods(K(...k), o);
  assert.equal(m(["contrary"], { stat: "atk", delta: 2 }).delta, -2);
  assert.equal(m(["simple"], { stat: "atk", delta: -1 }).delta, -2);
  assert.equal(m(["clear-body"], { stat: "spe", delta: -1, byOther: true }).blocked, "clear-body");
  assert.equal(m(["clear-body"], { stat: "spe", delta: -1, byOther: false }).blocked, null); // reduzir a si mesmo pode
  assert.equal(m(["hyper-cutter"], { stat: "def", delta: -1, byOther: true }).blocked, null);
  assert.equal(m(["hyper-cutter"], { stat: "atk", delta: -1, byOther: true }).blocked, "hyper-cutter");
  assert.equal(m(["mirror-armor"], { stat: "atk", delta: -1, byOther: true }).reflect, "mirror-armor");
  assert.deepEqual(m(["defiant"], { stat: "spe", delta: -1, byOther: true }).triggers, [{ key: "defiant", stages: { atk: 2 } }]);
  assert.deepEqual(m(["competitive"], { stat: "spe", delta: 1, byOther: true }).triggers, []);
  // Contrary transforma o aumento de outro em redução: Defiant reage.
  assert.equal(m(["contrary", "defiant"], { stat: "atk", delta: 1, byOther: true }).triggers.length, 1);
});

test("reações ao ser atingido e ao derrubar", () => {
  const r = (k, o) => A.hitReactions(K(...k), { max: 20, hpBefore: 20, hpAfter: 15, ...o });
  assert.deepEqual(r(["justified"], { moveType: "dark" })[0].stages, { atk: 1 });
  assert.equal(r(["justified"], { moveType: "fire" }).length, 0);
  assert.deepEqual(r(["steam-engine"], { moveType: "water" })[0].stages, { spe: 6 });
  assert.deepEqual(r(["anger-point"], { moveType: "normal", crit: true })[0].stages, { atk: 6 });
  assert.equal(r(["berserk"], { moveType: "normal", hpAfter: 9 }).length, 1);
  assert.equal(r(["berserk"], { moveType: "normal", hpBefore: 9, hpAfter: 5 }).length, 0);
  assert.equal(r(["anger-shell"], { moveType: "normal", hpAfter: 10 }).length, 1);
  assert.equal(r(["anger-shell"], { moveType: "normal", hpAfter: 11 }).length, 0);
  assert.equal(r(["stamina"], { moveType: "normal", fainted: true }).length, 0);
  assert.deepEqual(r(["seed-sower"], { moveType: "normal" })[0], { key: "seed-sower", kind: "field", terrain: "grassy" });
  assert.equal(r(["seed-sower"], { moveType: "normal", terrain: "grassy" }).length, 0);
  assert.deepEqual(A.koReactions(K("moxie", "grim-neigh")).map(x => x.key), ["moxie", "grim-neigh"]);
});

test("entrada: Intimidate, Download, Moody", () => {
  assert.equal(A.intimidateDC({ prof: 3, str: 2, cha: 4 }), 15);
  assert.equal(A.downloadStat({ str: 3, con: 2, dex: 1, wis: 1 }), "spa");
  assert.equal(A.downloadStat({ str: 0, con: 0, dex: 1, wis: 1 }), "atk");
  const md = A.moodyStages(0, 0);
  assert.deepEqual(md, { atk: 2, spa: -1 });
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
    const x = A.moodyStages(i, j);
    assert.equal(Object.keys(x).length, 2); // nunca o mesmo atributo
  }
});
