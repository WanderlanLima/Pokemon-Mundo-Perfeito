/**
 * Prender, fugir e trocar (texto do livro, "Fugindo" e os Moves/Passivas que prendem).
 *  - Fugir: ação; teste de DES contestado pela DES do oponente (empate = foge). Treinadores fogem em grupo
 *    (a maioria precisa passar). Run Away e Smoke Ball (selvagens) fogem sempre.
 *  - Preso: não foge nem é trocado pelo Treinador (Shed Shell deixa trocar, não fugir; Teleport sempre escapa).
 *    Trocas forçadas por Moves/itens/Passivas (Dragon Tail, Eject Button) não são impedidas pelo aprisionamento,
 *    mas Suction Cups e Ingrain impedem as forçadas por Moves de oponentes.
 */

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Passivas que prendem inimigos: alcance em metros; grounded = só quem está no chão; type = só desse tipo. */
export const TRAP_ABILITIES = Object.freeze({
  "arena-trap": { range: 15, grounded: true },
  "shadow-tag": { range: 18 },
  "magnet-pull": { range: 18, type: "steel" }
});

/**
 * A Passiva prende este alvo?
 * @param {string} key
 * @param {object} t {distance, types, grounded, keys: Passivas do alvo}
 */
export function abilityTraps(key, { distance = Infinity, types = [], grounded = true, keys = new Set() } = {}) {
  const spec = TRAP_ABILITIES[key];
  if (!spec || num(distance, Infinity) > spec.range) return false;
  if (types.includes("ghost")) return false;
  if (spec.grounded && !grounded) return false;
  if (spec.type && !types.includes(spec.type)) return false;
  // Shadow Tag não prende outro Pokémon com Shadow Tag.
  if (key === "shadow-tag" && keys.has("shadow-tag")) return false;
  return true;
}

/**
 * Moves que prendem. when: "hit" | "saveFail" | "use"; trap: impede fugir/trocar;
 * grapple: condição aplicada (grappled/restrained); escape: teste de FOR no início do turno do alvo;
 * endDamage: metade do nível (mín. 2) no fim do turno do alvo; endStages: estágios no fim do turno;
 * rounds: duração máxima; mutual: o usuário também fica preso; ghost: Fantasma é imune;
 * area: metros ao redor do usuário (Fairy Lock); self: só o usuário (Ingrain, No Retreat).
 */
export const TRAP_MOVES = Object.freeze({
  "mean-look": { when: "saveFail", trap: true, ghost: true },
  "block": { when: "use", trap: true, ghost: true },
  "spider-web": { when: "saveFail", trap: true, web: true },
  "thousand-waves": { when: "saveFail", trap: true },
  "spirit-shackle": { when: "hit", trap: true },
  "anchor-shot": { when: "hit", trap: true, grapple: "grappled", escape: true },
  "jaw-lock": { when: "hit", trap: true, grapple: "grappled", mutual: true },
  "octolock": { when: "saveFail", trap: true, grapple: "grappled", escape: true, endStages: { def: -1, spd: -1 } },
  "snap-trap": { when: "hit", trap: true, grapple: "grappled", escape: true, endDamage: true },
  "thunder-cage": { when: "hit", trap: true, grapple: "restrained", escape: true, endDamage: true, rounds: 5 },
  "bind": { when: "saveFail", grapple: "grappled", escape: true, endDamage: true },
  "wrap": { when: "saveFail", grapple: "grappled", escape: true, endDamage: true },
  "clamp": { when: "saveFail", grapple: "grappled", escape: true, endDamage: true },
  "fairy-lock": { when: "use", trap: true, ghost: true, area: 12, untilUserTurn: true },
  "ingrain": { when: "use", self: true, trap: true, noForced: true },
  "no-retreat": { when: "use", self: true, trap: true }
});

/** Dano de quem está preso (Bind, Snap Trap, Thunder Cage…): metade do nível, para cima, mínimo 2. */
export function trapDamage(level) {
  return Math.max(2, Math.ceil(num(level, 1) / 2));
}

/**
 * Pode fugir? Run Away e Smoke Ball (selvagem) sempre; preso, não.
 * @returns {{can:boolean, auto:boolean, reason:string|null}}
 */
export function fleeCheck({ trapped = null, runAway = false, smokeBall = false, wild = false } = {}) {
  if (runAway) return { can: true, auto: true, reason: "run-away" };
  if (smokeBall && wild) return { can: true, auto: true, reason: "smoke-ball" };
  if (trapped) return { can: false, auto: false, reason: trapped };
  return { can: true, auto: false, reason: null };
}

/** Pode ser trocado pelo Treinador? Shed Shell libera mesmo preso. */
export function switchCheck({ trapped = null, shedShell = false } = {}) {
  if (trapped && !shedShell) return { can: false, reason: trapped };
  return { can: true, reason: trapped && shedShell ? "shed-shell" : null };
}

/** Troca forçada por um Move do oponente (Roar, Whirlwind, Dragon Tail): Suction Cups e Ingrain impedem. */
export function forcedSwitchBlocked({ suctionCups = false, ingrain = false } = {}) {
  return suctionCups ? "suction-cups" : ingrain ? "ingrain" : null;
}

/** Fuga contestada: quem foge vence no empate. */
export const fleeWins = (fleer, opponent) => num(fleer) >= num(opponent);

/** Fuga em grupo dos Treinadores: a maioria precisa vencer. */
export function groupFleeWins(results = []) {
  const wins = results.filter(Boolean).length;
  return wins > results.length / 2;
}

/**
 * Trocas forçadas por Moves: wild = o alvo foge (nível igual/menor ou menor que o usuário);
 * trainer = o Treinador do alvo troca. when: "saveFail" | "hit". frighten: também fica Amedrontado (Roar).
 */
export const FORCE_SWITCH = Object.freeze({
  "roar": { when: "saveFail", wildLevel: "lte", frighten: true },
  "whirlwind": { when: "saveFail", wildLevel: "lt" },
  "dragon-tail": { when: "hit", wildLevel: "lt" },
  "circle-throw": { when: "hit", wildLevel: "lt" }
});

/** Em batalha selvagem, o alvo foge? */
export function wildFlees(id, { userLevel = 1, targetLevel = 1 } = {}) {
  const spec = FORCE_SWITCH[id];
  if (!spec) return false;
  return spec.wildLevel === "lte" ? num(targetLevel) <= num(userLevel) : num(targetLevel) < num(userLevel);
}

/** Baton Pass: efeitos contínuos que passam (Aqua Ring, Ingrain, Magnet Rise, Perish Song, Embargo, Lock-On/Mind Reader). */
export const BATON_CONT = Object.freeze(["aquaRing", "ingrain", "magnetRise", "perish", "embargo", "lockOn"]);
export function batonPassCont(cont = {}) {
  return Object.fromEntries(BATON_CONT.filter(k => cont[k]).map(k => [k, cont[k]]));
}

/** Baton Pass: o que passa para quem entra. */
export function batonPassData(stages = {}, statuses = []) {
  const s = Object.fromEntries(Object.entries(stages).filter(([, v]) => num(v) !== 0));
  return { stages: s, confused: new Set(statuses).has("confused") };
}
