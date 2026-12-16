/**
 * Dano — Livro de Regras: "Ordem da entrada de dano" e "Acúmulo de Efeitos de Dano"
 * (Pontos de Amplificação e de Redução).
 *
 * Fluxo usado pelo sistema:
 *  1. dados base do Move (pela faixa de nível) — `tierDice`
 *  2. crítico dobra os dados (passo 3 da ordem do livro) — `buildDamage({crit})`
 *  3. Pontos de Amplificação (STAB conta 1 ponto quando acumula com outros efeitos)
 *     — grupos de 2 primeiro, depois 0,5/1/1,5 — `amplify`
 *  4. rolagem (fórmula Foundry gerada por `damageFormula`)
 *  5. Pontos de Redução, estágios, queimadura, efetividade — `resolveDamage`
 */
import { applyEffectiveness } from "./types.mjs";

/** Faixas de dano por nível: {"1":"1d4","5":"1d6",...} → dado do nível. */
export function tierDice(tiers, level = 1) {
  if (!tiers) return null;
  if (typeof tiers === "string") return tiers;
  const keys = Object.keys(tiers).map(Number).filter(n => !Number.isNaN(n)).sort((a, b) => a - b);
  let pick = null;
  for (const k of keys) if (level >= k) pick = tiers[k];
  return pick ?? tiers[keys[0]] ?? null;
}

/** "2d6" → {count:2, faces:6}; aceita "1d8+2" (o bônus fixo vai em `flat`). */
export function parseDice(expr) {
  const m = String(expr ?? "").replace(/\s+/g, "").match(/^(\d*)d(\d+)([+-]\d+)?$/i);
  if (!m) return null;
  return { count: Number(m[1] || 1), faces: Number(m[2]), flat: Number(m[3] || 0) };
}

/**
 * Aplica Pontos de Amplificação aos dados do Move.
 * @returns {{count:number, faces:number, flat:number, keepHighest:boolean}}
 */
export function amplify({ count, faces, flat = 0 }, points = 0, prof = 2) {
  points = Math.max(0, Math.round(Number(points) * 2) / 2);
  let groups = Math.floor(points / 2);
  const rest = points - groups * 2;
  for (; groups > 0; groups--) {
    const extra = Math.floor(count / 2);
    if (count % 2 === 1) flat += Math.ceil(faces / 4);
    count += extra;
  }
  let keepHighest = false;
  if (rest === 0.5 || rest === 1.5) flat += Math.max(1, Math.floor(prof / 2));
  if (rest === 1 || rest === 1.5) keepHighest = true;
  return { count, faces, flat, keepHighest };
}

/** Pontos de Redução: ímpar → rolar 2× e ficar com o menor; cada 2 pontos → metade do dano final. */
export function reductionPlan(points = 0) {
  points = Math.max(0, Math.floor(Number(points) || 0));
  return { keepLowest: points % 2 === 1, halvings: Math.floor(points / 2) };
}

/**
 * Monta os dados de um Move já com crítico e amplificação.
 * @param {object} o
 * @param {string} o.dice         ex.: "2d6" (já pela faixa de nível)
 * @param {number} [o.mod=0]      MOVE (não é rerrolado; entra na redução final)
 * @param {boolean} [o.crit]      dobra os dados
 * @param {boolean} [o.stab]      rolar 2× e ficar com o maior
 * @param {number} [o.ampPoints]  outros Pontos de Amplificação
 * @param {number} [o.redPoints]  Pontos de Redução
 * @param {number} [o.prof=2]
 * @param {string} [o.stabMode="point"]  "point": STAB vale 1 ponto de amplificação;
 *                                         "separate": STAB rola 2× à parte (ignora acúmulo)
 * @param {boolean} [o.lifeOrb]   Life Orb: +1 dado a cada 3 e os que sobram rolam 2× (maior);
 *                                acumulado com outros efeitos, conta como 1 Ponto de Amplificação
 * @param {boolean} [o.doubleDice] dobra os dados (Deep Sea Tooth), como o crítico
 * @param {number} [o.critMult=2]  multiplicador dos dados no crítico (Sniper = 3)
 */
export function buildDamage({ dice, mod = 0, crit = false, critMult = 2, stab = false, ampPoints = 0, redPoints = 0, prof = 2, stabMode = "point", lifeOrb = false, doubleDice = false, extraDice = 0, diceMult = 1 }) {
  const base = parseDice(dice);
  if (!base) return null;
  // Dados extras (Mestre do Tipo): somados antes da duplicação do crítico.
  // (negativos: Low Kick/Grass Knot em alvos pequenos; mínimo de 1 dado)
  base.count = Math.max(1, base.count + (Math.trunc(Number(extraDice)) || 0));
  // Crítico dobra os dados (Sniper: triplica).
  if (crit) base.count *= Math.max(2, Number(critMult) || 2);
  if (doubleDice) base.count *= 2;
  // Efeitos contínuos (Stockpile, Charge, Fury Cutter, Echoed Voice…).
  base.count *= Math.max(1, Math.trunc(Number(diceMult) || 1));
  let points = Number(ampPoints) || 0;
  if (stab && stabMode === "point") points += 1;
  let bestOfRest = 0;
  if (lifeOrb) {
    if (points > 0) points += 1;
    else {
      bestOfRest = base.count % 3;
      base.count += Math.floor(base.count / 3);
    }
  }
  const amp = amplify(base, points, prof);
  const red = reductionPlan(redPoints);
  let keepHighest = amp.keepHighest || (stab && stabMode === "separate");
  let keepLowest = red.keepLowest;
  // Rolar 2× maior e 2× menor no mesmo ataque se anulam.
  if (keepHighest && keepLowest) keepHighest = keepLowest = false;
  if (keepHighest || keepLowest) bestOfRest = 0;
  return { count: amp.count, faces: amp.faces, flat: amp.flat, mod: Number(mod) || 0, keepHighest, keepLowest, halvings: red.halvings, bestOfRest };
}

/** Fórmula de rolagem do Foundry para o resultado de `buildDamage`. */
export function damageFormula(d) {
  if (!d) return "0";
  const pool = `${d.count}d${d.faces}`;
  let dice = pool;
  if (d.keepHighest) dice = `{${pool}, ${pool}}kh`;
  else if (d.keepLowest) dice = `{${pool}, ${pool}}kl`;
  else if (d.bestOfRest > 0) {
    const rest = `${d.bestOfRest}d${d.faces}`;
    const main = d.count - d.bestOfRest;
    dice = `${main > 0 ? `${main}d${d.faces} + ` : ""}{${rest}, ${rest}}kh`;
  }
  const bonus = d.flat + d.mod;
  return bonus ? `${dice} ${bonus > 0 ? "+" : "-"} ${Math.abs(bonus)}` : dice;
}

/**
 * Resolve o dano depois da rolagem (passos 5–9 da ordem do livro).
 * @param {object} o
 * @param {number} o.total            total rolado (dados + bônus)
 * @param {number} [o.halvings=0]     metades vindas dos Pontos de Redução
 * @param {number} [o.attackerStageBonus=0]  ±Prof×estágio de Ataque/At. Especial
 * @param {boolean} [o.burnedMelee]   queimado e Move corpo a corpo → metade
 * @param {number} [o.defenderStageBonus=0]  Prof×estágio de Defesa/Def. Especial do alvo (positivo reduz)
 * @param {number} [o.effectiveness=1]
 * @param {number} [o.flatReduction=0] redução fixa (ex.: efeitos "reduz em 5")
 */
export function resolveDamage({ total, halvings = 0, attackerStageBonus = 0, burnedMelee = false, defenderStageBonus = 0, effectiveness = 1, flatReduction = 0 }) {
  const steps = [];
  let dmg = Math.max(0, Number(total) || 0);
  steps.push(["rolled", dmg]);
  for (let i = 0; i < halvings; i++) dmg = Math.floor(dmg / 2);
  if (halvings) steps.push(["reduction", dmg]);
  if (attackerStageBonus) { dmg = Math.max(0, dmg + attackerStageBonus); steps.push(["attackerStage", dmg]); }
  if (burnedMelee) { dmg = Math.floor(dmg / 2); steps.push(["burn", dmg]); }
  if (defenderStageBonus) { dmg = Math.max(0, dmg - defenderStageBonus); steps.push(["defenderStage", dmg]); }
  if (flatReduction) { dmg = Math.max(0, dmg - flatReduction); steps.push(["flat", dmg]); }
  dmg = applyEffectiveness(dmg, effectiveness);
  steps.push(["effectiveness", dmg]);
  return { damage: dmg, steps };
}

/** Cura limitada ao máximo. Retorna o PV novo e o quanto foi curado de fato. */
export function applyHealing(current, max, amount) {
  const value = Math.min(max, current + Math.max(0, amount));
  return { value, healed: value - current };
}

/**
 * Dano fora de Moves (p. 56): Fantasma é imune a ataques de Treinador, objetos e cenário; no cenário,
 * o Pokémon é imune ao dano do próprio tipo (Fogo nas chamas, Elétrico nas descargas).
 * @param {object} o {types, nonMove: "environment"|"object"|"trainer"|null, envType}
 * @returns {"ghost"|"ownType"|null}
 */
export function nonMoveImmunity({ types = [], nonMove = null, envType = null } = {}) {
  if (!nonMove) return null;
  const t = new Set(types);
  if (t.has("ghost")) return "ghost";
  if (nonMove === "environment" && envType && t.has(envType)) return "ownType";
  return null;
}

/** Morte instantânea do Treinador: o dano que sobra após 0 PV ≥ PV máximo. */
export function isInstantDeath(currentHP, maxHP, damage) {
  return damage - currentHP >= maxHP;
}

/**
 * Z-Move: dados pelo dano máximo dos dados atuais do Move base (Z-Moves, "Poder").
 * 1–29 → 5d10, 30–34 → 6d10, 35–39 → 7d10, 40–44 → 8d10, 45–59 → 9d10, 60–69 → 8d12, 70+ → 10d10.
 */
export function zMoveDice(maxDamage) {
  const table = [[70, "10d10"], [60, "8d12"], [45, "9d10"], [40, "8d10"], [35, "7d10"], [30, "6d10"]];
  return table.find(([min]) => maxDamage >= min)?.[1] ?? "5d10";
}

/** Dano máximo dos dados de uma expressão (bônus fixo da própria expressão incluído). */
export function maxOf(dice) {
  const d = parseDice(dice);
  return d ? d.count * d.faces + d.flat : 0;
}

/**
 * Max Move: dados pelo dano máximo dos dados atuais do Move base (Geração 8, "Dano").
 * Lutador e Venenoso usam a tabela própria.
 */
export function maxMoveDice(maxDamage, moveType) {
  const special = moveType === "fighting" || moveType === "poison";
  const table = special
    ? [[71, "5d10"], [51, "6d8"], [36, "4d12"], [31, "5d8"], [26, "4d10"], [21, "6d6"]]
    : [[71, "6d12"], [51, "7d10"], [36, "8d8"], [31, "6d10"], [26, "7d8"], [21, "5d10"]];
  return table.find(([min]) => maxDamage >= min)?.[1] ?? (special ? "3d12" : "4d12");
}

/** CD do dano em área do Max Move (criaturas a 3 m do impacto): 15 + MOVE. */
export function maxMoveSplashDC(mod) {
  return 15 + (Number(mod) || 0);
}
