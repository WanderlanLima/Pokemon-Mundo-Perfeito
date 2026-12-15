/**
 * Loja do inventário: todos os itens do compêndio "Itens", filtráveis por categoria e por nome.
 * Escolhe-se o item e a quantidade; ele entra no inventário (somando à pilha que já existir) e, se
 * "Descontar do dinheiro" estiver marcado, o preço de tabela × quantidade sai dos Pokédólares.
 */
import { SYSTEM_ID } from "../config.mjs";
import { enrichHTML } from "./compat.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const money = n => `₽${Number(n || 0).toLocaleString(game.i18n.lang)}`;
const FIELDS = ["img", "system.category", "system.price", "system.identifier", "system.description"];

/** Mesmo item (pelo identificador do compêndio; sem ele, pelo nome). */
const sameGear = (item, entry) => item.type === "gear"
  && ((entry.system?.identifier && item.system.identifier === entry.system.identifier) || item.name === entry.name);

/**
 * Abre a loja.
 * @param {Actor} actor Treinador
 * @param {object} o {category: categoria já filtrada}
 * @returns {Promise<"blank"|Item|null>} "blank" = criar item em branco (fluxo antigo)
 */
export async function openItemShop(actor, { category = "" } = {}) {
  const pack = game.packs.get(`${SYSTEM_ID}.items`);
  if (!pack) return "blank";
  const index = [...await pack.getIndex({ fields: FIELDS })]
    .filter(e => e.type === "gear")
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
  const uuidOf = e => e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`;
  const byUuid = new Map(index.map(e => [uuidOf(e), e]));
  const cats = Object.entries(CONFIG.PMP.gearCategories)
    .map(([key, label]) => ({ key, label: T(label), n: index.filter(e => e.system?.category === key).length }))
    .filter(c => c.n);
  if (category && !cats.some(c => c.key === category)) category = "";

  const chip = (key, label, n) => `<button type="button" class="chip ${key === category ? "on" : ""}" data-cat="${esc(key)}">${esc(label)} <small>${n}</small></button>`;
  const card = e => `<button type="button" class="pmp-shop-item" data-uuid="${esc(uuidOf(e))}" data-cat="${esc(e.system?.category ?? "")}" data-name="${esc(e.name.toLowerCase())}">
      <img src="${esc(e.img)}" alt="" loading="lazy"><span class="nm">${esc(e.name)}</span><span class="pr">${e.system?.price ? money(e.system.price) : T("PMP.Shop.free")}</span>
    </button>`;
  const content = `<div class="pmp-shop">
    <div class="pmp-shop-left">
      <div class="pmp-shop-chips">${chip("", T("PMP.Shop.all"), index.length)}${cats.map(c => chip(c.key, c.label, c.n)).join("")}</div>
      <input type="search" name="search" placeholder="${esc(T("PMP.Pick.search"))}" autocomplete="off">
      <div class="pmp-shop-grid">${index.map(card).join("")}</div>
    </div>
    <div class="pmp-shop-right">
      <p class="hint">${esc(T("PMP.Shop.pickHint"))}</p>
    </div>
    <input type="hidden" name="choice" value="">
  </div>`;

  let state = { uuid: "", qty: 1, pay: true };
  const render = (event, dialog) => {
    const root = dialog?.element ?? dialog;
    const grid = root.querySelector(".pmp-shop-grid");
    const search = root.querySelector("input[name=search]");
    const right = root.querySelector(".pmp-shop-right");
    const hidden = root.querySelector("input[name=choice]");
    const addBtn = root.querySelector("button[data-action=add]");
    if (addBtn) addBtn.disabled = true;

    const filter = () => {
      const q = search.value.trim().toLowerCase();
      for (const b of grid.children) b.hidden = (!!category && b.dataset.cat !== category) || (!!q && !b.dataset.name.includes(q));
    };
    root.querySelectorAll(".chip").forEach(c => c.addEventListener("click", () => {
      category = c.dataset.cat;
      root.querySelectorAll(".chip").forEach(x => x.classList.toggle("on", x === c));
      filter();
    }));
    search.addEventListener("input", filter);

    const summary = () => {
      const e = byUuid.get(state.uuid);
      if (!e) return;
      const price = Number(e.system?.price ?? 0);
      const total = price * state.qty;
      const have = Number(actor.system.currency?.pokedollars ?? 0);
      const short = state.pay && total > have;
      right.querySelector(".total b").textContent = money(total);
      right.querySelector(".after").textContent = state.pay && price
        ? T(short ? "PMP.Shop.notEnough" : "PMP.Shop.after", { money: money(have - total), have: money(have) }) : "";
      right.querySelector(".after").classList.toggle("bad", short);
      if (addBtn) addBtn.disabled = short;
      hidden.value = JSON.stringify(state);
    };
    const show = async uuid => {
      const e = byUuid.get(uuid);
      if (!e) return;
      state = { uuid, qty: 1, pay: state.pay };
      grid.querySelectorAll(".on").forEach(b => b.classList.remove("on"));
      grid.querySelector(`[data-uuid="${CSS.escape(uuid)}"]`)?.classList.add("on");
      const owned = actor.items.find(i => sameGear(i, e));
      const desc = await enrichHTML(e.system?.description ?? "", { relativeTo: actor });
      const price = Number(e.system?.price ?? 0);
      right.innerHTML = `<div class="pmp-shop-head"><img src="${esc(e.img)}" alt=""><div>
          <h3>${esc(e.name)}</h3>
          <p class="meta">${esc(T(CONFIG.PMP.gearCategories[e.system?.category] ?? "PMP.Shop.all"))} · ${price ? money(price) : esc(T("PMP.Shop.free"))}${owned ? ` · ${esc(T("PMP.Shop.owned", { n: owned.system.quantity }))}` : ""}</p>
        </div></div>
        <div class="pmp-shop-desc">${desc || `<p class="hint">${esc(T("PMP.Pick.noDescription"))}</p>`}</div>
        <div class="pmp-shop-buy">
          <label class="qty">${esc(T("PMP.Shop.quantity"))}
            <span class="stepper"><button type="button" data-q="-1">−</button><input type="number" name="qty" min="1" value="1"><button type="button" data-q="1">+</button></span>
          </label>
          <p class="total">${esc(T("PMP.Shop.total"))} <b></b></p>
          ${price ? `<label class="pay"><input type="checkbox" name="pay" ${state.pay ? "checked" : ""}> ${esc(T("PMP.Shop.pay", { have: money(actor.system.currency?.pokedollars ?? 0) }))}</label>` : ""}
          <p class="after"></p>
        </div>`;
      const qty = right.querySelector("input[name=qty]");
      const setQty = v => { state.qty = Math.max(1, Math.min(999, Math.floor(Number(v) || 1))); qty.value = state.qty; summary(); };
      qty.addEventListener("input", () => setQty(qty.value));
      right.querySelectorAll("[data-q]").forEach(b => b.addEventListener("click", () => setQty(state.qty + Number(b.dataset.q))));
      right.querySelector("input[name=pay]")?.addEventListener("change", ev => { state.pay = ev.currentTarget.checked; summary(); });
      if (!price) state.pay = false;
      summary();
    };
    grid.addEventListener("click", ev => {
      const b = ev.target.closest(".pmp-shop-item");
      if (b) show(b.dataset.uuid);
    });
    grid.addEventListener("dblclick", ev => { if (ev.target.closest(".pmp-shop-item") && addBtn && !addBtn.disabled) addBtn.click(); });
    // Enter na busca/quantidade não envia o formulário (fecharia a loja).
    root.addEventListener("keydown", ev => { if (ev.key === "Enter" && ev.target.matches?.("input[name=search], input[name=qty]")) ev.preventDefault(); });
    filter();
    search.focus();
  };

  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: T("PMP.Shop.title", { name: actor.name }), resizable: true },
    position: { width: Math.min(900, window.innerWidth - 16), height: Math.min(640, window.innerHeight - 16) },
    classes: ["pmp", "pmp-shop-dialog"],
    content,
    rejectClose: false,
    render,
    buttons: [
      {
        action: "add", label: T("PMP.Shop.add"), icon: "fa-solid fa-cart-plus", default: true,
        callback: (event, button) => { try { return JSON.parse(button.form.elements.choice.value || "null"); } catch { return null; } }
      },
      { action: "blank", label: T("PMP.Pick.blank"), icon: "fa-solid fa-file", callback: () => "blank" },
      { action: "cancel", label: T("Cancel"), icon: "fa-solid fa-xmark", callback: () => null }
    ]
  });
  if (!result || result === "blank") return result;
  return buy(actor, result);
}

/** Põe o item no inventário (soma à pilha existente) e desconta o dinheiro, se pedido. */
async function buy(actor, { uuid, qty = 1, pay = false }) {
  const doc = await fromUuid(uuid);
  if (!doc) return null;
  qty = Math.max(1, Math.floor(qty));
  const total = Number(doc.system.price ?? 0) * qty;
  const have = Number(actor.system.currency?.pokedollars ?? 0);
  if (pay && total > have) {
    ui.notifications.warn(T("PMP.Shop.notEnoughWarn", { name: doc.name, total: money(total), have: money(have) }));
    return null;
  }
  let item = actor.items.find(i => sameGear(i, doc));
  if (item) await item.update({ "system.quantity": Number(item.system.quantity ?? 0) + qty });
  else {
    const data = doc.toObject();
    delete data._id;
    data.system.quantity = qty;
    foundry.utils.setProperty(data, "_stats.compendiumSource", doc.uuid);
    [item] = await actor.createEmbeddedDocuments("Item", [data]);
  }
  if (pay && total) await actor.update({ "system.currency.pokedollars": have - total });
  ui.notifications.info(T(pay && total ? "PMP.Shop.bought" : "PMP.Shop.added", { n: qty, name: doc.name, total: money(total) }));
  return item;
}

/* -------------------------------------------- */
/*  Migração: imagens dos itens já nas fichas   */
/* -------------------------------------------- */

/** Imagem que pode ser trocada: vazia ou um ícone do core do Foundry (as imagens escolhidas pelo usuário ficam). */
export const replaceableImg = img => !img || img.startsWith("icons/") || img === "icons/svg/item-bag.svg";

/**
 * Atualizações de imagem para uma lista de itens (puro, testável).
 * @param {object[]} items {_id|id, type, name, img, system: {identifier}}
 * @param {Map<string,string>} byId identificador → imagem nova
 * @param {Map<string,string>} byName nome em minúsculas → imagem nova
 */
export function itemArtUpdates(items, byId, byName) {
  const out = [];
  for (const it of items) {
    if (it.type !== "gear" || !replaceableImg(it.img)) continue;
    const img = (it.system?.identifier && byId.get(it.system.identifier)) || byName.get(String(it.name ?? "").toLowerCase());
    if (img && img !== it.img) out.push({ _id: it._id ?? it.id, img });
  }
  return out;
}

/** Troca as imagens antigas dos itens do inventário (Atores, tokens sem vínculo e a aba Itens) pelas do compêndio. */
export async function migrateItemArt() {
  const pack = game.packs.get(`${SYSTEM_ID}.items`);
  if (!pack) return 0;
  const index = await pack.getIndex({ fields: ["img", "system.identifier"] });
  const byId = new Map(), byName = new Map();
  for (const e of index) {
    if (!e.img || replaceableImg(e.img)) continue;
    if (e.system?.identifier) byId.set(e.system.identifier, e.img);
    byName.set(e.name.toLowerCase(), e.img);
  }
  let n = 0;
  const run = async actor => {
    const updates = itemArtUpdates(actor.items.contents, byId, byName);
    if (!updates.length) return;
    await actor.updateEmbeddedDocuments("Item", updates);
    n += updates.length;
  };
  for (const actor of game.actors) await run(actor);
  for (const scene of game.scenes) {
    for (const token of scene.tokens) if (!token.actorLink && token.actor) await run(token.actor);
  }
  const world = itemArtUpdates(game.items.contents, byId, byName);
  if (world.length) { await Item.implementation.updateDocuments(world); n += world.length; }
  if (n) ui.notifications.info(T("PMP.Shop.artMigrated", { n }));
  return n;
}
