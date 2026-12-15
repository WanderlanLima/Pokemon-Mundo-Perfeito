/**
 * Base dos menus em tela cheia (radiais): sobreposição escura, fecha com ESC, clique fora ou no centro.
 */
import { donutSlice, sliceCenter, slices } from "../rules/token-fx.mjs";
import { esc } from "./fx-common.mjs";

let current = null;

export function closeOverlay() {
  if (!current) return;
  const { el, onKey, onClose } = current;
  current = null;
  document.removeEventListener("keydown", onKey, true);
  el.classList.add("closing");
  setTimeout(() => el.remove(), 150);
  onClose?.();
}

/**
 * Abre uma sobreposição com conteúdo centrado em `at` (px da tela; padrão: centro da janela).
 * @returns {HTMLElement} o painel (para ligar os cliques)
 */
export function openOverlay(html, { at = null, className = "", onClose = null } = {}) {
  closeOverlay();
  const el = document.createElement("div");
  el.className = `pmp-radial-overlay ${className}`;
  const x = at?.x ?? window.innerWidth / 2, y = at?.y ?? window.innerHeight / 2;
  // Mantém o círculo inteiro na tela.
  const cx = Math.max(230, Math.min(window.innerWidth - 230, x));
  const cy = Math.max(230, Math.min(window.innerHeight - 230, y));
  el.innerHTML = `<div class="pmp-radial-panel" style="left:${cx}px;top:${cy}px">${html}</div>`;
  el.addEventListener("pointerdown", ev => { if (ev.target === el) closeOverlay(); });
  const onKey = ev => { if (ev.key === "Escape") { ev.stopPropagation(); ev.preventDefault(); closeOverlay(); } };
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  current = { el, onKey, onClose };
  return el.querySelector(".pmp-radial-panel");
}

/** Troca o conteúdo do painel aberto (nível 2 dos menus). */
export function replacePanel(html) {
  const panel = current?.el.querySelector(".pmp-radial-panel");
  if (panel) panel.innerHTML = html;
  return panel;
}

export const overlayOpen = () => !!current;

/**
 * SVG de rosca com fatias. slice: {id, label, sub, color, active, disabled, img}.
 * @returns {string}
 */
export function donutSVG(list, { size = 420, r0 = 80, r1 = 200, center = "" } = {}) {
  const c = size / 2;
  const geo = slices(list.length || 1);
  const parts = list.map((s, i) => {
    const { a0, a1 } = geo[i];
    const mid = sliceCenter(c, c, (r0 + r1) / 2, a0, a1);
    const cls = ["pmp-slice", s.active ? "active" : "", s.disabled ? "disabled" : "", s.cls ?? ""].join(" ");
    const img = s.img ? `<image href="${esc(s.img)}" x="${mid.x - 24}" y="${mid.y - 46}" width="48" height="48" class="${s.silhouette ? "silhouette" : ""}" preserveAspectRatio="xMidYMid meet"/>` : "";
    const ty = s.img ? mid.y + 14 : mid.y - (s.sub ? 6 : -4);
    return `<g class="${cls}" data-id="${esc(s.id)}" style="--slice:${s.color ?? "#6366f1"}">
      <path d="${donutSlice(c, c, r0, r1, a0, a1)}"/>
      ${img}
      <text x="${mid.x}" y="${ty}" class="label">${esc(s.label)}</text>
      ${s.sub ? `<text x="${mid.x}" y="${ty + 16}" class="sub">${esc(s.sub)}</text>` : ""}
      ${typeof s.extra === "function" ? s.extra(mid) : s.extra ?? ""}
    </g>`;
  }).join("");
  return `<svg class="pmp-donut" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${parts}${center}</svg>`;
}

/** Liga o clique das fatias. */
export function onSlices(panel, fn) {
  panel.querySelectorAll(".pmp-slice:not(.disabled)").forEach(g => g.addEventListener("click", ev => {
    ev.stopPropagation();
    fn(g.dataset.id, ev, g);
  }));
}
