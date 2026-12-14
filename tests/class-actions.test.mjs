/** Habilidades de Classe com um Foundry simulado: reservas de pontos, marcas de combate, Corpo e remédios. */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const settings = { autoClassEffects: true, autoMedicine: true };
globalThis.game = { settings: { get: (s, k) => settings[k] }, actors: [], user: { targets: new Set() }, combat: null };
globalThis.foundry = { utils: { escapeHTML: s => s, isEmpty: o => !Object.keys(o ?? {}).length } };
const load = f => import(pathToFileURL(path.resolve(f)).href);
const A = await load("src/helpers/class-actions.mjs");
const C = await load("src/helpers/class-combat.mjs");

let n = 0;
function makeItem(identifier, uses = null) {
  const item = {
    id: `i${++n}`, type: "feature", flags: {},
    system: { identifier, uses: uses === null ? { hasUses: false } : { hasUses: true, value: uses, maxValue: uses } },
    getFlag(scope, key) { return this.flags[key]; },
    async update(data) { if ("system.uses.value" in data) this.system.uses.value = data["system.uses.value"]; return this; }
  };
  return item;
}
function makeActor(type, { items = [], flags = {}, trainer = null, uuid } = {}) {
  return {
    type, uuid: uuid ?? `Actor.${++n}`, id: `a${n}`, items, isOwner: true, flags,
    system: { trainerActor: trainer, details: { trainer: trainer?.id ?? "" } },
    getFlag(scope, key) { return this.flags[key]; },
    async setFlag(scope, key, v) { this.flags[key] = v; },
    async unsetFlag(scope, key) { delete this.flags[key]; }
  };
}

test("reserva: só com a Habilidade e com o item que guarda os pontos", () => {
  const capanga = makeItem("capanga", 5);
  const t1 = makeActor("trainer", { items: [capanga] });
  assert.equal(A.pool(t1, "darkAdvantage"), null, "sem Encrenca em Dobro não há Vantagem Sombria");
  t1.items.push(makeItem("encrenca-em-dobro"));
  const p = A.pool(t1, "darkAdvantage");
  assert.equal(p.item, capanga);
  assert.equal(p.value, 5);
  assert.equal(p.cost, 3);
  settings.autoClassEffects = false;
  assert.equal(A.pool(t1, "darkAdvantage"), null);
  settings.autoClassEffects = true;
});

test("gastar pontos não deixa ficar negativo", async () => {
  const item = makeItem("tatico", 3);
  globalThis.ui = { notifications: { warn: () => {} } };
  globalThis.game.i18n = { format: k => k, localize: k => k };
  assert.equal(await A.spend(item, 4), false);
  assert.equal(item.system.uses.value, 3);
  assert.equal(await A.spend(item, 2), true);
  assert.equal(item.system.uses.value, 1);
});

test("Analista e Preparação Estratégica ajustam o ataque por alvo", () => {
  const myTrainer = makeActor("trainer");
  const foeTrainer = makeActor("trainer");
  const attacker = makeActor("pokemon", { trainer: myTrainer });
  const target = makeActor("pokemon", { trainer: foeTrainer });
  const item = { name: "Tackle" };
  let m = C.attackMods(attacker, item, [target]);
  assert.deepEqual(m.rows.get(target.uuid), { ac: 0, bonus: 0, crit: 0 });
  myTrainer.flags.studied = [foeTrainer.uuid];
  foeTrainer.flags.analyzed = [attacker.uuid];
  m = C.attackMods(attacker, item, [target]);
  assert.deepEqual(m.rows.get(target.uuid), { ac: 2, bonus: 2, crit: 2 });
  assert.equal(C.damageBonusAgainst(attacker, target), 2);
  assert.equal(C.saveMods(attacker, item, target).bonus, 2);
});

test("lição do Especialista em Aprendizado: desvantagem no ataque e vantagem no teste", () => {
  const attacker = makeActor("pokemon", { trainer: makeActor("trainer") });
  const target = makeActor("pokemon", { trainer: makeActor("trainer") });
  target.flags.lessons = [
    { move: "Ember", attacker: attacker.uuid, kind: "attack" },
    { move: "Toxic", attacker: attacker.uuid, kind: "save" }
  ];
  assert.equal(C.attackMods(attacker, { name: "Ember" }, [target]).mode, -1);
  assert.equal(C.attackMods(attacker, { name: "Tackle" }, [target]).mode, 0);
  assert.equal(C.saveMods(attacker, { name: "Toxic" }, target).advantage, true);
  assert.equal(C.saveMods(attacker, { name: "Ember" }, target).advantage, false);
});
