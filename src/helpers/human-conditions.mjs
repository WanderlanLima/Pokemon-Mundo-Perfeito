/**
 * Condições de humanos e ajustes (Livro de Regras, p. 70–71). Configuração: autoStatusTurnEffects.
 *
 *  - Confuso (humano): 1d6 no início do turno/janela: 1–2 anda numa direção do 1d8, 3–4 não age, 5–6 acaba.
 *  - Em Chamas: 1d6 de fogo no fim; ação padrão apaga; água (terreno água ou Submerso) apaga.
 *  - Envenenado (humano): 1d6 no fim do turno (o Mestre pode trocar por outra condição).
 *  - Enfeitiçado: não ataca nem mira efeitos nocivos em quem o enfeitiçou.
 *  - Amedrontado: não se aproxima da fonte do medo (aviso). Enjoado: padrão OU movimento (aviso). Lento: sem Disparada.
 *  - Fascinado: "Sacudir" (ação) acaba; dano também (actor.applyDamage).
 */
import { SYSTEM_ID } from "../config.mjs";
import { humanConfusion, compass, ON_FIRE_DAMAGE, HUMAN_POISON_DAMAGE } from "../rules/conditions.mjs";
import { ownerCall } from "./socket.mjs";
import { tokenOf } from "./abilities.mjs";
import { edgeMeters } from "./condition-effects.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);
const isHuman = a => !!a && a.type !== "pokemon";

export const humanEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoStatusTurnEffects"); } catch { return false; }
};

async function chat(actor, html, rolls = [], { gmOnly = false } = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-human">${html}</div>`, rolls,
    ...(gmOnly ? { whisper: gmIds() } : {})
  });
}

/** Início do turno (ou da janela) de um humano: Confuso. */
export async function humanStartOfTurn(actor) {
  if (!humanEnabled() || !isHuman(actor) || (actor.system?.attributes?.hp?.value ?? 1) <= 0) return;
  if (!actor.statuses.has("confused")) return;
  const r = await new Roll("1d6").evaluate();
  const what = humanConfusion(r.total);
  if (what === "end") {
    await call(actor, "toggleStatusEffect", "confused", { active: false });
    return chat(actor, `<p>${T("PMP.Human.confusedEnd", { name: esc(actor.name), roll: r.total })}</p>`, [r]);
  }
  if (what === "idle") {
    // Não age neste turno: incapacitado até o fim dele.
    if (!actor.statuses.has("incapacitated")) {
      await call(actor, "toggleStatusEffect", "incapacitated", { active: true });
      await call(actor, "setFlag", SYSTEM_ID, "confusedIdle", true);
    }
    return chat(actor, `<p class="pmp-fail">${T("PMP.Human.confusedIdle", { name: esc(actor.name), roll: r.total })}</p>`, [r]);
  }
  const dir = await new Roll("1d8").evaluate();
  return chat(actor, `<p class="pmp-fail">${T("PMP.Human.confusedWander", { name: esc(actor.name), roll: r.total, dir: compass(dir.total) })}</p>`, [r, dir]);
}

/** Fim do turno (ou da janela) de um humano: Em Chamas, Envenenado; Confuso que não agiu volta a agir. */
export async function humanEndOfTurn(actor) {
  if (!humanEnabled() || !isHuman(actor)) return;
  if (actor.getFlag(SYSTEM_ID, "confusedIdle")) {
    await call(actor, "unsetFlag", SYSTEM_ID, "confusedIdle");
    if (actor.statuses.has("incapacitated")) await call(actor, "toggleStatusEffect", "incapacitated", { active: false });
  }
  if ((actor.system?.attributes?.hp?.value ?? 1) <= 0) return;
  if (actor.statuses.has("onFire")) {
    // Água apaga (terreno de água ou Submerso).
    let wet = actor.statuses.has("submerged");
    try { wet ||= (await import("./terrain.mjs")).actorTerrain(actor).kinds.has("water"); } catch { /* sem terreno */ }
    if (wet) {
      await call(actor, "toggleStatusEffect", "onFire", { active: false });
      await chat(actor, `<p>${T("PMP.Human.fireWater", { name: esc(actor.name) })}</p>`);
    } else {
      const r = await new Roll(ON_FIRE_DAMAGE).evaluate();
      await call(actor, "applyDamage", r.total, { moveType: "fire" });
      await chat(actor, `<p class="pmp-fail">${T("PMP.Human.fireTick", { name: esc(actor.name), amount: r.total })}</p>`, [r]);
    }
  }
  if (actor.statuses.has("poisoned") && !actor.statuses.has("petrified")) {
    const r = await new Roll(HUMAN_POISON_DAMAGE).evaluate();
    await call(actor, "applyDamage", r.total, { typeless: true });
    await chat(actor, `<p class="pmp-fail">${T("PMP.Human.poisonTick", { name: esc(actor.name), amount: r.total })}</p>`, [r]);
  }
}

/** Ação: apagar as chamas com as mãos. */
export async function extinguishAction(actor) {
  if (!actor.statuses.has("onFire")) return ui.notifications.warn(T("PMP.Human.notOnFire", { name: actor.name }));
  if (game.combat?.started) await (await import("./actions.mjs")).spendAction(actor, "std");
  await call(actor, "toggleStatusEffect", "onFire", { active: false });
  return chat(actor, `<p>${T("PMP.Human.extinguished", { name: esc(actor.name) })}</p>`);
}

/** Ação: sacudir uma criatura Fascinada a 1,5 m. */
export async function shakeAction(actor) {
  const near = (tokenOf(actor)?.parent?.tokens ?? []).map(t => t.actor)
    .filter(a => a && a !== actor && a.statuses?.has("fascinated") && (edgeMeters(actor, a) ?? 0) <= 1.5);
  if (!near.length) return ui.notifications.warn(T("PMP.Human.noFascinated"));
  let target = near[0];
  if (near.length > 1) {
    const uuid = await foundry.applications.api.DialogV2.prompt({
      window: { title: T("PMP.Economy.action.shake") }, rejectClose: false,
      content: `<div class="form-group"><select name="t">${near.map(a => `<option value="${a.uuid}">${esc(a.name)}</option>`).join("")}</select></div>`,
      ok: { callback: (ev, b) => b.form.elements.t.value }
    });
    target = uuid ? fromUuidSync(uuid) : null;
  }
  if (!target) return null;
  if (game.combat?.started) await (await import("./actions.mjs")).spendAction(actor, "std");
  await call(target, "toggleStatusEffect", "fascinated", { active: false });
  return chat(actor, `<p>${T("PMP.Human.shaken", { name: esc(actor.name), target: esc(target.name) })}</p>`);
}

/** Enfeitiçado: alvo que ele não pode atacar (quem o enfeitiçou), ou null. */
export function bewitchedBlocks(actor, targets = []) {
  if (!humanEnabled() || !actor?.statuses?.has("bewitched")) return null;
  const by = actor.getFlag(SYSTEM_ID, "bewitchedBy");
  return targets.find(t => t?.uuid === by) ?? null;
}

/** Depois de um movimento voluntário: Amedrontado não pode se aproximar da fonte. */
export async function frightenedMoveCheck(actor, origin) {
  if (!humanEnabled() || !actor?.statuses?.has("frightened")) return;
  const by = actor.getFlag(SYSTEM_ID, "frightenedBy");
  const src = by ? fromUuidSync(by) : null;
  const td = tokenOf(actor);
  if (!src || !td || !origin) return;
  const before = frightenedDistance(actor, origin), now = frightenedDistance(actor, { x: td.x, y: td.y });
  if (before !== null && now !== null && now < before - 0.01) {
    await chat(actor, `<p class="pmp-fail">${T("PMP.Human.frightenedCloser", { name: esc(actor.name), source: esc(src.name) })}</p>`, [], { gmOnly: true });
  }
}

/** Distância até a fonte do medo antes de mover (para comparar depois). */
export function frightenedDistance(actor, fromPos = null) {
  const by = actor?.getFlag?.(SYSTEM_ID, "frightenedBy");
  const src = by ? fromUuidSync(by) : null;
  const a = tokenOf(actor), b = src && tokenOf(src);
  if (!a || !b || !fromPos) return null;
  try {
    const size = a.parent.grid.size;
    const c = (d, p) => ({ x: (p?.x ?? d.x) + (d.width * size) / 2, y: (p?.y ?? d.y) + (d.height * size) / 2 });
    return canvas.grid.measurePath([c(a, fromPos), c(b)]).distance;
  } catch { return null; }
}
