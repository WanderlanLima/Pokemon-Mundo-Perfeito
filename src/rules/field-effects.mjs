/**
 * Efeitos de campo e de alvo da etapa 4: barreiras (Reflect, Light Screen, Aurora Veil), armadilhas de
 * área (Spikes, Stealth Rock, Toxic Spikes, Sticky Web), redemoinhos (Fire Spin…), Moves limitadores
 * (Taunt, Encore, Disable, Torment, Heal Block), Substitute, Leech Seed, Nightmare e Curse.
 */

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const halfLevel = level => Math.max(2, Math.ceil(num(level, 1) / 2));

/* -------------------------------------------- */
/*  Barreiras                                   */
/* -------------------------------------------- */

/** radius: raio máximo ampliado (m). Duram 5 rodadas (Light Clay: +3). */
export const BARRIERS = Object.freeze({
  "reflect": { melee: true, radius: 4.5 },
  "light-screen": { ranged: true, radius: 4.5 },
  "aurora-veil": { melee: true, ranged: true, radius: 6, weather: ["hail", "snow"] }
});
export const BARRIER_ROUNDS = 5;
export const barrierRounds = lightClay => BARRIER_ROUNDS + (lightClay ? 3 : 0);

/** Moves que ignoram e desfazem as barreiras. */
export const BARRIER_BREAKERS = new Set(["brick-break", "psychic-fangs", "raging-bull"]);

/**
 * Fator do dano contra quem está protegido: ½ (só o usuário) ou ⅔ (ampliado; reduz ⅓).
 * Críticos e Infiltrator ignoram; Reflect/Light Screen/Aurora Veil não se somam.
 * @param {object[]} barriers [{id, expanded}]
 */
export function barrierFactor(barriers = [], { melee = false, crit = false, infiltrator = false, breaker = false } = {}) {
  if (crit || infiltrator || breaker) return 1;
  let best = 1;
  for (const b of barriers) {
    const spec = BARRIERS[b.id];
    if (!spec || !(melee ? spec.melee : spec.ranged)) continue;
    best = Math.min(best, b.expanded ? 2 / 3 : 1 / 2);
  }
  return best;
}

/** Aurora Veil só com granizo ou neve (Cloud Nine / Air Lock fazem falhar). */
export function barrierAllowed(id, { weather = "", suppressed = false } = {}) {
  const spec = BARRIERS[id];
  if (!spec?.weather) return true;
  return !suppressed && spec.weather.includes(weather);
}

/* -------------------------------------------- */
/*  Armadilhas de área                          */
/* -------------------------------------------- */

/** kind: o efeito; os Moves de dano que criam a área usam o kind do Move de status. */
export const HAZARDS = Object.freeze({
  "spikes": { kind: "spikes" },
  "ceaseless-edge": { kind: "spikes", when: "hit" },
  "stealth-rock": { kind: "stealth-rock" },
  "stone-axe": { kind: "stealth-rock", when: "hit", self: true },
  "toxic-spikes": { kind: "toxic-spikes" },
  "sticky-web": { kind: "sticky-web" }
});
export const HAZARD_RADIUS = 6;
/** Cada Pokémon mantém até 2 áreas de cada tipo; a terceira apaga a mais antiga. */
export const HAZARD_MAX = 2;

/**
 * O que acontece com quem entra na área.
 * @returns {null|{damage?:number, type?:string, status?:string, stage?:object}}
 */
export function hazardEffect(kind, { level = 1, types = [], grounded = true, boots = false, magicGuard = false, power = 0 } = {}) {
  if (boots) return null;
  switch (kind) {
    case "spikes": return grounded && !magicGuard ? { damage: spikesDamage(level, power) } : null;
    case "stealth-rock": return magicGuard ? null : { damage: halfLevel(level), type: "rock" };
    case "toxic-spikes":
      if (!grounded) return null;
      // Venenoso no chão absorve a área.
      if (types.includes("poison")) return { absorb: true };
      return { status: power > 0 ? "badlyPoisoned" : "poisoned" };
    case "sticky-web": return grounded && !types.includes("flying") ? { stage: { spe: -1 } } : null;
    default: return null;
  }
}

/**
 * Fortalecer a área (ação): Spikes +3 m de raio e +½ do dano original por vez, no máximo 2 vezes
 * (dano = nível do alvo, mín. 2); Toxic Spikes +3 m uma vez, e passa a Gravemente Envenenado.
 */
export const HAZARD_STRENGTHEN = Object.freeze({ spikes: { max: 2, radius: 3 }, "toxic-spikes": { max: 1, radius: 3 } });
export function canStrengthen(kind, power = 0) {
  const s = HAZARD_STRENGTHEN[kind];
  return !!s && num(power) < s.max;
}
export function spikesDamage(level = 1, power = 0) {
  const base = halfLevel(level);
  const p = Math.max(0, Math.min(2, num(power)));
  return Math.min(Math.max(2, num(level, 1)), Math.ceil(base * (1 + p / 2)));
}

/**
 * Atravessou o círculo sem parar dentro (o segmento do movimento passa a menos de `r` do centro).
 * Pontos e raio na mesma unidade.
 */
export function segmentCrossesCircle(a, b, c, r) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + t * dx - c.x, py = a.y + t * dy - c.y;
  return px * px + py * py <= r * r;
}

/** Teleport: 9 m + 1,5 m por ponto de modificador de SAB. */
export const teleportRange = wisMod => 9 + 1.5 * Math.max(0, Math.floor(num(wisMod)));
/** Ally Switch: 15 m. Court Change: 18 m. */
export const ALLY_SWITCH_RANGE = 15;
export const COURT_CHANGE_RANGE = 18;

/** Moves que limpam áreas: raio em metros ao redor do usuário (0 = a área em que ele está). */
export const HAZARD_CLEARERS = Object.freeze({
  "rapid-spin": { radius: 0, free: true },
  "mortal-spin": { radius: 0, free: true },
  "defog": { radius: 15, barriers: true, terrain: true },
  "tidy-up": { radius: 15, substitute: true }
});

/** Redemoinhos (círculo de 1,5 m de diâmetro sob o alvo, 5 rodadas). */
export const VORTEX_MOVES = new Set(["fire-spin", "whirlpool", "sand-tomb", "infestation", "magma-storm"]);
export const VORTEX_ROUNDS = 5;
export const VORTEX_RADIUS = 0.75;

/** Ponto dentro de um círculo (metros). */
export const insideCircle = (distance, radius) => num(distance, Infinity) <= num(radius);

/** Entrou agora: estava fora e passou a estar dentro. */
export const entered = (before, after) => !before && !!after;

/* -------------------------------------------- */
/*  Moves limitadores                           */
/* -------------------------------------------- */

/** turns: quantos turnos do alvo dura. */
export const LIMIT_MOVES = Object.freeze({
  "taunt": { turns: 3 },
  "encore": { turns: 3 },
  "disable": { turns: 4 },
  "torment": { turns: null },
  "heal-block": { turns: 5 }
});

/**
 * Por que este Move está bloqueado (ou null).
 * @param {object} limits {taunt:{left}, encore:{move,left}, disable:{move,left}, torment:{}}
 * @param {object} m {id, damaging, last: id do último Move usado}
 */
export function limitBlocks(limits = {}, { id = "", damaging = false, last = "" } = {}) {
  if (id === "struggle") return null;
  if (limits.taunt && !damaging) return "taunt";
  if (limits.encore?.move && limits.encore.move !== id) return "encore";
  if (limits.disable?.move === id) return "disable";
  if (limits.torment && last && last === id) return "torment";
  return null;
}

/** Heal Block impede recuperar PV. */
export const healBlocked = limits => !!limits?.["heal-block"];

/* -------------------------------------------- */
/*  Substitute                                  */
/* -------------------------------------------- */

/** Custo e PV do escudo: 25% dos PV máximos (para baixo). Falha se já tem, ou se o custo derrubaria. */
export function substituteCost({ hp = 0, max = 1, active = false } = {}) {
  const cost = Math.floor(num(max) / 4);
  if (active || cost < 1 || num(hp) <= cost) return null;
  return cost;
}

/** O escudo absorve todo o dano externo; o que sobra quando quebra se dissipa. */
export function substituteAbsorb(shield, amount) {
  const left = Math.max(0, num(shield) - num(amount));
  return { left, broken: left === 0 };
}

/** Atravessa o escudo: Moves de som, Infiltrator, ou Moves marcados (Taunt…). */
export const bypassesSubstitute = ({ sound = false, infiltrator = false, ignores = false } = {}) => sound || infiltrator || ignores;

/* -------------------------------------------- */
/*  Dano no fim do turno                        */
/* -------------------------------------------- */

/** Leech Seed: metade do nível do alvo (mín. 2); Grama é imune. */
export function leechSeedDamage({ level = 1, types = [] } = {}) {
  return types.includes("grass") ? 0 : halfLevel(level);
}

/** Nightmare e Curse: o nível do alvo (mín. 2). */
export const levelDamage = level => Math.max(2, num(level, 1));

/** Custo do Curse (Fantasma): o dobro do nível (mín. 4); falha contra alvo de nível maior. */
export function curseCost({ userLevel = 1, targetLevel = 1 } = {}) {
  if (num(targetLevel) > num(userLevel)) return null;
  return Math.max(4, 2 * num(userLevel, 1));
}
