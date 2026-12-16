/**
 * Menu radial da Pokébola: os Pokémon da equipe do Treinador (6 fatias) ou "Outros" (selvagens visíveis).
 * Liberar e recolher passam por releasePokemon / recallPokemon do sistema (troca, iniciativa, entrada,
 * armadilhas, prisões…); a Pokébola só escolhe a posição no mapa e toca as animações.
 */
import { SYSTEM_ID } from "../config.mjs";
import { page } from "../rules/token-fx.mjs";
import { toMeters } from "../rules/switching.mjs";
import { openOverlay, replacePanel, donutSVG, onSlices, closeOverlay, fadeOverlay, menuHead, bindHead } from "./radial.mjs";
import { T, esc, hpOf, levelOf, teamOf, toScreen, fxToast } from "./fx-common.mjs";
import { broadcastFx } from "./summon-fx.mjs";
import { onField, fieldToken, releasePokemon, recallPokemon } from "../helpers/switching.mjs";
import { gmRun, registerGMHandler } from "../helpers/socket.mjs";
import { BALLS, ballInfo, captureHasAdvantage } from "../rules/capture.mjs";
import { ballInventory, ballCount, customBalls, performCapture, captureBlocker, gottaCatchItem } from "../helpers/capture.mjs";

const STANDARD = BALLS[0].look;

/** Pokébolas do menu: todas do jogo + as do inventário fora do catálogo. */
const ballChoices = inv => [...BALLS, ...customBalls(inv)];

/** Pokébola escolhida pelo Treinador (a guardada, se ainda houver; senão a primeira do inventário). */
function selectedBall(trainer, inv) {
  const saved = trainer.getFlag?.(SYSTEM_ID, "ballType");
  if (saved && ballCount(inv, saved) > 0) return saved;
  return ballChoices(inv).find(b => ballCount(inv, b.id) > 0)?.id ?? saved ?? BALLS[0].id;
}
const lookOf = id => ballInfo(id)?.look ?? STANDARD;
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
    // "No mapa" = o ponto está sobre o elemento do mapa e não num botão/janela/barra do Foundry ou do sistema.
    // (Não depende de qual elemento recebeu o evento: no Foundry pode haver camadas transparentes por cima.)
    const onMap = ev => mapHit(ev, view);
    // Os toques chegam pelo interceptador global (installPicker): ponteiro, toque e mouse.
    const move = ev => { if (onMap(ev)) safe(() => place(toWorld(ev))); };
    const down = ev => {
      const hit = mapHit(ev, view, { log: true });
      console.info("PMP | Pokébola: toque", { evento: ev.type, alvo: ev.target, noMapa: hit, botao: ev.button, tipo: ev.pointerType });
      if (!hit) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      if (ev.button === 2) return done(null);
      if (ev.button > 0) return;
      let at = null;
      safe(() => { at = snap(toWorld(ev)); });
      if (!at) ui.notifications.error(T("PMP.TokenFx.placeFailed"));
      console.info("PMP | Pokébola: posição escolhida", at);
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
      setPicker(null);
      document.removeEventListener("keydown", key, true);
      Hooks.off("canvasPan", panHook);
      safe(() => ghost.destroy({ children: true }));
      label.remove();
      toast.dismiss();
      document.body.classList.remove("pmp-placing");
      resolve(val);
    };
    setPicker({ move, down, block });
    document.addEventListener("keydown", key, true);
    document.body.classList.add("pmp-placing");
    // Começa no centro da tela (no celular não há "passar o mouse").
    safe(() => {
      const rect = view.getBoundingClientRect();
      place(toWorld({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
    });
  });
}

/**
 * O ponto da janela está sobre o mapa? Percorre os elementos sob o ponto, do mais alto ao mais baixo:
 * camadas de tela cheia (contêineres transparentes do Foundry ou de módulos) são ignoradas; o que for
 * interativo e menor que a tela (botão, janela, barra, menu) antes do mapa recusa o toque.
 */
const UI = "button, a, input, select, textarea, label, .app, .application, .window-app, #sidebar, #hotbar, #controls, #scene-controls, #navigation, #scene-navigation, #players, #chat-notifications, #notifications, #context-menu, .pmp-throw-bar, .pmp-tm-bar, .pmp-radial-overlay, .pmp-token-menu, .pmp-tc";
export function mapHit(ev, view = canvas?.app?.view, { log = false } = {}) {
  if (!view) return false;
  const { clientX: x, clientY: y } = ev;
  const r = view.getBoundingClientRect();
  if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
  if (ev.target === view) return true;
  const vw = window.innerWidth, vh = window.innerHeight;
  const stack = document.elementsFromPoint(x, y);
  for (const el of stack) {
    if (el === view || el.id === "board") return true;
    if (el === document.body || el === document.documentElement) continue;
    if (el.closest?.(".pmp-radial-overlay, .pmp-tc")) return false;
    const b = el.getBoundingClientRect();
    const full = b.width >= vw * 0.9 && b.height >= vh * 0.9;
    if (full) continue;
    if (el.matches?.(UI) || el.closest?.(UI)) {
      if (log) console.info("PMP | Pokébola: toque fora do mapa", el, stack);
      return false;
    }
  }
  // O mapa não apareceu na pilha (algo cobre o canvas inteiro): vale a área do mapa.
  return true;
}

/* -------------------------------------------- */
/*  Interceptador de toques no mapa             */
/* -------------------------------------------- */

/*
 * No celular/tablet o Foundry ou módulos de toque (ex.: Touch VTT) ouvem os toques do canvas na janela,
 * em fase de captura, e os consomem: nossos ouvintes, registrados depois, nunca recebiam o toque (só os
 * toques sobre elementos nossos, como as etiquetas do Treinador, chegavam). Por isso os ouvintes ficam
 * registrados uma única vez, no carregamento do sistema (antes dos módulos), e ouvem ponteiro, toque e
 * mouse: o primeiro que chegar vale.
 */
let picker = null;
let swallowUntil = 0;
function setPicker(p) { picker = p; }

/** Normaliza toque/mouse/ponteiro para { clientX, clientY, button, pointerType, target, type }. */
function norm(ev) {
  const t = ev.changedTouches?.[0] ?? ev.touches?.[0];
  if (t) return wrap(ev, { clientX: t.clientX, clientY: t.clientY, button: 0, pointerType: "touch" });
  return wrap(ev, { clientX: ev.clientX, clientY: ev.clientY, button: ev.button ?? 0, pointerType: ev.pointerType ?? "mouse" });
}
function wrap(ev, o) {
  return Object.assign(o, {
    type: ev.type, target: ev.target, consumed: false,
    preventDefault() { if (ev.cancelable) ev.preventDefault(); },
    stopPropagation() { ev.stopPropagation(); },
    stopImmediatePropagation() { o.consumed = true; ev.stopImmediatePropagation(); }
  });
}
function onDownEvent(ev) {
  // Um toque gera vários eventos (pointerdown, touchstart, mousedown…): depois que um deles foi usado,
  // os seguintes do mesmo toque são engolidos (não chegam ao Foundry, nem depois que o seletor fechou).
  if (performance.now() < swallowUntil) {
    if (ev.cancelable) ev.preventDefault();
    ev.stopImmediatePropagation();
    return;
  }
  if (!picker) return;
  const e = norm(ev);
  picker.down(e);
  if (e.consumed) swallowUntil = performance.now() + 450;
}
function onMoveEvent(ev) { if (picker?.move) picker.move(norm(ev)); }
function onBlockEvent(ev) { if (picker?.block) picker.block(norm(ev)); }
let installed = false;
function installPicker() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const opt = { capture: true, passive: false };
  // Também o fim do toque, caso o início seja consumido por outro ouvinte registrado antes.
  for (const t of ["pointerdown", "touchstart", "mousedown", "pointerup", "touchend", "mouseup"]) window.addEventListener(t, onDownEvent, opt);
  for (const t of ["pointermove", "touchmove", "mousemove"]) window.addEventListener(t, onMoveEvent, opt);
  window.addEventListener("contextmenu", onBlockEvent, opt);
}
installPicker();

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
  console.info("PMP | Pokébola: liberando", actor.name, at);
  if (actor.system.details.trainer) ok = await releasePokemon(actor, replacing ? { at, replace: replacing } : { at });
  else {
    // Selvagem ("Outros"): só o Mestre põe em campo.
    await gmRun("pokeballPlace", { sceneId: scene.id, actorId: actor.id, x: at.x, y: at.y });
    ok = true;
  }
  console.info("PMP | Pokébola: resultado", ok);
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

/** Desenhos que diferenciam cada Pokébola (na metade de cima). */
function markSVG(look, cx, cy, r) {
  const c = esc(look.markColor ?? "#fff");
  const t = cy - r;
  switch (look.mark) {
    case "wings": return `<path d="M${cx - r * 0.95} ${cy - r * 0.35} L${cx - r * 0.55} ${t + r * 0.05} L${cx - r * 0.3} ${t + r * 0.18} L${cx - r * 0.62} ${cy - r * 0.2}Z M${cx + r * 0.95} ${cy - r * 0.35} L${cx + r * 0.55} ${t + r * 0.05} L${cx + r * 0.3} ${t + r * 0.18} L${cx + r * 0.62} ${cy - r * 0.2}Z" fill="${c}"/>`;
    case "ultra": return `<path d="M${cx - r * 0.62} ${t} v${r * 0.9} h${r * 0.28} v${-r * 0.5} h${r * 0.68} v${r * 0.5} h${r * 0.28} v${-r * 0.9}Z" fill="${c}"/>`;
    case "master": return `<circle cx="${cx - r * 0.55}" cy="${cy - r * 0.5}" r="${r * 0.2}" fill="${c}"/><circle cx="${cx + r * 0.55}" cy="${cy - r * 0.5}" r="${r * 0.2}" fill="${c}"/>
      <text x="${cx}" y="${cy - r * 0.42}" text-anchor="middle" font-size="${r * 0.55}" font-weight="900" fill="#fff" font-family="sans-serif">M</text>`;
    case "cross": return `<path d="M${cx - r * 0.12} ${t + r * 0.2} h${r * 0.24} v${r * 0.22} h${r * 0.22} v${r * 0.24} h${-r * 0.22} v${r * 0.22} h${-r * 0.24} v${-r * 0.22} h${-r * 0.22} v${-r * 0.24} h${r * 0.22}Z" fill="${c}"/>`;
    case "luxury": return `<rect x="${cx - r}" y="${cy - r * 0.32}" width="${r * 2}" height="${r * 0.12}" fill="${c}"/><rect x="${cx - r}" y="${cy - r * 0.55}" width="${r * 2}" height="${r * 0.06}" fill="#facc15"/>`;
    case "net": return Array.from({ length: 5 }, (_, i) => {
      const x = cx - r + (i + 0.5) * r * 0.4;
      return `<line x1="${x}" y1="${t}" x2="${x}" y2="${cy}" stroke="${c}" stroke-width="${r * 0.06}"/><line x1="${cx - r}" y1="${t + (i + 0.5) * r * 0.2}" x2="${cx + r}" y2="${t + (i + 0.5) * r * 0.2}" stroke="${c}" stroke-width="${r * 0.06}"/>`;
    }).join("");
    case "waves": return [0.35, 0.65].map(f => `<path d="M${cx - r} ${t + r * f} q${r * 0.25} ${-r * 0.18} ${r * 0.5} 0 t${r * 0.5} 0 t${r * 0.5} 0 t${r * 0.5} 0" fill="none" stroke="${c}" stroke-width="${r * 0.1}"/>`).join("");
    case "rings": return [0.75, 0.5, 0.25].map(f => `<path d="M${cx - r * f} ${cy} a${r * f} ${r * f} 0 0 1 ${r * f * 2} 0" fill="none" stroke="${c}" stroke-width="${r * 0.08}"/>`).join("");
    case "timer": return [-0.6, -0.2, 0.2, 0.6].map(f => `<rect x="${cx + r * f - r * 0.06}" y="${t}" width="${r * 0.12}" height="${r}" fill="${c}"/>`).join("");
    case "bolt": return `<path d="M${cx - r} ${t + r * 0.5} L${cx - r * 0.35} ${t + r * 0.25} L${cx - r * 0.2} ${t + r * 0.55} L${cx + r * 0.25} ${t + r * 0.15} L${cx + r} ${t + r * 0.45}" fill="none" stroke="${c}" stroke-width="${r * 0.14}"/>`;
    case "dusk": return `<path d="M${cx - r} ${cy - r * 0.3} Q${cx} ${t - r * 0.1} ${cx + r} ${cy - r * 0.3}" fill="none" stroke="${c}" stroke-width="${r * 0.12}"/>`;
    case "heavy": return `<rect x="${cx - r}" y="${cy - r * 0.42}" width="${r * 2}" height="${r * 0.14}" fill="${c}"/><rect x="${cx - r * 0.15}" y="${t}" width="${r * 0.3}" height="${r * 0.58}" fill="#334155"/>`;
    case "level": return `<path d="M${cx} ${t} A${r} ${r} 0 0 0 ${cx - r} ${cy} H${cx}Z" fill="${c}"/>`;
    case "lure": return `<path d="M${cx - r} ${cy - r * 0.5} L${cx} ${t + r * 0.1} L${cx + r} ${cy - r * 0.5}" fill="none" stroke="${c}" stroke-width="${r * 0.12}"/>`;
    case "hearts": return [[-0.45, -0.5], [0.45, -0.5], [0, -0.72]].map(([dx, dy]) => {
      const x = cx + r * dx, y = cy + r * dy, k = r * 0.16;
      return `<path d="M${x} ${y + k} l${-k} ${-k} a${k * 0.55} ${k * 0.55} 0 0 1 ${k} ${-k * 0.6} a${k * 0.55} ${k * 0.55} 0 0 1 ${k} ${k * 0.6}Z" fill="${c}"/>`;
    }).join("");
    case "moon": return `<path d="M${cx + r * 0.1} ${t + r * 0.15} a${r * 0.32} ${r * 0.32} 0 1 0 ${r * 0.3} ${r * 0.55} a${r * 0.26} ${r * 0.26} 0 1 1 ${-r * 0.3} ${-r * 0.55}Z" fill="${c}"/>`;
    case "beast": return [[-0.55, -0.45], [0, -0.7], [0.55, -0.45], [-0.25, -0.2], [0.25, -0.2]].map(([dx, dy]) => `<circle cx="${cx + r * dx}" cy="${cy + r * dy}" r="${r * 0.11}" fill="${c}"/>`).join("");
    default: return "";
  }
}

/** Pokébola desenhada (visual do tipo escolhido). `action`: atributo de clique (data-throw…) ou "" (enfeite). */
export function ballSVG(look = STANDARD, { cx = 210, cy = 210, r = 64, id = "c", action = "", badge = "", hole = true } = {}) {
  const band = look.band ?? "#0b0f19";
  return `<g class="pmp-ball-core" ${action}>
    ${hole ? `<circle cx="${cx}" cy="${cy}" r="${r + 16}" class="hole"/>` : ""}
    <g class="ball">
      <clipPath id="pmp-ball-${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
      <g clip-path="url(#pmp-ball-${id})">
        <rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r}" fill="${esc(look.top)}"/>
        <rect x="${cx - r}" y="${cy}" width="${r * 2}" height="${r}" fill="${esc(look.bottom)}"/>
        ${markSVG(look, cx, cy, r)}
        <rect x="${cx - r}" y="${cy - r * 0.09}" width="${r * 2}" height="${r * 0.18}" fill="${esc(band)}"/>
      </g>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#0b0f19" stroke-width="${r * 0.07}"/>
      <circle cx="${cx}" cy="${cy}" r="${r * 0.33}" fill="#f8fafc" stroke="#0b0f19" stroke-width="${r * 0.09}"/>
      <circle cx="${cx}" cy="${cy}" r="${r * 0.17}" class="pmp-ball-button"/>
    </g>
    ${badge ? `<g class="pmp-ball-badge"><rect x="${cx - 24}" y="${cy + r - 8}" width="48" height="20" rx="10"/><text x="${cx}" y="${cy + r + 6}">${esc(badge)}</text></g>` : ""}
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
  // Abas: "Treinador" (a equipe, na roda) e "Pokébolas" (escolher a Pokébola do arremesso). Engrenagem: escala.
  const state = { tab: "trainer", page: 0, gear: false };

  const listFor = () => teamOf(trainer).filter(a => a.id !== replacing?.id && (!replacing || !onField(a)))
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name));

  const draw = () => {
    const inv = ballInventory(trainer);
    const current = selectedBall(trainer, inv);
    const qty = ballCount(inv, current);
    const sub = replacing ? T("PMP.TokenFx.replacing", { name: replacing.name }) : T("PMP.TokenFx.ballSub");
    const head = menuHead({
      logo: `<svg viewBox="0 0 120 120">${ballSVG(STANDARD, { cx: 60, cy: 60, r: 44, id: "logo" })}</svg>`,
      title: T("PMP.TokenFx.ballTitle", { name: trainer.name }), sub,
      tabs: [
        { id: "trainer", label: T("PMP.TokenFx.trainer"), on: state.tab === "trainer" },
        { id: "balls", label: T("PMP.TokenFx.ballsTab"), on: state.tab === "balls" }
      ],
      gearOn: state.gear
    });
    if (state.tab === "balls") return `${head}${pickerHTML(inv, current, trainer.isOwner)}`;
    const all = listFor();
    const pg = page(all, state.page, 6);
    state.page = pg.index;
    const list = pg.items.map(a => pokemonSlice(a));
    // Vagas vazias completam a equipe de 6 (abrem a aba da equipe na ficha).
    while (list.length < 6) list.push(emptySlice(list.length));
    const pager = pg.pages > 1 ? `<div class="pager"><button type="button" data-page="-1">‹</button><span>${pg.index + 1}/${pg.pages}</span><button type="button" data-page="1">›</button></div>` : "";
    // Centro: a Pokébola escolhida; tocar nela arremessa num Pokémon do mapa (captura).
    const name = ballChoices(inv).find(b => b.id === current)?.name ?? "";
    const center = ballSVG(lookOf(current), { action: `data-throw="${esc(current)}"`, badge: `×${qty}` })
      .replace('class="pmp-ball-core"', `class="pmp-ball-core ${qty ? "" : "empty"}"`)
      .replace("<g class=\"ball\">", `<title>${esc(T(qty ? "PMP.Capture.centerHint" : "PMP.Capture.noneOf", { ball: name }))}</title><g class="ball">`);
    const svg = donutSVG(list, { r0: 86, r1: 206, labelR: 148, gap: 0.012, offset: -Math.PI / 6, center });
    return `${head}<div class="pmp-ring pmp-ring-ball">${svg}</div>${pager}`;
  };

  const bind = panel => {
    panel.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => { state.tab = b.dataset.tab; state.page = 0; bind(replacePanel(draw())); }));
    panel.querySelectorAll("[data-page]").forEach(b => b.addEventListener("click", () => { state.page += Number(b.dataset.page); bind(replacePanel(draw())); }));
    bindHead(panel, { toggle: () => { state.gear = !state.gear; bind(replacePanel(draw())); } });
    // Aba Pokébolas: escolher volta para a roda, com a nova Pokébola no centro.
    panel.querySelectorAll("[data-ball]").forEach(b => b.addEventListener("click", async () => {
      if (b.disabled || !trainer.isOwner) return;
      await trainer.setFlag(SYSTEM_ID, "ballType", b.dataset.ball);
      state.tab = "trainer";
      bind(replacePanel(draw()));
    }));
    panel.querySelector("[data-throw]")?.addEventListener("click", ev => {
      ev.stopPropagation();
      const inv = ballInventory(trainer);
      const id = ev.currentTarget.dataset.throw;
      const item = inv[id]?.[0];
      if (!item) return ui.notifications.warn(T("PMP.Capture.noneOf", { ball: ballChoices(inv).find(b => b.id === id)?.name ?? "" }));
      if (!trainer.isOwner) return;
      closeOverlay();
      throwFlow(trainer, item).catch(err => {
        console.error("PMP | Pokébola: falha no arremesso", err);
        ui.notifications.error(T("PMP.Capture.failed"));
      });
    });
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

  bind(openOverlay(draw(), { className: "pmp-theme-ball", footer: "PMP.TokenFx.exitHintBall" }));
}

/** Seletor de Pokébolas: todas as do jogo; só as que o Treinador tem ficam habilitadas (com a quantidade). */
function pickerHTML(inv, current, editable = true) {
  const cards = ballChoices(inv).map((b, i) => {
    const n = ballCount(inv, b.id);
    const fx = b.custom ? "" : T(`PMP.Balls.${b.id}`);
    return `<button type="button" data-ball="${esc(b.id)}" class="${b.id === current ? "on" : ""} ${n ? "" : "none"}" ${n ? "" : "disabled"} title="${esc(`${b.name} — ${fx}`)}">
      <svg viewBox="0 0 60 60">${ballSVG(b.look, { cx: 30, cy: 30, r: 24, id: `pk${i}`, hole: false })}</svg>
      <span class="nm">${esc(b.name)}</span><span class="qty">×${n}</span>
      <span class="fx">${esc(fx)}</span>
    </button>`;
  }).join("");
  return `<div class="pmp-ball-grid">
    <div class="hd"><b>${esc(T("PMP.Capture.pickerTitle").toUpperCase())}</b><small>${esc(T(editable ? "PMP.Capture.pickerHint" : "PMP.TokenFx.notOwner"))}</small></div>
    <div class="grid">${cards}</div>
  </div>`;
}

/* -------------------------------------------- */
/*  Arremessar (captura)                        */
/* -------------------------------------------- */

/** O usuário toca no Pokémon selvagem do mapa (ESC ou "Cancelar" desiste). Devolve o TokenDocument. */
function pickTarget(trainer, ball) {
  return pickMapToken({
    icon: `<svg viewBox="0 0 60 60">${ballSVG(lookOf(selectedBall(trainer, ballInventory(trainer))), { cx: 30, cy: 30, r: 24, id: "bar", hole: false })}</svg>`,
    text: T("PMP.Capture.pickTarget", { ball: ball.name }),
    accept: t => t.actor?.type === "pokemon",
    blocked: t => captureBlocker(trainer, t.actor)
  });
}

/**
 * O usuário toca num token do mapa (ESC ou "Cancelar" desiste). Retícula ciano sobre o token aceito
 * (cinza se bloqueado); fora de um token aceito o mapa segue normal. Devolve o TokenDocument ou null.
 * o: {icon: HTML, text, accept(token) → bool, blocked(token) → mensagem|null}
 */
export function pickMapToken({ icon = "", text = "", accept = () => true, blocked = () => null } = {}) {
  return new Promise(resolve => {
    const view = canvas.app.view;
    const toWorld = ev => {
      if (typeof canvas.canvasCoordinatesFromClient === "function") return canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
      const rect = view.getBoundingClientRect();
      return canvas.stage.worldTransform.applyInverse(new PIXI.Point(ev.clientX - rect.left, ev.clientY - rect.top));
    };
    // "No mapa" = o ponto está sobre o elemento do mapa e não num botão/janela/barra do Foundry ou do sistema.
    const onMap = ev => mapHit(ev, view);
    const tokenAt = p => [...(canvas.tokens?.placeables ?? [])].reverse().find(t => t.visible && t.actor && accept(t)
      && p.x >= t.x && p.y >= t.y && p.x <= t.x + t.w && p.y <= t.y + t.h) ?? null;
    const reticle = new PIXI.Graphics();
    reticle.eventMode = "none";
    safe(() => canvas.interface.addChild(reticle));
    const mark = t => safe(() => {
      reticle.clear();
      if (!t) return;
      const c = blocked(t) ? 0x64748b : 0x22d3ee;
      const r = Math.max(t.w, t.h) * 0.62;
      reticle.lineStyle(Math.max(2, r / 18), c, 0.95).drawCircle(t.center.x, t.center.y, r);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        reticle.moveTo(t.center.x + Math.cos(a) * r * 0.8, t.center.y + Math.sin(a) * r * 0.8).lineTo(t.center.x + Math.cos(a) * r * 1.2, t.center.y + Math.sin(a) * r * 1.2);
      }
    });
    const bar = document.createElement("div");
    bar.className = "pmp-throw-bar";
    bar.innerHTML = `${icon}<span>${esc(text)}</span><button type="button">${esc(T("PMP.Capture.cancel"))}</button>`;
    document.body.appendChild(bar);
    bar.querySelector("button").addEventListener("click", () => done(null));
    const move = ev => { if (onMap(ev)) safe(() => mark(tokenAt(toWorld(ev)))); };
    const down = ev => {
      if (!onMap(ev) || ev.button !== 0) return;
      let t = null;
      safe(() => { t = tokenAt(toWorld(ev)); });
      if (!t) return; // fora de um token aceito: o mapa continua funcionando (arrastar, selecionar).
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      const why = blocked(t);
      if (why) return ui.notifications.warn(why);
      done(t.document);
    };
    const key = ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(null); } };
    let finished = false;
    const done = val => {
      if (finished) return;
      finished = true;
      setPicker(null);
      document.removeEventListener("keydown", key, true);
      safe(() => reticle.destroy());
      bar.remove();
      document.body.classList.remove("pmp-placing");
      resolve(val);
    };
    setPicker({ move, down });
    document.addEventListener("keydown", key, true);
    document.body.classList.add("pmp-placing");
  });
}

/**
 * Escolhe um ponto do mapa (Teleport, reposicionar áreas). Mostra o alcance ao redor de `origin`
 * (coordenadas do canvas) e recusa pontos fora dele. Devolve {x, y} ou null (Cancelar/ESC).
 * @param {object} o {icon, text, origin: {x,y}, rangeM: alcance em metros (0 = sem limite), metersOf(a, b)}
 */
export function pickMapPoint({ icon = "", text = "", origin = null, rangeM = 0, metersOf = null } = {}) {
  return new Promise(resolve => {
    const view = canvas.app.view;
    const toWorld = ev => {
      if (typeof canvas.canvasCoordinatesFromClient === "function") return canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
      const rect = view.getBoundingClientRect();
      return canvas.stage.worldTransform.applyInverse(new PIXI.Point(ev.clientX - rect.left, ev.clientY - rect.top));
    };
    const inRange = p => !origin || !rangeM || !metersOf || metersOf(origin, p) <= rangeM + 0.01;
    const gfx = new PIXI.Graphics();
    gfx.eventMode = "none";
    safe(() => canvas.interface.addChild(gfx));
    const unitPx = (() => { try { return canvas.dimensions.distancePixels ?? (canvas.grid.size / canvas.grid.distance); } catch { return 1; } })();
    const perMeter = (() => { try { return 1 / (toMeters(1, canvas.scene.grid.units) || 1); } catch { return 1; } })();
    const draw = p => safe(() => {
      gfx.clear();
      if (origin && rangeM) gfx.lineStyle(3, 0x22d3ee, 0.7).beginFill(0x22d3ee, 0.06).drawCircle(origin.x, origin.y, rangeM * perMeter * unitPx).endFill();
      if (p) {
        const ok = inRange(p);
        const r = canvas.grid.size * 0.45;
        gfx.lineStyle(3, ok ? 0x22d3ee : 0x64748b, 0.95).drawCircle(p.x, p.y, r);
        gfx.moveTo(p.x - r * 1.3, p.y).lineTo(p.x + r * 1.3, p.y).moveTo(p.x, p.y - r * 1.3).lineTo(p.x, p.y + r * 1.3);
      }
    });
    draw(null);
    const bar = document.createElement("div");
    bar.className = "pmp-throw-bar";
    bar.innerHTML = `${icon}<span>${esc(text)}</span><button type="button">${esc(T("PMP.Capture.cancel"))}</button>`;
    document.body.appendChild(bar);
    bar.querySelector("button").addEventListener("click", () => done(null));
    const move = ev => { if (mapHit(ev, view)) { let p = null; safe(() => { p = toWorld(ev); }); draw(p); } };
    const down = ev => {
      if (!mapHit(ev, view) || ev.button > 0) return;
      let p = null;
      safe(() => { p = toWorld(ev); });
      if (!p) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      if (!inRange(p)) { draw(p); return ui.notifications.warn(T("PMP.FieldFx.outOfRange", { n: rangeM })); }
      done({ x: p.x, y: p.y });
    };
    const key = ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(null); } };
    let finished = false;
    const done = val => {
      if (finished) return;
      finished = true;
      setPicker(null);
      document.removeEventListener("keydown", key, true);
      safe(() => gfx.destroy());
      bar.remove();
      document.body.classList.remove("pmp-placing");
      resolve(val);
    };
    setPicker({ move, down });
    document.addEventListener("keydown", key, true);
    document.body.classList.add("pmp-placing");
  });
}

/** Escolhe o alvo e arremessa: o teste de captura e os efeitos da Pokébola são automáticos. */
async function throwFlow(trainer, ball) {
  const td = await pickTarget(trainer, ball);
  if (!td) return;
  // Tenho que Pegar Todos (Colecionador 5): vantagem 1×/descanso longo, se o alvo não der vantagem.
  let gotta = false;
  const gc = gottaCatchItem(trainer);
  if (gc && !captureHasAdvantage([...td.actor.statuses])) {
    gotta = await foundry.applications.api.DialogV2.confirm({
      window: { title: gc.name }, rejectClose: false,
      content: `<p>${esc(T("PMP.Capture.useGotta", { feature: gc.name, uses: gc.system.uses.value }))}</p>`
    }) === true;
  }
  return performCapture(trainer, td, ball, { gotta });
}

/* -------------------------------------------- */
/*  Mestre                                      */
/* -------------------------------------------- */

export function registerPokeball() {
  installPicker();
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
