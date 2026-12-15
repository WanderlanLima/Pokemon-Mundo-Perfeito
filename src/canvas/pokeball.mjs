/**
 * Menu radial da Pokébola: os Pokémon da equipe do Treinador (6 fatias) ou "Outros" (selvagens visíveis).
 * Liberar e recolher passam por releasePokemon / recallPokemon do sistema (troca, iniciativa, entrada,
 * armadilhas, prisões…); a Pokébola só escolhe a posição no mapa e toca as animações.
 */
import { SYSTEM_ID } from "../config.mjs";
import { page } from "../rules/token-fx.mjs";
import { openOverlay, replacePanel, donutSVG, onSlices, closeOverlay, fadeOverlay } from "./radial.mjs";
import { T, esc, hpOf, levelOf, teamOf, toScreen, fxToast } from "./fx-common.mjs";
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
  if (ok) {
    broadcastFx("recall", data);
    fxToast(T("PMP.TokenFx.recalled", { name: actor.name }));
  }
  return ok;
}

/** Posição: o usuário clica/toca no mapa (ESC ou botão direito cancela). Fantasma vermelho com o sprite. */
function pickPosition(actor) {
  return new Promise(resolve => {
    const gs = canvas.grid.size;
    const w = Math.max(1, Math.round(actor.prototypeToken?.width ?? 1));
    const h = Math.max(1, Math.round(actor.prototypeToken?.height ?? 1));
    const size = Math.max(w, h) * gs;
    const ghost = new PIXI.Container();
    ghost.eventMode = "none";
    const ring = ghost.addChild(new PIXI.Graphics());
    const r = size / 2;
    ring.beginFill(0xef4444, 0.1).drawCircle(0, 0, r).endFill();
    const dashes = 28;
    for (let i = 0; i < dashes; i++) {
      const a0 = (i / dashes) * Math.PI * 2, a1 = a0 + (Math.PI * 2 / dashes) * 0.55;
      ring.lineStyle(Math.max(2, gs / 40), 0xef4444, 0.95).moveTo(Math.cos(a0) * r, Math.sin(a0) * r).arc(0, 0, r, a0, a1);
    }
    const img = actor.prototypeToken?.texture?.src || actor.img;
    if (img) safe(() => {
      const sp = ghost.addChild(PIXI.Sprite.from(img));
      sp.anchor.set(0.5);
      sp.alpha = 0.75;
      const fit = () => { const k = (size * 0.8) / Math.max(sp.texture.width || 1, sp.texture.height || 1); sp.scale.set(k); };
      const base = sp.texture.baseTexture;
      if (!base || base.valid) fit(); else base.once?.("loaded", fit);
    });
    safe(() => canvas.interface.addChild(ghost));
    const label = document.createElement("div");
    label.className = "pmp-ghost";
    label.innerHTML = `<b>${esc(`${actor.name} (${T("PMP.TokenFx.lv")} ${levelOf(actor)})`.toUpperCase())}</b><span>${esc(T("PMP.TokenFx.placeClick"))}</span>`;
    document.body.appendChild(label);
    const toast = fxToast(T("PMP.TokenFx.placeHint", { name: actor.name }), { sticky: true });
    const snap = p => {
      const tl = canvas.grid.getTopLeftPoint ? canvas.grid.getTopLeftPoint({ x: p.x - ((w - 1) * gs) / 2, y: p.y - ((h - 1) * gs) / 2 }) : { x: Math.floor(p.x / gs) * gs, y: Math.floor(p.y / gs) * gs };
      return { x: tl.x, y: tl.y };
    };
    let last = null;
    const place = p => {
      last = snap(p);
      ghost.position.set(last.x + (w * gs) / 2, last.y + (h * gs) / 2);
      const sc = toScreen({ x: ghost.x, y: ghost.y + r });
      label.style.left = `${sc.x}px`;
      label.style.top = `${sc.y}px`;
    };
    // Ponto do mapa sob o cursor/dedo (coordenadas da janela → do canvas).
    const view = canvas.app.view;
    const toWorld = ev => {
      if (typeof canvas.canvasCoordinatesFromClient === "function") return canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
      const rect = view.getBoundingClientRect();
      return canvas.stage.worldTransform.applyInverse(new PIXI.Point(ev.clientX - rect.left, ev.clientY - rect.top));
    };
    const onMap = ev => ev.target === view || ev.target?.id === "board";
    // Os cliques são ouvidos direto no elemento do mapa, na fase de captura: chegam antes do Foundry
    // (que poderia consumi-los para selecionar/arrastar) e funcionam igual com mouse e toque.
    const move = ev => { if (onMap(ev)) safe(() => place(toWorld(ev))); };
    const down = ev => {
      if (!onMap(ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      if (ev.button === 2) return done(null);
      if (ev.button > 0) return;
      let at = null;
      safe(() => { at = snap(toWorld(ev)); });
      done(at);
    };
    const block = ev => { if (onMap(ev)) { ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); } };
    const key = ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(null); } };
    const pan = () => last && safe(() => place({ x: ghost.x, y: ghost.y }));
    const panHook = Hooks.on("canvasPan", pan);
    let finished = false;
    const done = val => {
      if (finished) return;
      finished = true;
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("contextmenu", block, true);
      document.removeEventListener("keydown", key, true);
      Hooks.off("canvasPan", panHook);
      safe(() => ghost.destroy({ children: true }));
      label.remove();
      toast.dismiss();
      document.body.classList.remove("pmp-placing");
      resolve(val);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("contextmenu", block, true);
    document.addEventListener("keydown", key, true);
    document.body.classList.add("pmp-placing");
    // Começa no centro da tela (no celular não há "passar o mouse").
    safe(() => {
      const rect = view.getBoundingClientRect();
      place(toWorld({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
    });
  });
}

/** Roda sem derrubar a escolha de posição (um erro de desenho não pode travar o clique). */
function safe(fn) {
  try { fn(); } catch (err) { console.error("PMP | Pokébola", err); }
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
    await new Promise(r => setTimeout(r, 700));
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
  fxToast(T("PMP.TokenFx.summoned", { name: actor.name }));
}

/* -------------------------------------------- */
/*  Roda                                        */
/* -------------------------------------------- */

/** Pokébola desenhada com as cores do Treinador. */
export function ballSVG(colors, { cx = 210, cy = 210, r = 64, id = "c" } = {}) {
  const band = colors.band ?? "#0b0f19";
  return `<g class="pmp-ball-core" data-close="1">
    <circle cx="${cx}" cy="${cy}" r="${r + 16}" class="hole"/>
    <g class="ball">
      <clipPath id="pmp-ball-${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
      <g clip-path="url(#pmp-ball-${id})">
        <rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r}" fill="${esc(colors.top)}"/>
        <rect x="${cx - r}" y="${cy}" width="${r * 2}" height="${r}" fill="${esc(colors.bottom)}"/>
        <rect x="${cx - r}" y="${cy - r * 0.09}" width="${r * 2}" height="${r * 0.18}" fill="${esc(band)}"/>
      </g>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#0b0f19" stroke-width="${r * 0.07}"/>
      <circle cx="${cx}" cy="${cy}" r="${r * 0.33}" fill="#f8fafc" stroke="#0b0f19" stroke-width="${r * 0.09}"/>
      <circle cx="${cx}" cy="${cy}" r="${r * 0.17}" class="pmp-ball-button"/>
    </g>
  </g>`;
}

function pokemonSlice(a, { others = false } = {}) {
  const hidden = others && !revealed(a);
  const hp = hpOf(a);
  const out = onField(a);
  const name = hidden ? (game.user.isGM ? `??? (${a.name})` : "???") : a.name;
  return {
    id: a.id, cls: `poke ${out ? "out" : ""} ${hidden ? "hidden" : ""}`, active: out,
    disabled: !a.isOwner && !game.user.isGM,
    extra: mid => {
      const pct = Math.max(0, Math.min(1, hp.value / hp.max));
      const x = mid.x, y = mid.y;
      const nm = name.length > 14 ? `${name.slice(0, 13)}…` : name;
      return `<image href="${esc(a.img)}" x="${x - 22}" y="${y - 64}" width="44" height="44" class="${hidden ? "silhouette" : ""}" preserveAspectRatio="xMidYMid meet"/>
        ${out ? `<circle cx="${x + 36}" cy="${y - 58}" r="5" class="pmp-onfield-dot"/>` : ""}
        <text x="${x}" y="${y - 6}" class="name">${esc(nm.toUpperCase())}</text>
        ${hidden ? "" : `<text x="${x}" y="${y + 8}" class="lv">${esc(T("PMP.TokenFx.lv"))} ${levelOf(a)}</text>
        <text x="${x - 38}" y="${y + 24}" class="hpk">HP</text><text x="${x + 38}" y="${y + 24}" class="hpv">${hp.value}/${hp.max}</text>
        <rect x="${x - 38}" y="${y + 28}" width="76" height="3" rx="1.5" class="bar-bg"/>
        <rect x="${x - 38}" y="${y + 28}" width="${76 * pct}" height="3" rx="1.5" class="bar ${pct >= 0.35 ? "ok" : "low"}"/>`}
        ${out ? `<g class="pmp-recall-chip" data-recall="${a.id}"><rect x="${x - 30}" y="${y + 38}" width="60" height="15" rx="3"/><text x="${x}" y="${y + 49}">⟲ ${esc(T("PMP.TokenFx.recallShort").toUpperCase())}</text></g>`
          : `<text x="${x}" y="${y + 50}" class="avail">${esc(T("PMP.TokenFx.available").toUpperCase())}</text>`}`;
    }
  };
}

const emptySlice = i => ({
  id: `empty-${i}`, cls: "empty",
  extra: mid => `<text x="${mid.x}" y="${mid.y - 2}" class="plus">+</text><text x="${mid.x}" y="${mid.y + 16}" class="add">${esc(T("PMP.TokenFx.addPokemon").toUpperCase())}</text>`
});

/**
 * Abre a Pokébola do Treinador.
 * @param {Actor} trainer
 * @param {object} o {replacing: Pokémon em campo a substituir}
 */
export function openPokeballWheel(trainer, { replacing = null } = {}) {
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
    // Vagas vazias completam a equipe de 6 (abrem a aba da equipe na ficha).
    if (state.tab === "trainer") while (list.length < 6) list.push(emptySlice(list.length));
    while (list.length < 6) list.push({ id: `none-${list.length}`, cls: "none", disabled: true, extra: () => "" });
    const tab = (id, key) => `<button type="button" data-tab="${id}" class="${state.tab === id ? "on" : ""}">${esc(T(key).toUpperCase())}</button>`;
    const pager = pg.pages > 1 ? `<div class="pager"><button type="button" data-page="-1">‹</button><span>${pg.index + 1}/${pg.pages}</span><button type="button" data-page="1">›</button></div>` : "";
    const sub = replacing ? T("PMP.TokenFx.replacing", { name: replacing.name }) : T("PMP.TokenFx.ballSub");
    const head = `<header class="pmp-ball-head">
      <span class="logo"><svg viewBox="0 0 120 120">${ballSVG(colors, { cx: 60, cy: 60, r: 44, id: "logo" }).replace('data-close="1"', "")}</svg></span>
      <div class="ttl"><b>${esc(T("PMP.TokenFx.ballTitle", { name: trainer.name }).toUpperCase())}</b><small>${esc(sub.toUpperCase())}</small></div>
      <div class="tabs">${tab("trainer", "PMP.TokenFx.trainer")}${tab("others", "PMP.TokenFx.others")}</div>
      ${trainer.isOwner ? `<button type="button" data-config class="gear ${state.config ? "on" : ""}"><i class="fa-solid fa-gear"></i></button>` : ""}
      ${state.config ? configHTML(colors) : ""}
    </header>`;
    const empty = !all.length && state.tab === "others" ? `<div class="pmp-ball-empty">${esc(T("PMP.TokenFx.noneHere"))}</div>` : "";
    const svg = donutSVG(list, { r0: 86, r1: 206, labelR: 148, gap: 0.012, offset: -Math.PI / 6, center: ballSVG(colors) });
    return `${head}<div class="pmp-ring pmp-ring-ball">${svg}${empty}</div>${pager}`;
  };

  const bind = panel => {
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
      fadeOverlay();
      try {
        await summon(a, { replacing });
      } catch (err) {
        console.error("PMP | Pokébola: falha ao invocar", err);
        ui.notifications.error(T("PMP.TokenFx.summonFailed", { name: a.name }));
      }
    });
  };

  bind(openOverlay(draw(), { className: "pmp-theme-ball" }));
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
