/**
 * Habilidades Passivas dos Pokémon — combate direto (dano, imunidades, redução, reações ao corpo a corpo, crítico).
 * Funções puras: recebem identificadores (slug do compêndio, ex.: "dragon-s-maw") e o contexto numérico.
 *
 * Convenções do sistema (mesmas dos itens segurados):
 *  - "Para cada 2 dados, +1 dado do mesmo tipo (resto: +¼ do dado)" = 2 Pontos de Amplificação;
 *  - "role os dados duas vezes e fique com o maior" = 1 Ponto de Amplificação;
 *  - "role duas vezes e fique com o menor" = 1 Ponto de Redução;
 *  - "metade do dano" = uma metade a mais no passo de redução.
 */
import { NON_VOLATILE } from "./conditions.mjs";
import { typeMultiplier } from "./types.mjs";
import { isPunchMove, isPowderMove } from "./held-items.mjs";
import { maxOf, parseDice } from "./damage.mjs";

const lc = s => String(s ?? "").trim().toLowerCase();
const listSet = list => new Set(list.map(lc));
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/* -------------------------------------------- */
/*  Listas de Moves                             */
/* -------------------------------------------- */

/** Moves baseados em som (Soundproof, Punk Rock, Liquid Voice). */
export const SOUND_MOVES = listSet([
  "Alluring Voice", "Boomburst", "Bug Buzz", "Chatter", "Clanging Scales", "Clangorous Soul", "Clangorous Soulblaze", "Confide",
  "Disarming Voice", "Echoed Voice", "Eerie Spell", "Grass Whistle", "Growl", "Heal Bell", "Howl", "Hyper Voice", "Metal Sound",
  "Noble Roar", "Overdrive", "Parting Shot", "Perish Song", "Psychic Noise", "Relic Song", "Roar", "Round", "Screech", "Sing",
  "Snarl", "Snore", "Sparkling Aria", "Supersonic", "Torch Song", "Uproar"
]);
/** Moves de vento (Wind Power, Wind Rider). */
export const WIND_MOVES = listSet([
  "Aeroblast", "Air Cutter", "Bleakwind Storm", "Blizzard", "Fairy Wind", "Gust", "Heat Wave", "Hurricane", "Icy Wind",
  "Petal Blizzard", "Sandsear Storm", "Springtide Storm", "Tailwind", "Twister", "Whirlwind", "Wildbolt Storm"
]);
/** Strong Jaw. */
export const BITE_MOVES = listSet([
  "Bite", "Crunch", "Fire Fang", "Fishious Rend", "Hyper Fang", "Ice Fang", "Jaw Lock", "Poison Fang", "Psychic Fangs", "Thunder Fang"
]);
/** Sharpness. */
export const SLICING_MOVES = listSet([
  "Aerial Ace", "Air Cutter", "Air Slash", "Aqua Cutter", "Behemoth Blade", "Bitter Blade", "Ceaseless Edge", "Cross Poison",
  "Crush Claw", "Cut", "Dire Claw", "Dragon Claw", "Fury Cutter", "Kowtow Cleave", "Leaf Blade", "Metal Claw", "Mighty Cleave",
  "Night Slash", "Population Bomb", "Psycho Cut", "Psyblade", "Razor Leaf", "Razor Shell", "Sacred Sword", "Secret Sword",
  "Shadow Claw", "Slash", "Solar Blade", "Stone Axe", "Tachyon Cutter", "X-Scissor"
]);
/** Bulletproof: "Ball" ou "Bomb" no nome, mais estes. */
const BALLISTIC_EXTRA = listSet([
  "Acid Spray", "Aura Sphere", "Barrage", "Beak Blast", "Bullet Seed", "Focus Blast", "Octazooka", "Pollen Puff", "Rock Blast",
  "Rock Wrecker", "Searing Shot", "Zap Cannon"
]);
/** Iron Fist: "Punch" no nome (exceto Sucker Punch), mais estes. */
const IRON_FIST_EXTRA = listSet([
  "Double Iron Bash", "Hammer Arm", "Headlong Rush", "Ice Hammer", "Meteor Mash", "Plasma Fists", "Rage Fist", "Sky Uppercut",
  "Surging Strikes", "Wicked Blow"
]);
/** Reckless: Moves com dano de recuo, mais Axe Kick, High Jump Kick, Jump Kick e Supercell Slam. */
const RECKLESS_MOVES = listSet([
  "Brave Bird", "Double-Edge", "Flare Blitz", "Head Charge", "Head Smash", "Light of Ruin", "Submission", "Take Down",
  "Volt Tackle", "Wave Crash", "Wild Charge", "Wood Hammer", "Axe Kick", "High Jump Kick", "Jump Kick", "Supercell Slam"
]);
/** Normalize não muda estes. */
const NORMALIZE_EXEMPT = listSet([
  "Hidden Power", "Judgment", "Multi-Attack", "Natural Gift", "Revelation Dance", "Struggle", "Techno Blast", "Weather Ball"
]);

/** Marcas do Move usadas pelas Passivas. */
export function moveTags(name) {
  const n = lc(name);
  return {
    sound: SOUND_MOVES.has(n),
    wind: WIND_MOVES.has(n),
    bite: BITE_MOVES.has(n),
    slicing: SLICING_MOVES.has(n),
    ballistic: /\b(ball|bomb)\b/.test(n) || BALLISTIC_EXTRA.has(n),
    punch: (isPunchMove(n) && n !== "sucker punch") || IRON_FIST_EXTRA.has(n),
    recoil: RECKLESS_MOVES.has(n),
    powder: isPowderMove(n),
    pulse: /\b(aura|pulse)\b/.test(n)
  };
}

/* -------------------------------------------- */
/*  Clima                                       */
/* -------------------------------------------- */

const WEATHER_GROUP = {
  sunCalm: "sun", sunWindy: "sun",
  drizzle: "rain", heavyRain: "rain", storm: "rain",
  sandstorm: "sand",
  hail: "snow", lightSnow: "snow", blizzard: "snow", snowstorm: "snow",
  // Clima de batalha (rules/battlefield.mjs).
  rain: "rain", sun: "sun", sand: "sand", snow: "snow", primalRain: "rain", primalSun: "sun"
};
/** "sun" | "rain" | "sand" | "snow" | "" */
export function weatherGroup(weather) {
  return WEATHER_GROUP[weather] ?? "";
}

/* -------------------------------------------- */
/*  Grupos                                      */
/* -------------------------------------------- */

/** Mold Breaker / Teravolt / Turboblaze: ignoram Passivas do alvo que mexem no dano, no acerto ou nos efeitos. */
export const BREAKERS = Object.freeze(["mold-breaker", "teravolt", "turboblaze"]);
/** Passivas que os "breakers" não ignoram. */
export const UNBREAKABLE = new Set(["prism-armor", "shadow-shield", "full-metal-body", "comatose", "shields-down"]);

export function ignoresAbilities(keys) {
  return BREAKERS.some(k => keys.has(k));
}

/** Passivas do alvo que contam, considerando um atacante com Mold Breaker. */
export function effectiveDefenderKeys(defKeys, attackerKeys = new Set()) {
  if (!ignoresAbilities(attackerKeys)) return defKeys;
  return new Set([...defKeys].filter(k => UNBREAKABLE.has(k)));
}

const TYPE_CHANGERS = Object.freeze({
  aerilate: "flying", galvanize: "electric", pixilate: "fairy", refrigerate: "ice", dragonize: "dragon"
});

/* -------------------------------------------- */
/*  Quem usa o Move                             */
/* -------------------------------------------- */

/**
 * Tipo efetivo do Move (Aerilate, Pixilate…, Normalize, Liquid Voice).
 * @returns {{type:string, ampPoints:number, source:string|null}}
 */
export function effectiveMoveType(keys, { moveType, moveName = "", damaging = true, hangry = false } = {}) {
  const tags = moveTags(moveName);
  // Hunger Switch: no Hangry Mode, Aura Wheel é Sombrio.
  if (hangry && keys.has("hunger-switch") && lc(moveName) === "aura wheel") moveType = "dark";
  if (keys.has("normalize") && !NORMALIZE_EXEMPT.has(lc(moveName))) {
    return { type: "normal", ampPoints: damaging ? 1 : 0, source: "normalize" };
  }
  if (moveType === "normal" && damaging) {
    for (const [k, type] of Object.entries(TYPE_CHANGERS)) if (keys.has(k)) return { type, ampPoints: 1, source: k };
  }
  if (keys.has("liquid-voice") && tags.sound) return { type: "water", ampPoints: 0, source: "liquid-voice" };
  return { type: moveType, ampPoints: 0, source: null };
}

/**
 * Modificadores da Passiva de quem usa o Move (valem para todos os alvos).
 * @param {Set<string>} keys
 * @param {object} c
 * @param {string} c.moveType       tipo efetivo
 * @param {string} [c.moveName]
 * @param {boolean} [c.melee]
 * @param {boolean} [c.damaging]    Move de dano (não cura)
 * @param {number} [c.hp] @param {number} [c.hpMax]
 * @param {Set<string>|string[]} [c.statuses]
 * @param {boolean} [c.stab] @param {boolean} [c.teraBoost]
 * @param {string|null} [c.diceAt17] dados do Move no nível 17 (Technician)
 * @param {string|null} [c.dice]     dados atuais (Fire Mane)
 * @param {string} [c.weather]
 * @param {object} [c.flags]         {flashFire, charged}
 * @param {boolean} [c.lastInInitiative]
 * @param {number} [c.faintedAllies]
 * @param {number} [c.prof]
 * @param {boolean} [c.hasSecondary] o Move causa condição, estágio negativo no alvo ou positivo no usuário (Sheer Force)
 */
export function attackerAbilityMods(keys, c = {}) {
  const out = {
    ampPoints: 0, redPoints: 0, flat: 0, extraDice: 0, doubleDice: false, halvings: 0, attackBonus: 0, dcBonus: 0, critBonus: 0,
    critMult: 2, stab: !!c.stab, teraBoost: !!c.teraBoost, noBurnPenalty: false, choiceLike: false, consumeCharge: false,
    suppressSecondary: false, advantage: false, sources: []
  };
  if (!keys?.size) return out;
  const st = new Set(c.statuses ?? []);
  const prof = num(c.prof, 2) || 2;
  const melee = !!c.melee, ranged = !c.melee;
  const dmg = !!c.damaging;
  const type = c.moveType;
  const tags = moveTags(c.moveName);
  const hpRatio = c.hpMax ? num(c.hp) / num(c.hpMax, 1) : 1;
  const wg = weatherGroup(c.weather);
  const nonVolatile = NON_VOLATILE.some(s => st.has(s));
  const add = (k, fn) => { if (keys.has(k)) { fn(); out.sources.push(k); } };

  if (dmg) {
    // Adaptability: troca o STAB por +1 dado a cada 2; com Tera do mesmo tipo, só +1 dado no lugar do bônus da Tera.
    if (out.stab) add("adaptability", () => {
      out.stab = false;
      out.ampPoints += 2;
      if (out.teraBoost) { out.teraBoost = false; out.extraDice += 1; }
    });
    const pinch = { blaze: "fire", torrent: "water", overgrow: "grass", swarm: "bug" };
    for (const [k, t] of Object.entries(pinch)) if (type === t && hpRatio < 1 / 3) add(k, () => { out.ampPoints += 2; });
    const typed2 = { "dragon-s-maw": "dragon", "rocky-payload": "rock", steelworker: "steel" };
    for (const [k, t] of Object.entries(typed2)) if (type === t) add(k, () => { out.ampPoints += 2; });
    if (type === "electric") add("transistor", () => { out.ampPoints += 1; });
    if (c.diceAt17 && maxOf(c.diceAt17) <= 30) add("technician", () => { out.ampPoints += 2; });
    if (type === "fire") add("fire-mane", () => {
      const n = parseDice(c.dice)?.count ?? 1;
      if (n > 1) out.extraDice += Math.floor(n / 2);
      else out.ampPoints += 1;
    });
    if (ranged && st.has("burned")) add("flare-boost", () => { out.ampPoints += 2; });
    if (melee && (st.has("poisoned") || st.has("badlyPoisoned"))) add("toxic-boost", () => { out.ampPoints += 2; });
    if (melee && nonVolatile) add("guts", () => { out.ampPoints += 2; out.noBurnPenalty = true; });
    if (type === "fire" && c.flags?.flashFire) add("flash-fire", () => { out.ampPoints += 2; });
    if (melee) add("gorilla-tactics", () => { out.ampPoints += 2; out.choiceLike = true; });
    if (melee) add("hustle", () => { out.ampPoints += 2; out.attackBonus -= 2; });
    if (melee) add("huge-power", () => { out.flat += 2 * prof; });
    if (melee) add("pure-power", () => { out.flat += 2 * prof; });
    if (tags.punch) add("iron-fist", () => { out.ampPoints += 1; });
    if (tags.pulse) add("mega-launcher", () => { out.ampPoints += 2; });
    if (tags.bite) add("strong-jaw", () => { out.ampPoints += 2; });
    if (tags.slicing) add("sharpness", () => { out.ampPoints += 2; });
    if (tags.recoil) add("reckless", () => { out.ampPoints += 1; });
    if (tags.sound) add("punk-rock", () => { out.ampPoints += 1; });
    if (melee) add("tough-claws", () => { out.ampPoints += 1; });
    if (wg === "sand" && ["ground", "rock", "steel"].includes(type)) add("sand-force", () => { out.ampPoints += 1; });
    if (wg === "sun" && ranged) add("solar-power", () => { out.ampPoints += 2; });
    // Protosynthesis (sol) / Quark Drive (Electric Terrain): dano rola 2×, fica com o maior.
    if (wg === "sun" || c.flags?.boosterEnergy) add("protosynthesis", () => { out.ampPoints += 1; });
    if (c.terrain === "electric" || c.flags?.boosterEnergy) add("quark-drive", () => { out.ampPoints += 1; });
    // Orichalcum Pulse (sol, corpo a corpo) / Hadron Engine (Electric Terrain, à distância): ataque com vantagem.
    if (wg === "sun" && melee) add("orichalcum-pulse", () => { out.advantage = true; });
    if (c.terrain === "electric" && ranged) add("hadron-engine", () => { out.advantage = true; });
    // Slow Start: nos 5 primeiros turnos, o dano corpo a corpo cai pela metade.
    if (melee && c.flags?.slowStart) add("slow-start", () => { out.halvings += 1; });
    if (c.hasSecondary) add("sheer-force", () => { out.ampPoints += 1; out.suppressSecondary = true; });
    if (c.lastInInitiative) add("analytic", () => { out.ampPoints += 1; });
    if (type === "water") add("water-bubble", () => { out.doubleDice = true; });
    if (type === "electric" && c.flags?.charged) {
      if (keys.has("electromorphosis") || keys.has("wind-power")) {
        out.doubleDice = true;
        out.consumeCharge = true;
        out.sources.push(keys.has("electromorphosis") ? "electromorphosis" : "wind-power");
      }
    }
    if (hpRatio <= 0.5) add("defeatist", () => { out.halvings += 1; });
    if (num(c.faintedAllies) > 0) add("supreme-overlord", () => {
      out.flat += Math.min(5, num(c.faintedAllies)) * Math.max(1, Math.floor(prof / 2));
    });
  }
  add("compound-eyes", () => { out.attackBonus += 2; out.dcBonus += 2; });
  add("super-luck", () => { out.critBonus += 3; });
  add("sniper", () => { out.critMult = 3; });
  return out;
}

/* -------------------------------------------- */
/*  Efetividade                                 */
/* -------------------------------------------- */

/**
 * Efetividade com Scrappy/Mind's Eye (Normal e Lutador atingem Fantasma), Tinted Lens (ignora resistências),
 * Filter/Solid Rock/Prism Armor (×2 → ×1,5; ×4 → ×3), Wonder Guard (só super efetivo) e Tera Shell (PV cheios = ×½).
 */
export function abilityEffectiveness(moveType, defTypes, { attackerKeys = new Set(), defenderKeys = new Set(), defenderFullHP = false, typeless = false, identified = null } = {}) {
  const unique = [...new Set((defTypes ?? []).filter(Boolean))];
  // Foresight/Odor Sleuth: Fantasma atingível por Normal e Lutador. Miracle Eye: Sombrio por Psíquico.
  const ghostOk = (attackerKeys.has("scrappy") || attackerKeys.has("mind-s-eye") || !!identified?.ghost) && ["normal", "fighting"].includes(moveType);
  const darkOk = !!identified?.dark && moveType === "psychic";
  const tinted = attackerKeys.has("tinted-lens");
  let mult = typeless ? 1 : unique.reduce((m, t) => {
    let x = typeMultiplier(moveType, t);
    if (x === 0 && t === "ghost" && ghostOk) x = 1;
    if (x === 0 && t === "dark" && darkOk) x = 1;
    if (tinted && x > 0 && x < 1) x = 1;
    return m * x;
  }, 1);
  const sources = [];
  if (mult > 1 && ["filter", "solid-rock", "prism-armor"].some(k => defenderKeys.has(k))) {
    mult = mult >= 4 ? 3 : 1.5;
    sources.push(["filter", "solid-rock", "prism-armor"].find(k => defenderKeys.has(k)));
  }
  if (defenderKeys.has("wonder-guard") && !(mult > 1)) { mult = 0; sources.push("wonder-guard"); }
  if (defenderKeys.has("tera-shell") && defenderFullHP && mult > 0) { mult = 0.5; sources.push("tera-shell"); }
  return { mult, sources };
}

/* -------------------------------------------- */
/*  Quem recebe o Move                          */
/* -------------------------------------------- */

/**
 * Passivas de quem é alvo de um Move.
 * @param {Set<string>} keys  já filtradas por Mold Breaker (effectiveDefenderKeys)
 * @param {object} c
 * @param {string} c.moveType  tipo efetivo
 * @param {string} [c.moveName]
 * @param {boolean} [c.melee]
 * @param {boolean} [c.damaging]   Move de dano
 * @param {boolean} [c.ally]       quem ataca é aliado (Telepathy)
 * @param {number} [c.level]
 * @param {string} [c.weather]
 * @param {boolean} [c.crit]
 * @param {Set<string>} [c.attackerKeys]
 * @param {boolean} [c.self]       o Move é do próprio Pokémon (Good as Gold não bloqueia)
 * @param {boolean} [c.nonVolatile] o alvo tem status não volátil (Marvel Scale)
 * @param {number} [c.prof]
 * @returns {{immune:boolean, absorb:object|null, halvings:number, flatReduction:number, ampPoints:number, redPoints:number,
 *            noCrit:boolean, chargeOnHit:boolean, multFactor:number, sources:string[]}}
 */
export function defenderAbilityMods(keys, c = {}) {
  const out = { immune: false, absorb: null, halvings: 0, flatReduction: 0, ampPoints: 0, redPoints: 0, noCrit: false, chargeOnHit: false, multFactor: 1, sources: [] };
  if (!keys?.size) return out;
  const type = c.moveType;
  const melee = !!c.melee, ranged = !c.melee;
  const tags = moveTags(c.moveName);
  const heal = Math.max(2, num(c.level, 1));
  const atk = c.attackerKeys ?? new Set();
  const add = (k, fn) => { if (keys.has(k)) { fn(); out.sources.push(k); } };
  const immune = (k, absorb = null) => add(k, () => { out.immune = true; if (absorb) out.absorb = { key: k, ...absorb }; });

  // Imunidades por tipo (também a Moves de status desse tipo).
  if (type === "ground") immune("levitate");
  if (type === "ground" && c.damaging) immune("eelevate");
  if (type === "fire") { immune("flash-fire", { flag: "flashFire" }); immune("well-baked-body", { stages: { def: 2 } }); }
  if (type === "electric") {
    immune("volt-absorb", { heal });
    immune("motor-drive", { stages: { spe: 1 } });
    immune("lightning-rod", { stages: { spa: 1 } });
  }
  if (type === "water") { immune("water-absorb", { heal }); immune("dry-skin", { heal }); immune("storm-drain", { stages: { spa: 1 } }); }
  if (type === "ground") immune("earth-eater", { heal });
  if (type === "grass") immune("sap-sipper", { stages: { atk: 1 } });
  if (tags.wind) immune("wind-rider", { stages: { atk: 1 } });
  if (tags.ballistic) immune("bulletproof");
  if (tags.sound) immune("soundproof");
  if (tags.powder) immune("overcoat");
  if (c.ally && c.damaging) immune("telepathy");
  if (!c.damaging && !c.self) immune("good-as-gold");
  if (out.immune || !c.damaging) return out;

  // Redução de dano.
  if (type === "fire" || type === "ice") add("thick-fat", () => { out.halvings += 1; });
  if (type === "fire") add("heatproof", () => { out.halvings += 1; });
  if (type === "fire") add("water-bubble", () => { out.halvings += 1; });
  if (type === "ghost") add("purifying-salt", () => { out.halvings += 1; });
  if (melee) add("fur-coat", () => { out.halvings += 1; });
  if (melee && !atk.has("long-reach")) add("aura-guard", () => { out.halvings += 1; });
  if (ranged) add("ice-scales", () => { out.halvings += 1; });
  if (tags.sound) add("punk-rock", () => { out.halvings += 1; });
  // Fluffy: metade corpo a corpo; Fogo à distância em dobro; Fogo corpo a corpo, normal.
  if (keys.has("fluffy")) {
    if (melee && type !== "fire") { out.halvings += 1; out.sources.push("fluffy"); }
    if (ranged && type === "fire") { out.multFactor = 2; out.sources.push("fluffy"); }
  }
  if (melee && c.nonVolatile) add("marvel-scale", () => { out.flatReduction += 2 * (num(c.prof, 2) || 2); });
  // Dry Skin: Fogo rola 2× (maior) só contra ele.
  if (type === "fire") add("dry-skin", () => { out.ampPoints += 1; });
  // Crítico sem dano extra.
  if (c.crit) { add("battle-armor", () => { out.noCrit = true; }); add("shell-armor", () => { out.noCrit = true; }); }
  // Cargas para o próximo Move Elétrico.
  if (keys.has("electromorphosis")) out.chargeOnHit = true;
  if (keys.has("wind-power") && tags.wind) out.chargeOnHit = true;
  return out;
}

/**
 * Passivas que agem ao aplicar o dano (o PV atual importa): Disguise, Multiscale/Shadow Shield, Sturdy.
 * @returns {{amount:number, used:string|null, breakDisguise:boolean}}
 */
export function incomingDamage(keys, { amount, hp, max, disguiseBroken = false, damaging = true } = {}) {
  if (!keys?.size || !(amount > 0) || !damaging) return { amount, used: null, breakDisguise: false };
  if (keys.has("disguise") && !disguiseBroken) return { amount: 0, used: "disguise", breakDisguise: true };
  let a = amount, used = null;
  const full = hp >= max;
  if (full && (keys.has("multiscale") || keys.has("shadow-shield"))) {
    a = Math.floor(a / 2);
    used = keys.has("multiscale") ? "multiscale" : "shadow-shield";
  }
  if (keys.has("sturdy") && full && a > max / 2) {
    a = Math.floor(a / 2);
    if (a >= hp) a = hp - 1;
    used = "sturdy";
  }
  return { amount: Math.max(0, a), used, breakDisguise: false };
}

/* -------------------------------------------- */
/*  Ataque                                      */
/* -------------------------------------------- */

/**
 * Ajustes por alvo na rolagem de ataque.
 * @returns {{bonus:number, ac:number, autoHit:boolean, crit:boolean, sources:string[]}}
 */
export function attackPairMods(attKeys, defKeys, { targetStatuses = [], attackerAccuracy = 0, targetEvasion = 0, statusMove = false } = {}) {
  const out = { bonus: 0, ac: 0, autoHit: false, crit: false, sources: [] };
  const st = new Set(targetStatuses);
  if (attKeys.has("no-guard") || defKeys.has("no-guard")) { out.autoHit = true; out.sources.push("no-guard"); }
  if (attKeys.has("merciless") && (st.has("poisoned") || st.has("badlyPoisoned"))) { out.crit = true; out.sources.push("merciless"); }
  // Unaware: ignora a Precisão de quem ataca (alvo) ou a Evasão do alvo (atacante).
  if (defKeys.has("unaware") && attackerAccuracy) { out.bonus -= attackerAccuracy; out.sources.push("unaware"); }
  if (attKeys.has("unaware") && targetEvasion) { out.ac -= targetEvasion; out.sources.push("unaware"); }
  if (statusMove && defKeys.has("wonder-skin")) { out.ac += 5; out.sources.push("wonder-skin"); }
  return out;
}

/** Rivalry e Neuroforce: pontos por alvo. */
export function damagePairMods(attKeys, { attackerGender = "", targetGender = "", mult = 1 } = {}) {
  const out = { ampPoints: 0, redPoints: 0, sources: [] };
  if (attKeys.has("neuroforce") && mult > 1) { out.ampPoints += 1; out.sources.push("neuroforce"); }
  if (attKeys.has("rivalry")) {
    const known = g => g === "male" || g === "female";
    if (known(attackerGender) && known(targetGender)) {
      if (attackerGender === targetGender) out.ampPoints += 1;
      else out.redPoints += 1;
      out.sources.push("rivalry");
    }
  }
  return out;
}

/* -------------------------------------------- */
/*  Status                                      */
/* -------------------------------------------- */

const STATUS_IMMUNITY = Object.freeze({
  immunity: ["poisoned", "badlyPoisoned"],
  "pastel-veil": ["poisoned", "badlyPoisoned"],
  limber: ["paralyzed"],
  insomnia: ["drowsy", "asleep"],
  "vital-spirit": ["drowsy", "asleep"],
  "sweet-veil": ["drowsy", "asleep"],
  "magma-armor": ["frozen"],
  "water-veil": ["burned"],
  "water-bubble": ["burned"],
  "thermal-exchange": ["burned"],
  "own-tempo": ["confused"],
  oblivious: ["charmed"],
  "inner-focus": ["stunned"],
  "purifying-salt": NON_VOLATILE,
  comatose: NON_VOLATILE
});

/** Passivas que curam no fim do turno o status de que são imunes (a imunidade vale "ao final de seu turno"). */
export const CURE_AT_END_OF_TURN = new Set(["immunity", "limber", "insomnia", "vital-spirit", "magma-armor", "water-veil", "water-bubble", "thermal-exchange", "own-tempo", "oblivious"]);

/**
 * Status de que o Pokémon é imune pelas Passivas.
 * @returns {Map<string,string>} status → Passiva
 */
export function abilityStatusImmunities(keys, { weather = "", hp = 1, max = 1, form = null } = {}) {
  const out = new Map();
  if (!keys?.size) return out;
  for (const [k, list] of Object.entries(STATUS_IMMUNITY)) if (keys.has(k)) for (const s of list) if (!out.has(s)) out.set(s, k);
  if (keys.has("leaf-guard") && weatherGroup(weather) === "sun") for (const s of NON_VOLATILE) if (!out.has(s)) out.set(s, "leaf-guard");
  // Shields Down: imune na Forma Meteoro (PV em 50% ou mais).
  // Shields Down: imune na Forma Meteoro (PV ≥ 50% e a casca ainda inteira até o descanso).
  if (keys.has("shields-down") && max > 0 && hp / max >= 0.5 && form !== "core") {
    for (const s of [...NON_VOLATILE, "confused", "charmed", "stunned"]) if (!out.has(s)) out.set(s, "shields-down");
  }
  return out;
}

/* -------------------------------------------- */
/*  Reações                                     */
/* -------------------------------------------- */

/**
 * Reações de quem foi atingido por um ataque corpo a corpo (ou por qualquer Move de dano).
 * @param {Set<string>} keys  Passivas do alvo
 * @param {object} c
 * @param {boolean} c.melee
 * @param {number} c.level         nível do alvo
 * @param {Set<string>} [c.attackerKeys]
 * @param {string[]} [c.attackerTypes]
 * @param {string} [c.attackerGender] @param {string} [c.targetGender]
 * @param {boolean} [c.fainted]    o alvo desmaiou com o golpe
 * @param {number} [c.hpBefore]
 * @returns {object[]}  {key, kind:"status"|"table"|"damage"|"stages"|"note", ...}
 */
export function contactReactions(keys, c = {}) {
  const out = [];
  if (!keys?.size) return out;
  const atk = c.attackerKeys ?? new Set();
  const contact = !!c.melee && !atk.has("long-reach");
  const lv = num(c.level, 1);
  const halfLevel = Math.max(2, Math.ceil(lv / 2));
  if (contact) {
    if (keys.has("static")) out.push({ key: "static", kind: "status", min: 15, status: "paralyzed" });
    if (keys.has("flame-body")) out.push({ key: "flame-body", kind: "status", min: 15, status: "burned" });
    if (keys.has("poison-point")) out.push({ key: "poison-point", kind: "status", min: 15, status: "poisoned" });
    if (keys.has("effect-spore") && !atk.has("overcoat") && !(c.attackerTypes ?? []).includes("grass")) {
      out.push({ key: "effect-spore", kind: "table", table: [[15, 16, "poisoned"], [17, 18, "paralyzed"], [19, 20, "drowsy"]] });
    }
    const genders = ["male", "female"];
    if (keys.has("cute-charm") && !atk.has("oblivious") && genders.includes(c.attackerGender) && genders.includes(c.targetGender) && c.attackerGender !== c.targetGender) {
      out.push({ key: "cute-charm", kind: "status", min: 15, status: "charmed" });
    }
    if (keys.has("rough-skin")) out.push({ key: "rough-skin", kind: "damage", amount: halfLevel });
    if (keys.has("iron-barbs")) out.push({ key: "iron-barbs", kind: "damage", amount: halfLevel });
    if (keys.has("gooey")) out.push({ key: "gooey", kind: "stages", target: "attacker", stages: { spe: -1 } });
    if (keys.has("tangling-hair")) out.push({ key: "tangling-hair", kind: "stages", target: "attacker", stages: { spe: -1 } });
    if (keys.has("weak-armor")) out.push({ key: "weak-armor", kind: "stages", target: "self", stages: { def: -1, spe: 1 } });
    if (keys.has("aftermath") && c.fainted && !c.damp) out.push({ key: "aftermath", kind: "damage", amount: Math.max(2, lv) });
    for (const k of ["mummy", "lingering-aroma", "wandering-spirit", "perish-body", "pickpocket", "toxic-debris"]) {
      if (keys.has(k)) out.push({ key: k, kind: "note" });
    }
  }
  if (keys.has("innards-out") && c.fainted && num(c.hpBefore) > 0) out.push({ key: "innards-out", kind: "damage", amount: num(c.hpBefore) });
  if (keys.has("cursed-body")) out.push({ key: "cursed-body", kind: "note", min: 15 });
  return out;
}

/**
 * Efeitos de quem ataca ao acertar: Poison Touch (corpo a corpo, d20 ≥ 15), Stench (natural 19–20 corpo a corpo, se o
 * alvo não tiver King's Rock/Razor Fang no atacante), Toxic Chain (d20 ≥ 15; com teste: natural ≤ 6 no teste).
 * @returns {object[]} {key, kind:"status", min?:number, natural?:number, status}
 */
export function attackerOnHit(keys, { melee = false, natural = null, damaging = true, heldStun = false, viaSave = false, saveNatural = null } = {}) {
  const out = [];
  if (!keys?.size || !damaging) return out;
  if (melee && !keys.has("long-reach") && keys.has("poison-touch")) out.push({ key: "poison-touch", kind: "status", min: 15, status: "poisoned" });
  if (melee && keys.has("stench") && !heldStun && natural !== null && natural >= 19) out.push({ key: "stench", kind: "status", auto: true, status: "stunned" });
  if (keys.has("toxic-chain")) {
    if (viaSave) {
      if (saveNatural !== null && saveNatural <= 6) out.push({ key: "toxic-chain", kind: "status", auto: true, status: "badlyPoisoned" });
    } else out.push({ key: "toxic-chain", kind: "status", min: 15, status: "badlyPoisoned" });
  }
  return out;
}

/* -------------------------------------------- */
/*  Auras (alcance)                             */
/* -------------------------------------------- */

/**
 * Passivas de outros Pokémon por perto que mexem no dano de um Move.
 * @param {object[]} near  {keys:Set, distance:number (m), ally:boolean, self:boolean}  Pokémon em campo e a distância até quem usa o Move
 * @param {object} c       {moveType, melee}
 * @returns {{ampPoints:number, redPoints:number, sources:string[]}}
 */
export function auraAttackMods(near, { moveType, melee = false, weather = "" } = {}) {
  const out = { ampPoints: 0, redPoints: 0, sources: [] };
  const ranged = !melee;
  const anyHas = k => near.some(n => n.keys.has(k));
  for (const n of near) {
    const within = m => n.distance !== null && n.distance <= m;
    const ally = n.ally && !n.self;
    if (ally && ranged && within(6) && n.keys.has("battery")) { out.ampPoints += 1; out.sources.push("battery"); }
    if (ally && within(9) && n.keys.has("power-spot")) { out.ampPoints += 1; out.sources.push("power-spot"); }
    if ((n.self || n.ally) && moveType === "steel" && within(18) && n.keys.has("steely-spirit")) { out.ampPoints += 2; out.sources.push("steely-spirit"); }
    if (ally && ranged && within(9) && (n.keys.has("plus") || n.keys.has("minus"))) out.plusMinusPartner = true;
    if (!n.self && within(15) && melee && n.keys.has("tablets-of-ruin")) out.tablets = true;
    if (!n.self && within(15) && ranged && n.keys.has("vessel-of-ruin")) out.vessel = true;
  }
  // Flower Gift: sob luz solar intensa, ele e aliados a até 6 m têm o corpo a corpo amplificado.
  if (melee && weatherGroup(weather) === "sun" && near.some(n => (n.self || (n.ally && n.distance !== null && n.distance <= 6)) && n.keys.has("flower-gift"))) {
    out.ampPoints += 2; out.sources.push("flower-gift");
  }
  if (out.tablets) { out.redPoints += 1; out.sources.push("tablets-of-ruin"); }
  if (out.vessel) { out.redPoints += 1; out.sources.push("vessel-of-ruin"); }
  for (const [k, t] of [["dark-aura", "dark"], ["fairy-aura", "fairy"]]) {
    if (moveType === t && near.some(n => n.keys.has(k) && n.distance !== null && n.distance <= 30)) {
      if (anyHas("aura-break")) { out.redPoints += 1; out.sources.push("aura-break"); } else { out.ampPoints += 1; out.sources.push(k); }
    }
  }
  delete out.tablets; delete out.vessel;
  return out;
}

/**
 * Auras que valem por alvo: Beads/Sword of Ruin (ataques contra criaturas a até 15 m do portador), Friend Guard
 * (aliados a até 4,5 m do portador: 1 Ponto de Redução por portador), Victory Star não entra aqui (acerto).
 * @param {object[]} nearTarget  {keys, distance (m até o alvo), ally (do alvo), self}
 */
export function auraTargetMods(nearTarget, { melee = false, targetKeys = new Set(), weather = "" } = {}) {
  const out = { ampPoints: 0, redPoints: 0, sources: [] };
  const ruin = (k, cond) => {
    if (cond && !targetKeys.has(k) && nearTarget.some(n => n.keys.has(k) && n.distance !== null && n.distance <= 15)) {
      out.ampPoints += 1; out.sources.push(k);
    }
  };
  ruin("beads-of-ruin", !melee);
  ruin("sword-of-ruin", melee);
  for (const n of nearTarget) {
    if (n.ally && !n.self && n.distance !== null && n.distance <= 4.5 && n.keys.has("friend-guard")) { out.redPoints += 1; out.sources.push("friend-guard"); }
  }
  // Flower Gift: ataques à distância contra ele e aliados a até 6 m rolam 2× e ficam com o menor.
  if (!melee && weatherGroup(weather) === "sun" && nearTarget.some(n => (n.self || (n.ally && n.distance !== null && n.distance <= 6)) && n.keys.has("flower-gift"))) {
    out.redPoints += 1; out.sources.push("flower-gift");
  }
  return out;
}

/** Plus/Minus: o próprio tem Plus ou Minus e um aliado com Plus/Minus está a até 9 m (Move à distância). */
export function plusMinus(keys, partnerNear, { melee = false } = {}) {
  return !melee && partnerNear && (keys.has("plus") || keys.has("minus")) ? 2 : 0;
}

/** Victory Star: +1 no acerto e na CD do portador e dos aliados em batalha. */
export function victoryStar(keys, alliesHave) {
  return keys.has("victory-star") || alliesHave ? 1 : 0;
}

/** Sheer Force: o Move tem efeito secundário que a Passiva suprime (não conta recuo nem estágio negativo no próprio usuário). */
export function hasSecondaryEffect(effects = {}, moveName = "") {
  if (moveTags(moveName).recoil) return false;
  // Condição no próprio usuário (confusão do Outrage) é desvantagem, não efeito adicional.
  if ((effects.conditions ?? []).some(c => c.target !== "self")) return true;
  return (effects.stages ?? []).some(s => (s.target === "self" ? s.value > 0 : s.value < 0));
}


/* -------------------------------------------- */
/*  Estágios                                    */
/* -------------------------------------------- */

/** Passivas que impedem reduções impostas por outros: todas ou só um atributo. */
const STAGE_GUARDS = Object.freeze({
  "clear-body": null, "white-smoke": null, "full-metal-body": null,
  "hyper-cutter": "atk", "big-pecks": "def", "keen-eye": "acc", "illuminate": "acc"
});

/**
 * Mudança de estágio recebida (Contrary, Simple, Clear Body e afins, Mirror Armor, Defiant/Competitive).
 * @param {Set<string>} keys Passivas de quem recebe
 * @param {object} c {stat, delta, byOther: imposta por outro Pokémon}
 * @returns {{delta:number, blocked:string|null, reflect:string|null, triggers:{key:string, stages:object}[], sources:string[]}}
 */
export function stageChangeMods(keys, { stat, delta, byOther = false } = {}) {
  const out = { delta: num(delta), blocked: null, reflect: null, triggers: [], sources: [] };
  if (!keys?.size || !out.delta) return out;
  if (keys.has("contrary")) { out.delta = -out.delta; out.sources.push("contrary"); }
  if (keys.has("simple")) { out.delta *= 2; out.sources.push("simple"); }
  if (!byOther || out.delta >= 0) return out;
  if (keys.has("mirror-armor")) { out.reflect = "mirror-armor"; return out; }
  for (const [k, only] of Object.entries(STAGE_GUARDS)) {
    if (keys.has(k) && (only === null || only === stat)) { out.blocked = k; return out; }
  }
  if (keys.has("defiant")) out.triggers.push({ key: "defiant", stages: { atk: 2 } });
  if (keys.has("competitive")) out.triggers.push({ key: "competitive", stages: { spa: 2 } });
  return out;
}

/**
 * Passivas que mudam estágios ao ser atingido por um Move de dano.
 * @param {object} c {moveType, crit, hpBefore, hpAfter, max, fainted, terrain, weather}
 * @returns {{key:string, kind:"stages"|"field"|"cottonDown"|"note", stages?:object, weather?:string, terrain?:string}[]}
 */
export function hitReactions(keys, c = {}) {
  const out = [];
  if (!keys?.size || c.fainted) return out;
  const t = c.moveType;
  const max = num(c.max, 1) || 1;
  const before = num(c.hpBefore), after = num(c.hpAfter);
  const st = (key, stages) => { if (keys.has(key)) out.push({ key, kind: "stages", stages }); };
  if (t === "dark") st("justified", { atk: 1 });
  if (["dark", "bug", "ghost"].includes(t)) st("rattled", { spe: 1 });
  st("stamina", { def: 1 });
  if (t === "fire" || t === "water") st("steam-engine", { spe: 6 });
  if (t === "water") st("water-compaction", { def: 2 });
  if (t === "fire") st("thermal-exchange", { atk: 1 });
  if (c.crit) st("anger-point", { atk: 6 });
  if (before >= max / 2 && after < max / 2) st("berserk", { spa: 1 });
  if (before > max / 2 && after <= max / 2) st("anger-shell", { atk: 1, spa: 1, spe: 1, def: -1, spd: -1 });
  if (keys.has("seed-sower") && c.terrain !== "grassy") out.push({ key: "seed-sower", kind: "field", terrain: "grassy" });
  if (keys.has("sand-spit") && c.weather !== "sand") out.push({ key: "sand-spit", kind: "field", weather: "sand" });
  if (keys.has("cotton-down")) out.push({ key: "cotton-down", kind: "cottonDown" });
  return out;
}

/** Passivas de quem fez um Pokémon desmaiar com um Move de dano (Moxie, Chilling/Grim Neigh, Beast Boost). */
export function koReactions(keys) {
  const out = [];
  if (!keys?.size) return out;
  if (keys.has("moxie")) out.push({ key: "moxie", kind: "stages", stages: { atk: 1 } });
  if (keys.has("chilling-neigh")) out.push({ key: "chilling-neigh", kind: "stages", stages: { atk: 1 } });
  if (keys.has("grim-neigh")) out.push({ key: "grim-neigh", kind: "stages", stages: { spa: 1 } });
  if (keys.has("beast-boost")) out.push({ key: "beast-boost", kind: "note" });
  return out;
}

/* -------------------------------------------- */
/*  Entrada                                     */
/* -------------------------------------------- */

/** CD de Intimidate: 8 + Prof + FOR ou CAR (o maior). */
export function intimidateDC({ prof = 2, str = 0, cha = 0 } = {}) {
  return 8 + num(prof, 2) + Math.max(num(str), num(cha));
}

/** Download: FOR+CON do alvo maior que DES+SAB → At. Especial; senão Ataque. */
export function downloadStat({ str = 0, con = 0, dex = 0, wis = 0 } = {}) {
  return num(str) + num(con) > num(dex) + num(wis) ? "spa" : "atk";
}

export const MOODY_STATS = Object.freeze(["atk", "spa", "def", "spd", "spe"]);

/** Moody: +2 num atributo e −1 noutro, sorteados (r1 em 0..4, r2 em 0..3). */
export function moodyStages(r1, r2) {
  const up = MOODY_STATS[Math.abs(num(r1)) % 5];
  const rest = MOODY_STATS.filter(s => s !== up);
  return { [up]: 2, [rest[Math.abs(num(r2)) % 4]]: -1 };
}

/** Passivas que agem só uma vez por combate. */
export const ONCE_PER_COMBAT = new Set(["intrepid-sword", "dauntless-shield", "supersweet-syrup"]);

/** Passivas de entrada que viram aviso no chat. */
export const ENTRY_NOTES = Object.freeze(["unnerve", "trace", "imposter", "screen-cleaner", "pressure", "slow-start", "illusion", "hospitality", "stall", "quick-draw", "tera-shift"]);

/** Moves de nocaute instantâneo (Anticipation). */
export const OHKO_MOVES = new Set(["fissure", "horn drill", "guillotine", "sheer cold"]);

/* -------------------------------------------- */
/*  Turno, velocidade, cura                     */
/* -------------------------------------------- */

const halfLevel = level => Math.max(2, Math.ceil(num(level, 1) / 2));

/**
 * Passivas de velocidade, CA e resistência que dependem do clima/terreno.
 * @returns {{moveMult:number, initDouble:boolean, initBonus:number, ac:number, saves:number, sources:string[]}}
 */
export function fieldStatMods(keys, { weather = "", terrain = "", prof = 2, slowStart = false } = {}) {
  const out = { moveMult: 1, initDouble: false, initHalf: false, initBonus: 0, ac: 0, saves: 0, sources: [] };
  if (!keys?.size) return out;
  const wg = weatherGroup(weather);
  const rush = { "swift-swim": "rain", chlorophyll: "sun", "sand-rush": "sand", "slush-rush": "snow" };
  for (const [k, g] of Object.entries(rush)) {
    if (keys.has(k) && wg === g) { out.moveMult *= 2; out.initBonus += 2 * num(prof, 2); out.sources.push(k); }
  }
  if (keys.has("surge-surfer") && terrain === "electric") { out.moveMult *= 2; out.initDouble = true; out.sources.push("surge-surfer"); }
  if ((keys.has("sand-veil") && wg === "sand") || (keys.has("snow-cloak") && wg === "snow")) {
    out.ac += 2; out.saves += 2; out.sources.push(keys.has("sand-veil") ? "sand-veil" : "snow-cloak");
  }
  if (keys.has("slow-start") && slowStart) { out.moveMult /= 2; out.initHalf = true; out.sources.push("slow-start"); }
  return out;
}

/** Regenerator: 1,5 × nível (mín. 3) ao voltar para a Pokébola. */
export function regeneratorHeal(level) {
  return Math.max(3, Math.floor(num(level, 1) * 1.5));
}

/**
 * Fim do turno do portador: cura de status (Hydration, Shed Skin), PV (Rain Dish, Ice Body, Dry Skin, Poison Heal),
 * dano (Dry Skin, Solar Power) e Speed Boost.
 * @param {object} c {weather, statuses, level, prof, justEntered}
 */
export function endTurnAbilityEffects(keys, { weather = "", statuses = [], level = 1, prof = 2, justEntered = false } = {}) {
  const out = [];
  if (!keys?.size) return out;
  const wg = weatherGroup(weather);
  const st = new Set(statuses);
  const nv = NON_VOLATILE.filter(s => st.has(s));
  if (keys.has("hydration") && wg === "rain" && nv.length) out.push({ key: "hydration", kind: "cure", statuses: nv });
  else if (keys.has("shed-skin") && nv.length) out.push({ key: "shed-skin", kind: "cureRoll", min: 15, statuses: nv });
  if (keys.has("rain-dish") && wg === "rain") out.push({ key: "rain-dish", kind: "heal", amount: num(prof, 2) });
  if (keys.has("ice-body") && wg === "snow") out.push({ key: "ice-body", kind: "heal", amount: num(prof, 2) });
  if (keys.has("dry-skin") && wg === "rain") out.push({ key: "dry-skin", kind: "heal", amount: halfLevel(level) });
  if (keys.has("dry-skin") && wg === "sun") out.push({ key: "dry-skin", kind: "damage", amount: halfLevel(level) });
  if (keys.has("solar-power") && wg === "sun") out.push({ key: "solar-power", kind: "damage", amount: halfLevel(level) });
  if (keys.has("speed-boost") && !justEntered) out.push({ key: "speed-boost", kind: "stages", stages: { spe: 1 } });
  return out;
}

/** Poison Heal: envenenado cura ½ nível (mín. 2) em vez de sofrer dano. */
export function poisonHealAmount(keys, { statuses = [], level = 1 } = {}) {
  const st = new Set(statuses);
  return keys?.has("poison-heal") && (st.has("poisoned") || st.has("badlyPoisoned")) ? halfLevel(level) : 0;
}

