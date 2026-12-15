/**
 * Menus flutuantes acima do token selecionado (Treinador e Pokémon), no formato de barra.
 * Encaixam-se na janela (encolhem em telas estreitas, vão para baixo do token sem espaço em cima).
 * HP pelo applyDamage do sistema; estágios/condições pelos menus de tela cheia; Pokébola, card e
 * configuração abrem os módulos próprios (carregados sob demanda).
 */
import { parseHpInput, fitMenu } from "../rules/token-fx.mjs";
import { fxEnabled, fxOf, setFx, isPokemon, isTrainer, hpOf, levelOf, T, esc, toScreen, BALL_ICON } from "./fx-common.mjs";
import { openStagesRadial, openConditionsRadial } from "./radial-status.mjs";

let menu = null;      // { el, token }

export function closeTokenMenu() {
  menu?.el.remove();
  menu = null;
}

/** Retângulo do token na tela. */
function tokenRect(token) {
  const a = toScreen({ x: token.x, y: token.y });
  const b = toScreen({ x: token.x + token.w, y: token.y + token.h });
  return { x: (a.x + b.x) / 2, top: a.y, bottom: b.y };
}

function position() {
  if (!menu) return;
  const t = menu.token;
  if (!t || t.destroyed || !t.document?.parent) return closeTokenMenu();
  const el = menu.el;
  const bar = el.querySelector(".pmp-tm-bar");
  const w = bar?.offsetWidth ?? el.offsetWidth, h = el.offsetHeight;
  const fit = fitMenu(tokenRect(t), { w, h }, { vw: window.innerWidth, vh: window.innerHeight });
  el.style.left = `${fit.left}px`;
  el.style.top = `${fit.top}px`;
  el.style.setProperty("--pmp-menu-scale", fit.scale);
  el.classList.toggle("below", fit.below);
}

const btn = (act, icon, title, cls = "") => `<button type="button" class="pmp-tm-btn ${cls}" data-act="${act}" data-tooltip="${esc(title)}" aria-label="${esc(title)}">${icon.startsWith("<") ? icon : `<i class="${icon}"></i>`}</button>`;

function hpBlock(actor, label, cls) {
  const hp = hpOf(actor);
  return `<div class="pmp-tm-hp ${cls}">
      <span class="k">${label}</span>
      <span class="v">${hp.value}/${hp.max}${hp.temp ? ` <b class="temp">+${hp.temp}</b>` : ""}</span>
    </div>
    <input type="text" inputmode="numeric" class="pmp-tm-hpin" data-hp value="${hp.value}" title="${esc(T("PMP.TokenFx.hpHint"))}" aria-label="${esc(T("PMP.TokenFx.hpHint"))}">`;
}

function trainerHTML(token) {
  const doc = token.document, actor = token.actor;
  return `<div class="pmp-tm-bar">
    <div class="pmp-tm-id"><span class="tag">${esc(T("PMP.TokenFx.trainer").toUpperCase())}</span>
      <button type="button" class="nm" data-act="sheet" data-tooltip="${esc(T("PMP.TokenFx.openSheet"))}">${esc(doc.name)} <i class="fa-solid fa-arrow-up-right-from-square"></i></button></div>
    <span class="sep"></span>
    ${hpBlock(actor, `HP<br>${esc(T("PMP.TokenFx.trainer").toUpperCase())}`, "trainer")}
    <span class="sep"></span>
    <button type="button" class="pmp-tm-pill ball" data-act="pokeball">${BALL_ICON}<span>${esc(T("PMP.TokenFx.pokeball").toUpperCase())}</span></button>
    ${btn("config", "fa-solid fa-gear", T("PMP.TokenFx.config"), "indigo")}
    ${btn("delete", "fa-solid fa-trash-can", T("PMP.TokenFx.deleteToken"), "danger")}
  </div>`;
}

function pokemonHTML(token) {
  const doc = token.document, actor = token.actor;
  const hasTrainer = !!actor.system.details.trainer;
  const arc = hasTrainer ? `<div class="pmp-tm-arc">
      ${btn("recall", "fa-solid fa-arrow-rotate-left", T("PMP.TokenFx.recall"), "gold")}
      <span class="sep"></span>
      ${btn("replace", "fa-solid fa-right-left", T("PMP.TokenFx.replace"), "indigo")}
    </div>` : "";
  return `${arc}<div class="pmp-tm-bar">
    <div class="pmp-tm-id"><span class="tag"><i class="dot"></i>${esc(T("PMP.TokenFx.pokemon").toUpperCase())}</span>
      <button type="button" class="nm" data-act="sheet" data-tooltip="${esc(T("PMP.TokenFx.openSheet"))}">${esc(doc.name)}</button>
      <span class="lv">${esc(T("PMP.TokenFx.lv"))} ${levelOf(actor)}</span></div>
    <span class="sep"></span>
    ${hpBlock(actor, esc(T("PMP.TokenFx.adjustHp").toUpperCase()).replace(" ", "<br>"), "pokemon")}
    <span class="sep"></span>
    ${hasTrainer ? btn("ballmenu", BALL_ICON, T("PMP.TokenFx.pokeball"), "ballbtn") : ""}
    ${btn("mirror", "fa-solid fa-arrows-left-right-to-line", T("PMP.TokenFx.mirror"))}
    ${btn("stages", "fa-solid fa-chart-column", T("PMP.Stage.label"), "green")}
    ${btn("conditions", "fa-solid fa-virus", T("PMP.TokenFx.conditions"), "red")}
    ${btn("card", "fa-solid fa-circle-info", T("PMP.TokenFx.card"))}
    ${btn("config", "fa-solid fa-gear", T("PMP.TokenFx.config"))}
  </div>`;
}

function render(token) {
  const actor = token.actor;
  if (!actor) return closeTokenMenu();
  const pokemon = isPokemon(actor);
  if (!pokemon && !isTrainer(actor)) return closeTokenMenu();
  let fresh = false;
  if (!menu || menu.token !== token) {
    closeTokenMenu();
    const el = document.createElement("div");
    el.className = "pmp-token-menu";
    // Não deixa o clique/toque cair no canvas.
    for (const ev of ["pointerdown", "mousedown", "touchstart", "wheel"]) el.addEventListener(ev, e => e.stopPropagation(), { passive: true });
    document.body.appendChild(el);
    menu = { el, token };
    fresh = true;
  }
  const open = menu.el.classList.contains("arc-open");
  menu.el.className = `pmp-token-menu ${pokemon ? "pokemon" : "trainer"} ${open ? "arc-open" : ""} ${fresh ? "enter" : ""}`;
  menu.el.innerHTML = pokemon ? pokemonHTML(token) : trainerHTML(token);
  bind(menu.el, token);
  position();
}

function bind(el, token) {
  const actor = token.actor, doc = token.document;
  const hp = el.querySelector("[data-hp]");
  hp?.addEventListener("focus", () => hp.select());
  hp?.addEventListener("keydown", async ev => {
    ev.stopPropagation();
    if (ev.key === "Escape") { hp.value = hpOf(actor).value; hp.blur(); return; }
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    const res = parseHpInput(hp.value, hpOf(actor).value);
    hp.blur();
    if (res) await actor.applyDamage(res.amount);
    else hp.value = hpOf(actor).value;
  });
  el.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", async ev => {
    ev.preventDefault();
    const act = b.dataset.act;
    switch (act) {
      case "sheet": return actor.sheet.render(true);
      case "pokeball": return (await import("./pokeball.mjs")).openPokeballWheel(actor);
      case "ballmenu": el.classList.toggle("arc-open"); return position();
      case "recall": el.classList.remove("arc-open"); return (await import("./pokeball.mjs")).recallWithFx(actor);
      case "replace": el.classList.remove("arc-open"); return (await import("./pokeball.mjs")).openPokeballWheel(actor.system.trainerActor, { replacing: actor });
      case "mirror": return setFx(doc, { mirrored: !fxOf(doc).mirrored });
      case "stages": return openStagesRadial(actor);
      case "conditions": return openConditionsRadial(actor);
      case "card": return (await import("./combat-card.mjs")).toggleCombatCard(actor);
      case "config": return (await import("./token-config.mjs")).openTokenConfig(doc);
      case "delete": {
        const D = foundry.applications.api.DialogV2;
        const ok = await D.confirm({ window: { title: T("PMP.TokenFx.deleteToken") }, content: `<p>${esc(T("PMP.TokenFx.deleteConfirm", { name: doc.name }))}</p>`, rejectClose: false });
        if (ok) await doc.delete();
        return;
      }
    }
  }));
}

/** Mostra o menu do único token controlado (do qual o usuário é dono). */
function sync() {
  if (!fxEnabled() || !canvas?.ready) return closeTokenMenu();
  const ctl = canvas.tokens.controlled;
  const token = ctl.length === 1 ? ctl[0] : null;
  if (!token || !token.document.isOwner || !token.actor) return closeTokenMenu();
  render(token);
}

/** O token tem menu aberto? (a camada visual esconde o nome/caixa de status embaixo dele) */
export const hasMenu = token => menu?.token === token;

export function registerTokenMenus() {
  Hooks.on("controlToken", () => setTimeout(sync, 0));
  Hooks.on("canvasPan", position);
  Hooks.on("refreshToken", token => { if (menu?.token === token) position(); });
  Hooks.on("updateToken", doc => { if (menu?.token?.document === doc) render(menu.token); });
  Hooks.on("updateActor", actor => { if (menu?.token?.actor === actor && !menu.el.contains(document.activeElement)) render(menu.token); });
  Hooks.on("deleteToken", doc => { if (menu?.token?.document === doc) closeTokenMenu(); });
  Hooks.on("canvasTearDown", closeTokenMenu);
  Hooks.on("canvasReady", sync);
  window.addEventListener("resize", () => position());
}
