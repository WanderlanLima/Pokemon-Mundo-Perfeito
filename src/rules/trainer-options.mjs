/**
 * Opções do Treinador que dependem da situação ou viram reação (Livro de Regras: Regiões,
 * Origens, Especializações, Talentos e Habilidades gerais). Funções puras: a ligação com o
 * Foundry fica em helpers/trainer-options.mjs.
 */

/* -------------------------------------------- */
/*  Especializações                             */
/* -------------------------------------------- */

/**
 * Bônus de 1d4 da Especialização conforme quantas vezes foi escolhida:
 * rank 2 = pode rolar com vantagem 1×/descanso longo; rank 3 = natural de 2 a 9 conta como 10.
 */
export function specDie(rank = 1) {
  const r = Math.max(1, Math.min(3, Number(rank) || 1));
  return { die: "1d4", advantageOnce: r >= 2, floor10: r >= 3 };
}

/** Dado de redução de dano (Piromaníaco, Metalúrgico, Esquiador): 1d4 → 1d6 → 1d10. */
export function reductionDie(rank = 1) {
  const r = Number(rank) || 1;
  return r >= 3 ? "1d10" : r >= 2 ? "1d6" : "1d4";
}

/** Rank 3: um natural de 2 a 9 conta como 10 (o 1 continua falha). */
export function floorNatural(natural) {
  return natural >= 2 && natural <= 9 ? 10 : natural;
}

/* -------------------------------------------- */
/*  Opções situacionais na janela de rolagem    */
/* -------------------------------------------- */

/**
 * Cada entrada: de onde vem (tipo do item + identificador), em que rolagem vale e o efeito.
 * match: skills (perícias), abilities (teste de perícia ou de atributo com esse atributo),
 *        saves ("any" ou lista), any (qualquer teste de perícia ou atributo).
 * effect: "d4" (Especialização, escala com o rank) ou "adv" (vantagem).
 * spend: gasta um uso do item. environment: só com esse ambiente de Hoenn.
 */
const S = (id, type, source, match, effect, extra = {}) => Object.freeze({ id, type, source, match, effect, ...extra });

export const SITUATIONAL = Object.freeze([
  // Especializações (Habilidade: "adicione 1d4…")
  S("alpinista", "specialization", "alpinista", { skills: ["ath", "acr"] }, "d4"),
  S("alquimista", "specialization", "alquimista", { saves: "any" }, "d4"),
  S("artista-marcial", "specialization", "artista-marcial", { skills: ["acr"] }, "d4"),
  S("campista", "specialization", "campista", { saves: "any" }, "d4"),
  S("domador-de-dragoes", "specialization", "domador-de-dragoes", { abilities: ["cha"] }, "d4"),
  S("domador-de-dragoes-medo", "specialization", "domador-de-dragoes", { saves: "any" }, "d4"),
  S("encantador", "specialization", "encantador", { abilities: ["cha"] }, "d4"),
  S("engenheiro", "specialization", "engenheiro", { any: true }, "d4"),
  S("esquiador", "specialization", "esquiador", { skills: ["acr", "ath"] }, "d4"),
  S("guardiao-dos-passaros", "specialization", "guardiao-dos-passaros", { skills: ["prc"] }, "d4"),
  S("jardineiro", "specialization", "jardineiro", { skills: ["nat"] }, "d4"),
  S("maniaco-por-insetos", "specialization", "maniaco-por-insetos", { skills: ["nat", "inv"] }, "d4"),
  S("metalurgico", "specialization", "metalurgico", { any: true }, "d4"),
  S("mistico", "specialization", "mistico", { skills: ["arc"] }, "d4"),
  S("mistico-medo", "specialization", "mistico", { saves: "any" }, "d4"),
  S("nadador", "specialization", "nadador", { skills: ["ath"] }, "d4"),
  S("piromaniaco", "specialization", "piromaniaco", { any: true }, "d4"),
  S("psiquico", "specialization", "psiquico", { saves: "any" }, "d4"),
  S("sombrio", "specialization", "sombrio", { skills: ["ste", "dec"] }, "d4"),
  // Regiões
  S("alola", "region", "alola", { any: true }, "adv"),
  S("galar-medo", "region", "galar", { saves: ["wis"] }, "adv"),
  S("galar-publico", "region", "galar", { skills: ["prf"] }, "adv"),
  S("hoenn", "region", "hoenn", { abilities: ["wis", "con"], saves: ["wis", "con"] }, "adv", { environment: "any" }),
  S("hoenn-escalada", "region", "hoenn", { skills: ["ath"] }, "adv", { environment: "mountain" }),
  S("unova", "feature", "pessoa-de-muitos-talentos", { skills: ["per", "dec", "prf"] }, "adv", { spend: true }),
  // Origens (vantagem 1×/descanso curto; a segunda 1×/dia)
  S("espirito-competitivo", "feature", "espirito-competitivo", { skills: ["ath"] }, "adv", { spend: true }),
  S("cuidado-natural", "feature", "cuidado-natural", { skills: ["med"] }, "adv", { spend: true }),
  S("presenca-aristocratica", "feature", "presenca-aristocratica", { skills: ["per"] }, "adv", { spend: true }),
  S("fuga-rapida", "feature", "fuga-rapida", { skills: ["dec", "slt"] }, "adv", { spend: true }),
  S("fuga-rapida-dia", "feature", "fuga-rapida-dia", { skills: ["slt"] }, "adv", { spend: true }),
  // Talentos
  S("ator", "feat", "ator", { skills: ["prf", "dec"] }, "adv"),
  S("explorador-de-cavernas", "feat", "explorador-de-cavernas", { skills: ["prc", "inv"] }, "adv"),
  S("explorador-de-cavernas-perigo", "feat", "explorador-de-cavernas", { saves: "any" }, "adv"),
  S("disputador", "feat", "disputador", { skills: ["ath", "acr"] }, "adv"),
  S("mestre-do-tipo", "feat", "mestre-do-tipo", { any: true }, "adv"),
  // Habilidades gerais
  S("determinacao", "feature", "determinacao-do-treinador", { saves: "any" }, "adv")
]);

/** A entrada vale para esta rolagem? kind: "skill" | "ability" | "save"; key: perícia ou atributo. */
export function matchesRoll(match, { kind, key, ability }) {
  if (kind === "save") return match.saves === "any" || (Array.isArray(match.saves) && match.saves.includes(key));
  if (kind !== "skill" && kind !== "ability") return false;
  if (match.any) return true;
  if (kind === "skill" && match.skills?.includes(key)) return true;
  const abl = kind === "skill" ? ability : key;
  return !!match.abilities?.includes(abl);
}

/**
 * Opções situacionais disponíveis numa rolagem.
 * @param {{type: string, identifier: string, rank?: number, uses?: number|null, environment?: string, advUsed?: boolean}[]} items
 * @param {{kind: string, key: string, ability?: string}} roll
 * @returns {{id: string, source: string, type: string, effect: string, spend: boolean, rank: number, die?: string, advantageOnce?: boolean, floor10?: boolean}[]}
 */
export function situationalOptions(items, roll) {
  const out = [];
  for (const entry of SITUATIONAL) {
    const item = items.find(i => i.type === entry.type && i.identifier === entry.source);
    if (!item || !matchesRoll(entry.match, roll)) continue;
    if (entry.environment) {
      if (!item.environment) continue;
      if (entry.environment !== "any" && entry.environment !== item.environment) continue;
    }
    if (entry.spend && !(item.uses > 0)) continue;
    const opt = { id: entry.id, source: entry.source, type: entry.type, effect: entry.effect, spend: !!entry.spend, rank: item.rank ?? 1 };
    if (entry.effect === "d4") Object.assign(opt, specDie(item.rank), { advantageOnce: specDie(item.rank).advantageOnce && !item.advUsed });
    out.push(opt);
  }
  return out;
}

/* -------------------------------------------- */
/*  Talentos com efeito nos Pokémon             */
/* -------------------------------------------- */

/**
 * Mestre do Tipo: Pokémon do tipo escolhido ganham +2 no acerto e no dano (+2 com STAB),
 * 1d4 nas perícias proficientes e +1 dado de dano 1×/combate num Move do tipo.
 */
export function typeMasterEffects(masterType, pokemonTypes = []) {
  if (!masterType || !pokemonTypes.includes(masterType)) return null;
  return { type: masterType, attack: 2, damage: 2, stabDamage: 2, skillDie: "1d4", extraDie: true };
}

/**
 * Pequeno Grande: Pokémon que já pode evoluir (nível mínimo da próxima evolução) e ainda não é a forma final.
 * stagesLeft = estágios até a forma final.
 */
export function littleBigEffects({ stage = 1, stages = 1, level = 1, nextEvoLevel = 0, prof = 2 } = {}) {
  const left = Math.max(0, (Number(stages) || 1) - (Number(stage) || 1));
  if (left <= 0) return null;
  if (nextEvoLevel && level < nextEvoLevel) return null;
  const two = left >= 2;
  return {
    stagesLeft: left,
    attack: 1, dc: 1,
    damage: Math.ceil((Number(prof) || 2) / 2),
    hp: (two ? 2 : 1) * level,
    ac: two ? 2 : 1,
    finalFormMoves: true
  };
}

/** Menor nível das evoluções com requisito de nível (0 = sem requisito de nível). */
export function nextEvolutionLevel(evolutions = []) {
  const levels = evolutions.map(e => Number(e?.level) || 0).filter(l => l > 0);
  return levels.length ? Math.min(...levels) : 0;
}

/* -------------------------------------------- */
/*  Ações                                       */
/* -------------------------------------------- */

/** Curandeiro: 1d6 + 4 + total de Dados de Vida da criatura. */
export const healerFormula = hitDice => `1d6 + 4 + ${Math.max(0, Number(hitDice) || 0)}`;

/** Metalúrgico: redução de 1d4 (escala com o rank) + metade da proficiência (para baixo). */
export const metalProtectionFormula = (rank, prof) => `${reductionDie(rank)} + ${Math.floor((Number(prof) || 2) / 2)}`;

/** Piromaníaco / Esquiador: redução de 1d4 (escala com o rank) + proficiência. */
export const elementReductionFormula = (rank, prof) => `${reductionDie(rank)} + ${Number(prof) || 2}`;

/** Especializações que reduzem dano de um tipo como reação. */
export const ELEMENT_REDUCTION = Object.freeze({ piromaniaco: "fire", esquiador: "ice" });

/** Paldea (Brilho Terastal): +1,5 m nos deslocamentos dos Pokémon que se exercitaram. */
export const TERASTAL_GLOW_METERS = 1.5;

/** Rastreador Pokémon: teste de SAB CD 15. */
export const TRACKER_DC = 15;

/** Análise Estratégica (Estudioso): CD 10 + nível do alvo. */
export const analysisDC = level => 10 + (Number(level) || 1);

/** Sortudo: novo total trocando o d20 (o jogador escolhe qual usar). */
export const swapD20 = (total, natural, d20) => total - natural + d20;
