/**
 * Menu radial da Pokébola: os Pokémon da equipe do Treinador (6 fatias) ou "Outros" (selvagens visíveis).
 * Liberar e recolher passam por releasePokemon / recallPokemon do sistema (troca, iniciativa, entrada,
 * armadilhas, prisões…); a Pokébola só escolhe a posição no mapa e toca as animações.
 */
import { SYSTEM_ID } from "../config.mjs";
import { page } from "../rules/token-fx.mjs";
import { openOverlay, replacePanel, donutSVG, onSlices, closeOverlay } from "./radial.mjs";
import { T, esc, hpOf, levelOf, teamOf } from "./fx-common.mjs";
import { broadcastFx } from "./summon-fx.mjs";
import { onField, fieldToken, releasePokemon, recallPokemon } from "../helpers/switching.mjs";
import { gmRun, registerGMHandler } from "../helpers/socket.mjs";

export const BALL_PRESETS = {
  standard: { top: "#ef4444", bottom: "#f8fafc" },
  great: { top: "#2563eb", bottom: "#f8fafc" },
  ultra: { top: "#1f2937", bottom: "#f8fafc", band: "#facc15" },
  master: { top: "#7c3aed", bottom: "#f8fafc", band: "#ec4899" },
  safari: { top: "#65a30d", bottom: "#fef3c7" },
  premier: { top: "#f8fafc", bottom: "#f8fafc", band: "#ef4444" }
};

const ballColors = trainer => ({ ...BALL_PRESETS.standard, ...(trainer?.getFlag?.(SYSTEM_ID, "pokeball") ?? {}) });
const revealed = a => !!a.getFlag(SYSTEM_ID, "revealed");

/* -------------------------------------------- */
/*  Animações + regras do sistema               */
/* -------------------------------------------- */

function fxData(td) {
  const size = Math.max(td.width, td.height) * (td.parent?.grid?.size ?? canvas.grid.size);
  return { x: td.x + size / 2, y: td.y + size / 2, img: td.texture?.src, size, sceneId: td.parent?.id };
}

/** Recolher com a animação (o token some pelo fluxo do sistema). */
export async function recallWithFx(actor) {
  const td = fieldToken(actor);
  if (!td) return ui.notifications.warn(T("PMP.Switch.notOnField", { name: actor.name }));
  const data = fxData(td);
  const ok = await recallPokemon(actor);
  if (ok) broadcastFx("recall", data);
  return ok;
}

/** Posição: o usuário clica no mapa (ESC ou botão direito cancela). */
function pickPosition(actor) {
  return new Promise(resolve => {
    const gs = canvas.grid.size;
    const w = Math.max(1, Math.round(actor.prototypeToken?.width ?? 1));
    const h = Math.max(1, Math.round(actor.prototypeToken?.height ?? 1));
    const ghost = new PIXI.Graphics();
    ghost.lineStyle(3, 0xef4444, 0.9).beginFill(0xef4444, 0.15).drawRoundedRect(0, 0, w * gs, h * gs, 10).endFill();
    ghost.eventMode = "none";
    canvas.interface.addChild(ghost);
    const snap = p => {
      const tl = canvas.grid.getTopLeftPoint ? canvas.grid.getTopLeftPoint({ x: p.x - ((w - 1) * gs) / 2, y: p.y - ((h - 1) * gs) / 2 }) : { x: Math.floor(p.x / gs) * gs, y: Math.floor(p.y / gs) * gs };
      return { x: tl.x, y: tl.y };
    };
    const move = ev => { const p = snap(ev.getLocalPosition(canvas.stage)); ghost.position.set(p.x, p.y); };
    const done = val => {
      canvas.stage.off("pointermove", move);
      canvas.stage.off("pointerdown", down);
      document.removeEventListener("keydown", key, true);
      ghost.destroy();
      document.body.classList.remove("pmp-placing");
      resolve(val);
    };
    const down = ev => {
      if (ev.button === 2) return done(null);
      if (ev.button !== 0) return;
      ev.stopPropagation();
      done(snap(ev.getLocalPosition(canvas.stage)));
    };
    const key = ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(null); } };
    canvas.stage.on("pointermove", move);
    canvas.stage.on("pointerdown", down);
    document.addEventListener("keydown", key, true);
    document.body.classList.add("pmp-placing");
    ui.notifications.info(T("PMP.TokenFx.placeHint", { name: actor.name }));
  });
}

/** Libera na posição clicada (ou no lugar de quem é substituído) e anima. */
async function summon(actor, { replacing = null } = {}) {
  const scene = canvas.scene;
  if (!scene) return;
  if (scene.tokens.some(t => t.actorId === actor.id)) return ui.notifications.warn(T("PMP.Switch.alreadyOut", { name: actor.name }));
  let at;
  if (replacing) {
    const old = fieldToken(replacing);
    if (!old) return;
    at = { x: old.x, y: old.y };
    broadcastFx("recall", fxData(old));
    await new Promise(r => setTimeout(r, 350));
  } else {
    at = await pickPosition(actor);
    if (!at) return;
  }
  let ok = false;
  if (actor.system.details.trainer) ok = await releasePokemon(actor, replacing ? { at, replace: replacing } : { at });
  else {
    // Selvagem ("Outros"): só o Mestre põe em campo.
    await gmRun("pokeballPlace", { sceneId: scene.id, actorId: actor.id, x: at.x, y: at.y });
    ok = true;
  }
  if (!ok) return;
  if (actor.isOwner && !revealed(actor)) await actor.setFlag(SYSTEM_ID, "revealed", true);
  else if (!revealed(actor)) await gmRun("pokeballReveal", { actorId: actor.id });
  const gs = canvas.grid.size;
  const size = Math.max(actor.prototypeToken?.width ?? 1, actor.prototypeToken?.height ?? 1) * gs;
  broadcastFx("summon", { x: at.x + size / 2, y: at.y + size / 2, img: actor.prototypeToken?.texture?.src || actor.img, size, sceneId: scene.id });
}

/* -------------------------------------------- */
/*  Roda                                        */
/* -------------------------------------------- */

function ballSVG(colors) {
  const band = colors.band ?? "#0f172a";
  return `<g class="pmp-ball-core" data-close="1">
    <clipPath id="pmp-ball-clip"><circle cx="210" cy="210" r="70"/></clipPath>
    <g clip-path="url(#pmp-ball-clip)">
      <rect x="140" y="140" width="140" height="70" fill="${esc(colors.top)}"/>
      <rect x="140" y="210" width="140" height="70" fill="${esc(colors.bottom)}"/>
      <rect x="140" y="203" width="140" height="14" fill="${esc(band)}"/>
    </g>
    <circle cx="210" cy="210" r="70" fill="none" stroke="#0f172a" stroke-width="5"/>
    <circle cx="210" cy="210" r="22" fill="#f8fafc" stroke="#0f172a" stroke-width="6"/>
    <circle cx="210" cy="210" r="11" class="pmp-ball-button"/>
  </g>`;
}

function pokemonSlice(a, { others = false } = {}) {
  const hidden = others && !revealed(a);
  const hp = hpOf(a);
  const out = onField(a);
  const loyalty = a.system.details.effectiveLoyalty ?? a.system.details.loyalty ?? 0;
  const label = hidden ? (game.user.isGM ? `??? (${a.name})` : "???") : a.name;
  const sub = hidden ? "" : `Nv. ${levelOf(a)}${others ? "" : ` · ♥ ${loyalty > 0 ? "+" : ""}${loyalty}`}`;
  return {
    id: a.id, label: label.slice(0, 16), sub, img: a.img, silhouette: hidden, color: out ? "#16a34a" : "#ef4444", active: out,
    disabled: !a.isOwner && !game.user.isGM,
    extra: mid => {
      const pct = Math.max(0, Math.min(1, hp.value / hp.max));
      const bar = hidden ? "" : `<rect x="${mid.x - 30}" y="${mid.y + 36}" width="60" height="5" rx="2" fill="#000" opacity=".7"/><rect x="${mid.x - 30}" y="${mid.y + 36}" width="${60 * pct}" height="5" rx="2" fill="${pct >= 0.35 ? "#22c55e" : "#ef4444"}"/>`;
      const dot = out ? `<circle cx="${mid.x + 28}" cy="${mid.y - 40}" r="6" class="pmp-onfield-dot"/>
        <g class="pmp-recall-chip" data-recall="${a.id}"><rect x="${mid.x - 32}" y="${mid.y + 46}" width="64" height="18" rx="9"/><text x="${mid.x}" y="${mid.y + 59}">${esc(T("PMP.TokenFx.recallShort"))}</text></g>` : "";
      return bar + dot;
    }
  };
}

/**
 * Abre a Pokébola do Treinador.
 * @param {Actor} trainer
 * @param {object} o {at: ponto na tela, replacing: Pokémon em campo a substituir}
 */
export function openPokeballWheel(trainer, { at = null, replacing = null } = {}) {
  if (!trainer) return ui.notifications.warn(T("PMP.TokenFx.noTrainer"));
  const state = { tab: "trainer", page: 0, config: false };

  const listFor = () => {
    if (state.tab === "trainer") {
      return teamOf(trainer).filter(a => a.id !== replacing?.id && (!replacing || !onField(a)))
        .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name));
    }
    return game.actors.filter(a => a.type === "pokemon" && !a.system.details.trainer && a.testUserPermission(game.user, "LIMITED"))
      .sort((a, b) => a.name.localeCompare(b.name));
  };

  const draw = () => {
    const colors = ballColors(trainer);
    const all = listFor();
    const pg = page(all, state.page, 6);
    state.page = pg.index;
    const list = pg.items.map(a => pokemonSlice(a, { others: state.tab === "others" }));
    // Fatias vazias completam a equipe de 6 (abrem a aba da equipe).
    if (state.tab === "trainer") while (list.length < 6) list.push({ id: `empty-${list.length}`, label: T("PMP.TokenFx.addPokemon"), color: "#334155", cls: "empty" });
    if (!list.length) list.push({ id: "none", label: T("PMP.TokenFx.noneHere"), color: "#334155", disabled: true });
    const tabs = `<div class="pmp-ball-top">
      <button type="button" data-tab="trainer" class="${state.tab === "trainer" ? "on" : ""}">${esc(T("PMP.TokenFx.trainer"))}</button>
      <button type="button" data-tab="others" class="${state.tab === "others" ? "on" : ""}">${esc(T("PMP.TokenFx.others"))}</button>
      ${pg.pages > 1 ? `<button type="button" data-page="-1"><i class="fa-solid fa-chevron-left"></i></button><span>${pg.index + 1}/${pg.pages}</span><button type="button" data-page="1"><i class="fa-solid fa-chevron-right"></i></button>` : ""}
      ${trainer.isOwner ? `<button type="button" data-config class="gear"><i class="fa-solid fa-gear"></i></button>` : ""}
    </div>`;
    const title = replacing ? `<div class="pmp-ball-title">${esc(T("PMP.TokenFx.replacing", { name: replacing.name }))}</div>` : `<div class="pmp-ball-title">${esc(trainer.name)}</div>`;
    const config = state.config ? configHTML(colors) : "";
    return `<div class="pmp-radial pmp-pokeball">${tabs}${title}${donutSVG(list, { center: ballSVG(colors) })}${config}</div>`;
  };

  const bind = panel => {
    panel.querySelector("[data-close]")?.addEventListener("click", closeOverlay);
    panel.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => { state.tab = b.dataset.tab; state.page = 0; bind(replacePanel(draw())); }));
    panel.querySelectorAll("[data-page]").forEach(b => b.addEventListener("click", () => { state.page += Number(b.dataset.page); bind(replacePanel(draw())); }));
    panel.querySelector("[data-config]")?.addEventListener("click", () => { state.config = !state.config; bind(replacePanel(draw())); });
    bindConfig(panel, trainer, () => bind(replacePanel(draw())));
    panel.querySelectorAll("[data-recall]").forEach(g => g.addEventListener("click", async ev => {
      ev.stopPropagation();
      const a = game.actors.get(g.dataset.recall);
      closeOverlay();
      if (a) await recallWithFx(a);
    }));
    onSlices(panel, async id => {
      if (id.startsWith("empty")) {
        closeOverlay();
        const sheet = trainer.sheet;
        await sheet.render({ force: true });
        sheet.changeTab?.("team", "primary");
        return;
      }
      const a = game.actors.get(id);
      if (!a) return;
      if (onField(a)) return ui.notifications.info(T("PMP.Switch.alreadyOut", { name: a.name }));
      closeOverlay();
      await summon(a, { replacing });
    });
  };

  bind(openOverlay(draw(), { at, className: "pmp-theme-ball" }));
}

function configHTML(colors) {
  const presets = Object.keys(BALL_PRESETS).map(k => `<button type="button" data-preset="${k}" style="--top:${BALL_PRESETS[k].top};--bottom:${BALL_PRESETS[k].bottom}">${esc(T(`PMP.TokenFx.ball.${k}`))}</button>`).join("");
  return `<div class="pmp-ball-config">
    <label>${esc(T("PMP.TokenFx.ballTop"))} <input type="color" data-color="top" value="${esc(colors.top)}"></label>
    <label>${esc(T("PMP.TokenFx.ballBottom"))} <input type="color" data-color="bottom" value="${esc(colors.bottom)}"></label>
    <div class="presets">${presets}</div>
  </div>`;
}

function bindConfig(panel, trainer, redraw) {
  if (!trainer.isOwner) return;
  panel.querySelectorAll("[data-color]").forEach(inp => inp.addEventListener("change", async () => {
    await trainer.setFlag(SYSTEM_ID, "pokeball", { ...ballColors(trainer), [inp.dataset.color]: inp.value, band: null });
    redraw();
  }));
  panel.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", async () => {
    await trainer.setFlag(SYSTEM_ID, "pokeball", { band: null, ...BALL_PRESETS[b.dataset.preset] });
    redraw();
  }));
}

/* -------------------------------------------- */
/*  Mestre                                      */
/* -------------------------------------------- */

export function registerPokeball() {
  // Pokémon selvagem: o Mestre cria o token (sem duplicar na cena).
  registerGMHandler("pokeballPlace", async ({ sceneId, actorId, x, y }, userId) => {
    const scene = game.scenes.get(sceneId), actor = game.actors.get(actorId);
    const user = game.users.get(userId);
    if (!scene || !actor || (!user?.isGM && !actor.testUserPermission(user, "OWNER"))) return;
    if (scene.tokens.some(t => t.actorId === actor.id)) return;
    const td = await actor.getTokenDocument({ x, y, hidden: false });
    await scene.createEmbeddedDocuments("Token", [td.toObject()]);
  });
  registerGMHandler("pokeballReveal", async ({ actorId }, userId) => {
    const actor = game.actors.get(actorId);
    const user = game.users.get(userId);
    // Só quem pôs o Pokémon em campo (vê o ator) pode marcá-lo como revelado.
    if (actor && user && actor.testUserPermission(user, "LIMITED")) await actor.setFlag(SYSTEM_ID, "revealed", true);
  });
}
