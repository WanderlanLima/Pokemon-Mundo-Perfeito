/**
 * Assistente de criação de Treinador, passo a passo (Livro de Regras, "Criando um Treinador").
 *
 * Passos: Boas-vindas → Região → Origem → Especialização → Atributos (compra de 27 pontos) → Perícias →
 * Pokémon inicial → Equipamento → Toques finais → Resumo. Cada passo explica a regra, mostra a descrição
 * completa das opções do compêndio e já faz as escolhas que o item pede (atributo, perícia, ambiente…).
 * No fim cria (ou preenche) a ficha de uma vez. Mesmo tema escuro da ficha.
 */
import { SYSTEM_ID } from "../config.mjs";
import { enrichHTML } from "../helpers/compat.mjs";
import { abilityMod } from "../rules/core.mjs";
import { trainerMaxHP, trainerAC, TRAINER_BASE_SPEED, trainerProgression } from "../rules/trainer.mjs";
import {
  POINT_BUY_TOTAL, POINT_BUY_COST, pointsSpent, canRaise, canLower,
  STARTING_SKILL_OPTIONS, skillPicks, starterEligible, STARTING_GEAR, STARTING_PACKS, startingMoney
} from "../rules/creator.mjs";
import { NATURES } from "../rules/pokemon.mjs";
import { stepHTML, readStep, mergeIntoItem, POST_TYPES, grantsOf } from "../helpers/grants.mjs";
import { addTrainerItems } from "../helpers/trainer-items.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const { ApplicationV2, DialogV2 } = foundry.applications.api;

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const STEPS = Object.freeze([
  { id: "intro", icon: "fa-hand-sparkles" },
  { id: "region", icon: "fa-map-location-dot", pack: "regions" },
  { id: "origin", icon: "fa-route", pack: "origins" },
  { id: "spec", icon: "fa-star", pack: "specializations" },
  { id: "abilities", icon: "fa-dumbbell" },
  { id: "skills", icon: "fa-list-check" },
  { id: "starter", icon: "fa-paw" },
  { id: "gear", icon: "fa-suitcase" },
  { id: "details", icon: "fa-feather-pointed" },
  { id: "summary", icon: "fa-flag-checkered" }
]);
const ITEM_STEPS = ["region", "origin", "spec"];

const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const abbr = k => T(CONFIG.PMP.abilities[k]?.abbr ?? k);
const abilityLabel = k => T(CONFIG.PMP.abilities[k]?.label ?? k);
const skillLabel = k => T(CONFIG.PMP.skills[k]?.label ?? k);
const typeLabel = t => T(CONFIG.PMP.types[t]?.label ?? t);
const typeChip = t => `<span class="pmp-cr-type" style="--c:${CONFIG.PMP.types[t]?.color ?? "#64748b"}">${esc(typeLabel(t))}</span>`;
const srText = sr => (sr === 0.125 ? "1/8" : sr === 0.25 ? "1/4" : sr === 0.5 ? "1/2" : String(sr));

/** Abre o assistente. `actor`: preenche uma ficha que já existe em vez de criar outra. */
export function openTrainerCreator(actor = null) {
  const app = new TrainerCreator({ actor });
  app.render({ force: true });
  return app;
}

export class TrainerCreator extends ApplicationV2 {
  constructor({ actor = null, ...options } = {}) {
    super(options);
    this.actor = actor;
    this.s = {
      step: 0, reached: 0,
      name: actor?.name && actor.name !== T("TYPES.Actor.trainer") ? actor.name : "",
      img: actor?.img && !actor.img.startsWith("icons/svg") ? actor.img : "",
      player: "",
      region: "", origin: "", spec: "",
      choices: { region: [], origin: [], spec: [] },
      choiceRaw: {},
      scores: Object.fromEntries(ABILITIES.map(k => [k, 8])),
      skills: [],
      starter: "", starterName: "", nature: "random", passive: "",
      pack: STARTING_PACKS[0], rollMoney: true,
      details: { gender: "", age: "", height: "", weight: "", hometown: "", goal: "", appearance: "", biography: "" }
    };
    this.scroll = {};
    this.cache = { desc: new Map(), passive: new Map() };
  }

  static DEFAULT_OPTIONS = {
    id: "pmp-trainer-creator-{id}",
    classes: ["pmp", "sheet", "pmp-creator"],
    tag: "div",
    window: { title: "PMP.Creator.title", icon: "fa-solid fa-user-plus", resizable: true },
    position: { width: 940, height: 720 },
    actions: {
      next: TrainerCreator.#onNext,
      back: TrainerCreator.#onBack,
      goto: TrainerCreator.#onGoto,
      pick: TrainerCreator.#onPick,
      raise: TrainerCreator.#onRaise,
      lower: TrainerCreator.#onLower,
      resetScores: TrainerCreator.#onResetScores,
      preset: TrainerCreator.#onPreset,
      skill: TrainerCreator.#onSkill,
      starter: TrainerCreator.#onStarter,
      browseImg: TrainerCreator.#onBrowseImg,
      create: TrainerCreator.#onCreate
    }
  };

  get title() { return T("PMP.Creator.title"); }
  get stepId() { return STEPS[this.s.step].id; }

  /* ------------------------------------------------------------ Dados */

  async #load() {
    if (this.data) return this.data;
    const docs = async name => {
      const pack = game.packs.get(`${SYSTEM_ID}.${name}`);
      if (!pack) return [];
      return (await pack.getDocuments()).sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
    };
    const [region, origin, spec] = await Promise.all([docs("regions"), docs("origins"), docs("specializations")]);
    const speciesPack = game.packs.get(`${SYSTEM_ID}.species`);
    const idx = speciesPack ? await speciesPack.getIndex({ fields: ["system.sr", "system.stage", "system.types", "system.passives", "system.art", "system.number"] }) : [];
    const species = [...idx].filter(e => starterEligible({ sr: e.system?.sr ?? 99, stage: e.system?.stage ?? 1 }))
      .sort((a, b) => (a.system?.number ?? 0) - (b.system?.number ?? 0) || a.name.localeCompare(b.name));
    // Pacotes de equipamento (descrição na tela).
    const itemsPack = game.packs.get(`${SYSTEM_ID}.items`);
    const packs = {};
    if (itemsPack) {
      const iidx = await itemsPack.getIndex();
      for (const n of [...STARTING_PACKS, ...STARTING_GEAR.map(g => g.name)]) {
        const e = [...iidx].find(i => i.name === n);
        if (e) packs[n] = await itemsPack.getDocument(e._id);
      }
    }
    this.data = { region, origin, spec, species, speciesPack, itemsPack, packs };
    return this.data;
  }

  #doc(kind) {
    const uuid = this.s[kind];
    return uuid ? this.data?.[kind]?.find(d => d.uuid === uuid) ?? null : null;
  }

  async #desc(doc) {
    if (!doc) return "";
    if (!this.cache.desc.has(doc.uuid)) this.cache.desc.set(doc.uuid, await enrichHTML(doc.system.description ?? "", { relativeTo: doc }));
    return this.cache.desc.get(doc.uuid);
  }

  /** Escolhas do item feitas aqui (as de "depois de criar", como Talento, ficam para a ficha). */
  #choiceSteps(doc) {
    return (grantsOf(doc)?.choose ?? []).map((step, i) => ({ step, i })).filter(({ step }) => !POST_TYPES.has(step.type));
  }
  #postSteps(doc) { return (grantsOf(doc)?.choose ?? []).filter(step => POST_TYPES.has(step.type)); }

  /** Ator "de mentira" para os formulários de escolha (valores atuais da compra de pontos). */
  #fakeActor() {
    const total = this.#totals();
    return {
      system: { abilities: Object.fromEntries(ABILITIES.map(k => [k, { total: total[k] }])), skills: {} },
      items: []
    };
  }

  /** Bônus de atributo de Região, Origem e Especialização (fixos + escolhidos). */
  #bonuses() {
    const out = Object.fromEntries(ABILITIES.map(k => [k, 0]));
    const src = Object.fromEntries(ABILITIES.map(k => [k, []]));
    for (const kind of ITEM_STEPS) {
      const doc = this.#doc(kind);
      if (!doc) continue;
      const add = (k, v) => { if (!v) return; out[k] += v; src[k].push(`${signed(v)} ${doc.name}`); };
      for (const k of ABILITIES) add(k, Number(doc.system.abilityBonuses?.[k]) || 0);
      for (const r of this.s.choices[kind] ?? []) for (const [k, v] of Object.entries(r.abilities ?? {})) add(k, v);
    }
    return { out, src };
  }
  #totals() {
    const b = this.#bonuses().out;
    return Object.fromEntries(ABILITIES.map(k => [k, this.s.scores[k] + b[k]]));
  }

  /** Perícias concedidas por fonte. */
  #grantedSkills() {
    const sources = [];
    for (const kind of ITEM_STEPS) {
      const doc = this.#doc(kind);
      if (!doc) continue;
      const list = [...(doc.system.grantedSkills ?? []), ...(this.s.choices[kind] ?? []).flatMap(r => r.skills ?? [])];
      sources.push({ name: doc.name, list });
    }
    const by = {};
    for (const s of sources) for (const k of s.list) (by[k] ??= []).push(s.name);
    return { sources, by, picks: skillPicks(sources.map(s => s.list)) };
  }

  /* ------------------------------------------------------------ Render */

  async _prepareContext() { await this.#load(); return {}; }

  async _renderHTML() {
    const s = this.s;
    const body = await this.#stepBody();
    const steps = STEPS.map((st, i) => {
      const cls = [i === s.step ? "active" : "", i < s.step ? "done" : "", i > s.reached ? "locked" : ""].join(" ");
      return `<li class="${cls}"><button type="button" data-action="goto" data-step="${i}" ${i > s.reached ? "disabled" : ""}>
        <span class="n">${i < s.step ? '<i class="fa-solid fa-check"></i>' : i + 1}</span>
        <span class="t"><i class="fa-solid ${st.icon}"></i> ${esc(T(`PMP.Creator.step.${st.id}.title`))}</span></button></li>`;
    }).join("");
    const pct = Math.round((s.step / (STEPS.length - 1)) * 100);
    const last = s.step === STEPS.length - 1;
    return `
      <aside class="pmp-cr-steps">
        <div class="pmp-cr-brand"><i class="fa-solid fa-circle-half-stroke"></i><div><b>${esc(T("PMP.Creator.brand"))}</b><small>${esc(T("PMP.Creator.brandSub"))}</small></div></div>
        <ol>${steps}</ol>
        <div class="pmp-cr-progress"><div style="width:${pct}%"></div></div>
      </aside>
      <section class="pmp-cr-body">
        <header class="pmp-cr-head">
          <small>${esc(T("PMP.Creator.stepOf", { n: s.step + 1, total: STEPS.length }))}</small>
          <h2><i class="fa-solid ${STEPS[s.step].icon}"></i> ${esc(T(`PMP.Creator.step.${this.stepId}.title`))}</h2>
          <p>${T(`PMP.Creator.step.${this.stepId}.intro`)}</p>
        </header>
        <div class="pmp-cr-main" data-scroll="main">${body}</div>
        <footer class="pmp-cr-foot">
          <button type="button" data-action="back" ${s.step === 0 ? "disabled" : ""}><i class="fa-solid fa-arrow-left"></i> ${esc(T("PMP.Creator.back"))}</button>
          <span class="pmp-cr-foot-info">${this.#footInfo()}</span>
          ${last
            ? `<button type="button" class="pmp-cr-primary" data-action="create"><i class="fa-solid fa-user-check"></i> ${esc(T(this.actor ? "PMP.Creator.apply" : "PMP.Creator.create"))}</button>`
            : `<button type="button" class="pmp-cr-primary" data-action="next">${esc(T("PMP.Creator.next"))} <i class="fa-solid fa-arrow-right"></i></button>`}
        </footer>
      </section>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  #footInfo() {
    switch (this.stepId) {
      case "abilities": {
        const left = POINT_BUY_TOTAL - pointsSpent(this.s.scores);
        return `<span class="${left ? "warn" : "ok"}"><i class="fa-solid fa-coins"></i> ${esc(T("PMP.Creator.pointsLeft", { n: left }))}</span>`;
      }
      case "skills": {
        const { picks } = this.#grantedSkills();
        return `<span class="${this.s.skills.length === picks.count ? "ok" : "warn"}"><i class="fa-solid fa-list-check"></i> ${esc(T("PMP.Creator.skillsChosen", { n: this.s.skills.length, total: picks.count }))}</span>`;
      }
      default: {
        if (!ITEM_STEPS.includes(this.stepId)) return "";
        const d = this.#doc(this.stepId);
        return d ? `<span class="ok"><i class="fa-solid fa-check"></i> ${esc(d.name)}</span>` : `<span class="warn">${esc(T("PMP.Creator.nothingPicked"))}</span>`;
      }
    }
  }

  async #stepBody() {
    switch (this.stepId) {
      case "intro": return this.#introBody();
      case "region": case "origin": case "spec": return this.#itemBody(this.stepId);
      case "abilities": return this.#abilitiesBody();
      case "skills": return this.#skillsBody();
      case "starter": return this.#starterBody();
      case "gear": return this.#gearBody();
      case "details": return this.#detailsBody();
      case "summary": return this.#summaryBody();
    }
    return "";
  }

  /* ---- Boas-vindas */
  #introBody() {
    const s = this.s;
    const users = game.users.filter(u => !u.isGM);
    const playerField = game.user.isGM ? `<div class="form-group"><label>${esc(T("PMP.Creator.player"))}</label>
      <select data-field="player"><option value="">${esc(T("PMP.Creator.playerNone"))}</option>${users.map(u => `<option value="${u.id}" ${s.player === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select>
      <p class="hint">${esc(T("PMP.Creator.playerHint"))}</p></div>` : "";
    const replacing = this.actor?.items?.some(i => ["region", "origin", "specialization"].includes(i.type))
      ? `<p class="pmp-cr-note warn"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(T("PMP.Creator.replacing"))}</p>` : "";
    const roadmap = STEPS.slice(1, -1).map(st => `<li><i class="fa-solid ${st.icon}"></i><div><b>${esc(T(`PMP.Creator.step.${st.id}.title`))}</b><span>${esc(T(`PMP.Creator.step.${st.id}.short`))}</span></div></li>`).join("");
    return `${replacing}
      <div class="pmp-cr-split">
        <div class="pmp-cr-card">
          <h3>${esc(T("PMP.Creator.identity"))}</h3>
          <div class="pmp-cr-portrait">
            <button type="button" data-action="browseImg" data-tooltip="${esc(T("PMP.Creator.pickImg"))}">${s.img ? `<img src="${esc(s.img)}" alt="">` : `<i class="fa-solid fa-user"></i>`}</button>
            <div class="form-group"><label>${esc(T("PMP.Creator.name"))}</label><input type="text" data-field="name" value="${esc(s.name)}" placeholder="${esc(T("PMP.Creator.namePlaceholder"))}" autofocus></div>
          </div>
          ${playerField}
          <p class="hint">${esc(T("PMP.Creator.levelHint"))}</p>
        </div>
        <div class="pmp-cr-card">
          <h3>${esc(T("PMP.Creator.roadmap"))}</h3>
          <ol class="pmp-cr-roadmap">${roadmap}</ol>
        </div>
      </div>
      <p class="pmp-cr-quote"><i class="fa-solid fa-quote-left"></i> ${esc(T("PMP.Creator.quote"))}</p>`;
  }

  /* ---- Região / Origem / Especialização */
  async #itemBody(kind) {
    const list = this.data[kind] ?? [];
    if (!list.length) return `<p class="pmp-cr-note warn">${esc(T("PMP.Creator.packMissing"))}</p>`;
    const chosen = this.#doc(kind);
    const cards = list.map(d => {
      const sys = d.system;
      const chips = [];
      for (const k of ABILITIES) if (sys.abilityBonuses?.[k]) chips.push(`<span class="c ab">${signed(sys.abilityBonuses[k])} ${esc(abbr(k))}</span>`);
      for (const k of sys.grantedSkills ?? []) chips.push(`<span class="c sk">${esc(skillLabel(k))}</span>`);
      if (this.#choiceSteps(d).length || this.#postSteps(d).length) chips.push(`<span class="c ch"><i class="fa-solid fa-hand-pointer"></i> ${esc(T("PMP.Creator.hasChoice"))}</span>`);
      const badge = kind === "spec" && sys.pokemonType ? typeChip(sys.pokemonType) : "";
      return `<button type="button" class="pmp-cr-option ${chosen?.uuid === d.uuid ? "selected" : ""}" data-action="pick" data-kind="${kind}" data-uuid="${d.uuid}">
        <span class="nm">${esc(d.name)} ${badge}</span><span class="chips">${chips.join("")}</span></button>`;
    }).join("");
    let detail = `<div class="pmp-cr-empty"><i class="fa-solid fa-hand-pointer"></i><p>${esc(T(`PMP.Creator.step.${kind}.pickHint`))}</p></div>`;
    if (chosen) {
      const steps = this.#choiceSteps(chosen);
      const post = this.#postSteps(chosen);
      const fake = this.#fakeActor();
      const extra = [];
      if (chosen.system.equipment) extra.push(`<p><b>${esc(T("PMP.Creator.originGear"))}:</b> ${esc(chosen.system.equipment)}</p>`);
      if (grantsOf(chosen)?.startingMoney) extra.push(`<p><b>${esc(T("PMP.Creator.fixedMoney"))}:</b> ₽${grantsOf(chosen).startingMoney}</p>`);
      const feats = (grantsOf(chosen)?.features ?? []).map(f => `<li><b>${esc(f.name)}</b> — ${esc(f.text)}</li>`).join("");
      detail = `<div class="pmp-cr-detail">
        <h3>${esc(chosen.name)} ${kind === "spec" && chosen.system.pokemonType ? typeChip(chosen.system.pokemonType) : ""}</h3>
        ${extra.join("")}
        <div class="pmp-cr-desc">${await this.#desc(chosen)}</div>
        ${feats ? `<h4><i class="fa-solid fa-bolt"></i> ${esc(T("PMP.Creator.grantedFeatures"))}</h4><ul class="pmp-cr-feats">${feats}</ul>` : ""}
        ${steps.length ? `<h4><i class="fa-solid fa-hand-pointer"></i> ${esc(T("PMP.Creator.choicesTitle"))}</h4>
          <form class="pmp-cr-choices pmp-wizard" data-kind="${kind}" autocomplete="off">${steps.map(({ step, i }) => stepHTML(step, i, fake)).join("")}</form>` : ""}
        ${post.length ? `<p class="pmp-cr-note"><i class="fa-solid fa-circle-info"></i> ${esc(T("PMP.Creator.postChoice"))}</p>` : ""}
        ${kind === "spec" ? `<p class="pmp-cr-note"><i class="fa-solid fa-circle-info"></i> ${esc(T("PMP.Creator.specRule"))}</p>` : ""}
      </div>`;
    }
    return `<div class="pmp-cr-picker"><div class="pmp-cr-options" data-scroll="opts-${kind}">${cards}</div><div class="pmp-cr-side" data-scroll="side-${kind}">${detail}</div></div>`;
  }

  /* ---- Atributos */
  #abilitiesBody() {
    const s = this.s;
    const { out: bonus, src } = this.#bonuses();
    const spent = pointsSpent(s.scores);
    const rows = ABILITIES.map(k => {
      const v = s.scores[k], total = v + bonus[k], mod = abilityMod(total);
      return `<div class="pmp-cr-ability">
        <div class="lbl"><b>${esc(abilityLabel(k))}</b> <small>${esc(abbr(k))}</small><span>${esc(T(`PMP.Creator.ability.${k}`))}</span></div>
        <div class="buy">
          <button type="button" data-action="lower" data-key="${k}" ${canLower(s.scores, k) ? "" : "disabled"}><i class="fa-solid fa-minus"></i></button>
          <b class="val">${v}</b>
          <button type="button" data-action="raise" data-key="${k}" ${canRaise(s.scores, k) ? "" : "disabled"}><i class="fa-solid fa-plus"></i></button>
          <small class="cost">${esc(T("PMP.Creator.cost", { n: POINT_BUY_COST[v] }))}</small>
        </div>
        <div class="bon" ${src[k].length ? `data-tooltip="${esc(src[k].join(", "))}"` : ""}>${bonus[k] ? signed(bonus[k]) : "—"}</div>
        <div class="tot"><b>${total}</b><span class="mod ${mod > 0 ? "up" : mod < 0 ? "down" : ""}">${signed(mod)}</span></div>
      </div>`;
    }).join("");
    const costTable = Object.entries(POINT_BUY_COST).map(([v, c]) => `<span><b>${v}</b>${c}</span>`).join("");
    return `<div class="pmp-cr-points">
        <div class="meter"><div style="width:${Math.min(100, (spent / POINT_BUY_TOTAL) * 100)}%"></div></div>
        <span>${esc(T("PMP.Creator.pointsUsed", { n: spent, total: POINT_BUY_TOTAL }))}</span>
        <button type="button" data-action="preset" data-tooltip="${esc(T("PMP.Creator.presetHint"))}"><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(T("PMP.Creator.preset"))}</button>
        <button type="button" data-action="resetScores"><i class="fa-solid fa-rotate-left"></i> ${esc(T("PMP.Creator.reset"))}</button>
      </div>
      <div class="pmp-cr-abilities">
        <div class="pmp-cr-ability head"><span>${esc(T("PMP.Creator.colAbility"))}</span><span>${esc(T("PMP.Creator.colBuy"))}</span><span>${esc(T("PMP.Creator.colBonus"))}</span><span>${esc(T("PMP.Creator.colTotal"))}</span></div>
        ${rows}
      </div>
      <div class="pmp-cr-card small"><h4><i class="fa-solid fa-coins"></i> ${esc(T("PMP.Creator.costTable"))}</h4><div class="pmp-cr-costs">${costTable}</div>
        <p class="hint">${esc(T("PMP.Creator.abilitiesRule"))}</p></div>`;
  }

  /* ---- Perícias */
  #skillsBody() {
    const { by, picks } = this.#grantedSkills();
    const opts = STARTING_SKILL_OPTIONS.map(k => [k, skillLabel(k)]).sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang));
    const cards = opts.map(([k, label]) => {
      const granted = by[k];
      const on = this.s.skills.includes(k);
      const ab = CONFIG.PMP.skills[k]?.ability;
      return `<button type="button" class="pmp-cr-skill ${on ? "selected" : ""} ${granted ? "granted" : ""}" data-action="skill" data-key="${k}" ${granted ? "disabled" : ""}>
        <span class="nm">${on || granted ? '<i class="fa-solid fa-circle-check"></i>' : '<i class="fa-regular fa-circle"></i>'} ${esc(label)} <small>${esc(abbr(ab))}</small></span>
        <span class="ds">${esc(T(`PMP.Creator.skill.${k}`))}</span>
        ${granted ? `<span class="by">${esc(T("PMP.Creator.grantedBy", { by: granted.join(", ") }))}</span>` : ""}
      </button>`;
    }).join("");
    const others = Object.keys(by).filter(k => !STARTING_SKILL_OPTIONS.includes(k));
    return `${picks.repeated ? `<p class="pmp-cr-note"><i class="fa-solid fa-circle-info"></i> ${esc(T("PMP.Creator.skillRepeated", { n: picks.repeated }))}</p>` : ""}
      ${others.length ? `<p class="pmp-cr-note"><i class="fa-solid fa-gift"></i> ${esc(T("PMP.Creator.skillOthers", { list: others.map(k => `${skillLabel(k)} (${by[k].join(", ")})`).join(" · ") }))}</p>` : ""}
      <div class="pmp-cr-skills">${cards}</div>`;
  }

  /* ---- Pokémon inicial */
  async #starterBody() {
    const s = this.s;
    const list = this.data.species;
    const cards = list.map(e => {
      const art = e.system?.art || e.img;
      return `<button type="button" class="pmp-cr-mon ${s.starter === e._id ? "selected" : ""}" data-action="starter" data-id="${e._id}" data-search="${esc(e.name.toLowerCase())} ${(e.system?.types ?? []).map(t => esc(typeLabel(t).toLowerCase())).join(" ")}">
        <img src="${esc(art)}" alt="" loading="lazy"><span class="nm">${esc(e.name)}</span>
        <span class="tp">${(e.system?.types ?? []).map(typeChip).join("")}</span><small>SR ${srText(e.system?.sr)}</small></button>`;
    }).join("");
    let detail = `<div class="pmp-cr-empty"><i class="fa-solid fa-paw"></i><p>${esc(T("PMP.Creator.step.starter.pickHint"))}</p></div>`;
    const entry = list.find(e => e._id === s.starter);
    if (entry) {
      const doc = await this.data.speciesPack.getDocument(entry._id);
      const sys = doc.system;
      const passives = sys.passives ?? [];
      if (!passives.includes(s.passive)) s.passive = passives[0] ?? "";
      const pdesc = [];
      for (const p of passives) {
        if (!this.cache.passive.has(p)) {
          const { findCompendiumItem } = await import("./wizards.mjs");
          const it = await findCompendiumItem("abilities", p.split(" + ")[0].trim());
          this.cache.passive.set(p, it ? await enrichHTML(it.system.description ?? "", { relativeTo: it }) : "");
        }
        pdesc.push(`<label class="pmp-cr-passive ${s.passive === p ? "selected" : ""}"><input type="radio" name="passive" data-field="passive" value="${esc(p)}" ${s.passive === p ? "checked" : ""}>
          <b>${esc(p)}</b><div class="pmp-cr-desc">${this.cache.passive.get(p)}</div></label>`);
      }
      const natures = [`<option value="random">${esc(T("PMP.Wizard.random"))}</option>`, ...NATURES.map(n =>
        `<option value="${n.key}" ${s.nature === n.key ? "selected" : ""}>${n.roll}. ${esc(n.name)} (+${esc(abbr(n.plus))} / −${esc(abbr(n.minus))})</option>`)].join("");
      detail = `<div class="pmp-cr-detail">
        <div class="pmp-cr-monhead"><img src="${esc(sys.art || doc.img)}" alt=""><div><h3>${esc(doc.name)}</h3><div class="tp">${(sys.types ?? []).map(typeChip).join("")}</div>
          <small>SR ${srText(sys.sr)} · ${esc(T("PMP.Creator.monStats", { hp: sys.hp, ac: sys.ac, speed: sys.speed?.text ?? "" }))}</small></div></div>
        <div class="pmp-cr-desc">${await enrichHTML(sys.description ?? "", { relativeTo: doc })}</div>
        <div class="form-group"><label>${esc(T("PMP.Creator.nickname"))}</label><input type="text" data-field="starterName" value="${esc(s.starterName)}" placeholder="${esc(doc.name)}"></div>
        <div class="form-group"><label>${esc(T("PMP.Pokemon.nature"))}</label><select data-field="nature">${natures}</select></div>
        <p class="hint">${esc(T("PMP.Creator.natureHint"))}</p>
        <h4><i class="fa-solid fa-dna"></i> ${esc(T("PMP.Creator.passive"))}</h4>
        <div class="pmp-cr-passives">${pdesc.join("") || `<p class="hint">—</p>`}</div>
      </div>`;
    }
    return `<div class="pmp-cr-picker wide">
      <div class="pmp-cr-monlist">
        <div class="pmp-cr-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" data-filter placeholder="${esc(T("PMP.Creator.search"))}"></div>
        <div class="pmp-cr-mons" data-scroll="mons">${cards || `<p class="hint">${esc(T("PMP.Creator.packMissing"))}</p>`}</div>
      </div>
      <div class="pmp-cr-side" data-scroll="side-starter">${detail}</div></div>`;
  }

  /* ---- Equipamento */
  async #gearBody() {
    const s = this.s;
    const origin = this.#doc("origin");
    const fixed = grantsOf(origin)?.startingMoney;
    const fixedList = STARTING_GEAR.map(g => `<li><i class="fa-solid fa-check"></i> ${g.quantity > 1 ? `${g.quantity}× ` : ""}${esc(g.name)}</li>`).join("")
      + `<li><i class="fa-solid fa-check"></i> ${esc(T("PMP.Creator.license"))}</li>`;
    const packs = [];
    for (const n of STARTING_PACKS) {
      const d = this.data.packs[n];
      packs.push(`<label class="pmp-cr-pack ${s.pack === n ? "selected" : ""}"><input type="radio" name="pack" data-field="pack" value="${esc(n)}" ${s.pack === n ? "checked" : ""}>
        ${d?.img ? `<img src="${esc(d.img)}" alt="">` : ""}<div><b>${esc(n)}</b><div class="pmp-cr-desc">${d ? await this.#desc(d) : ""}</div></div></label>`);
    }
    return `<div class="pmp-cr-split">
        <div class="pmp-cr-card"><h3><i class="fa-solid fa-box-open"></i> ${esc(T("PMP.Creator.gearFixed"))}</h3><ul class="pmp-cr-list">${fixedList}</ul>
          ${origin?.system.equipment ? `<p class="pmp-cr-note"><i class="fa-solid fa-route"></i> ${esc(T("PMP.Creator.gearOrigin", { origin: origin.name, gear: origin.system.equipment }))}</p>` : ""}
          <h3><i class="fa-solid fa-sack-dollar"></i> ${esc(T("PMP.Creator.money"))}</h3>
          ${fixed ? `<p>${esc(T("PMP.Creator.moneyFixed", { origin: origin.name, money: fixed }))}</p>`
            : `<label class="pmp-choice"><input type="checkbox" data-field="rollMoney" ${s.rollMoney ? "checked" : ""}> ${esc(T("PMP.Creator.moneyRoll"))}</label>
               <p class="hint">${esc(T("PMP.Creator.moneyHint"))}</p>`}
        </div>
        <div class="pmp-cr-card"><h3><i class="fa-solid fa-suitcase"></i> ${esc(T("PMP.Creator.packTitle"))}</h3><div class="pmp-cr-packs">${packs.join("")}</div></div>
      </div>`;
  }

  /* ---- Toques finais */
  #detailsBody() {
    const d = this.s.details;
    const region = this.#doc("region");
    if (!d.hometown && region) d.hometown = region.name;
    const input = (k, ph = "") => `<div class="form-group"><label>${esc(T(`PMP.Creator.detail.${k}`))}</label><input type="text" data-field="details.${k}" value="${esc(d[k])}" placeholder="${esc(ph)}"></div>`;
    const area = k => `<div class="form-group stacked"><label>${esc(T(`PMP.Creator.detail.${k}`))}</label><textarea data-field="details.${k}" rows="4" placeholder="${esc(T(`PMP.Creator.detail.${k}Hint`))}">${esc(d[k])}</textarea></div>`;
    return `<div class="pmp-cr-split">
        <div class="pmp-cr-card">${input("gender")}${input("age")}${input("height", "1,60 m")}${input("weight", "55 kg")}${input("hometown")}${input("goal", T("PMP.Creator.detail.goalHint"))}</div>
        <div class="pmp-cr-card">${area("appearance")}${area("biography")}</div>
      </div>
      <p class="pmp-cr-note"><i class="fa-solid fa-circle-info"></i> ${esc(T("PMP.Creator.detailsNote"))}</p>`;
  }

  /* ---- Resumo */
  #summaryBody() {
    const s = this.s;
    const tot = this.#totals();
    const mods = Object.fromEntries(ABILITIES.map(k => [k, abilityMod(tot[k])]));
    const prog = trainerProgression(1);
    const { by } = this.#grantedSkills();
    const skills = [...new Set([...Object.keys(by), ...s.skills])].map(skillLabel).sort((a, b) => a.localeCompare(b, game.i18n.lang));
    const starter = this.data.species.find(e => e._id === s.starter);
    const warn = [];
    for (const k of ITEM_STEPS) if (!this.#doc(k)) warn.push(T("PMP.Creator.missing", { what: T(`PMP.Creator.step.${k}.title`) }));
    if (!starter) warn.push(T("PMP.Creator.missing", { what: T("PMP.Creator.step.starter.title") }));
    const left = POINT_BUY_TOTAL - pointsSpent(s.scores);
    if (left) warn.push(T("PMP.Creator.pointsLeft", { n: left }));
    const choices = ITEM_STEPS.flatMap(k => (s.choices[k] ?? []).map(r => r.label).filter(Boolean));
    const stat = (label, value, icon) => `<div class="pmp-cr-stat"><i class="fa-solid ${icon}"></i><b>${value}</b><span>${esc(label)}</span></div>`;
    const nature = NATURES.find(n => n.key === s.nature);
    return `${warn.length ? `<div class="pmp-cr-note warn"><i class="fa-solid fa-triangle-exclamation"></i> ${warn.map(esc).join(" · ")}</div>` : ""}
      <div class="pmp-cr-summary-head">
        ${s.img ? `<img src="${esc(s.img)}" alt="">` : `<div class="noimg"><i class="fa-solid fa-user"></i></div>`}
        <div><h3>${esc(s.name || "—")}</h3><p>${[this.#doc("region")?.name, this.#doc("origin")?.name, this.#doc("spec")?.name].filter(Boolean).map(esc).join(" · ")}</p>
        ${s.player ? `<small><i class="fa-solid fa-user"></i> ${esc(game.users.get(s.player)?.name ?? "")}</small>` : ""}</div>
      </div>
      <div class="pmp-cr-stats">
        ${stat(T("PMP.Creator.hp"), trainerMaxHP(1, tot.con), "fa-heart")}
        ${stat(T("PMP.Creator.ac"), trainerAC(tot.dex), "fa-shield-halved")}
        ${stat(T("PMP.Creator.speed"), `${TRAINER_BASE_SPEED} m`, "fa-person-running")}
        ${stat(T("PMP.Creator.prof"), signed(prog.prof), "fa-graduation-cap")}
        ${stat(T("PMP.Creator.slots"), prog.slots, "fa-circle-dot")}
        ${stat(T("PMP.Creator.maxSR"), srText(prog.maxSR), "fa-paw")}
      </div>
      <div class="pmp-cr-attrs">${ABILITIES.map(k => `<div><small>${esc(abbr(k))}</small><b>${tot[k]}</b><span>${signed(mods[k])}</span></div>`).join("")}</div>
      <div class="pmp-cr-split">
        <div class="pmp-cr-card small"><h4><i class="fa-solid fa-list-check"></i> ${esc(T("PMP.Creator.step.skills.title"))}</h4><p>${skills.map(esc).join(", ") || "—"}</p>
          ${choices.length ? `<h4><i class="fa-solid fa-hand-pointer"></i> ${esc(T("PMP.Creator.choicesTitle"))}</h4><p>${choices.map(esc).join(" · ")}</p>` : ""}</div>
        <div class="pmp-cr-card small"><h4><i class="fa-solid fa-paw"></i> ${esc(T("PMP.Creator.step.starter.title"))}</h4>
          <p>${starter ? `${esc(s.starterName || starter.name)}${s.starterName ? ` (${esc(starter.name)})` : ""} · ${esc(nature?.name ?? T("PMP.Wizard.random"))}${s.passive ? ` · ${esc(s.passive)}` : ""}` : "—"}</p>
          <h4><i class="fa-solid fa-suitcase"></i> ${esc(T("PMP.Creator.step.gear.title"))}</h4><p>${esc(s.pack)}, ${STARTING_GEAR.map(g => `${g.quantity > 1 ? `${g.quantity}× ` : ""}${g.name}`).map(esc).join(", ")}, ${esc(T("PMP.Creator.license"))}</p></div>
      </div>
      <p class="pmp-cr-note"><i class="fa-solid fa-circle-info"></i> ${esc(T("PMP.Creator.summaryNote"))}</p>`;
  }

  /* ------------------------------------------------------------ Eventos */

  _preRender(context, options) {
    for (const el of this.element?.querySelectorAll?.("[data-scroll]") ?? []) this.scroll[`${this.s.step}:${el.dataset.scroll}`] = el.scrollTop;
    return super._preRender?.(context, options);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    for (const el of root.querySelectorAll("[data-scroll]")) {
      const v = this.scroll[`${this.s.step}:${el.dataset.scroll}`];
      if (v) el.scrollTop = v;
    }
    // Campos ligados ao estado.
    for (const el of root.querySelectorAll("[data-field]")) {
      const ev = el.type === "radio" || el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(ev, () => {
        const val = el.type === "checkbox" ? el.checked : el.value;
        foundry.utils.setProperty(this.s, el.dataset.field, val);
        if (el.type === "radio" || el.tagName === "SELECT") {
          if (["passive", "pack"].includes(el.dataset.field)) this.render();
        }
      });
    }
    // Filtro dos Pokémon (sem redesenhar).
    const filter = root.querySelector("[data-filter]");
    if (filter) {
      filter.value = this.filterText ?? "";
      const apply = () => {
        const q = filter.value.trim().toLowerCase();
        this.filterText = filter.value;
        for (const b of root.querySelectorAll(".pmp-cr-mon")) b.hidden = !!q && !b.dataset.search.includes(q);
      };
      filter.addEventListener("input", apply);
      apply();
    }
    // Escolhas do item: guardar o que foi marcado para voltar igual.
    const form = root.querySelector(".pmp-cr-choices");
    if (form) {
      const kind = form.dataset.kind;
      const saved = this.s.choiceRaw[kind];
      if (saved) for (const r of saved) {
        const el = r.type === "radio" ? form.querySelector(`input[name="${CSS.escape(r.name)}"][value="${CSS.escape(r.value)}"]`) : form.elements[r.name];
        if (!el) continue;
        if (r.type === "radio" || r.type === "checkbox") el.checked = r.checked;
        else el.value = r.value;
      }
      const store = () => {
        this.s.choiceRaw[kind] = [...form.querySelectorAll("input, select")].map(el => ({ name: el.name, type: el.type, value: el.value, checked: el.checked }))
          .filter(r => r.type !== "radio" || r.checked);
        this.#readChoices(kind, { quiet: true });
      };
      form.addEventListener("change", store);
      if (!saved) store();
    }
  }

  /** Lê as escolhas do item da tela. Devolve false (e avisa) se faltar algo. */
  #readChoices(kind, { quiet = false } = {}) {
    const doc = this.#doc(kind);
    const form = this.element?.querySelector(`.pmp-cr-choices[data-kind="${kind}"]`);
    if (!doc || !form) { if (doc && !this.#choiceSteps(doc).length) this.s.choices[kind] = []; return true; }
    const fake = this.#fakeActor();
    const read = this.#choiceSteps(doc).map(({ step, i }) => readStep(step, i, form, fake));
    const err = read.find(r => r.error);
    if (err) { if (!quiet) ui.notifications.warn(err.error); return false; }
    this.s.choices[kind] = read.map(r => r.result).filter(Boolean);
    return true;
  }

  async #validate() {
    const s = this.s;
    const id = this.stepId;
    if (id === "intro" && !s.name.trim()) { ui.notifications.warn(T("PMP.Creator.needName")); return false; }
    if (ITEM_STEPS.includes(id)) {
      if (!this.#doc(id)) return DialogV2.confirm({ window: { title: T("PMP.Creator.title") }, content: `<p>${esc(T("PMP.Creator.skipConfirm", { what: T(`PMP.Creator.step.${id}.title`) }))}</p>`, rejectClose: false });
      return this.#readChoices(id);
    }
    if (id === "abilities") {
      const left = POINT_BUY_TOTAL - pointsSpent(s.scores);
      if (left > 0) return DialogV2.confirm({ window: { title: T("PMP.Creator.title") }, content: `<p>${esc(T("PMP.Creator.pointsConfirm", { n: left }))}</p>`, rejectClose: false });
    }
    if (id === "skills") {
      const { by, picks } = this.#grantedSkills();
      s.skills = s.skills.filter(k => !by[k]);
      if (s.skills.length !== picks.count) { ui.notifications.warn(T("PMP.Creator.skillsNeed", { n: picks.count })); return false; }
    }
    if (id === "starter" && !s.starter) return DialogV2.confirm({ window: { title: T("PMP.Creator.title") }, content: `<p>${esc(T("PMP.Creator.skipConfirm", { what: T("PMP.Creator.step.starter.title") }))}</p>`, rejectClose: false });
    return true;
  }

  static async #onNext() {
    if (!(await this.#validate())) return;
    this.s.step = Math.min(STEPS.length - 1, this.s.step + 1);
    this.s.reached = Math.max(this.s.reached, this.s.step);
    this.render();
  }
  static #onBack() {
    if (ITEM_STEPS.includes(this.stepId)) this.#readChoices(this.stepId, { quiet: true });
    this.s.step = Math.max(0, this.s.step - 1);
    this.render();
  }
  static async #onGoto(event, target) {
    const to = Number(target.dataset.step);
    if (to === this.s.step || to > this.s.reached) return;
    if (to > this.s.step && !(await this.#validate())) return;
    if (ITEM_STEPS.includes(this.stepId)) this.#readChoices(this.stepId, { quiet: true });
    this.s.step = to;
    this.render();
  }
  static #onPick(event, target) {
    const kind = target.dataset.kind;
    if (this.s[kind] === target.dataset.uuid) return;
    this.s[kind] = target.dataset.uuid;
    this.s.choices[kind] = [];
    delete this.s.choiceRaw[kind];
    // Mudou a origem das perícias: some com escolhas que agora são concedidas.
    this.render();
  }
  static #onRaise(event, target) {
    const k = target.dataset.key;
    if (canRaise(this.s.scores, k)) { this.s.scores[k]++; this.render(); }
  }
  static #onLower(event, target) {
    const k = target.dataset.key;
    if (canLower(this.s.scores, k)) { this.s.scores[k]--; this.render(); }
  }
  static #onResetScores() { for (const k of ABILITIES) this.s.scores[k] = 8; this.render(); }
  /** Distribuição padrão (15, 14, 13, 12, 10, 8) nos atributos que a Região/Especialização favorecem. */
  static #onPreset() {
    const { out } = this.#bonuses();
    const order = [...ABILITIES].sort((a, b) => out[b] - out[a]);
    const vals = [15, 14, 13, 12, 10, 8];
    order.forEach((k, i) => { this.s.scores[k] = vals[i]; });
    this.render();
  }
  static #onSkill(event, target) {
    const k = target.dataset.key;
    const list = this.s.skills;
    const { picks } = this.#grantedSkills();
    if (list.includes(k)) list.splice(list.indexOf(k), 1);
    else if (list.length < picks.count) list.push(k);
    else ui.notifications.info(T("PMP.Creator.skillsFull", { n: picks.count }));
    this.render();
  }
  static #onStarter(event, target) {
    if (this.s.starter !== target.dataset.id) { this.s.starter = target.dataset.id; this.s.passive = ""; }
    this.render();
  }
  static #onBrowseImg() {
    const FP = foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
    new FP({ type: "image", current: this.s.img, callback: path => { this.s.img = path; this.render(); } }).render(true);
  }

  /* ------------------------------------------------------------ Criar */

  static async #onCreate(event, target) {
    target.disabled = true;
    try {
      const actor = await this.#apply();
      if (!actor) return;
      await this.close();
      actor.sheet.render(true);
    } catch (err) {
      console.error(err);
      ui.notifications.error(T("PMP.Creator.error"));
    } finally {
      target.disabled = false;
    }
  }

  async #apply() {
    const s = this.s;
    const OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
    const name = s.name.trim() || T("TYPES.Actor.trainer");
    const system = {
      abilities: Object.fromEntries(ABILITIES.map(k => [k, { value: s.scores[k] }])),
      skills: Object.fromEntries(s.skills.map(k => [k, { value: 1 }])),
      details: { ...s.details }
    };
    for (const k of ["appearance", "biography"]) {
      const txt = String(s.details[k] ?? "").trim();
      system.details[k] = txt ? txt.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("") : "";
    }
    const img = s.img || undefined;
    let actor = this.actor;
    if (actor) {
      const update = { name, system, "prototypeToken.name": name, [`flags.${SYSTEM_ID}.creatorDone`]: true };
      if (img) Object.assign(update, { img, "prototypeToken.texture.src": img });
      if (s.player) update[`ownership.${s.player}`] = OWNER;
      await actor.update(update);
    } else {
      const ownership = { default: 0, [game.user.id]: OWNER };
      if (s.player) ownership[s.player] = OWNER;
      actor = await Actor.implementation.create({
        name, type: "trainer", img, system, ownership,
        prototypeToken: { actorLink: true, name, ...(img ? { texture: { src: img } } : {}) },
        flags: { [SYSTEM_ID]: { createdBy: game.user.id, creatorDone: true } }
      });
      if (!actor) return null;
    }

    // Região, Origem e Especialização, com as escolhas já feitas (a Região primeiro: a Origem pode depender dela).
    for (const kind of ITEM_STEPS) {
      const doc = this.#doc(kind);
      if (!doc) continue;
      const data = game.items?.fromCompendium ? game.items.fromCompendium(doc) : doc.toObject();
      const labels = [];
      for (const r of s.choices[kind] ?? []) { mergeIntoItem(data, r); if (r.label) labels.push(r.label); }
      if (labels.length) foundry.utils.setProperty(data, "system.benefits.choices", labels.join(" · "));
      const g = data.flags?.[SYSTEM_ID]?.grants;
      if (g?.choose) g.choose = g.choose.filter(step => POST_TYPES.has(step.type));
      await addTrainerItems(actor, [data], { confirm: false });
    }

    // Equipamento inicial.
    const { findCompendiumItem, generatePokemon } = await import("./wizards.mjs");
    const gear = [];
    for (const g of [...STARTING_GEAR, { name: s.pack, quantity: 1 }]) {
      const it = await findCompendiumItem("items", g.name);
      if (!it) continue;
      const data = game.items?.fromCompendium ? game.items.fromCompendium(it) : it.toObject();
      foundry.utils.setProperty(data, "system.quantity", g.quantity);
      gear.push(data);
    }
    gear.push({ name: T("PMP.Creator.license"), type: "gear", img: "icons/sundries/documents/document-sealed-signatures-red.webp",
      system: { category: "misc", quantity: 1, description: `<p>${esc(T("PMP.Creator.licenseText"))}</p>` } });
    await actor.createEmbeddedDocuments("Item", gear);

    // Dinheiro.
    const origin = this.#doc("origin");
    const fixed = grantsOf(origin)?.startingMoney;
    let moneyLine = "";
    if (fixed) {
      await actor.update({ "system.currency.pokedollars": startingMoney(0, fixed) });
      moneyLine = T("PMP.Creator.moneyFixedLine", { money: fixed });
    } else if (s.rollMoney) {
      const r = await new Roll("4d4").evaluate();
      const money = startingMoney(r.total);
      await actor.update({ "system.currency.pokedollars": money });
      await r.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor }), flavor: T("PMP.Wizard.moneyRolled", { money }) });
      moneyLine = T("PMP.Wizard.moneyRolled", { money });
    }

    // Pokémon inicial.
    let starterLine = "";
    if (s.starter && this.data.speciesPack) {
      const species = await this.data.speciesPack.getDocument(s.starter);
      const mon = await generatePokemon({ species, level: 1, trainer: actor, silent: true, nature: s.nature, passive: s.passive, name: s.starterName.trim() || null });
      if (mon) {
        await mon.update({ ownership: actor.ownership, "system.details.loyalty": 1, [`flags.${SYSTEM_ID}.starter`]: true });
        const nat = NATURES.find(n => n.key === mon.system.details.nature);
        starterLine = T("PMP.Creator.starterLine", { name: mon.name, nature: nat?.name ?? "" });
      }
    }

    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor }),
      content: `<div class="pmp-chat-card"><div class="pmp-card-description"><p><i class="fa-solid fa-user-plus"></i> ${T("PMP.Creator.chat", { name: esc(actor.name) })}</p>
        <p>${[this.#doc("region")?.name, origin?.name, this.#doc("spec")?.name].filter(Boolean).map(esc).join(" · ")}</p>
        ${starterLine ? `<p>${esc(starterLine)}</p>` : ""}${moneyLine ? `<p>${esc(moneyLine)}</p>` : ""}</div></div>`
    });
    return actor;
  }
}

/** Ficha nova e vazia de Treinador: abre o assistente para quem a criou (configuração creationWizard). */
export function registerTrainerCreator() {
  Hooks.on("createActor", (actor, options, userId) => {
    if (userId !== game.user.id || actor.type !== "trainer") return;
    if (actor.getFlag(SYSTEM_ID, "creatorDone") || actor.items.size) return;
    let on = true;
    try { on = game.settings.get(SYSTEM_ID, "creationWizard"); } catch { /* sem configuração */ }
    if (on) setTimeout(() => openTrainerCreator(actor), 250);
  });
}
