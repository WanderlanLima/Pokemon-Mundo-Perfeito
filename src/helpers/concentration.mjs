/**
 * Concentração (regras puras em rules/concentration.mjs). Configuração: autoConcentration.
 *
 * Flag `concentration` no ator: {id, name, itemId, kind: "move"|"readied", combat, round, rounds}.
 * A condição visível "Concentrando" acompanha a flag: tirar o ícone encerra.
 *
 * Quebra (efeitos desfeitos): dano (teste de CON, um por fonte), incapacitado, 0 PV, recolhido,
 * outro Move de concentração, confusão (5–6), fim do combate.
 * Ao quebrar: o Move em preparo (Solar Beam, Focus Punch, Geomancy…) e o Move preparado (Preparar)
 * se perdem, com o PP; Telekinesis, Spotlight, Uproar e Laser Focus acabam.
 * Venceu pela duração: só tira a flag (o efeito acabou pelo próprio Move).
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  concentrationDC, breaksConcentration, concentrationRounds, concentrationExpired, UPROAR_RADIUS_M, UPROAR_BLOCKS
} from "../rules/concentration.mjs";
import { ownerCall } from "./socket.mjs";
import { tokenOf } from "./abilities.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const isGM = () => !!game.users.activeGM?.isSelf;
const isHuman = a => a?.type === "trainer";

export const concentrationEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoConcentration"); } catch { return false; }
};

export const concentrationOf = actor => actor?.getFlag?.(SYSTEM_ID, "concentration") ?? null;

async function chat(actor, html) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-conc">${html}</div>`
  });
}

/* -------------------------------------------- */
/*  Começar e encerrar                          */
/* -------------------------------------------- */

/**
 * Começa a concentração. Outra concentração ativa é quebrada antes.
 * @param {Actor} actor
 * @param {object} o {id, name, itemId, kind, duration}
 */
export async function startConcentration(actor, { id = "", name = "", itemId = null, kind = "move", duration = "" } = {}) {
  if (!concentrationEnabled() || !actor) return;
  const cur = concentrationOf(actor);
  // Repetir o mesmo Move (Uproar nos turnos seguintes): mantém.
  if (cur && cur.id === id && cur.kind === kind) return;
  if (cur) await breakConcentration(actor, "replaced");
  const combat = game.combat?.started ? game.combat : null;
  await call(actor, "setFlag", SYSTEM_ID, "concentration", {
    id, name, itemId, kind, combat: combat?.id ?? null, round: combat?.round ?? 0, rounds: concentrationRounds(duration)
  });
  if (!actor.statuses?.has("concentrating")) await call(actor, "toggleStatusEffect", "concentrating", { active: true });
  await chat(actor, `<p><i class="fa-solid fa-brain"></i> ${T("PMP.Conc.start", { name: esc(actor.name), move: esc(name) })}</p>`);
}

/** Tira a flag e o ícone (sem desfazer nada). */
async function clearConcentration(actor) {
  if (concentrationOf(actor)) await call(actor, "unsetFlag", SYSTEM_ID, "concentration");
  if (actor.statuses?.has("concentrating")) await call(actor, "toggleStatusEffect", "concentrating", { active: false });
}

/** Venceu (duração ou Move executado): só encerra. */
export async function finishConcentration(actor, id = null) {
  const cur = concentrationOf(actor);
  if (!cur || (id && cur.id !== id)) return;
  await clearConcentration(actor);
}

/**
 * Quebra a concentração e desfaz o que dependia dela.
 * @param {Actor} actor
 * @param {string} reason damage|incapacitated|recalled|replaced|confused|manual|combatEnd
 */
const breaking = new Set();
export async function breakConcentration(actor, reason = "manual", { silent = false } = {}) {
  const cur = concentrationOf(actor);
  if (!cur || breaking.has(actor.uuid)) return;
  breaking.add(actor.uuid);
  try { await doBreak(actor, cur, reason, silent); } finally { breaking.delete(actor.uuid); }
}
async function doBreak(actor, cur, reason, silent) {
  await clearConcentration(actor);
  const lost = [];
  // Move em preparo (dois turnos): perde o Move e o PP já gasto.
  const charging = actor.getFlag(SYSTEM_ID, "charging");
  if (charging && charging.id === cur.id) { await call(actor, "unsetFlag", SYSTEM_ID, "charging"); lost.push("charge"); }
  // Move preparado (Preparar): perdido com o PP.
  if (cur.kind === "readied" && actor.getFlag(SYSTEM_ID, "readied")) { await call(actor, "unsetFlag", SYSTEM_ID, "readied"); lost.push("readied"); }
  // Efeitos contínuos que dependem da concentração.
  const cont = actor.flags?.[SYSTEM_ID]?.cont ?? {};
  const drop = [];
  if (cur.id === "laser-focus" && cont.laser) drop.push("laser");
  if (cur.id === "uproar" && cont.uproar) drop.push("uproar");
  if (drop.length) await call(actor, "update", Object.fromEntries(drop.map(k => [`flags.${SYSTEM_ID}.cont.-=${k}`, null])));
  if (["telekinesis", "spotlight"].includes(cur.id)) await releaseTargets(actor, cur.id);
  if (!silent) {
    await chat(actor, `<p class="pmp-fail"><i class="fa-solid fa-brain"></i> ${T("PMP.Conc.broken", {
      name: esc(actor.name), move: esc(cur.name), reason: T(`PMP.Conc.reason.${reason}`)
    })}${lost.length ? ` ${T("PMP.Conc.lostPP")}` : ""}</p>`);
  }
}

/** Telekinesis e Spotlight de quem perdeu a concentração acabam nos alvos. */
async function releaseTargets(actor, id) {
  const key = id === "telekinesis" ? "telekinesis" : "spotlight";
  const actors = new Set((game.combat?.combatants ?? []).map(c => c.actor).filter(Boolean));
  for (const t of actors) {
    const e = t.flags?.[SYSTEM_ID]?.cont?.[key];
    if (!e || (e.by && e.by !== actor.uuid)) continue;
    await call(t, "update", { [`flags.${SYSTEM_ID}.cont.-=${key}`]: null });
    if (key === "telekinesis" && e.restrained && t.statuses?.has("restrained")) await call(t, "toggleStatusEffect", "restrained", { active: false });
  }
}

/* -------------------------------------------- */
/*  Teste ao sofrer dano                        */
/* -------------------------------------------- */

/** Teste de CON pela concentração (Sufocado: desvantagem). Falha quebra. */
export async function concentrationSave(actor, damage, { dc = null } = {}) {
  const cur = concentrationOf(actor);
  if (!cur || !concentrationEnabled()) return true;
  const target = dc ?? concentrationDC(damage);
  const suff = actor.statuses?.has("suffocating");
  const r = await actor.rollSavingThrow("con", suff ? { mode: -1 } : { event: { shiftKey: true } });
  if (!r) return true;
  const natural = r.dice?.[0]?.total;
  const ok = !r.pmpAutoFail && (natural === 20 || (natural !== 1 && r.total >= target));
  await chat(actor, `<p class="${ok ? "pmp-success" : "pmp-fail"}">${T(ok ? "PMP.Conc.kept" : "PMP.Conc.failed", {
    name: esc(actor.name), move: esc(cur.name), total: r.total, dc: target
  })}</p>`);
  if (!ok) await breakConcentration(actor, "damage", { silent: true });
  return ok;
}

/** Teste pedido pelo Mestre (distração): CD 10. */
export const distractionCheck = actor => concentrationSave(actor, 0, { dc: 10 });

/* -------------------------------------------- */
/*  Uproar e Spotlight                          */
/* -------------------------------------------- */

/** Algum Uproar ativo a até 9 m deste ator? */
export function uproarNear(actor) {
  if (!concentrationEnabled() || !game.combat?.started) return null;
  const me = tokenOf(actor);
  if (!me) return null;
  for (const c of game.combat.combatants) {
    const a = c.actor;
    if (!a?.flags?.[SYSTEM_ID]?.cont?.uproar) continue;
    const td = c.token;
    if (!td || td.parent?.id !== me.parent?.id) continue;
    if (a === actor || meters(me, td) <= UPROAR_RADIUS_M) return a;
  }
  return null;
}
function meters(a, b) {
  try {
    const size = a.parent.grid.size;
    const c = d => ({ x: d.x + (d.width * size) / 2, y: d.y + (d.height * size) / 2 });
    const raw = canvas.grid.measurePath([c(a), c(b)]).distance;
    const ft = (a.parent.grid.units ?? "m").toLowerCase().startsWith("f");
    return ft ? raw * 0.3 : raw;
  } catch { return Infinity; }
}

/** Uproar bloqueia Dormindo/Sonolento? */
export function uproarBlocks(actor, status) {
  if (!UPROAR_BLOCKS.includes(status)) return null;
  return uproarNear(actor);
}

/** Uproar: acorda quem dorme a até 9 m. */
export async function uproarWake(user) {
  if (!concentrationEnabled() || !game.combat?.started) return;
  const me = tokenOf(user);
  if (!me) return;
  for (const c of game.combat.combatants) {
    const a = c.actor, td = c.token;
    if (!a || !td || td.parent?.id !== me.parent?.id || meters(me, td) > UPROAR_RADIUS_M) continue;
    for (const k of UPROAR_BLOCKS) if (a.statuses?.has(k)) {
      await call(a, "toggleStatusEffect", k, { active: false });
      await chat(a, `<p>${T("PMP.Conc.uproarWake", { name: esc(a.name), user: esc(user.name) })}</p>`);
    }
  }
}

/** Spotlight no alvo: ataques contra têm vantagem; ele resiste com desvantagem. */
export function spotlit(actor) {
  if (!concentrationEnabled() || !game.combat?.started) return false;
  const s = actor?.flags?.[SYSTEM_ID]?.cont?.spotlight;
  return !!s && game.combat.round <= s.until;
}

/* -------------------------------------------- */
/*  Turno e ganchos                             */
/* -------------------------------------------- */

/** Início do turno de quem concentra: a duração venceu? Uproar oferece a repetição. */
export async function concentrationStartOfTurn(combat, actor) {
  if (!concentrationEnabled() || !actor) return;
  const cur = concentrationOf(actor);
  if (!cur) return;
  if (cur.combat && cur.combat !== combat.id) return clearConcentration(actor);
  if (cur.id === "uproar" && !concentrationExpired({ startRound: cur.round, rounds: cur.rounds, round: combat.round })) {
    const item = actor.items.get(cur.itemId);
    if (item) {
      await chat(actor, `<p>${T("PMP.Conc.uproarAgain", { name: esc(actor.name) })}</p>
        <button type="button" data-pmp-uproar="${actor.uuid}" data-item="${item.id}"><i class="fa-solid fa-volume-high"></i> ${esc(item.name)}</button>`);
    }
    return;
  }
  // Spotlight vale até o início do próximo turno de quem usou.
  if (cur.id === "spotlight" && combat.round > cur.round) return endWithEffects(actor);
  if (concentrationExpired({ startRound: cur.round, rounds: cur.rounds, round: combat.round })) {
    if (cur.id === "uproar") return endWithEffects(actor);
    return clearConcentration(actor);
  }
}
/** Fim natural que também tira os efeitos (Spotlight e Uproar acabam com a duração). */
async function endWithEffects(actor) {
  await breakConcentration(actor, "expired", { silent: true });
}

async function onUpdateActor(actor, changes, options, userId) {
  // Quem aplicou o dano faz o teste (as opções do preUpdate só existem nesse cliente).
  if (!concentrationEnabled() || userId !== game.user.id || !concentrationOf(actor)) return;
  // 0 PV: quebra.
  const hp = actor.system?.attributes?.hp;
  if (foundry.utils.hasProperty(changes, "system.attributes.hp.value") && (hp?.value ?? 1) <= 0) return breakConcentration(actor, "incapacitated");
  // Dano: um teste por fonte (cada aplicação de dano).
  const before = options?.pmpHpBefore;
  if (before && hp) {
    const lost = (before.value + (before.temp ?? 0)) - (hp.value + (hp.temp ?? 0));
    if (lost > 0) await concentrationSave(actor, lost);
  }
}
function onPreUpdateActor(actor, changes, options) {
  if (!concentrationEnabled() || !concentrationOf(actor)) return;
  if (!foundry.utils.hasProperty(changes, "system.attributes.hp")) return;
  const hp = actor.system?.attributes?.hp;
  if (hp) options.pmpHpBefore = { value: hp.value, temp: hp.temp ?? 0 };
}

function onCreateEffect(effect) {
  if (!concentrationEnabled() || !isGM()) return;
  const actor = effect.parent;
  if (!(actor instanceof Actor) || !concentrationOf(actor)) return;
  const k = breaksConcentration([...(effect.statuses ?? [])], { human: isHuman(actor) });
  if (k) breakConcentration(actor, "incapacitated");
}
function onDeleteEffect(effect) {
  if (!concentrationEnabled() || !isGM()) return;
  const actor = effect.parent;
  if (breaking.has(actor?.uuid)) return;
  // Tirar o ícone encerra à vontade (sem ação).
  if (actor instanceof Actor && effect.statuses?.has("concentrating") && concentrationOf(actor)) breakConcentration(actor, "manual");
}

function onRenderChat(message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  root?.querySelectorAll("[data-pmp-uproar]").forEach(btn => btn.addEventListener("click", async ev => {
    ev.preventDefault();
    const actor = await fromUuid(btn.dataset.pmpUproar);
    const item = actor?.items.get(btn.dataset.item);
    if (!item) return;
    const { useMove } = await import("../documents/move-workflow.mjs");
    return useMove(item, { skipPP: true });
  }));
}

export function registerConcentration() {
  // Mestre: teste de distração (CD 10) e quebra manual pela API.
  if (globalThis.pmp) Object.assign(globalThis.pmp, { concentrationCheck: distractionCheck, breakConcentration });
  Hooks.on("preUpdateActor", onPreUpdateActor);
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("createActiveEffect", onCreateEffect);
  Hooks.on("deleteActiveEffect", onDeleteEffect);
  Hooks.on("renderChatMessageHTML", onRenderChat);
  Hooks.on("deleteCombat", async combat => {
    if (!isGM()) return;
    for (const c of combat.combatants) if (c.actor && concentrationOf(c.actor)) await breakConcentration(c.actor, "combatEnd", { silent: true });
  });
}
