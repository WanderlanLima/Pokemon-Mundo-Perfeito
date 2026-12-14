import { int, str, html, usesField, activationField, evaluateFormula } from "../fields.mjs";

const { fields } = foundry.data;

/** Campos comuns: descrição e fonte (livro/página). */
export class ItemDataBase extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: html(),
      source: str(""),
      identifier: str("")
    };
  }
}

/** Itens com usos limitados (habilidades, talentos, equipamentos consumíveis). */
export class UsableItemData extends ItemDataBase {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      activation: activationField(),
      uses: usesField(),
      // Fórmula rolada ao usar (ex.: "1d12 + @abilities.con.mod", "2d4 + 2").
      formula: str("")
    };
  }

  /** Calcula o máximo de usos (fórmula) com os dados do ator dono. */
  prepareActorData(rollData) {
    const max = evaluateFormula(this.uses.max, rollData);
    this.uses.maxValue = max;
    this.uses.hasUses = max !== null && max > 0;
  }

  prepareDerivedData() {
    // Sem ator: tenta avaliar uma fórmula numérica simples.
    if (!this.parent?.actor) this.prepareActorData({});
  }
}

/** Bônus de atributo concedidos (Região de Origem). */
export function abilityBonusesField() {
  const schema = {};
  for (const key of Object.keys(CONFIG.PMP.abilities)) schema[key] = int(0);
  return new fields.SchemaField(schema);
}

/** Perícias concedidas como proficiência. */
export function grantedSkillsField() {
  return new fields.SetField(new fields.StringField({ choices: () => CONFIG.PMP.skills }));
}

/**
 * Benefícios mecânicos que o item dá ao Treinador (além de abilityBonuses e grantedSkills):
 * - expertise: "ganha proficiência; se já for proficiente, vira especialista";
 * - saves: proficiência em testes de resistência; ac / init / hpPerLevel: bônus fixos;
 * - movement: metros somados; swimWalk/climbWalk: deslocamento igual ao de caminhada;
 * - rerollLow: rola de novo d20 de 1 até esse valor em perícias e resistências (Kalos);
 * - acClassAbility: CA soma o atributo da Classe de Treinador (talento Aumento de CA; no Pokémon, +1 CA);
 * - terrain: terreno escolhido no talento Adepto de Terreno;
 * - environment: ambiente de Hoenn (Nada Como o Nosso Lar); masterType: tipo do talento Mestre do Tipo;
 * - choices: texto com as escolhas feitas ao adicionar o item.
 */
export function benefitsField() {
  const skill = () => new fields.StringField({ choices: () => CONFIG.PMP.skills });
  return new fields.SchemaField({
    expertise: new fields.SetField(skill()),
    saves: new fields.SetField(new fields.StringField({ choices: () => CONFIG.PMP.abilities })),
    ac: int(0),
    init: int(0),
    hpPerLevel: int(0),
    movement: new fields.SchemaField({
      walk: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      swim: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      climb: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      fly: new fields.NumberField({ required: true, nullable: false, initial: 0 })
    }),
    swimWalk: new fields.BooleanField({ initial: false }),
    climbWalk: new fields.BooleanField({ initial: false }),
    rerollLow: int(0, { min: 0, max: 19 }),
    acClassAbility: new fields.BooleanField({ initial: false }),
    terrain: str(""), // Adepto de Terreno
    environment: str(""), // Hoenn
    masterType: str(""), // Mestre do Tipo
    choices: str("")
  });
}

/** Campos de benefício comuns aos itens de Treinador. */
export function trainerBenefitFields() {
  return { abilityBonuses: abilityBonusesField(), grantedSkills: grantedSkillsField(), benefits: benefitsField() };
}
