/**
 * Regras puras da camada visual dos tokens (testadas sem Foundry).
 */

/**
 * Campo rápido de HP: "30" = valor absoluto; "+5" = cura 5; "-10" = dano 10.
 * @returns {null|{amount:number}} amount no formato de applyDamage (positivo = dano, negativo = cura)
 */
export function parseHpInput(text, current = 0) {
  const s = String(text ?? "").trim().replace(",", ".");
  const m = /^([+-])?\s*(\d+)$/.exec(s);
  if (!m) return null;
  const n = Number(m[2]);
  if (m[1] === "+") return n ? { amount: -n } : null;
  if (m[1] === "-") return n ? { amount: n } : null;
  const delta = Number(current) - n;
  return delta ? { amount: delta } : null;
}

/** Diferença para levar um estágio ao valor escolhido (−6..+6). */
export function stageDelta(current, target) {
  const t = Math.max(-6, Math.min(6, Math.trunc(Number(target) || 0)));
  return t - (Number(current) || 0);
}

/** Caminho SVG de uma fatia de rosca (ângulos em radianos, 0 = topo, sentido horário). */
export function donutSlice(cx, cy, r0, r1, a0, a1) {
  const pt = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = pt(r1, a0), [x1, y1] = pt(r1, a1), [x2, y2] = pt(r0, a1), [x3, y3] = pt(r0, a0);
  const f = n => Math.round(n * 100) / 100;
  if (r0 <= 0) return `M ${f(cx)} ${f(cy)} L ${f(x0)} ${f(y0)} A ${r1} ${r1} 0 ${large} 1 ${f(x1)} ${f(y1)} Z`;
  return `M ${f(x0)} ${f(y0)} A ${r1} ${r1} 0 ${large} 1 ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)} A ${r0} ${r0} 0 ${large} 0 ${f(x3)} ${f(y3)} Z`;
}

/** Centro (para rótulo) de uma fatia. */
export function sliceCenter(cx, cy, r, a0, a1) {
  const a = (a0 + a1) / 2;
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
}

/**
 * Fatias iguais: [{a0, a1}] começando no topo (sentido horário).
 * offset desloca o início (−step/2 centraliza a 1ª fatia no topo).
 */
export function slices(n, gap = 0.02, offset = 0) {
  const step = (Math.PI * 2) / n;
  return Array.from({ length: n }, (_, i) => ({ a0: offset + i * step + gap, a1: offset + (i + 1) * step - gap }));
}

/** Rótulo do tamanho do token pela escala. */
export function scaleLabel(s) {
  const v = Number(s) || 1;
  if (v < 0.8) return "small";
  if (v < 1.25) return "medium";
  if (v < 2.5) return "large";
  return "huge";
}

/** Posição de um menu (largura w, altura h, já em px de tela) acima de um ponto, sem sair da janela. */
export function fitMenu({ x, top, bottom }, { w, h }, { vw, vh, margin = 8 }) {
  const scale = Math.min(1, (vw - margin * 2) / Math.max(1, w));
  const sw = w * scale, sh = h * scale;
  const left = Math.max(margin, Math.min(vw - margin - sw, x - sw / 2));
  let y = top - margin - sh;
  let below = false;
  if (y < margin) { y = Math.min(vh - margin - sh, bottom + margin); below = true; }
  return { left, top: y, scale, below };
}

/** Página de uma lista (6 por página na Pokébola). */
export function page(list, index, size = 6) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const i = Math.max(0, Math.min(pages - 1, index));
  return { items: list.slice(i * size, i * size + size), index: i, pages };
}

/** Escala do menu flutuante pelo zoom do canvas (limitada). */
export const menuScale = zoom => Math.max(0.6, Math.min(1.4, Number(zoom) || 1));
