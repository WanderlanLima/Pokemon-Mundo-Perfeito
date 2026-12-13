/**
 * Confere os documentos gerados em packs-src/ (rode `node tools/build-packs.mjs` antes)
 * contra as listas do sistema, para que nada falhe na validação dos DataModels no Foundry.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PMP } from "../src/config.mjs";

const SRC = path.resolve("packs-src");
const has = fs.existsSync(SRC);
const load = pack => fs.readdirSync(path.join(SRC, pack)).map(f => JSON.parse(fs.readFileSync(path.join(SRC, pack, f), "utf8")));
const ID = /^[A-Za-z0-9]{16}$/;

function checkIds(docs) {
  const seen = new Set();
  for (const d of docs) {
    assert.match(d._id, ID, `${d.name}: _id inválido`);
    assert.ok(!seen.has(d._id), `${d.name}: _id repetido`);
    seen.add(d._id);
    assert.ok(d._key?.endsWith(d._id), `${d.name}: _key`);
  }
}

test("packs: Moves válidos", { skip: !has }, () => {
  for (const pack of ["moves", "special-moves"]) {
    const docs = load(pack);
    checkIds(docs);
    for (const d of docs) {
      const s = d.system;
      assert.ok(s.moveType in PMP.types, `${d.name}: tipo ${s.moveType}`);
      assert.ok(s.category in PMP.moveCategories, `${d.name}: categoria`);
      assert.ok(s.activation.type in PMP.activationTypes, `${d.name}: ativação ${s.activation.type}`);
      assert.ok(s.attack in PMP.attackKinds, `${d.name}: ataque ${s.attack}`);
      assert.ok(s.area.shape in PMP.areaShapes, `${d.name}: área ${s.area.shape}`);
      for (const p of s.power) assert.ok(p in PMP.abilities, `${d.name}: atributo ${p}`);
      if (s.save.ability) assert.ok(s.save.ability in PMP.abilities, `${d.name}: teste ${s.save.ability}`);
      for (const c of s.effects.conditions) assert.ok(c.status in PMP.conditions, `${d.name}: condição ${c.status}`);
      for (const st of s.effects.stages) assert.ok(st.stat in PMP.stages, `${d.name}: estágio ${st.stat}`);
      for (const dice of Object.values(s.damage.tiers)) assert.match(dice, /^\d*d\d+([+-]\d+)?$/, `${d.name}: dado ${dice}`);
      assert.ok(Number.isInteger(s.pp.max) && s.pp.max >= 0, `${d.name}: PP`);
    }
  }
});

test("packs: espécies e Megas válidas", { skip: !has }, () => {
  for (const pack of ["species", "megas"]) {
    const docs = load(pack);
    checkIds(docs);
    for (const d of docs) {
      const s = d.system;
      assert.ok(s.types.length >= 1 && s.types.length <= 2, `${d.name}: tipos`);
      for (const t of s.types) assert.ok(t in PMP.types, `${d.name}: tipo ${t}`);
      assert.ok(s.size in PMP.sizes, `${d.name}: tamanho ${s.size}`);
      for (const k of s.skills) assert.ok(k in PMP.skills, `${d.name}: perícia ${k}`);
      for (const [k, v] of Object.entries(s.abilities)) assert.ok(Number.isInteger(v) && v >= 1 && v <= 30, `${d.name}: ${k}=${v}`);
      assert.ok(s.hp >= 1 && (s.hitDie === 0 || s.hitDie >= 2) && s.minLevel >= 1 && s.minLevel <= 20, `${d.name}: PV/dado/nível`);
    }
  }
});

test("packs: itens, TMs e criação de Treinador", { skip: !has }, () => {
  for (const pack of ["items", "tms"]) {
    const docs = load(pack);
    checkIds(docs);
    for (const d of docs) {
      assert.ok(d.system.category in PMP.gearCategories, `${d.name}: categoria ${d.system.category}`);
      assert.ok(Number.isInteger(d.system.price) && d.system.price >= 0, `${d.name}: preço`);
    }
  }
  for (const pack of ["class-features", "feats"]) {
    for (const d of load(pack)) assert.ok(d.system.uses.recovery in PMP.recoveryPeriods, `${d.name}: recarga`);
  }
  for (const d of load("specializations")) {
    assert.ok(d.system.pokemonType in PMP.types, `${d.name}: tipo`);
    for (const k of d.system.grantedSkills) assert.ok(k in PMP.skills, `${d.name}: perícia ${k}`);
  }
  for (const pack of ["regions", "origins"]) {
    for (const d of load(pack)) for (const k of d.system.grantedSkills) assert.ok(k in PMP.skills, `${d.name}: perícia ${k}`);
  }
});

test("packs: journals e tabelas", { skip: !has }, () => {
  for (const j of load("rules")) {
    assert.ok(j.pages.length > 0, `${j.name}: sem páginas`);
    for (const p of j.pages) assert.ok(p._key.includes(j._id), `${j.name}/${p.name}: _key`);
  }
  for (const t of load("tables")) {
    const [, faces] = t.formula.match(/1d(\d+)/);
    const covered = t.results.reduce((n, r) => n + (r.range[1] - r.range[0] + 1), 0);
    assert.equal(covered, Number(faces), `${t.name}: faixas cobrem o dado`);
  }
});

test("packs: dados corrigidos dos livros", { skip: !has }, () => {
  const species = load("species");
  const by = n => species.find(d => d.name === n);
  assert.equal(by("Shedinja").system.hp, 1);
  assert.equal(by("Shedinja").system.hitDie, 0);
  assert.equal(by("Arceus").system.abilities.str, 30);
  assert.deepEqual(by("Gloom").system.evolutions.map(e => e.to), ["Vileplume", "Bellossom"]);
  const moves = load("moves");
  for (const n of ["Thunderous Kick", "Jungle Healing"]) assert.ok(moves.some(m => m.name === n), n);
  const agility = moves.find(m => m.name === "Agility");
  assert.deepEqual(agility.system.effects.stages.map(s => [s.stat, s.value, s.target]), [["spe", 2, "self"]]);
  const megas = load("megas");
  for (const n of ["Mega Rayquaza", "Kyogre Primal", "Groudon Primal"]) assert.ok(megas.some(m => m.name === n), n);
  const beedrill = megas.find(m => m.name === "Mega Beedrill").flags["pokemon-mundo-perfeito"].mega.delta;
  assert.deepEqual(beedrill.abilityChoice, { value: 6, options: ["str", "dex"] });
});
