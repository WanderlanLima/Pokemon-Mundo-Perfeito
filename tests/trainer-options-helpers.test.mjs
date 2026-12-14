/** helpers/trainer-options.mjs com um Foundry simulado: janela de rolagem, rank 3 e efeitos nos Pokémon. */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

let setting = true;
globalThis.game = {
  settings: { get: () => setting }, actors: [], combat: null,
  i18n: { localize: k => k, format: (k, d) => `${k}${d?.name ? `:${d.name}` : ""}` }
};
globalThis.foundry = { utils: { escapeHTML: s => s } };
globalThis.CONFIG = { PMP: { types: {} } };
const mod = await import(pathToFileURL(path.resolve("src/helpers/trainer-options.mjs")).href);
const { situationalExtras, paySituational, applyFloor10, trainerOptionEffects, captureTypeBonus } = mod;

const flagsOf = obj => (scope, key) => obj[key];
function item(type, identifier, { rank = 1, uses = null, benefits = {}, name = identifier, flags = {} } = {}) {
  const it = {
    id: `${type}-${identifier}`, type, name, flags,
    system: { identifier, rank, benefits, uses: uses === null ? { hasUses: false } : { hasUses: true, value: uses } },
    getFlag: (s, k) => it.flags[k],
    setFlag: async (s, k, v) => { it.flags[k] = v; },
    update: async u => { if ("system.uses.value" in u) it.system.uses.value = u["system.uses.value"]; }
  };
  return it;
}
function actor(type, items, extra = {}) {
  const list = items;
  list.get = id => list.find(i => i.id === id);
  return {
    type, items: list, getFlag: flagsOf(extra.flags ?? {}),
    system: {
      skills: { ath: { ability: "str" }, prf: { ability: "cha" }, per: { ability: "cha" } },
      abilities: { wis: { mod: 1 }, cha: { mod: 3 } },
      ...extra.system
    }
  };
}

test("janela de rolagem: 1d4 da Especialização e a vantagem do rank 2", async () => {
  const t = actor("trainer", [item("specialization", "alpinista", { rank: 2, name: "Alpinista" })]);
  const extras = situationalExtras(t, { type: "skill", key: "ath" });
  assert.equal(extras.length, 2);
  const res = await paySituational(t, extras, { [extras[0].name]: true, [extras[1].name]: true });
  assert.deepEqual(res.dice, ["1d4"]);
  assert.equal(res.adv, true);
  assert.equal(t.items[0].flags.advUsed, true);
  // Já gastou a vantagem: só o 1d4.
  assert.equal(situationalExtras(t, { type: "skill", key: "ath" }).length, 1);
  // Rolagem sem relação: nada.
  assert.equal(situationalExtras(t, { type: "save", key: "dex" }).length, 0);
});

test("vantagem com uso (Unova) gasta o uso", async () => {
  const unova = item("feature", "pessoa-de-muitos-talentos", { uses: 1, name: "Pessoa de Muitos Talentos" });
  const t = actor("trainer", [unova]);
  const extras = situationalExtras(t, { type: "skill", key: "per" });
  assert.equal(extras.length, 1);
  const res = await paySituational(t, extras, { [extras[0].name]: true });
  assert.equal(res.adv, true);
  assert.equal(unova.system.uses.value, 0);
  assert.equal(situationalExtras(t, { type: "skill", key: "per" }).length, 0);
});

test("rank 3: natural 2–9 vira 10", () => {
  const roll = { dice: [{ results: [{ result: 4, active: true }] }], _total: 9, _evaluateTotal() { return this.dice[0].results[0].result + 5; } };
  assert.deepEqual(applyFloor10(roll), { before: 4, after: 10 });
  assert.equal(roll._total, 15);
  const one = { dice: [{ results: [{ result: 1, active: true }] }], _total: 6, _evaluateTotal: () => 6 };
  assert.equal(applyFloor10(one), null);
});

test("Mestre do Tipo e Pequeno Grande chegam ao Pokémon", () => {
  const trainer = actor("trainer", [
    item("feat", "mestre-do-tipo", { benefits: { masterType: "grass" } }),
    item("feat", "pequeno-grande")
  ]);
  const poke = {
    type: "pokemon", getFlag: flagsOf({ terastalGlow: true }),
    system: {
      trainerActor: trainer, typeList: ["grass", "poison"], attributes: { prof: 3 },
      details: { evolutionStage: 1, evolutionStages: 3, level: 6, nextEvoLevel: 6 }
    }
  };
  const fx = trainerOptionEffects(poke);
  assert.equal(fx.attack, 3);
  assert.equal(fx.dc, 1);
  assert.equal(fx.damage, 4);
  assert.equal(fx.stabDamage, 2);
  assert.equal(fx.ac, 2);
  assert.equal(fx.hp, 12);
  assert.equal(fx.speed, 1.5);
  assert.equal(fx.skillDie, "1d4");
  assert.equal(captureTypeBonus(trainer, { system: { typeList: ["grass"] } }), 3);
  assert.equal(captureTypeBonus(trainer, { system: { typeList: ["fire"] } }), 0);
  setting = false;
  assert.equal(trainerOptionEffects(poke).attack, 0);
  setting = true;
});

test("Disputador: vantagem só contra quem você agarra e se não estiver Impedido", () => {
  const { grapplerAdvantage, grappledBy } = mod;
  const me = actor("trainer", [item("feat", "disputador")]);
  me.uuid = "Actor.me";
  me.statuses = new Set();
  const held = { uuid: "Actor.b", statuses: new Set(["grappled"]), getFlag: (s, k) => (k === "grappledBy" ? "Actor.me" : undefined) };
  const other = { uuid: "Actor.c", statuses: new Set(["grappled"]), getFlag: () => "Actor.x" };
  assert.equal(grappledBy(held, me), true);
  assert.equal(grapplerAdvantage(me, [held]), true);
  assert.equal(grapplerAdvantage(me, [other]), false);
  me.statuses.add("restrained");
  assert.equal(grapplerAdvantage(me, [held]), false);
  const noFeat = actor("trainer", []);
  noFeat.uuid = "Actor.me";
  noFeat.statuses = new Set();
  assert.equal(grapplerAdvantage(noFeat, [held]), false);
});

test("Análise Estratégica (orientar): vantagem uma vez contra o alvo analisado", async () => {
  const { guidanceOnAttack, guidanceOnSave } = mod;
  let flag = { target: "Actor.t" };
  const ally = { isOwner: true, getFlag: () => flag, unsetFlag: async () => { flag = undefined; } };
  assert.equal(await guidanceOnAttack(ally, [{ uuid: "Actor.z" }]), false);
  assert.equal(await guidanceOnAttack(ally, [{ uuid: "Actor.t" }]), true);
  assert.equal(await guidanceOnAttack(ally, [{ uuid: "Actor.t" }]), false);
  flag = { target: "Actor.t" };
  assert.equal(await guidanceOnSave(ally, { uuid: "Actor.t" }), true);
  assert.equal(flag, undefined);
});
