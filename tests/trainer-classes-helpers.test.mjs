/** helpers/trainer-classes.mjs com um Foundry simulado: efeitos que chegam ao Pokémon. */
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

let setting = true;
globalThis.game = { settings: { get: () => setting }, actors: [] };
globalThis.foundry = { utils: { escapeHTML: s => s } };
const { pokemonEffects, effectsFor } = await import(pathToFileURL(path.resolve("src/helpers/trainer-classes.mjs")).href);

const trainer = (ids, flags = {}) => ({
  type: "trainer",
  system: { abilities: { wis: { mod: 2 }, cha: { mod: 3 } }, details: { level: 6 } },
  items: ids.map(id => ({ type: "feature", system: { identifier: id } })),
  getFlag: (scope, key) => flags[key]
});
const pokemon = t => ({ system: { trainerActor: t } });

test("Pokémon recebe os passivos e o efeito ativo do Treinador", () => {
  const t = trainer(["treinador-as", "mente"], { teamBuff: { label: "Mentor", ac: 3, attack: 0 } });
  const fx = pokemonEffects(pokemon(t));
  assert.equal(fx.attack, 1);
  assert.equal(fx.damage, 1);
  assert.equal(fx.ac, 3);
  assert.equal(fx.wisSave, 2);
  assert.equal(fx.buff.label, "Mentor");
});

test("sem Treinador ou com a automação desligada, nada muda", () => {
  assert.equal(pokemonEffects(pokemon(null)).attack, 0);
  setting = false;
  const fx = pokemonEffects(pokemon(trainer(["treinador-as"], { teamBuff: { label: "x", attack: 5 } })));
  assert.equal(fx.attack, 0);
  assert.equal(fx.buff, null);
  assert.equal(effectsFor(trainer(["colecionador-pokemon"])).captureProfMult, 2);
  setting = true;
});
