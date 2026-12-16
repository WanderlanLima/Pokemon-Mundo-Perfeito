/**
 * Menus de Estágios e de Condições do Pokémon (tela cheia). Aplicam pelos métodos do sistema:
 * changeStage (sem origem = mudança manual) e applyCondition / removeCondition (imunidades valem).
 */
import { promptExhaustion } from "../helpers/condition-effects.mjs";
import { NON_VOLATILE, VOLATILE } from "../rules/conditions.mjs";
import { stageDelta } from "../rules/token-fx.mjs";
import { openOverlay, replacePanel, donutSVG, coreSVG, onSlices, closeOverlay, menuHead, bindHead } from "./radial.mjs";
import { T, esc, conditionHint } from "./fx-common.mjs";
import { page } from "../rules/token-fx.mjs";

/** Ordem no sentido horário a partir do topo (como no protótipo). */
const STAGE_ORDER = ["eva", "crit", "atk", "spa", "def", "spd", "spe", "acc"];
export const STAGE_ICON = { acc: "🎯", eva: "👣", crit: "💥", atk: "⚔️", spa: "🔮", def: "🛡️", spd: "📯", spe: "💨" };
const signed = v => (v > 0 ? `+${v}` : `${v}`);
const stageName = k => T(`PMP.TokenFx.stageShort.${k}`);

const logoEmoji = e => `<span class="logo-emoji">${e}</span>`;
const logoImg = src => `<img class="logo-img" src="${esc(src)}" alt="">`;

/* -------------------------------------------- */
/*  Estágios                                    */
/* -------------------------------------------- */

/**
 * Roda com os 8 estágios (como a Pokébola): − / + em cada fatia ajustam 1 estágio; tocar na fatia abre a
 * escolha do valor exato. Engrenagem: escala dos menus.
 */
export function openStagesRadial(actor) {
  if (!actor?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  const state = { gear: false };
  const draw = () => {
    const stages = actor.system.attributes.stages ?? {};
    const any = STAGE_ORDER.some(k => Number(stages[k] ?? 0));
    const list = STAGE_ORDER.map(k => {
      const v = Number(stages[k] ?? 0);
      const pill = v ? `<g class="val ${v > 0 ? "up" : "down"}"><rect rx="5"/><text>${signed(v)}</text></g>` : `<text class="zero">0</text>`;
      return {
        id: k, cls: v > 0 ? "up" : v < 0 ? "down" : "",
        extra: mid => `<text x="${mid.x}" y="${mid.y - 22}" class="icon">${STAGE_ICON[k]}</text>
          <text x="${mid.x}" y="${mid.y + 2}" class="label">${esc(stageName(k).toUpperCase())}</text>
          <g transform="translate(${mid.x} ${mid.y + 20})">${pill}</g>
          <g class="pmp-step" data-step="-1" data-k="${k}"><circle cx="${mid.x - 20}" cy="${mid.y + 44}" r="10"/><text x="${mid.x - 20}" y="${mid.y + 48}">−</text></g>
          <g class="pmp-step" data-step="1" data-k="${k}"><circle cx="${mid.x + 20}" cy="${mid.y + 44}" r="10"/><text x="${mid.x + 20}" y="${mid.y + 48}">+</text></g>`
      };
    });
    const svg = donutSVG(list, { r0: 82, r1: 206, labelR: 144, gap: 0.008, offset: -Math.PI / 8, center: coreSVG(actor.name, T("PMP.TokenFx.stagesCaption"), { img: actor.img }) });
    return `${menuHead({ logo: logoEmoji("⚡"), title: T("PMP.TokenFx.stagesTitle"), sub: T("PMP.TokenFx.stagesSub"), gearOn: state.gear })}
      <div class="pmp-ring pmp-ring-stages">${svg}</div>
      <div class="pmp-ring-foot"><span>${esc(T("PMP.TokenFx.stagesFoot"))}</span>
        ${any ? `<button type="button" class="pmp-foot-btn" data-reset>${esc(T("PMP.TokenFx.stagesReset"))}</button>` : ""}</div>`;
  };
  const redraw = () => level1(replacePanel(draw()));
  const level1 = panel => {
    sizePills(panel);
    bindHead(panel, { toggle: () => { state.gear = !state.gear; redraw(); } });
    panel.querySelectorAll(".pmp-step").forEach(g => g.addEventListener("click", async ev => {
      ev.stopPropagation();
      const key = g.dataset.k;
      const cur = Number(actor.system.attributes.stages?.[key] ?? 0);
      const d = stageDelta(cur, Math.max(-6, Math.min(6, cur + Number(g.dataset.step))));
      if (d) await actor.changeStage(key, d);
      redraw();
    }));
    panel.querySelector("[data-reset]")?.addEventListener("click", async () => {
      for (const k of STAGE_ORDER) {
        const cur = Number(actor.system.attributes.stages?.[k] ?? 0);
        if (cur) await actor.changeStage(k, -cur);
      }
      redraw();
    });
    onSlices(panel, (key, ev) => { if (!ev.target.closest(".pmp-step")) level2(key); });
  };
  const level2 = key => {
    const v = Number(actor.system.attributes.stages?.[key] ?? 0);
    const btn = n => `<button type="button" class="pmp-stage-btn ${n > 0 ? "up" : "down"} ${n === v ? "current" : ""}" data-v="${n}">${signed(n)}</button>`;
    const panel = replacePanel(`${menuHead({ logo: logoEmoji(STAGE_ICON[key]), title: T("PMP.TokenFx.adjust", { name: stageName(key) }), sub: actor.name, gear: false })}
      <div class="pmp-rcard sub">
      <button type="button" class="pmp-back" data-back>← ${esc(T("PMP.TokenFx.backStages"))}</button>
      <p class="pmp-sub-cur">${esc(T("PMP.TokenFx.currentStage"))} <b>${signed(v)}</b></p>
      <div class="pmp-stage-cols">
        <div><h4 class="up">${esc(T("PMP.TokenFx.positive"))}</h4><div class="grid">${[1, 2, 3, 4, 5, 6].map(btn).join("")}</div></div>
        <div><h4 class="down">${esc(T("PMP.TokenFx.negative"))}</h4><div class="grid">${[-1, -2, -3, -4, -5, -6].map(btn).join("")}</div></div>
      </div>
      <hr><button type="button" class="pmp-wide-btn" data-v="0">${esc(T("PMP.TokenFx.stageRemove"))}</button>
    </div>`);
    panel.querySelector("[data-back]").addEventListener("click", redraw);
    panel.querySelectorAll("[data-v]").forEach(b => b.addEventListener("click", async () => {
      const cur = Number(actor.system.attributes.stages?.[key] ?? 0);
      const d = stageDelta(cur, Number(b.dataset.v));
      if (d) await actor.changeStage(key, d);
      redraw();
    }));
  };
  level1(openOverlay(draw(), { className: "pmp-theme-ball pmp-theme-stages", footer: false }));
}

/** Ajusta os retângulos das pílulas ao texto (SVG não tem "auto"). */
function sizePills(panel) {
  panel.querySelectorAll(".val, .cpill").forEach(g => {
    const t = g.querySelector("text"), r = g.querySelector("rect");
    const w = Math.max(26, (t.getComputedTextLength?.() || 18) + 12);
    r.setAttribute("x", -w / 2); r.setAttribute("y", -11); r.setAttribute("width", w); r.setAttribute("height", 18);
    t.setAttribute("y", 3);
  });
}

/* -------------------------------------------- */
/*  Condições                                   */
/* -------------------------------------------- */

/** Cor de cada condição (fatias, quadrados e ícones do token). */
export const CONDITION_COLOR = {
  burned: "#ef4444", frozen: "#38bdf8", paralyzed: "#facc15", poisoned: "#a855f7", badlyPoisoned: "#ec4899",
  drowsy: "#94a3b8", asleep: "#6366f1", stunned: "#f59e0b", confused: "#22c55e", charmed: "#f472b6",
  infatuated: "#fb7185", frightened: "#a78bfa", restrained: "#a8a29e", grappled: "#d97706", prone: "#0ea5e9",
  blinded: "#64748b", nauseated: "#84cc16", exhausted: "#a8a29e", fascinated: "#06b6d4", incapacitated: "#dc2626",
  invisible: "#94a3b8", slowed: "#14b8a6", petrified: "#a8a29e", bleeding: "#dc2626", suffocating: "#0891b2",
  deafened: "#78716c", fainted: "#64748b", dodging: "#22d3ee", hidden: "#475569", surprised: "#f97316", concentrating: "#a855f7", burrowed: "#92400e", dispirited: "#64748b", weakened: "#a16207", onFire: "#ea580c", bewitched: "#db2777", submerged: "#2563eb",
  coverHalf: "#78716c", coverThreeQuarters: "#57534e", coverTotal: "#44403c"
};

const GROUPS = {
  nonVolatile: { keys: () => NON_VOLATILE },
  volatile: { keys: () => VOLATILE.filter(k => k in CONFIG.PMP.conditions) },
  other: { keys: () => Object.keys(CONFIG.PMP.conditions).filter(k => !NON_VOLATILE.includes(k) && !VOLATILE.includes(k) && k !== "gracePeriod") }
};
const condName = k => T(CONFIG.PMP.conditions[k].label);
const condArt = k => CONFIG.PMP.conditions[k].art ?? CONFIG.PMP.conditions[k].img;

/**
 * Roda de condições (como a Pokébola): abas Não-voláteis / Voláteis / Outras; cada fatia é uma condição
 * com a sua imagem; tocar aplica ou remove. Engrenagem: escala dos menus.
 */
export function openConditionsRadial(actor) {
  if (!actor?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  const state = { tab: "nonVolatile", page: 0, gear: false };
  const draw = () => {
    const keys = GROUPS[state.tab].keys();
    const pg = page(keys, state.page, 9);
    state.page = pg.index;
    const list = pg.items.map(k => {
      const on = actor.statuses.has(k);
      const nm = condName(k);
      return {
        id: k, cls: `cond ${on ? "on" : ""}`, active: on, style: `--cc:${CONDITION_COLOR[k] ?? "#64748b"}`,
        extra: mid => `<title>${esc(`${nm} — ${conditionHint(k)}`)}</title>
          <image href="${esc(condArt(k))}" x="${mid.x - 21}" y="${mid.y - 44}" width="42" height="42"/>
          <text x="${mid.x}" y="${mid.y + 14}" class="label">${esc((nm.length > 16 ? `${nm.slice(0, 15)}…` : nm).toUpperCase())}</text>
          ${on ? `<g class="cpill" transform="translate(${mid.x} ${mid.y + 32})"><rect rx="5"/><text>${esc(T("PMP.TokenFx.condOn").toUpperCase())}</text></g>` : ""}`
      };
    });
    const count = id => GROUPS[id].keys().filter(k => actor.statuses.has(k)).length || "";
    const tabs = ["nonVolatile", "volatile", "other"].map(id => ({ id, label: T(`PMP.TokenFx.cond.${id}`), on: state.tab === id, badge: count(id) }));
    const activeCount = [...actor.statuses].filter(k => k in CONFIG.PMP.conditions && k !== "gracePeriod").length;
    const caption = T("PMP.TokenFx.condActive", { n: activeCount });
    const svg = donutSVG(list, { r0: 82, r1: 206, labelR: 146, gap: 0.01, offset: -Math.PI / Math.max(list.length, 1), center: coreSVG(actor.name, caption, { img: actor.img }) });
    const pager = pg.pages > 1 ? `<div class="pager"><button type="button" data-page="-1">‹</button><span>${pg.index + 1}/${pg.pages}</span><button type="button" data-page="1">›</button></div>` : "";
    return `${menuHead({ logo: logoImg(condArt("confused")), title: T("PMP.TokenFx.condTitle"), sub: T(`PMP.TokenFx.condTabHint.${state.tab}`), tabs, gearOn: state.gear })}
      <div class="pmp-ring pmp-ring-cond">${svg}</div>
      <div class="pmp-ring-foot"><span data-desc>${esc(T("PMP.TokenFx.condFoot"))}</span></div>${pager}`;
  };
  const redraw = () => level1(replacePanel(draw()));
  const level1 = panel => {
    sizePills(panel);
    bindHead(panel, { toggle: () => { state.gear = !state.gear; redraw(); } });
    panel.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => { state.tab = b.dataset.tab; state.page = 0; redraw(); }));
    panel.querySelectorAll("[data-page]").forEach(b => b.addEventListener("click", () => { state.page += Number(b.dataset.page); redraw(); }));
    const desc = panel.querySelector("[data-desc]");
    panel.querySelectorAll(".pmp-slice.cond").forEach(g => g.addEventListener("pointerenter", () => {
      const k = g.dataset.id;
      if (desc) desc.textContent = `${condName(k)}: ${conditionHint(k)}`;
    }));
    onSlices(panel, async k => {
      const name = condName(k);
      // Exaustão tem níveis (1–6): escolhe o nível (0 remove).
      if (k === "exhausted") {
        await promptExhaustion(actor);
        return redraw();
      }
      if (actor.statuses.has(k)) {
        if (!await confirm(T("PMP.TokenFx.removeCondition", { name: actor.name, condition: name }))) return;
        await actor.removeCondition(k);
      } else {
        // Não-volátil: só uma por vez — confirma a troca.
        const other = NON_VOLATILE.includes(k) ? NON_VOLATILE.find(s => s !== k && actor.statuses.has(s)) : null;
        if (other) {
          const ok = await confirm(T("PMP.TokenFx.replaceCondition", { name: actor.name, old: condName(other), condition: name }));
          if (!ok) return;
          await actor.removeCondition(other, { grace: false });
        }
        await actor.applyCondition(k);
      }
      redraw();
    });
  };
  level1(openOverlay(draw(), { className: "pmp-theme-ball pmp-theme-cond", footer: false }));
}

async function confirm(text) {
  const D = foundry.applications?.api?.DialogV2;
  if (D) return D.confirm({ window: { title: T("PMP.TokenFx.conditions") }, content: `<p>${esc(text)}</p>`, rejectClose: false });
  return window.confirm(text);
}

export { closeOverlay };
