/**
 * Itens do Treinador: adicionar a partir dos compêndios com as regras do livro.
 * - Região, Origem e Classe são únicas (substituir pede confirmação).
 * - Especialização repetida sobe o rank (até 3) em vez de duplicar.
 * - Talentos e Habilidades repetidos são ignorados.
 * - A Classe concede sozinha as Habilidades de Classe do nível atual (e as próximas ao subir).
 */
import { SYSTEM_ID } from "../config.mjs";
import { enrichHTML } from "./compat.mjs";
import { resolveGrants, grantedFeatureData } from "./grants.mjs";
import { prePokemonFeat, onPokemonFeatCreated } from "./pokemon-feats.mjs";
import { onFeatureCreated } from "./class-actions.mjs";
import { featAllowed } from "../rules/trainer-classes.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");

/** Compêndios oferecidos pelo botão "+" de cada tipo. */
export const PICKER_PACKS = Object.freeze({
  region: "regions",
  origin: "origins",
  trainerClass: "classes",
  specialization: "specializations",
  feat: "feats",
  feature: "class-features"
});

/** Tipos que o Treinador só pode ter um. */
export const UNIQUE_TYPES = Object.freeze(["region", "origin", "trainerClass"]);
const MAX_SPEC_RANK = 3;
/** Compêndio e marca das Habilidades gerais concedidas pelo nível. */
const GENERAL_PACK = "trainer-features";
const GENERAL = "general";

const isTrainer = actor => actor?.type === "trainer" || actor?.type === "npc";
const flag = (item, key) => item?.flags?.[SYSTEM_ID]?.[key];
/** Chave para reconhecer o "mesmo" item: identificador, senão nome. */
const sameKey = i => (i.system?.identifier || i.name || "").toLowerCase();

/** Dados de criação a partir de um documento (do compêndio ou não). */
function creationData(doc) {
  if (doc.pack && game.items?.fromCompendium) return game.items.fromCompendium(doc);
  const data = doc.toObject();
  delete data._id;
  return data;
}

/* -------------------------------------------- */
/*  Adicionar                                   */
/* -------------------------------------------- */

/**
 * Adiciona itens a um Treinador aplicando as regras acima.
 * @param {Actor} actor
 * @param {Array<Item|object>} sources documentos ou dados de item
 * @param {object} [options]
 * @param {boolean} [options.confirm=true] perguntar antes de substituir Região/Origem/Classe
 * @returns {Promise<Item[]>} itens criados
 */
export async function addTrainerItems(actor, sources, { confirm = true } = {}) {
  if (!actor) return [];
  const created = [];
  for (const source of sources) {
    const data = source instanceof foundry.abstract.Document ? creationData(source) : foundry.utils.deepClone(source);
    if (!data?.type) continue;
    const result = await addOne(actor, data, { confirm });
    if (result) created.push(result);
  }
  return created;
}

async function addOne(actor, data, { confirm }) {
  const trainer = isTrainer(actor);
  const key = sameKey(data);

  if (trainer && UNIQUE_TYPES.includes(data.type)) {
    const existing = actor.items.filter(i => i.type === data.type);
    if (existing.some(i => sameKey(i) === key)) {
      ui.notifications.info(T("PMP.Pick.alreadyHas", { name: data.name }));
      return null;
    }
    if (existing.length) {
      const typeLabel = T(CONFIG.Item.typeLabels[data.type]);
      const ok = !confirm || await foundry.applications.api.DialogV2.confirm({
        window: { title: T("PMP.Pick.replaceTitle", { type: typeLabel }) },
        content: `<p>${T("PMP.Pick.replaceConfirm", { old: esc(existing.map(i => i.name).join(", ")), name: esc(data.name) })}</p>`,
        rejectClose: false
      });
      if (!ok) return null;
      await actor.deleteEmbeddedDocuments("Item", existing.map(i => i.id));
    }
  }

  if (trainer && data.type === "specialization") {
    const same = actor.items.find(i => i.type === "specialization" && sameKey(i) === key);
    if (same) {
      if (same.system.rank >= MAX_SPEC_RANK) {
        ui.notifications.warn(T("PMP.Pick.specMax", { name: same.name }));
        return null;
      }
      await same.update({ "system.rank": same.system.rank + 1 });
      ui.notifications.info(T("PMP.Pick.specRank", { name: same.name, rank: same.system.rank }));
      return null;
    }
  }

  if (["feat", "feature", "pokemonAbility"].includes(data.type)
    && actor.items.some(i => i.type === data.type && sameKey(i) === key)) {
    ui.notifications.info(T("PMP.Pick.alreadyHas", { name: data.name }));
    return null;
  }

  if (data.type === "feat" && !data.system?.levelTaken) {
    foundry.utils.setProperty(data, "system.levelTaken", actor.system.details?.level ?? 0);
  }

  // Escolhas do item (atributo, perícias, ambiente…) gravadas nele antes de criar.
  let post = [];
  if (trainer || data.type === "feat") {
    const resolved = await resolveGrants(actor, data);
    if (!resolved) return null;
    post = resolved.post;
  }
  // Talentos de Pokémon: pré-requisito e Move dos Exploradores.
  if (data.type === "feat" && !(await prePokemonFeat(actor, data))) return null;

  const [item] = await actor.createEmbeddedDocuments("Item", [data]);
  if (!item) return null;
  await afterCreate(actor, item, post);
  if (item.type === "trainerClass") await syncClassFeatures(actor);
  return item;
}

/** Habilidades com usos concedidas pelo item e seletores pendentes (Talento, Especialização). */
async function afterCreate(actor, item, post = []) {
  const features = grantedFeatureData(item);
  if (features.length) await actor.createEmbeddedDocuments("Item", features);
  // Efeitos ao ganhar a Habilidade (Comandante, Pesquisador, Muitas Faces, Corpo).
  await onFeatureCreated(actor, item);
  await onPokemonFeatCreated(actor, item);
  for (const step of post) {
    const type = step.type === "feat" ? "feat" : "specialization";
    ui.notifications.info(T(`PMP.Grants.post.${type}`, { name: item.name }));
    const uuid = await pickCompendiumItem(type, actor);
    if (!uuid || uuid === "blank") continue;
    const doc = await fromUuid(uuid);
    if (doc) await addTrainerItems(actor, [doc]);
  }
}

/* -------------------------------------------- */
/*  Habilidades de Classe                       */
/* -------------------------------------------- */

/**
 * Deixa as Habilidades de Classe e as gerais de Treinador de acordo com o nível: cria as que faltam (nível ≤ atual)
 * e remove as concedidas automaticamente que ficaram acima do nível.
 * Habilidades adicionadas à mão nunca são removidas.
 * @returns {Promise<{added: Item[], removed: string[]}>}
 */
export function syncClassFeatures(actor, options = {}) {
  // Uma sincronização por vez por ator (apagar e adicionar Classe disparam juntas).
  const previous = _syncQueue.get(actor) ?? Promise.resolve();
  const next = previous.catch(() => null).then(() => _syncClassFeatures(actor, options));
  _syncQueue.set(actor, next);
  return next;
}
const _syncQueue = new WeakMap();

async function _syncClassFeatures(actor, { chat = true } = {}) {
  const result = { added: [], removed: [] };
  if (!isTrainer(actor)) return result;
  // Desligado: não cria nada pelo nível, mas ainda limpa o que pertencia a itens removidos.
  const levelGrants = game.settings.get(SYSTEM_ID, "autoClassFeatures");
  const level = actor.system.details.level;
  const owned = actor.items.filter(i => i.type === "feature");
  const ownedKeys = new Set(owned.map(i => `${(i.system.origin || "").toLowerCase()}|${i.name.toLowerCase()}`));

  const toCreate = [];
  for (const cls of levelGrants ? actor.items.filter(i => i.type === "trainerClass") : []) {
    for (const f of flag(cls, "features") ?? []) {
      if (f.level > level) continue;
      if (ownedKeys.has(`${cls.name.toLowerCase()}|${f.name.toLowerCase()}`)) continue;
      const doc = f.uuid ? await fromUuid(f.uuid) : null;
      if (!doc) continue;
      const data = creationData(doc);
      foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.grantedBy`, cls.id);
      foundry.utils.setProperty(data, "system.origin", data.system?.origin || cls.name);
      toCreate.push(data);
    }
  }

  // Habilidades gerais de Treinador (Rastreador Pokémon, Aura de Treinador…).
  const generalPack = game.packs?.get(`${SYSTEM_ID}.${GENERAL_PACK}`);
  if (generalPack && levelGrants) {
    const ownedNames = new Set(owned.map(i => i.name.toLowerCase()));
    const index = await generalPack.getIndex({ fields: ["system.levelRequirement"] });
    for (const e of [...index].sort((a, b) => (a.system?.levelRequirement ?? 0) - (b.system?.levelRequirement ?? 0))) {
      if ((e.system?.levelRequirement ?? 0) > level || ownedNames.has(e.name.toLowerCase())) continue;
      const doc = await generalPack.getDocument(e._id);
      if (!doc) continue;
      const data = creationData(doc);
      foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.grantedBy`, GENERAL);
      toCreate.push(data);
    }
  }

  const classIds = new Set(actor.items.filter(i => i.type === "trainerClass").map(i => i.id));
  // Concedidas: somem se o item de origem saiu; as de Classe e gerais também pelo nível.
  const stale = owned.filter(i => {
    const by = flag(i, "grantedBy");
    if (!by) return false;
    if (by === GENERAL) return levelGrants && (i.system.levelRequirement || 0) > level;
    const parent = actor.items.get(by);
    if (!parent) return true;
    return levelGrants && classIds.has(by) && (i.system.levelRequirement || 0) > level;
  });

  if (stale.length) {
    result.removed = stale.map(i => i.name);
    await actor.deleteEmbeddedDocuments("Item", stale.map(i => i.id));
  }
  if (toCreate.length) {
    const posts = [];
    for (const data of toCreate) {
      const resolved = await resolveGrants(actor, data);
      posts.push(resolved?.post ?? []);
    }
    result.added = await actor.createEmbeddedDocuments("Item", toCreate);
    for (const [i, item] of result.added.entries()) await afterCreate(actor, item, posts[i]);
  }

  if (chat && result.added.length) {
    const links = result.added.map(i => `<li>@UUID[${i.uuid}]{${esc(i.name)}}</li>`).join("");
    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor }),
      content: `<div class="pmp-chat-card"><p>${T("PMP.Pick.featuresGained", { name: esc(actor.name) })}</p><ul>${links}</ul></div>`,
      whisper: game.users.filter(u => actor.testUserPermission(u, "OWNER")).map(u => u.id)
    });
  }
  return result;
}

/* -------------------------------------------- */
/*  Janela de escolha                           */
/* -------------------------------------------- */

const INDEX_FIELDS = [
  "system.description", "system.target", "system.prerequisites", "system.pokemonType",
  "system.levelRequirement", "system.origin", "system.identifier"
];

/**
 * Abre a lista do compêndio do tipo, com busca e a descrição ao lado.
 * @returns {Promise<string|null>} UUID escolhido, "blank" para criar em branco, ou null
 */
export async function pickCompendiumItem(type, actor = null) {
  const pack = game.packs.get(`${SYSTEM_ID}.${PICKER_PACKS[type]}`);
  if (!pack) return "blank";
  const index = await pack.getIndex({ fields: INDEX_FIELDS });
  let entries = [...index];
  if (type === "feat" && actor) entries = entries.filter(e => featAllowed(e.system?.target, actor.type));
  const owned = new Set((actor?.items ?? []).filter(i => i.type === type).map(sameKey));
  const uuidOf = e => e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`;
  const byUuid = new Map(entries.map(e => [uuidOf(e), e]));

  const option = e => {
    const lvl = e.system?.levelRequirement ? ` (${e.system.levelRequirement}º)`
      : type === "feat" ? ` — ${T(`PMP.Feat.short.${e.system?.target || "both"}`)}` : "";
    const has = owned.has(sameKey({ name: e.name, system: e.system })) ? ` ✓` : "";
    return `<option value="${uuidOf(e)}">${esc(e.name)}${lvl}${has}</option>`;
  };
  let list;
  if (type === "feature") {
    const groups = Map.groupBy
      ? Map.groupBy(entries, e => e.system?.origin || "—")
      : entries.reduce((m, e) => m.set(e.system?.origin || "—", [...(m.get(e.system?.origin || "—") ?? []), e]), new Map());
    list = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([g, es]) => `<optgroup label="${esc(g)}">${es.sort((a, b) => (a.system?.levelRequirement ?? 0) - (b.system?.levelRequirement ?? 0)).map(option).join("")}</optgroup>`)
      .join("");
  } else {
    list = entries.sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang)).map(option).join("");
  }

  const typeLabel = T(CONFIG.Item.typeLabels[type]);
  const content = `<div class="pmp-picker">
    <div class="pmp-picker-list">
      <input type="search" name="search" placeholder="${T("PMP.Pick.search")}" autocomplete="off">
      <select name="choice" size="16">${list}</select>
      <p class="hint">${T("PMP.Pick.ownedMark")}</p>
    </div>
    <div class="pmp-picker-preview"><p class="hint">${T("PMP.Pick.selectHint")}</p></div>
  </div>`;

  const render = (event, dialog) => {
    const root = dialog?.element ?? dialog?.[0] ?? dialog;
    const select = root?.querySelector?.("select[name=choice]");
    const search = root?.querySelector?.("input[name=search]");
    const preview = root?.querySelector?.(".pmp-picker-preview");
    if (!select || !preview) return;
    const show = async () => {
      const e = byUuid.get(select.value);
      if (!e) return;
      const meta = [];
      if (e.system?.origin) meta.push(esc(e.system.origin));
      if (e.system?.levelRequirement) meta.push(T("PMP.Pick.level", { level: e.system.levelRequirement }));
      if (e.system?.pokemonType) meta.push(T(CONFIG.PMP.types[e.system.pokemonType]?.label ?? e.system.pokemonType));
      if (e.system?.prerequisites) meta.push(`${T("PMP.Feat.prerequisites")}: ${esc(e.system.prerequisites)}`);
      const html = await enrichHTML(e.system?.description ?? "", { relativeTo: actor ?? undefined });
      preview.innerHTML = `<h3>${esc(e.name)}</h3>${meta.length ? `<p class="pmp-picker-meta">${meta.join(" · ")}</p>` : ""}<div class="pmp-picker-text">${html}</div>`;
    };
    select.addEventListener("change", show);
    select.addEventListener("dblclick", () => root.querySelector("button[data-action=add]")?.click());
    search?.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      for (const opt of select.querySelectorAll("option")) opt.hidden = !!q && !opt.textContent.toLowerCase().includes(q);
      for (const grp of select.querySelectorAll("optgroup")) {
        grp.hidden = !!q && ![...grp.querySelectorAll("option")].some(o => !o.hidden) && !grp.label.toLowerCase().includes(q);
        if (q && grp.label.toLowerCase().includes(q)) grp.querySelectorAll("option").forEach(o => { o.hidden = false; });
      }
    });
    search?.focus();
  };

  return foundry.applications.api.DialogV2.wait({
    window: { title: T("PMP.Pick.title", { type: typeLabel }) },
    position: { width: 760, height: 560 },
    classes: ["pmp", "pmp-picker-dialog"],
    content,
    rejectClose: false,
    render,
    buttons: [
      {
        action: "add", label: T("PMP.Pick.add"), icon: "fa-solid fa-plus", default: true,
        callback: (event, button) => button.form.elements.choice.value || null
      },
      { action: "blank", label: T("PMP.Pick.blank"), icon: "fa-solid fa-file", callback: () => "blank" },
      { action: "cancel", label: T("Cancel"), icon: "fa-solid fa-xmark", callback: () => null }
    ]
  });
}

/* -------------------------------------------- */
/*  Resumo na ficha                             */
/* -------------------------------------------- */

/** Descrições enriquecidas dos itens abertos na ficha (por id). */
export async function enrichSummaries(actor, ids) {
  const out = {};
  for (const id of ids) {
    const item = actor.items.get(id);
    if (!item) continue;
    out[id] = await enrichHTML(item.system.description ?? "", {
      secrets: actor.isOwner, rollData: actor.getRollData(), relativeTo: item
    }) || `<p class="hint">${T("PMP.Pick.noDescription")}</p>`;
  }
  return out;
}
