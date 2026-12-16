/**
 * Ambiente (Livro de Regras, p. 62–63, 68, 71). Configuração: autoEnvironment.
 *
 *  - Luz e visão: luz do ponto pela cena (escuridão + fontes de luz do Foundry); sentidos do Pokémon
 *    (Visão no Escuro, Visão Verdadeira, Percepção às Cegas, Sentido Sísmico) lidos do texto `senses`.
 *    Penumbra: desvantagem em Percepção. Escuridão: efetivamente cego para ver aquilo (ataques).
 *  - Queda: líquido profundo, Amortecer Queda (reação, Acrobacia CD 15), entrada no líquido (CD 10).
 *  - Asfixia: prender o fôlego (tempo de jogo), sem ar (rodadas = mod. CON) e 0 PV; sem cura.
 *  - Sufocado: CON contra a CD do agente no início do turno; falha gasta a ação padrão.
 */
import { SYSTEM_ID } from "../config.mjs";
import { parseSenses, effectiveLight, seesInvisible, breathSeconds, chokeRounds, suffocateInterval, cushionDice } from "../rules/environment.mjs";
import { tokenOf } from "./abilities.mjs";
import { ownerCall } from "./socket.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);

export const environmentEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoEnvironment"); } catch { return false; }
};

async function chat(actor, html, rolls = [], { gmOnly = false } = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-environment">${html}</div>`, rolls,
    ...(gmOnly ? { whisper: gmIds() } : {})
  });
}

/* -------------------------------------------- */
/*  Sentidos e luz                              */
/* -------------------------------------------- */

/** Sentidos do ator em metros. Treinador: os do campo `senses`, se houver. */
export function sensesOf(actor) {
  const txt = actor?.system?.attributes?.senses ?? actor?.system?.senses ?? "";
  return parseSenses(typeof txt === "string" ? txt : "");
}

function centerOf(td) {
  const size = td?.parent?.grid?.size ?? canvas?.grid?.size ?? 100;
  return { x: td.x + ((td.width ?? 1) * size) / 2, y: td.y + ((td.height ?? 1) * size) / 2 };
}

/** Luz num ponto do canvas: "bright" | "dim" | "dark". */
export function lightAt(point) {
  if (!canvas?.ready || !point) return "bright";
  const env = canvas.environment;
  const darkness = Number(env?.darknessLevel ?? canvas.scene?.environment?.darknessLevel ?? 0) || 0;
  let level = darkness < 0.25 ? "bright" : darkness >= 0.75 ? "dark" : "dim";
  if (level === "bright") return level;
  try {
    if (env?.globalLightSource?.active) return "bright";
    for (const s of canvas.effects?.lightSources ?? []) {
      if (!s?.active || s === env?.globalLightSource) continue;
      if (!s.shape?.contains?.(point.x, point.y)) continue;
      const d = Math.hypot(point.x - (s.x ?? s.data?.x ?? 0), point.y - (s.y ?? s.data?.y ?? 0));
      if (d <= (Number(s.data?.bright) || 0)) return "bright";
      level = "dim";
    }
  } catch { /* API de luz diferente: fica a escuridão da cena */ }
  return level;
}

/** Luz no token do ator. */
export function actorLight(actor) {
  const td = tokenOf(actor);
  return td ? lightAt(centerOf(td)) : "bright";
}

/** Como `viewer` enxerga `target` (luz efetiva pelo lugar do alvo e pelos sentidos do observador). */
export function sightOf(viewer, target, distance = 0) {
  if (!environmentEnabled()) return "bright";
  return effectiveLight(actorLight(target), sensesOf(viewer), distance);
}

/** Percebe o Invisível tangível (às cegas / visão verdadeira no alcance). */
export const perceivesInvisible = (viewer, distance = 0) => environmentEnabled() && seesInvisible(sensesOf(viewer), distance);
/** Percepção às cegas / visão verdadeira no alcance: Cego não atrapalha. */
export const blindProof = (viewer, distance = 0) => {
  const s = sensesOf(viewer);
  return environmentEnabled() && (Number(s.blindsight) || 0) > 0 && distance <= s.blindsight + 0.01;
};

/** Percepção do próprio ator: penumbra → desvantagem; escuridão → falha no que depender da visão. */
export function perceptionLight(actor) {
  if (!environmentEnabled()) return null;
  const l = effectiveLight(actorLight(actor), sensesOf(actor), 0);
  // Perceptivo (Talento): penumbra não dá desvantagem na Percepção.
  if (l === "dim" && (actor.items ?? []).some(i => i.type === "feat" && i.system.identifier === "perceptivo")) return null;
  return l === "bright" ? null : l;
}

/* -------------------------------------------- */
/*  Queda                                       */
/* -------------------------------------------- */

/** Proficiente em Acrobacia (Amortecer Queda). */
function acrobat(actor) {
  const s = actor?.system?.skills?.acr;
  return !!s && ((s.effective ?? s.value ?? 0) > 0);
}

/**
 * Reação ao cair (o dono decide): Amortecer Queda (CD 15, proficiente em Acrobacia) ou, no líquido,
 * Atletismo/Acrobacia CD 10. Devolve os d6 a tirar.
 */
export async function fallReaction(actor, { liquid = false } = {}) {
  if (!environmentEnabled() || !actor?.isOwner) return 0;
  const can = liquid || acrobat(actor);
  if (!can) return 0;
  const dc = liquid ? 10 : 15;
  const skills = liquid ? ["ath", "acr"] : ["acr"];
  const pick = await foundry.applications.api.DialogV2.wait({
    window: { title: T(liquid ? "PMP.Env.liquidEntry" : "PMP.Env.cushion") }, rejectClose: false,
    content: `<p>${T(liquid ? "PMP.Env.liquidAsk" : "PMP.Env.cushionAsk", { name: esc(actor.name), dc })}</p>`,
    buttons: [...skills.map(k => ({ action: k, label: T(CONFIG.PMP.skills[k].label) })), { action: "no", label: T("PMP.Env.noReaction") }]
  });
  if (!pick || pick === "no") return 0;
  if (game.combat?.started) await (await import("./actions.mjs")).spendAction(actor, "reaction");
  const r = await actor.rollSkill(pick);
  if (!r) return 0;
  return cushionDice(r.total, dc);
}

/* -------------------------------------------- */
/*  Asfixia e Sufocado                          */
/* -------------------------------------------- */

const conMod = actor => actor?.system?.abilities?.con?.mod ?? 0;

/** Sem ar: não recupera PV nem estabiliza. */
export const cannotBreathe = actor => environmentEnabled() && !!actor?.getFlag?.(SYSTEM_ID, "breath")?.out;

/** Prende o fôlego (ou volta a respirar). */
export async function toggleHoldBreath(actor) {
  if (!actor) return null;
  const cur = actor.getFlag(SYSTEM_ID, "breath");
  if (cur) {
    await call(actor, "unsetFlag", SYSTEM_ID, "breath");
    return chat(actor, `<p>${T("PMP.Env.breathes", { name: esc(actor.name) })}</p>`);
  }
  const secs = breathSeconds(conMod(actor));
  await call(actor, "setFlag", SYSTEM_ID, "breath", { until: game.time.worldTime + secs, out: false, rounds: 0 });
  return chat(actor, `<p>${T("PMP.Env.holdBreath", { name: esc(actor.name), time: secs >= 60 ? `${secs / 60} min` : `${secs} s` })}</p>`);
}

/** Tempo de jogo: o fôlego acaba → sem ar. Sufocado fora de combate: teste de exaustão a cada intervalo. */
async function onWorldTime(worldTime) {
  if (!game.users.activeGM?.isSelf || !environmentEnabled()) return;
  const actors = new Set([...game.actors, ...(canvas.scene?.tokens ?? []).map(t => t.actor)].filter(Boolean));
  for (const a of actors) {
    const b = a.getFlag(SYSTEM_ID, "breath");
    if (b && !b.out && worldTime >= b.until) {
      await a.setFlag(SYSTEM_ID, "breath", { ...b, out: true, rounds: 0 });
      await chat(a, `<p class="pmp-fail">${T("PMP.Env.outOfAir", { name: esc(a.name), n: chokeRounds(conMod(a)) })}</p>`);
    }
    if (a.statuses?.has("suffocating")) await suffocateExposure(a, worldTime);
  }
}

async function suffocateExposure(actor, worldTime) {
  const s = actor.getFlag(SYSTEM_ID, "suffocate") ?? {};
  const every = suffocateInterval(conMod(actor));
  if (!Number.isFinite(s.since)) return actor.setFlag(SYSTEM_ID, "suffocate", { ...s, since: worldTime, next: worldTime + every });
  if (worldTime < s.next) return;
  await actor.setFlag(SYSTEM_ID, "suffocate", { ...s, next: worldTime + every });
  const dc = Number(s.dc) || 10;
  const r = await actor.rollSavingThrow("con", { dc });
  if (r && r.total < dc) {
    const ex = (await import("../rules/condition-effects.mjs")).exhaustionOf?.(actor) ?? 0;
    await chat(actor, `<p class="pmp-fail">${T("PMP.Env.suffocateExhaust", { name: esc(actor.name), level: ex + 1 })}</p>`);
    if (actor.statuses.has("exhausted")) await actor.setFlag(SYSTEM_ID, "exhaustion", ex + 1);
    else await actor.toggleStatusEffect("exhausted", { active: true });
  }
}

/** Início do turno: sem ar conta as rodadas; Sufocado faz o teste de CON (falha gasta a ação padrão). */
export async function environmentStartOfTurn(actor) {
  if (!environmentEnabled() || !actor || !game.users.activeGM?.isSelf) return;
  const b = actor.getFlag(SYSTEM_ID, "breath");
  if (b?.out) {
    const rounds = (b.rounds ?? 0) + 1;
    await actor.setFlag(SYSTEM_ID, "breath", { ...b, rounds });
    if (rounds > chokeRounds(conMod(actor))) {
      const hp = actor.system.attributes.hp;
      if (hp.value > 0) await actor.applyDamage(hp.value + (hp.temp ?? 0), { typeless: true });
      await chat(actor, `<p class="pmp-fail">${T("PMP.Env.choked", { name: esc(actor.name) })}</p>`);
    } else {
      await chat(actor, `<p class="pmp-fail">${T("PMP.Env.choking", { name: esc(actor.name), n: rounds, max: chokeRounds(conMod(actor)) })}</p>`);
    }
  }
  if (actor.statuses?.has("suffocating")) {
    const dc = Number(actor.getFlag(SYSTEM_ID, "suffocate")?.dc) || 10;
    const r = await actor.rollSavingThrow("con", { dc });
    if (r && r.total < dc) {
      const { spendAction } = await import("./actions.mjs");
      await spendAction(actor, "std");
      await chat(actor, `<p class="pmp-fail">${T("PMP.Env.coughing", { name: esc(actor.name), dc })}</p>`);
    }
  }
}

/** Ao ganhar Sufocado: o Mestre informa a CD do agente. */
async function askSuffocateDC(actor) {
  const dc = await foundry.applications.api.DialogV2.prompt({
    window: { title: T("PMP.Condition.suffocating") }, rejectClose: false,
    content: `<div class="form-group"><label>${T("PMP.Env.suffocateDC")}</label><input type="number" name="dc" value="12" min="1" max="30"></div>`,
    ok: { callback: (ev, b) => Number(b.form.elements.dc.value) || 10 }
  });
  await actor.setFlag(SYSTEM_ID, "suffocate", { dc: dc ?? 10, since: game.time.worldTime, next: game.time.worldTime + suffocateInterval(conMod(actor)) });
}

/**
 * Token novo de Pokémon: sentidos viram visão e detecção do Foundry (só se o token ainda não tiver
 * visão configurada). Visão no Escuro → modo darkvision; Visão Verdadeira → seeAll;
 * Percepção às Cegas → senseAll; Sentido Sísmico → feelTremor.
 */
function sensesToToken(doc, data) {
  const actor = doc.actor;
  if (!environmentEnabled() || actor?.type !== "pokemon") return;
  const s = sensesOf(actor);
  if (!Object.keys(s).length) return;
  const units = doc.parent?.grid?.units ?? "m";
  const conv = m => (/ft|p[eé]s/i.test(units) ? Math.round(m / 0.3) : m);
  const patch = {};
  if (s.darkvision && !(data.sight?.range > 0)) {
    patch["sight.enabled"] = true;
    patch["sight.range"] = conv(s.darkvision);
    patch["sight.visionMode"] = "darkvision";
  }
  const modes = [...(data.detectionModes ?? doc.detectionModes ?? [])].map(m => ({ ...m }));
  const add = (id, m) => { if (m && !modes.some(x => x.id === id)) modes.push({ id, enabled: true, range: conv(m) }); };
  add("seeAll", s.truesight); add("senseAll", s.blindsight); add("feelTremor", s.tremorsense);
  if (modes.length !== (data.detectionModes ?? doc.detectionModes ?? []).length) patch.detectionModes = modes;
  if (Object.keys(patch).length) doc.updateSource(patch);
}

export function registerEnvironment() {
  Hooks.on("updateWorldTime", onWorldTime);
  Hooks.on("preCreateToken", (doc, data) => { try { sensesToToken(doc, data); } catch (err) { console.warn("PMP | sentidos no token", err); } });
  Hooks.on("createActiveEffect", (effect, options, userId) => {
    if (!game.users.activeGM?.isSelf || !environmentEnabled()) return;
    if (effect.statuses?.has("suffocating") && effect.parent instanceof Actor) askSuffocateDC(effect.parent);
  });
  Hooks.on("deleteActiveEffect", (effect) => {
    if (!game.users.activeGM?.isSelf) return;
    if (effect.statuses?.has("suffocating") && effect.parent instanceof Actor) effect.parent.unsetFlag(SYSTEM_ID, "suffocate");
  });
  if (globalThis.pmp) Object.assign(globalThis.pmp, { toggleHoldBreath, lightAt, sensesOf });
}
