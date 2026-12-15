/**
 * Animações transitórias de Summon (liberar) e Recall (recolher), sincronizadas pelo socket do sistema
 * (ação "fx": só visual, cada cliente desenha localmente; nada é gravado).
 */
import { SYSTEM_ID } from "../config.mjs";
import { fxEnabled } from "./fx-common.mjs";

const CHANNEL = `system.${SYSTEM_ID}`;
const RED = 0xef4444, WHITE = 0xffffff;

function layer() {
  return canvas?.interface ?? canvas?.stage ?? null;
}

/** Roda uma animação por `duration` segundos; step(t ∈ [0,1], container). */
function animate(duration, build, step) {
  const parent = layer();
  if (!parent) return;
  const root = new PIXI.Container();
  root.eventMode = "none";
  parent.addChild(root);
  try { build(root); } catch (err) { root.destroy({ children: true }); throw err; }
  let time = 0;
  const fn = () => {
    time += canvas.app.ticker.deltaMS / 1000;
    const t = Math.min(1, time / duration);
    try { step(t, root); } catch { /* quadro perdido */ }
    if (t >= 1) {
      canvas.app.ticker.remove(fn);
      root.destroy({ children: true });
    }
  };
  canvas.app.ticker.add(fn);
}

const ease = t => 1 - Math.pow(1 - t, 3);
const easeIn = t => t * t * t;

/** Filtro que deixa a sprite branca (silhueta). */
function whiteFilter() {
  const CMF = PIXI.ColorMatrixFilter ?? PIXI.filters?.ColorMatrixFilter;
  if (!CMF) return null;
  const f = new CMF();
  f.matrix = [0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0];
  return f;
}

function spriteOf(img, size) {
  const sp = PIXI.Sprite.from(img);
  sp.anchor.set(0.5);
  sp._fit = () => (size * 0.9) / Math.max(sp.texture.width || size, sp.texture.height || size, 1);
  return sp;
}

/** Liberar: anel vermelho expandindo com brilho + sprite surgindo branca e ganhando cor. */
export function playSummon({ x, y, img, size = 100 }) {
  if (!fxEnabled() || !canvas?.ready) return;
  let glow, ring, sprite, white;
  animate(1.4, root => {
    root.position.set(x, y);
    glow = root.addChild(new PIXI.Graphics());
    ring = root.addChild(new PIXI.Graphics());
    if (img) {
      sprite = root.addChild(spriteOf(img, size));
      white = whiteFilter();
      sprite.filters = white ? [white] : null;
    }
  }, t => {
    const r = size / 2;
    // Anel fino que cresce até ~3× o token, com um halo vermelho suave dentro.
    const tw = Math.min(1, t / 0.75);
    const R = r * (0.6 + ease(tw) * 2.6);
    const a = 1 - easeIn(tw);
    glow.clear().beginFill(RED, 0.22 * a).drawCircle(0, 0, R).endFill();
    glow.beginFill(RED, 0.18 * a).drawCircle(0, 0, R * 0.6).endFill();
    ring.clear().lineStyle(Math.max(2, size / 30), RED, a).drawCircle(0, 0, R);
    ring.lineStyle(Math.max(6, size / 10), RED, 0.18 * a).drawCircle(0, 0, R);
    if (sprite) {
      const ts = Math.min(1, t / 0.45);
      const pop = ts < 1 ? 0.3 + 0.85 * ease(ts) : 1.15 - 0.15 * Math.min(1, (t - 0.45) / 0.2);
      sprite.scale.set(sprite._fit() * pop);
      // Branca no começo, cor normal depois; some no fim (o token real já está lá).
      const k = Math.min(1, Math.max(0, (t - 0.35) / 0.35));
      sprite.filters = k < 1 && white ? [white] : null;
      sprite.alpha = t < 0.8 ? 1 - k * 0.15 : Math.max(0, (1 - t) / 0.2) * 0.85;
    }
  });
}

/** Recolher: a sprite vira silhueta branca dentro de um círculo vermelho, cresce um pouco e encolhe até sumir. */
export function playRecall({ x, y, img, size = 100 }) {
  if (!fxEnabled() || !canvas?.ready) return;
  let halo, circle, sprite, flash;
  animate(1.25, root => {
    root.position.set(x, y);
    halo = root.addChild(new PIXI.Graphics());
    circle = root.addChild(new PIXI.Graphics());
    if (img) {
      sprite = root.addChild(spriteOf(img, size));
      const wf = whiteFilter();
      sprite.filters = wf ? [wf] : null;
    }
    flash = root.addChild(new PIXI.Graphics());
  }, t => {
    const r = size / 2;
    // Fase 1 (0–35%): círculo abre e brilha. Fase 2: tudo encolhe até o centro.
    const grow = Math.min(1, t / 0.35);
    const shrink = t < 0.35 ? 1 : 1 - easeIn((t - 0.35) / 0.65);
    const R = r * (0.75 + 0.45 * ease(grow)) * shrink;
    halo.clear();
    for (let i = 3; i >= 1; i--) halo.beginFill(0xfb7185, 0.09 * shrink).drawCircle(0, 0, R + i * size * 0.09).endFill();
    circle.clear().beginFill(WHITE, 0.16 * shrink).lineStyle(Math.max(2, size / 35), RED, 0.95 * shrink).drawCircle(0, 0, Math.max(0.5, R)).endFill();
    if (sprite) {
      sprite.scale.set(sprite._fit() * Math.max(0.01, 0.95 * shrink));
      sprite.alpha = Math.min(1, shrink * 1.3);
    }
    const tf = t > 0.88 ? (t - 0.88) / 0.12 : 0;
    flash.clear().beginFill(WHITE, tf ? 0.9 * (1 - tf) : 0).drawCircle(0, 0, r * 0.18 * (1 + tf)).endFill();
  });
}

/** Toca aqui e nos outros clientes. */
export function broadcastFx(kind, data) {
  if (!fxEnabled()) return;
  // A animação é só enfeite: um erro nela nunca pode interromper a invocação/recolhida.
  try {
    if (kind === "summon") playSummon(data);
    if (kind === "recall") playRecall(data);
  } catch (err) { console.error("PMP | animação", err); }
  try { game.socket.emit(CHANNEL, { action: "fx", kind, data }); } catch { /* sem socket */ }
}

export function registerSummonFx() {
  Hooks.once("ready", () => {
    game.socket.on(CHANNEL, msg => {
      if (msg?.action !== "fx" || !msg.data) return;
      if (msg.data.sceneId && msg.data.sceneId !== canvas?.scene?.id) return;
      try {
        if (msg.kind === "summon") playSummon(msg.data);
        if (msg.kind === "recall") playRecall(msg.data);
      } catch (err) { console.error("PMP | animação", err); }
    });
  });
}
