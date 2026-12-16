/**
 * Base dos menus em tela cheia (Pokébola, Estágios, Condições): fundo escuro, painel central que se
 * adapta à tela (o círculo usa o menor lado da janela), entrada com giro 3D, troca de nível animada.
 * Fecha com ESC, com toque em qualquer área que não seja um controle (fatia, botão, painel) ou no centro.
 * Escala: configuração do cliente "menuScale" (engrenagem dos menus), aplicada em --pmp-menu-scale.
 */
import { SYSTEM_ID } from "../config.mjs";
import { donutSlice, sliceCenter, slices } from "../rules/token-fx.mjs";
import { esc, T } from "./fx-common.mjs";

/** Toques nestes elementos não fecham o menu. */
const KEEP_OPEN = ".pmp-slice:not(.none):not(.disabled), .pmp-ball-core, .pmp-radial-core, button, input, select, label, a, .pmp-ball-grid, .pmp-rcard, .pmp-scale-panel, .pmp-ball-head .tabs, .pager";

/** Dois controles: "menuScale" (cabeçalho, abas, textos) e "ringScale" (tamanho do círculo). */
export const SCALES = {
  menuScale: { min: 0.6, max: 1.6, step: 0.05, css: "--pmp-menu-scale", label: "scaleMenus" },
  ringScale: { min: 0.5, max: 1.6, step: 0.05, css: "--pmp-ring-scale", label: "scaleRing" }
};
export const SCALE = SCALES.menuScale;
const scaleOf = key => { try { return Number(game.settings.get(SYSTEM_ID, key)) || 1; } catch { return 1; } };
export const menuScale = () => scaleOf("menuScale");
export const ringScale = () => scaleOf("ringScale");

let current = null;

export function closeOverlay() {
  if (!current) return;
  const { el, onKey, onClose } = current;
  current = null;
  document.removeEventListener("keydown", onKey, true);
  el.classList.add("closing");
  setTimeout(() => el.remove(), 260);
  onClose?.();
}

/**
 * Abre a sobreposição.
 * @param {string} html conteúdo do painel
 * @param {object} o {className, onClose, footer: mostra "ESC ou centro para sair" (ou a chave de outro texto)}
 * @returns {HTMLElement} o painel
 */
export function openOverlay(html, { className = "", onClose = null, footer = true } = {}) {
  closeOverlay();
  const el = document.createElement("div");
  el.className = `pmp-radial-overlay ${className}`;
  el.innerHTML = `<div class="pmp-radial-panel">${html}</div>${footer ? exitHint(typeof footer === "string" ? footer : undefined) : ""}`;
  el.style.setProperty("--pmp-menu-scale", menuScale());
  el.style.setProperty("--pmp-ring-scale", ringScale());
  el.addEventListener("pointerdown", ev => { if (!ev.target.closest(KEEP_OPEN)) closeOverlay(); });
  for (const ev of ["wheel", "contextmenu"]) el.addEventListener(ev, e => e.stopPropagation());
  const onKey = ev => { if (ev.key === "Escape") { ev.stopPropagation(); ev.preventDefault(); closeOverlay(); } };
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  current = { el, onKey, onClose };
  return el.querySelector(".pmp-radial-panel");
}

const exitHint = (key = "PMP.TokenFx.exitHint") => `<div class="pmp-radial-exit">${T(key).replace("ESC", "<kbd>ESC</kbd>")}</div>`;

/** Troca o conteúdo do painel aberto (nível 2 dos menus), com animação. */
export function replacePanel(html) {
  const panel = current?.el.querySelector(".pmp-radial-panel");
  if (!panel) return null;
  panel.innerHTML = html;
  panel.classList.remove("swap");
  void panel.offsetWidth;
  panel.classList.add("swap");
  return panel;
}

/** Esconde a sobreposição sem fechar a lógica (ex.: escolher posição no mapa). */
export function fadeOverlay() {
  const el = current?.el;
  closeOverlay();
  el?.classList.add("to-map");
}

export const overlayOpen = () => !!current;

/**
 * SVG de rosca com fatias (viewBox fixo, tamanho real pelo CSS: cabe em qualquer tela).
 * slice: {id, label, sub, icon, img, silhouette, cls, extra(mid, slice) → string}
 * o: {size, r0, r1, center, gap, offset, labelR}
 */
export function donutSVG(list, { size = 420, r0 = 80, r1 = 200, center = "", gap = 0, offset = 0, labelR = null } = {}) {
  const c = size / 2;
  const geo = slices(list.length || 1, gap, offset);
  const rr = labelR ?? (r0 + r1) / 2;
  const parts = list.map((s, i) => {
    const { a0, a1 } = geo[i];
    const mid = sliceCenter(c, c, rr, a0, a1);
    const cls = ["pmp-slice", s.active ? "active" : "", s.disabled ? "disabled" : "", s.cls ?? ""].join(" ");
    const inner = typeof s.extra === "function" ? s.extra(mid, s) : defaultContent(mid, s);
    return `<g class="${cls}" data-id="${esc(s.id)}"${s.style ? ` style="${esc(s.style)}"` : ""}><path d="${donutSlice(c, c, r0, r1, a0, a1)}"/>${inner}</g>`;
  }).join("");
  return `<svg class="pmp-donut" viewBox="0 0 ${size} ${size}" preserveAspectRatio="xMidYMid meet">${parts}${center}</svg>`;
}

function defaultContent(mid, s) {
  const icon = s.icon ? `<text x="${mid.x}" y="${mid.y - 8}" class="icon">${esc(s.icon)}</text>` : "";
  const ty = s.icon ? mid.y + 14 : mid.y;
  return `${icon}<text x="${mid.x}" y="${ty}" class="label">${esc(s.label)}</text>${s.sub ?? ""}`;
}

/** Centro do círculo: "ATIVO / nome / legenda" (clicar fecha). */
export function coreSVG(name, caption, { size = 420, r = 74, img = "" } = {}) {
  const c = size / 2;
  const nm = String(name ?? "").length > 14 ? `${String(name).slice(0, 13)}…` : name;
  if (img) {
    // Com retrato: imagem no alto do disco, nome e legenda embaixo.
    return `<g class="pmp-radial-core" data-close="1">
      <circle cx="${c}" cy="${c}" r="${r + 10}" class="halo"/>
      <circle cx="${c}" cy="${c}" r="${r}" class="disc"/>
      <image href="${esc(img)}" x="${c - 30}" y="${c - 58}" width="60" height="60" preserveAspectRatio="xMidYMid meet"/>
      <text x="${c}" y="${c + 18}" class="n">${esc(String(nm).toUpperCase())}</text>
      <line x1="${c - 34}" y1="${c + 28}" x2="${c + 34}" y2="${c + 28}"/>
      <text x="${c}" y="${c + 44}" class="c">${esc(caption)}</text>
    </g>`;
  }
  return `<g class="pmp-radial-core" data-close="1">
    <circle cx="${c}" cy="${c}" r="${r + 10}" class="halo"/>
    <circle cx="${c}" cy="${c}" r="${r}" class="disc"/>
    <text x="${c}" y="${c - 22}" class="k">${esc(T("PMP.TokenFx.active"))}</text>
    <text x="${c}" y="${c + 4}" class="n">${esc(String(nm).toUpperCase())}</text>
    <line x1="${c - 34}" y1="${c + 18}" x2="${c + 34}" y2="${c + 18}"/>
    <text x="${c}" y="${c + 38}" class="c">${esc(caption)}</text>
  </g>`;
}

/** Liga o clique das fatias. */
export function onSlices(panel, fn) {
  panel.querySelectorAll(".pmp-slice:not(.disabled)").forEach(g => g.addEventListener("click", ev => {
    if (ev.target.closest("[data-recall]")) return;
    ev.stopPropagation();
    fn(g.dataset.id, ev, g);
  }));
  panel.querySelector("[data-close]")?.addEventListener("click", closeOverlay);
}

/**
 * Cabeçalho comum (estilo da Pokébola): logo, título/legenda, abas e engrenagem.
 * o: {logo: SVG/HTML, title, sub, tabs: [{id, label, on, badge}], gear: bool, gearOn: bool, extra: HTML depois do cabeçalho}
 */
export function menuHead({ logo = "", title = "", sub = "", tabs = [], gear = true, gearOn = false, extra = "" } = {}) {
  const tab = t => `<button type="button" data-tab="${esc(t.id)}" class="${t.on ? "on" : ""}">${esc(String(t.label).toUpperCase())}${t.badge ? ` <b class="badge">${esc(t.badge)}</b>` : ""}</button>`;
  return `<header class="pmp-ball-head">
    <span class="logo">${logo}</span>
    <div class="ttl"><b>${esc(String(title).toUpperCase())}</b>${sub ? `<small>${esc(String(sub).toUpperCase())}</small>` : ""}</div>
    ${tabs.length ? `<div class="tabs">${tabs.map(tab).join("")}</div>` : ""}
    ${gear ? `<button type="button" data-gear class="gear ${gearOn ? "on" : ""}" data-tooltip="${esc(T("PMP.TokenFx.menuScale"))}"><i class="fa-solid fa-gear"></i></button>` : ""}
    ${gearOn ? scalePanelHTML() : ""}${extra}
  </header>`;
}

/** Painel da engrenagem: escala dos menus e tamanho do círculo. */
export function scalePanelHTML() {
  const row = key => {
    const o = SCALES[key], v = scaleOf(key);
    return `<div class="sc" data-scale-key="${key}">
      <div class="hd"><b>${esc(T(`PMP.TokenFx.${o.label}`).toUpperCase())}</b><small>${esc(T(`PMP.TokenFx.${o.label}Hint`))}</small></div>
      <div class="row"><button type="button" data-scale-step="-1">−</button>
        <input type="range" min="${o.min}" max="${o.max}" step="${o.step}" value="${v}" data-scale>
        <button type="button" data-scale-step="1">+</button><output>${Math.round(v * 100)}%</output></div>
    </div>`;
  };
  return `<div class="pmp-scale-panel">
    <div class="hd"><b>${esc(T("PMP.TokenFx.menuScale").toUpperCase())}</b><small>${esc(T("PMP.TokenFx.menuScaleHint"))}</small></div>
    ${row("menuScale")}${row("ringScale")}
    <button type="button" class="reset" data-scale-reset>${esc(T("PMP.TokenFx.menuScaleReset"))}</button>
  </div>`;
}

/** Liga a engrenagem (abre/fecha o painel via `toggle`) e os controles de escala (aplicam ao vivo e gravam ao soltar). */
export function bindHead(panel, { toggle } = {}) {
  panel.querySelector("[data-gear]")?.addEventListener("click", ev => { ev.stopPropagation(); toggle?.(); });
  const rows = [...panel.querySelectorAll(".pmp-scale-panel [data-scale-key]")];
  const appliers = rows.map(rowEl => {
    const key = rowEl.dataset.scaleKey, o = SCALES[key];
    const range = rowEl.querySelector("[data-scale]"), out = rowEl.querySelector("output");
    const apply = (v, save) => {
      v = Math.round(Math.min(o.max, Math.max(o.min, Math.round(Number(v) / o.step) * o.step)) * 100) / 100;
      range.value = v;
      if (out) out.textContent = `${Math.round(v * 100)}%`;
      current?.el.style.setProperty(o.css, v);
      if (save) game.settings.set(SYSTEM_ID, key, v);
    };
    range.addEventListener("input", () => apply(range.value, false));
    range.addEventListener("change", () => apply(range.value, true));
    rowEl.querySelectorAll("[data-scale-step]").forEach(b => b.addEventListener("click", () => apply(Number(range.value) + Number(b.dataset.scaleStep) * o.step, true)));
    return apply;
  });
  panel.querySelector("[data-scale-reset]")?.addEventListener("click", () => appliers.forEach(a => a(1, true)));
}
