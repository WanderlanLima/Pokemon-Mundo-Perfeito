import { SYSTEM_ID } from "../../config.mjs";
import { enrichHTML } from "../../helpers/compat.mjs";
import { TRAINER_PROGRESSION } from "../../rules/trainer.mjs";
import { levelProgress } from "../../helpers/trainer-progress.mjs";
import { nurseTempHP, teamBuff, clearTeamBuff } from "../../helpers/trainer-classes.mjs";
import { onField, recallPokemon, releasePokemon } from "../../helpers/switching.mjs";
import { levelUpTrainer } from "../trainer-level-up.mjs";
import { PICKER_PACKS, addTrainerItems, pickCompendiumItem, enrichSummaries } from "../../helpers/trainer-items.mjs";
import { openItemShop } from "../../helpers/item-shop.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const tpl = path => `systems/${SYSTEM_ID}/templates/${path}`;

/** Ficha do Treinador — segue o layout da ficha oficial (atributos, perícias, habilidades, inventário). */
export default class TrainerSheet extends HandlebarsApplicationMixin(ActorSheetV2) {

  static DEFAULT_OPTIONS = {
    classes: ["pmp", "sheet", "actor", "trainer"],
    position: { width: 860, height: 880 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      rollAbility: TrainerSheet.#onRollAbility,
      rollSave: TrainerSheet.#onRollSave,
      rollSkill: TrainerSheet.#onRollSkill,
      cycleSkill: TrainerSheet.#onCycleSkill,
      rollInitiative: TrainerSheet.#onRollInitiative,
      rollDeathSave: TrainerSheet.#onRollDeathSave,
      rollHitDie: TrainerSheet.#onRollHitDie,
      shortRest: TrainerSheet.#onShortRest,
      longRest: TrainerSheet.#onLongRest,
      toggleInspiration: TrainerSheet.#onToggleInspiration,
      createItem: TrainerSheet.#onCreateItem,
      editItem: TrainerSheet.#onEditItem,
      toggleSummary: TrainerSheet.#onToggleSummary,
      levelUp: TrainerSheet.#onLevelUp,
      openCreator: TrainerSheet.#onOpenCreator,
      clearBuff: TrainerSheet.#onClearBuff,
      unregisterSpecies: TrainerSheet.#onUnregisterSpecies,
      deleteItem: TrainerSheet.#onDeleteItem,
      useItem: TrainerSheet.#onUseItem,
      changeUses: TrainerSheet.#onChangeUses,
      changeQuantity: TrainerSheet.#onChangeQuantity,
      addBadge: TrainerSheet.#onAddBadge,
      openPokemon: TrainerSheet.#onOpenPokemon,
      togglePokemonLocation: TrainerSheet.#onTogglePokemonLocation,
      releasePokemon: TrainerSheet.#onReleasePokemon,
      fieldPokemon: TrainerSheet.#onFieldPokemon,
      healTeam: TrainerSheet.#onHealTeam,
      throwPokeball: TrainerSheet.#onThrowPokeball,
      flee: TrainerSheet.#onFlee,
      fishing: TrainerSheet.#onFishing,
      breed: TrainerSheet.#onBreed,
      incubate: TrainerSheet.#onIncubate,
      deleteBadge: TrainerSheet.#onDeleteBadge
    }
  };
  _getHeaderControls() {
    const controls = super._getHeaderControls();
    if (this.document.isOwner && this.document.type === "trainer") controls.push({ icon: "fa-solid fa-wand-magic-sparkles", label: "PMP.Creator.title", action: "openCreator" });
    return controls;
  }

  static async #onOpenCreator() {
    const { openTrainerCreator } = await import("../trainer-creator.mjs");
    return openTrainerCreator(this.document);
  }


  static PARTS = {
    header: { template: tpl("actor/trainer/header.hbs") },
    tabs: { template: tpl("shared/tabs.hbs") },
    main: { template: tpl("actor/trainer/main.hbs"), scrollable: [""] },
    features: { template: tpl("actor/trainer/features.hbs"), scrollable: [""] },
    inventory: { template: tpl("actor/trainer/inventory.hbs"), scrollable: [""] },
    team: { template: tpl("actor/trainer/team.hbs"), scrollable: [""] },
    biography: { template: tpl("actor/trainer/biography.hbs"), scrollable: [""] }
  };

  static TAB_DEFS = [
    { id: "main", icon: "fa-solid fa-user", label: "PMP.Tab.main" },
    { id: "features", icon: "fa-solid fa-star", label: "PMP.Tab.features" },
    { id: "inventory", icon: "fa-solid fa-suitcase", label: "PMP.Tab.inventory" },
    { id: "team", icon: "fa-solid fa-circle-dot", label: "PMP.Tab.team" },
    { id: "biography", icon: "fa-solid fa-feather", label: "PMP.Tab.biography" }
  ];

  tabGroups = { primary: "main" };

  /** Itens com a descrição aberta na ficha. */
  _expanded = new Set();

  /* -------------------------------------------- */

  _getTabs() {
    const active = this.tabGroups.primary;
    return Object.fromEntries(this.constructor.TAB_DEFS.map(t => [t.id, {
      ...t, group: "primary", active: active === t.id, cssClass: active === t.id ? "active" : ""
    }]));
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    const system = actor.system;

    Object.assign(context, {
      actor,
      system,
      source: system._source,
      systemFields: system.schema.fields,
      config: CONFIG.PMP,
      editable: this.isEditable,
      owner: actor.isOwner,
      tabs: this._getTabs(),
      abilities: this._prepareAbilities(),
      skills: this._prepareSkills(),
      items: this._prepareItems(),
      progression: this._prepareProgression(),
      lifestyleOptions: CONFIG.PMP.lifestyles,
      autoHP: game.settings.get(SYSTEM_ID, "autoTrainerHP"),
      deathPips: this._preparePips(system.attributes.death),
      team: this._prepareTeam(),
      summaries: await enrichSummaries(actor, this._expanded),
      levelProgress: this._prepareLevelProgress(),
      speedNotes: this._prepareSpeedNotes(),
      activeBuff: teamBuff(actor),
      pokedexSpecies: [...system.details.pokedex.species].sort((a, b) => a.localeCompare(b, game.i18n.lang)),
      expanded: Object.fromEntries([...this._expanded].map(id => [id, true]))
    });
    return context;
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (context.tabs?.[partId]) context.tab = context.tabs[partId];
    if (partId === "biography") {
      const opts = { secrets: this.document.isOwner, rollData: this.document.getRollData(), relativeTo: this.document };
      context.enriched = {
        biography: await enrichHTML(this.document.system.details.biography, opts),
        appearance: await enrichHTML(this.document.system.details.appearance, opts),
        notes: await enrichHTML(this.document.system.details.notes, opts)
      };
    }
    return context;
  }

  _prepareAbilities() {
    return Object.entries(this.document.system.abilities).map(([key, a]) => ({
      key, ...a,
      label: T(CONFIG.PMP.abilities[key].label),
      abbr: T(CONFIG.PMP.abilities[key].abbr)
    }));
  }

  _prepareSkills() {
    return Object.entries(this.document.system.skills).map(([key, s]) => ({
      key, ...s,
      label: T(CONFIG.PMP.skills[key].label),
      abilityAbbr: T(CONFIG.PMP.abilities[s.ability].abbr),
      icon: CONFIG.PMP.proficiencyLevels[s.effective].icon,
      profLabel: T(CONFIG.PMP.proficiencyLevels[s.effective].label)
    })).sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
  }

  _prepareItems() {
    const byType = type => this.document.items.filter(i => i.type === type)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const gear = byType("gear");
    const categories = Object.entries(CONFIG.PMP.gearCategories).map(([key, label]) => ({
      key, label: T(label), items: gear.filter(i => i.system.category === key)
    })).filter(c => c.items.length);
    return {
      trainerClass: byType("trainerClass"),
      specialization: byType("specialization"),
      region: byType("region"),
      origin: byType("origin"),
      feature: byType("feature").map(i => ({ item: i, sourceLabel: T(CONFIG.PMP.featureSources[i.system.featureSource] ?? "") })),
      feat: byType("feat"),
      gearCategories: categories,
      gearCount: gear.length
    };
  }

  _prepareProgression() {
    const level = this.document.system.details.level;
    const rows = TRAINER_PROGRESSION.slice(1).map(row => ({
      ...row,
      current: row.level === level,
      reached: row.level <= level,
      featureLabels: row.features.map(f => T(CONFIG.PMP.trainerFeatures[f])).join(", ")
    }));
    return { rows, current: this.document.system.progression };
  }

  /** Pokémon cujo Treinador é este ator: equipe (até os Pokéslots) e PC/Box. */
  _prepareTeam() {
    const mine = (game.actors ?? []).filter(a => a.type === "pokemon" && a.system.details.trainer === this.document.id);
    const row = a => ({
      id: a.id, name: a.name, img: a.img, level: a.system.details.level,
      hp: a.system.attributes.hp, fainted: a.system.attributes.hp.value <= 0,
      types: a.system.typeList.map(t => ({ label: T(CONFIG.PMP.types[t]?.label ?? t), color: CONFIG.PMP.types[t]?.color })),
      shiny: a.system.details.shiny, sr: a.system.attributes.sr, onField: onField(a),
      overSR: a.system.attributes.sr > (Number(this.document.system.progression.maxSR) || Infinity)
    });
    const team = mine.filter(a => a.system.details.location === "team").map(row);
    const box = mine.filter(a => a.system.details.location !== "team").map(row);
    const slots = this.document.system.progression.pokeslots;
    return { team, box, overflow: team.length > slots, empty: Math.max(0, slots - team.length) };
  }

  /** Deslocamentos com bônus de itens: "Total: 12 m · Natação 12 m". */
  _prepareSpeedNotes() {
    const sys = this.document.system;
    const sp = sys.attributes.speeds;
    if (!sp) return "";
    const notes = [];
    if (sp.walk !== sys.attributes.movement.walk) notes.push(T("PMP.Trainer.speedsTotal", { walk: sp.walk }));
    for (const k of ["swim", "climb", "fly"]) if (sp[k]) notes.push(`${T(`PMP.Movement.${k}`)} ${sp[k]} m`);
    return notes.join(" · ");
  }

  /** Situação da progressão (Opção 1 ou 2); null quando o nível é do Mestre. */
  _prepareLevelProgress() {
    const p = levelProgress(this.document);
    if (!p) return null;
    const method = T(`PMP.LevelUp.method.${p.method}`);
    const label = p.next === null ? `${method}: ${p.value}` : `${method}: ${p.value} / ${p.next}`;
    const tooltip = p.canLevel
      ? T("PMP.LevelUp.available", { name: this.document.name, level: p.suggested })
      : (p.next === null ? T("PMP.LevelUp.maxProgress") : T("PMP.LevelUp.nextAt", { value: p.next, level: p.suggested + 1 }));
    return { ...p, label, tooltip };
  }

  _preparePips(death) {
    const pips = (n) => [1, 2, 3].map(i => ({ filled: i <= n }));
    return { success: pips(death.success), failure: pips(death.failure) };
  }

  /* -------------------------------------------- */
  /*  Ações                                       */
  /* -------------------------------------------- */

  static #itemFromTarget(target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    return this.document.items.get(id);
  }

  static async #onRollAbility(event, target) {
    return this.document.rollAbilityCheck(target.dataset.ability, { event });
  }

  static async #onRollSave(event, target) {
    return this.document.rollSavingThrow(target.dataset.ability, { event });
  }

  static async #onRollSkill(event, target) {
    return this.document.rollSkill(target.dataset.skill, { event });
  }

  /** Clique: alterna não treinado → proficiente → especialista. Botão direito volta. */
  static async #onCycleSkill(event, target) {
    if (!this.isEditable) return;
    const key = target.dataset.skill;
    const current = this.document.system.skills[key].value;
    const next = (current + (event.button === 2 ? 2 : 1)) % 3;
    return this.document.update({ [`system.skills.${key}.value`]: next });
  }

  static async #onRollInitiative(event) {
    return this.document.rollInitiative({ createCombatants: true, rerollInitiative: true });
  }

  static async #onRollDeathSave(event) {
    return this.document.rollDeathSave({ event });
  }

  static async #onRollHitDie() {
    return this.document.rollHitDie();
  }

  static async #onShortRest() {
    return this.document.shortRest();
  }

  static async #onLongRest() {
    return this.document.longRest();
  }

  static async #onToggleInspiration() {
    if (!this.isEditable) return;
    return this.document.update({ "system.attributes.inspiration": !this.document.system.attributes.inspiration });
  }

  /** "+": escolhe do compêndio (com descrição); "Criar em branco" cria um item vazio. */
  static async #onCreateItem(event, target) {
    if (!this.isEditable) return;
    const type = target.dataset.type;
    // Inventário: loja com todos os itens do compêndio (compra ou ganho, com quantidade).
    if (type === "gear") {
      const res = await openItemShop(this.document, { category: target.dataset.category ?? "" });
      if (res !== "blank") return;
    } else if (PICKER_PACKS[type]) {
      const choice = await pickCompendiumItem(type, this.document);
      if (!choice) return;
      if (choice !== "blank") {
        const doc = await fromUuid(choice);
        if (doc) await addTrainerItems(this.document, [doc]);
        return;
      }
    }
    const data = { name: T("PMP.Item.newName", { type: T(CONFIG.Item.typeLabels[type]) }), type };
    if (target.dataset.category) data.system = { category: target.dataset.category };
    const [item] = await this.document.createEmbeddedDocuments("Item", [data]);
    return item?.sheet.render(true);
  }

  static async #onClearBuff() {
    return clearTeamBuff(this.document);
  }

  static async #onLevelUp() {
    return levelUpTrainer(this.document);
  }

  static async #onUnregisterSpecies(event, target) {
    if (!this.isEditable) return;
    const species = [...this.document.system.details.pokedex.species].filter(n => n !== target.dataset.species);
    return this.document.update({ "system.details.pokedex.species": species });
  }

  /** Clique no nome: abre/fecha a descrição dentro da ficha. */
  static async #onToggleSummary(event, target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    if (!id) return;
    if (this._expanded.has(id)) this._expanded.delete(id);
    else this._expanded.add(id);
    return this.render();
  }

  static async #onEditItem(event, target) {
    return TrainerSheet.#itemFromTarget.call(this, target)?.sheet.render(true);
  }

  static async #onDeleteItem(event, target) {
    if (!this.isEditable) return;
    return TrainerSheet.#itemFromTarget.call(this, target)?.deleteDialog();
  }

  static async #onUseItem(event, target) {
    return TrainerSheet.#itemFromTarget.call(this, target)?.use();
  }

  static async #onChangeUses(event, target) {
    if (!this.isEditable) return;
    const item = TrainerSheet.#itemFromTarget.call(this, target);
    if (!item) return;
    const delta = Number(target.dataset.delta);
    const max = item.system.uses.maxValue ?? 0;
    return item.update({ "system.uses.value": Math.clamp(item.system.uses.value + delta, 0, max) });
  }

  static async #onChangeQuantity(event, target) {
    if (!this.isEditable) return;
    const item = TrainerSheet.#itemFromTarget.call(this, target);
    if (!item) return;
    return item.update({ "system.quantity": Math.max(0, item.system.quantity + Number(target.dataset.delta)) });
  }

  static async #onAddBadge() {
    if (!this.isEditable) return;
    const badges = this.document.system.toObject().badges;
    badges.push({ name: "", place: "", date: "", img: "" });
    return this.document.update({ "system.badges": badges });
  }

  static async #onDeleteBadge(event, target) {
    if (!this.isEditable) return;
    const index = Number(target.closest("[data-badge-index]").dataset.badgeIndex);
    const badges = this.document.system.toObject().badges;
    badges.splice(index, 1);
    return this.document.update({ "system.badges": badges });
  }

  /** Liberar / recolher um Pokémon da equipe. */
  static async #onFieldPokemon(event, target) {
    const a = game.actors.get(target.closest("[data-pokemon-id]")?.dataset.pokemonId);
    if (!a?.isOwner) return;
    return onField(a) ? recallPokemon(a) : releasePokemon(a);
  }

  static async #onOpenPokemon(event, target) {
    game.actors.get(target.closest("[data-pokemon-id]")?.dataset.pokemonId)?.sheet.render(true);
  }

  static async #onTogglePokemonLocation(event, target) {
    const a = game.actors.get(target.closest("[data-pokemon-id]")?.dataset.pokemonId);
    if (!a?.isOwner) return;
    return a.update({ "system.details.location": a.system.details.location === "team" ? "box" : "team" });
  }

  static async #onReleasePokemon(event, target) {
    const a = game.actors.get(target.closest("[data-pokemon-id]")?.dataset.pokemonId);
    if (!a?.isOwner) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: T("PMP.Team.release") }, content: `<p>${T("PMP.Team.releaseConfirm", { name: a.name })}</p>`, rejectClose: false
    });
    if (ok) return a.update({ "system.details.trainer": "", "system.details.location": "wild" });
  }

  static async #onHealTeam() {
    const team = (game.actors ?? []).filter(a => a.type === "pokemon" && a.system.details.trainer === this.document.id && a.isOwner);
    for (const a of team) await a.pokemonCenter();
    await nurseTempHP(this.document);
  }

  static async #onFishing() { return game.pmp.tools.fishing(this.document); }
  static async #onBreed() { return game.pmp.tools.breed(this.document); }
  static async #onIncubate() { return game.pmp.tools.incubate(this.document); }

  static async #onThrowPokeball() {
    return game.pmp.wizards.throwPokeball(this.document);
  }

  /** Fuga do grupo de Treinadores (teste de DES contestado; a maioria precisa passar). */
  static async #onFlee() {
    return game.pmp.flee(this.document);
  }

  /** Soltar um item de fora segue as regras do Treinador (Região única, rank de Especialização…). */
  async _onDropItem(event, item) {
    if (!this.isEditable || !item) return null;
    if (item.parent?.uuid === this.document.uuid) return super._onDropItem(event, item);
    const [created] = await addTrainerItems(this.document, [item]);
    return created ?? null;
  }

  /** Soltar um ator Pokémon na ficha o vincula a este Treinador. */
  async _onDropActor(event, actor) {
    if (actor?.type !== "pokemon" || !this.isEditable) return super._onDropActor?.(event, actor);
    if (!actor.isOwner) return ui.notifications.warn(T("PMP.Chat.notOwner", { name: actor.name }));
    const teamCount = (game.actors ?? []).filter(a => a.type === "pokemon" && a.system.details.trainer === this.document.id && a.system.details.location === "team").length;
    const location = teamCount < this.document.system.progression.pokeslots ? "team" : "box";
    return actor.update({ "system.details.trainer": this.document.id, "system.details.location": location, "system.details.wild": false });
  }

  /* -------------------------------------------- */

  /** Insígnias são um array: o formulário envia objetos com índice, convertemos de volta. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const badges = foundry.utils.getProperty(data, "system.badges");
    if (badges && !Array.isArray(badges)) {
      foundry.utils.setProperty(data, "system.badges", Object.values(badges));
    }
    return data;
  }

  /** Botão direito no círculo de perícia também alterna (para trás). */
  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.classList.toggle("npc", this.document.type === "npc");
    this.element.querySelectorAll("[data-action='cycleSkill']").forEach(el => {
      el.addEventListener("contextmenu", ev => {
        ev.preventDefault();
        TrainerSheet.#onCycleSkill.call(this, { button: 2 }, el);
      });
    });
  }
}
