import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../src/rules/move-effects.mjs";

const trig = (kind, min = 0, max = 0) => ({ kind, min, max });

test("gatilhos por fase", () => {
  assert.ok(E.triggerFires(trig("auto"), "use"));
  assert.ok(!E.triggerFires(trig("auto"), "attack", { hit: true }));
  assert.ok(E.triggerFires(trig("hit"), "attack", { hit: true }));
  assert.ok(!E.triggerFires(trig("hit"), "attack", { hit: false }));
  assert.ok(E.triggerFires(trig("attackNatural", 17), "attack", { hit: true, natural: 17 }));
  assert.ok(!E.triggerFires(trig("attackNatural", 17), "attack", { hit: true, natural: 16 }));
  assert.ok(!E.triggerFires(trig("attackNatural", 17), "attack", { hit: false, natural: 19 })); // errou
  assert.ok(E.triggerFires(trig("saveFail"), "save", { success: false }));
  assert.ok(!E.triggerFires(trig("saveFail"), "save", { success: true }));
  assert.ok(E.triggerFires(trig("saveNatural", 0, 2), "save", { success: true, natural: 2 }));
  assert.ok(!E.triggerFires(trig("saveNatural", 0, 2), "save", { natural: 3 }));
  assert.ok(!E.triggerFires(trig("manual"), "use"));
  assert.ok(!E.triggerFires(undefined, "use"));
});

test("Serene Grace dobra as faixas", () => {
  assert.equal(E.widenTrigger(trig("attackNatural", 19), true).min, 17);
  assert.equal(E.widenTrigger(trig("attackNatural", 15), true).min, 9);
  assert.equal(E.widenTrigger(trig("attackNatural", 11), true).min, 2);
  assert.equal(E.widenTrigger(trig("saveNatural", 0, 2), true).max, 4);
  assert.equal(E.widenTrigger(trig("saveFail"), true).kind, "saveFail");
  assert.equal(E.widenTrigger(trig("attackNatural", 19), false).min, 19);
});

test("efeitos devidos: alvo por linha, usuário uma vez", () => {
  // Fire Fang: queima e atordoa com 19–20; Ancient Power: +1 em tudo no usuário com 19–20.
  const effects = {
    conditions: [
      { status: "burned", target: "target", trigger: trig("attackNatural", 19) },
      { status: "stunned", target: "target", trigger: trig("attackNatural", 19) }
    ],
    stages: [
      { stat: "atk", value: 1, target: "self", trigger: trig("attackNatural", 19) },
      { stat: "spe", value: 1, target: "self", trigger: trig("hit") }
    ]
  };
  const rows = [{ uuid: "a", hit: true, natural: 19 }, { uuid: "b", hit: false, natural: 19 }];
  const due = E.dueEffects(effects, "attack", rows);
  assert.deepEqual(due.targets, [{ uuid: "a", conditions: [0, 1], stages: [] }]);
  assert.deepEqual(due.self, { conditions: [], stages: [0, 1] });
  assert.ok(E.hasDue(due));
  const none = E.dueEffects(effects, "attack", [{ uuid: "a", hit: true, natural: 12 }]);
  assert.deepEqual(none.targets, []);
  assert.deepEqual(none.self.stages, [1]);
  assert.ok(!E.hasDue(E.dueEffects(effects, "attack", [{ uuid: "a", hit: false, natural: 5 }])));
  // Serene Grace: 17 passa a contar.
  assert.equal(E.dueEffects(effects, "attack", [{ uuid: "a", hit: true, natural: 17 }], { sereneGrace: true }).targets[0].conditions.length, 2);
});

test("efeitos ao usar e na falha do teste", () => {
  const overheat = { conditions: [], stages: [{ stat: "spa", value: -2, target: "self", trigger: trig("auto") }] };
  assert.deepEqual(E.dueEffects(overheat, "use", [{ uuid: "x" }]).self.stages, [0]);
  assert.ok(!E.hasDue(E.dueEffects(overheat, "attack", [{ uuid: "x", hit: true, natural: 20 }])));
  const growl = { conditions: [], stages: [{ stat: "atk", value: -1, target: "target", trigger: trig("saveFail") }] };
  const d = E.dueEffects(growl, "save", [{ uuid: "a", success: false, natural: 4 }, { uuid: "b", success: true, natural: 15 }]);
  assert.deepEqual(d.targets, [{ uuid: "a", conditions: [], stages: [0] }]);
  // Itens antigos: estágio sem gatilho fica no botão.
  assert.ok(E.isManual({ stat: "atk", value: 1 }));
  assert.ok(!E.hasDue(E.dueEffects({ conditions: [], stages: [{ stat: "atk", value: 1, target: "self" }] }, "use", [])));
});

test("juntar efeitos devidos", () => {
  const a = { self: { conditions: [], stages: [0] }, targets: [{ uuid: "t", conditions: [0], stages: [] }] };
  const b = { self: { conditions: [], stages: [0, 1] }, targets: [{ uuid: "t", conditions: [0, 1], stages: [2] }, { uuid: "u", conditions: [], stages: [1] }] };
  const m = E.mergeDue(a, b);
  assert.deepEqual(m.self.stages, [0, 1]);
  assert.deepEqual(m.targets, [{ uuid: "t", conditions: [0, 1], stages: [2] }, { uuid: "u", conditions: [], stages: [1] }]);
});

test("dados extraídos do livro (moves.json)", async () => {
  const { readFile } = await import("node:fs/promises");
  const moves = JSON.parse(await readFile(new URL("../tools/extract/output/moves.json", import.meta.url), "utf8"));
  const by = Object.fromEntries(moves.map(m => [m.id, m.effects]));
  const st = (id, i = 0) => { const s = by[id].stages[i]; return [s.stat, s.value, s.target, s.trigger.kind, s.trigger.min || s.trigger.max]; };
  assert.deepEqual(st("crunch"), ["def", -1, "target", "attackNatural", 17]);
  assert.deepEqual(st("overheat"), ["spa", -2, "self", "auto", 0]);
  assert.deepEqual(st("close-combat"), ["spd", -1, "self", "auto", 0]);
  assert.deepEqual(st("growl"), ["atk", -1, "target", "saveFail", 0]);
  assert.deepEqual(st("bug-buzz"), ["spd", -1, "target", "saveNatural", 2]);
  assert.deepEqual(st("swords-dance"), ["atk", 2, "self", "auto", 0]);
  assert.deepEqual(st("flame-charge"), ["spe", 1, "self", "hit", 0]);
  assert.deepEqual(st("minimize"), ["eva", 2, "self", "auto", 0]);
  assert.deepEqual(st("mud-shot"), ["spe", -1, "target", "saveFail", 0]);
  const cd = (id, i = 0) => { const c = by[id].conditions[i]; return [c.status, c.target, c.trigger.kind, c.trigger.min || c.trigger.max]; };
  assert.deepEqual(cd("fire-fang", 1), ["stunned", "target", "attackNatural", 19]);
  assert.deepEqual(cd("blizzard"), ["frozen", "target", "saveNatural", 2]);
  assert.deepEqual(cd("thunder-wave"), ["paralyzed", "target", "saveFail", 0]);
  assert.deepEqual(cd("outrage"), ["confused", "self", "manual", 0]);
  assert.deepEqual(cd("baneful-bunker"), ["poisoned", "target", "manual", 0]);
  assert.equal(by["dream-eater"].conditions.length, 0);
});

test("efeitos por tabela (Tri Attack, Diamond Storm)", async () => {
  const { readFile } = await import("node:fs/promises");
  const moves = JSON.parse(await readFile(new URL("../tools/extract/output/moves.json", import.meta.url), "utf8"));
  const tri = moves.find(m => m.id === "tri-attack").effects.conditions;
  const pick = n => tri.filter(c => E.rollPasses(c, n)).map(c => c.status);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(n => pick(n)[0]), ["burned", "burned", "frozen", "frozen", "paralyzed", "paralyzed"]);
  assert.ok(tri.every(c => c.trigger.kind === "attackNatural" && c.trigger.min === 17));
  const ds = moves.find(m => m.id === "diamond-storm").effects.stages[0];
  assert.deepEqual([1, 2, 3, 4].map(n => E.rollPasses(ds, n)), [false, false, true, true]);
  assert.ok(E.rollPasses({ stat: "atk", value: 1 }, 1));
  assert.ok(!E.needsRoll({ roll: { die: 0 } }));
});

test("Secret Power pelo ambiente", async () => {
  const { readFile } = await import("node:fs/promises");
  const moves = JSON.parse(await readFile(new URL("../tools/extract/output/moves.json", import.meta.url), "utf8"));
  const sp = moves.find(m => m.id === "secret-power").effects;
  assert.equal(E.secretPowerEnv({ terrain: "grassy", scene: "cave" }), "grassy");
  assert.equal(E.secretPowerEnv({ scene: "cave" }), "cave");
  assert.equal(E.secretPowerEnv({ scene: "" }), null);
  const row = [{ uuid: "a", hit: true, natural: 15 }];
  const pick = env => {
    const d = E.dueEffects(sp, "attack", row, { env });
    const t = d.targets[0] ?? { conditions: [], stages: [] };
    return [...t.conditions.map(i => sp.conditions[i].status), ...t.stages.map(i => `${sp.stages[i].stat}${sp.stages[i].value}`)];
  };
  assert.deepEqual(pick("cave"), ["stunned"]);
  assert.deepEqual(pick("electric"), ["paralyzed"]);
  assert.deepEqual(pick("building"), ["paralyzed"]);
  assert.deepEqual(pick("grassy"), ["drowsy"]);
  assert.deepEqual(pick("water"), ["atk-1"]);
  assert.deepEqual(pick("misty"), ["spa-1"]);
  assert.deepEqual(pick(null), []);
  assert.deepEqual(E.dueEffects(sp, "attack", [{ uuid: "a", hit: true, natural: 14 }], { env: "cave" }).targets, []);
  // Efeitos sem ambiente valem sempre.
  assert.ok(E.envMatches({ stat: "atk" }, null));
});

test("Acupressure", () => {
  assert.equal(E.acupressurePick(1, {}), "atk");
  assert.equal(E.acupressurePick(7, {}), "eva");
  assert.equal(E.acupressurePick(8, {}), null);
  assert.equal(E.acupressurePick(1, { atk: 6 }), null);
  assert.ok(E.acupressureMaxed({ atk: 6, spa: 6, def: 6, spd: 6, spe: 6, acc: 6, eva: 6 }));
  assert.ok(!E.acupressureMaxed({ atk: 6 }));
});
