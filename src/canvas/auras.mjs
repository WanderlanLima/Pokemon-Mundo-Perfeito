/**
 * Etapa 5: auras animadas atrás do token (10 motores procedurais em PIXI) e o vínculo visual
 * Pokémon–Treinador (linha animada com a distância). Só desenho; lê as flags visuais do token.
 */
import { AURA_ENGINES, LINK_STYLES, clampAura, gridDistance } from "../rules/aura-catalog.mjs";
import { fxEnabled, fxOf, isPokemon, hexToNum } from "./fx-common.mjs";

const AURAS = new Map();   // token → {root, g, parts, key}
let linkLayer = null;
let tickerFn = null;
let time = 0;

/* -------------------------------------------- */
/*  Onde desenhar                               */
/* -------------------------------------------- */

/** Container logo abaixo do mesh do token (grupo primário); sem isso, dentro do próprio token. */
function auraParent(token) {
  const primary = canvas.primary;
  if (primary && token.mesh?.parent === primary) return primary;
  return token;
}

function placeAura(token, a) {
  const parent = auraParent(token);
  const root = a.root;
  if (root.parent !== parent) parent.addChild(root);
  if (parent === token) {
    root.position.set(token.w / 2, token.h / 2);
    token.setChildIndex?.(root, 0);
  } else {
    root.position.set(token.document.x + token.w / 2, token.document.y + token.h / 2);
    // Ordenação do grupo primário: mesma elevação e camada do token, logo antes dele.
    const mesh = token.mesh;
    const elevation = mesh.elevation ?? token.document.elevation ?? 0;
    const sortLayer = mesh.sortLayer ?? 700;
    const sort = (mesh.sort ?? 0) - 1;
    if (root.elevation !== elevation || root.sortLayer !== sortLayer || root.sort !== sort) {
      root.elevation = elevation;
      root.sortLayer = sortLayer;
      root.sort = sort;
      root.zIndex = (mesh.zIndex ?? 0) - 1;
      parent.sortDirty = true;
    }
  }
  const hiddenForMe = token.document.hidden && !game.user.isGM;
  root.visible = !hiddenForMe && token.visible !== false;
}

function destroyAura(token) {
  const a = AURAS.get(token);
  if (!a) return;
  try { a.root.destroy({ children: true }); } catch { /* já destruído */ }
  AURAS.delete(token);
}

/* -------------------------------------------- */
/*  Motores                                     */
/* -------------------------------------------- */

const rnd = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(12345);

function makeParticles(n) {
  return Array.from({ length: n }, () => ({ a: rnd() * Math.PI * 2, r: rnd(), s: 0.5 + rnd(), p: rnd(), z: rnd() }));
}

/**
 * Desenha um quadro. g: Graphics; R: raio base (px); o: opções; t: tempo (s); parts: partículas.
 */
const ENGINES = {
  "ki-aura": (g, R, o, t, parts) => {
    // Chamas de energia subindo em volta + halo.
    halo(g, R, o, t);
    for (const p of parts) {
      const life = (t * o.speed * p.s * 0.6 + p.p) % 1;
      const ang = p.a + Math.sin(t + p.p * 6) * 0.15;
      const x = Math.cos(ang) * R * (0.75 + 0.25 * p.r);
      const y = Math.sin(ang) * R * 0.75 - life * R * 1.1;
      g.beginFill(life < 0.5 ? o.c2 : o.c1, (1 - life) * o.op).drawEllipse(x, y, 3 + 5 * (1 - life), 7 + 10 * (1 - life)).endFill();
    }
  },
  "chakra-flow": (g, R, o, t, parts) => {
    halo(g, R, o, t, 0.5);
    for (let k = 0; k < 3; k++) {
      g.lineStyle(3 + o.intensity * 2, k % 2 ? o.c2 : o.c1, 0.7 * o.op);
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const r = R * (0.95 + 0.12 * Math.sin(a * 3 + t * 2 * o.speed + k * 2));
        const x = Math.cos(a + t * 0.6 * o.speed * (k % 2 ? -1 : 1)) * r, y = Math.sin(a + t * 0.6 * o.speed * (k % 2 ? -1 : 1)) * r;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
    }
    dots(g, R, o, t, parts, 1.05);
  },
  "spiritual-pressure": (g, R, o, t, parts) => {
    halo(g, R, o, t, 1.2);
    // Ondas de choque expandindo.
    for (let k = 0; k < 3; k++) {
      const life = (t * 0.5 * o.speed + k / 3) % 1;
      g.lineStyle(4 * (1 - life) + 1, o.c1, (1 - life) * o.op).drawCircle(0, 0, R * (0.8 + life * 0.9));
    }
    dots(g, R, o, t, parts, 1.2, true);
  },
  "living-shadow": (g, R, o, t, parts) => {
    // Tentáculos escuros ondulando.
    g.beginFill(o.c1, 0.5 * o.op).drawCircle(0, 0, R * 0.95).endFill();
    const arms = 8;
    for (let k = 0; k < arms; k++) {
      const base = (k / arms) * Math.PI * 2 + t * 0.3 * o.speed;
      g.lineStyle(6 * o.intensity + 2, k % 2 ? o.c2 : o.c1, 0.6 * o.op);
      for (let i = 0; i <= 14; i++) {
        const q = i / 14;
        const a = base + Math.sin(t * 2 * o.speed + q * 4 + k) * 0.35 * q;
        const r = R * (0.8 + q * 0.6);
        if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r); else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
    }
  },
  "elemental-fire": (g, R, o, t, parts) => {
    halo(g, R, o, t, 0.8);
    for (const p of parts) {
      const life = (t * o.speed * (0.8 + p.s) * 0.7 + p.p) % 1;
      const x = Math.cos(p.a) * R * 0.85 * (1 - life * 0.3) + Math.sin(t * 3 + p.p * 9) * 4;
      const y = Math.sin(p.a) * R * 0.6 - life * R * 1.3;
      g.beginFill(life < 0.35 ? o.c2 : o.c1, (1 - life) * o.op).drawCircle(x, y, (6 + 6 * p.r) * (1 - life * 0.7)).endFill();
    }
  },
  "elemental-ice": (g, R, o, t, parts) => {
    halo(g, R, o, t, 0.6);
    // Cristais girando e flocos caindo.
    const n = 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + t * 0.25 * o.speed;
      const x = Math.cos(a) * R * 1.05, y = Math.sin(a) * R * 1.05;
      const s = 8 + 4 * o.intensity;
      g.lineStyle(1.5, o.c2, o.op).beginFill(o.c1, 0.6 * o.op)
        .drawPolygon([x, y - s * 1.6, x + s * 0.6, y, x, y + s * 1.6, x - s * 0.6, y]).endFill();
    }
    for (const p of parts) {
      const life = (t * 0.25 * o.speed * p.s + p.p) % 1;
      const x = (p.r - 0.5) * R * 2.4 + Math.sin(t + p.p * 7) * 6;
      const y = -R * 1.2 + life * R * 2.4;
      g.beginFill(o.c2, (1 - Math.abs(life - 0.5) * 2) * o.op).drawCircle(x, y, 1.5 + p.z * 2).endFill();
    }
  },
  "elemental-lightning": (g, R, o, t, parts) => {
    halo(g, R, o, t, 0.5);
    const bolts = 3 + Math.round(2 * o.intensity);
    const frame = Math.floor(t * 12 * Math.max(0.2, o.speed));
    let seed = frame * 97;
    const r1 = () => ((seed = (seed * 16807 + 11) % 2147483647) / 2147483647);
    for (let k = 0; k < bolts; k++) {
      const a = r1() * Math.PI * 2;
      g.lineStyle(2 + r1() * 2, r1() > 0.5 ? o.c1 : o.c2, o.op);
      let x = Math.cos(a) * R * 0.7, y = Math.sin(a) * R * 0.7;
      g.moveTo(x, y);
      for (let i = 0; i < 5; i++) {
        x += Math.cos(a) * R * 0.12 + (r1() - 0.5) * R * 0.25;
        y += Math.sin(a) * R * 0.12 + (r1() - 0.5) * R * 0.25;
        g.lineTo(x, y);
      }
    }
    dots(g, R, o, t, parts, 1.1);
  },
  "elemental-wind": (g, R, o, t, parts) => {
    // Arcos girando em espiral.
    for (let k = 0; k < 5; k++) {
      const a0 = t * (1.5 + k * 0.3) * o.speed + k * 1.3;
      const r = R * (0.85 + k * 0.1);
      g.lineStyle(3 - k * 0.3, k % 2 ? o.c2 : o.c1, (0.75 - k * 0.1) * o.op).arc(0, 0, r, a0, a0 + 1.6 + 0.4 * o.intensity);
    }
    for (const p of parts) {
      const a = p.a + t * 2 * o.speed * p.s;
      const r = R * (0.8 + p.r * 0.6);
      g.beginFill(o.c2, 0.6 * o.op).drawCircle(Math.cos(a) * r, Math.sin(a) * r, 1.5).endFill();
    }
  },
  "arcane-runes": (g, R, o, t, parts) => {
    // Círculo mágico com runas girando.
    const rot = t * 0.4 * o.speed;
    g.lineStyle(2, o.c1, o.op).drawCircle(0, 0, R * 1.05).drawCircle(0, 0, R * 0.9);
    const n = 12;
    for (let k = 0; k < n; k++) {
      const a = rot + (k / n) * Math.PI * 2;
      const x = Math.cos(a) * R * 0.975, y = Math.sin(a) * R * 0.975;
      g.lineStyle(1.5, o.c2, o.op).moveTo(x - 4, y - 4).lineTo(x + 4, y + 4).moveTo(x + 4, y - 4).lineTo(x, y + 2);
    }
    // Estrela interna (heptagrama) girando no sentido oposto.
    g.lineStyle(1.5, o.c1, 0.6 * o.op);
    for (let k = 0; k <= 7; k++) {
      const a = -rot * 1.5 + ((k * 3) / 7) * Math.PI * 2;
      const x = Math.cos(a) * R * 0.9, y = Math.sin(a) * R * 0.9;
      if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    dots(g, R, o, t, parts, 1.15);
  },
  "divine-light": (g, R, o, t, parts) => {
    halo(g, R, o, t, 1.4);
    // Raios de luz girando devagar.
    const n = 12;
    for (let k = 0; k < n; k++) {
      const a = t * 0.15 * o.speed + (k / n) * Math.PI * 2;
      const len = R * (1.2 + 0.25 * Math.sin(t * 2 + k));
      g.beginFill(k % 2 ? o.c2 : o.c1, 0.25 * o.op)
        .drawPolygon([0, 0, Math.cos(a - 0.06) * len, Math.sin(a - 0.06) * len, Math.cos(a + 0.06) * len, Math.sin(a + 0.06) * len]).endFill();
    }
    dots(g, R, o, t, parts, 1.0, true);
  }
};

function halo(g, R, o, t, k = 1) {
  const pulse = 1 + 0.05 * Math.sin(t * 3 * o.speed);
  for (let i = 4; i >= 1; i--) g.beginFill(i > 2 ? o.c1 : o.c2, 0.08 * o.intensity * k * o.op).drawCircle(0, 0, R * (0.7 + i * 0.12) * pulse).endFill();
}

function dots(g, R, o, t, parts, spread = 1, rise = false) {
  for (const p of parts) {
    const life = (t * 0.3 * o.speed * p.s + p.p) % 1;
    const a = p.a + t * 0.2 * o.speed;
    const r = R * spread * (0.7 + p.r * 0.5);
    const y = Math.sin(a) * r - (rise ? life * R * 0.6 : 0);
    g.beginFill(p.z > 0.5 ? o.c1 : o.c2, (1 - life) * o.op).drawCircle(Math.cos(a) * r, y, 1.2 + p.z * 2).endFill();
  }
}

/* -------------------------------------------- */
/*  Vínculo Treinador–Pokémon                   */
/* -------------------------------------------- */

function trainerTokenOf(pokemonToken) {
  const trainer = pokemonToken.actor?.system?.trainerActor;
  if (!trainer) return null;
  return canvas.tokens.placeables.find(t => t.actor?.id === trainer.id) ?? null;
}

function drawLink(g, a, b, link, t) {
  const [, kind, def] = LINK_STYLES[link.style] ?? LINK_STYLES.electric;
  const color = hexToNum(link.color || def);
  const w = link.width, I = link.intensity;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const at = (q, off = 0) => ({ x: a.x + dx * q + nx * off, y: a.y + dy * q + ny * off });
  const steps = Math.max(8, Math.round(len / 18));
  const path = fn => { for (let i = 0; i <= steps; i++) { const p = fn(i / steps); if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y); } };
  g.lineStyle(w * 3, color, 0.12 * I).moveTo(a.x, a.y).lineTo(b.x, b.y);
  switch (kind) {
    case "zigzag": {
      // Raio: brilho largo, traço colorido e núcleo branco, com faíscas nas pontas.
      const frame = Math.floor(t * 14);
      const off = q => (q === 0 || q === 1 ? 0 : (((Math.sin((q * 37 + frame) * 12.9898) * 43758.5453) % 1) - 0.5) * 14 * I);
      g.lineStyle(w * 2.6, color, 0.22); path(q => at(q, off(q)));
      g.lineStyle(w, color, 0.95); path(q => at(q, off(q)));
      g.lineStyle(Math.max(1, w * 0.35), 0xffffff, 0.9); path(q => at(q, off(q)));
      for (const q of [0, 1]) {
        const p = at(q);
        g.lineStyle(0).beginFill(color, 0.35 + 0.35 * Math.sin(t * 20 + q * 3)).drawCircle(p.x, p.y, w * 1.6).endFill();
      }
      break;
    }
    case "wave": g.lineStyle(w, color, 0.85); path(q => at(q, Math.sin(q * 14 - t * 5) * 8 * I)); break;
    case "braid":
      for (const ph of [0, Math.PI]) { g.lineStyle(w * 0.8, color, 0.8); path(q => at(q, Math.sin(q * 10 - t * 4 + ph) * 7 * I)); }
      break;
    case "helix":
      for (const ph of [0, Math.PI]) { g.lineStyle(w * 0.7, color, 0.85); path(q => at(q, Math.sin(q * 16 - t * 3 + ph) * 9 * I)); }
      for (let i = 0; i <= steps; i += 2) { const q = i / steps; const p1 = at(q, Math.sin(q * 16 - t * 3) * 9 * I), p2 = at(q, Math.sin(q * 16 - t * 3 + Math.PI) * 9 * I); g.lineStyle(1, color, 0.5).moveTo(p1.x, p1.y).lineTo(p2.x, p2.y); }
      break;
    case "chain":
      for (let i = 0; i < steps; i++) {
        const q = (i + (t * 0.8) % 1) / steps;
        if (q > 1) continue;
        const p = at(q);
        g.lineStyle(w * 0.6, color, 0.9).drawEllipse(p.x, p.y, 6 + w, 3 + w * 0.5);
      }
      break;
    case "particles": case "runes": case "crystals":
      g.lineStyle(w * 0.4, color, 0.35).moveTo(a.x, a.y).lineTo(b.x, b.y);
      for (let i = 0; i < steps; i++) {
        const q = ((i / steps) + t * 0.25) % 1;
        const p = at(q, Math.sin(i * 7.1 + t * 2) * 6 * I);
        g.lineStyle(0).beginFill(color, 0.9);
        if (kind === "crystals") g.drawPolygon([p.x, p.y - 6, p.x + 3, p.y, p.x, p.y + 6, p.x - 3, p.y]);
        else if (kind === "runes") g.drawRect(p.x - 3, p.y - 3, 6, 6);
        else g.drawCircle(p.x, p.y, 1.5 + (i % 3));
        g.endFill();
      }
      break;
    case "smoke":
      for (let i = 0; i <= steps; i++) {
        const q = i / steps;
        const p = at(q, Math.sin(q * 6 + t * 1.5) * 6 * I);
        g.beginFill(color, 0.12 * I).drawCircle(p.x, p.y, w * 2 + 4 * Math.abs(Math.sin(q * 9 + t))).endFill();
      }
      break;
    case "pulse": {
      g.lineStyle(w * 0.6, color, 0.6).moveTo(a.x, a.y).lineTo(b.x, b.y);
      const q = (t * 0.7) % 1, p = at(q);
      g.lineStyle(0).beginFill(color, 1).drawCircle(p.x, p.y, w + 3).endFill();
      break;
    }
    case "flame":
      g.lineStyle(w, color, 0.8); path(q => at(q, Math.sin(q * 20 - t * 8) * 4 * I));
      g.lineStyle(w * 0.5, 0xfff7ae, 0.7); path(q => at(q, Math.sin(q * 26 - t * 10) * 2 * I));
      break;
    default:
      g.lineStyle(w, color, 0.9 * (0.6 + 0.4 * Math.sin(t * 3))).moveTo(a.x, a.y).lineTo(b.x, b.y);
  }
}

/** Etiqueta da distância: pílula escura com ponto vermelho (como no protótipo). */
function linkLabel() {
  const c = new PIXI.Container();
  c.bg = c.addChild(new PIXI.Graphics());
  c.dot = c.addChild(new PIXI.Graphics());
  c.txt = c.addChild(new PIXI.Text("", { fontFamily: "Signika, 'Segoe UI', sans-serif", fontSize: 12, fontWeight: "700", fill: 0xffffff }));
  c.txt.resolution = 3;
  c.txt.anchor.set(0, 0.5);
  c.setText = (text, color) => {
    if (c._t === text && c._c === color) return;
    c._t = text; c._c = color;
    c.txt.text = text;
    const w = c.txt.width + 26, h = 20;
    c.bg.clear().beginFill(0x120a14, 0.92).lineStyle(1, color, 0.55).drawRoundedRect(-w / 2, -h / 2, w, h, h / 2).endFill();
    c.dot.clear().beginFill(color, 1).drawCircle(-w / 2 + 10, 0, 3.5).endFill();
    c.txt.position.set(-w / 2 + 18, 0);
  };
  return c;
}

/** Distância pela régua da cena (regras de diagonal do Foundry); sem ela, pelo catálogo. */
function measure(a, b) {
  try {
    const r = canvas.grid.measurePath?.([a, b]);
    if (r && Number.isFinite(r.distance)) return Math.round(r.distance * 10) / 10;
  } catch { /* régua indisponível */ }
  return gridDistance(a, b, { size: canvas.grid.size, distance: canvas.scene.grid.distance });
}

function drawLinks(t) {
  if (!linkLayer || linkLayer.destroyed) return;
  const g = linkLayer.g;
  g.clear();
  const used = new Set();
  const k = Math.min(2.4, Math.max(0.75, 1 / (canvas.stage.scale.x || 1)));
  for (const tok of canvas.tokens.placeables) {
    if (!isPokemon(tok.actor) || !tok.visible) continue;
    const fx = fxOf(tok.document);
    if (!fx.link.enabled) continue;
    const tr = trainerTokenOf(tok);
    if (!tr || !tr.visible) continue;
    const pc = tok.center, tc = tr.center;
    const dx = pc.x - tc.x, dy = pc.y - tc.y, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    // Da borda do Treinador até a borda do Pokémon.
    const rT = Math.max(tr.w, tr.h) / 2, rP = Math.max(tok.w, tok.h) / 2;
    if (len <= rT + rP) continue;
    const a = { x: tc.x + ux * rT, y: tc.y + uy * rT }, b = { x: pc.x - ux * rP, y: pc.y - uy * rP };
    drawLink(g, a, b, fx.link, t);
    let label = linkLayer.labels.get(tok.id);
    if (!label) { label = linkLayer.addChild(linkLabel()); linkLayer.labels.set(tok.id, label); }
    const [, , def] = LINK_STYLES[fx.link.style] ?? LINK_STYLES.electric;
    const d = measure(tc, pc);
    label.setText(`${d.toLocaleString(game.i18n.lang)} ${canvas.scene.grid.units ?? ""}`.trim(), hexToNum(fx.link.color || def));
    // Perto do Treinador (≈30% da linha), girada na direção da linha e sempre legível.
    const q = 0.3;
    label.position.set(a.x + (b.x - a.x) * q, a.y + (b.y - a.y) * q);
    let ang = Math.atan2(uy, ux);
    if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
    label.rotation = ang;
    label.scale.set(k);
    used.add(tok.id);
  }
  for (const [id, label] of linkLayer.labels) if (!used.has(id)) { label.destroy({ children: true }); linkLayer.labels.delete(id); }
}

/* -------------------------------------------- */
/*  Ciclo                                       */
/* -------------------------------------------- */

export function refreshAura(token) {
  if (!fxEnabled() || !token?.document || token.destroyed) return;
  const fx = fxOf(token.document);
  const o = clampAura(fx.aura);
  if (!fx.aura.enabled || !AURA_ENGINES.includes(o.engine)) return destroyAura(token);
  let a = AURAS.get(token);
  if (!a || a.root.destroyed) {
    const root = new PIXI.Container();
    root.eventMode = "none";
    const g = root.addChild(new PIXI.Graphics());
    a = { root, g, parts: [] };
    AURAS.set(token, a);
  }
  if (a.parts.length !== o.particles) a.parts = makeParticles(o.particles);
  a.o = { ...o, c1: hexToNum(o.color, 0x38bdf8), c2: hexToNum(o.color2, 0xffffff), op: o.opacity };
  placeAura(token, a);
}

function tick() {
  time += canvas.app.ticker.deltaMS / 1000;
  for (const [token, a] of AURAS) {
    if (token.destroyed || a.root.destroyed) { destroyAura(token); continue; }
    placeAura(token, a);
    const R = (Math.max(token.w, token.h) / 2) * a.o.scale;
    a.g.clear();
    try { ENGINES[a.o.engine](a.g, R, a.o, time, a.parts); } catch { /* quadro perdido */ }
  }
  drawLinks(time);
}

export function registerAuras() {
  Hooks.on("canvasReady", () => {
    for (const t of [...AURAS.keys()]) destroyAura(t);
    linkLayer = new PIXI.Container();
    linkLayer.eventMode = "none";
    linkLayer.g = linkLayer.addChild(new PIXI.Graphics());
    linkLayer.labels = new Map();
    (canvas.interface ?? canvas.stage).addChildAt?.(linkLayer, 0);
    if (tickerFn) canvas.app.ticker.remove(tickerFn);
    tickerFn = () => { if (fxEnabled()) tick(); };
    canvas.app.ticker.add(tickerFn);
    for (const t of canvas.tokens.placeables) refreshAura(t);
  });
  Hooks.on("drawToken", t => refreshAura(t));
  Hooks.on("updateToken", doc => { if (doc.object) refreshAura(doc.object); });
  Hooks.on("destroyToken", t => destroyAura(t));
}
