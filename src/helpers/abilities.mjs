/**
 * Habilidades Passivas no Foundry: quais o Pokémon tem, quem está por perto, marcas de batalha
 * (Flash Fire, carga elétrica, Disguise) e as reações que rolam no chat. Regras em rules/abilities.mjs.
 * Configuração: autoAbilities.
 */
import { SYSTEM_ID } from "../config.mjs";
import { itemKey } from "../rules/held-items.mjs";
import { toMeters } from "../rules/switching.mjs";
import {
  contactReactions, attackerOnHit, abilityStatusImmunities, CURE_AT_END_OF_TURN, effectiveDefenderKeys
} from "../rules/abilities.mjs";
import { ownerCall } from "./socket.mjs";
import { abilityWeather } from "./battlefield.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export function abilitiesEnabled() {
  return game.settings.get(SYSTEM_ID, "autoAbilities");
}

/** Itens de Passiva que valem agora: com Mega Evolução, só a Passiva da Mega. */
function abilityDocs(actor) {
  const all = actor.items.filter(i => i.type === "pokemonAbility");
  const mega = all.filter(i => i.getFlag(SYSTEM_ID, "megaAbility"));
  return mega.length ? mega : all;
}

/** Identificadores das Passivas do Pokémon (vazio sem automação; Neutralizing Gas de outro em campo anula). */
export function abilityKeys(actor, { force = false, ignoreGas = false } = {}) {
  const keys = new Set();
  if (actor?.type !== "pokemon" || (!force && !abilitiesEnabled())) return keys;
  // Entrainment, Role Play, Simple Beam, Skill Swap, Doodle, Transform (substitui) e Gastro Acid (suprime).
  const fx = actor.flags?.[SYSTEM_ID] ?? {};
  const shieldedNow = actor.items?.some(i => i.type === "gear" && (i.system.identifier || itemKey(i.name)) === "ability-shield");
  if (fx.abilitySuppressed && !shieldedNow) return keys;
  if (fx.abilityOverride?.key && !shieldedNow) { keys.add(itemKey(fx.abilityOverride.key)); return keys; }
  for (const i of abilityDocs(actor)) keys.add(i.system.identifier || itemKey(i.name));
  // Receiver / Power of Alchemy: a Passiva copiada do aliado desmaiado.
  const copied = actor.flags?.[SYSTEM_ID]?.copiedAbility;
  if (copied?.key && keys.has(copied.from)) { keys.delete(copied.from); keys.add(copied.key); }
  // Ability Shield: a Passiva não é suprimida.
  const shielded = actor.items?.some(i => i.type === "gear" && (i.system.identifier || itemKey(i.name)) === "ability-shield")
    && game.settings.get(SYSTEM_ID, "autoHeldItems");
  if (!ignoreGas && !shielded && !keys.has("neutralizing-gas") && gasActive(actor)) return new Set();
  return keys;
}

function gasActive(actor) {
  const scene = canvas?.scene;
  if (!scene) return false;
  return scene.tokens.some(t => {
    const a = t.actor;
    return a && a.id !== actor.id && a.type === "pokemon" && a.system.attributes.hp.value > 0
      && abilityDocs(a).some(i => (i.system.identifier || itemKey(i.name)) === "neutralizing-gas");
  });
}

/** Nome da Passiva no idioma do item. */
export function abilityName(actor, key) {
  const copied = actor?.flags?.[SYSTEM_ID]?.copiedAbility;
  if (copied?.key === key) return copied.name ?? key;
  const over = actor?.flags?.[SYSTEM_ID]?.abilityOverride;
  if (over?.key && itemKey(over.key) === key) return over.name ?? key;
  return abilityDocs(actor).find(i => (i.system.identifier || itemKey(i.name)) === key)?.name ?? key;
}

/** Mensagem curta no chat em nome do Pokémon. */
export async function abilityChat(actor, key, i18nKey, data = {}, rolls = []) {
  const name = abilityName(actor, key);
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="pmp-ability-note"><i class="fa-solid fa-star"></i> <strong>${esc(name)}</strong>: ${T(i18nKey, { name: esc(actor.name), ...data })}</p>`,
    rolls
  });
}

/* -------------------------------------------- */
/*  Posição                                     */
/* -------------------------------------------- */

export function tokenOf(actor) {
  const scene = canvas?.scene;
  if (!scene || !actor) return null;
  if (actor.token && actor.token.parent === scene) return actor.token;
  return scene.tokens.find(t => t.actorId === actor.id && t.actorLink) ?? scene.tokens.find(t => t.actor === actor) ?? null;
}

function centerOf(td) {
  const size = td.parent?.grid?.size ?? canvas.grid.size;
  return { x: td.x + (td.width * size) / 2, y: td.y + (td.height * size) / 2 };
}

export function meters(a, b) {
  if (!a || !b) return null;
  if (a === b) return 0;
  try {
    return toMeters(canvas.grid.measurePath([centerOf(a), centerOf(b)]).distance, canvas.scene.grid.units);
  } catch {
    return null;
  }
}

/**
 * Pokémon em campo (cena aberta, não desmaiados) com distância até o ator e se são aliados dele.
 * @returns {{actor, keys:Set<string>, distance:number|null, ally:boolean, self:boolean}[]}
 */
export function nearbyPokemon(actor) {
  const scene = canvas?.scene;
  const me = tokenOf(actor);
  if (!scene || !abilitiesEnabled()) return [];
  const out = [];
  const seen = new Set();
  for (const t of scene.tokens) {
    const a = t.actor;
    if (!a || a.type !== "pokemon" || a.system.attributes.hp.value <= 0 || seen.has(a.uuid)) continue;
    seen.add(a.uuid);
    const keys = abilityKeys(a);
    if (!keys.size) continue;
    const self = a === actor || a.id === actor?.id && t.actorLink;
    out.push({ actor: a, keys, distance: me ? meters(me, t) : null, ally: !!me && t.disposition === me.disposition, self });
  }
  return out;
}

/** O atacante é aliado do alvo (mesma disposição de token)? */
/** Pokémon na cena com a distância (sem depender das Passivas). */
export function pokemonAround(actor) {
  const scene = canvas?.scene;
  const me = tokenOf(actor);
  if (!scene || !me) return [];
  const out = [], seen = new Set();
  for (const t of scene.tokens) {
    const a = t.actor;
    if (!a || a.type !== "pokemon" || seen.has(a.uuid) || t === me) continue;
    seen.add(a.uuid);
    out.push({ actor: a, distance: meters(me, t) ?? Infinity, ally: t.disposition === me.disposition });
  }
  return out;
}

export function areAllies(a, b) {
  const ta = tokenOf(a), tb = tokenOf(b);
  return !!ta && !!tb && ta !== tb && ta.disposition === tb.disposition;
}

/** Aliados do Treinador desmaiados (Supreme Overlord). */
export function faintedTeammates(actor) {
  const trainer = actor?.system?.details?.trainer;
  if (!trainer) return 0;
  return (game.actors ?? []).filter(a => a.type === "pokemon" && a.id !== actor.id && a.system.details.trainer === trainer
    && a.system.details.location === "team" && a.system.attributes.hp.value <= 0).length;
}

/* -------------------------------------------- */
/*  Marcas de batalha                           */
/* -------------------------------------------- */

// typeOverride/proteanUsed/hangry/truant (formas): valem enquanto o Pokémon está em campo.
const BATTLE_FLAGS = ["flashFire", "charged", "disguiseBroken", "slowStart", "typeOverride", "proteanUsed", "hangry", "truant", "boosterEnergy",
  "abilityOverride", "abilitySuppressed", "identified", "statSwap", "helpingHand", "holdHands", "destinyBond", "redirect", "electrify",
  "powder", "magicCoat", "imprison", "imprisoned", "bide", "heldDisabled", "ionDeluge",
  "charging", "lockout", "protection", "protectChain", "enduring", "lastHit", "recoilPaid", "selfSwitchAsked", "unburden", "copiedAbility", "traps", "limits", "substitute", "leechSeed", "nightmare", "cursed", "lastMove", "naturalGift", "cont", "xItems", "guardSpec"];

export function battleFlags(actor) {
  const f = actor?.flags?.[SYSTEM_ID] ?? {};
  const slow = f.slowStart;
  return {
    flashFire: !!f.flashFire, charged: !!f.charged, disguiseBroken: !!f.disguiseBroken, boosterEnergy: !!f.boosterEnergy, unburden: !!f.unburden,
    slowStart: !!slow && slow.turns < 5 && (!globalThis.game?.combat || slow.combat === game.combat.id)
  };
}

/** Fim do combate (e Flash Fire/carga ao recolher). */
export async function clearBattleFlags(actor, { keepDisguise = false } = {}) {
  if (!actor?.isOwner) return;
  for (const f of BATTLE_FLAGS) {
    if (keepDisguise && f === "disguiseBroken") continue;
    if (actor.getFlag(SYSTEM_ID, f)) await actor.unsetFlag(SYSTEM_ID, f);
  }
}

/* -------------------------------------------- */
/*  Status                                      */
/* -------------------------------------------- */

/** Passiva que impede o status (ou null). */
export function abilityBlocksStatus(actor, status) {
  if (!abilitiesEnabled()) return null;
  const keys = abilityKeys(actor);
  const hp = actor.system.attributes.hp;
  const map = keys.size ? abilityStatusImmunities(keys, { weather: abilityWeather(), hp: hp.value, max: hp.max, form: actor.system.form ?? null }) : new Map();
  // Flower Veil (aliados do tipo Grama a até 6 m, inclusive ele), Pastel Veil / Sweet Veil de aliados por perto
  // e Aroma Veil (encantamento, a até 4,5 m) — valem mesmo para quem não tem Passiva.
  if (!map.has(status)) {
    for (const n of nearbyPokemon(actor)) {
      if (!(n.ally || n.self) || n.distance === null) continue;
      if (n.keys.has("aroma-veil") && n.distance <= 4.5 && ["charmed", "infatuated"].includes(status)) return { key: "aroma-veil", holder: n.actor };
      if (n.keys.has("flower-veil") && n.distance <= 6 && (actor.system.typeList ?? []).includes("grass")) return { key: "flower-veil", holder: n.actor };
      if (n.keys.has("pastel-veil") && n.distance <= 9 && ["poisoned", "badlyPoisoned"].includes(status)) return { key: "pastel-veil", holder: n.actor };
      if (n.keys.has("sweet-veil") && n.distance <= 4.5 && ["drowsy", "asleep"].includes(status)) return { key: "sweet-veil", holder: n.actor };
    }
    return null;
  }
  return { key: map.get(status), holder: actor };
}

/** Aroma Veil: o portador e aliados a até 4,5 m não sofrem Taunt, Torment, Encore, Disable, Heal Block. */
export function aromaVeilHolder(actor) {
  if (!abilitiesEnabled() || actor?.type !== "pokemon") return null;
  for (const n of nearbyPokemon(actor)) {
    if (!(n.ally || n.self) || n.distance === null) continue;
    if (n.keys.has("aroma-veil") && n.distance <= 4.5) return n.actor;
  }
  return null;
}

/** Fim do turno: Immunity, Limber, Insomnia… curam o status de que são imunes. */
export async function abilityEndOfTurnCures(actor) {
  const keys = abilityKeys(actor);
  if (!keys.size || !actor.isOwner) return;
  const map = abilityStatusImmunities(keys, {});
  for (const [status, key] of map) {
    if (!CURE_AT_END_OF_TURN.has(key) || !actor.statuses.has(status)) continue;
    await actor.toggleStatusEffect(status, { active: false });
    await abilityChat(actor, key, "PMP.Ability.cured", { condition: T(CONFIG.PMP.conditions[status]?.label ?? status) });
  }
}

/* -------------------------------------------- */
/*  Reações                                     */
/* -------------------------------------------- */

async function d20() {
  const r = new foundry.dice.Roll("1d20");
  await r.evaluate();
  return r;
}

async function giveStatus(target, status, source = null) {
  if (!target) return false;
  const opts = source ? { source: source.uuid } : {};
  if (target.isOwner) return target.applyCondition(status, opts);
  await ownerCall(target, "applyCondition", status, opts);
  return true;
}

/**
 * Encantado termina quando quem encantou desmaia ou sai de campo: tira o encanto de quem
 * foi encantado por este Pokémon (cena e combate).
 */
export async function releaseCharms(actor) {
  if (actor?.type !== "pokemon") return;
  const seen = new Set();
  const list = [...(game.combat?.combatants ?? []).map(c => c.actor), ...(canvas?.scene?.tokens ?? []).map(t => t.actor)];
  for (const a of list) {
    if (!a || seen.has(a.uuid) || a.type !== "pokemon") continue;
    seen.add(a.uuid);
    if (!a.statuses.has("charmed") || a.getFlag(SYSTEM_ID, "charmedBy") !== actor.uuid) continue;
    if (a.isOwner) {
      await a.removeCondition("charmed");
      await a.unsetFlag(SYSTEM_ID, "charmedBy");
    } else {
      await ownerCall(a, "toggleStatusEffect", "charmed", { active: false });
      await ownerCall(a, "unsetFlag", SYSTEM_ID, "charmedBy");
    }
  }
}

/**
 * Depois de um Move de dano atingir o alvo: reações da Passiva do alvo (Static, Rough Skin, Gooey…) e do atacante
 * (Poison Touch, Toxic Chain), cargas (Electromorphosis/Wind Power).
 */
export async function afterDamageReactions(target, attacker, { melee = false, fainted = false, hpBefore = 0, charge = false, applyStages = null, fromAttack = true } = {}) {
  if (!abilitiesEnabled() || !target || target === attacker) return;
  const attKeys = abilityKeys(attacker);
  const defKeys = effectiveDefenderKeys(abilityKeys(target), attKeys);
  const damp = nearbyPokemon(target).some(n => n.keys.has("damp") && n.distance !== null && n.distance <= 15);
  const list = contactReactions(defKeys, {
    melee, level: target.system.details?.level ?? 1, attackerKeys: attKeys,
    attackerTypes: attacker?.system?.typeList ?? [], attackerGender: attacker?.system?.details?.gender ?? "",
    targetGender: target.system.details?.gender ?? "", fainted, hpBefore, damp
  });
  for (const r of list) await runReaction(target, attacker, r, applyStages);
  if (charge && target.isOwner && !target.getFlag(SYSTEM_ID, "charged")) {
    await target.setFlag(SYSTEM_ID, "charged", true);
    const key = defKeys.has("electromorphosis") ? "electromorphosis" : "wind-power";
    await abilityChat(target, key, "PMP.Ability.charged");
  }
  // Quem ataca (corpo a corpo / qualquer acerto de dano).
  if (attacker && !defKeys.has("shield-dust")) {
    for (const r of attackerOnHit(attKeys, { melee, damaging: true })) {
      // Stench sai na rolagem de ataque; Toxic Chain de Move com teste sai no teste de resistência.
      if (r.key === "stench" || (r.key === "toxic-chain" && !fromAttack)) continue;
      await runReaction(attacker, target, r, applyStages);
    }
  }
}

/**
 * Uma reação. `holder` tem a Passiva; `other` é quem sofre (o atacante, nas reações de contato).
 * Com `onOther`, o status vai para `other` (Poison Touch); senão, também para `other` (Static…).
 */
async function runReaction(holder, other, r, applyStages) {
  switch (r.kind) {
    case "status": {
      if (!other) return;
      if (r.auto) {
        if (await giveStatus(other, r.status, holder)) await abilityChat(holder, r.key, "PMP.Ability.statusOn", { target: esc(other.name), condition: T(CONFIG.PMP.conditions[r.status]?.label ?? r.status) });
        return;
      }
      const roll = await d20();
      const ok = roll.total >= r.min;
      if (ok) await giveStatus(other, r.status, holder);
      await abilityChat(holder, r.key, ok ? "PMP.Ability.statusOn" : "PMP.Ability.statusMiss",
        { target: esc(other.name), condition: T(CONFIG.PMP.conditions[r.status]?.label ?? r.status), roll: roll.total }, [roll]);
      return;
    }
    case "table": {
      if (!other) return;
      const roll = await d20();
      const hit = r.table.find(([lo, hi]) => roll.total >= lo && roll.total <= hi);
      if (hit) await giveStatus(other, hit[2], holder);
      await abilityChat(holder, r.key, hit ? "PMP.Ability.statusOn" : "PMP.Ability.statusMiss",
        { target: esc(other.name), condition: hit ? T(CONFIG.PMP.conditions[hit[2]]?.label ?? hit[2]) : "—", roll: roll.total }, [roll]);
      return;
    }
    case "damage": {
      if (!other) return;
      if (abilityKeys(other).has("magic-guard")) return abilityChat(holder, r.key, "PMP.Ability.magicGuard", { target: esc(other.name) });
      if (other.isOwner) await other.applyDamage(r.amount, { typeless: true });
      else await ownerCall(other, "applyDamage", r.amount, { typeless: true });
      return abilityChat(holder, r.key, "PMP.Ability.damageOn", { target: esc(other.name), damage: r.amount });
    }
    case "stages": {
      const who = r.target === "self" ? holder : other;
      if (!who || who.type !== "pokemon") return;
      if (applyStages) await applyStages(who, r.stages, holder);
      return abilityChat(holder, r.key, "PMP.Ability.stagesOn", { target: esc(who.name) });
    }
    case "note":
      return abilityChat(holder, r.key, `PMP.Ability.note.${r.key}`, { target: esc(other?.name ?? "") });
  }
}

/** Stench: natural 19–20 num ataque corpo a corpo atordoa os alvos atingidos. */
export async function stenchOnAttack(attacker, targets, { melee, natural, heldStun }) {
  const keys = abilityKeys(attacker);
  const list = attackerOnHit(keys, { melee, natural, damaging: true, heldStun }).filter(r => r.key === "stench");
  if (!list.length) return;
  for (const t of targets) {
    if (effectiveDefenderKeys(abilityKeys(t), keys).has("shield-dust")) continue;
    await runReaction(attacker, t, list[0]);
  }
}

/** Toxic Chain nos testes de resistência: natural ≤ 6 deixa Gravemente Envenenado. */
export async function toxicChainOnSave(attacker, target, saveNatural) {
  const keys = abilityKeys(attacker);
  const list = attackerOnHit(keys, { damaging: true, viaSave: true, saveNatural });
  if (!list.length || effectiveDefenderKeys(abilityKeys(target), keys).has("shield-dust")) return;
  await runReaction(attacker, target, list[0]);
}
