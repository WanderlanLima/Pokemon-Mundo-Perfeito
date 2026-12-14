/**
 * Regras do Treinador — Livro de Regras: "Criando um Treinador Pokémon",
 * "Progressão de Níveis do Treinador" e "Experiência do Treinador".
 */
import { abilityMod, clamp } from "./core.mjs";

/**
 * Tabela de Progressão de Níveis do Treinador.
 * prof = bônus de proficiência, slots = Pokéslots, maxSR = SR máximo controlável.
 * features = chaves i18n (PMP.Trainer.Feature.*) das características ganhas no nível.
 */
export const TRAINER_PROGRESSION = Object.freeze([
  null,
  { level: 1, prof: 2, slots: 3, maxSR: 2, features: ["starter", "specialization"] },
  { level: 2, prof: 2, slots: 3, maxSR: 2, features: ["trainerClass"] },
  { level: 3, prof: 2, slots: 3, maxSR: 5, features: ["controlUpgrade"] },
  { level: 4, prof: 2, slots: 3, maxSR: 5, features: ["asi"] },
  { level: 5, prof: 3, slots: 4, maxSR: 5, features: ["classFeature", "pokeslot"] },
  { level: 6, prof: 3, slots: 4, maxSR: 8, features: ["controlUpgrade"] },
  { level: 7, prof: 3, slots: 4, maxSR: 8, features: ["specialization"] },
  { level: 8, prof: 3, slots: 4, maxSR: 10, features: ["asi", "controlUpgrade"] },
  { level: 9, prof: 4, slots: 4, maxSR: 10, features: ["classFeature"] },
  { level: 10, prof: 4, slots: 5, maxSR: 10, features: ["pokemonTracker", "pokeslot"] },
  { level: 11, prof: 4, slots: 5, maxSR: 12, features: ["trainerAura", "controlUpgrade"] },
  { level: 12, prof: 4, slots: 5, maxSR: 12, features: ["asi"] },
  { level: 13, prof: 5, slots: 5, maxSR: 12, features: ["trainerDetermination"] },
  { level: 14, prof: 5, slots: 5, maxSR: 14, features: ["trainerFocus", "controlUpgrade"] },
  { level: 15, prof: 5, slots: 6, maxSR: 14, features: ["classFeature", "pokeslot"] },
  { level: 16, prof: 5, slots: 6, maxSR: 14, features: ["asi"] },
  { level: 17, prof: 6, slots: 6, maxSR: 15, features: ["keenAttention", "controlUpgrade"] },
  { level: 18, prof: 6, slots: 6, maxSR: 15, features: ["specialization"] },
  { level: 19, prof: 6, slots: 6, maxSR: 15, features: ["asi"] },
  { level: 20, prof: 6, slots: 6, maxSR: 15, features: ["masterTrainer"] }
]);

export const TRAINER_MAX_LEVEL = 20;
export const TRAINER_HIT_DIE = 8;
export const TRAINER_BASE_SPEED = 9; // metros
/** Níveis com Incremento no Valor de Atributo (ou talento). */
export const ASI_LEVELS = Object.freeze([4, 8, 12, 16, 19]);

export function trainerProgression(level) {
  return TRAINER_PROGRESSION[clamp(Math.floor(Number(level) || 1), 1, TRAINER_MAX_LEVEL)];
}

/**
 * PV máximos do Treinador: 10 + CON no 1º nível; 2 + CON em cada nível seguinte.
 * Recalculado retroativamente quando CON muda (equivale a somar CON × nível).
 */
export function trainerMaxHP(level, conScore) {
  level = clamp(Math.floor(Number(level) || 1), 1, TRAINER_MAX_LEVEL);
  const con = abilityMod(conScore);
  return Math.max(1, 10 + con + (level - 1) * (2 + con));
}

/** CA do Treinador: 10 + modificador de Destreza. */
export function trainerAC(dexScore) {
  return 10 + abilityMod(dexScore);
}

/**
 * Métodos de progressão do Treinador ("Experiência do Treinador").
 * - teamLevels: soma dos níveis dos X Pokémon de maior nível (X = Pokéslots).
 * - pokedex: número de espécies registradas na Pokédex.
 * - gm: XP definido pelo Mestre (nível manual).
 * Cada tabela lista o mínimo necessário para os níveis 2 a 20 (índice 0 = nível 2).
 */
export const TRAINER_LEVEL_TABLES = Object.freeze({
  teamLevels: [3, 6, 9, 12, 20, 24, 28, 32, 36, 50, 55, 60, 65, 70, 90, 96, 102, 108, 114],
  pokedex: [8, 15, 25, 35, 45, 58, 75, 87, 100, 110, 122, 138, 154, 168, 178, 186, 192, 197, 200]
});

/** Nível do Treinador a partir de um valor (soma de níveis ou registros na Pokédex). */
export function trainerLevelFromTable(method, value) {
  const table = TRAINER_LEVEL_TABLES[method];
  if (!table) return null;
  let level = 1;
  for (let i = 0; i < table.length; i++) {
    if (value >= table[i]) level = i + 2;
    else break;
  }
  return level;
}

/**
 * Opção 1: soma dos níveis dos Pokémon de maior nível, usando os Pokéslots do nível atual.
 * Ao subir de nível e ganhar um Pokéslot, a soma é refeita com o novo número de slots
 * (exemplo do livro: Ash 4+4+3 = 11 → nível 4; com 5+4+3 = 12 → nível 5 e passa a somar 4 Pokémon).
 */
export function trainerLevelFromTeam(pokemonLevels) {
  const sorted = [...pokemonLevels].map(Number).filter(n => n > 0).sort((a, b) => b - a);
  let level = 1;
  // Itera até estabilizar: mais slots podem aumentar a soma e o nível.
  for (let guard = 0; guard < 5; guard++) {
    const slots = trainerProgression(level).slots;
    const sum = sorted.slice(0, slots).reduce((a, b) => a + b, 0);
    const next = trainerLevelFromTable("teamLevels", sum);
    if (next <= level) break;
    level = next;
  }
  return level;
}

/** Estilos de vida e o ajuste de Dados de Vida recuperados no descanso longo. */
export const LIFESTYLES = Object.freeze({
  wretched: { costPerDay: 10, hitDiceRecovery: "none" },
  poor: { costPerDay: 20, hitDiceRecovery: -1 },
  modest: { costPerDay: 100, hitDiceRecovery: 0 },
  comfortable: { costPerDay: 200, hitDiceRecovery: 1 },
  wealthy: { costPerDay: 400, hitDiceRecovery: 2 },
  aristocratic: { costPerDay: 1000, hitDiceRecovery: "all" }
});

/**
 * Dados de Vida recuperados ao fim de um descanso longo:
 * metade do total (mínimo 1), ajustado pelo estilo de vida.
 */
export function hitDiceRecoveredOnLongRest(maxHitDice, lifestyle = "modest") {
  const rule = LIFESTYLES[lifestyle]?.hitDiceRecovery ?? 0;
  if (rule === "none") return 0;
  if (rule === "all") return maxHitDice;
  return clamp(Math.max(1, Math.floor(maxHitDice / 2)) + rule, 0, maxHitDice);
}

/**
 * Situação da progressão pelo método escolhido (Opção 1 = teamLevels, Opção 2 = pokedex).
 * - value: soma dos níveis dos Pokémon de maior nível (até os Pokéslots) ou nº de registros;
 * - suggested: nível que o valor alcança;
 * - next: valor necessário para o nível seguinte ao sugerido (null no 20º).
 * O Pokémon de maior nível não precisa estar na equipe: contam todos os do Treinador.
 * @returns {{method: string, value: number, suggested: number, next: number|null}|null}
 */
export function trainerLevelProgress(method, { pokemonLevels = [], pokedex = 0 } = {}) {
  const table = TRAINER_LEVEL_TABLES[method];
  if (!table) return null;
  let suggested, value;
  if (method === "teamLevels") {
    suggested = trainerLevelFromTeam(pokemonLevels);
    const slots = trainerProgression(suggested).slots;
    value = [...pokemonLevels].map(Number).filter(n => n > 0).sort((a, b) => b - a)
      .slice(0, slots).reduce((a, b) => a + b, 0);
  } else {
    value = Math.max(0, Math.floor(Number(pokedex) || 0));
    suggested = trainerLevelFromTable(method, value);
  }
  const next = suggested >= TRAINER_MAX_LEVEL ? null : table[suggested - 1];
  return { method, value, suggested, next };
}

/** Níveis em que o Treinador escolhe uma nova Especialização (além do 1º). */
export const SPECIALIZATION_LEVELS = Object.freeze([7, 18]);
/** Nível da escolha da Classe de Treinador. */
export const CLASS_LEVEL = 2;
/** Limite de atributo pelo Incremento no Valor de Atributo. */
export const ASI_CAP = 20;

/**
 * Valida o Incremento no Valor de Atributo: +2 em um atributo, ou +1 em dois diferentes,
 * sem passar de 20. `scores` = valores atuais (com bônus). Devolve as mudanças ou um erro.
 * @returns {{changes?: Record<string, number>, error?: string}}
 */
export function applyASI(scores, { mode, first, second } = {}) {
  if (mode === "feat") return { changes: {} };
  const changes = {};
  if (mode === "double") {
    if (!first) return { error: "missing" };
    changes[first] = 2;
  } else if (mode === "split") {
    if (!first || !second) return { error: "missing" };
    if (first === second) return { error: "same" };
    changes[first] = 1;
    changes[second] = 1;
  } else return { error: "mode" };
  for (const [k, v] of Object.entries(changes)) {
    if ((Number(scores[k]) || 0) + v > ASI_CAP) return { error: "cap", ability: k };
  }
  return { changes };
}

/**
 * Nível de proficiência numa perícia: 0 = sem, 1 = proficiente, 2 = especialista.
 * base = marcado na ficha; granted = alguma fonte dá proficiência;
 * upgrade = alguma fonte diz "ganha proficiência; se já for proficiente, vira especialista".
 * Duas fontes de "upgrade" também dão especialista (proficiente pela 1ª, especialista pela 2ª).
 */
export function skillProficiency({ base = 0, granted = false, upgrades = 0 } = {}) {
  let level = Math.max(Number(base) || 0, granted ? 1 : 0);
  for (let i = 0; i < upgrades; i++) level = Math.min(2, level + 1);
  return level;
}

/**
 * Soma os benefícios dos itens do Treinador.
 * @param {Array<{abilityBonuses?, grantedSkills?, benefits?}>} list sistemas dos itens
 */
export function aggregateBenefits(list = []) {
  const out = {
    abilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    skills: new Set(), upgrades: {}, saves: new Set(),
    ac: 0, init: 0, hpPerLevel: 0,
    movement: { walk: 0, swim: 0, climb: 0, fly: 0 },
    swimWalk: false, climbWalk: false, rerollLow: 0, acClassAbility: false
  };
  for (const sys of list) {
    if (!sys) continue;
    for (const [k, v] of Object.entries(sys.abilityBonuses ?? {})) if (k in out.abilities) out.abilities[k] += Number(v) || 0;
    for (const s of sys.grantedSkills ?? []) if (s) out.skills.add(s);
    const b = sys.benefits;
    if (!b) continue;
    for (const s of b.expertise ?? []) if (s) out.upgrades[s] = (out.upgrades[s] ?? 0) + 1;
    for (const s of b.saves ?? []) if (s) out.saves.add(s);
    out.ac += Number(b.ac) || 0;
    out.init += Number(b.init) || 0;
    out.hpPerLevel += Number(b.hpPerLevel) || 0;
    for (const k of Object.keys(out.movement)) out.movement[k] += Number(b.movement?.[k]) || 0;
    out.swimWalk ||= !!b.swimWalk;
    out.climbWalk ||= !!b.climbWalk;
    out.rerollLow = Math.max(out.rerollLow, Number(b.rerollLow) || 0);
    out.acClassAbility ||= !!b.acClassAbility;
  }
  return out;
}

/** Atributo somado à CA pelo talento Aumento de CA, conforme a Classe (CON sem Classe). */
export const CLASS_AC_ABILITY = Object.freeze({
  "treinador-as": "wis", versatil: "wis", enfermeiro: "wis", patrulheiro: "wis", guru: "wis",
  pesquisador: "int", tatico: "int", "criador-de-pokemon": "int",
  "mentor-pokemon": "cha", "colecionador-pokemon": "cha", comandante: "cha", capanga: "cha"
});
