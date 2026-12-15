/**
 * Menus de Estágios e de Condições do Pokémon (tela cheia). Aplicam pelos métodos do sistema:
 * changeStage (sem origem = mudança manual) e applyCondition / removeCondition (imunidades valem).
 */
import { NON_VOLATILE, VOLATILE } from "../rules/conditions.mjs";
import { stageDelta } from "../rules/token-fx.mjs";
import { openOverlay, replacePanel, donutSVG, coreSVG, onSlices, closeOverlay } from "./radial.mjs";
import { T, esc, conditionHint } from "./fx-common.mjs";

/** Ordem no sentido horário a partir do topo (como no protótipo). */
const STAGE_ORDER = ["eva", "crit", "atk", "spa", "def", "spd", "spe", "acc"];
export const STAGE_ICON = { acc: "🎯", eva: "👣", crit: "💥", atk: "⚔️", spa: "🔮", def: "🛡️", spd: "📯", spe: "💨" };
const signed = v => (v > 0 ? `+${v}` : `${v}`);
const stageName = k => T(`PMP.TokenFx.stageShort.${k}`);

function card(title, sub, body, cls = "") {
  return `<div class="pmp-rcard ${cls}">
    <header class="pmp-rcard-head"><h2>${title}</h2>${sub ? `<p>${esc(sub)}</p>` : ""}</header>
    ${body}
  </div>`;
}

/* -------------------------------------------- */
/*  Estágios                                    */
/* -------------------------------------------- */

export function openStagesRadial(actor) {
  if (!actor?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  const draw = () => {
    const stages = actor.system.attributes.stages ?? {};
    const list = STAGE_ORDER.map(k => {
      const v = Number(stages[k] ?? 0);
      const pill = v ? `<g class="val ${v > 0 ? "up" : "down"}"><rect rx="5"/><text>${signed(v)}</text></g>` : `<text class="zero">0</text>`;
      return {
        id: k, label: stageName(k), icon: STAGE_ICON[k],
        extra: mid => `<text x="${mid.x}" y="${mid.y - 10}" class="icon">${STAGE_ICON[k]}</text>
          <text x="${mid.x}" y="${mid.y + 14}" class="label">${esc(stageName(k).toUpperCase())}</text>
          <g transform="translate(${mid.x} ${mid.y + 34})">${pill}</g>`
      };
    });
    const svg = donutSVG(list, { r0: 82, r1: 206, labelR: 150, center: coreSVG(actor.name, T("PMP.TokenFx.stagesCaption")) });
    return card(`<span class="ico">⚡</span> ${esc(T("PMP.TokenFx.stagesTitle"))}`, T("PMP.TokenFx.stagesSub"), `<div class="pmp-ring pmp-ring-stages">${svg}</div>`, "stages");
  };
  const level1 = panel => { sizePills(panel); onSlices(panel, key => level2(key)); };
  const level2 = key => {
    const v = Number(actor.system.attributes.stages?.[key] ?? 0);
    const btn = n => `<button type="button" class="pmp-stage-btn ${n > 0 ? "up" : "down"} ${n === v ? "current" : ""}" data-v="${n}">${signed(n)}</button>`;
    const panel = replacePanel(`<div class="pmp-rcard sub">
      <button type="button" class="pmp-back" data-back>← ${esc(T("PMP.TokenFx.backStages"))}</button>
      <h2 class="pmp-sub-title"><span class="ico">${STAGE_ICON[key]}</span> ${esc(T("PMP.TokenFx.adjust", { name: stageName(key) }).toUpperCase())}</h2>
      <p class="pmp-sub-cur">${esc(T("PMP.TokenFx.currentStage"))} <b>${signed(v)}</b></p>
      <div class="pmp-stage-cols">
        <div><h4 class="up">${esc(T("PMP.TokenFx.positive"))}</h4><div class="grid">${[1, 2, 3, 4, 5, 6].map(btn).join("")}</div></div>
        <div><h4 class="down">${esc(T("PMP.TokenFx.negative"))}</h4><div class="grid">${[-1, -2, -3, -4, -5, -6].map(btn).join("")}</div></div>
      </div>
      <hr><button type="button" class="pmp-wide-btn" data-v="0">${esc(T("PMP.TokenFx.stageRemove"))}</button>
    </div>`);
    panel.querySelector("[data-back]").addEventListener("click", () => level1(replacePanel(draw())));
    panel.querySelectorAll("[data-v]").forEach(b => b.addEventListener("click", async () => {
      const cur = Number(actor.system.attributes.stages?.[key] ?? 0);
      const d = stageDelta(cur, Number(b.dataset.v));
      if (d) await actor.changeStage(key, d);
      level1(replacePanel(draw()));
    }));
  };
  level1(openOverlay(draw(), { className: "pmp-theme-stages", footer: false }));
}

/** Ajusta os retângulos das pílulas ao texto (SVG não tem "auto"). */
function sizePills(panel) {
  panel.querySelectorAll(".val").forEach(g => {
    const t = g.querySelector("text"), r = g.querySelector("rect");
    const w = Math.max(26, (t.getComputedTextLength?.() || 18) + 12);
    r.setAttribute("x", -w / 2); r.setAttribute("y", -11); r.setAttribute("width", w); r.setAttribute("height", 18);
    t.setAttribute("y", 3);
  });
}

/* -------------------------------------------- */
/*  Condições                                   */
/* -------------------------------------------- */

/** Cor do quadrado do ícone de cada condição. */
export const CONDITION_COLOR = {
  burned: "#ef4444", frozen: "#38bdf8", paralyzed: "#facc15", poisoned: "#a855f7", badlyPoisoned: "#ec4899",
  drowsy: "#94a3b8", asleep: "#6366f1", stunned: "#f59e0b", confused: "#22c55e", charmed: "#f472b6",
  infatuated: "#fb7185", frightened: "#a78bfa"
};

const GROUPS = {
  volatile: { icon: "🌀", keys: () => VOLATILE.filter(k => k in CONFIG.PMP.conditions) },
  nonVolatile: { icon: "💔", keys: () => NON_VOLATILE },
  other: { icon: "✳️", keys: () => Object.keys(CONFIG.PMP.conditions).filter(k => !NON_VOLATILE.includes(k) && !VOLATILE.includes(k) && k !== "gracePeriod") }
};
const condName = k => T(CONFIG.PMP.conditions[k].label);

export function openConditionsRadial(actor) {
  if (!actor?.isOwner) return ui.notifications.warn(T("PMP.TokenFx.notOwner"));
  const draw = () => {
    // Metade direita: Voláteis; esquerda: Não-voláteis (como no protótipo).
    const list = ["volatile", "nonVolatile"].map(id => {
      const active = GROUPS[id].keys().filter(k => actor.statuses.has(k));
      return {
        id, cls: id, active: !!active.length,
        extra: (mid) => {
          const x = id === "volatile" ? 330 : 90;
          const pills = active.slice(0, 4).map((k, i) => `<g class="cpill" transform="translate(${x} ${262 + i * 22})"><rect rx="5"/><text>${esc(condName(k).toUpperCase())}</text></g>`).join("");
          return `<text x="${x}" y="196" class="icon">${GROUPS[id].icon}</text>
            <text x="${x}" y="222" class="label">${esc(T(`PMP.TokenFx.cond.${id}`).toUpperCase())}</text>
            <text x="${x}" y="238" class="hint">${esc(T(`PMP.TokenFx.condHint.${id}.0`))}</text>
            <text x="${x}" y="250" class="hint">${esc(T(`PMP.TokenFx.condHint.${id}.1`))}</text>${pills}`;
        }
      };
    });
    const svg = donutSVG(list, { r0: 0, r1: 206, center: coreSVG(actor.name, T("PMP.TokenFx.condCaption"), { r: 66 }) });
    const others = GROUPS.other.keys().filter(k => actor.statuses.has(k));
    const otherBtn = `<button type="button" class="pmp-other-btn ${others.length ? "on" : ""}" data-group="other">✳️ ${esc(T("PMP.TokenFx.cond.other"))}${others.length ? ` <b>${others.length}</b>` : ""}</button>`;
    return card(`<span class="ico">🧬</span> ${esc(T("PMP.TokenFx.condTitle"))}`, T("PMP.TokenFx.condSub"), `<div class="pmp-ring pmp-ring-cond">${svg}</div>${otherBtn}`, "conditions");
  };
  const level1 = panel => {
    sizePills(panel);
    panel.querySelectorAll(".cpill").forEach(g => {
      const t = g.querySelector("text"), r = g.querySelector("rect");
      const w = (t.getComputedTextLength?.() || 50) + 14;
      r.setAttribute("x", -w / 2); r.setAttribute("y", -10); r.setAttribute("width", w); r.setAttribute("height", 18);
      t.setAttribute("y", 3);
    });
    onSlices(panel, id => level2(id));
    panel.querySelector("[data-group]")?.addEventListener("click", () => level2("other"));
  };
  const level2 = group => {
    const rows = GROUPS[group].keys().map(k => {
      const c = CONFIG.PMP.conditions[k];
      const on = actor.statuses.has(k);
      return `<button type="button" class="pmp-cond-row ${on ? "active" : ""}" data-k="${k}" style="--cc:${CONDITION_COLOR[k] ?? "#64748b"}">
        <span class="sq"><i class="ico" style="--img:url(&quot;${esc(c.img)}&quot;)"></i></span>
        <span class="txt"><strong>${esc(condName(k).toUpperCase())}</strong><small>${esc(conditionHint(k))}</small></span>
        ${on ? `<i class="dot"></i>` : ""}</button>`;
    }).join("");
    const panel = replacePanel(`<div class="pmp-rcard sub list">
      <button type="button" class="pmp-back" data-back>← ${esc(T("PMP.TokenFx.backCategories"))}</button>
      <h2 class="pmp-sub-title"><span class="ico">${GROUPS[group].icon}</span> ${esc(T(`PMP.TokenFx.condList.${group}`).toUpperCase())}</h2>
      <p class="pmp-sub-cur">${esc(T("PMP.TokenFx.condPick"))}</p>
      <div class="pmp-cond-list">${rows}</div></div>`);
    panel.querySelector("[data-back]").addEventListener("click", () => level1(replacePanel(draw())));
    panel.querySelectorAll("[data-k]").forEach(b => b.addEventListener("click", async () => {
      const k = b.dataset.k;
      const name = condName(k);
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
      level1(replacePanel(draw()));
    }));
  };
  level1(openOverlay(draw(), { className: "pmp-theme-cond", footer: false }));
}

async function confirm(text) {
  const D = foundry.applications?.api?.DialogV2;
  if (D) return D.confirm({ window: { title: T("PMP.TokenFx.conditions") }, content: `<p>${esc(text)}</p>`, rejectClose: false });
  return window.confirm(text);
}

export { closeOverlay };
