/**
 * CONFIG.PMP — constantes do sistema. Rótulos são chaves de i18n (lang/pt-BR.json).
 */
export const SYSTEM_ID = "pokemon-mundo-perfeito";

export const PMP = {};

/** Os seis atributos. Chaves internas em inglês; rótulos em pt-BR via i18n. */
PMP.abilities = {
  str: { label: "PMP.Ability.str.long", abbr: "PMP.Ability.str.abbr" },
  dex: { label: "PMP.Ability.dex.long", abbr: "PMP.Ability.dex.abbr" },
  con: { label: "PMP.Ability.con.long", abbr: "PMP.Ability.con.abbr" },
  int: { label: "PMP.Ability.int.long", abbr: "PMP.Ability.int.abbr" },
  wis: { label: "PMP.Ability.wis.long", abbr: "PMP.Ability.wis.abbr" },
  cha: { label: "PMP.Ability.cha.long", abbr: "PMP.Ability.cha.abbr" }
};

/** As 18 perícias e o atributo padrão de cada uma (ficha oficial). */
PMP.skills = {
  acr: { label: "PMP.Skill.acr", ability: "dex" },
  ani: { label: "PMP.Skill.ani", ability: "wis" },
  arc: { label: "PMP.Skill.arc", ability: "int" },
  ath: { label: "PMP.Skill.ath", ability: "str" },
  prf: { label: "PMP.Skill.prf", ability: "cha" },
  dec: { label: "PMP.Skill.dec", ability: "cha" },
  ste: { label: "PMP.Skill.ste", ability: "dex" },
  his: { label: "PMP.Skill.his", ability: "int" },
  itm: { label: "PMP.Skill.itm", ability: "cha" },
  ins: { label: "PMP.Skill.ins", ability: "wis" },
  inv: { label: "PMP.Skill.inv", ability: "int" },
  med: { label: "PMP.Skill.med", ability: "wis" },
  nat: { label: "PMP.Skill.nat", ability: "int" },
  prc: { label: "PMP.Skill.prc", ability: "wis" },
  per: { label: "PMP.Skill.per", ability: "cha" },
  slt: { label: "PMP.Skill.slt", ability: "dex" },
  rel: { label: "PMP.Skill.rel", ability: "int" },
  sur: { label: "PMP.Skill.sur", ability: "wis" }
};

/** Perícias entre as quais o Treinador escolhe duas na criação. */
PMP.trainerStartingSkills = ["acr", "ani", "ath", "ste", "itm", "inv", "med", "nat", "prc", "per", "slt", "sur"];

/** Níveis de proficiência de perícia. */
PMP.proficiencyLevels = {
  0: { label: "PMP.Proficiency.none", icon: "fa-regular fa-circle" },
  1: { label: "PMP.Proficiency.proficient", icon: "fa-solid fa-circle" },
  2: { label: "PMP.Proficiency.expert", icon: "fa-solid fa-circle-dot" }
};

/** Os 18 tipos Pokémon e suas cores (usadas em toda a interface). */
PMP.types = {
  normal: { label: "PMP.Type.normal", color: "#9fa19f" },
  fire: { label: "PMP.Type.fire", color: "#e62829" },
  water: { label: "PMP.Type.water", color: "#2980ef" },
  electric: { label: "PMP.Type.electric", color: "#fac000" },
  grass: { label: "PMP.Type.grass", color: "#3fa129" },
  ice: { label: "PMP.Type.ice", color: "#3dcef3" },
  fighting: { label: "PMP.Type.fighting", color: "#ff8000" },
  poison: { label: "PMP.Type.poison", color: "#9141cb" },
  ground: { label: "PMP.Type.ground", color: "#915121" },
  flying: { label: "PMP.Type.flying", color: "#81b9ef" },
  psychic: { label: "PMP.Type.psychic", color: "#ef4179" },
  bug: { label: "PMP.Type.bug", color: "#91a119" },
  rock: { label: "PMP.Type.rock", color: "#afa981" },
  ghost: { label: "PMP.Type.ghost", color: "#704170" },
  dragon: { label: "PMP.Type.dragon", color: "#5060e1" },
  dark: { label: "PMP.Type.dark", color: "#624d4e" },
  steel: { label: "PMP.Type.steel", color: "#60a1b8" },
  fairy: { label: "PMP.Type.fairy", color: "#ef70ef" }
};

/** Estilos de vida (Conduzindo uma Partida → Despesas). */
PMP.lifestyles = {
  wretched: "PMP.Lifestyle.wretched",
  poor: "PMP.Lifestyle.poor",
  modest: "PMP.Lifestyle.modest",
  comfortable: "PMP.Lifestyle.comfortable",
  wealthy: "PMP.Lifestyle.wealthy",
  aristocratic: "PMP.Lifestyle.aristocratic"
};

/** Recarga de usos de habilidades. */
PMP.recoveryPeriods = {
  "": "PMP.Recovery.none",
  sr: "PMP.Recovery.sr",
  lr: "PMP.Recovery.lr",
  day: "PMP.Recovery.day",
  combat: "PMP.Recovery.combat"
};

/** Tempo de ativação (economia de ações). */
PMP.activationTypes = {
  "": "PMP.Activation.none",
  action: "PMP.Activation.action",
  bonus: "PMP.Activation.bonus",
  reaction: "PMP.Activation.reaction",
  move: "PMP.Activation.move",
  free: "PMP.Activation.free",
  minute: "PMP.Activation.minute",
  hour: "PMP.Activation.hour",
  special: "PMP.Activation.special"
};

/** Origem de uma habilidade (campo "Origem" da ficha oficial). */
PMP.featureSources = {
  general: "PMP.FeatureSource.general",
  trainerClass: "PMP.FeatureSource.trainerClass",
  specialization: "PMP.FeatureSource.specialization",
  region: "PMP.FeatureSource.region",
  origin: "PMP.FeatureSource.origin",
  feat: "PMP.FeatureSource.feat",
  other: "PMP.FeatureSource.other"
};

/** Categorias de equipamento (capítulo Itens). */
PMP.gearCategories = {
  equipment: "PMP.Gear.equipment",
  pack: "PMP.Gear.pack",
  clothing: "PMP.Gear.clothing",
  medicine: "PMP.Gear.medicine",
  pokeball: "PMP.Gear.pokeball",
  xItem: "PMP.Gear.xItem",
  treasure: "PMP.Gear.treasure",
  fossil: "PMP.Gear.fossil",
  evolution: "PMP.Gear.evolution",
  berry: "PMP.Gear.berry",
  held: "PMP.Gear.held",
  key: "PMP.Gear.key",
  consumable: "PMP.Gear.consumable",
  vitamin: "PMP.Gear.vitamin",
  mint: "PMP.Gear.mint",
  tm: "PMP.Gear.tm",
  fishing: "PMP.Gear.fishing",
  egg: "PMP.Gear.egg",
  misc: "PMP.Gear.misc"
};

/** Métodos de progressão do Treinador. */
PMP.trainerLevelMethods = {
  gm: "PMP.Settings.LevelMethod.gm",
  teamLevels: "PMP.Settings.LevelMethod.teamLevels",
  pokedex: "PMP.Settings.LevelMethod.pokedex"
};

/** Rótulos das características de progressão do Treinador. */
PMP.trainerFeatures = {
  starter: "PMP.Trainer.Feature.starter",
  specialization: "PMP.Trainer.Feature.specialization",
  trainerClass: "PMP.Trainer.Feature.trainerClass",
  controlUpgrade: "PMP.Trainer.Feature.controlUpgrade",
  asi: "PMP.Trainer.Feature.asi",
  classFeature: "PMP.Trainer.Feature.classFeature",
  pokeslot: "PMP.Trainer.Feature.pokeslot",
  pokemonTracker: "PMP.Trainer.Feature.pokemonTracker",
  trainerAura: "PMP.Trainer.Feature.trainerAura",
  trainerDetermination: "PMP.Trainer.Feature.trainerDetermination",
  trainerFocus: "PMP.Trainer.Feature.trainerFocus",
  keenAttention: "PMP.Trainer.Feature.keenAttention",
  masterTrainer: "PMP.Trainer.Feature.masterTrainer"
};

/* ---------------------------------------------------------------- Pokémon */

/** Categorias de Move. */
PMP.moveCategories = {
  standard: "PMP.Move.category.standard",
  z: "PMP.Move.category.z",
  max: "PMP.Move.category.max",
  gmax: "PMP.Move.category.gmax"
};

/** Forma de ataque do Move. */
PMP.attackKinds = {
  "": "PMP.Move.attack.none",
  melee: "PMP.Move.attack.melee",
  ranged: "PMP.Move.attack.ranged"
};

/** Áreas de efeito (template de medida). */
PMP.areaShapes = {
  "": "PMP.Area.none",
  radius: "PMP.Area.radius",
  cone: "PMP.Area.cone",
  line: "PMP.Area.line",
  cube: "PMP.Area.cube"
};

/** Tamanhos de criatura. */
PMP.sizes = {
  tiny: "PMP.Size.tiny",
  small: "PMP.Size.small",
  medium: "PMP.Size.medium",
  large: "PMP.Size.large",
  huge: "PMP.Size.huge",
  gargantuan: "PMP.Size.gargantuan"
};

/** Tamanho → lado do token em quadrados. */
PMP.tokenSizes = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };

PMP.genders = {
  "": "PMP.Gender.none",
  male: "PMP.Gender.male",
  female: "PMP.Gender.female",
  genderless: "PMP.Gender.genderless"
};

/** Naturezas (rótulos em pt-BR direto; a regra fica em rules/pokemon.mjs). */
PMP.natures = {
  "": "—",
  arrogante: "Arrogante", impulsivo: "Impulsivo", corajoso: "Corajoso", serio: "Sério",
  determinado: "Determinado", apressado: "Apressado", energetico: "Energético", curioso: "Curioso",
  sereno: "Sereno", teimoso: "Teimoso", apatico: "Apático", preguicoso: "Preguiçoso",
  prudente: "Prudente", sabio: "Sábio", travesso: "Travesso", alegre: "Alegre",
  sociavel: "Sociável", ingenuo: "Ingênuo", timido: "Tímido", astuto: "Astuto"
};

/** Onde o Pokémon está. */
PMP.pokemonLocations = {
  team: "PMP.Location.team",
  box: "PMP.Location.box",
  daycare: "PMP.Location.daycare",
  wild: "PMP.Location.wild"
};

/** Rótulos dos estágios. */
PMP.stages = {
  atk: "PMP.Stage.atk",
  spa: "PMP.Stage.spa",
  def: "PMP.Stage.def",
  spd: "PMP.Stage.spd",
  spe: "PMP.Stage.spe",
  acc: "PMP.Stage.acc",
  eva: "PMP.Stage.eva",
  crit: "PMP.Stage.crit"
};

/**
 * Condições (Livro de Regras, "Condições"). `nonVolatile` = condições de status principais
 * (só uma por vez). Ícones do core do Foundry.
 */
PMP.conditions = {
  burned: { label: "PMP.Condition.burned", img: "icons/svg/fire.svg", nonVolatile: true },
  frozen: { label: "PMP.Condition.frozen", img: "icons/svg/frozen.svg", nonVolatile: true },
  paralyzed: { label: "PMP.Condition.paralyzed", img: "icons/svg/lightning.svg", nonVolatile: true },
  poisoned: { label: "PMP.Condition.poisoned", img: "icons/svg/poison.svg", nonVolatile: true },
  badlyPoisoned: { label: "PMP.Condition.badlyPoisoned", img: "icons/svg/acid.svg", nonVolatile: true },
  drowsy: { label: "PMP.Condition.drowsy", img: "icons/svg/daze.svg", nonVolatile: true },
  asleep: { label: "PMP.Condition.asleep", img: "icons/svg/sleep.svg", nonVolatile: true },
  confused: { label: "PMP.Condition.confused", img: "icons/svg/stoned.svg" },
  charmed: { label: "PMP.Condition.charmed", img: "icons/svg/heal.svg" },
  infatuated: { label: "PMP.Condition.infatuated", img: "icons/svg/angel.svg" },
  stunned: { label: "PMP.Condition.stunned", img: "icons/svg/paralysis.svg" },
  frightened: { label: "PMP.Condition.frightened", img: "icons/svg/terror.svg" },
  restrained: { label: "PMP.Condition.restrained", img: "icons/svg/net.svg" },
  grappled: { label: "PMP.Condition.grappled", img: "icons/svg/padlock.svg" },
  prone: { label: "PMP.Condition.prone", img: "icons/svg/falling.svg" },
  blinded: { label: "PMP.Condition.blinded", img: "icons/svg/blind.svg" },
  nauseated: { label: "PMP.Condition.nauseated", img: "icons/svg/biohazard.svg" },
  exhausted: { label: "PMP.Condition.exhausted", img: "icons/svg/degen.svg" },
  fascinated: { label: "PMP.Condition.fascinated", img: "icons/svg/eye.svg" },
  incapacitated: { label: "PMP.Condition.incapacitated", img: "icons/svg/cancel.svg" },
  invisible: { label: "PMP.Condition.invisible", img: "icons/svg/invisible.svg" },
  slowed: { label: "PMP.Condition.slowed", img: "icons/svg/clockwork.svg" },
  petrified: { label: "PMP.Condition.petrified", img: "icons/svg/statue.svg" },
  bleeding: { label: "PMP.Condition.bleeding", img: "icons/svg/blood.svg" },
  suffocating: { label: "PMP.Condition.suffocating", img: "icons/svg/windmill.svg" },
  deafened: { label: "PMP.Condition.deafened", img: "icons/svg/deaf.svg" },
  gracePeriod: { label: "PMP.Condition.gracePeriod", img: "icons/svg/shield.svg" },
  dodging: { label: "PMP.Condition.dodging", img: "icons/svg/wingfoot.svg" },
  submerged: { label: "PMP.Condition.submerged", img: "icons/svg/waterfall.svg" },
  coverHalf: { label: "PMP.Condition.coverHalf", img: "icons/svg/wall.svg" },
  coverThreeQuarters: { label: "PMP.Condition.coverThreeQuarters", img: "icons/svg/tower.svg" },
  coverTotal: { label: "PMP.Condition.coverTotal", img: "icons/svg/castle.svg" },
  hidden: { label: "PMP.Condition.hidden", img: "icons/svg/mystery-man.svg" },
  surprised: { label: "PMP.Condition.surprised", img: "icons/svg/hazard.svg" },
  concentrating: { label: "PMP.Condition.concentrating", img: "icons/svg/aura.svg" },
  burrowed: { label: "PMP.Condition.burrowed", img: "icons/svg/mole.svg" },
  dispirited: { label: "PMP.Condition.dispirited", img: "icons/svg/downgrade.svg" },
  weakened: { label: "PMP.Condition.weakened", img: "icons/svg/degen.svg" },
  onFire: { label: "PMP.Condition.onFire", img: "icons/svg/fire.svg" },
  bewitched: { label: "PMP.Condition.bewitched", img: "icons/svg/heart.svg" },
  fainted: { label: "PMP.Condition.fainted", img: "icons/svg/unconscious.svg" }
};
/** Arte colorida de cada condição (menus da camada visual): assets/icons/conditions/<chave>.svg. */
for (const [k, c] of Object.entries(PMP.conditions)) c.art = `systems/${SYSTEM_ID}/assets/icons/conditions/${k}.svg`;

/** Opções de PV do Dynamax (Geração 8). */
PMP.dynamaxHPModes = {
  double: "PMP.Settings.dynamaxHPMode.double",
  halfDamage: "PMP.Settings.dynamaxHPMode.halfDamage",
  trainerLevel: "PMP.Settings.dynamaxHPMode.trainerLevel",
  dynamaxLevel: "PMP.Settings.dynamaxHPMode.dynamaxLevel"
};

/** Fonte da CD dos Moves. */
PMP.saveDCModes = {
  general: "PMP.Settings.saveDCMode.general",
  stated: "PMP.Settings.saveDCMode.stated"
};

/** Ícones oficiais dos tipos (Livro dos Pokémon, pág. 1). */
for (const key of Object.keys(PMP.types)) PMP.types[key].icon = `systems/${SYSTEM_ID}/assets/types/${key}.webp`;
