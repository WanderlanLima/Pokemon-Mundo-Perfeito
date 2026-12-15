import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.game = { i18n: { localize: k => k, format: k => k } };
const { itemArtUpdates, replaceableImg } = await import("../src/helpers/item-shop.mjs");

const byId = new Map([["great-ball", "systems/x/assets/items/great-ball.png"]]);
const byName = new Map([["poção", "systems/x/assets/items/potion.png"], ["great ball", "systems/x/assets/items/great-ball.png"]]);

test("troca só imagens padrão de itens do compêndio", () => {
  const items = [
    { _id: "1", type: "gear", name: "Great Ball", img: "icons/svg/target.svg", system: { identifier: "great-ball" } },
    { _id: "2", type: "gear", name: "Poção", img: "icons/consumables/potions/potion-tube-corked-red.webp", system: {} },
    { _id: "3", type: "gear", name: "Poção", img: "worlds/meu/poção-custom.png", system: {} },
    { _id: "4", type: "gear", name: "Item inventado", img: "icons/svg/item-bag.svg", system: {} },
    { _id: "5", type: "move", name: "Great Ball", img: "icons/svg/target.svg", system: {} },
    { _id: "6", type: "gear", name: "Great Ball", img: "systems/x/assets/items/great-ball.png", system: { identifier: "great-ball" } }
  ];
  assert.deepEqual(itemArtUpdates(items, byId, byName), [
    { _id: "1", img: "systems/x/assets/items/great-ball.png" },
    { _id: "2", img: "systems/x/assets/items/potion.png" }
  ]);
});

test("imagens substituíveis", () => {
  assert.equal(replaceableImg(""), true);
  assert.equal(replaceableImg("icons/svg/item-bag.svg"), true);
  assert.equal(replaceableImg("systems/x/assets/items/potion.png"), false);
  assert.equal(replaceableImg("worlds/w/a.png"), false);
});
