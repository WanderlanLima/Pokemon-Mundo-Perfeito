/**
 * Efeitos das Habilidades de Classe do Treinador sobre os seus Pokémon (Livro de Regras,
 * "Classes de Treinador"). Funções puras: recebem os identificadores das Habilidades que o
 * Treinador possui e devolvem números/flags que a ficha, os Moves, a captura e os ovos usam.
 */

/**
 * Efeitos permanentes (passivos).
 * @param {Set<string>|string[]} ids identificadores das Habilidades do Treinador
 * @param {{wisMod?: number, chaMod?: number, level?: number}} trainer
 */
export function classEffects(ids, { wisMod = 0, chaMod = 0, level = 1 } = {}) {
  const has = new Set(ids);
  const h = id => has.has(id);
  return {
    // Treinador Ás (2): +1 nas rolagens de ataque e dano de todos os Pokémon.
    attack: h("treinador-as") ? 1 : 0,
    damage: h("treinador-as") ? 1 : 0,
    // Ritmo de Combate (Ás 9): +3 m de deslocamento.
    speed: h("ritmo-de-combate") ? 3 : 0,
    // Mente (Guru 5): + SAB do Treinador nas resistências de SAB; confusão rola 2× e fica com o melhor.
    wisSave: h("mente") ? Math.max(0, wisMod) : 0,
    confusionBestOf2: h("mente"),
    // Colecionador (2): Prof ×3 na captura; Especialista em Captura (9): + CAR, cura total ao capturar.
    captureProfMult: h("colecionador-pokemon") ? 3 : 2,
    captureAbility: h("especialista-em-captura") ? chaMod : 0,
    captureHeal: h("especialista-em-captura"),
    // Tenho que Pegar Todos (5): vantagem 1×/descanso longo; falhou → d4 = 4 recupera a Pokébola.
    captureAdvantageUse: h("tenho-que-pegar-todos"),
    ballRecovery: h("tenho-que-pegar-todos"),
    // Comandante (2): Pokémon capturados ganham +1 de Lealdade.
    captureLoyalty: h("comandante") ? 1 : 0,
    // Enfermeiro (2): no descanso longo/Centro Pokémon, até 6 Pokémon recebem PV temporários = nível.
    teamTempHP: h("enfermeiro") ? level : 0,
    // Espírito de Cura (Enfermeiro 9): cura de itens/Moves rola 2× e fica com o maior.
    healBestOf2: h("espirito-de-cura"),
    // Especialista em Aprendizado (Pesquisador 9): Talento extra no nível 10.
    extraTalentAt10: h("especialista-em-aprendizado"),
    // Pokéchef (Mentor 5) → Tutor Capacitado (9) → Tutor Mestre (15).
    treatFormula: h("tutor-mestre") ? "4d6 + 6" : h("tutor-capacitado") ? "2d8 + 4" : "2d4 + 2",
    // Criador: incubação 2× fica com o maior (5); IVs ao chocar (2); shiny melhor (9); +2 para reproduzir (5).
    incubateBestOf2: h("cuidado-e-carinho"),
    rollIVs: h("criador-de-pokemon"),
    goodGenetics: h("boa-genetica"),
    breedBonus: h("cuidado-e-carinho") ? 2 : 0
  };
}

/**
 * Efeitos temporários ativados pelo Treinador ("até o seu próximo turno").
 * Devolve as opções que o Treinador escolhe ao usar a Habilidade.
 */
export function buffOptions(id, { wisMod = 0, chaMod = 0 } = {}) {
  switch (id) {
    // Mentor Pokémon (2): + CAR (mín. 1) no ataque OU no dano OU na CA.
    case "mentor-pokemon": {
      const v = Math.max(1, chaMod);
      return [{ key: "attack", attack: v }, { key: "damage", damage: v }, { key: "ac", ac: v }];
    }
    // Espírito (Guru 15): + SAB no ataque OU no dano.
    case "espirito": {
      const v = Math.max(0, wisMod);
      return [{ key: "attack", attack: v }, { key: "damage", damage: v }];
    }
    // Melhores Amigos (Patrulheiro 15): +2 no acerto e no dano nesta rodada.
    case "melhores-amigos":
      return [{ key: "both", attack: 2, damage: 2 }];
    // Somos Uma Equipe (Comandante 15): vantagem nos ataques; alvos com desvantagem nas resistências.
    case "somos-uma-equipe":
      return [{ key: "team", advantage: true, saveDisadvantage: true }];
    default:
      return null;
  }
}

/** Habilidades que, ao usar, dão PV temporários aos alvos (Pokéchef, Líder Inspirador). */
export const TEMP_HP_FEATURES = Object.freeze(["pokechef", "lider-inspirador"]);

/** Valor de IV pelo d20 (Criador de Pokémon): 1 → −2; 2–3 → −1; 4–17 → 0; 18–19 → +1; 20 → +2. */
export function ivFromD20(d20) {
  if (d20 <= 1) return -2;
  if (d20 <= 3) return -1;
  if (d20 <= 17) return 0;
  if (d20 <= 19) return 1;
  return 2;
}

/**
 * Filhote Brilhante (Livro de Regras, "Hereditariedade Brilhante"): um dos pais → 96+;
 * ambos → 91+. Boa Genética (Criador 9): 91+ e 86+.
 */
export function shinyEggThreshold(shinyParents = 0, goodGenetics = false) {
  if (shinyParents <= 0) return 100;
  const base = shinyParents >= 2 ? 91 : 96;
  return goodGenetics ? base - 5 : base;
}

/* -------------------------------------------- */
/*  Reações e recursos (Capanga, Tático…)       */
/* -------------------------------------------- */

/** Ids das Habilidades e a reserva de pontos que cada uma gasta. */
export const POOLS = Object.freeze({
  // Capanga: Pontos Sombrios (item "capanga", usos = nível).
  sabotage: { feature: "capanga", pool: "capanga", cost: null },
  darkAdvantage: { feature: "encrenca-em-dobro", pool: "capanga", cost: 3 },
  sinisterEvasion: { feature: "renda-se-agora", pool: "capanga", cost: 4 },
  meFirst: { feature: "prepare-se-para-lutar", pool: "capanga", cost: 5 },
  // Tático: Pontos Táticos (item "tatico", usos = nível).
  tacticalHeal: { feature: "tatico", pool: "tatico", cost: null },
  aimedStrike: { feature: "golpe-direcionado", pool: "tatico", cost: 2 },
  raiseDefenses: { feature: "aumente-suas-defesas", pool: "tatico", cost: null },
  notThisTime: { feature: "nao-dessa-vez", pool: "tatico", cost: null },
  // Dados de bônus com os próprios usos.
  battleDie: { feature: "mestre-de-batalha", pool: "mestre-de-batalha", cost: 1 },
  supportDie: { feature: "apoiador", pool: "apoiador", cost: 1 },
  combatRhythm: { feature: "ritmo-de-combate", pool: "ritmo-de-combate", cost: 1 },
  lesson: { feature: "especialista-em-aprendizado", pool: "especialista-em-aprendizado", cost: 1 }
});

/**
 * Pontos para fazer um ataque que acertou errar (Sabotagem: diminuir o total; Aumente Suas Defesas: somar à CA).
 * null = impossível (20 natural ou já errou).
 */
export function missCost({ total, ac, natural }) {
  if (natural === 20 || total < ac) return null;
  return total - ac + 1;
}

/** Pontos para passar num teste que falhou (Aumente Suas Defesas). null = impossível (1 natural ou já passou). */
export function passCost({ total, dc, natural }) {
  if (natural === 1 || total >= dc) return null;
  return dc - total;
}

/** Não Dessa Vez: aumentar a CD em até 5 para o alvo falhar. null = impossível. */
export function failCost({ total, dc, natural }, max = 5) {
  if (natural === 20 || total < dc) return null;
  const need = total - dc + 1;
  return need <= max ? need : null;
}

/** Evasão Sinistra: um nível de resistência (Vulnerável → Neutro → Resistente → Imune). */
export function stepResistance(mult) {
  if (mult >= 4) return 2;
  if (mult >= 2) return 1;
  if (mult >= 1) return 0.5;
  return 0;
}

/** Preparação Estratégica: faixa de informação pelo total do teste de Investigação. */
export function strategicTier(total) {
  return [25, 20, 15, 10].find(dc => total >= dc) ?? 0;
}

/** Capture Styler (Conexão Profunda): horas de cooperação (0 = falhou). */
export const STYLER_DC = Object.freeze({ friendly: 10, neutral: 15, upset: 20 });
export function stylerHours(total, dc) {
  if (total < dc) return 0;
  return 1 + Math.floor((total - dc) / 5);
}

/** Lealdade efetiva: Pokémon acima do SR controlável fica "Desleal" (−3); Guru: "Indiferente" (−2). */
export function controlLoyalty(loyalty, { sr = 0, maxSR = Infinity, guru = false } = {}) {
  if (!(Number(sr) > Number(maxSR))) return loyalty;
  return guru ? -2 : -3;
}

/**
 * Corpo (Guru 9): Habilidades Passivas que o Pokémon deve ter.
 * Duas não ocultas; se já tem a oculta, ela ocupa um dos lugares (ou soma, se só houver uma não oculta).
 */
export function bodyPassives({ normals = [], hidden = [], owned = [] }) {
  const has = new Set(owned.map(n => n.toLowerCase()));
  const hasHidden = hidden.some(h => has.has(h.toLowerCase()));
  if (normals.length < 2 && !hasHidden) return [];
  // Com a oculta: oculta + uma não oculta. Sem ela: duas não ocultas (as que já tem primeiro).
  const slots = hasHidden ? 1 : 2;
  const wanted = normals.slice(0, slots);
  const ownedNormals = normals.filter(n => has.has(n.toLowerCase()));
  const pick = [...new Set([...ownedNormals, ...wanted])].slice(0, Math.max(slots, ownedNormals.length));
  return pick.filter(n => !has.has(n.toLowerCase()));
}

/** Muitas Faces (Versátil 9): duas Habilidades de nível 2 ou uma de nível 5 ou 9. */
export function manyFacesValid(levels = []) {
  if (levels.length === 2) return levels.every(l => l === 2);
  if (levels.length === 1) return levels[0] === 5 || levels[0] === 9;
  return false;
}

/**
 * Move de Nível Superior (Mostre-Me o Que Você Tem): Moves do próximo nível em que o Pokémon aprenderia;
 * no último nível, qualquer Move da lista que ele ainda não conhece.
 */
export function nextLevelMoves(levelMoves = {}, level = 1, known = []) {
  const entries = Array.isArray(levelMoves)
    ? levelMoves.map(e => [Number(e.level ?? 1), e.moves ?? [e.move]])
    : Object.entries(levelMoves).map(([lv, ids]) => [Number(lv), ids]);
  const knownSet = new Set(known.map(n => n.toLowerCase()));
  const next = entries.filter(([lv]) => lv > level).sort((a, b) => a[0] - b[0])[0];
  const list = next ? next[1] : entries.flatMap(([, ids]) => ids);
  return [...new Set(list.filter(Boolean))].filter(n => !knownSet.has(n.toLowerCase()));
}

/** Especialista em Captura: quantas recompensas (a cada 40 espécies capturadas) entre duas contagens. */
export function pokedexRewards(before, after, every = 40) {
  return Math.max(0, Math.floor(after / every) - Math.floor(before / every));
}

/** Recompensas do 2d6 (cada dado é um brinde; dados iguais = o mesmo brinde duas vezes). */
export const POKEDEX_REWARDS = Object.freeze({
  1: { category: "pokeball", count: 5, firstN: 18 },
  2: { category: "xItem", count: 2 },
  3: { category: "berry", count: 10 },
  4: { category: "held", count: 2 },
  5: { category: "evolution", count: 2 },
  6: { category: "vitamin", count: 1 }
});

/**
 * Herança no ovo (Livro de Regras, "Reprodução"): Moves Iniciais possíveis do filhote.
 * Egg Moves que um dos pais conhece + Moves que os dois pais conhecem e que o filhote aprende por nível.
 */
export function inheritedMoves({ eggMoves = [], levelMoves = {}, motherMoves = [], fatherMoves = [] }) {
  const low = a => a.map(n => n.toLowerCase());
  const m = new Set(low(motherMoves));
  const f = new Set(low(fatherMoves));
  const learnable = new Set(low(Array.isArray(levelMoves)
    ? levelMoves.flatMap(e => e.moves ?? [e.move])
    : Object.values(levelMoves).flat()).filter(Boolean));
  const fromEgg = eggMoves.filter(n => m.has(n.toLowerCase()) || f.has(n.toLowerCase()));
  const fromBoth = motherMoves.filter(n => f.has(n.toLowerCase()) && learnable.has(n.toLowerCase()));
  return { egg: [...new Set(fromEgg)], both: [...new Set(fromBoth)] };
}

/** Habilidade passiva do filhote: d20 ≥ 5 mantém a não oculta da mãe; oculta da mãe com d20 ≥ 9. */
export function inheritedPassive({ d20, motherPassive = null, motherHidden = false, normals = [] }) {
  const need = motherHidden ? 9 : 5;
  if (motherPassive && d20 >= need) return motherPassive;
  const others = normals.filter(n => n.toLowerCase() !== (motherPassive ?? "").toLowerCase());
  return others[0] ?? normals[0] ?? motherPassive;
}

/* -------------------------------------------- */
/*  Talentos: Treinador, Pokémon ou os dois     */
/* -------------------------------------------- */

/** Tipo de quem pode ter o talento: "trainer" (Treinador e PNJ), "pokemon" ou "both". */
export function featAllowed(target = "both", actorType = "trainer") {
  if (!target || target === "both") return true;
  return target === (actorType === "pokemon" ? "pokemon" : "trainer");
}
