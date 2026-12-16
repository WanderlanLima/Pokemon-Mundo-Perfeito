import { SYSTEM_ID } from "../../config.mjs";
import { configureBoss } from "../../helpers/bosses.mjs";
import { isTM, teachTM } from "../../helpers/tm.mjs";
import { pickCompendiumItem, addTrainerItems } from "../../helpers/trainer-items.mjs";
import { knownMoves, talentStatus, offerTalents } from "../../helpers/pokemon-feats.mjs";
import { finalFormMoves, finalForms, chooseLittleBigFinal, trainerOptionEffects } from "../../helpers/trainer-options.mjs";
import { effectsFor } from "../../helpers/trainer-classes.mjs";
import { enrichHTML } from "../../helpers/compat.mjs";
import { moveContext } from "../../documents/move-workflow.mjs";
import { learnableMoves, loyaltyInfo } from "../../rules/pokemon.mjs";
import { megaEvolve, toggleDynamax, toggleTerastal } from "../../helpers/battle-forms.mjs";
import { canSwitch, onField, recallPokemon, releasePokemon } from "../../helpers/switching.mjs";
import { attemptFlee } from "../../helpers/trapping.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const tpl = path => `systems/${SYSTEM_ID}/templates/${path}`;

/** Ficha do Pokémon: atributos, Moves, estágios, condições, espécie, natureza e lealdade. */
export default class PokemonSheet extends HandlebarsApplicationMixin(ActorSheetV2) {

  static DEFAULT_OPTIONS = {
    classes: ["pmp", "sheet", "actor", "pokemon"],
    position: { width: 860, height: 860 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      littleBigFinal: PokemonSheet.#onLittleBigFinal,
      fieldToggle: PokemonSheet.#onFieldToggle,
      flee: PokemonSheet.#onFlee,
      rollAbility: PokemonSheet.#onRollAbility,
      rollSave: PokemonSheet.#onRollSave,
      rollSkill: PokemonSheet.#onRollSkill,
      cycleSkill: PokemonSheet.#onCycleSkill,
      rollInitiative: PokemonSheet.#onRollInitiative,
      createItem: PokemonSheet.#onCreateItem,
      editItem: PokemonSheet.#onEditItem,
      deleteItem: PokemonSheet.#onDeleteItem,
      useItem: PokemonSheet.#onUseItem,
      changePP: PokemonSheet.#onChangePP,
      toggleKnown: PokemonSheet.#onToggleKnown,
      changeStage: PokemonSheet.#onChangeStage,
      resetStages: PokemonSheet.#onResetStages,
      resetForm: PokemonSheet.#onResetForm,
      toggleCondition: PokemonSheet.#onToggleCondition,
      pokemonCenter: PokemonSheet.#onPokemonCenter,
      openSpecies: PokemonSheet.#onOpenSpecies,
      levelUp: PokemonSheet.#onLevelUp,
      changeUses: PokemonSheet.#onChangeUses,
      pickTalents: PokemonSheet.#onPickTalents,
      megaEvolve: PokemonSheet.#onMega,
      dynamax: PokemonSheet.#onDynamax,
      gigantamax: PokemonSheet.#onGigantamax,
      terastal: PokemonSheet.#onTera,
      evolve: PokemonSheet.#onEvolve,
      configureBoss: PokemonSheet.#onConfigureBoss
    }
  };

  /** Mestre: botão "Chefe/Lendário" no cabeçalho (p. 69). */
  _getHeaderControls() {
    const controls = super._getHeaderControls();
    if (game.user.isGM) controls.push({ icon: "fa-solid fa-crown", label: "PMP.Boss.configure", action: "configureBoss" });
    return controls;
  }

  static PARTS = {
    header: { template: tpl("actor/pokemon/header.hbs") },
    tabs: { template: tpl("shared/tabs.hbs") },
    main: { template: tpl("actor/pokemon/main.hbs"), scrollable: [""] },
    moves: { template: tpl("actor/pokemon/moves.hbs"), scrollable: [""] },
    features: { template: tpl("actor/pokemon/features.hbs"), scrollable: [""] },
    details: { template: tpl("actor/pokemon/details.hbs"), scrollable: [""] }
  };

  static TAB_DEFS = [
    { id: "main", icon: "fa-solid fa-paw", label: "PMP.Tab.main" },
    { id: "moves", icon: "fa-solid fa-burst", label: "PMP.Pokemon.moves" },
    { id: "features", icon: "fa-solid fa-star", label: "PMP.Tab.features" },
    { id: "details", icon: "fa-solid fa-book-atlas", label: "PMP.Tab.details" }
  ];

  tabGroups = { primary: "main" };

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
    const typeChip = t => t ? { key: t, label: T(CONFIG.PMP.types[t]?.label ?? t), color: CONFIG.PMP.types[t]?.color ?? "#888" } : null;
    const localizeMap = obj => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, T(v.label ?? v)]));
    const loyalty = system.details.loyalty;

    Object.assign(context, {
      actor, system,
      source: system._source,
      systemFields: system.schema.fields,
      config: CONFIG.PMP,
      editable: this.isEditable,
      owner: actor.isOwner,
      tabs: this._getTabs(),
      abilities: Object.entries(system.abilities).map(([key, a]) => ({
        key, ...a, label: T(CONFIG.PMP.abilities[key].label), abbr: T(CONFIG.PMP.abilities[key].abbr)
      })),
      skills: Object.entries(system.skills).map(([key, s]) => ({
        key, ...s, label: T(CONFIG.PMP.skills[key].label), abilityAbbr: T(CONFIG.PMP.abilities[s.ability].abbr),
        icon: CONFIG.PMP.proficiencyLevels[s.effective ?? s.value].icon, profLabel: T(CONFIG.PMP.proficiencyLevels[s.effective ?? s.value].label)
      })).sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang)),
      // Tipos atuais (Forecast, Protean, Zen Mode…) e forma de batalha.
      types: system.typeList.map(typeChip).filter(Boolean),
      typesChanged: !!system.battleTypes,
      battleForm: system.form ? T(`PMP.Forms.ability.name.${system.form}`) : "",
      tera: typeChip(system.types.tera),
      defense: Object.fromEntries(Object.entries(system.defense ?? {}).map(([k, list]) => [k, list.map(typeChip)])),
      stages: Object.entries(system.attributes.stages).map(([key, value]) => ({
        key, value, label: T(CONFIG.PMP.stages[key]), signed: value > 0 ? `+${value}` : `${value}`,
        cssClass: value > 0 ? "up" : value < 0 ? "down" : ""
      })),
      conditions: Object.entries(CONFIG.PMP.conditions).filter(([k]) => k !== "gracePeriod").map(([key, c]) => ({
        key, label: T(c.label), img: c.img, active: actor.statuses.has(key)
      })),
      moves: this._prepareMoves(),
      moveLimit: knownMoves(actor),
      talents: talentStatus(actor, { extraAt10: effectsFor(system.trainerActor).extraTalentAt10 }),
      items: this._prepareItems(),
      typeOptions: { "": "—", ...localizeMap(CONFIG.PMP.types) },
      genderOptions: localizeMap(CONFIG.PMP.genders),
      natureOptions: CONFIG.PMP.natures,
      sizeOptions: localizeMap(CONFIG.PMP.sizes),
      locationOptions: localizeMap(CONFIG.PMP.pokemonLocations),
      loyaltyOptions: Object.fromEntries([-3, -2, -1, 0, 1, 2, 3].map(v => [v, `${v > 0 ? "+" : ""}${v} — ${T(`PMP.Pokemon.loyaltyLevels.${v}`)}`])),
      loyaltyKey: loyaltyInfo(loyalty).key,
      trainerOptions: this._trainerOptions(),
      trainerName: system.trainerActor?.name ?? "",
      autoHP: game.settings.get(SYSTEM_ID, "autoPokemonHP"),
      evWarning: system.ev.spent > system.ev.available,
      canLevelUp: system.details.canLevelUp,
      field: canSwitch(actor) ? { out: onField(actor) } : null,
      // Fugir: Pokémon selvagem num combate iniciado.
      canFlee: !!game.combat?.started && (actor.system.details.wild || !actor.system.details.trainer)
        && !!game.combat.combatants.find(c => c.actor?.uuid === actor.uuid),
      nextLevel: system.details.level + 1,
      xpPct: system.details.nextXP ? Math.clamp((system.details.xp / system.details.nextXP) * 100, 0, 100) : 100
    });
    return context;
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (context.tabs?.[partId]) context.tab = context.tabs[partId];
    if (partId === "details") {
      const opts = { secrets: this.document.isOwner, rollData: this.document.getRollData(), relativeTo: this.document };
      context.enriched = {
        biography: await enrichHTML(this.document.system.details.biography, opts),
        notes: await enrichHTML(this.document.system.details.notes, opts)
      };
      context.learnable = await this._learnableMoves();
      // Pequeno Grande: escolha da forma final quando a linha evolutiva se divide.
      if (trainerOptionEffects(this.document).littleBig) {
        const { branched, chosen } = await finalForms(this.document);
        if (branched) context.littleBig = { chosen };
      }
    }
    return context;
  }

  _prepareMoves() {
    const actor = this.document;
    const moves = actor.items.filter(i => i.type === "move").sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const row = item => {
      const ctx = moveContext(actor, item);
      const sys = item.system;
      return {
        item, ctx, alwaysKnown: !!item.getFlag(SYSTEM_ID, "alwaysKnown"),
        typeLabel: T(CONFIG.PMP.types[sys.moveType]?.label ?? ""),
        typeColor: CONFIG.PMP.types[sys.moveType]?.color ?? "#888",
        summary: [
          sys.attack ? `${T("PMP.Move.attackRoll")} ${ctx.attackBonus >= 0 ? "+" : ""}${ctx.attackBonus}` : null,
          ctx.dc ? `${T("PMP.Move.dc")} ${ctx.dc} ${T(CONFIG.PMP.abilities[sys.save.ability]?.abbr ?? "")}` : null,
          ctx.dice ? `${ctx.dice}${sys.damage.addMod ? ` ${ctx.mod >= 0 ? "+" : ""}${ctx.mod}` : ""}${ctx.stab ? " STAB" : ""}` : null
        ].filter(Boolean).join(" · ")
      };
    };
    return {
      known: moves.filter(m => m.system.known && m.system.category === "standard").map(row),
      other: moves.filter(m => !m.system.known && m.system.category === "standard").map(row),
      special: moves.filter(m => m.system.category !== "standard").map(row),
      knownCount: knownMoves(actor).count
    };
  }

  _prepareItems() {
    const byType = type => this.document.items.filter(i => i.type === type).sort((a, b) => (a.sort || 0) - (b.sort || 0));
    return {
      pokemonAbility: byType("pokemonAbility"),
      feat: byType("feat"),
      feature: byType("feature"),
      gear: byType("gear")
    };
  }

  _trainerOptions() {
    const opts = { "": "—" };
    for (const a of game.actors ?? []) if (a.type === "trainer" || a.type === "npc") opts[a.id] = a.name;
    return opts;
  }

  /** Moves da espécie até o nível atual, com indicação se já estão na ficha. */
  async _learnableMoves() {
    const actor = this.document;
    const species = actor.system.species.uuid ? await fromUuid(actor.system.species.uuid) : null;
    if (!species) return [];
    const have = new Set(actor.items.filter(i => i.type === "move").map(i => i.name.toLowerCase()));
    const own = learnableMoves(species.system.levelMoves, actor.system.details.level)
      .map(name => ({ name, has: have.has(name.toLowerCase()) }));
    // Pequeno Grande: também os Moves da forma final, até o nível atual.
    const known = new Set(own.map(m => m.name.toLowerCase()));
    const extra = (await finalFormMoves(actor)).filter(m => !known.has(m.name.toLowerCase()) && known.add(m.name.toLowerCase()))
      .map(m => ({ name: m.name, has: have.has(m.name.toLowerCase()), from: m.from }));
    return [...own, ...extra];
  }

  /* -------------------------------------------- */
  /*  Arrastar e soltar                           */
  /* -------------------------------------------- */

  /** Soltar uma espécie aplica os dados dela; Moves e outros itens são criados normalmente. */
  async _onDropItem(event, item) {
    if (!this.isEditable) return null;
    if (item?.type === "species" && game.settings.get(SYSTEM_ID, "autoApplySpecies")) {
      return this.document.applySpecies(item);
    }
    // TM: ensina o Move e gasta a TM.
    if (isTM(item)) return teachTM(this.document, item);
    return super._onDropItem(event, item);
  }

  /* -------------------------------------------- */
  /*  Ações                                       */
  /* -------------------------------------------- */

  static #item(target) {
    return this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
  }

  static async #onRollAbility(event, target) { return this.document.rollAbilityCheck(target.dataset.ability, { event }); }
  static async #onRollSave(event, target) { return this.document.rollSavingThrow(target.dataset.ability, { event }); }
  /** Pequeno Grande: escolher a forma final da linha evolutiva. */
  static async #onLittleBigFinal() {
    if (await chooseLittleBigFinal(this.document)) this.render();
  }

  static async #onRollSkill(event, target) { return this.document.rollSkill(target.dataset.skill, { event }); }
  /** Liberar / recolher (Pokémon com Treinador). */
  static async #onFieldToggle() {
    return onField(this.document) ? recallPokemon(this.document) : releasePokemon(this.document);
  }

  /** Tentar fugir (teste de DES contestado). */
  static async #onFlee() { return attemptFlee(this.document); }

  static async #onConfigureBoss() { return configureBoss(this.document); }

  static async #onRollInitiative() { return this.document.rollInitiative({ createCombatants: true, rerollInitiative: true }); }

  static async #onCycleSkill(event, target) {
    if (!this.isEditable) return;
    const key = target.dataset.skill;
    const next = (this.document.system.skills[key].value + (event.button === 2 ? 2 : 1)) % 3;
    return this.document.update({ [`system.skills.${key}.value`]: next });
  }

  static async #onCreateItem(event, target) {
    if (!this.isEditable) return;
    const type = target.dataset.type;
    // Talentos: escolher do compêndio (só os de Pokémon e os que servem aos dois).
    if (type === "feat") {
      const uuid = await pickCompendiumItem("feat", this.document);
      if (!uuid) return;
      if (uuid !== "blank") {
        const doc = await fromUuid(uuid);
        if (!doc) return;
        // Mesmo fluxo do Treinador: escolhas (atributo, perícias, terreno) e pré-requisitos.
        return addTrainerItems(this.document, [doc]);
      }
    }
    const data = { name: T("PMP.Item.newName", { type: T(CONFIG.Item.typeLabels[type]) }), type };
    if (type === "feat") data.system = { target: "pokemon" };
    if (target.dataset.category) data.system = { category: target.dataset.category };
    const [item] = await this.document.createEmbeddedDocuments("Item", [data]);
    return item?.sheet.render(true);
  }

  static async #onEditItem(event, target) { return PokemonSheet.#item.call(this, target)?.sheet.render(true); }
  static async #onDeleteItem(event, target) { if (this.isEditable) return PokemonSheet.#item.call(this, target)?.deleteDialog(); }
  static async #onUseItem(event, target) { return PokemonSheet.#item.call(this, target)?.use({ event }); }

  static async #onChangePP(event, target) {
    if (!this.isEditable) return;
    const item = PokemonSheet.#item.call(this, target);
    if (!item) return;
    return item.update({ "system.pp.value": Math.clamp(item.system.pp.value + Number(target.dataset.delta), 0, item.system.pp.max) });
  }

  /** Escolhe os Talentos que faltam pelo nível. */
  static async #onPickTalents() {
    if (!this.isEditable) return;
    const { missing } = talentStatus(this.document, { extraAt10: effectsFor(this.document.system.trainerActor).extraTalentAt10 });
    return offerTalents(this.document, Math.max(1, missing));
  }

  static async #onChangeUses(event, target) {
    if (!this.isEditable) return;
    const item = PokemonSheet.#item.call(this, target);
    if (!item?.system.uses) return;
    return item.update({ "system.uses.value": Math.clamp(item.system.uses.value + Number(target.dataset.delta), 0, item.system.uses.maxValue ?? 0) });
  }

  static async #onToggleKnown(event, target) {
    if (!this.isEditable) return;
    const item = PokemonSheet.#item.call(this, target);
    if (!item) return;
    const limit = knownMoves(this.document);
    if (!item.system.known && item.system.category === "standard" && limit.count >= limit.max) {
      ui.notifications.warn(T("PMP.Pokemon.maxMovesN", { max: limit.max }));
    }
    return item.update({ "system.known": !item.system.known });
  }

  static async #onChangeStage(event, target) {
    if (!this.isEditable) return;
    return this.document.changeStage(target.dataset.stage, Number(target.dataset.delta));
  }

  static async #onResetStages() { if (this.isEditable) return this.document.resetStages(); }

  /** Desfaz a forma e as trocas de tipo à mão. */
  static async #onResetForm() {
    if (!this.isEditable) return;
    const f = `flags.${SYSTEM_ID}`;
    return this.document.update({ [`${f}.-=form`]: null, [`${f}.-=typeOverride`]: null, [`${f}.-=formRest`]: null });
  }

  static async #onToggleCondition(event, target) {
    if (!this.isEditable) return;
    const key = target.dataset.condition;
    if (this.document.statuses.has(key)) return this.document.removeCondition(key);
    return this.document.applyCondition(key, { force: event.shiftKey });
  }

  static async #onPokemonCenter() {
    if (!this.isEditable) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: T("PMP.Pokemon.center") }, content: `<p>${T("PMP.Pokemon.centerConfirm")}</p>`, rejectClose: false
    });
    if (ok) return this.document.pokemonCenter();
  }

  static async #onOpenSpecies() {
    const uuid = this.document.system.species.uuid;
    if (uuid) (await fromUuid(uuid))?.sheet.render(true);
  }

  static async #onLevelUp() {
    if (!this.isEditable) return;
    return game.pmp.levelUp?.(this.document) ?? this.document.update({ "system.details.level": this.document.system.details.level + 1 });
  }

  static async #onMega() { if (this.isEditable) return megaEvolve(this.document); }
  static async #onDynamax() { if (this.isEditable) return toggleDynamax(this.document); }
  static async #onGigantamax() { if (this.isEditable) return toggleDynamax(this.document, { gigantamax: true }); }
  static async #onTera() { if (this.isEditable) return toggleTerastal(this.document); }
  static async #onEvolve() {
    if (!this.isEditable) return;
    const species = this.document.system.species.uuid ? await fromUuid(this.document.system.species.uuid) : null;
    const evos = species?.system.evolutions ?? [];
    let to = evos[0]?.to ?? null;
    if (evos.length > 1) {
      const html = evos.map(e => `<option value="${e.to}">${e.to} — ${e.condition}</option>`).join("");
      to = await foundry.applications.api.DialogV2.prompt({
        window: { title: T("PMP.Wizard.evolveTitle") }, rejectClose: false,
        content: `<div class="form-group"><select name="to">${html}</select></div>`,
        ok: { label: T("PMP.Wizard.evolve"), callback: (ev, b) => b.form.elements.to.value }
      });
      if (!to) return;
    }
    return game.pmp.wizards.evolve(this.document, to);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelectorAll("[data-action='cycleSkill']").forEach(el => {
      el.addEventListener("contextmenu", ev => {
        ev.preventDefault();
        PokemonSheet.#onCycleSkill.call(this, { button: 2 }, el);
      });
    });
    // Botão direito no estágio diminui.
    this.element.querySelectorAll(".pmp-stage-value").forEach(el => {
      el.addEventListener("contextmenu", ev => {
        ev.preventDefault();
        if (this.isEditable) this.document.changeStage(el.dataset.stage, -1);
      });
    });
  }
}
