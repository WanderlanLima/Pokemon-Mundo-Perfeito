/**
 * Efeitos secundários dos Moves (condições e mudanças de estágio): quando disparam.
 * Gatilhos (vindos do texto do livro, tools/extract/parse_moves.py):
 *  - auto: ao usar o Move (Swords Dance, Overheat, Close Combat);
 *  - hit: ao acertar o ataque;  - attackNatural {min}: natural ≥ min no acerto (e o ataque acertou);
 *  - saveFail: o alvo falhou no teste;  - saveNatural {max}: natural ≤ max no teste do alvo;
 *  - manual: depende de algo fora do Move (quem ataca a proteção, quem entra na armadilha…) — só pelo botão.
 * Alvo: "self" (quem usa) ou "target" (os alvos).
 */

/** Versão dos dados de efeitos dos compêndios; itens mais antigos usam os efeitos do compêndio. */
export const EFFECTS_VERSION = 4;

/**
 * Serene Grace: dobra a faixa de naturais (19–20 → 17–20; natural ≤ 2 → ≤ 4).
 * @returns {object} gatilho ajustado
 */
export function widenTrigger(trigger = {}, double = false) {
  if (!double) return trigger;
  if (trigger.kind === "attackNatural") {
    const size = 21 - (Number(trigger.min) || 20);
    return { ...trigger, min: Math.max(2, 21 - 2 * size) };
  }
  if (trigger.kind === "saveNatural") return { ...trigger, max: Math.min(19, 2 * (Number(trigger.max) || 1)) };
  return trigger;
}

/**
 * O gatilho dispara nesta fase?
 * @param {object} trigger {kind, min, max}
 * @param {"use"|"attack"|"save"} phase
 * @param {object} row  attack: {hit, natural}; save: {success, natural}
 */
export function triggerFires(trigger = {}, phase, row = {}) {
  switch (trigger.kind) {
    case "auto": return phase === "use";
    case "hit": return phase === "attack" && !!row.hit;
    case "attackNatural": return phase === "attack" && !!row.hit && Number(row.natural) >= (Number(trigger.min) || 21);
    case "saveFail": return phase === "save" && !row.success;
    case "saveNatural": return phase === "save" && Number(row.natural) <= (Number(trigger.max) || 0);
    default: return false;
  }
}

/**
 * Efeitos que disparam numa fase.
 * @param {{conditions:object[], stages:object[]}} effects
 * @param {"use"|"attack"|"save"} phase
 * @param {object[]} rows  por alvo: {uuid, hit?, natural?, success?}; na fase "use", os alvos do card
 * @param {object} [opts] {sereneGrace}
 * @returns {{self:{conditions:number[], stages:number[]}, targets:{uuid:string, conditions:number[], stages:number[]}[]}}
 *   índices em effects.conditions / effects.stages
 */
export function dueEffects(effects, phase, rows = [], { sereneGrace = false, env = null } = {}) {
  const out = { self: { conditions: [], stages: [] }, targets: [] };
  const lists = [["conditions", effects?.conditions ?? []], ["stages", effects?.stages ?? []]];
  for (const [kind, list] of lists) {
    list.forEach((e, i) => {
      if (!envMatches(e, env)) return;
      const trig = widenTrigger(e.trigger ?? { kind: "manual" }, sereneGrace);
      if ((e.target ?? "target") === "self") {
        // No usuário: dispara uma vez se algum alvo cumprir (ou ao usar).
        const fires = phase === "use" ? triggerFires(trig, "use") : rows.some(r => triggerFires(trig, phase, r));
        if (fires) out.self[kind].push(i);
        return;
      }
      for (const r of rows) {
        if (!triggerFires(trig, phase, r)) continue;
        let t = out.targets.find(x => x.uuid === r.uuid);
        if (!t) out.targets.push(t = { uuid: r.uuid, conditions: [], stages: [] });
        t[kind].push(i);
      }
    });
  }
  return out;
}

/** Algum efeito na lista? */
export function hasDue(due) {
  return !!due && (due.self.conditions.length + due.self.stages.length + due.targets.reduce((n, t) => n + t.conditions.length + t.stages.length, 0)) > 0;
}

/** Junta duas listas de efeitos devidos. */
export function mergeDue(a, b) {
  const out = { self: { conditions: [...new Set([...(a?.self.conditions ?? []), ...(b?.self.conditions ?? [])])], stages: [...new Set([...(a?.self.stages ?? []), ...(b?.self.stages ?? [])])] }, targets: [] };
  for (const t of [...(a?.targets ?? []), ...(b?.targets ?? [])]) {
    let x = out.targets.find(y => y.uuid === t.uuid);
    if (!x) out.targets.push(x = { uuid: t.uuid, conditions: [], stages: [] });
    x.conditions = [...new Set([...x.conditions, ...t.conditions])];
    x.stages = [...new Set([...x.stages, ...t.stages])];
  }
  return out;
}

/** Efeito que fica só no botão (a automação não aplica). */
export function isManual(e) {
  return !e?.trigger || e.trigger.kind === "manual";
}

/** O efeito depende de uma rolagem (tabela)? */
export function needsRoll(effect) {
  return (effect?.roll?.die ?? 0) > 0;
}

/** A rolagem cai na faixa do efeito? (sem rolagem: sempre) */
export function rollPasses(effect, result) {
  if (!needsRoll(effect)) return true;
  const { min = 1, max = effect.roll.die } = effect.roll;
  return result >= (min || 1) && result <= (max || effect.roll.die);
}

/* -------------------------------------------- */
/*  Secret Power e Acupressure                  */
/* -------------------------------------------- */

/** Ambientes do Secret Power (tabela do livro). Terrenos de batalha decidem antes do ambiente da cena. */
export const SECRET_POWER_ENVS = Object.freeze(["building", "cave", "sand", "water", "snow", "volcano", "grass", "ultra"]);

/** Ambiente efetivo: Electric/Grassy/Misty/Psychic Terrain > ambiente escolhido para a cena. */
export function secretPowerEnv({ terrain = "", scene = "" } = {}) {
  if (["electric", "grassy", "misty", "psychic"].includes(terrain)) return terrain;
  return SECRET_POWER_ENVS.includes(scene) ? scene : null;
}

/** O efeito vale neste ambiente? (efeitos sem `env` valem sempre; com `env`, só no ambiente listado) */
export function envMatches(effect, env) {
  const list = String(effect?.env ?? "").split(",").map(s => s.trim()).filter(Boolean);
  return !list.length || (!!env && list.includes(env));
}

/** Acupressure: d8 → atributo (+2); 8 ou atributo já em +6 = rolar de novo (null). */
const ACUPRESSURE = ["atk", "spa", "def", "spd", "spe", "acc", "eva"];
export function acupressurePick(d8, stages = {}) {
  const stat = ACUPRESSURE[d8 - 1];
  if (!stat || (stages[stat] ?? 0) >= 6) return null;
  return stat;
}

/** Todos os atributos do Acupressure no máximo? (não há o que rolar) */
export function acupressureMaxed(stages = {}) {
  return ACUPRESSURE.every(k => (stages[k] ?? 0) >= 6);
}
