/**
 * Menus radiais de Estágios e de Condições do Pokémon. Aplicam pelos métodos do sistema:
 * changeStage (sem origem = mudança manual) e applyCondition / removeCondition (imunidades valem).
 */
import { NON_VOLATILE, VOLATILE } from "../rules/conditions.mjs";
import { stageDelta } from "../rules/token-fx.mjs";
import { openOverlay, replacePanel, donutSVG, onSlices, closeOverlay } from "./radial.mjs";
import { T, esc, STAGE_ABBR, conditionHint } from "./fx-common.mjs";

const STAGE_ORDER = ["atk", "spa", "def", "spd", "spe", "acc", "eva", "crit"];
const signed = v => (v > 0 ? `+${v}` : `${v}`);

/* -------------------------------------------- */
/*  Estágios                                    */
/* -------------------------------------------- */

export function openStagesRadial(actor, at = null) {
  if (!actor?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  const draw = () => {
    const stages = actor.system.attributes.stages ?? {};
    const list = STAGE_ORDER.map(k => {
      const v = Number(stages[k] ?? 0);
      return { id: k, label: T(CONFIG.PMP.stages[k]), sub: signed(v), color: v > 0 ? "#16a34a" : v < 0 ? "#dc2626" : "#334155", active: v !== 0 };
    });
    const center = `<g class="pmp-radial-core" data-close="1"><circle cx="210" cy="210" r="70"/><text x="210" y="205" class="label">${esc(T("PMP.Stage.label"))}</text><text x="210" y="225" class="sub">${esc(actor.name)}</text></g>`;
    return `<div class="pmp-radial pmp-radial-stages">${donutSVG(list, { center })}</div>`;
  };
  const level1 = panel => {
    panel.querySelector("[data-close]")?.addEventListener("click", closeOverlay);
    onSlices(panel, key => level2(key));
  };
  const level2 = key => {
    const v = Number(actor.system.attributes.stages?.[key] ?? 0);
    const btn = n => `<button type="button" class="pmp-stage-btn ${n > 0 ? "up" : n < 0 ? "down" : "zero"} ${n === v ? "current" : ""}" data-v="${n}">${n === 0 ? esc(T("PMP.TokenFx.stageRemove")) : signed(n)}</button>`;
    const panel = replacePanel(`<div class="pmp-radial-card">
      <header><button type="button" class="back" data-back><i class="fa-solid fa-arrow-left"></i></button>
        <h3>${esc(T(CONFIG.PMP.stages[key]))} <small>(${STAGE_ABBR[key]} ${signed(v)})</small></h3></header>
      <div class="pmp-stage-grid">
        <div class="row">${[1, 2, 3, 4, 5, 6].map(btn).join("")}</div>
        <div class="row">${[-1, -2, -3, -4, -5, -6].map(btn).join("")}</div>
        <div class="row">${btn(0)}</div>
      </div></div>`);
    panel.querySelector("[data-back]").addEventListener("click", () => level1(replacePanel(draw())));
    panel.querySelectorAll("[data-v]").forEach(b => b.addEventListener("click", async () => {
      const cur = Number(actor.system.attributes.stages?.[key] ?? 0);
      const d = stageDelta(cur, Number(b.dataset.v));
      if (d) await actor.changeStage(key, d);
      level1(replacePanel(draw()));
    }));
  };
  level1(openOverlay(draw(), { at, className: "pmp-theme-green" }));
}

/* -------------------------------------------- */
/*  Condições                                   */
/* -------------------------------------------- */

const GROUPS = {
  nonVolatile: { color: "#db2777", keys: () => NON_VOLATILE },
  volatile: { color: "#7c3aed", keys: () => VOLATILE.filter(k => k in CONFIG.PMP.conditions) },
  other: { color: "#475569", keys: () => Object.keys(CONFIG.PMP.conditions).filter(k => !NON_VOLATILE.includes(k) && !VOLATILE.includes(k) && k !== "gracePeriod") }
};

export function openConditionsRadial(actor, at = null) {
  if (!actor?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  const draw = () => {
    const list = Object.entries(GROUPS).map(([id, g]) => {
      const active = g.keys().filter(k => actor.statuses.has(k));
      return { id, label: T(`PMP.TokenFx.cond.${id}`), sub: active.length ? active.map(k => T(CONFIG.PMP.conditions[k].label)).join(", ").slice(0, 26) : "—", color: g.color, active: !!active.length };
    });
    const center = `<g class="pmp-radial-core" data-close="1"><circle cx="210" cy="210" r="70"/><text x="210" y="205" class="label">${esc(T("PMP.TokenFx.conditions"))}</text><text x="210" y="225" class="sub">${esc(actor.name)}</text></g>`;
    return `<div class="pmp-radial pmp-radial-conditions">${donutSVG(list, { center })}</div>`;
  };
  const level1 = panel => {
    panel.querySelector("[data-close]")?.addEventListener("click", closeOverlay);
    onSlices(panel, id => level2(id));
  };
  const level2 = group => {
    const keys = GROUPS[group].keys();
    const rows = keys.map(k => {
      const c = CONFIG.PMP.conditions[k];
      const on = actor.statuses.has(k);
      return `<button type="button" class="pmp-cond-row ${on ? "active" : ""}" data-k="${k}">
        <img src="${esc(c.img)}" alt=""><span class="txt"><strong>${esc(T(c.label))}</strong><small>${esc(conditionHint(k))}</small></span>
        <i class="fa-solid ${on ? "fa-xmark" : "fa-plus"}"></i></button>`;
    }).join("");
    const panel = replacePanel(`<div class="pmp-radial-card wide">
      <header><button type="button" class="back" data-back><i class="fa-solid fa-arrow-left"></i></button>
        <h3>${esc(T(`PMP.TokenFx.cond.${group}`))}</h3></header>
      ${group === "nonVolatile" ? `<p class="hint">${esc(T("PMP.TokenFx.nonVolatileHint"))}</p>` : ""}
      <div class="pmp-cond-list">${rows}</div></div>`);
    panel.querySelector("[data-back]").addEventListener("click", () => level1(replacePanel(draw())));
    panel.querySelectorAll("[data-k]").forEach(b => b.addEventListener("click", async () => {
      const k = b.dataset.k;
      const name = T(CONFIG.PMP.conditions[k].label);
      if (actor.statuses.has(k)) {
        if (await confirm(T("PMP.TokenFx.removeCondition", { name: actor.name, condition: name }))) await actor.removeCondition(k);
      } else {
        // Não-volátil: só uma por vez — confirma a troca.
        const other = NON_VOLATILE.includes(k) ? NON_VOLATILE.find(s => s !== k && actor.statuses.has(s)) : null;
        if (other) {
          const ok = await confirm(T("PMP.TokenFx.replaceCondition", { name: actor.name, old: T(CONFIG.PMP.conditions[other].label), condition: name }));
          if (!ok) return;
          await actor.removeCondition(other, { grace: false });
        }
        await actor.applyCondition(k);
      }
      level2(group);
    }));
  };
  level1(openOverlay(draw(), { at, className: "pmp-theme-pink" }));
}

async function confirm(text) {
  const D = foundry.applications?.api?.DialogV2;
  if (D) return D.confirm({ window: { title: T("PMP.TokenFx.conditions") }, content: `<p>${esc(text)}</p>`, rejectClose: false });
  return window.confirm(text);
}
