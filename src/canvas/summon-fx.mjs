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

/* -------------------------------------------- */
/*  Arremesso de Pokébola (captura)             */
/* -------------------------------------------- */

const PH = { fly: 0.7, open: 0.45, drop: 0.3, shake: 0.55, end: 0.75 };

/** Duração do arremesso, em segundos (quem arremessa espera isso antes de mostrar o resultado). */
export function throwDuration(shakes = 3) {
  return PH.fly + PH.open + PH.drop + PH.shake * shakes + PH.end;
}

const hex = c => (typeof c === "number" ? c : Number.parseInt(String(c ?? "#ffffff").replace("#", ""), 16) || 0);

/** Pokébola em PIXI: tampa (metade de cima) e base separadas, para abrir. */
function ballGraphics(look, R) {
  const root = new PIXI.Container();
  const base = root.addChild(new PIXI.Graphics());
  const lid = root.addChild(new PIXI.Graphics());
  const line = Math.max(1.5, R * 0.12);
  const band = hex(look.band ?? "#0b0f19");
  base.lineStyle(line, 0x0b0f19, 1).beginFill(hex(look.bottom)).arc(0, 0, R, 0, Math.PI).closePath().endFill();
  base.lineStyle(0).beginFill(band).drawRect(-R, 0, R * 2, R * 0.1).endFill();
  lid.lineStyle(line, 0x0b0f19, 1).beginFill(hex(look.top)).arc(0, 0, R, Math.PI, Math.PI * 2).closePath().endFill();
  lid.lineStyle(0).beginFill(band).drawRect(-R, -R * 0.1, R * 2, R * 0.1).endFill();
  if (look.mark) {
    const mc = hex(look.markColor ?? "#ffffff");
    lid.beginFill(mc).drawCircle(-R * 0.48, -R * 0.5, R * 0.17).drawCircle(R * 0.48, -R * 0.5, R * 0.17).endFill();
  }
  lid.lineStyle(line, 0x0b0f19, 1).beginFill(0xf8fafc).drawCircle(0, 0, R * 0.3).endFill();
  const button = root.addChild(new PIXI.Graphics());
  button.beginFill(hex(look.button ?? "#f8fafc")).drawCircle(0, 0, R * 0.16).endFill();
  root._lid = lid;
  root._button = button;
  return root;
}

/**
 * Arremesso: a Pokébola voa do Treinador até o Pokémon, abre e o puxa num clarão vermelho, cai,
 * balança `shakes` vezes e prende (estrelas) ou estoura (o Pokémon reaparece).
 */
export function playThrow({ from, to, size, look = {}, shakes = 3, success = false, tokenId }) {
  if (!fxEnabled() || !canvas?.ready) return;
  const R = Math.max(9, size * 0.15);
  const dur = throwDuration(shakes);
  const tok = tokenId ? canvas.tokens?.get(tokenId) : null;
  const setTok = a => { if (tok && !tok.destroyed) tok.alpha = a; };
  const T1 = PH.fly, T2 = T1 + PH.open, T3 = T2 + PH.drop, T4 = T3 + PH.shake * shakes;
  const hover = { x: to.x, y: to.y - size * 0.45 };
  const ground = { x: to.x, y: to.y + size * 0.3 };
  let ball, beam, glow, stars, flash;
  animate(dur, root => {
    glow = root.addChild(new PIXI.Graphics());
    beam = root.addChild(new PIXI.Graphics());
    ball = root.addChild(ballGraphics(look, R));
    stars = root.addChild(new PIXI.Graphics());
    flash = root.addChild(new PIXI.Graphics());
    ball.position.set(from.x, from.y);
  }, t => {
    const s = t * dur;
    glow.clear(); beam.clear(); stars.clear(); flash.clear();
    ball._lid.rotation = 0;
    ball._lid.y = 0;
    if (s < T1) {
      // Voo em arco, girando.
      const k = s / T1;
      const e = 1 - (1 - k) ** 2;
      const peak = Math.hypot(hover.x - from.x, hover.y - from.y) * 0.35 + size * 0.5;
      ball.position.set(from.x + (hover.x - from.x) * e, from.y + (hover.y - from.y) * e - Math.sin(Math.PI * k) * peak);
      ball.rotation = k * Math.PI * 5;
      return;
    }
    if (s < T2) {
      // Abre a tampa; feixe vermelho puxa o Pokémon (que some num clarão).
      const k = (s - T1) / PH.open;
      ball.position.set(hover.x, hover.y);
      ball.rotation = 0;
      const open = Math.sin(Math.PI * Math.min(1, k * 1.1));
      ball._lid.rotation = -0.9 * open;
      ball._lid.y = -R * 0.25 * open;
      const r = size * 0.5 * (1 - k);
      glow.beginFill(RED, 0.35 * (1 - k)).drawCircle(to.x, to.y, Math.max(1, r)).endFill();
      glow.beginFill(WHITE, 0.5 * (1 - k)).drawCircle(to.x, to.y, Math.max(1, r * 0.6)).endFill();
      beam.lineStyle(Math.max(2, R * 0.35), RED, 0.8 * (1 - k)).moveTo(hover.x, hover.y).lineTo(to.x, to.y);
      setTok(Math.max(0, 1 - k * 1.6));
      return;
    }
    setTok(0);
    if (s < T3) {
      const k = (s - T2) / PH.drop;
      const bounce = Math.abs(Math.sin(Math.PI * k * 1.5)) * (1 - k) * size * 0.12;
      ball.position.set(ground.x, hover.y + (ground.y - hover.y) * Math.min(1, k * 1.3) - bounce);
      ball.rotation = 0;
      return;
    }
    if (s < T4) {
      // Balança: inclina para os lados e para (o botão pisca vermelho).
      const k = ((s - T3) % PH.shake) / PH.shake;
      const swing = k < 0.6 ? Math.sin((k / 0.6) * Math.PI * 2) * 0.45 : 0;
      ball.position.set(ground.x + swing * R * 0.4, ground.y);
      ball.rotation = swing;
      ball._button.tint = k > 0.6 ? RED : WHITE;
      return;
    }
    const k = (s - T4) / PH.end;
    ball.rotation = 0;
    ball.position.set(ground.x, ground.y);
    if (success) {
      // Preso! Estrelas sobem e a Pokébola some.
      ball._button.tint = 0xfacc15;
      ball.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i - 1) * 0.7;
        const d = R * (1.4 + k * 2.6);
        stars.beginFill(0xfacc15, 1 - k).drawStar?.(ground.x + Math.cos(a) * d, ground.y + Math.sin(a) * d, 5, R * 0.45, R * 0.2).endFill();
      }
    } else {
      // Escapou: clarão branco, a Pokébola se abre e o Pokémon reaparece.
      ball._lid.rotation = -1.2 * Math.min(1, k * 3);
      ball._lid.y = -R * 0.5 * Math.min(1, k * 3);
      ball.alpha = 1 - k;
      flash.beginFill(WHITE, 0.85 * (1 - k)).drawCircle(ground.x, ground.y, R * (1 + k * 4)).endFill();
      setTok(Math.min(1, k * 2));
    }
  });
  if (!success) setTimeout(() => setTok(1), dur * 1000 + 50);
}

/** Toca aqui e nos outros clientes. */
export function broadcastFx(kind, data) {
  if (!fxEnabled()) return;
  // A animação é só enfeite: um erro nela nunca pode interromper a invocação/recolhida.
  try {
    if (kind === "summon") playSummon(data);
    if (kind === "recall") playRecall(data);
    if (kind === "throw") playThrow(data);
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
        if (msg.kind === "throw") playThrow(msg.data);
      } catch (err) { console.error("PMP | animação", err); }
    });
  });
}
