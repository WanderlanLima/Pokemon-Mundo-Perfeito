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
      uses: usesField()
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
