import { heldKeys } from "../../helpers/held-items.mjs";
import { transformerOf } from "../../helpers/transformer.mjs";
import { contSpeedMult, globalActive } from "../../helpers/continuous-moves.mjs";
import { abilityKeys, battleFlags } from "../../helpers/abilities.mjs";
import { storedWeather, battleTerrain } from "../../helpers/battlefield.mjs";
import { statusMovementMult } from "../../rules/conditions.mjs";
import { conditionSpeedMult, exhaustionOf } from "../../rules/condition-effects.mjs";
import { quickFeet } from "../../rules/extras.mjs";
import { applyFormAbilities, battleTypes, FORM_ABILITY, highestAbility } from "../../rules/forms.mjs";
import { fieldStatMods, weatherGroup } from "../../rules/abilities.mjs";
import { pokemonEffects } from "../../helpers/trainer-classes.mjs";
import { trainerOptionEffects } from "../../helpers/trainer-options.mjs";
import { controlLoyalty } from "../../rules/trainer-classes.mjs";
import { sheetModifiers } from "../../rules/held-items.mjs";
import { SYSTEM_ID } from "../../config.mjs";
import { abilityMod, proficiencyMultiplier } from "../../rules/core.mjs";
import { aggregateBenefits, skillProficiency } from "../../rules/trainer.mjs";
import {
  pokemonProficiency, pokemonMaxHP, natureModifiers, loyaltySaveBonus, evPointsAtLevel,
  pokemonLevelFromXP, xpForNextLevel, POKEMON_MAX_LEVEL
} from "../../rules/pokemon.mjs";
import { STAGE_KEYS, speedModifiers, evasionBonus } from "../../rules/stages.mjs";
import { defensiveProfile } from "../../rules/types.mjs";
import { bossMods, actionValue } from "../../rules/bosses.mjs";
import { int, num, str, bool, html } from "../fields.mjs";

const { fields } = foundry.data;

/**
 * Dados do Pokémon. Atributos = base da espécie + EV + natureza; PV e CA vêm da espécie,
 * com PV por nível acima do nível mínimo (desligável).
 */
export default class PokemonData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const abilities = {};
    for (const key of Object.keys(CONFIG.PMP.abilities)) {
      abilities[key] = new fields.SchemaField({
        value: int(10, { min: 1, max: 40 }),
        ev: int(0, { min: 0, max: 4 }),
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
    const stages = {};
    for (const k of STAGE_KEYS) stages[k] = int(0, { min: -6, max: 6 });
    const typeField = () => new fields.StringField({ required: true, blank: true, initial: "", choices: () => CONFIG.PMP.types });

    return {
      abilities: new fields.SchemaField(abilities),
      skills: new fields.SchemaField(skills),
      species: new fields.SchemaField({
        uuid: str(""),
        name: str(""),
        identifier: str(""),
        number: int(0, { min: 0 })
      }),
      types: new fields.SchemaField({ primary: typeField(), secondary: typeField(), tera: typeField() }),
      attributes: new fields.SchemaField({
        hp: new fields.SchemaField({
          value: int(10, { min: 0 }),
          max: int(10, { min: 0 }),
          temp: int(0, { min: 0 }),
          bonus: int(0),
          base: int(10, { min: 1 }),
          hitDie: int(6, { min: 0 }) // 0 = PV fixo (Shedinja)
        }),
        ac: new fields.SchemaField({ base: int(10), bonus: int(0) }),
        init: new fields.SchemaField({ bonus: int(0) }),
        movement: new fields.SchemaField({
          walk: num(9, { min: 0 }), swim: num(0, { min: 0 }), fly: num(0, { min: 0 }),
          climb: num(0, { min: 0 }), burrow: num(0, { min: 0 })
        }),
        senses: str(""),
        sr: num(0, { min: 0 }),
        size: str("medium", { choices: () => CONFIG.PMP.sizes }),
        stages: new fields.SchemaField(stages),
        statusTurns: new fields.ObjectField({ initial: {} })
      }),
      details: new fields.SchemaField({
        level: int(1, { min: 1, max: POKEMON_MAX_LEVEL }),
        minLevel: int(1, { min: 1, max: POKEMON_MAX_LEVEL }),
        capturedLevel: int(0, { min: 0, max: POKEMON_MAX_LEVEL }), // 0 = desde o nível 1 / desconhecido
        xp: int(0, { min: 0 }),
        gender: str("", { choices: () => CONFIG.PMP.genders }),
        shiny: bool(false),
        nature: str("", { choices: () => CONFIG.PMP.natures }),
        loyalty: int(0, { min: -3, max: 3 }),
        heldItem: str(""),
        pokeball: str(""),
        trainer: str(""),
        location: str("team", { choices: () => CONFIG.PMP.pokemonLocations }),
        wild: bool(false),
        alpha: bool(false),
        evolutionStage: int(1, { min: 0 }),
        evolutionStages: int(1, { min: 0 }),
        nextEvoLevel: int(0, { min: 0 }), // nível mínimo da próxima evolução (0 = sem requisito de nível)
        eggGroups: new fields.ArrayField(new fields.StringField()),
        biography: html(),
        notes: html()
      }),
      battle: new fields.SchemaField({
        mega: bool(false),
        dynamax: new fields.SchemaField({ active: bool(false), turns: int(0, { min: 0 }), gigantamax: bool(false), level: int(0, { min: 0, max: 5 }) }),
        terastal: bool(false),
        zUsed: int(0, { min: 0 })
      })
    };
  }

  get proficiency() {
    return this.attributes.prof;
  }

  /** Treinador dono (ator), se houver. */
  get trainerActor() {
    const id = this.details.trainer;
    if (!id) return null;
    return game.actors?.get(id) ?? (id.includes(".") ? fromUuidSync(id) : null);
  }

  /** Tipos atuais (em batalha podem mudar: Forecast, Mimicry, Protean, Zen Mode…). */
  get typeList() {
    const list = this.battleTypes ?? [this.types.primary, this.types.secondary].filter(Boolean);
    // Roost: sem o tipo Voador até o início do próximo turno (Voador puro vira Normal).
    if (list.includes("flying") && this.parent?.flags?.[SYSTEM_ID]?.cont?.roost && game.combat?.started) {
      const rest = list.filter(t => t !== "flying");
      return rest.length ? rest : ["normal"];
    }
    return list;
  }

  /** Tipos defensivos: com Terastalização ativa, vale só o Tera Tipo. */
  get defensiveTypes() {
    return this.battle.terastal && this.types.tera ? [this.types.tera] : this.typeList;
  }

  prepareBaseData() {
    const setting = key => game.settings.get(SYSTEM_ID, key);
    const trainerProf = this.trainerActor?.system?.attributes?.prof;
    this.attributes.prof = setting("pokemonProfSource") === "trainer" && trainerProf
      ? trainerProf
      : pokemonProficiency(this.details.level);
  }

  prepareDerivedData() {
    const actor = this.parent;
    const auto = key => game.settings.get(SYSTEM_ID, key);
    const prof = this.attributes.prof;
    const nature = natureModifiers(this.details.nature);
    // Atualização de Controle: acima do SR controlável o Pokémon fica "Desleal" (Guru: "Indiferente").
    // Berries de atributo (Pomeg, Kelpsy, Qualot, Hondew, Grepa, Tomato) até o descanso longo.
    const berry = actor.flags?.[SYSTEM_ID]?.traitBerries ?? {};
    this.traitBerries = berry;
    // Soothe Bell: Lealdade negativa volta a +0 enquanto segurar.
    let loyalty = Math.clamp(this.details.loyalty + (berry.loyalty ?? 0), -3, 3);
    if (loyalty < 0 && heldKeys(actor).has("soothe-bell")) loyalty = 0;
    this.details.effectiveLoyalty = loyalty;
    const owner = this.trainerActor;
    if (owner && auto("autoLoyaltyCheck")) {
      const guru = auto("autoClassEffects") && owner.items?.some(i => i.type === "feature" && i.system.identifier === "guru");
      this.details.effectiveLoyalty = controlLoyalty(loyalty, {
        sr: this.attributes.sr, maxSR: owner.system?.progression?.maxSR ?? Infinity, guru
      });
    }
    this.details.uncontrolled = this.details.effectiveLoyalty !== loyalty;

    // Talentos do Pokémon (Acrobata, Resiliente, Perito, Alerta, Mobilidade, Robusto, Aumento de CA…).
    const feats = actor.items.filter(i => i.type === "feat");
    const ben = aggregateBenefits(feats.map(i => i.system));
    if (!auto("autoAbilityBonuses")) for (const k of Object.keys(ben.abilities)) ben.abilities[k] = 0;
    const skillsOn = auto("autoGrantedSkills");
    this.featBenefits = ben;

    // Lendário (+10) / Mítico (+5) em todos os atributos enquanto não capturado (p. 69).
    const boss = actor.flags?.[SYSTEM_ID]?.boss ?? null;
    const bm = bossMods(boss, { captured: !!this.details.trainer });
    this.boss = boss?.rank || Object.values(boss?.actions ?? {}).some(Boolean) ? { ...bm, rank: boss.rank || "" } : null;
    for (const [key, ability] of Object.entries(this.abilities)) {
      ability.nature = nature.abilities[key] ?? 0;
      ability.bonus = (ben.abilities[key] ?? 0) + bm.ability;
      ability.total = ability.value + ability.ev + ability.nature + ability.bonus + (berry.abilities?.[key] ?? 0);
    }
    // Formas de batalha (Zen Mode, Shields Down, Schooling, Ice Face, Zero to Hero, Stance Change) e tipos
    // que mudam (Forecast, Mimicry, Protean/Libero, Color Change).
    this.form = null;
    this.battleTypes = null;
    let formMods = { ac: 0, conNoHP: 0 };
    try {
      if (auto("autoForms")) {
        const flags = actor.flags?.[SYSTEM_ID] ?? {};
        const keys = abilityKeys(actor, { ignoreGas: true });
        const form = flags.form && keys.has(FORM_ABILITY[flags.form]) ? flags.form : null;
        this.form = form;
        formMods = applyFormAbilities(this.abilities, form, { species: this.species.identifier, acBase: this.attributes.ac.base });
        const base = [this.types.primary, this.types.secondary].filter(Boolean);
        const types = battleTypes(base, {
          keys, override: flags.typeOverride, form, speciesId: this.species.identifier,
          weather: storedWeather(), terrain: battleTerrain()
        });
        if (types.join() !== base.join()) this.battleTypes = types;
      }
    } catch (err) { /* configurações ainda não registradas */ }
    // Protosynthesis (sol) / Quark Drive (Electric Terrain) / Booster Energy: +2 no atributo mais alto.
    this.paradoxBoost = null;
    try {
      const keys = abilityKeys(actor, { ignoreGas: true });
      const boost = (keys.has("protosynthesis") && weatherGroup(storedWeather()) === "sun") || (keys.has("quark-drive") && battleTerrain() === "electric")
        || ((keys.has("protosynthesis") || keys.has("quark-drive")) && battleFlags(actor).boosterEnergy);
      if (boost) {
        const best = highestAbility(this.abilities);
        if (best) { this.abilities[best].total += 2; this.paradoxBoost = best; }
      }
    } catch (err) { /* configurações ainda não registradas */ }
    // Guard/Power/Speed Split e Swap, Power Shift/Trick, Transform: valores trocados enquanto em campo.
    const swap = actor.flags?.[SYSTEM_ID]?.statSwap ?? null;
    for (const [k, v] of Object.entries(swap?.abilities ?? {})) if (this.abilities[k] && Number.isFinite(v)) this.abilities[k].total = v;
    this.statSwap = swap;
    for (const [key, ability] of Object.entries(this.abilities)) {
      ability.mod = abilityMod(ability.total);
      ability.saveGranted = skillsOn && ben.saves.has(key);
      ability.save = ability.mod + (ability.proficient || ability.saveGranted ? prof : 0) + loyaltySaveBonus(this.details.effectiveLoyalty);
    }
    this.ev = {
      spent: Object.values(this.abilities).reduce((a, b) => a + b.ev, 0),
      available: evPointsAtLevel(this.details.level)
    };

    // Especializações do Treinador: +1 por vez escolhida nos testes de perícia de Pokémon do tipo.
    const trainer = this.trainerActor;
    const types = this.typeList;
    this.specializationBonus = auto("autoGrantedSkills") && trainer
      ? trainer.items.filter(i => i.type === "specialization" && types.includes(i.system.pokemonType)).reduce((n, i) => n + (i.system.rank || 1), 0)
      : 0;
    const observant = feats.some(i => i.system.identifier === "observador");
    for (const [key, skill] of Object.entries(this.skills)) {
      const mod = this.abilities[skill.ability]?.mod ?? 0;
      skill.granted = skillsOn && ben.skills.has(key);
      skill.upgrades = skillsOn ? (ben.upgrades[key] ?? 0) : 0;
      skill.effective = skillProficiency({ base: skill.value, granted: skill.granted, upgrades: skill.upgrades });
      skill.total = mod + prof * proficiencyMultiplier(skill.effective) + skill.bonus + this.specializationBonus;
      // Observador: +5 nos valores passivos de Percepção e Investigação.
      skill.passive = 10 + skill.total + (observant && ["prc", "inv"].includes(key) ? 5 : 0);
    }

    // Talentos/opções do Treinador: Mestre do Tipo, Pequeno Grande, Brilho Terastal (Paldea).
    this.trainerOptions = trainerOptionEffects(actor);
    const hp = this.attributes.hp;
    if (auto("autoPokemonHP")) {
      hp.max = pokemonMaxHP({
        baseHP: hp.base, hitDie: hp.hitDie, minLevel: this.details.minLevel, level: this.details.level,
        con: this.abilities.con.total - formMods.conNoHP, loyalty, bonus: hp.bonus, maxDice: actionValue(boss, "vitality") > 0
      }) + ben.hpPerLevel * this.details.level // Robusto
        + this.trainerOptions.hp; // Pequeno Grande
      // Lendário ×5 (ou × Treinadores) / Mítico ×2.
      if (bm.hpMult > 1) hp.max *= bm.hpMult;
      if (this.battle.dynamax.active) hp.max = Math.floor(hp.max * dynamaxMultiplier(this));
    }
    // Exaustão 4+: PV máximo pela metade.
    const exhaustion = auto("autoStatusTurnEffects") ? exhaustionOf(actor) : 0;
    if (exhaustion >= 4) hp.max = Math.floor(hp.max / 2);
    // Paper Thin (Shedinja): sempre 1 PV máximo.
    if (abilityKeys(actor, { ignoreGas: true }).has("paper-thin")) hp.max = 1;
    hp.value = Math.min(hp.value, hp.max);
    hp.pct = hp.max ? Math.clamp((hp.value / hp.max) * 100, 0, 100) : 0;

    // Itens segurados: Bright Powder, Choice Scarf, Iron Ball.
    this.heldItems = heldKeys(actor);
    const held = sheetModifiers(this.heldItems, { prof });
    if (held.saves) for (const ability of Object.values(this.abilities)) ability.save += held.saves;

    // Passivas de clima/terreno: Swift Swim, Chlorophyll, Sand Rush, Slush Rush, Surge Surfer (deslocamento),
    // Sand Veil/Snow Cloak (+2 CA e resistências), Slow Start (metade do deslocamento).
    let fieldMods = { moveMult: 1, ac: 0, saves: 0, sources: [] };
    try {
      fieldMods = fieldStatMods(abilityKeys(actor, { ignoreGas: true }), {
        weather: storedWeather(), terrain: battleTerrain(), prof, slowStart: battleFlags(actor).slowStart
      });
    } catch (err) { /* configurações ainda não registradas */ }
    this.fieldAbilities = fieldMods.sources;
    if (fieldMods.saves) for (const ability of Object.values(this.abilities)) ability.save += fieldMods.saves;

    // Habilidades de Classe do Treinador (Mente do Guru, Ritmo de Combate, Mentor na CA…).
    const fx = pokemonEffects(actor);
    this.trainerEffects = fx;
    if (fx.wisSave) this.abilities.wis.save += fx.wisSave;

    const stages = this.attributes.stages;
    const ac = this.attributes.ac;
    // Aumento de CA no Pokémon: +1 (mantido ao evoluir, por ser calculado).
    ac.value = ac.base + ac.bonus + nature.ac + evasionBonus(stages) + held.ac + fx.ac + ben.ac + (ben.acClassAbility ? 1 : 0)
      + this.trainerOptions.ac + fieldMods.ac + formMods.ac + (berry.ac ?? 0)
      + transformerOf(actor).ac // Transformer: forma de Defesa +3
      - (actor.flags?.[SYSTEM_ID]?.identified?.eva ? Math.max(0, evasionBonus(stages)) : 0); // Foresight/Odor Sleuth/Miracle Eye
    if (Number.isFinite(swap?.ac)) ac.value = swap.ac;
    // Wonder Room: CA e valor de SAB trocados por 5 rodadas.
    let wonder = false;
    try { wonder = globalActive("wonderRoom"); } catch { /* sem combate */ }
    if (wonder) {
      const wis = this.abilities.wis;
      [ac.value, wis.total] = [wis.total, ac.value];
      wis.mod = abilityMod(wis.total);
      wis.save = wis.mod + (wis.proficient || wis.saveGranted ? prof : 0) + loyaltySaveBonus(this.details.effectiveLoyalty);
      this.wonderRoom = true;
    }

    const spe = speedModifiers(stages, prof);
    // Paralisado e Sonolento: deslocamento pela metade.
    // Quick Feet: com status não volátil, +1,5 m e sem a redução.
    const myKeys = abilityKeys(actor, { ignoreGas: true });
    const qf = quickFeet(myKeys, actor.statuses ?? []);
    // Agarrado/Impedido/Congelado/Dormindo/Atordoado: 0; Lento e Exaustão 2: metade (Quick Feet não tira estas).
    const statusMoveMult = (auto("autoStatusTurnEffects") && !qf.ignorePenalty ? statusMovementMult(actor.statuses ?? []) : 1)
      * (auto("autoStatusTurnEffects") ? conditionSpeedMult({ statuses: actor.statuses ?? [], exhaustion }) : 1)
      // Ingrain: deslocamento 0. Tailwind: dobrado para o lado do usuário.
      * contSpeedMult(actor);
    // Unburden: deslocamento dobrado depois de perder o item.
    const unburden = myKeys.has("unburden") && battleFlags(actor).unburden ? 2 : 1;
    this.attributes.init.value = this.abilities.dex.mod + this.attributes.init.bonus + spe.initiative + held.init + ben.init;
    // Speed Swap / Transform: os deslocamentos base trocados.
    const baseMove = swap?.speed ? { ...this.attributes.movement, ...swap.speed } : this.attributes.movement;
    this.attributes.speed = Object.fromEntries(Object.entries(baseMove)
      .map(([k, v]) => {
        if (!v) return [k, 0];
        const m = Math.max(0, v + spe.meters + held.speedMeters + (k === "walk" ? fx.speed : 0) + (ben.movement[k] ?? 0)
          + this.trainerOptions.speed + (berry.speed ?? 0) + qf.moveBonus);
        const mult = held.speedMult * fieldMods.moveMult * statusMoveMult * unburden;
        return [k, mult === 1 ? m : Math.floor((m * mult) / 1.5) * 1.5];
      }));

    const xp = this.details;
    xp.levelFromXP = pokemonLevelFromXP(xp.xp);
    xp.nextXP = xpForNextLevel(xp.level);
    xp.canLevelUp = xp.levelFromXP > xp.level;

    this.defense = defensiveProfile(this.defensiveTypes);

    const rollData = actor.getRollData();
    for (const item of actor.items) item.system.prepareActorData?.(rollData);
  }

  getRollData() {
    const data = { ...this };
    data.prof = this.attributes.prof;
    data.level = this.details.level;
    return data;
  }
}

/**
 * Multiplicador de PV do Dynamax/Gigantamax (Geração 8, "Nível de Dynamax e PV"):
 * - double: Opção 1 (×2);  - halfDamage: PV inalterados, dano recebido pela metade (×1);
 * - trainerLevel: Opção 2 (Treinador ≤16 → ×1,5; ≥17 → ×2);
 * - dynamaxLevel: Opção 3 (×1,5 no Nível de Dynamax 0, +10% por nível até ×2).
 */
export function dynamaxMultiplier(system) {
  const mode = game.settings.get(SYSTEM_ID, "dynamaxHPMode");
  if (mode === "halfDamage") return 1;
  if (mode === "trainerLevel") return (system.trainerActor?.system?.details?.level ?? 1) >= 17 ? 2 : 1.5;
  if (mode === "dynamaxLevel") return 1.5 + 0.1 * (system.battle.dynamax.level ?? 0);
  return 2;
}
