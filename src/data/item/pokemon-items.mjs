import { ItemDataBase } from "./base.mjs";
import { int, num, str, bool, html } from "../fields.mjs";
import { tierDice } from "../../rules/damage.mjs";
import { bossMods, bossPPMax, actionValue } from "../../rules/bosses.mjs";

const { fields } = foundry.data;

const typeField = (initial = "normal") => str(initial, { choices: () => CONFIG.PMP.types });
const abilityKey = () => new fields.StringField({ required: false, blank: true, initial: "", choices: () => CONFIG.PMP.abilities });

/**
 * Move de Pokémon (Livro de Regras, "Moves"; Gen 8/9; Z-Moves; Max Moves).
 * O atributo usado (MOVE) é o maior entre os listados em `power`.
 */
export class MoveData extends ItemDataBase {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      altName: str(""),
      moveType: typeField(),
      category: str("standard", { choices: () => CONFIG.PMP.moveCategories }),
      power: new fields.SetField(new fields.StringField({ choices: () => CONFIG.PMP.abilities })),
      powerText: str(""),
      activation: new fields.SchemaField({
        type: str("action", { choices: () => CONFIG.PMP.activationTypes }),
        text: str("")
      }),
      pp: new fields.SchemaField({ value: int(10, { min: 0 }), max: int(10, { min: 0 }) }),
      duration: str(""),
      concentration: bool(false),
      range: new fields.SchemaField({ text: str(""), meters: num(0, { min: 0 }), melee: bool(false), self: bool(false) }),
      area: new fields.SchemaField({
        shape: str("", { choices: () => CONFIG.PMP.areaShapes }),
        size: num(0, { min: 0 })
      }),
      attack: str("", { choices: () => CONFIG.PMP.attackKinds }),
      save: new fields.SchemaField({
        ability: abilityKey(),
        statedBase: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
        dcMod: int(0),
        half: bool(false)
      }),
      damage: new fields.SchemaField({
        tiers: new fields.ObjectField({ initial: {} }),
        addMod: bool(true),
        healing: bool(false)
      }),
      effects: new fields.SchemaField({
        conditions: new fields.ArrayField(new fields.SchemaField({
          status: str(""),
          target: str("target", { choices: { self: "PMP.Move.target.self", target: "PMP.Move.target.target" } }),
          trigger: new fields.SchemaField({ kind: str("hit"), min: int(0), max: int(0) }),
          // Tabela: o alvo rola 1d{die} e o efeito vale com min–max (Tri Attack).
          roll: new fields.SchemaField({ die: int(0), min: int(0), max: int(0) }),
          // Só neste(s) ambiente(s), separados por vírgula (Secret Power); vazio = sempre.
          env: str("")
        })),
        stages: new fields.ArrayField(new fields.SchemaField({
          stat: str(""), value: int(0), target: str("target", { choices: { self: "PMP.Move.target.self", target: "PMP.Move.target.target" } }),
          // Sem gatilho (itens antigos): só pelo botão.
          trigger: new fields.SchemaField({ kind: str("manual"), min: int(0), max: int(0) }),
          roll: new fields.SchemaField({ die: int(0), min: int(0), max: int(0) }),
          env: str("")
        })),
        crit19: bool(false),
        // Versão dos dados de efeitos (rules/move-effects.mjs EFFECTS_VERSION); mais antigos usam os do compêndio.
        version: int(0)
      }),
      ignoresSubstitute: bool(false),
      ignoresProtect: bool(false),
      higherLevels: html(),
      notes: str(""),
      known: bool(true)
    };
  }

  prepareDerivedData() {
    super.prepareDerivedData?.();
    // Lendário/Mítico não capturado: PP ilimitado ou em dobro; Energia Lendária 2: PP em dobro (p. 69).
    const actor = this.parent?.actor;
    const boss = actor?.type === "pokemon" ? actor.flags?.["pokemon-mundo-perfeito"]?.boss : null;
    this.ppUnlimited = false;
    if (boss) {
      const m = bossMods(boss, { captured: !!actor.system?.details?.trainer });
      this.pp.max = bossPPMax(this.pp.max, { pp: m.pp, energy: actionValue(boss, "energy") });
      this.ppUnlimited = m.pp === "unlimited";
    }
  }

  get hasDamage() {
    return Object.keys(this.damage.tiers ?? {}).length > 0;
  }

  /** Dados do Move no nível informado (faixas 1/5/10/17). */
  diceAt(level = 1) {
    return tierDice(this.damage.tiers, level);
  }

  /** Atributo MOVE: o melhor entre os listados, com os atributos do ator. */
  bestAbility(actor) {
    const abilities = actor?.system?.abilities;
    if (!abilities || !this.power.size) return null;
    let best = null;
    for (const k of this.power) {
      const mod = abilities[k]?.mod ?? -99;
      if (!best || mod > best.mod) best = { key: k, mod };
    }
    return best;
  }
}

/** Habilidade passiva de Pokémon. */
export class PokemonAbilityData extends ItemDataBase {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      hidden: bool(false)
    };
  }
}

/**
 * Espécie (entrada da Pokédex). É um "molde": arrastar uma espécie para um ator Pokémon
 * (ou usar o assistente) aplica atributos, tipos, PV, CA etc.
 */
export class SpeciesData extends ItemDataBase {
  static defineSchema() {
    const abilities = {};
    for (const key of ["str", "dex", "con", "int", "wis", "cha"]) abilities[key] = int(10, { min: 1, max: 30 });
    const stringList = () => new fields.ArrayField(new fields.StringField());
    return {
      ...super.defineSchema(),
      number: int(0, { min: 0 }),
      types: new fields.ArrayField(typeField()),
      sr: num(0, { min: 0 }),
      srText: str(""),
      size: str("medium", { choices: () => CONFIG.PMP.sizes }),
      sizeText: str(""),
      height: num(0, { min: 0 }),
      minLevel: int(1, { min: 1, max: 20 }),
      eggGroups: stringList(),
      gender: new fields.SchemaField({
        male: num(50, { min: 0, max: 100 }),
        female: num(50, { min: 0, max: 100 }),
        text: str("")
      }),
      stage: int(1, { min: 0 }),
      stages: int(1, { min: 0 }),
      ac: int(10),
      hp: int(1, { min: 1 }),
      hitDie: int(6, { min: 0 }), // 0 = PV fixo (Shedinja)
      speed: new fields.SchemaField({
        walk: num(0, { min: 0 }), swim: num(0, { min: 0 }), fly: num(0, { min: 0 }),
        climb: num(0, { min: 0 }), burrow: num(0, { min: 0 }), text: str("")
      }),
      abilities: new fields.SchemaField(abilities),
      skills: new fields.ArrayField(new fields.StringField()),
      senses: str(""),
      passives: stringList(),
      hiddenPassives: stringList(),
      formChange: str(""),
      evolutionText: str(""),
      evolutions: new fields.ArrayField(new fields.SchemaField({
        to: str(""),
        level: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
        item: new fields.StringField({ required: false, nullable: true, initial: null }),
        condition: str("")
      })),
      levelMoves: new fields.ObjectField({ initial: {} }),
      tms: stringList(),
      eggMoves: stringList(),
      art: str("")
    };
  }
}

export const pokemonItemModels = {
  move: MoveData,
  pokemonAbility: PokemonAbilityData,
  species: SpeciesData
};
