/**
 * Efeitos especiais dos Moves (texto do livro): recuo, dreno, golpes múltiplos, recarga, carga,
 * proteção, troca do usuário, dano fixo, nocaute instantâneo e prioridade.
 * Chaves = identificador do Move (system.identifier).
 */

/* -------------------------------------------- */
/*  Recuo                                       */
/* -------------------------------------------- */

/** Fração do dano causado (arredondado para baixo). */
export const RECOIL = Object.freeze({
  "brave-bird": 1 / 3, "double-edge": 1 / 3, "flare-blitz": 1 / 3, "volt-tackle": 1 / 3, "wood-hammer": 1 / 3, "wave-crash": 1 / 3,
  "head-charge": 1 / 4, "submission": 1 / 4, "take-down": 1 / 4, "wild-charge": 1 / 4,
  "head-smash": 1 / 2
});
/** Metade do total rolado (acertando ou não). */
export const RECOIL_ROLLED = Object.freeze({ "light-of-ruin": 1 / 2 });
/** Dobro do nível (mínimo 4) ao usar. */
export const RECOIL_LEVEL = new Set(["chloroblast", "mind-blown", "steel-beam"]);

/**
 * Dano de recuo de quem usa o Move.
 * @param {string} id
 * @param {object} o {dealt: dano causado no total, rolled: total rolado, level, maxHp, hit, keys: Passivas}
 * @returns {{amount:number, blockedBy:string|null}}
 */
export function recoilAmount(id, { dealt = 0, rolled = 0, level = 1, maxHp = 0, hit = false, keys = new Set() } = {}) {
  let amount = 0;
  if (id === "struggle") return { amount: hit ? Math.floor(maxHp / 4) : 0, blockedBy: null };
  if (RECOIL[id]) amount = Math.floor(dealt * RECOIL[id]);
  else if (RECOIL_ROLLED[id]) amount = Math.floor(rolled * RECOIL_ROLLED[id]);
  else if (RECOIL_LEVEL.has(id)) amount = Math.max(4, 2 * level);
  if (amount <= 0) return { amount: 0, blockedBy: null };
  if (keys.has("rock-head")) return { amount: 0, blockedBy: "rock-head" };
  if (keys.has("magic-guard")) return { amount: 0, blockedBy: "magic-guard" };
  return { amount, blockedBy: null };
}

export function hasRecoil(id) {
  return id === "struggle" || !!RECOIL[id] || !!RECOIL_ROLLED[id] || RECOIL_LEVEL.has(id);
}

/* -------------------------------------------- */
/*  Dreno                                       */
/* -------------------------------------------- */

/** {f: fração, up: arredonda para cima, capLevel: máximo = nível × capLevel} */
export const DRAIN = Object.freeze({
  "absorb": { f: 1 / 2, up: true }, "bitter-blade": { f: 1 / 2, up: true }, "matcha-gotcha": { f: 1 / 2, up: true },
  "mega-drain": { f: 1 / 2 }, "giga-drain": { f: 1 / 2 }, "horn-leech": { f: 1 / 2 }, "leech-life": { f: 1 / 2 },
  "drain-punch": { f: 1 / 2 }, "draining-kiss": { f: 1 / 2 }, "dream-eater": { f: 1 / 2 },
  "oblivion-wing": { f: 3 / 4 },
  "parabolic-charge": { f: 1 / 2, capLevel: 5 }
});

/**
 * Cura do dreno sobre o dano causado (num alvo ou no total, no caso do Parabolic Charge).
 * Big Root soma 1d12 (passado já rolado em `bigRoot`).
 */
export function drainAmount(id, dealt, { level = 1, bigRoot = 0 } = {}) {
  const d = DRAIN[id];
  if (!d || dealt <= 0) return 0;
  let heal = d.up ? Math.ceil(dealt * d.f) : Math.floor(dealt * d.f);
  if (d.capLevel) heal = Math.min(heal, d.capLevel * level);
  return heal + (bigRoot || 0);
}

export const isDrain = id => !!DRAIN[id];

/* -------------------------------------------- */
/*  Golpes múltiplos                            */
/* -------------------------------------------- */

/** Rolam d8 depois do acerto (tabela: 1–3 +1, 4–6 +2, 7 +3, 8 +4). */
export const MULTI_D8 = new Set([
  "arm-thrust", "barrage", "bone-rush", "bullet-seed", "comet-punch", "double-slap", "fury-attack", "fury-swipes",
  "icicle-spear", "pin-missile", "rock-blast", "spike-cannon", "tail-slap", "water-shuriken", "scale-shot"
]);
/** Population Bomb: d20 (1–2 +0, 3–4 +1, 5–6 +2, 7 +3 … 12 +8, 13–20 +9). */
export const MULTI_D20 = new Set(["population-bomb"]);

export function extraHitsD8(r) {
  return r <= 3 ? 1 : r <= 6 ? 2 : r === 7 ? 3 : 4;
}
export function extraHitsD20(r) {
  if (r <= 2) return 0;
  if (r <= 4) return 1;
  if (r <= 6) return 2;
  if (r <= 12) return r - 4;
  return 9;
}

/**
 * Golpes extras de um Move de golpes múltiplos.
 * Skill Link: o máximo; Loaded Dice: no mínimo 4 golpes (3 extras).
 * @returns {number|null} null = não é Move de golpes múltiplos
 */
export function extraHits(id, roll, { skillLink = false, loadedDice = false } = {}) {
  let n;
  if (MULTI_D8.has(id)) n = skillLink ? 4 : extraHitsD8(roll);
  else if (MULTI_D20.has(id)) n = skillLink ? 9 : extraHitsD20(roll);
  else return null;
  if (loadedDice) n = Math.max(n, 3);
  return n;
}

export function multiHitDie(id) {
  return MULTI_D8.has(id) ? 8 : MULTI_D20.has(id) ? 20 : 0;
}

/**
 * Moves de vários ataques (cada um com rolagem própria; MOVE só no primeiro golpe, se acertar).
 * escalate: o 2º golpe rola o dobro dos dados, o 3º o triplo; um erro encerra (Triple Kick/Axel).
 * autoHit: acerta sem rolar (Tachyon Cutter). allCrit: um ataque, 3 golpes, todos críticos (Surging Strikes).
 */
export const FIXED_HITS = Object.freeze({
  "bonemerang": { hits: 2 }, "double-hit": { hits: 2 }, "double-iron-bash": { hits: 2 }, "double-kick": { hits: 2 },
  "dual-chop": { hits: 2 }, "gear-grind": { hits: 2 }, "twineedle": { hits: 2 }, "dragon-darts": { hits: 2 },
  "dual-wingbeat": { hits: 2 }, "twin-beam": { hits: 2 }, "triple-dive": { hits: 3 },
  "tachyon-cutter": { hits: 2, autoHit: true },
  "surging-strikes": { hits: 3, oneRoll: true, allCrit: true },
  "triple-kick": { hits: 3, escalate: true }, "triple-axel": { hits: 3, escalate: true }
});

/**
 * Quantos dados (em múltiplos dos dados do Move) os golpes depois do primeiro somam.
 * @param {object} spec FIXED_HITS[id]
 * @param {boolean[]} hits acerto de cada ataque, em ordem
 * @param {object} o {skillLink}
 * @returns {{landed:number, extraMult:number, firstHit:boolean}}
 */
export function fixedHitsDice(spec, hits = [], { skillLink = false } = {}) {
  if (!spec) return { landed: hits.filter(Boolean).length, extraMult: 0, firstHit: !!hits[0] };
  let seq = hits.slice(0, spec.hits);
  if (spec.escalate && skillLink && seq[0]) seq = Array(spec.hits).fill(true);
  if (spec.escalate) {
    const stop = seq.indexOf(false);
    if (stop >= 0) seq = seq.slice(0, stop);
    const landed = seq.length;
    // 1 + 2 + 3: os dados do primeiro já estão na rolagem principal.
    const total = (landed * (landed + 1)) / 2;
    return { landed, extraMult: Math.max(0, total - 1), firstHit: landed > 0 };
  }
  const landed = seq.filter(Boolean).length;
  // O primeiro acerto usa a rolagem principal; os demais somam os dados do Move.
  return { landed, extraMult: Math.max(0, landed - 1), firstHit: !!seq[0] };
}

/** Parental Bond: 1 dado a cada 4 do Move (mínimo 1). */
export function parentalBondDice(count) {
  return Math.max(1, Math.floor((Number(count) || 0) / 4));
}

/** "2d6" → {count:2, faces:6}. */
export function parseDice(dice) {
  const m = /(\d+)\s*d\s*(\d+)/i.exec(String(dice ?? ""));
  return m ? { count: Number(m[1]), faces: Number(m[2]) } : null;
}

/* -------------------------------------------- */
/*  Recarga, ação perdida e carga               */
/* -------------------------------------------- */

/** Ação e reações indisponíveis até o fim do próximo turno. */
export const RECHARGE = new Set([
  "blast-burn", "frenzy-plant", "giga-impact", "hydro-cannon", "hyper-beam", "prismatic-laser", "roar-of-time",
  "rock-wrecker", "eternabeam", "meteor-assault"
]);

/** "Abre mão de sua ação padrão em seu próximo turno." */
export const FORFEIT_ACTION = new Set([
  "protect", "detect", "spiky-shield", "king-s-shield", "baneful-bunker", "burning-bulwark", "obstruct", "silk-trap",
  "endure", "wide-guard", "quick-guard", "crafty-shield", "counter", "mirror-coat", "metal-burst", "powder"
]);

/**
 * Moves de dois turnos: o primeiro uso prepara (concentração ou fica invulnerável), o segundo executa.
 * sun: executa na hora sob sol intenso. invulnerable: fica fora de alcance enquanto prepara.
 */
export const CHARGE = Object.freeze({
  "solar-beam": { sun: true }, "solar-blade": { sun: true }, "meteor-beam": {}, "electro-shot": { rain: true },
  "razor-wind": {}, "skull-bash": {}, "sky-attack": {}, "freeze-shock": {}, "ice-burn": {}, "geomancy": {},
  "focus-punch": {},
  "fly": { invulnerable: true }, "dig": { invulnerable: true }, "dive": { invulnerable: true }, "bounce": { invulnerable: true },
  "phantom-force": { invulnerable: true }, "shadow-force": { invulnerable: true }
});

/**
 * O Move precisa de um turno de preparação agora?
 * @param {string} id
 * @param {object} o {weather, charging: flag atual {id, combat, round}, combat, round, powerHerb}
 * @returns {"prepare"|"release"|"instant"|null} null = não é Move de carga
 */
export function chargeStep(id, { weather = "", charging = null, combat = null, round = 0, powerHerb = false } = {}) {
  const spec = CHARGE[id];
  if (!spec) return null;
  if (charging?.id === id && charging.combat === combat && round > (charging.round ?? 0)) return "release";
  if (spec.sun && ["sun", "primalSun"].includes(weather)) return "instant";
  if (spec.rain && ["rain", "primalRain"].includes(weather)) return "instant";
  if (powerHerb && !spec.invulnerable) return "herb";
  return "prepare";
}

/** Sobem estágios ao preparar (o ganho fica no turno da preparação). */
export const PREP_STAGES = new Set(["meteor-beam", "skull-bash", "electro-shot"]);

/* -------------------------------------------- */
/*  Proteção                                    */
/* -------------------------------------------- */

/**
 * Moves de proteção. scope: "single" (Moves de alvo único), "singleDamage" (só os danosos),
 * "area" (Wide Guard), "priority" (Quick Guard), "status" (Crafty Shield), "damage" (Mat Block: danosos).
 * allies: metros do raio em que protege aliados. contact: punição a quem ataca corpo a corpo.
 */
export const PROTECT = Object.freeze({
  "protect": { scope: "single" }, "detect": { scope: "single" },
  "spiky-shield": { scope: "single", contact: { damage: "halfLevel" } },
  "baneful-bunker": { scope: "single", contact: { status: "poisoned" } },
  "burning-bulwark": { scope: "single", contact: { status: "burned" } },
  "silk-trap": { scope: "single", contact: { stages: { spe: -1 } } },
  "king-s-shield": { scope: "singleDamage", contact: { stages: { atk: -2 } } },
  "obstruct": { scope: "singleDamage", contact: { stages: { def: -2 } } },
  "wide-guard": { scope: "area", allies: 9, chainFree: true },
  "quick-guard": { scope: "priority", allies: 9, chainFree: true },
  "crafty-shield": { scope: "status", allies: 3, chainFree: true },
  "mat-block": { scope: "damage", allies: 4.5, chainFree: true, firstTurn: true, untilEnd: true }
});
/** Contam para a sequência (d6 por uso consecutivo). */
export const PROTECT_CHAIN = new Set([...Object.keys(PROTECT).filter(k => k !== "mat-block" && k !== "crafty-shield"), "endure", "max-guard"]);

/** Dados da sequência: uso em rodadas consecutivas → 1d6 por uso anterior bem-sucedido (máx. 6). */
export function protectChainDice(chain, { round = 0, combat = null, id = "" } = {}) {
  if (!chain || chain.combat !== combat || round !== (chain.round ?? -9) + 1) return 0;
  // Wide Guard e Quick Guard não perdem precisão seguidos deles mesmos.
  if (PROTECT[id]?.chainFree && ["wide-guard", "quick-guard"].includes(chain.id) && ["wide-guard", "quick-guard"].includes(id)) return 0;
  return Math.min(6, chain.count ?? 1);
}

/** A sequência passa se todos os d6 derem 5 ou 6. */
export function protectChainPasses(results = []) {
  return results.every(r => r >= 5);
}

/**
 * Uma proteção bloqueia este Move?
 * @param {string} id  Move de proteção ativo
 * @param {object} m   {area, damaging, status, priority, melee, ignoresProtect, attackerKeys:Set, self:bool, ally:bool}
 */
export function protectionBlocks(id, m = {}) {
  const spec = PROTECT[id];
  if (!spec || m.self) return false;
  // Unseen Fist e Piercing Drill: o corpo a corpo atravessa (exceto Max Guard).
  if (m.melee && (m.attackerKeys?.has?.("unseen-fist") || m.attackerKeys?.has?.("piercing-drill"))) return false;
  switch (spec.scope) {
    case "single": return !m.area && !m.ignoresProtect && !m.ally;
    case "singleDamage": return !m.area && !!m.damaging && !m.ignoresProtect && !m.ally;
    case "area": return !!m.area && !m.ally;
    case "priority": return (m.priority ?? 0) > 0 && !m.ally;
    case "status": return !!m.status && !m.ally;
    case "damage": return !!m.damaging && !m.ally;
    default: return false;
  }
}

/** Punição de quem atacou corpo a corpo uma proteção. */
export function protectContact(id, { attackerLevel = 1 } = {}) {
  const c = PROTECT[id]?.contact;
  if (!c) return null;
  if (c.damage === "halfLevel") return { damage: Math.max(2, Math.ceil(attackerLevel / 2)) };
  return { ...c };
}

/* -------------------------------------------- */
/*  Troca do usuário                            */
/* -------------------------------------------- */

/** Quando o treinador deve trocar o usuário: ao usar, ao acertar, ou se o alvo falhar no teste. */
export const SELF_SWITCH = Object.freeze({
  "u-turn": "use", "volt-switch": "use", "flip-turn": "hit", "parting-shot": "saveFail",
  "baton-pass": "use", "chilly-reception": "use", "shed-tail": "use"
});

/* -------------------------------------------- */
/*  Dano fixo e nocaute                         */
/* -------------------------------------------- */

/**
 * Dano fixo (não aumenta nem diminui; só a imunidade de tipo anula).
 * kind: flat (valor), levelProf (nível + Prof), psywave (d6), halfHp (metade dos PV atuais, máx. 2×nível),
 * gambit (PV do usuário; ele desmaia), counter (× dano recebido, máx. 5×nível; melee/ranged/any).
 */
export const FIXED_DAMAGE = Object.freeze({
  "dragon-rage": { kind: "flat", value: 8 }, "sonic-boom": { kind: "flat", value: 4 },
  "night-shade": { kind: "levelProf" }, "seismic-toss": { kind: "levelProf" },
  "psywave": { kind: "psywave" },
  "super-fang": { kind: "halfHp" }, "ruination": { kind: "halfHp" },
  "final-gambit": { kind: "gambit" },
  "counter": { kind: "counter", mult: 2, from: "melee" },
  "mirror-coat": { kind: "counter", mult: 2, from: "ranged" },
  "metal-burst": { kind: "counter", mult: 1.5, from: "any" },
  "endeavor": { kind: "endeavor" }
});

/**
 * Valor do dano fixo.
 * @param {string} id
 * @param {object} o {level, prof, d6, userHp, targetHp, received: {amount, melee}}
 */
export function fixedDamage(id, { level = 1, prof = 2, d6 = 0, userHp = 0, targetHp = 0, received = null } = {}) {
  const spec = FIXED_DAMAGE[id];
  if (!spec) return null;
  switch (spec.kind) {
    case "flat": return spec.value;
    case "levelProf": return level + prof;
    case "psywave": return d6 <= 2 ? Math.floor(level / 2) : d6 <= 4 ? level : level + Math.floor(level / 2);
    case "halfHp": return Math.min(Math.floor(targetHp / 2), 2 * level);
    case "gambit": return userHp;
    case "counter": {
      if (!received?.amount) return 0;
      if (spec.from === "melee" && !received.melee) return 0;
      if (spec.from === "ranged" && received.melee) return 0;
      return Math.min(Math.floor(received.amount * spec.mult), 5 * level);
    }
    case "endeavor": return Math.min(Math.max(0, targetHp - userHp), 5 * level);
    default: return 0;
  }
}

export const isFixedDamage = id => !!FIXED_DAMAGE[id];

/** Nocaute instantâneo: d20 ≥ 15, −1 na margem a cada 2 níveis acima; alvo de nível maior = falha. */
export const OHKO = new Set(["guillotine", "fissure", "horn-drill", "sheer-cold"]);
export function ohkoResult(d20, { level = 1, targetLevel = 1 } = {}) {
  if (targetLevel > level) return { fails: true, ko: false, need: 21 };
  const need = 15 - Math.floor((level - targetLevel) / 2);
  return { fails: false, ko: d20 >= need, need };
}

/** Nunca derrubam: o alvo fica com 1 PV. */
export const NON_LETHAL = new Set(["false-swipe", "hold-back"]);

/* -------------------------------------------- */
/*  Prioridade                                  */
/* -------------------------------------------- */

export const PRIORITY = Object.freeze({
  "accelerock": 1, "aqua-jet": 1, "bullet-punch": 1, "ice-shard": 1, "mach-punch": 1, "quick-attack": 1, "shadow-sneak": 1,
  "sucker-punch": 1, "vacuum-wave": 1, "water-shuriken": 1, "jet-punch": 1, "thunderclap": 1,
  "extreme-speed": 2, "first-impression": 2, "fake-out": 3
});

/** Prioridade do Move (Grassy Glide: 1 no Grassy Terrain). */
export function movePriority(id, { terrain = "" } = {}) {
  if (id === "grassy-glide") return terrain === "grassy" ? 1 : 0;
  return PRIORITY[id] ?? 0;
}
