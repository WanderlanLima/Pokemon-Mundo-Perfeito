import { SYSTEM_ID } from "../../config.mjs";
import { triggerLabel } from "../../documents/move-workflow.mjs";
import { enrichHTML } from "../../helpers/compat.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
const T = key => game.i18n.localize(key);
const tpl = path => `systems/${SYSTEM_ID}/templates/${path}`;

/** Ficha genérica de item: cabeçalho, detalhes por tipo e descrição. */
export default class PMPItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {

  static DEFAULT_OPTIONS = {
    classes: ["pmp", "sheet", "item"],
    position: { width: 560, height: 620 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      createPokemon: PMPItemSheet.#onCreatePokemon
    }
  };

  static PARTS = {
    header: { template: tpl("item/header.hbs") },
    tabs: { template: tpl("shared/tabs.hbs") },
    details: { template: tpl("item/details.hbs"), scrollable: [""] },
    description: { template: tpl("item/description.hbs"), scrollable: [""] }
  };

  static TAB_DEFS = [
    { id: "details", icon: "fa-solid fa-sliders", label: "PMP.Tab.details" },
    { id: "description", icon: "fa-solid fa-book-open", label: "PMP.Tab.description" }
  ];

  tabGroups = { primary: "details" };

  /** Tipos cujo conteúdo principal é o texto do livro: abrem na Descrição, que vem primeiro. */
  static TEXT_FIRST = new Set(["region", "origin", "trainerClass", "specialization", "feat", "feature", "pokemonAbility"]);

  get #textFirst() { return PMPItemSheet.TEXT_FIRST.has(this.document.type); }

  constructor(options = {}) {
    super(options);
    if (this.#textFirst) this.tabGroups.primary = "description";
  }

  _getTabs() {
    const active = this.tabGroups.primary;
    const defs = this.#textFirst ? [...this.constructor.TAB_DEFS].reverse() : this.constructor.TAB_DEFS;
    return Object.fromEntries(defs.map(t => [t.id, {
      ...t, group: "primary", active: active === t.id, cssClass: active === t.id ? "active" : ""
    }]));
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.document;
    const system = item.system;
    const skillOptions = Object.fromEntries(Object.entries(CONFIG.PMP.skills).map(([k, v]) => [k, T(v.label)]));
    Object.assign(context, {
      item,
      system,
      source: system._source,
      systemFields: system.schema.fields,
      config: CONFIG.PMP,
      editable: this.isEditable,
      tabs: this._getTabs(),
      typeLabel: T(CONFIG.Item.typeLabels[item.type]),
      isType: Object.fromEntries(Object.keys(CONFIG.Item.dataModels).map(t => [t, t === item.type])),
      hasUses: "uses" in system,
      hasAbilityBonuses: "abilityBonuses" in system,
      hasGrantedSkills: "grantedSkills" in system,
      abilityRows: Object.entries(CONFIG.PMP.abilities).map(([key, cfg]) => ({
        key, abbr: T(cfg.abbr), value: system.abilityBonuses?.[key] ?? 0
      })),
      skillRows: Object.entries(skillOptions).map(([key, label]) => ({
        key, label, checked: system.grantedSkills?.has?.(key) ?? false
      })),
      benefitLines: this._benefitLines(system),
      moveCtx: item.type === "move" ? this._moveContext(system) : null,
      speciesCtx: item.type === "species" ? this._speciesContext(system) : null
    });
    return context;
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (context.tabs?.[partId]) context.tab = context.tabs[partId];
    if (partId === "description") {
      context.enrichedDescription = await enrichHTML(this.document.system.description, {
        secrets: this.document.isOwner,
        rollData: this.document.actor?.getRollData() ?? {},
        relativeTo: this.document
      });
    }
    return context;
  }

  /** Resumo legível dos benefícios automáticos e das escolhas pendentes do item. */
  _benefitLines(system) {
    const b = system.benefits;
    if (!b) return null;
    const lines = [];
    const tf = (key, data) => game.i18n.format(key, data);
    if (b.choices) lines.push(`${T("PMP.Grants.choices")}: ${b.choices}`);
    if (b.expertise?.size) lines.push(`${T("PMP.Grants.expertise")}: ${[...b.expertise].map(k => T(CONFIG.PMP.skills[k]?.label ?? k)).join(", ")}`);
    if (b.saves?.size) lines.push(`${T("PMP.Grants.saves")}: ${[...b.saves].map(k => T(CONFIG.PMP.abilities[k]?.label ?? k)).join(", ")}`);
    if (b.ac) lines.push(`${T("PMP.Trainer.ac")} +${b.ac}`);
    if (b.init) lines.push(`${T("PMP.Trainer.initiative")} +${b.init}`);
    if (b.hpPerLevel) lines.push(tf("PMP.Grants.hpPerLevel", { value: b.hpPerLevel }));
    for (const [k, v] of Object.entries(b.movement ?? {})) if (v) lines.push(`${T(`PMP.Movement.${k}`)} +${v} m`);
    if (b.swimWalk) lines.push(T("PMP.Grants.swimWalk"));
    if (b.climbWalk) lines.push(T("PMP.Grants.climbWalk"));
    if (b.rerollLow) lines.push(tf("PMP.Grants.rerollLow", { value: b.rerollLow }));
    if (b.acClassAbility) lines.push(T("PMP.Grants.acClassAbility"));
    const g = this.document.flags?.[SYSTEM_ID]?.grants;
    for (const f of g?.features ?? []) lines.push(`${T("TYPES.Item.feature")}: ${f.name}`);
    return lines;
  }

  _moveContext(system) {
    const tiers = system.damage.tiers ?? {};
    const levels = [...new Set([1, 5, 10, 17, ...Object.keys(tiers).map(Number)])].sort((a, b) => a - b);
    const effects = [
      ...system.effects.conditions.map(c => `${T(CONFIG.PMP.conditions[c.status]?.label ?? c.status)} (${T(`PMP.Move.target.${c.target ?? "target"}`)}) — ${triggerLabel(c.trigger)}`),
      ...system.effects.stages.map(s => `${T(CONFIG.PMP.stages[s.stat] ?? s.stat)} ${s.value > 0 ? "+" : ""}${s.value} (${T(`PMP.Move.target.${s.target}`)}) — ${triggerLabel(s.trigger)}`)
    ];
    return {
      powerRows: Object.entries(CONFIG.PMP.abilities).map(([key, cfg]) => ({ key, abbr: T(cfg.abbr), checked: system.power.has(key) })),
      tiers: levels.map(level => ({ level, dice: tiers[level] ?? "" })),
      effects
    };
  }

  _speciesContext(system) {
    const abilityMod = v => Math.floor((v - 10) / 2);
    return {
      types: system.types.map(t => ({ label: T(CONFIG.PMP.types[t]?.label ?? t), color: CONFIG.PMP.types[t]?.color ?? "#888" })),
      eggGroups: system.eggGroups.join(", "),
      skills: system.skills.map(k => T(CONFIG.PMP.skills[k]?.label ?? k)).join(", "),
      abilities: Object.entries(system.abilities).map(([key, value]) => ({ key, value, mod: abilityMod(value), abbr: T(CONFIG.PMP.abilities[key].abbr) }))
    };
  }

  /** Cria um ator Pokémon a partir desta espécie (assistente completo em game.pmp.wizards). */
  static async #onCreatePokemon() {
    const species = this.document;
    if (game.pmp.wizards?.generatePokemon) return game.pmp.wizards.generatePokemon({ species });
    const actor = await Actor.implementation.create({ name: species.name, type: "pokemon", img: species.system.art || species.img });
    await actor.applySpecies(species);
    return actor.sheet.render(true);
  }

  /** Converte as caixas de perícia concedida (objeto de booleanos) no Set do modelo. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const granted = foundry.utils.getProperty(data, "system.grantedSkillsMap");
    if (granted) {
      foundry.utils.setProperty(data, "system.grantedSkills", Object.entries(granted).filter(([, v]) => v).map(([k]) => k));
      delete data.system.grantedSkillsMap;
    }
    const power = foundry.utils.getProperty(data, "system.powerMap");
    if (power) {
      foundry.utils.setProperty(data, "system.power", Object.entries(power).filter(([, v]) => v).map(([k]) => k));
      delete data.system.powerMap;
    }
    const tiers = foundry.utils.getProperty(data, "system.tiersMap");
    if (tiers) {
      const clean = Object.fromEntries(Object.entries(tiers).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v));
      // ObjectField é mesclado na atualização: faixas apagadas precisam de "-=chave".
      const current = this.document.system._source.damage.tiers ?? {};
      for (const k of Object.keys(current)) if (!(k in clean)) clean[`-=${k}`] = null;
      foundry.utils.setProperty(data, "system.damage.tiers", clean);
      delete data.system.tiersMap;
    }
    return data;
  }
}
