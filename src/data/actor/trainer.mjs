import { conditionSpeedMult, exhaustionOf } from "../../rules/condition-effects.mjs";
import { SYSTEM_ID } from "../../config.mjs";
import { abilityMod, proficiencyMultiplier } from "../../rules/core.mjs";
import {
  trainerProgression, trainerMaxHP, trainerAC, TRAINER_HIT_DIE, TRAINER_BASE_SPEED, TRAINER_MAX_LEVEL,
  aggregateBenefits, skillProficiency, CLASS_AC_ABILITY
} from "../../rules/trainer.mjs";
import { int, str, bool, html } from "../fields.mjs";

const { fields } = foundry.data;

/**
 * Dados do Treinador (jogador) e de NPCs humanos.
 * Campos armazenados ficam no schema; valores calculados são criados em prepareDerivedData.
 */
export default class TrainerData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const abilities = {};
    for (const key of Object.keys(CONFIG.PMP.abilities)) {
      abilities[key] = new fields.SchemaField({
        value: int(10, { min: 1, max: 30 }),
        proficient: bool(false)
      });
    }

    const skills = {};
    for (const [key, cfg] of Object.entries(CONFIG.PMP.skills)) {
      skills[key] = new fields.SchemaField({
        value: int(0, { min: 0, max: 2 }),
        ability: str(cfg.ability, { choices: () => CONFIG.PMP.abilities }),
        bonus: int(0)
      });
    }

    return {
      abilities: new fields.SchemaField(abilities),
      skills: new fields.SchemaField(skills),
      attributes: new fields.SchemaField({
        hp: new fields.SchemaField({
          value: int(11, { min: 0 }),
          max: int(11, { min: 0 }),
          temp: int(0, { min: 0 }),
          bonus: int(0)
        }),
        hitDice: new fields.SchemaField({
          spent: int(0, { min: 0 })
        }),
        death: new fields.SchemaField({
          success: int(0, { min: 0, max: 3 }),
          failure: int(0, { min: 0, max: 3 }),
          stable: bool(false)
        }),
        ac: new fields.SchemaField({
          override: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
          bonus: int(0)
        }),
        init: new fields.SchemaField({ bonus: int(0) }),
        movement: new fields.SchemaField({
          walk: int(TRAINER_BASE_SPEED, { min: 0 }),
          swim: int(0, { min: 0 }),
          climb: int(0, { min: 0 }),
          fly: int(0, { min: 0 })
        }),
        inspiration: bool(false)
      }),
      details: new fields.SchemaField({
        level: int(1, { min: 1, max: TRAINER_MAX_LEVEL }),
        xp: int(0, { min: 0 }),
        // Pokédex: espécies registradas (captura/ovo registram sozinhos) + ajuste do Mestre.
        pokedex: new fields.SchemaField({
          species: new fields.SetField(new fields.StringField({ blank: false })),
          extra: int(0)
        }),
        lifestyle: str("modest", { choices: () => CONFIG.PMP.lifestyles }),
        age: str(""),
        height: str(""),
        weight: str(""),
        gender: str(""),
        hometown: str(""),
        goal: str(""),
        biography: html(),
        appearance: html(),
        notes: html()
      }),
      currency: new fields.SchemaField({
        pokedollars: int(0, { min: 0 })
      }),
      badges: new fields.ArrayField(new fields.SchemaField({
        name: str(""),
        place: str(""),
        date: str(""),
        img: new fields.FilePathField({ categories: ["IMAGE"], required: false, blank: true })
      }))
    };
  }

  /** Bônus de proficiência pelo nível. */
  get proficiency() {
    return trainerProgression(this.details.level).prof;
  }

  prepareBaseData() {
    const prog = trainerProgression(this.details.level);
    this.attributes.prof = prog.prof;
    this.progression = {
      pokeslots: prog.slots,
      maxSR: prog.maxSR,
      features: prog.features
    };
  }

  prepareDerivedData() {
    const actor = this.parent;
    const dex = this.details.pokedex;
    dex.count = Math.max(0, dex.species.size + dex.extra);
    const auto = key => game.settings.get(SYSTEM_ID, key);
    const prof = this.attributes.prof;

    // Benefícios dos itens (Região, Origem, Classe, Especialização, Habilidades, Talentos).
    const observant = actor.items.some(i => i.type === "feat" && i.system.identifier === "observador");
    const sources = actor.items.filter(i => i.system.benefits || i.system.abilityBonuses || i.system.grantedSkills);
    const ben = aggregateBenefits(sources.map(i => i.system));
    // Johto (Caminho da Serenidade): perícia estudada no descanso longo, proficiente até o próximo.
    const studied = actor.getFlag?.(SYSTEM_ID, "johtoSkill");
    if (studied && actor.items.some(i => i.type === "region" && i.system.identifier === "johto")) ben.skills.add(studied);
    if (!auto("autoAbilityBonuses")) for (const k of Object.keys(ben.abilities)) ben.abilities[k] = 0;
    const skillsOn = auto("autoGrantedSkills");
    this.benefits = ben;

    // Atributos e testes de resistência.
    for (const [key, ability] of Object.entries(this.abilities)) {
      ability.bonus = ben.abilities[key];
      ability.total = ability.value + ability.bonus;
      ability.mod = abilityMod(ability.total);
      ability.saveGranted = skillsOn && ben.saves.has(key);
      ability.save = ability.mod + (ability.proficient || ability.saveGranted ? prof : 0);
    }

    // Perícias ("se já for proficiente, vira especialista").
    for (const [key, skill] of Object.entries(this.skills)) {
      skill.granted = skillsOn && ben.skills.has(key);
      skill.upgrades = skillsOn ? (ben.upgrades[key] ?? 0) : 0;
      skill.effective = skillProficiency({ base: skill.value, granted: skill.granted, upgrades: skill.upgrades });
      const mod = this.abilities[skill.ability]?.mod ?? 0;
      skill.total = mod + prof * proficiencyMultiplier(skill.effective) + skill.bonus;
      // Observador: +5 nos valores passivos de Percepção e Investigação.
      skill.passive = 10 + skill.total + (observant && ["prc", "inv"].includes(key) ? 5 : 0);
    }

    // Pontos de vida e Dados de Vida.
    const hp = this.attributes.hp;
    if (auto("autoTrainerHP")) {
      hp.max = trainerMaxHP(this.details.level, this.abilities.con.total) + ben.hpPerLevel * this.details.level + hp.bonus;
    }
    // Exaustão 4+: PV máximo pela metade.
    const condOn = auto("autoStatusTurnEffects");
    const exhaustion = condOn ? exhaustionOf(actor) : 0;
    if (exhaustion >= 4) hp.max = Math.floor(hp.max / 2);
    hp.value = Math.min(hp.value, hp.max);
    hp.pct = hp.max ? Math.clamp((hp.value / hp.max) * 100, 0, 100) : 0;

    const hd = this.attributes.hitDice;
    hd.die = `d${TRAINER_HIT_DIE}`;
    hd.max = this.details.level;
    hd.value = Math.max(0, hd.max - hd.spent);

    // CA, iniciativa.
    const ac = this.attributes.ac;
    ac.base = auto("autoTrainerAC") ? trainerAC(this.abilities.dex.total) : 10;
    // Talento Aumento de CA: soma o atributo da Classe (CON enquanto não tiver Classe).
    ac.ability = null;
    if (ben.acClassAbility) {
      const cls = actor.items.find(i => i.type === "trainerClass");
      ac.ability = cls ? (CLASS_AC_ABILITY[cls.system.identifier] ?? "con") : "con";
      ac.base += this.abilities[ac.ability].mod;
    }
    ac.value = (ac.override ?? ac.base) + ac.bonus + ben.ac;

    const init = this.attributes.init;
    init.value = this.abilities.dex.mod + init.bonus + ben.init;

    // Deslocamentos (metros): base da ficha + itens; "igual à caminhada" quando concedido.
    const mv = this.attributes.movement;
    const walk = mv.walk + ben.movement.walk;
    // Condições: Agarrado/Impedido/Atordoado/Exaustão 5 → 0; Lento/Exaustão 2 → metade.
    const sm = condOn ? conditionSpeedMult({ statuses: actor.statuses ?? [], exhaustion }) : 1;
    const cut = v => (sm === 1 ? v : Math.floor((v * sm) / 1.5) * 1.5);
    this.attributes.speeds = {
      walk: cut(walk),
      swim: cut(Math.max(mv.swim + ben.movement.swim, ben.swimWalk ? walk : 0)),
      climb: cut(Math.max(mv.climb + ben.movement.climb, ben.climbWalk ? walk : 0)),
      fly: cut(mv.fly + ben.movement.fly)
    };
    this.attributes.rerollLow = ben.rerollLow;

    // Habilidades com usos dependentes dos dados do ator.
    const rollData = actor.getRollData();
    for (const item of actor.items) item.system.prepareActorData?.(rollData);
  }

  /** Dados expostos às fórmulas (@abilities.wis.mod, @prof, @level…). */
  getRollData() {
    const data = { ...this };
    data.prof = this.attributes.prof;
    data.level = this.details.level;
    return data;
  }
}
