/**
 * Movimento, terreno e posição no Foundry (regras puras em rules/terrain.mjs). Configuração: autoTerrain.
 *
 *  - Comportamento de Região "Terreno" (`pokemon-mundo-perfeito.terrain`): tipos marcados pelo Mestre
 *    e o tipo do dano do terreno perigoso.
 *  - Custo do caminho (`pathCost`): amostra o trajeto a cada meio quadrado; terreno difícil, rastejar (Caído),
 *    nadar/escalar sem deslocamento próprio e o espaço de outras criaturas (difícil, salvo 2 categorias de
 *    diferença). Voo/levitação ignoram o difícil do chão. Teleporte (blink) não paga terreno.
 *  - Perigoso (dano = nível, uma vez por turno), movediço (parado fica Impedido; FOR CD 10 para sair),
 *    escorregadio (linha reta, empurrão do corpo a corpo, Disparada com Acrobacia CD 15),
 *    molhado (Elétrico espalha, Gelo prende, Fogo solta), lamacento (Elétrico pela metade), sólido (sem Dig).
 *  - Levantar-se custa metade do deslocamento; Escavado e emergir; queda (dano e Caído); voo a 0 cai.
 *  - Montaria: o Treinador acompanha o Pokémon; calculadora de salto.
 */
import { SYSTEM_ID } from "../config.mjs";
import { fallDiceIn, sinkDepth } from "../rules/environment.mjs";
import { fallReaction } from "./environment.mjs";
import {
  TERRAIN_KINDS, segmentExtra, sizeGapFree, standCost, hazardDamage, quicksandStuck, jumpDistances, fallDice, WET, mudFactor
} from "../rules/terrain.mjs";
import { toMeters } from "../rules/switching.mjs";
import { ownerCall } from "./socket.mjs";
import { tokenOf, abilityKeys } from "./abilities.mjs";
import { groundedOverride } from "./continuous-moves.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const isGM = () => !!game.users.activeGM?.isSelf;
const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);
const Dialog = () => foundry.applications.api.DialogV2;
export const BEHAVIOR_TYPE = `${SYSTEM_ID}.terrain`;

export const terrainEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoTerrain"); } catch { return false; }
};

async function chat(actor, html, { gmOnly = false } = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-terrain">${html}</div>`,
    ...(gmOnly ? { whisper: gmIds() } : {})
  });
}

/* -------------------------------------------- */
/*  Comportamento de Região                     */
/* -------------------------------------------- */

function defineBehavior() {
  const Base = foundry.data?.regionBehaviors?.RegionBehaviorType;
  if (!Base) return null;
  const f = foundry.data.fields;
  return class TerrainBehavior extends Base {
    static defineSchema() {
      return {
        kinds: new f.SetField(new f.StringField({ choices: () => Object.fromEntries(TERRAIN_KINDS.map(k => [k, T(`PMP.Terrain.kind.${k}`)])) }), {
          label: "PMP.Terrain.kinds", hint: "PMP.Terrain.kindsHint"
        }),
        damageType: new f.StringField({ blank: true, initial: "", choices: () => ({ "": "—", ...Object.fromEntries(Object.entries(CONFIG.PMP.types ?? {}).map(([k, v]) => [k, T(v.label ?? k)])) }), label: "PMP.Terrain.damageType" })
      };
    }
    // Sem eventos: o sistema lê a Região ao medir o movimento.
    static events = {};
  };
}

export function registerTerrainBehavior() {
  const cls = defineBehavior();
  if (!cls || !CONFIG.RegionBehavior) return;
  CONFIG.RegionBehavior.dataModels[BEHAVIOR_TYPE] = cls;
  CONFIG.RegionBehavior.typeIcons[BEHAVIOR_TYPE] = "fa-solid fa-mountain-sun";
}

/** Tipos de terreno num ponto (centro em pixels) e o tipo de dano do perigoso. */
export function terrainAt(scene, point) {
  const kinds = new Set();
  let damageType = "";
  if (!scene || !terrainEnabled()) return { kinds, damageType };
  for (const region of scene.regions ?? []) {
    const behaviors = region.behaviors?.filter(b => b.type === BEHAVIOR_TYPE && !b.disabled) ?? [];
    if (!behaviors.length) continue;
    let inside = false;
    try {
      inside = region.testPoint ? region.testPoint({ x: point.x, y: point.y, elevation: point.elevation ?? 0 })
        : region.object?.testPoint({ x: point.x, y: point.y }, point.elevation ?? 0);
    } catch { inside = false; }
    if (!inside) continue;
    for (const b of behaviors) {
      for (const k of b.system.kinds ?? []) kinds.add(k);
      if (b.system.damageType) damageType = b.system.damageType;
    }
  }
  return { kinds, damageType };
}

const centerOf = (td, pos = null) => {
  const size = td.parent?.grid?.size ?? canvas.grid.size;
  return { x: (pos?.x ?? td.x) + (td.width * size) / 2, y: (pos?.y ?? td.y) + (td.height * size) / 2, elevation: pos?.elevation ?? td.elevation ?? 0 };
};
/** Terreno sob o token (centro). */
export const tokenTerrain = td => (td ? terrainAt(td.parent, centerOf(td)) : { kinds: new Set(), damageType: "" });
export const actorTerrain = actor => tokenTerrain(tokenOf(actor));

/* -------------------------------------------- */
/*  Custo do caminho                            */
/* -------------------------------------------- */

const speedOf = (actor, k) => actor?.system?.attributes?.speed?.[k] ?? actor?.system?.attributes?.speeds?.[k] ?? 0;
const sizeOf = actor => actor?.system?.attributes?.size ?? "medium";
const hostile = (a, b) => {
  const D = CONST.TOKEN_DISPOSITIONS;
  return (a.disposition === D.FRIENDLY && b.disposition === D.HOSTILE) || (a.disposition === D.HOSTILE && b.disposition === D.FRIENDLY);
};
/** Ignora o terreno difícil do chão: voando (ação de voo ou elevado), Levitate, Magnet Rise, Telekinesis. */
function ignoresGroundTerrain(actor, action) {
  if (action === "fly") return true;
  const forced = groundedOverride(actor);
  if (forced === false) return true;
  if (actor?.type !== "pokemon") return false;
  const keys = abilityKeys(actor);
  return keys.has("levitate") || keys.has("eelevate");
}
function tokenRect(td) {
  const size = td.parent?.grid?.size ?? canvas.grid.size;
  return { x: td.x, y: td.y, w: td.width * size, h: td.height * size };
}
const inRect = (p, r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;

/**
 * Custo de um movimento já feito (gancho moveToken do v13).
 * @returns {{meters, extra, kinds:Set, damageType, hostilePass:boolean, turns:number, endOccupied:boolean}}
 */
export function pathCost(doc, movement) {
  const actor = doc.actor;
  const scene = doc.parent;
  const units = scene?.grid?.units ?? "m";
  const step = (scene?.grid?.size ?? 100) / 2;
  const pts = [movement.origin ?? { x: doc.x, y: doc.y, elevation: doc.elevation }, ...(movement.passed?.waypoints ?? [])];
  const others = (scene?.tokens ?? []).filter(t => t.id !== doc.id && t.actor && !t.hidden);
  const prone = actor?.statuses?.has("prone");
  // Mobilidade (Talento): com a Disparada, terreno difícil não custa a mais neste turno.
  const mobileDash = hasFeat(actor, "mobilidade") && (actor?.getFlag?.(SYSTEM_ID, "turnMove")?.dashes ?? 0) > 0;
  const out = { meters: 0, extra: 0, kinds: new Set(), damageType: "", hostilePass: false, slipTurns: 0, endOccupied: false };
  let lastDir = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const action = b.action ?? "walk";
    let len = 0;
    try { len = toMeters(canvas.grid.measurePath([centerOf(doc, a), centerOf(doc, b)]).distance, units); } catch { len = 0; }
    if (!(len > 0)) continue;
    out.meters += len;
    if (action === "blink" || action === "displace") continue; // teleporte / deslocamento forçado
    const ca = centerOf(doc, a), cb = centerOf(doc, b);
    const dist = Math.hypot(cb.x - ca.x, cb.y - ca.y);
    const n = Math.max(1, Math.ceil(dist / step));
    const piece = len / n;
    const flying = ignoresGroundTerrain(actor, action);
    let slipHere = false;
    for (let s = 1; s <= n; s++) {
      const p = { x: ca.x + ((cb.x - ca.x) * s) / n, y: ca.y + ((cb.y - ca.y) * s) / n, elevation: b.elevation ?? 0 };
      const t = terrainAt(scene, p);
      for (const k of t.kinds) out.kinds.add(k);
      if (t.kinds.has("hazardous") && !flying) out.damageType = t.damageType || out.damageType || "hazard";
      if (t.kinds.has("slippery") && !flying) slipHere = true;
      let difficult = t.kinds.has("difficult") && !mobileDash;
      // Espaço de outra criatura: terreno difícil (salvo 2 categorias de diferença); hostil não se atravessa.
      for (const o of others) {
        if (!inRect(p, tokenRect(o))) continue;
        if (sizeGapFree(sizeOf(actor), sizeOf(o.actor))) continue;
        if (!mobileDash) difficult = true;
        if (hostile(doc, o)) out.hostilePass = true;
      }
      out.extra += segmentExtra(piece, {
        difficult, flying, prone: prone && action !== "fly",
        swimNoSpeed: (t.kinds.has("water") || action === "swim") && !(speedOf(actor, "swim") > 0) && !flying,
        climbNoSpeed: (t.kinds.has("climb") || action === "climb") && !(speedOf(actor, "climb") > 0) && !flying
      });
    }
    // Escorregadio: só linha reta (mudar de direção sobre ele conta).
    const dir = Math.atan2(cb.y - ca.y, cb.x - ca.x);
    if (slipHere && lastDir !== null && Math.abs(dir - lastDir) > 0.01) out.slipTurns++;
    lastDir = dir;
  }
  // Não pode terminar no espaço de outra criatura.
  const end = centerOf(doc);
  out.endOccupied = others.some(o => inRect(end, tokenRect(o)) && !sizeGapFree(sizeOf(actor), sizeOf(o.actor)));
  out.meters = Math.round(out.meters * 100) / 100;
  out.extra = Math.round(out.extra * 100) / 100;
  return out;
}

/** Depois do movimento (quem moveu): avisos e terreno perigoso (uma vez por turno). */
export async function afterMove(doc, cost, state, setState) {
  if (!terrainEnabled()) return;
  const actor = doc.actor;
  if (cost.hostilePass) await chat(actor, `<p class="pmp-fail">${T("PMP.Terrain.hostilePass", { name: esc(actor.name) })}</p>`, { gmOnly: true });
  if (cost.endOccupied) await chat(actor, `<p class="pmp-fail">${T("PMP.Terrain.endOccupied", { name: esc(actor.name) })}</p>`, { gmOnly: true });
  if (cost.slipTurns) await chat(actor, `<p class="pmp-fail">${T("PMP.Terrain.slipLine", { name: esc(actor.name) })}</p>`, { gmOnly: true });
  if (cost.damageType && !state.hazard) {
    await setState({ hazard: true });
    const level = actor.system?.details?.level ?? 1;
    const dmg = hazardDamage(level);
    await call(actor, "applyDamage", dmg, { typeless: true, nonMove: "environment", envType: cost.damageType === "hazard" ? null : cost.damageType });
    await chat(actor, `<p class="pmp-fail">${T("PMP.Terrain.hazard", {
      name: esc(actor.name), amount: dmg, type: cost.damageType === "hazard" ? "—" : T(CONFIG.PMP.types?.[cost.damageType]?.label ?? cost.damageType)
    })}</p>`);
  }
}

/* -------------------------------------------- */
/*  Caído: levantar                             */
/* -------------------------------------------- */

const hasFeat = (a, id) => (a?.items ?? []).some(i => i.type === "feat" && i.system.identifier === id);

/** Custo de levantar (metade do deslocamento; Atleta 1,5 m). */
export const standUpCost = (actor, speed) => standCost(speed, hasFeat(actor, "atleta"));

/* -------------------------------------------- */
/*  Fim do turno: movediço, gelo, Disparada     */
/* -------------------------------------------- */

/** Fim do turno (Mestre): movediço prende quem ficou parado; gelo solta; Disparada escorregadia. */
export async function terrainEndOfTurn(combat, actor, moved = 0) {
  if (!terrainEnabled() || !actor) return;
  const t = actorTerrain(actor);
  const f = actor.getFlag(SYSTEM_ID, "terrainHold") ?? {};
  if (t.kinds.has("quicksand") && quicksandStuck(moved) && !actor.statuses.has("restrained")) {
    await actor.toggleStatusEffect("restrained", { active: true });
    await actor.setFlag(SYSTEM_ID, "terrainHold", { ...f, quicksand: true });
    await chat(actor, `<p class="pmp-fail">${T("PMP.Terrain.quicksand", { name: esc(actor.name) })}</p>
      <button type="button" data-pmp-escape="${actor.uuid}" data-dc="10"><i class="fa-solid fa-person-falling"></i> ${T("PMP.Terrain.escape")}</button>`);
  }
  // Preso no gelo: até o fim do próximo turno.
  if (f.ice && combat.round > f.ice) await freeHold(actor, "ice");
  // Disparada em escorregadio: Acrobacia CD 15 ao final, ou Caído.
  const slip = actor.getFlag(SYSTEM_ID, "slipDash");
  if (slip) {
    await actor.unsetFlag(SYSTEM_ID, "slipDash");
    const r = await actor.rollSkill("acr", { event: { shiftKey: true } });
    if (r && r.total < 15 && !actor.statuses.has("prone")) {
      await actor.toggleStatusEffect("prone", { active: true });
      await chat(actor, `<p class="pmp-fail">${T("PMP.Terrain.slipFall", { name: esc(actor.name), total: r.total })}</p>`);
    }
  }
}

async function freeHold(actor, key) {
  const f = { ...(actor.getFlag(SYSTEM_ID, "terrainHold") ?? {}) };
  if (!f[key]) return;
  delete f[key];
  await call(actor, "setFlag", SYSTEM_ID, "terrainHold", f);
  if (!f.quicksand && !f.ice && actor.statuses.has("restrained")) await call(actor, "toggleStatusEffect", "restrained", { active: false });
  await chat(actor, `<p>${T(`PMP.Terrain.free.${key}`, { name: esc(actor.name) })}</p>`);
}

/** Disparada sobre terreno escorregadio: marca o teste de Acrobacia ao fim do turno. */
export async function dashOnSlippery(actor) {
  if (!terrainEnabled() || !actorTerrain(actor).kinds.has("slippery")) return false;
  await call(actor, "setFlag", SYSTEM_ID, "slipDash", true);
  return true;
}

/* -------------------------------------------- */
/*  Dano por terreno (molhado, lamacento)       */
/* -------------------------------------------- */

/** Fator do dano no alvo pelo terreno (lamacento: Elétrico pela metade). */
export function terrainDamageFactor(target, moveType) {
  if (!terrainEnabled() || !moveType) return 1;
  return mudFactor(moveType, actorTerrain(target).kinds);
}

/** Depois de um golpe: Elétrico em molhado espalha; Gelo em molhado prende; Fogo solta do gelo; escorregadio empurra. */
export async function terrainAfterHit(target, attacker, { moveType = null, single = false, amount = 0, melee = false } = {}) {
  if (!terrainEnabled() || !target) return;
  const kinds = actorTerrain(target).kinds;
  const hold = target.getFlag(SYSTEM_ID, "terrainHold") ?? {};
  if (moveType === "fire" && hold.ice) await freeHold(target, "ice");
  if (kinds.has("wet") && moveType === "electric" && single && amount > 0) {
    const near = nearby(target, WET.spreadRadius).filter(a => a !== attacker);
    if (near.length) {
      await chat(target, `<p>${T("PMP.Terrain.wetSpread", { name: esc(target.name), list: esc(near.map(a => a.name).join(", ")), amount })}</p>
        <button type="button" data-pmp-spread="${target.uuid}" data-amount="${amount}"><i class="fa-solid fa-bolt"></i> ${T("PMP.Terrain.wetSpreadButton")}</button>`);
    }
  }
  if (kinds.has("wet") && moveType === "ice" && amount > 0 && game.combat?.started) {
    const r = await target.rollSavingThrow("str", { event: { shiftKey: true } });
    if (r && r.total < WET.iceDC) {
      if (!target.statuses.has("restrained")) await call(target, "toggleStatusEffect", "restrained", { active: true });
      await call(target, "setFlag", SYSTEM_ID, "terrainHold", { ...hold, ice: game.combat.round + 1 });
      await chat(target, `<p class="pmp-fail">${T("PMP.Terrain.iceStuck", { name: esc(target.name), total: r.total })}</p>`);
    }
  }
  if (melee && attacker && (kinds.has("slippery") || actorTerrain(attacker).kinds.has("slippery"))) await slipPush(attacker, target);
}

function nearby(actor, radius) {
  const me = tokenOf(actor);
  if (!me) return [];
  const out = [];
  for (const td of me.parent?.tokens ?? []) {
    if (td.id === me.id || !td.actor) continue;
    const a = td.actor;
    const d = edge(me, td);
    if (d !== null && d <= radius + 0.01) out.push(a);
  }
  return out;
}
function edge(a, b) {
  try {
    const raw = canvas.grid.measurePath([centerOf(a), centerOf(b)]).distance;
    const m = toMeters(raw, a.parent.grid.units);
    const ft = (a.parent.grid.units ?? "m").toLowerCase().startsWith("f");
    const cell = ft ? 1.5 : (a.parent.grid.distance ?? 1.5);
    return Math.max(0, m - ((Math.max(a.width, a.height) - 1) + (Math.max(b.width, b.height) - 1)) / 2 * cell);
  } catch { return null; }
}

/** Escorregadio: corpo a corpo afasta os dois 1,5 m (se não houver parede). */
async function slipPush(attacker, target) {
  const a = tokenOf(attacker), b = tokenOf(target);
  if (!a || !b) return;
  const size = a.parent.grid.size;
  const ca = centerOf(a), cb = centerOf(b);
  const dx = Math.sign(Math.round((cb.x - ca.x) / size)), dy = Math.sign(Math.round((cb.y - ca.y) / size));
  if (!dx && !dy) return;
  const move = async (td, sx, sy) => {
    const from = centerOf(td);
    const to = { x: from.x + sx * size, y: from.y + sy * size };
    const blocked = CONFIG.Canvas.polygonBackends?.move?.testCollision?.(from, to, { type: "move", mode: "any" });
    if (blocked) return;
    await call(td, "update", { x: td.x + sx * size, y: td.y + sy * size }, { animate: true });
  };
  await move(a, -dx, -dy);
  await move(b, dx, dy);
  await chat(target, `<p class="hint">${T("PMP.Terrain.slipPush", { a: esc(attacker.name), b: esc(target.name) })}</p>`);
}

/* -------------------------------------------- */
/*  Escavação e Dig                             */
/* -------------------------------------------- */

/** Dig e escavação não funcionam em terreno sólido. */
export function solidBlocksDig(actor, moveId) {
  if (!terrainEnabled() || moveId !== "dig") return false;
  return actorTerrain(actor).kinds.has("solid");
}

/** Emergiu neste turno (tirou Escavado): ataques contra quem não toca o solo com desvantagem. */
export function emergedNow(actor) {
  const e = actor?.getFlag?.(SYSTEM_ID, "emerged");
  const c = game.combat;
  return !!e && !!c?.started && e.combat === c.id && e.round === c.round && e.turn === c.turn;
}

/* -------------------------------------------- */
/*  Queda                                       */
/* -------------------------------------------- */

/**
 * Cai da altura dada (m): 1d6 a partir de 3 m ou da altura de salto, +1d6 a cada 3 m, máx. 20d6.
 * Macio: metade. Fica Caído (salvo Levitate/Magnet Rise). Elevação do token vai a 0.
 */
export async function fall(actor, height = null, { gentle = false } = {}) {
  const td = tokenOf(actor);
  const units = td?.parent?.grid?.units ?? "m";
  const h = height ?? toMeters(td?.elevation ?? 0, units);
  if (td && (td.elevation ?? 0) !== 0) await call(td, "update", { elevation: 0 });
  if (gentle) return chat(actor, `<p class="hint">${T("PMP.Terrain.floatDown", { name: esc(actor.name) })}</p>`);
  const keys = abilityKeys(actor);
  // Levitate, Eelevate (Eelektross) e Magnet Rise anulam a queda.
  if (keys.has("levitate") || keys.has("eelevate") || groundedOverride(actor) === false) {
    return chat(actor, `<p class="hint">${T("PMP.Terrain.floatDown", { name: esc(actor.name) })}</p>`);
  }
  // Líquido profundo: altura segura triplicada.
  const liquid = td ? tokenTerrain(td).kinds.has("water") : false;
  const dice = fallDiceIn(h, actor.system?.abilities?.str?.mod ?? 0, { liquid });
  if (!dice) {
    if (liquid) await chat(actor, `<p class="hint">${T("PMP.Env.sink", { name: esc(actor.name), m: sinkDepth(h, false) })}</p>`);
    return chat(actor, `<p class="hint">${T("PMP.Terrain.fallNone", { name: esc(actor.name), h })}</p>`);
  }
  // Reação: Amortecer Queda (CD 15) ou entrar bem no líquido (CD 10): −1d6 (+1d6 a cada 5).
  const cushion = Math.min(dice, await fallReaction(actor, { liquid }));
  const left = dice - cushion;
  if (!left) return chat(actor, `<p>${T("PMP.Env.landed", { name: esc(actor.name) })}</p>`);
  const roll = await new Roll(`${left}d6`).evaluate();
  const soft = td ? tokenTerrain(td).kinds.has("soft") : false;
  const dmg = soft ? Math.floor(roll.total / 2) : roll.total;
  await call(actor, "applyDamage", dmg, { typeless: true, nonMove: "environment" });
  if (liquid) await chat(actor, `<p class="hint">${T("PMP.Env.sink", { name: esc(actor.name), m: sinkDepth(h, true) })}</p>`);
  const negate = liquid;
  if (!negate && !actor.statuses.has("prone")) await call(actor, "toggleStatusEffect", "prone", { active: true });
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-terrain"><p class="pmp-fail">${T("PMP.Terrain.fall", { name: esc(actor.name), h: Math.round(h * 10) / 10, dice: left, amount: dmg })}${cushion ? ` ${T("PMP.Env.cushioned", { n: cushion })}` : ""}${soft ? ` ${T("PMP.Terrain.softHalf")}` : ""}</p></div>`,
    rolls: [roll]
  });
}

/** Em voo sem sustentação (deslocamento de voo 0, salvo só por Agarrado): cai. */
export async function checkAirborne(actor) {
  if (!terrainEnabled() || !isGM() || actor?.type !== "pokemon") return;
  const td = tokenOf(actor);
  if (!td || !((td.elevation ?? 0) > 0)) return;
  if (groundedOverride(actor) === false) return; // Magnet Rise, Telekinesis
  const keys = abilityKeys(actor);
  if (keys.has("levitate") || keys.has("eelevate")) return;
  const base = actor.system?.attributes?.movement?.fly ?? 0;
  if (!(base > 0)) return; // não voa: a elevação é do cenário (o Mestre decide)
  if (speedOf(actor, "fly") > 0) return;
  if (actor.statuses.has("grappled")) return; // Agarrado não derruba a sustentação
  await fall(actor);
}

/* -------------------------------------------- */
/*  Montaria e salto                            */
/* -------------------------------------------- */

/** Monta ou desmonta o Treinador num Pokémon adjacente dele. */
export async function toggleMount(trainer) {
  const td = tokenOf(trainer);
  if (!td) return null;
  const cur = trainer.getFlag(SYSTEM_ID, "mountedOn");
  if (cur) {
    await trainer.unsetFlag(SYSTEM_ID, "mountedOn");
    return chat(trainer, `<p>${T("PMP.Terrain.dismount", { name: esc(trainer.name) })}</p>`);
  }
  const mounts = (td.parent?.tokens ?? []).filter(t => t.actor?.type === "pokemon" && t.actor.isOwner && edge(td, t) !== null && edge(td, t) <= 1.5);
  if (!mounts.length) return ui.notifications.warn(T("PMP.Terrain.noMount"));
  const id = mounts.length === 1 ? mounts[0].id : await Dialog().prompt({
    window: { title: T("PMP.Terrain.mount") }, rejectClose: false,
    content: `<div class="form-group"><label>${T("PMP.Terrain.mount")}</label><select name="m">${mounts.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join("")}</select></div>`,
    ok: { callback: (ev, b) => b.form.elements.m.value }
  });
  const m = id && td.parent.tokens.get(id);
  if (!m) return null;
  await trainer.setFlag(SYSTEM_ID, "mountedOn", { tokenId: m.id, sceneId: td.parent.id });
  await call(td, "update", { x: m.x, y: m.y, elevation: m.elevation }, { animate: false });
  return chat(trainer, `<p>${T("PMP.Terrain.mounted", { name: esc(trainer.name), mount: esc(m.name) })}</p>`);
}

/** A montaria se moveu: o Treinador acompanha (sem gastar o deslocamento dele). */
async function followMount(doc) {
  if (!isGM()) return;
  for (const t of doc.parent?.tokens ?? []) {
    const m = t.actor?.getFlag(SYSTEM_ID, "mountedOn");
    if (!m || m.tokenId !== doc.id || t.id === doc.id) continue;
    await t.update({ x: doc.x, y: doc.y, elevation: doc.elevation }, { animate: true, pmpMount: true });
  }
}

/** Calculadora de salto (p. 52). */
export async function jumpInfo(actor) {
  const str = actor.system?.abilities?.str?.mod ?? 0;
  const run = jumpDistances(str), stand = jumpDistances(str, { running: false });
  return chat(actor, `<p><strong>${T("PMP.Terrain.jump", { name: esc(actor.name) })}</strong></p>
    <ul><li>${T("PMP.Terrain.jumpLong", { run: run.long, stand: stand.long })}</li>
    <li>${T("PMP.Terrain.jumpHigh", { run: run.high, stand: stand.high })}</li></ul>
    <p class="hint">${T("PMP.Terrain.jumpHint")}</p>`);
}

/* -------------------------------------------- */
/*  Registro                                    */
/* -------------------------------------------- */

async function onRenderChat(message, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  root.querySelectorAll("[data-pmp-escape]").forEach(btn => btn.addEventListener("click", async ev => {
    ev.preventDefault();
    const actor = await fromUuid(btn.dataset.pmpEscape);
    if (!actor?.isOwner) return;
    const { spendAction } = await import("./actions.mjs");
    if (game.combat?.started) await spendAction(actor, "std");
    const r = await actor.rollAbilityCheck("str");
    if (r && r.total >= Number(btn.dataset.dc || 10)) await freeHold(actor, "quicksand");
  }));
  root.querySelectorAll("[data-pmp-spread]").forEach(btn => btn.addEventListener("click", async ev => {
    ev.preventDefault();
    if (!game.user.isGM) return ui.notifications.warn(T("PMP.Terrain.gmOnly"));
    const target = await fromUuid(btn.dataset.pmpSpread);
    const amount = Number(btn.dataset.amount) || 0;
    for (const a of nearby(target, WET.spreadRadius)) {
      if (a.uuid === message.speaker?.actor) continue;
      const r = await a.rollSavingThrow("dex", { event: { shiftKey: true } });
      const dmg = r && r.total >= WET.spreadDC ? Math.floor(amount / 2) : amount;
      if (dmg > 0) await a.applyDamage(dmg, { moveType: "electric" });
    }
    btn.disabled = true;
  }));
}

export function registerTerrain() {
  Hooks.on("renderChatMessageHTML", onRenderChat);
  Hooks.on("moveToken", doc => { if (terrainEnabled()) followMount(doc); });
  Hooks.on("createActiveEffect", effect => {
    const actor = effect.parent;
    if (!(actor instanceof Actor) || !terrainEnabled()) return;
    checkAirborne(actor);
  });
  Hooks.on("deleteActiveEffect", effect => {
    const actor = effect.parent;
    if (!(actor instanceof Actor) || !terrainEnabled() || !isGM()) return;
    // Emergir: guarda o turno (ataques contra quem não toca o solo com desvantagem).
    if (effect.statuses?.has("burrowed") && game.combat?.started) {
      actor.setFlag(SYSTEM_ID, "emerged", { combat: game.combat.id, round: game.combat.round, turn: game.combat.turn });
    }
  });
  if (globalThis.pmp) Object.assign(globalThis.pmp, { fall, toggleMount, jumpInfo, terrainAt });
}
