/** Construtores de campos reutilizáveis para os DataModels. */
const { fields } = foundry.data;

export const int = (initial = 0, opts = {}) =>
  new fields.NumberField({ required: true, nullable: false, integer: true, initial, ...opts });

export const num = (initial = 0, opts = {}) =>
  new fields.NumberField({ required: true, nullable: false, initial, ...opts });

export const str = (initial = "", opts = {}) =>
  new fields.StringField({ required: true, blank: true, initial, ...opts });

export const bool = (initial = false) => new fields.BooleanField({ initial });

export const html = () => new fields.HTMLField({ required: true, blank: true });

/** Usos limitados: valor atual, máximo (fórmula, ex.: "1 + @abilities.wis.mod") e recarga. */
export function usesField() {
  return new fields.SchemaField({
    value: int(0, { min: 0 }),
    max: str(""),
    recovery: str("", { choices: () => CONFIG.PMP.recoveryPeriods })
  });
}

/** Atividade (tempo de execução). */
export function activationField() {
  return new fields.SchemaField({
    type: str("", { choices: () => CONFIG.PMP.activationTypes }),
    cost: int(1, { min: 0 })
  });
}

/** Avalia de forma segura uma fórmula determinística com os dados de rolagem do ator. */
export function evaluateFormula(formula, rollData = {}) {
  if (formula === "" || formula === null || formula === undefined) return null;
  if (Number.isNumeric?.(formula) ?? !isNaN(Number(formula))) return Number(formula);
  try {
    const Roll = foundry.dice.Roll;
    const replaced = Roll.replaceFormulaData(String(formula), rollData, { missing: "0" });
    return Math.floor(Roll.safeEval(replaced));
  } catch (err) {
    console.warn(`PMP | Fórmula inválida "${formula}"`, err);
    return null;
  }
}
