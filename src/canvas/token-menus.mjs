/**
 * Menus flutuantes acima do token selecionado (Treinador e Pokémon).
 * HP pelo applyDamage do sistema; estágios/condições pelos radiais; Pokébola, card e configuração
 * abrem os módulos próprios (carregados sob demanda).
 */
import { parseHpInput, menuScale } from "../rules/token-fx.mjs";
import { fxEnabled, fxOf, setFx, isPokemon, isTrainer, hpOf, levelOf, T, esc, toScreen, canvasScale } from "./fx-common.mjs";
import { openStagesRadial, openConditionsRadial } from "./radial-status.mjs";

let menu = null;      // { el, token }

const screenTop = token => toScreen({ x: token.x + token.w / 2, y: token.y });
const screenCenter = token => toScreen({ x: token.x + token.w / 2, y: token.y + token.h / 2 });

export function closeTokenMenu() {
  menu?.el.remove();
  menu = null;
}

function position() {
  if (!menu) return;
  const t = menu.token;
  if (!t || t.destroyed || !t.document?.parent) return closeTokenMenu();
  const p = screenTop(t);
  menu.el.style.left = `${p.x}px`;
  menu.el.style.top = `${p.y - 8 * canvasScale()}px`;
  menu.el.style.setProperty("--pmp-menu-scale", menuScale(canvasScale()));
}

function hpRow(actor) {
  const hp = hpOf(actor);
  return `<div class="pmp-tm-row hp">
    <span class="hpv"><i class="fa-solid fa-heart"></i> ${hp.value}/${hp.max}${hp.temp ? ` <b class="temp">+${hp.temp}</b>` : ""}</span>
    <input type="text" data-hp placeholder="${esc(T("PMP.TokenFx.hpPlaceholder"))}" title="${esc(T("PMP.TokenFx.hpHint"))}">
  </div>`;
}

const btn = (act, icon, title, cls = "") => `<button type="button" class="pmp-tm-btn ${cls}" data-act="${act}" data-tooltip="${esc(title)}" aria-label="${esc(title)}"><i class="${icon}"></i></button>`;

function trainerHTML(token) {
  const doc = token.document, actor = token.actor;
  const ident = doc.actorLink
    ? `<button type="button" class="name" data-act="sheet">${esc(doc.name)} <i class="fa-solid fa-arrow-up-right-from-square"></i></button>`
    : `<input type="text" class="rename" data-rename value="${esc(doc.name)}"><button type="button" class="name mini" data-act="sheet" data-tooltip="${esc(T("PMP.TokenFx.openSheet"))}"><i class="fa-solid fa-arrow-up-right-from-square"></i></button>`;
  return `<div class="pmp-tm-ident"><span class="pmp-tm-tag trainer">${esc(T("PMP.TokenFx.trainer"))}</span>${ident}</div>
    ${hpRow(actor)}
    <div class="pmp-tm-row btns">
      ${btn("pokeball", "fa-solid fa-circle-dot", T("PMP.TokenFx.pokeball"), "ball")}
      ${btn("config", "fa-solid fa-gear", T("PMP.TokenFx.config"))}
      ${btn("delete", "fa-solid fa-trash", T("PMP.TokenFx.deleteToken"), "danger")}
    </div>`;
}

function pokemonHTML(token) {
  const doc = token.document, actor = token.actor;
  const hasTrainer = !!actor.system.details.trainer;
  return `<div class="pmp-tm-ident"><span class="pmp-tm-tag pokemon">${esc(T("PMP.TokenFx.pokemon"))}</span>
      <button type="button" class="name" data-act="sheet">${esc(doc.name)} <small>Nv. ${levelOf(actor)}</small></button></div>
    ${hpRow(actor)}
    <div class="pmp-tm-row btns">
      <span class="pmp-tm-ballwrap">
        ${btn("ballmenu", "fa-solid fa-circle-dot", T("PMP.TokenFx.pokeball"), "ball")}
        <span class="pmp-tm-arc">
          ${hasTrainer ? btn("recall", "fa-solid fa-arrow-rotate-left", T("PMP.TokenFx.recall"), "amber") : ""}
          ${hasTrainer ? btn("replace", "fa-solid fa-right-left", T("PMP.TokenFx.replace"), "indigo") : ""}
        </span>
      </span>
      ${btn("mirror", "fa-solid fa-left-right", T("PMP.TokenFx.mirror"))}
      ${btn("stages", "fa-solid fa-chart-simple", T("PMP.Stage.label"), "green")}
      ${btn("conditions", "fa-solid fa-heart-pulse", T("PMP.TokenFx.conditions"), "pink")}
      ${btn("card", "fa-solid fa-id-card", T("PMP.TokenFx.card"))}
      ${btn("config", "fa-solid fa-gear", T("PMP.TokenFx.config"))}
    </div>`;
}

function render(token) {
  const actor = token.actor;
  if (!actor) return closeTokenMenu();
  const pokemon = isPokemon(actor);
  if (!pokemon && !isTrainer(actor)) return closeTokenMenu();
  if (!menu || menu.token !== token) {
    closeTokenMenu();
    const el = document.createElement("div");
    el.className = "pmp-token-menu";
    // Não deixa o clique cair no canvas.
    for (const ev of ["pointerdown", "mousedown", "wheel"]) el.addEventListener(ev, e => e.stopPropagation());
    document.body.appendChild(el);
    menu = { el, token };
  }
  menu.el.classList.toggle("pokemon", pokemon);
  menu.el.classList.toggle("trainer", !pokemon);
  menu.el.innerHTML = pokemon ? pokemonHTML(token) : trainerHTML(token);
  bind(menu.el, token);
  position();
}

function bind(el, token) {
  const actor = token.actor, doc = token.document;
  const hp = el.querySelector("[data-hp]");
  hp?.addEventListener("keydown", async ev => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    const res = parseHpInput(hp.value, hpOf(actor).value);
    hp.value = "";
    if (res) await actor.applyDamage(res.amount);
  });
  const rn = el.querySelector("[data-rename]");
  rn?.addEventListener("change", () => { if (rn.value.trim()) doc.update({ name: rn.value.trim() }); });
  el.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", async ev => {
    ev.preventDefault();
    const act = b.dataset.act;
    const at = screenCenter(token);
    switch (act) {
      case "sheet": return actor.sheet.render(true);
      case "pokeball": return (await import("./pokeball.mjs")).openPokeballWheel(actor, { at });
      case "ballmenu": return el.querySelector(".pmp-tm-ballwrap")?.classList.toggle("open");
      case "recall": return (await import("./pokeball.mjs")).recallWithFx(actor);
      case "replace": return (await import("./pokeball.mjs")).openPokeballWheel(actor.system.trainerActor, { at, replacing: actor });
      case "mirror": return setFx(doc, { mirrored: !fxOf(doc).mirrored });
      case "stages": return openStagesRadial(actor, at);
      case "conditions": return openConditionsRadial(actor, at);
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

export function registerTokenMenus() {
  Hooks.on("controlToken", () => setTimeout(sync, 0));
  Hooks.on("canvasPan", position);
  Hooks.on("refreshToken", token => { if (menu?.token === token) position(); });
  Hooks.on("updateToken", doc => { if (menu?.token?.document === doc) render(menu.token); });
  Hooks.on("updateActor", actor => { if (menu?.token?.actor === actor && !menu.el.contains(document.activeElement)) render(menu.token); });
  Hooks.on("deleteToken", doc => { if (menu?.token?.document === doc) closeTokenMenu(); });
  Hooks.on("canvasTearDown", closeTokenMenu);
  Hooks.on("canvasReady", sync);
}
