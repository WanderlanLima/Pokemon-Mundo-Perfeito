import { ItemDataBase, UsableItemData, abilityBonusesField, grantedSkillsField } from "./base.mjs";
import { int, num, str, bool } from "../fields.mjs";

/** Classe de Treinador (escolhida no 2º nível). */
export class TrainerClassData extends ItemDataBase {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      grantedSkills: grantedSkillsField()
    };
  }
}

/**
 * Especialização: ligada a um tipo Pokémon. Pode ser escolhida até três vezes (rank 1–3):
 * +1 cumulativo em testes de perícia dos Pokémon do tipo, e o 1d4 da habilidade evolui.
 */
export class SpecializationData extends ItemDataBase {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      pokemonType: str("", { choices: () => CONFIG.PMP.types }),
      rank: int(1, { min: 1, max: 3 }),
      grantedSkills: grantedSkillsField()
    };
  }

  prepareDerivedData() {
    this.pokemonSkillBonus = this.rank;
  }
}

/** Região de Origem: ajustes de atributo e habilidades. */
export class RegionData extends ItemDataBase {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      abilityBonuses: abilityBonusesField(),
      grantedSkills: grantedSkillsField()
    };
  }
}

/** Origem de Jornada: perícias e equipamento. */
export class OriginData extends ItemDataBase {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      grantedSkills: grantedSkillsField(),
      equipment: str("")
    };
  }
}

/** Habilidade (de classe, região, origem, especialização ou gerais do Treinador). */
export class FeatureData extends UsableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      featureSource: str("general", { choices: () => CONFIG.PMP.featureSources }),
      origin: str(""),
      levelRequirement: int(0, { min: 0, max: 20 })
    };
  }
}

/** Talento (de Treinador ou de Pokémon). */
export class FeatData extends UsableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      prerequisites: str(""),
      target: str("both", { choices: { both: "PMP.Feat.target.both", trainer: "PMP.Feat.target.trainer", pokemon: "PMP.Feat.target.pokemon" } }),
      levelTaken: int(0, { min: 0, max: 20 })
    };
  }
}

/** Equipamento / item de inventário. */
export class GearData extends UsableItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      category: str("equipment", { choices: () => CONFIG.PMP.gearCategories }),
      quantity: int(1, { min: 0 }),
      price: int(0, { min: 0 }),
      weight: num(0, { min: 0 }),
      consumable: bool(false)
    };
  }
}

export const itemDataModels = {
  trainerClass: TrainerClassData,
  specialization: SpecializationData,
  region: RegionData,
  origin: OriginData,
  feature: FeatureData,
  feat: FeatData,
  gear: GearData
};
