import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/rules/index.mjs";

test("reprodução: CD pela Lealdade e restrições", () => {
  assert.equal(R.breedingDC(2), 16);
  assert.equal(R.breedingDC(3), 14);
  assert.equal(R.breedingDC(6), 10);
  assert.equal(R.breedingDC(1), null);
  const base = { trainer: "t", loyalty: 1, eggGroups: ["Campo"] };
  assert.equal(R.canBreed({ ...base, gender: "male" }, { ...base, gender: "female" }).dc, 16);
  assert.equal(R.canBreed({ ...base, gender: "male" }, { ...base, gender: "male" }).reason, "gender");
  assert.equal(R.canBreed({ ...base, gender: "male", loyalty: 0 }, { ...base, gender: "female" }).reason, "loyalty");
  assert.equal(R.canBreed({ ...base, gender: "male" }, { ...base, gender: "female", eggGroups: ["Água 1"] }).reason, "eggGroup");
  assert.ok(R.canBreed({ ...base, gender: "male" }, { ...base, isDitto: true, gender: "genderless", eggGroups: ["Ditto"] }).ok);
});

test("tempo de eclosão", () => {
  assert.equal(R.hatchTime(0.125), 125);
  assert.equal(R.hatchTime(0.5), 500);
  assert.equal(R.hatchTime(3), 800);
});

test("pesca", () => {
  assert.deepEqual(R.fishingDC("river", "old"), { dc: 10, advantage: true, guaranteed: false });
  assert.ok(R.fishingDC("river", "super").guaranteed);
  assert.equal(R.fishingDC("ocean", "good").dc, 20);
  assert.ok(R.reelSucceeded(2));
  assert.ok(!R.reelSucceeded(1));
  assert.ok(R.reelSucceeded(1, { critical: true }));
});
