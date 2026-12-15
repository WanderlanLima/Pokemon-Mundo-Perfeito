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
  build(root);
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

/** Liberar: onda de choque vermelha + pilar de luz + flash + sprite subindo. */
export function playSummon({ x, y, img, size = 100 }) {
  if (!fxEnabled() || !canvas?.ready) return;
  let wave, pillar, flash, sprite;
  animate(1.3, root => {
    root.position.set(x, y);
    wave = root.addChild(new PIXI.Graphics());
    pillar = root.addChild(new PIXI.Graphics());
    flash = root.addChild(new PIXI.Graphics());
    if (img) {
      sprite = root.addChild(PIXI.Sprite.from(img));
      sprite.anchor.set(0.5);
      sprite.width = sprite.height = size;
    }
  }, t => {
    const r = size / 2;
    // Onda de choque.
    const tw = Math.min(1, t / 0.6);
    wave.clear().lineStyle(8 * (1 - tw) + 2, RED, 1 - tw).drawCircle(0, 0, r * 0.3 + ease(tw) * r * 2.2);
    wave.lineStyle(3, WHITE, (1 - tw) * 0.8).drawCircle(0, 0, r * 0.2 + ease(tw) * r * 1.8);
    // Pilar de luz vertical.
    const tp = Math.min(1, t / 0.9);
    const ph = size * 3 * ease(Math.min(1, t / 0.35));
    const pw = r * 0.7 * (1 - tp * 0.6);
    pillar.clear();
    for (let i = 0; i < 4; i++) {
      pillar.beginFill(i === 3 ? WHITE : RED, (1 - tp) * (0.18 + i * 0.12)).drawRect(-pw / (i + 1), -ph, (pw * 2) / (i + 1), ph + r * 0.4).endFill();
    }
    // Flash.
    const tf = Math.min(1, t / 0.25);
    flash.clear().beginFill(WHITE, 0.85 * (1 - tf)).drawCircle(0, 0, r * (0.6 + tf)).endFill();
    // Sprite surge subindo e some quando o token já está lá.
    if (sprite) {
      const ts = Math.min(1, Math.max(0, (t - 0.15) / 0.55));
      sprite.alpha = t < 0.85 ? ease(ts) : 1 - (t - 0.85) / 0.15;
      sprite.y = (1 - ease(ts)) * r;
      sprite.scale.set((size / (sprite.texture.width || size)) * (0.4 + 0.6 * ease(ts)));
      sprite.tint = ts < 1 ? RED : WHITE;
    }
  });
}

/** Recolher: vórtice vermelho colapsando a sprite. */
export function playRecall({ x, y, img, size = 100 }) {
  if (!fxEnabled() || !canvas?.ready) return;
  let vortex, sprite, beam;
  animate(0.75, root => {
    root.position.set(x, y);
    vortex = root.addChild(new PIXI.Graphics());
    if (img) {
      sprite = root.addChild(PIXI.Sprite.from(img));
      sprite.anchor.set(0.5);
      sprite.width = sprite.height = size;
    }
    beam = root.addChild(new PIXI.Graphics());
  }, t => {
    const r = size / 2;
    vortex.clear();
    const arms = 5;
    for (let a = 0; a < arms; a++) {
      const base = (a / arms) * Math.PI * 2 + t * Math.PI * 6;
      vortex.lineStyle(4 * (1 - t) + 1, RED, 0.9 * (1 - t * 0.7));
      for (let s = 0; s <= 20; s++) {
        const k = s / 20;
        const rad = r * 1.4 * (1 - t) * (1 - k * 0.8);
        const ang = base + k * Math.PI * 1.5;
        const px = Math.cos(ang) * rad, py = Math.sin(ang) * rad;
        if (s === 0) vortex.moveTo(px, py); else vortex.lineTo(px, py);
      }
    }
    if (sprite) {
      const k = 1 - ease(t);
      sprite.scale.set((size / (sprite.texture.width || size)) * Math.max(0.01, k));
      sprite.rotation = t * Math.PI * 2;
      sprite.tint = RED;
      sprite.alpha = 1 - t * 0.3;
    }
    beam.clear().beginFill(WHITE, t > 0.7 ? (1 - t) / 0.3 : 0).drawCircle(0, 0, r * 0.25).endFill();
  });
}

/** Toca aqui e nos outros clientes. */
export function broadcastFx(kind, data) {
  if (!fxEnabled()) return;
  if (kind === "summon") playSummon(data);
  if (kind === "recall") playRecall(data);
  game.socket.emit(CHANNEL, { action: "fx", kind, data });
}

export function registerSummonFx() {
  Hooks.once("ready", () => {
    game.socket.on(CHANNEL, msg => {
      if (msg?.action !== "fx" || !msg.data) return;
      if (msg.data.sceneId && msg.data.sceneId !== canvas?.scene?.id) return;
      if (msg.kind === "summon") playSummon(msg.data);
      if (msg.kind === "recall") playRecall(msg.data);
    });
  });
}
