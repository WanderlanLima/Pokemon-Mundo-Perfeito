/**
 * Regras de adicionar itens ao Treinador (helpers/trainer-items.mjs) com um Foundry simulado:
 * Região/Origem/Classe únicas, rank de Especialização, Habilidades de Classe por nível.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SYS = "pokemon-mundo-perfeito";
let nextId = 1;
let confirmAnswer = true;
const notes = [];

class FakeDoc {}
function makeItem(actor, data) {
  const item = new FakeDoc();
  Object.assign(item, foundry.utils.deepClone(data));
  item.id = `i${nextId++}`;
  item.uuid = `Actor.a.Item.${item.id}`;
  item.flags ??= {};
  item.system ??= {};
  item.parent = actor;
  item.update = async changes => {
    for (const [k, v] of Object.entries(changes)) foundry.utils.setProperty(item, k, v);
  };
  return item;
}

function makeActor({ type = "trainer", level = 1 } = {}) {
  const list = [];
  const actor = {
    type, name: "Ash", uuid: "Actor.a",
    system: { details: { level } },
    items: Object.assign(list, { get: id => list.find(i => i.id === id) }),
    async createEmbeddedDocuments(_, datas) {
      const made = datas.map(d => makeItem(actor, d));
      list.push(...made);
      return made;
    },
    async deleteEmbeddedDocuments(_, ids) {
      for (const id of ids) {
        const i = list.findIndex(x => x.id === id);
        if (i < 0) throw new Error(`item ${id} não existe`);
        list.splice(i, 1);
      }
    },
    testUserPermission: () => true
  };
  return actor;
}

/** "Compêndio" de Habilidades de Classe. */
const FEATURES = {
  "C.f2": { name: "Treinador Ás", type: "feature", system: { origin: "Treinador Ás", levelRequirement: 2 } },
  "C.f5": { name: "Mestre de Batalha", type: "feature", system: { origin: "Treinador Ás", levelRequirement: 5 } },
  "C.f9": { name: "Ritmo de Combate", type: "feature", system: { origin: "Treinador Ás", levelRequirement: 9 } }
};
const aceClass = {
  name: "Treinador Ás", type: "trainerClass", system: { identifier: "treinador-as" },
  flags: { [SYS]: { features: [
    { name: "Treinador Ás", level: 2, uuid: "C.f2" },
    { name: "Mestre de Batalha", level: 5, uuid: "C.f5" },
    { name: "Ritmo de Combate", level: 9, uuid: "C.f9" }
  ] } }
};

globalThis.foundry = {
  abstract: { Document: FakeDoc },
  utils: {
    deepClone: o => structuredClone(o),
    escapeHTML: s => s,
    setProperty(obj, key, value) {
      const parts = key.split(".");
      let o = obj;
      for (const p of parts.slice(0, -1)) o = (o[p] ??= {});
      o[parts.at(-1)] = value;
    }
  },
  applications: { api: { DialogV2: { confirm: async () => confirmAnswer } } }
};
globalThis.game = {
  settings: { get: () => true },
  i18n: { localize: k => k, format: (k, d) => `${k} ${JSON.stringify(d)}`, lang: "pt-BR" },
  users: [],
  items: null,
  packs: { get: () => null }
};
globalThis.ui = { notifications: { info: m => notes.push(m), warn: m => notes.push(m) } };
globalThis.CONFIG = { Item: { typeLabels: {} } };
globalThis.ChatMessage = { implementation: { create: async () => null, getSpeaker: () => ({}) } };
globalThis.fromUuid = async uuid => {
  const data = FEATURES[uuid];
  if (!data) return null;
  const doc = new FakeDoc();
  return Object.assign(doc, { toObject: () => structuredClone({ ...data, _id: "x", flags: {} }) });
};

const mod = await import(pathToFileURL(path.resolve("src/helpers/trainer-items.mjs")).href);
const { addTrainerItems, syncClassFeatures } = mod;
const names = (actor, type) => actor.items.filter(i => i.type === type).map(i => i.name).sort();

beforeEach(() => { confirmAnswer = true; notes.length = 0; });

test("Região é única: substituir pede confirmação", async () => {
  const actor = makeActor();
  await addTrainerItems(actor, [{ name: "Kanto", type: "region", system: { identifier: "kanto" } }]);
  confirmAnswer = false;
  await addTrainerItems(actor, [{ name: "Johto", type: "region", system: { identifier: "johto" } }]);
  assert.deepEqual(names(actor, "region"), ["Kanto"]);
  confirmAnswer = true;
  await addTrainerItems(actor, [{ name: "Johto", type: "region", system: { identifier: "johto" } }]);
  assert.deepEqual(names(actor, "region"), ["Johto"]);
  // A mesma região de novo não duplica.
  await addTrainerItems(actor, [{ name: "Johto", type: "region", system: { identifier: "johto" } }]);
  assert.equal(actor.items.length, 1);
});

test("Especialização repetida sobe o rank até 3", async () => {
  const actor = makeActor();
  const spec = { name: "Piromaníaco", type: "specialization", system: { identifier: "piromaniaco", rank: 1 } };
  for (let i = 0; i < 4; i++) await addTrainerItems(actor, [spec]);
  const owned = actor.items.filter(i => i.type === "specialization");
  assert.equal(owned.length, 1);
  assert.equal(owned[0].system.rank, 3);
});

test("Talento repetido é ignorado e guarda o nível em que foi pego", async () => {
  const actor = makeActor({ level: 4 });
  const feat = { name: "Acrobata", type: "feat", system: { identifier: "acrobata" } };
  await addTrainerItems(actor, [feat, feat]);
  assert.equal(actor.items.length, 1);
  assert.equal(actor.items[0].system.levelTaken, 4);
});

test("Classe concede as Habilidades até o nível atual e as próximas ao subir", async () => {
  const actor = makeActor({ level: 5 });
  await addTrainerItems(actor, [aceClass]);
  assert.deepEqual(names(actor, "feature"), ["Mestre de Batalha", "Treinador Ás"]);
  const cls = actor.items.find(i => i.type === "trainerClass");
  assert.ok(actor.items.filter(i => i.type === "feature").every(i => i.flags[SYS].grantedBy === cls.id));

  actor.system.details.level = 9;
  const res = await syncClassFeatures(actor, { chat: false });
  assert.deepEqual(res.added.map(i => i.name), ["Ritmo de Combate"]);
  // Rodar de novo não duplica.
  assert.equal((await syncClassFeatures(actor)).added.length, 0);

  // Descer de nível tira só as concedidas acima do nível.
  actor.items.push(makeItem(actor, { name: "Manual", type: "feature", system: { levelRequirement: 15 } }));
  actor.system.details.level = 4;
  await syncClassFeatures(actor);
  assert.deepEqual(names(actor, "feature"), ["Manual", "Treinador Ás"]);
});

test("Trocar de Classe remove as Habilidades da anterior", async () => {
  const actor = makeActor({ level: 5 });
  await addTrainerItems(actor, [aceClass]);
  await addTrainerItems(actor, [{ name: "Guru", type: "trainerClass", system: { identifier: "guru" }, flags: {} }]);
  assert.deepEqual(names(actor, "trainerClass"), ["Guru"]);
  assert.deepEqual(names(actor, "feature"), []);
});

test("Sincronizações simultâneas não duplicam nem apagam duas vezes", async () => {
  const actor = makeActor({ level: 9 });
  await actor.createEmbeddedDocuments("Item", [structuredClone(aceClass)]);
  await Promise.all([syncClassFeatures(actor), syncClassFeatures(actor), syncClassFeatures(actor)]);
  assert.equal(actor.items.filter(i => i.type === "feature").length, 3);
});

test("Habilidades gerais de Treinador entram e saem com o nível", async () => {
  const general = [
    { _id: "g10", name: "Rastreador Pokémon", system: { levelRequirement: 10 } },
    { _id: "g11", name: "Aura de Treinador", system: { levelRequirement: 11 } }
  ];
  const pack = {
    getIndex: async () => general,
    getDocument: async id => {
      const e = general.find(g => g._id === id);
      const doc = new FakeDoc();
      return Object.assign(doc, { toObject: () => ({ name: e.name, type: "feature", system: { ...e.system }, flags: {} }) });
    }
  };
  const old = game.packs.get;
  game.packs.get = name => (name.endsWith("trainer-features") ? pack : null);
  try {
    const actor = makeActor({ level: 10 });
    await syncClassFeatures(actor, { chat: false });
    assert.deepEqual(names(actor, "feature"), ["Rastreador Pokémon"]);
    actor.system.details.level = 11;
    await syncClassFeatures(actor, { chat: false });
    assert.deepEqual(names(actor, "feature"), ["Aura de Treinador", "Rastreador Pokémon"]);
    actor.system.details.level = 9;
    await syncClassFeatures(actor, { chat: false });
    assert.deepEqual(names(actor, "feature"), []);
  } finally {
    game.packs.get = old;
  }
});

test("Região sem escolhas: Habilidades com usos criadas junto e removidas com ela", async () => {
  const actor = makeActor();
  const sinnoh = {
    name: "Sinnoh", type: "region", img: "x.svg",
    system: { identifier: "sinnoh", source: "regras", abilityBonuses: { con: 2, str: 1 }, grantedSkills: ["ath"], benefits: { saves: ["con"], ac: 2 } },
    flags: { [SYS]: { grants: { features: [{ name: "Corpo e Mente", uses: "1", recovery: "sr", formula: "1d12 + @abilities.con.mod", text: "…" }] } } }
  };
  await addTrainerItems(actor, [sinnoh]);
  const region = actor.items.find(i => i.type === "region");
  const feature = actor.items.find(i => i.type === "feature");
  assert.equal(feature.name, "Corpo e Mente");
  assert.equal(feature.flags[SYS].grantedBy, region.id);
  assert.equal(feature.system.formula, "1d12 + @abilities.con.mod");
  assert.equal(feature.system.featureSource, "region");
  // Trocar de Região remove a Habilidade concedida.
  await addTrainerItems(actor, [{ name: "Alola", type: "region", system: { identifier: "alola" } }]);
  await syncClassFeatures(actor, { chat: false });
  assert.deepEqual(names(actor, "feature"), []);
});

test("Origem com bônus de Região (Atleta de Galar vira especialista em Atletismo)", async () => {
  const actor = makeActor();
  await addTrainerItems(actor, [{ name: "Galar", type: "region", system: { identifier: "galar" } }]);
  await addTrainerItems(actor, [{
    name: "Atleta", type: "origin", system: { identifier: "atleta", grantedSkills: ["ath", "sur"], benefits: { expertise: [] } },
    flags: { [SYS]: { grants: { ifRegion: { galar: { benefits: { expertise: ["ath"] } } } } } }
  }]);
  const origin = actor.items.find(i => i.type === "origin");
  assert.deepEqual(origin.system.benefits.expertise, ["ath"]);
  assert.match(origin.system.benefits.choices, /Galar/);
});

test("mergeIntoItem soma atributos, perícias e benefícios", async () => {
  const { mergeIntoItem } = await import(pathToFileURL(path.resolve("src/helpers/grants.mjs")).href);
  const data = { system: { abilityBonuses: { str: 1 }, grantedSkills: ["ath"], benefits: { movement: { walk: 0 } } } };
  mergeIntoItem(data, { abilities: { str: 1, dex: 1 }, skills: ["acr", "ath"], saves: ["dex"], benefits: { movement: { climb: 6 }, swimWalk: true } });
  assert.equal(data.system.abilityBonuses.str, 2);
  assert.equal(data.system.abilityBonuses.dex, 1);
  assert.deepEqual(data.system.grantedSkills, ["ath", "acr"]);
  assert.deepEqual(data.system.benefits.saves, ["dex"]);
  assert.equal(data.system.benefits.movement.climb, 6);
  assert.equal(data.system.benefits.swimWalk, true);
});
