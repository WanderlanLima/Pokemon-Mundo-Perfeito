/**
 * Card flutuante de combate (estilo TCG) de um Pokémon: só leitura, exceto o ajuste rápido de PP
 * (gravado no próprio Move). Arrastável; fecha no X ou ao clicar fora. Ajustes do brilho no localStorage.
 */
import { SYSTEM_ID } from "../config.mjs";
import { T, esc, hpOf, levelOf, STAGE_ABBR, activeConditions, conditionHint } from "./fx-common.mjs";

/** Escala escolhida pelo jogador (configuração do cliente "cardScale"). */
function cardScale() {
  try { return Number(game.settings.get(SYSTEM_ID, "cardScale")) || 1; } catch { return 1; }
}
/**
 * Ajuste automático à tela: 85% do tamanho original, menor ainda se o card (≈340 × 640 px) passar de
 * 85% da largura ou 80% da altura da tela. A escala do jogador multiplica este valor.
 */
const screenFit = () => 0.85 * Math.min(1, (window.innerWidth * 0.85) / 340, (window.innerHeight * 0.8) / 640);

/** Aplica a escala (zoom) e mantém o card inteiro dentro da tela. */
function fitCard(c) {
  const el = c.el;
  const z = Math.max(0.35, screenFit() * cardScale());
  el.style.zoom = z;
  const r = el.getBoundingClientRect();
  const w = r.width, h = r.height;
  const x = Math.max(4, Math.min(window.innerWidth - w - 4, c.pos.x));
  const y = Math.max(4, Math.min(window.innerHeight - h - 4, c.pos.y));
  c.pos = { x, y };
  // Com zoom, left/top são medidos na escala do elemento.
  el.style.left = `${x / z}px`;
  el.style.top = `${y / z}px`;
  el.style.maxHeight = `${(window.innerHeight - 8) / z}px`;
}

const STORE = "pmp.tcgCard";
const cards = new Map();   // actor.uuid → { el, tab, pos }
let hooked = false;

const prefs = () => {
  try { return { foil: true, intensity: 0.6, opacity: 0.5, ...JSON.parse(localStorage.getItem(STORE) ?? "{}") }; } catch { return { foil: true, intensity: 0.6, opacity: 0.5 }; }
};
const savePrefs = p => localStorage.setItem(STORE, JSON.stringify(p));
const typeColor = t => CONFIG.PMP.types[t]?.color ?? "#64748b";
const typeLabel = t => T(CONFIG.PMP.types[t]?.label ?? t);
const signed = v => (v > 0 ? `+${v}` : `${v}`);

function typeBadge(t) {
  return `<span class="pmp-tcg-type" style="--c:${typeColor(t)}">${esc(typeLabel(t))}</span>`;
}

/** Fatos curtos de um Move (ativação, alcance, dados). */
function moveFacts(actor, m) {
  const s = m.system;
  const dice = s.hasDamage ? s.diceAt(levelOf(actor)) : "";
  const act = T(CONFIG.PMP.activationTypes?.[s.activation?.type] ?? "");
  return [act, s.range?.text, dice ? `${dice} + MOVE` : ""].filter(Boolean);
}

function movesTab(actor) {
  const moves = actor.items.filter(i => i.type === "move").sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  if (!moves.length) return `<p class="empty">${esc(T("PMP.TokenFx.noMoves"))}</p>`;
  return `<p class="pmp-tcg-hint">${esc(T("PMP.TokenFx.moveHint"))}</p>` + moves.map(m => {
    const s = m.system;
    return `<div class="pmp-tcg-move" style="--c:${typeColor(s.moveType)}" data-move="${m.id}">
      <div class="row"><span class="nm">${esc(m.name)}</span>${typeBadge(s.moveType)}
        <span class="pp" data-pp="${m.id}"><button type="button" data-ppd="-1">−</button><b>${s.pp?.value ?? 0}/${s.pp?.max ?? 0}</b><button type="button" data-ppd="1">+</button></span></div>
      <div class="facts">${moveFacts(actor, m).map(f => `<span>${esc(f)}</span>`).join("")}</div>
    </div>`;
  }).join("");
}

function combatTab(actor) {
  const d = actor.system.defense ?? {};
  const list = (keys, label, mult) => keys?.length ? `<div class="def"><span class="lbl">${esc(label)} <small>${mult}</small></span>${keys.map(typeBadge).join("")}</div>` : "";
  const saves = Object.keys(CONFIG.PMP.abilities).map(k => {
    const a = actor.system.abilities?.[k] ?? {};
    return `<div class="sv" data-save="${k}" role="button" tabindex="0" data-tooltip="${esc(T("PMP.TokenFx.rollSave"))}"><b>${esc(T(CONFIG.PMP.abilities[k].abbr))}</b><span>${signed(a.mod ?? 0)}</span><small>${esc(T("PMP.TokenFx.saveThrow"))} ${signed(a.save ?? a.mod ?? 0)}</small></div>`;
  }).join("");
  return `<div class="pmp-tcg-defense">
      ${list(d.x4, T("PMP.TokenFx.weak"), "×4")}${list(d.x2, T("PMP.TokenFx.weak"), "×2")}
      ${list(d.half, T("PMP.TokenFx.resist"), "×½")}${list(d.quarter, T("PMP.TokenFx.resist"), "×¼")}
      ${list(d.immune, T("PMP.TokenFx.immune"), "×0")}
    </div><div class="pmp-tcg-saves">${saves}</div>`;
}

function stagesTab(actor) {
  const st = actor.system.attributes?.stages ?? {};
  const rows = Object.keys(CONFIG.PMP.stages).filter(k => k in st).map(k => {
    const v = Number(st[k] ?? 0);
    return `<div class="stg ${v > 0 ? "up" : v < 0 ? "down" : ""}"><span>${esc(T(CONFIG.PMP.stages[k]))}</span><b>${signed(v)}</b></div>`;
  }).join("");
  const conds = activeConditions(actor).map(c => `<div class="cnd"><img src="${esc(c.img)}" alt=""><span><b>${esc(c.name)}</b><small>${esc(conditionHint(c.key))}</small></span></div>`).join("");
  return `<div class="pmp-tcg-stages">${rows}</div>${conds ? `<div class="pmp-tcg-conds">${conds}</div>` : ""}`;
}

function cardHTML(actor, tab, p) {
  const sys = actor.system;
  const types = sys.typeList ?? [];
  const c1 = typeColor(types[0]), c2 = typeColor(types[1] ?? types[0]);
  const hp = hpOf(actor);
  const pct = Math.max(0, Math.min(1, hp.value / hp.max));
  const attrs = Object.keys(CONFIG.PMP.abilities).map(k => {
    const a = sys.abilities?.[k] ?? {};
    return `<div class="at"><small>${esc(T(CONFIG.PMP.abilities[k].abbr))}</small><b>${a.value ?? 10}</b><span>${signed(a.mod ?? 0)}</span></div>`;
  }).join("");
  const ribbon = [
    ...activeConditions(actor).map(c => `<img class="cond" src="${esc(c.img)}" data-tooltip="${esc(c.name)}" alt="">`),
    ...Object.entries(sys.attributes?.stages ?? {}).filter(([, v]) => v).map(([k, v]) => `<span class="pill ${v > 0 ? "up" : "down"}">${STAGE_ABBR[k] ?? k} ${signed(v)}</span>`)
  ].join("");
  const talents = actor.items.filter(i => ["pokemonAbility", "feat"].includes(i.type));
  const body = tab === "moves" ? movesTab(actor) : tab === "combat" ? combatTab(actor) : stagesTab(actor);
  return `<div class="pmp-tcg ${p.foil ? "foil" : ""}" style="--c1:${c1};--c2:${c2};--foil:${p.intensity};--foil-op:${p.opacity}">
    <header data-drag>
      <span class="nm">${esc(actor.name)}</span><span class="lv">Nv. ${levelOf(actor)}</span>
      <button type="button" data-prefs class="ic" data-tooltip="${esc(T("PMP.TokenFx.cardPrefs"))}"><i class="fa-solid fa-sliders"></i></button>
      <button type="button" data-close class="ic"><i class="fa-solid fa-xmark"></i></button>
    </header>
    <div class="prefs" hidden>
      <label><input type="checkbox" data-pref="foil" ${p.foil ? "checked" : ""}> Foil</label>
      <label>${esc(T("PMP.TokenFx.intensity"))} <input type="range" min="0" max="1" step="0.05" data-pref="intensity" value="${p.intensity}"></label>
      <label>${esc(T("PMP.TokenFx.opacity"))} <input type="range" min="0" max="1" step="0.05" data-pref="opacity" value="${p.opacity}"></label>
      <label>${esc(T("PMP.TokenFx.cardScale"))} <span class="sc"><input type="range" min="0.6" max="1.6" step="0.05" data-scale value="${cardScale()}"><output>${Math.round(cardScale() * 100)}%</output></span></label>
    </div>
    <div class="art"><img src="${esc(actor.img)}" alt=""></div>
    <div class="types">${types.map(typeBadge).join("")}</div>
    <div class="hp"><div class="bar"><i style="width:${pct * 100}%" class="${pct >= 0.35 ? "ok" : "low"}"></i></div><b>${hp.value}/${hp.max}${hp.temp ? ` <em>+${hp.temp}</em>` : ""} PV</b></div>
    <div class="attrs">${attrs}</div>
    ${ribbon ? `<div class="ribbon">${ribbon}</div>` : ""}
    <nav>${["moves", "combat", "stages"].map(t => `<button type="button" data-tab="${t}" class="${tab === t ? "on" : ""}">${esc(T(`PMP.TokenFx.tab.${t}`))}</button>`).join("")}</nav>
    <section class="body">${body}</section>
    ${talents.length ? `<div class="talents"><b class="ttl">${esc(T("PMP.TokenFx.talents"))}</b><div class="chips">${talents.map(i => `<button type="button" class="chip ${i.type === "feat" ? "feat" : "ability"}" data-talent="${i.id}"><i class="fa-solid ${i.type === "feat" ? "fa-star" : "fa-bolt"}"></i> ${esc(i.name)}</button>`).join("")}</div></div>` : ""}
    <div class="shine"></div>
  </div>`;
}

function render(actor) {
  const c = cards.get(actor.uuid);
  if (!c) return;
  c.el.innerHTML = cardHTML(actor, c.tab, prefs());
  bind(actor, c);
  fitCard(c);
}

function bind(actor, c) {
  const el = c.el;
  el.querySelector("[data-close]").addEventListener("click", () => closeCard(actor));
  el.querySelector("[data-prefs]").addEventListener("click", () => { const p = el.querySelector(".prefs"); p.hidden = !p.hidden; });
  el.querySelectorAll("[data-pref]").forEach(inp => inp.addEventListener("input", () => {
    const p = prefs();
    p[inp.dataset.pref] = inp.type === "checkbox" ? inp.checked : Number(inp.value);
    savePrefs(p);
    const card = el.querySelector(".pmp-tcg");
    card.classList.toggle("foil", p.foil);
    card.style.setProperty("--foil", p.intensity);
    card.style.setProperty("--foil-op", p.opacity);
  }));
  const sc = el.querySelector("[data-scale]");
  // A escala só é aplicada ao soltar o controle (ao vivo o card saía do lugar enquanto se arrastava).
  sc?.addEventListener("input", () => { sc.nextElementSibling.textContent = `${Math.round(Number(sc.value) * 100)}%`; });
  sc?.addEventListener("change", async () => { await game.settings.set(SYSTEM_ID, "cardScale", Number(sc.value)); fitCard(c); });
  el.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => { c.tab = b.dataset.tab; render(actor); }));
  // Passivas e Talentos: um toque abre a descrição.
  el.querySelectorAll("[data-talent]").forEach(b => b.addEventListener("click", ev => {
    ev.stopPropagation();
    const item = actor.items.get(b.dataset.talent);
    if (item) openItemInfo(item);
  }));
  // Testes de resistência: clicar rola (o dono ou o Mestre).
  el.querySelectorAll("[data-save]").forEach(b => b.addEventListener("click", ev => {
    ev.stopPropagation();
    if (!actor.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
    return actor.rollSavingThrow(b.dataset.save, { event: ev });
  }));
  el.querySelectorAll("[data-ppd]").forEach(b => b.addEventListener("click", async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const item = actor.items.get(b.closest("[data-pp]").dataset.pp);
    if (!item?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
    const pp = item.system.pp ?? { value: 0, max: 0 };
    const v = Math.max(0, Math.min(pp.max, pp.value + Number(b.dataset.ppd)));
    if (v !== pp.value) await item.update({ "system.pp.value": v });
  }));
  // Arrastar com o dedo ou o mouse: pelo cabeçalho, arte, tipos, PV e atributos (o resto rola ou tem botões).
  el.querySelectorAll("[data-drag], .art, .types, .hp, .attrs").forEach(h => h.addEventListener("pointerdown", ev => startDrag(ev, c)));
  // Moves: toque = descrição; toque duplo = escolher o alvo no mapa e atacar.
  el.querySelectorAll(".pmp-tcg-move").forEach(row => row.addEventListener("click", ev => {
    if (ev.target.closest(".pp")) return;
    const item = actor.items.get(row.dataset.move);
    if (!item) return;
    if (c.tap?.id === item.id) {
      clearTimeout(c.tap.timer);
      c.tap = null;
      return attackWith(actor, item);
    }
    clearTimeout(c.tap?.timer);
    c.tap = { id: item.id, timer: setTimeout(() => { c.tap = null; openMoveInfo(actor, item); }, 300) };
  }));
}

/** Arrasta o card (posição guardada em pixels da tela; o zoom converte para left/top). */
function startDrag(ev, c) {
  if (ev.button > 0 || ev.target.closest("button, input, select, label, a")) return;
  const el = c.el;
  ev.preventDefault();
  const z = Number(el.style.zoom) || 1;
  const r = el.getBoundingClientRect();
  const sx = ev.clientX - r.left, sy = ev.clientY - r.top;
  const target = ev.currentTarget;
  try { target.setPointerCapture(ev.pointerId); } catch { /* sem captura */ }
  el.classList.add("dragging");
  const move = e => {
    if (e.pointerId !== ev.pointerId) return;
    c.pos = {
      x: Math.max(-r.width + 60, Math.min(window.innerWidth - 60, e.clientX - sx)),
      y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - sy))
    };
    el.style.left = `${c.pos.x / z}px`;
    el.style.top = `${c.pos.y / z}px`;
  };
  const up = e => {
    if (e.pointerId !== ev.pointerId) return;
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
    target.removeEventListener("pointercancel", up);
    el.classList.remove("dragging");
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
  target.addEventListener("pointercancel", up);
}

/* -------------------------------------------- */
/*  Moves: descrição e ataque rápido            */
/* -------------------------------------------- */

let targeting = false;

/** Janela no centro da tela com a descrição de uma Passiva ou Talento; toque fora fecha. */
async function openItemInfo(item) {
  document.querySelector(".pmp-move-modal")?.remove();
  const enrich = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
  const raw = item.system.description?.value ?? item.system.description ?? "";
  const desc = raw ? await enrich.enrichHTML(raw, { relativeTo: item }) : `<p class="hint">${esc(T("PMP.Pick.noDescription"))}</p>`;
  const color = item.type === "feat" ? "#f59e0b" : "#6366f1";
  const wrap = document.createElement("div");
  wrap.className = "pmp-move-modal";
  wrap.innerHTML = `<div class="box" style="--c:${color}">
    <header><b>${esc(item.name)}</b><span class="pp">${esc(T(`TYPES.Item.${item.type}`))}</span></header>
    <div class="desc">${desc}</div>
  </div>`;
  wrap.addEventListener("pointerdown", ev => { if (!ev.target.closest(".box")) wrap.remove(); });
  document.addEventListener("keydown", function esc_(ev) { if (ev.key === "Escape") { wrap.remove(); document.removeEventListener("keydown", esc_, true); } }, true);
  document.body.appendChild(wrap);
}

/** Janela no centro da tela com a descrição do Move; toque fora da caixa fecha. */
async function openMoveInfo(actor, item) {
  document.querySelector(".pmp-move-modal")?.remove();
  const s = item.system;
  const enrich = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
  const raw = s.description?.value ?? s.description ?? "";
  const desc = raw ? await enrich.enrichHTML(raw, { relativeTo: item }) : `<p class="hint">${esc(T("PMP.Pick.noDescription"))}</p>`;
  const wrap = document.createElement("div");
  wrap.className = "pmp-move-modal";
  wrap.innerHTML = `<div class="box" style="--c:${typeColor(s.moveType)}">
    <header><b>${esc(item.name)}</b>${typeBadge(s.moveType)}<span class="pp">PP ${s.pp?.value ?? 0}/${s.pp?.max ?? 0}</span></header>
    <div class="facts">${moveFacts(actor, item).map(f => `<span>${esc(f)}</span>`).join("")}</div>
    <div class="desc">${desc}</div>
    ${item.isOwner ? `<footer><button type="button" data-attack><i class="fa-solid fa-crosshairs"></i> ${esc(T("PMP.TokenFx.moveAttack"))}</button></footer>` : ""}
  </div>`;
  wrap.addEventListener("pointerdown", ev => { if (!ev.target.closest(".box")) wrap.remove(); });
  wrap.querySelector("[data-attack]")?.addEventListener("click", () => { wrap.remove(); attackWith(actor, item); });
  document.addEventListener("keydown", function esc_(ev) { if (ev.key === "Escape") { wrap.remove(); document.removeEventListener("keydown", esc_, true); } }, true);
  document.body.appendChild(wrap);
}

/**
 * Toque duplo num Move: escolhe o alvo no mapa e usa o Move pelo fluxo do sistema (PP, verificações,
 * card no chat), rola o ataque (ou os testes de resistência) e, nos atingidos, o dano — sem perguntas.
 * A aplicação do dano segue a configuração "Aplicar dano automaticamente".
 */
async function attackWith(actor, item) {
  if (!item.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  if (targeting) return;
  const { pickMapToken } = await import("./pokeball.mjs");
  const own = canvas.tokens?.placeables.find(t => t.actor === actor);
  targeting = true;
  let td;
  try {
    td = await pickMapToken({
      icon: `<span class="pmp-tb-ico" style="--c:${typeColor(item.system.moveType)}"><i class="fa-solid fa-crosshairs"></i></span>`,
      text: T("PMP.TokenFx.pickMoveTarget", { move: item.name }),
      accept: t => t !== own
    });
  } finally { targeting = false; }
  if (!td?.object) return;
  td.object.setTarget(true, { releaseOthers: true, groupSelection: false });
  const wf = await import("../documents/move-workflow.mjs");
  const card = await item.use();
  if (!card) return;
  const fast = { shiftKey: true };
  const ctx = wf.moveContext(actor, item, card.getFlag(SYSTEM_ID, "move")?.override ?? null);
  const damages = !!(ctx.dice || ctx.fixed);
  if (ctx.attackKind) {
    const atk = await wf.rollMoveAttack(card, { event: fast });
    const hit = atk?.getFlag(SYSTEM_ID, "move")?.attack?.rows?.some(r => r.hit);
    if (atk && hit && damages) await wf.rollMoveDamage(atk, { event: fast });
  } else if (item.system.save?.ability) {
    const sv = await wf.rollMoveSaves(card, { event: fast });
    if (sv && damages) await wf.rollMoveDamage(card, { event: fast });
  } else if (damages) {
    await wf.rollMoveDamage(card, { event: fast });
  }
}

function closeCard(actor) {
  const c = cards.get(actor.uuid);
  c?.el.remove();
  cards.delete(actor.uuid);
}

/** Fecha ao clicar fora de qualquer card (e fora do menu do token, que abre o card). */
function outside(ev) {
  if (targeting || ev.target.closest?.(".pmp-tcg-wrap, .pmp-token-menu, .pmp-fx-tooltip, .pmp-move-modal, .pmp-throw-bar, .app, .application")) return;
  for (const [uuid, c] of cards) { c.el.remove(); cards.delete(uuid); }
}

export function toggleCombatCard(actor) {
  if (!actor) return;
  if (cards.has(actor.uuid)) return closeCard(actor);
  const el = document.createElement("div");
  el.className = "pmp-tcg-wrap";
  // Cabe na tela: no celular fica centralizado, no computador à direita.
  const cw = 340 * screenFit() * cardScale();
  const pos = { x: Math.max(window.innerWidth * 0.03, Math.min(window.innerWidth - cw - 20, window.innerWidth - cw - 60)), y: Math.min(80 + cards.size * 30, Math.max(8, window.innerHeight * 0.08)) };
  document.body.appendChild(el);
  cards.set(actor.uuid, { el, tab: "moves", pos });
  render(actor);
  if (!hooked) {
    hooked = true;
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", () => { for (const c of cards.values()) fitCard(c); });
    Hooks.on("updateActor", a => { if (cards.has(a.uuid)) render(a); });
    for (const h of ["updateItem", "createItem", "deleteItem"]) Hooks.on(h, i => { if (i.parent && cards.has(i.parent.uuid)) render(i.parent); });
    for (const h of ["createActiveEffect", "deleteActiveEffect"]) Hooks.on(h, e => { if (e.parent && cards.has(e.parent.uuid)) render(e.parent); });
  }
}
