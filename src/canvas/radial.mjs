/**
 * Base dos menus em tela cheia (Pokébola, Estágios, Condições): fundo escuro, painel central que se
 * adapta à tela (o círculo usa o menor lado da janela), entrada com giro 3D, troca de nível animada.
 * Fecha com ESC, clique no fundo ou no centro do círculo.
 */
import { donutSlice, sliceCenter, slices } from "../rules/token-fx.mjs";
import { esc, T } from "./fx-common.mjs";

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
  el.addEventListener("pointerdown", ev => { if (ev.target === el) closeOverlay(); });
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
    return `<g class="${cls}" data-id="${esc(s.id)}"><path d="${donutSlice(c, c, r0, r1, a0, a1)}"/>${inner}</g>`;
  }).join("");
  return `<svg class="pmp-donut" viewBox="0 0 ${size} ${size}" preserveAspectRatio="xMidYMid meet">${parts}${center}</svg>`;
}

function defaultContent(mid, s) {
  const icon = s.icon ? `<text x="${mid.x}" y="${mid.y - 8}" class="icon">${esc(s.icon)}</text>` : "";
  const ty = s.icon ? mid.y + 14 : mid.y;
  return `${icon}<text x="${mid.x}" y="${ty}" class="label">${esc(s.label)}</text>${s.sub ?? ""}`;
}

/** Centro do círculo: "ATIVO / nome / legenda" (clicar fecha). */
export function coreSVG(name, caption, { size = 420, r = 74 } = {}) {
  const c = size / 2;
  const nm = String(name ?? "").length > 14 ? `${String(name).slice(0, 13)}…` : name;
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
