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
