/**
 * Etapa 1 da camada visual: anéis de estado (seleção, turno, alvo), borda circular ou silhueta (PNG),
 * espelhamento, etiqueta de nome, barra de HP e fita de condições/estágios dos Pokémon.
 * Tudo desenhado como filhos PIXI do Token; os elementos padrão (barras, nome, ícones) ficam ocultos
 * enquanto a camada está ligada. Nenhum dado de regra é gravado aqui.
 */
import {
  fxEnabled, fxOf, isPokemon, hpOf, levelOf, STAGE_ABBR, activeStages, activeConditions, conditionHint,
  dispositionColor, hexToNum, canvasScale, T
} from "./fx-common.mjs";
import { hasMenu } from "./token-menus.mjs";
import { windowEnabled, inWindow } from "../helpers/trainer-window.mjs";
import { CONDITION_COLOR } from "./radial-status.mjs";

const CYAN = 0x22d3ee, AMBER = 0xf59e0b, EMERALD = 0x10b981, GREEN = 0x22c55e, RED = 0xef4444, SKY = 0x38bdf8;
const FONT = "Signika, 'Segoe UI', sans-serif";

/** Os ícones padrão ficam ocultos no Pokémon (a fita os substitui), exceto o de derrotado. */
const showCoreEffects = actor => !!actor?.statuses?.has(CONFIG.specialStatusEffects?.DEFEATED ?? "dead");

/** Token → camada visual. */
const FXS = new Map();
let tickerFn = null;
let tooltipEl = null;

/* -------------------------------------------- */
/*  Camada de um token                          */
/* -------------------------------------------- */

class TokenFx {
  constructor(token) {
    this.token = token;
    this.root = new PIXI.Container();
    this.root.eventMode = "passive";
    this.root.sortableChildren = true;
    this.border = this.root.addChild(new PIXI.Graphics());
    this.selRing = this.root.addChild(new PIXI.Graphics());
    this.turnRing = this.root.addChild(new PIXI.Graphics());
    this.waves = this.root.addChild(new PIXI.Container());
    this.below = this.root.addChild(new PIXI.Container());
    this.hpBar = this.below.addChild(new PIXI.Graphics());
    this.hpText = this.below.addChild(new PIXI.Text("", { fontFamily: FONT, fontSize: 13, fill: 0xffffff, stroke: 0x000000, strokeThickness: 3, fontWeight: "700" }));
    // Acima do token: etiqueta do nome e caixa de status (tamanho constante na tela).
    this.above = this.root.addChild(new PIXI.Container());
    this.ribbon = this.above.addChild(new PIXI.Container());
    this.namePill = this.above.addChild(new PIXI.Container());
    this.hpText.resolution = 2;
    this.hpText.anchor.set(0.5, 0);
    this.root.zIndex = 100;
    token.addChild(this.root);
    this.time = 0;
  }

  destroy() {
    try { this.root.destroy({ children: true }); } catch { /* já destruído */ }
  }

  get size() { return Math.max(this.token.w, this.token.h); }
  get center() { return { x: this.token.w / 2, y: this.token.h / 2 }; }

  /** Redesenha o estático (chamado no refreshToken e quando o ator muda). */
  refresh() {
    const token = this.token;
    const doc = token.document;
    const actor = token.actor;
    const fx = fxOf(doc);
    const { x: cx, y: cy } = this.center;
    const r = this.size / 2;

    // Elementos padrão do Foundry substituídos.
    if (token.bars) token.bars.visible = false;
    if (token.nameplate) token.nameplate.visible = false;
    if (token.effects && isPokemon(actor)) token.effects.visible = showCoreEffects(actor);
    this.applyMirror(fx);

    // Borda circular (sem transparência) ou brilho na silhueta (PNG).
    this.border.clear();
    if (fx.showBorder && !fx.allowTransparency) {
      const color = fx.borderColor ? hexToNum(fx.borderColor) : dispositionColor(doc);
      this.border.lineStyle(3.5, color, 1).drawCircle(cx, cy, r - 1.75);
    }
    this.applySilhouette(fx);

    // Anéis (geometria; a animação gira/pulsa no tick).
    this.selRing.clear();
    const dashes = 24;
    for (let i = 0; i < dashes; i++) {
      const a0 = (i / dashes) * Math.PI * 2, a1 = a0 + (Math.PI * 2 / dashes) * 0.55;
      this.selRing.lineStyle(3, CYAN, 1).arc(0, 0, r + 6, a0, a1);
      this.selRing.moveTo(Math.cos(a1 + 0.1) * (r + 6), Math.sin(a1 + 0.1) * (r + 6));
    }
    this.selRing.lineStyle(10, CYAN, 0.12).drawCircle(0, 0, r + 6);
    this.selRing.position.set(cx, cy);
    this.turnRing.clear().lineStyle(4, AMBER, 1).drawCircle(0, 0, r + 12).lineStyle(12, AMBER, 0.15).drawCircle(0, 0, r + 12);
    this.turnRing.position.set(cx, cy);

    // Barra de HP e números.
    const hp = hpOf(actor);
    const canBars = this.canView(doc.displayBars);
    const inCombat = !!game.combat?.started && !!game.combat.combatants.find(c => c.tokenId === doc.id);
    const showBar = fx.showHpBar && canBars && !(fx.hideHpBarOutOfCombat && !inCombat);
    const w = Math.max(token.w * 0.9, 60), h = 8;
    const x0 = cx - w / 2;
    let y = token.h + 4;
    this.hpBar.clear();
    this.hpText.visible = false;
    if (showBar && actor) {
      const pct = Math.clamp(hp.value / hp.max, 0, 1);
      const tempPct = Math.clamp(hp.temp / hp.max, 0, 1 - pct);
      this.hpBar.beginFill(0x000000, 0.65).drawRoundedRect(x0 - 1, y - 1, w + 2, h + 2, 4).endFill();
      this.hpBar.beginFill(pct >= 0.35 ? GREEN : RED, 1).drawRoundedRect(x0, y, w * pct, h, 3).endFill();
      if (tempPct > 0) this.hpBar.beginFill(SKY, 1).drawRoundedRect(x0 + w * pct, y, w * tempPct, h, 3).endFill();
      y += h + 2;
    }
    if (fx.showHpText && canBars && actor) {
      this.hpText.text = `${hp.value}/${hp.max}${hp.temp ? ` +${hp.temp}` : ""}`;
      this.hpText.position.set(cx, y);
      this.hpText.visible = true;
      y += this.hpText.height;
    }

    // Acima do token: caixa de status (Pokémon) e o nome por cima.
    this.ribbon.removeChildren().forEach(c => c.destroy({ children: true }));
    this.namePill.removeChildren().forEach(c => c.destroy({ children: true }));
    this.above.position.set(cx, -6);
    let top = 0;
    if (isPokemon(actor)) top = this.drawRibbon(actor);
    const canName = this.canView(doc.displayName);
    this.namePill.visible = canName;
    if (canName) this.drawName(doc.name, isPokemon(actor) ? `Nv.${levelOf(actor)}` : "", top - (top ? 6 : 0));
    this.updateState();
  }

  /** A visibilidade padrão do Foundry (displayBars / displayName). */
  canView(mode) {
    const token = this.token;
    if (typeof token._canViewMode === "function") return token._canViewMode(mode);
    return game.user.isGM || token.document.isOwner;
  }

  /** Etiqueta escura "Nome Nv.X" com a base em y. */
  drawName(name, sub, y) {
    const c = this.namePill;
    const t1 = new PIXI.Text(name, { fontFamily: FONT, fontSize: 14, fill: 0xffffff, fontWeight: "700" });
    const t2 = sub ? new PIXI.Text(sub, { fontFamily: FONT, fontSize: 10, fill: 0x94a3b8, fontWeight: "700" }) : null;
    for (const t of [t1, t2]) if (t) t.resolution = 3;
    const w = t1.width + (t2 ? t2.width + 6 : 0) + 16, h = 22;
    const g = c.addChild(new PIXI.Graphics());
    g.beginFill(0x0b1020, 0.92).lineStyle(1, 0x334155, 0.9).drawRoundedRect(-w / 2, y - h, w, h, 6).endFill();
    t1.position.set(-w / 2 + 8, y - h + (h - t1.height) / 2);
    c.addChild(t1);
    if (t2) { t2.position.set(t1.x + t1.width + 6, y - h + (h - t2.height) / 2 + 1); c.addChild(t2); }
  }

  /**
   * Caixa de status acima do token (como no protótipo): ícones das condições e pílulas dos estágios
   * (2 por linha), fundo escuro com brilho vermelho. Devolve o topo da caixa (y negativo) ou 0.
   */
  drawRibbon(actor) {
    const icons = [], pills = [];
    for (const c of activeConditions(actor)) {
      const icon = new PIXI.Container();
      const bg = icon.addChild(new PIXI.Graphics());
      bg.beginFill(0x0b0f19, 0.9).lineStyle(1, 0x334155, 1).drawRoundedRect(0, 0, 24, 24, 6).endFill();
      const sp = icon.addChild(PIXI.Sprite.from(c.img));
      sp.width = sp.height = 18;
      sp.position.set(3, 3);
      // Ícones do Foundry são brancos: pinta com a cor da condição (como no protótipo).
      if (CONDITION_COLOR[c.key]) sp.tint = hexToNum(CONDITION_COLOR[c.key]);
      icon.eventMode = "static";
      icon.cursor = "help";
      icon.on("pointerover", ev => showTooltip(ev, `<strong>${c.name}</strong>${conditionHint(c.key) ? `<br>${conditionHint(c.key)}` : ""}`));
      icon.on("pointerout", hideTooltip);
      icons.push(icon);
    }
    for (const st of activeStages(actor)) {
      const up = st.value > 0;
      const pill = new PIXI.Container();
      const txt = new PIXI.Text(`${(STAGE_ABBR[st.key] ?? st.key).toUpperCase()} ${up ? "+" : ""}${st.value}`, { fontFamily: "'Roboto Mono', 'Courier New', monospace", fontSize: 11, fill: up ? 0x4ade80 : 0xf87171, fontWeight: "700" });
      txt.resolution = 3;
      const g = pill.addChild(new PIXI.Graphics());
      g.beginFill(up ? 0x052e16 : 0x450a0a, 0.85).lineStyle(1, up ? 0x16a34a : 0xdc2626, 0.8).drawRoundedRect(0, 0, txt.width + 12, 20, 4).endFill();
      txt.position.set(6, (20 - txt.height) / 2);
      pill.addChild(txt);
      pill.eventMode = "static";
      pill.on("pointerover", ev => showTooltip(ev, `${T(CONFIG.PMP.stages[st.key] ?? st.key)}: ${up ? "+" : ""}${st.value}`));
      pill.on("pointerout", hideTooltip);
      pills.push(pill);
    }
    if (!icons.length && !pills.length) return 0;
    // Linhas: ícones juntos; pílulas de 2 em 2, centralizadas.
    const rows = [];
    if (icons.length) for (let i = 0; i < icons.length; i += 5) rows.push(icons.slice(i, i + 5));
    for (let i = 0; i < pills.length; i += 2) rows.push(pills.slice(i, i + 2));
    const gap = 5, pad = 8;
    const rowW = r => r.reduce((w, it) => w + it.width, 0) + gap * (r.length - 1);
    const rowH = r => Math.max(...r.map(it => it.height));
    const W = Math.max(...rows.map(rowW)) + pad * 2;
    const H = rows.reduce((h, r) => h + rowH(r), 0) + gap * (rows.length - 1) + pad * 2;
    const glow = this.ribbon.addChild(new PIXI.Graphics());
    glow.beginFill(0xef4444, 0.45).drawRoundedRect(-W / 2 - 4, -H - 4, W + 8, H + 8, 12).endFill();
    try { glow.filters = [new PIXI.BlurFilter(10, 2)]; } catch { /* sem desfoque */ }
    const box = this.ribbon.addChild(new PIXI.Graphics());
    box.beginFill(0x170d1a, 0.94).lineStyle(1, 0x7f1d1d, 0.9).drawRoundedRect(-W / 2, -H, W, H, 8).endFill();
    let y = -H + pad;
    for (const r of rows) {
      let x = -rowW(r) / 2;
      const h = rowH(r);
      for (const it of r) { it.position.set(x, y + (h - it.height) / 2); x += it.width + gap; this.ribbon.addChild(it); }
      y += h + gap;
    }
    return -H;
  }

  applyMirror(fx) {
    const mesh = this.token.mesh;
    if (!mesh) return;
    const base = Math.sign(this.token.document.texture?.scaleX ?? 1) || 1;
    mesh.scale.x = Math.abs(mesh.scale.x) * base * (fx.mirrored ? -1 : 1);
  }

  /** PNG: brilho suave na silhueta (filtro de contorno do Foundry, se existir). */
  applySilhouette(fx) {
    const mesh = this.token.mesh;
    if (!mesh) return;
    const Glow = foundry.canvas?.rendering?.filters?.GlowOverlayFilter ?? globalThis.GlowOverlayFilter;
    mesh.filters = (mesh.filters ?? []).filter(f => !f._pmpGlow);
    if (!fx.showBorder || !fx.allowTransparency || !Glow) return;
    try {
      const color = fx.borderColor ? hexToNum(fx.borderColor) : dispositionColor(this.token.document);
      const rgb = [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, 1];
      // knockout: false — com o padrão do Foundry (true) o filtro apaga a imagem e só sobra o contorno (silhueta).
      const f = Glow.create({ glowColor: rgb, outerStrength: 3, innerStrength: 0, knockout: false });
      if (f.uniforms && "knockout" in f.uniforms) f.uniforms.knockout = false;
      f._pmpGlow = true;
      this._glow = f;
      mesh.filters = [...(mesh.filters ?? []), f];
    } catch { /* filtro indisponível: sem brilho */ }
  }

  updateState() {
    this.selRing.visible = this.token.controlled;
    // Com o menu aberto em cima do token, o nome e a caixa de status saem da frente.
    this.above.visible = !hasMenu(this.token);
    const combat = game.combat;
    const actor = this.token.document.actor;
    this.turnRing.visible = !!combat?.started && (combat.combatant?.tokenId === this.token.document.id
      || (actor && actor.type !== "pokemon" && windowEnabled() && inWindow(actor, combat)));
  }

  /** Onda de foco (alvo marcado). */
  ping() {
    const { x, y } = this.center;
    const g = new PIXI.Graphics();
    g.position.set(x, y);
    g._life = 0;
    this.waves.addChild(g);
  }

  tick(dt) {
    this.time += dt / 60;
    // Etiquetas com tamanho constante na tela (legíveis com o mapa afastado ou aproximado).
    const k = Math.min(2.4, Math.max(0.75, 1 / canvasScale()));
    if (this.above.scale.x !== k) this.above.scale.set(k);
    const vis = !hasMenu(this.token);
    if (this.above.visible !== vis) this.above.visible = vis;
    if (this.selRing.visible) this.selRing.rotation += 0.02 * dt;
    if (this.turnRing.visible) {
      const p = (Math.sin(this.time * 4) + 1) / 2;
      this.turnRing.alpha = 0.55 + 0.45 * p;
      this.turnRing.scale.set(1 + 0.04 * p);
    }
    const r = this.size / 2;
    for (const w of [...this.waves.children]) {
      w._life += dt / 60;
      const t = w._life / 0.9;
      if (t >= 1) { w.destroy(); continue; }
      w.clear().lineStyle(4 * (1 - t) + 1, EMERALD, 1 - t).drawCircle(0, 0, r + 4 + t * r * 1.6);
    }
  }
}

/* -------------------------------------------- */
/*  Tooltip                                     */
/* -------------------------------------------- */

function showTooltip(ev, html) {
  if (!tooltipEl) {
    tooltipEl = document.createElement("div");
    tooltipEl.className = "pmp-fx-tooltip";
    document.body.appendChild(tooltipEl);
  }
  tooltipEl.innerHTML = html;
  const e = ev.data?.originalEvent ?? ev.nativeEvent ?? ev;
  tooltipEl.style.left = `${(e.clientX ?? 0) + 14}px`;
  tooltipEl.style.top = `${(e.clientY ?? 0) + 14}px`;
  tooltipEl.classList.add("active");
}

function hideTooltip() {
  tooltipEl?.classList.remove("active");
}

/* -------------------------------------------- */
/*  API e ganchos                               */
/* -------------------------------------------- */

export function fxFor(token) {
  return FXS.get(token) ?? null;
}

function ensure(token) {
  if (!fxEnabled() || !token?.document) return null;
  let fx = FXS.get(token);
  if (!fx || fx.root.destroyed) {
    fx = new TokenFx(token);
    FXS.set(token, fx);
  }
  return fx;
}

export function refreshTokenFx(token) {
  const fx = ensure(token);
  if (!fx) return;
  try { fx.refresh(); } catch (err) { console.error("PMP | camada visual do token", err); }
}

/** Redesenha os tokens de um ator na cena. */
export function refreshActorTokens(actor) {
  if (!actor || !canvas?.ready) return;
  for (const t of actor.getActiveTokens?.() ?? []) refreshTokenFx(t);
}

export function refreshAllTokens() {
  if (!canvas?.ready) return;
  for (const t of canvas.tokens.placeables) refreshTokenFx(t);
}

export function registerTokenFx() {
  Hooks.on("drawToken", token => refreshTokenFx(token));
  Hooks.on("refreshToken", token => {
    if (!fxEnabled()) return;
    const fx = FXS.get(token);
    if (fx && !fx.root.destroyed) {
      // O Foundry redesenha barras/nome/mesh: reaplica a ocultação e o espelho, e a geometria se o tamanho mudou.
      if (token.bars) token.bars.visible = false;
      if (token.nameplate) token.nameplate.visible = false;
      if (token.effects && isPokemon(token.actor)) token.effects.visible = showCoreEffects(token.actor);
      fx.applyMirror(fxOf(token.document));
      if (fx._w !== token.w || fx._h !== token.h) { fx._w = token.w; fx._h = token.h; fx.refresh(); }
      fx.updateState();
    } else refreshTokenFx(token);
  });
  Hooks.on("destroyToken", token => {
    FXS.get(token)?.destroy();
    FXS.delete(token);
  });
  Hooks.on("controlToken", token => refreshTokenFx(token));
  Hooks.on("targetToken", (user, token, targeted) => { if (targeted) fxFor(token)?.ping(); });
  Hooks.on("updateToken", doc => { if (doc.object) refreshTokenFx(doc.object); });
  Hooks.on("updateActor", actor => refreshActorTokens(actor));
  for (const h of ["createActiveEffect", "deleteActiveEffect", "updateActiveEffect"]) {
    Hooks.on(h, effect => { if (effect.parent instanceof Actor) refreshActorTokens(effect.parent); });
  }
  for (const h of ["updateCombat", "createCombatant", "deleteCombatant", "deleteCombat", "combatStart"]) Hooks.on(h, () => refreshAllTokens());
  Hooks.on("canvasReady", () => {
    if (tickerFn) canvas.app.ticker.remove(tickerFn);
    tickerFn = dt => {
      for (const [token, fx] of FXS) {
        if (token.destroyed || fx.root.destroyed) { FXS.delete(token); continue; }
        fx.tick(dt);
      }
    };
    canvas.app.ticker.add(tickerFn);
    refreshAllTokens();
  });
}
