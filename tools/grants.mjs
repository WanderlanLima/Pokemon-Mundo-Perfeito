/**
 * Automação das opções do Treinador, escrita à mão a partir do Livro de Regras (e Gen 9 para Paldea).
 * O texto do livro vem da extração; aqui fica só a mecânica, revisável item por item.
 *
 * Campos de cada entrada:
 * - abilities: bônus fixos de atributo        → system.abilityBonuses
 * - skills: perícias proficientes fixas        → system.grantedSkills
 * - benefits: expertise ("se já for proficiente, vira especialista"), saves, ac, init, hpPerLevel,
 *             movement {walk, swim, climb, fly} em metros, swimWalk, climbWalk, rerollLow, acClassAbility
 * - choose: escolhas feitas ao adicionar o item (lista, na ordem):
 *     { type: "abilitySet", options: [{dex: 2, str: 1}, …] }   um conjunto entre vários
 *     { type: "asi" }                                         +2 em um ou +1 em dois (qualquer atributo)
 *     { type: "ability", options: ["str", "dex"] | "any", amount: 1, save: false }  um atributo (+ resistência)
 *     { type: "skill", options: [...] | "any", count: n, expertise: false }        perícias
 *     { type: "option", label, options: [{ label, benefits }] }                    opção nomeada
 *     { type: "feat", target: "trainer" }  /  { type: "specialization" }           abre o seletor depois
 * - ifRegion: { regiao: { benefits } }   benefício extra se o Treinador for dessa Região
 * - features: Habilidades com usos criadas junto (somem ao remover o item); id = identificador da Habilidade
 * - uses: usos do próprio item (talentos)
 * - formula: rolada no chat ao usar o item
 * - startingMoney: ₽ inicial fixo (Origem Nobre)
 */
const SR = "sr";
const LR = "lr";

export const REGION_GRANTS = {
  alola: { abilities: { int: 2, cha: 1 }, skills: ["nat"] },
  hoenn: {
    abilities: { wis: 2, int: 1 }, skills: ["sur"],
    choose: [{
      type: "option", label: "Nada Como o Nosso Lar — ambiente", options: [
        { label: "Costa (natação igual à caminhada)", benefits: { swimWalk: true, environment: "coast" } },
        { label: "Deserto", benefits: { environment: "desert" } },
        { label: "Floresta", benefits: { environment: "forest" } },
        { label: "Montanha (escalada 6 m)", benefits: { movement: { climb: 6 }, environment: "mountain" } }
      ]
    }]
  },
  johto: {
    abilities: { int: 2, str: 1 }, skills: ["his"],
    features: [{ id: "caminho-da-serenidade", name: "Caminho da Serenidade", uses: "1", recovery: SR, text: "Quando falhar em um teste de perícia ou de resistência de Sabedoria ou Carisma, role novamente e use o novo resultado. Durante um descanso longo, você pode estudar uma nova perícia e ser proficiente nela até o próximo descanso longo." }]
  },
  kalos: {
    abilities: { cha: 2, int: 1 }, skills: ["per"], benefits: { rerollLow: 2 },
    features: [{ id: "bonne-chance", name: "Bonne Chance (19 crítico)", uses: "1", recovery: LR, text: "Uma vez por descanso longo, considere um 19 natural em um teste de perícia ou de resistência como sucesso crítico. (Rolar de novo os resultados 1 e 2 já é automático.)" }]
  },
  kanto: {
    skills: ["inv"],
    choose: [{ type: "asi" }, { type: "feat", target: "trainer" }]
  },
  sinnoh: {
    abilities: { con: 2, str: 1 }, skills: ["ath"], benefits: { saves: ["con"], ac: 2 },
    features: [{ id: "corpo-e-mente", name: "Corpo e Mente (reduzir dano)", uses: "1", recovery: SR, formula: "1d12 + @abilities.con.mod", text: "Quando sofrer dano, use sua reação para rolar 1d12 + modificador de Constituição e reduzir o dano por esse total." }]
  },
  unova: {
    abilities: { dex: 2, wis: 1 }, skills: ["ins"],
    choose: [{ type: "skill", options: "any", count: 2 }],
    features: [{ id: "pessoa-de-muitos-talentos", name: "Pessoa de Muitos Talentos (vantagem urbana)", uses: "1", recovery: LR, text: "Uma vez por descanso longo, faça um teste de Persuasão, Enganação ou Atuação em ambiente urbano com vantagem." }]
  },
  galar: {
    skills: ["itm"],
    choose: [{ type: "abilitySet", options: [{ dex: 2, str: 1 }, { str: 2, dex: 1 }] }]
  },
  paldea: {
    abilities: { int: 2, cha: 1 }, skills: ["inv"],
    features: [{ id: "brilho-terastal", name: "Brilho Terastal", text: "No fim de um descanso longo, escolha os Pokémon que se exercitaram com você: eles ganham +1,5 m em todos os deslocamentos até o seu próximo descanso longo (montado: +3 m de caminhada e ignora terreno difícil natural)." }]
  }
};

const twice = (id, name, a, b) => [
  { id, name: `${name} (vantagem)`, uses: "1", recovery: SR, text: a },
  ...(b ? [{ id: `${id}-dia`, name: `${name} (uma vez por dia)`, uses: "1", recovery: LR, text: b }] : [])
];

export const ORIGIN_GRANTS = {
  "atleta-o-forte": {
    ifRegion: { galar: { benefits: { expertise: ["ath"] } } },
    features: twice("espirito-competitivo", "Espírito Competitivo", "Role duas vezes um teste de Atletismo para correr, escalar ou nadar e use o melhor.")
  },
  "conhecedor-o-tranquilo": {
    features: twice("cuidado-natural", "Cuidado Natural", "Role duas vezes um teste de Sabedoria (Medicina) e use o melhor.",
      "Gaste 10 minutos cuidando de um Treinador ou Pokémon consciente: ele recupera PV iguais ao seu modificador de Sabedoria + o nível do alvo (mínimo 1) e tem vantagem contra envenenado por 24 horas.")
  },
  "nobre-o-esnobe": {
    startingMoney: 2600,
    features: twice("presenca-aristocratica", "Presença Aristocrática", "Role duas vezes um teste de Carisma (Persuasão) com pessoas acostumadas à etiqueta ou autoridade e use o melhor.",
      "Discursar por 1 minuto: até 6 ouvintes têm vantagem em um teste de perícia à sua escolha na próxima hora.")
  },
  "encrenqueiro-o-afiado": {
    features: twice("fuga-rapida", "Fuga Rápida", "Role duas vezes um teste de Enganação ou Prestidigitação para despistar, improvisar ou escapar e use o melhor.",
      "Faça um teste de Prestidigitação com vantagem para resolver um obstáculo simples.")
  },
  "estudioso-o-cerebro": {
    features: [
      { id: "analise-estrategica", name: "Análise Estratégica", uses: "max(1, 1 + @abilities.int.mod)", recovery: LR, text: "Ação bônus: teste de Investigação (CD 10 + nível do alvo) para descobrir os tipos do Pokémon e se ele resiste ou é vulnerável ao Move planejado." },
      { id: "analise-estrategica-orientar", name: "Análise Estratégica (orientar)", uses: "1", recovery: LR, text: "Conceda vantagem a um aliado em uma rolagem de ataque ou resistência contra o alvo analisado." }
    ]
  }
};

const ABILITY = (k) => ({ abilities: { [k]: 1 } });
const PICK = (options) => ({ choose: [{ type: "ability", options, amount: 1 }] });

export const SPECIALIZATION_GRANTS = {
  "guardiao-dos-passaros": { skills: ["prc"] },
  "maniaco-por-insetos": { skills: ["nat"] },
  campista: { skills: ["sur"] },
  "domador-de-dragoes": ABILITY("wis"),
  engenheiro: ABILITY("int"),
  piromaniaco: ABILITY("con"), // redução de dano de Fogo: botão no card de dano
  jardineiro: { skills: ["nat"] },
  "artista-marcial": {
    ...PICK(["str", "dex", "con"]),
    features: [{ id: "artista-marcial-refazer", name: "Artista Marcial (refazer a rolagem)", uses: "1", recovery: LR, text: "Quando falhar em um teste de perícia ou de resistência que faria você ficar Caído, Agarrado ou ser movido contra a sua vontade, refaça a rolagem e use o novo resultado." }]
  },
  alpinista: PICK(["str", "dex", "con"]),
  mistico: { skills: ["arc"] },
  metalurgico: {
    ...PICK(["str", "con"]),
    features: [{ id: "metalurgico-protecao", name: "Metalúrgico (proteção improvisada)", text: "Ao concluir um descanso curto ou longo, escolha você ou um de seus Pokémon: até o próximo descanso, ele reduz em 1d4 + metade da proficiência o dano de um ataque (o dado aumenta com o rank)." }]
  },
  psiquico: ABILITY("int"),
  nadador: { abilities: { con: 1 }, benefits: { swimWalk: true } },
  encantador: ABILITY("cha"),
  sombrio: { choose: [{ type: "skill", options: ["dec", "ste"], count: 1 }] },
  alquimista: {
    choose: [{ type: "skill", options: ["med", "inv"], count: 1 }],
    features: [{ id: "alquimista-pocao", name: "Alquimista (preparar Poção)", uses: "1", recovery: LR, text: "Crie uma Poção, que pode ser usada em até 24 horas." }]
  },
  "jogador-de-equipe": {
    choose: [{ type: "ability", options: "any", amount: 1 }],
    features: [{ id: "jogador-de-equipe-inspirar", name: "Jogador de Equipe (inspirar)", uses: "1", recovery: SR, text: "Conceda 1d4 ao próximo teste de perícia ou rolagem de ataque de um aliado (ou como reação, antes da rolagem)." }]
  },
  esquiador: {
    choose: [{ type: "skill", options: ["acr", "ath"], count: 1 }],
    features: [{ id: "esquiador-reducao", name: "Esquiador (reduzir dano de Gelo)", formula: "1d4 + @prof", text: "Reação ao sofrer dano de Gelo: reduza o dano em 1d4 + bônus de proficiência." }]
  }
};

/** Habilidades de Classe (chave = sourceId "classe:habilidade"). */
export const CLASS_FEATURE_GRANTS = {
  "patrulheiro:patrulheiro": { benefits: { expertise: ["nat", "sur"], movement: { walk: 3 } } },
  "enfermeiro:enfermeiro": { benefits: { expertise: ["med"] } },
  "pesquisador:pesquisador": { choose: [{ type: "skill", options: ["arc", "his", "inv", "nat", "rel"], count: 1, expertise: true }] },
  "guru:guru": { benefits: { expertise: ["per"] } },
  "versatil:versatil": { choose: [{ type: "skill", options: "any", count: 2 }, { type: "specialization" }] },
  // Dados de bônus: rolados no chat ao usar (o jogador soma onde o livro manda).
  "treinador-as:mestre-de-batalha": { formula: "1d6" },
  "treinador-as:ritmo-de-combate": { formula: "1d6" },
  "versatil:apoiador": { formula: "1d6" },
  "comandante:lider-inspirador": { formula: "@level + @abilities.cha.mod" },
  // Usos que o texto do livro dá e a extração não pegou.
  "patrulheiro:conexao-profunda": { uses: { max: "max(1, @abilities.wis.mod)", recovery: "lr" } },
  "patrulheiro:ligacao-forte": { uses: { max: "2", recovery: "lr" } },
  "pesquisador:preparacao-estrategica": { uses: { max: "1", recovery: "sr" } }
};

export const FEAT_GRANTS = {
  acrobata: { abilities: { dex: 1 }, benefits: { expertise: ["acr"] } },
  alerta: { benefits: { init: 5 } },
  "adepto-de-terreno": { choose: [{ type: "option", label: "Terreno", options: [
    ["beach", "Praia"], ["ocean", "Oceano"], ["river", "Rio e Lago"], ["swamp", "Pântano"], ["forest", "Floresta"],
    ["jungle", "Selva"], ["field", "Campo"], ["savanna", "Savana"], ["hill", "Colina"], ["mountain", "Montanha"],
    ["canyon", "Cânion"], ["cave", "Caverna"], ["desert", "Deserto"], ["snow", "Neve"], ["volcano", "Vulcão"],
    ["ruins", "Ruínas"], ["city", "Cidades"]
  ].map(([terrain, label]) => ({ label, benefits: { terrain } })) }] },
  atleta: PICK(["str", "dex"]),
  ator: ABILITY("cha"),
  "dedos-rapidos": { abilities: { dex: 1 }, benefits: { expertise: ["slt"] } },
  "aumento-de-ca": { benefits: { acClassAbility: true } },
  "mente-afiada": ABILITY("int"),
  "mestre-do-tipo": { choose: [{ type: "specType" }] },
  mobilidade: { benefits: { movement: { walk: 3 } } },
  musculoso: { abilities: { str: 1 }, benefits: { expertise: ["ath"] } },
  observador: PICK(["int", "wis"]),
  perceptivo: { abilities: { wis: 1 }, benefits: { expertise: ["prc"] } },
  perito: { choose: [{ type: "skill", options: "any", count: 3 }] },
  resiliente: { choose: [{ type: "ability", options: "any", amount: 1, save: true }] },
  resistente: ABILITY("con"),
  robusto: { benefits: { hpPerLevel: 2 } },
  sorrateiro: { abilities: { dex: 1 }, benefits: { expertise: ["ste"] } },
  sortudo: { uses: { max: "3", recovery: LR } }
};

/**
 * Alvo do talento: no livro é um ícone ao lado do título (boné = Treinador, Pikachu = Pokémon).
 * Tabela lida das páginas 74–80 do Livro de Regras; o que não estiver aqui serve aos dois.
 */
export const FEAT_TARGET = {
  // Só Treinador
  curandeiro: "trainer", "mestre-do-tipo": "trainer", "pequeno-grande": "trainer", sortudo: "trainer",
  // Só Pokémon
  "adepto-de-terreno": "pokemon", alerta: "pokemon", "controlador-de-area": "pokemon", "corpo-apto": "pokemon",
  "escultor-de-poder": "pokemon", "explorador-das-profundezas": "pokemon", "explorador-dos-ceus": "pokemon",
  "explorador-dos-mares": "pokemon", incansavel: "pokemon", "investida-poderosa": "pokemon",
  "mestre-de-combate-a-distancia": "pokemon", "mestre-de-combate-corpo-a-corpo": "pokemon", "move-extra": "pokemon",
  sentinela: "pokemon"
  // Os dois: Acrobata, Atleta, Ator, Aumento de CA, Dedos Rápidos, Disputador, Esquivo, Explorador de Cavernas,
  // Mente Afiada, Mobilidade, Musculoso, Observador, Perceptivo, Perito, Resiliente, Resistente, Robusto, Sorrateiro.
};
