/**
 * Escolhas e Habilidades concedidas pelos itens do Treinador (flags.pmp.grants, ver tools/grants.mjs).
 * Ao adicionar o item, pergunta as escolhas (atributo, perícias, opção…) e grava o resultado
 * no próprio item (abilityBonuses, grantedSkills, benefits), que a ficha soma.
 */
import { SYSTEM_ID } from "../config.mjs";
import { applyASI } from "../rules/trainer.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];

const abilityLabel = k => T(CONFIG.PMP.abilities[k]?.label ?? k);
const abbr = k => T(CONFIG.PMP.abilities[k]?.abbr ?? k);
const skillLabel = k => T(CONFIG.PMP.skills[k]?.label ?? k);
const setLabel = set => Object.entries(set).map(([k, v]) => `+${v} ${abbr(k)}`).join(", ");

/** Tipos das Especializações do Treinador. */
function specTypes(actor) {
  return [...new Set((actor?.items ?? []).filter(i => i.type === "specialization").map(i => i.system.pokemonType).filter(Boolean))];
}

/** Passos que abrem o seletor de compêndio depois de criar o item. */
export const POST_TYPES = new Set(["feat", "specialization"]);

export function grantsOf(data) {
  return data?.flags?.[SYSTEM_ID]?.grants ?? null;
}

/* -------------------------------------------- */
/*  Formulário                                  */
/* -------------------------------------------- */

export function stepHTML(step, i, actor) {
  const name = `s${i}`;
  const scores = Object.fromEntries(ABILITIES.map(k => [k, actor.system.abilities?.[k]?.total ?? 10]));
  const abilityOpts = (list, blank = false) => (blank ? `<option value="">—</option>` : "")
    + list.map(k => `<option value="${k}">${abilityLabel(k)} (${scores[k]})</option>`).join("");
  switch (step.type) {
    case "abilitySet":
      return `<fieldset><legend>${T("PMP.Grants.abilitySet")}</legend>${step.options.map((o, j) =>
        `<label class="pmp-choice"><input type="radio" name="${name}" value="${j}" ${j ? "" : "checked"}> ${setLabel(o)}</label>`).join("")}</fieldset>`;
    case "asi":
      return `<fieldset><legend>${T("PMP.LevelUp.asi")}</legend>
        <label class="pmp-choice"><input type="radio" name="${name}.mode" value="double" checked> ${T("PMP.LevelUp.asiDouble")}</label>
        <label class="pmp-choice"><input type="radio" name="${name}.mode" value="split"> ${T("PMP.LevelUp.asiSplit")}</label>
        <div class="form-group"><label>${T("PMP.LevelUp.asiFirst")}</label><select name="${name}.first">${abilityOpts(ABILITIES)}</select></div>
        <div class="form-group"><label>${T("PMP.LevelUp.asiSecond")}</label><select name="${name}.second">${abilityOpts(ABILITIES, true)}</select></div>
      </fieldset>`;
    case "ability": {
      const list = step.options === "any" ? ABILITIES : step.options;
      const legend = step.save ? T("PMP.Grants.abilitySave", { amount: step.amount ?? 1 }) : T("PMP.Grants.ability", { amount: step.amount ?? 1 });
      return `<fieldset><legend>${legend}</legend><div class="form-group"><select name="${name}">${abilityOpts(list)}</select></div></fieldset>`;
    }
    case "skill": {
      const list = step.options === "any" ? Object.keys(CONFIG.PMP.skills) : step.options;
      const owned = k => (actor.system.skills?.[k]?.effective ?? 0) >= 1;
      const legend = T(step.expertise ? "PMP.Grants.skillExpertise" : "PMP.Grants.skill", { count: step.count ?? 1 });
      const boxes = list.map(k => [k, skillLabel(k)]).sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang))
        .map(([k, label]) => `<label class="pmp-choice"><input type="checkbox" name="${name}.${k}"> ${label}${owned(k) ? " ✓" : ""}</label>`).join("");
      return `<fieldset><legend>${legend}</legend><div class="pmp-choice-grid">${boxes}</div><p class="hint">${T("PMP.Grants.skillHint")}</p></fieldset>`;
    }
    case "specType": {
      // Mestre do Tipo: um tipo entre as Especializações do Treinador.
      const types = specTypes(actor);
      if (!types.length) return `<p class="pmp-fail">${T("PMP.Grants.noSpecType")}</p>`;
      return `<fieldset><legend>${T("PMP.Grants.specType")}</legend><div class="form-group"><select name="${name}">${types.map(t =>
        `<option value="${t}">${T(CONFIG.PMP.types[t]?.label ?? t)}</option>`).join("")}</select></div></fieldset>`;
    }
    case "option":
      return `<fieldset><legend>${esc(step.label)}</legend>${step.options.map((o, j) =>
        `<label class="pmp-choice"><input type="radio" name="${name}" value="${j}" ${j ? "" : "checked"}> ${esc(o.label)}</label>`).join("")}</fieldset>`;
    default:
      return "";
  }
}

/** Lê e valida um passo. Devolve { result } ou { error }. */
export function readStep(step, i, form, actor) {
  const name = `s${i}`;
  const el = n => form.elements[n];
  const radio = n => form.querySelector(`input[name="${n}"]:checked`)?.value;
  switch (step.type) {
    case "abilitySet": {
      const set = step.options[Number(radio(name) ?? 0)];
      return { result: { abilities: set, label: setLabel(set) } };
    }
    case "asi": {
      const scores = Object.fromEntries(ABILITIES.map(k => [k, actor.system.abilities?.[k]?.total ?? 10]));
      const asi = applyASI(scores, { mode: radio(`${name}.mode`), first: el(`${name}.first`)?.value, second: el(`${name}.second`)?.value });
      if (asi.error) return { error: T(`PMP.LevelUp.asiError.${asi.error}`, { ability: asi.ability ? abilityLabel(asi.ability) : "" }) };
      return { result: { abilities: asi.changes, label: setLabel(asi.changes) } };
    }
    case "ability": {
      const k = el(name)?.value;
      if (!k) return { error: T("PMP.LevelUp.asiError.missing") };
      const amount = step.amount ?? 1;
      return { result: { abilities: { [k]: amount }, saves: step.save ? [k] : [], label: `+${amount} ${abbr(k)}${step.save ? ` (${T("PMP.Grants.saveShort")})` : ""}` } };
    }
    case "skill": {
      const list = step.options === "any" ? Object.keys(CONFIG.PMP.skills) : step.options;
      const chosen = list.filter(k => el(`${name}.${k}`)?.checked);
      const count = step.count ?? 1;
      if (chosen.length !== count) return { error: T("PMP.Grants.skillCount", { count }) };
      const label = chosen.map(skillLabel).join(", ");
      return { result: step.expertise ? { expertise: chosen, label } : { skills: chosen, label } };
    }
    case "specType": {
      const t = el(name)?.value;
      if (!t) return { error: T("PMP.Grants.noSpecType") };
      return { result: { benefits: { masterType: t }, label: T(CONFIG.PMP.types[t]?.label ?? t) } };
    }
    case "option": {
      const opt = step.options[Number(radio(name) ?? 0)];
      return { result: { benefits: opt.benefits ?? {}, label: opt.label } };
    }
    default:
      return { result: null };
  }
}

/* -------------------------------------------- */
/*  Aplicar ao item                             */
/* -------------------------------------------- */

/** Soma benefícios parciais aos dados de criação do item. */
export function mergeIntoItem(data, { abilities = {}, skills = [], expertise = [], saves = [], benefits = {} } = {}) {
  const sys = (data.system ??= {});
  sys.abilityBonuses = { ...Object.fromEntries(ABILITIES.map(k => [k, 0])), ...(sys.abilityBonuses ?? {}) };
  for (const [k, v] of Object.entries(abilities)) sys.abilityBonuses[k] = (Number(sys.abilityBonuses[k]) || 0) + v;
  sys.grantedSkills = [...new Set([...(sys.grantedSkills ?? []), ...skills])];
  const b = (sys.benefits ??= {});
  b.expertise = [...new Set([...(b.expertise ?? []), ...expertise, ...(benefits.expertise ?? [])])];
  b.saves = [...new Set([...(b.saves ?? []), ...saves, ...(benefits.saves ?? [])])];
  for (const k of ["ac", "init", "hpPerLevel"]) if (benefits[k]) b[k] = (Number(b[k]) || 0) + benefits[k];
  if (benefits.movement) {
    b.movement = { walk: 0, swim: 0, climb: 0, fly: 0, ...(b.movement ?? {}) };
    for (const [k, v] of Object.entries(benefits.movement)) b.movement[k] = (Number(b.movement[k]) || 0) + v;
  }
  for (const k of ["swimWalk", "climbWalk", "acClassAbility"]) if (benefits[k]) b[k] = true;
  if (benefits.terrain) b.terrain = benefits.terrain;
  if (benefits.environment) b.environment = benefits.environment;
  if (benefits.masterType) b.masterType = benefits.masterType;
  if (benefits.rerollLow) b.rerollLow = Math.max(Number(b.rerollLow) || 0, benefits.rerollLow);
  return data;
}

/**
 * Pergunta as escolhas do item (se houver) e grava o resultado nos dados de criação.
 * @returns {Promise<{data: object, post: object[]}|null>} null se o usuário cancelou
 */
export async function resolveGrants(actor, data) {
  const g = grantsOf(data);
  if (!g) return { data, post: [] };
  const labels = [];

  // Benefício condicionado à Região (ex.: Atleta de Galar vira especialista em Atletismo).
  const region = actor.items.find(i => i.type === "region")?.system.identifier;
  if (region && g.ifRegion?.[region]) {
    mergeIntoItem(data, g.ifRegion[region]);
    labels.push(T("PMP.Grants.regionBonus", { region: actor.items.find(i => i.type === "region").name }));
  }

  const steps = (g.choose ?? []).map((step, i) => ({ step, i })).filter(({ step }) => !POST_TYPES.has(step.type));
  const post = (g.choose ?? []).filter(step => POST_TYPES.has(step.type));

  if (steps.length) {
    const content = `<div class="pmp-wizard pmp-grants"><p>${T("PMP.Grants.intro", { name: esc(data.name) })}</p>
      ${steps.map(({ step, i }) => stepHTML(step, i, actor)).join("")}</div>`;
    let results = null;
    while (!results) {
      const form = await foundry.applications.api.DialogV2.prompt({
        window: { title: T("PMP.Grants.title", { name: data.name }) },
        position: { width: 480 },
        content,
        rejectClose: false,
        ok: { label: T("PMP.Grants.confirm"), icon: "fa-solid fa-check", callback: (event, button) => button.form }
      });
      if (!form) return null;
      const read = steps.map(({ step, i }) => readStep(step, i, form, actor));
      const error = read.find(r => r.error);
      if (error) { ui.notifications.warn(error.error); continue; }
      results = read.map(r => r.result).filter(Boolean);
    }
    for (const r of results) {
      mergeIntoItem(data, r);
      if (r.label) labels.push(r.label);
    }
  }

  // Mantém as escolhas já gravadas (feitas no assistente de criação).
  const prev = data.system?.benefits?.choices;
  if (labels.length) foundry.utils.setProperty(data, "system.benefits.choices", [prev, ...labels].filter(Boolean).join(" · "));
  return { data, post };
}

/** Dados das Habilidades com usos que o item cria junto (somem quando ele sai). */
export function grantedFeatureData(item) {
  const g = item?.flags?.[SYSTEM_ID]?.grants;
  return (g?.features ?? []).map(f => ({
    name: f.name, type: "feature", img: item.img || "icons/svg/aura.svg",
    system: {
      description: `<p>${esc(f.text ?? "")}</p>`, source: item.system.source ?? "",
      uses: { value: 0, max: f.uses ?? "", recovery: f.recovery ?? "" }, formula: f.formula ?? "",
      featureSource: ["region", "origin", "specialization", "feat"].includes(item.type) ? item.type : "other",
      origin: item.name, levelRequirement: 0, identifier: f.id ?? ""
    },
    flags: { [SYSTEM_ID]: { grantedBy: item.id } }
  }));
}
