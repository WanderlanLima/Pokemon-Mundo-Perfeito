import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/rules/switching.mjs";

test("toMeters converte cenas em pés", () => {
  assert.equal(S.toMeters(60, "ft"), 18);
  assert.equal(S.toMeters(18, "m"), 18);
  assert.equal(S.toMeters(null, "m"), null);
});

test("recallWarnings: alcance de 18 m e primeiro turno completo", () => {
  assert.deepEqual(S.recallWarnings({ distance: 18 }), []);
  assert.deepEqual(S.recallWarnings({ distance: 19.5 }), ["tooFar"]);
  assert.deepEqual(S.recallWarnings({ distance: null, firstTurnDone: false }), ["tooEarly"]);
  // Desmaiado pode ser trocado a qualquer momento (mas ainda precisa do alcance).
  assert.deepEqual(S.recallWarnings({ distance: 30, fainted: true, firstTurnDone: false }), ["tooFar"]);
  assert.deepEqual(S.recallWarnings({ firstTurnDone: null }), []);
});

test("switchPlan segue o livro", () => {
  assert.deepEqual(S.switchPlan({ inCombat: false }), { action: "none", entry: "now", reroll: false });
  assert.deepEqual(S.switchPlan({ inCombat: true }), { action: "action", entry: "now", reroll: false });
  assert.deepEqual(S.switchPlan({ inCombat: true, replacing: true }), { action: "action", entry: "keep", reroll: true });
  assert.deepEqual(S.switchPlan({ inCombat: true, replacing: true, quick: true }), { action: "bonus", entry: "keep", reroll: true });
  assert.deepEqual(S.switchPlan({ inCombat: true, replacing: true, replacedFainted: true, quick: true }), { action: "free", entry: "nextRound", reroll: false });
});

test("freeCellNear acha a casa livre mais próxima", () => {
  const o = { col: 5, row: 5 };
  assert.deepEqual(S.freeCellNear(o, new Set(["5,5"]), 3), { col: 6, row: 5 });
  // Direita ocupada: vai para baixo-direita (próximo no sentido horário).
  assert.deepEqual(S.freeCellNear(o, new Set(["5,5", "6,5"]), 3), { col: 6, row: 6 });
  // Anel 1 cheio: anel 2.
  const ring1 = new Set(["5,5"]);
  for (let c = 4; c <= 6; c++) for (let r = 4; r <= 6; r++) ring1.add(`${c},${r}`);
  assert.deepEqual(S.freeCellNear(o, ring1, 3), { col: 7, row: 5 });
  assert.equal(S.freeCellNear(o, ring1, 1), null);
  // Token 2×2 precisa de 4 casas livres.
  const big = S.freeCellNear(o, new Set(["5,5", "6,6"]), 3, 2);
  for (const k of [`${big.col},${big.row}`, `${big.col + 1},${big.row}`, `${big.col},${big.row + 1}`, `${big.col + 1},${big.row + 1}`]) {
    assert.ok(!["5,5", "6,6"].includes(k));
  }
});

test("tokenCells", () => {
  assert.deepEqual(S.tokenCells({ x: 100, y: 200, width: 2, height: 1 }, 100), ["1,2", "2,2"]);
});
