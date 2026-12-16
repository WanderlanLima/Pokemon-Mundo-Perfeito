/**
 * Carrega todos os módulos do sistema com um "Foundry" falso (Proxy) para pegar erros de
 * avaliação no carregamento (nomes indefinidos, classes mal formadas etc.).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function stub(name = "stub") {
  const fn = function () {};
  return new Proxy(fn, {
    get(target, prop) {
      if (prop === Symbol.toPrimitive) return () => name;
      if (prop === "prototype") return target.prototype;
      if (prop === Symbol.hasInstance) return () => false;
      if (prop === "then") return undefined;
      return stub(`${name}.${String(prop)}`);
    },
    apply() { return class extends fn {}; },
    construct() { return stub(`new ${name}`); }
  });
}

test("todos os módulos de src/ carregam", async () => {
  globalThis.foundry = stub("foundry");
  globalThis.Hooks = { once() {}, on() {}, call() {}, callAll() {} };
  globalThis.CONFIG = {};
  globalThis.game = stub("game");
  globalThis.Actor = class {};
  globalThis.Item = class {};
  globalThis.Combat = class {};
  globalThis.ChatMessage = stub("ChatMessage");
  globalThis.Handlebars = stub("Handlebars");
  const files = [];
  const walk = d => fs.readdirSync(d).forEach(f => {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith(".mjs")) files.push(p);
  });
  walk(path.resolve("src"));
  for (const f of files) {
    await assert.doesNotReject(import(pathToFileURL(f).href), `falhou ao carregar ${f}`);
  }
  assert.ok(files.length > 30);
});

test("Mega: deslocamentos (todos, metade, voo, nado)", async () => {
  const { megaMovementChanges } = await import(pathToFileURL(path.resolve("src/helpers/battle-forms.mjs")).href);
  const asMap = list => Object.fromEntries(list.map(c => [c.key.split(".").pop(), Number(c.value)]));
  const mov = { walk: 9, swim: 6, fly: 0, climb: 0, burrow: 0 };
  // "+15 pés (4,5 m) em todos os seus deslocamentos": só nos que já existem
  assert.deepEqual(asMap(megaMovementChanges(mov, { speed: 4.5 })), { walk: 13.5, swim: 10.5 });
  // reduzido pela metade (arredonda para baixo em quadrados de 1,5 m)
  assert.deepEqual(asMap(megaMovementChanges(mov, { speedMult: 0.5 })), { walk: 4.5, swim: 3 });
  // voo igual à caminhada; perde o nado
  assert.deepEqual(asMap(megaMovementChanges(mov, { fly: "walk", noSwim: true })), { swim: 0, fly: 9 });
  assert.deepEqual(asMap(megaMovementChanges(mov, { fly: 12 })), { fly: 12 });
});
