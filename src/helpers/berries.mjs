/**
 * Berries seguradas consumidas sozinhas (regras em rules/berries.mjs), com Ripen, Cheek Pouch, Harvest e Unnerve.
 * Respeita a configuração dos itens segurados (heldKeys vazio = desligado; Klutz também).
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  pinchBerries, berryHeal, berryConfuses, berryStages, statusBerry, resistBerry, hitBerries, leppaPP,
  cheekPouchHeal, harvestRecovers, unnerveBlocks, isBerry, TRAIT_BERRIES, addTraitBerry, razzCaptureBonus
} from "../rules/berries.mjs";
import { ownerCall } from "./socket.mjs";
import { itemKey } from "../rules/held-items.mjs";
import { heldKeys, heldName, consumeHeld, heldChat, applyStageMap } from "./held-items.mjs";
import { abilityKeys, abilityChat, nearbyPokemon } from "./abilities.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const stageLine = map => Object.entries(map).map(([k, v]) => `${T(CONFIG.PMP.stages[k] ?? k)} ${v > 0 ? "+" : ""}${v}`).join(", ");

const alive = a => (a?.system?.attributes?.hp?.value ?? 0) > 0;

/** Algum oponente em campo tem Unnerve/As One? Retorna o ator (para a mensagem) ou null. */
function unnervedBy(actor) {
  const opp = nearbyPokemon(actor).filter(p => !p.ally && !p.self);
  if (!unnerveBlocks(opp.map(p => p.keys))) return null;
  return opp.find(p => p.keys.has("unnerve") || p.keys.has("as-one"));
}

/** Cópia do item da berry (para o Harvest devolver). */
function berrySnapshot(actor, key) {
  const doc = actor.items.find(i => i.type === "gear" && ["held", "berry"].includes(i.system.category) && (i.system.identifier || itemKey(i.name)) === key);
  if (!doc) return null;
  const data = doc.toObject();
  delete data._id;
  data.system.quantity = 1;
  return data;
}

/**
 * Come a berry: Unnerve barra; aplica `effect`, consome, Cheek Pouch cura e o Harvest anota.
 * @param {Function} effect  async (ripen) => string|null  (texto do efeito)
 */
async function eat(actor, key, effect) {
  const opp = unnervedBy(actor);
  if (opp) {
    const k = opp.keys.has("unnerve") ? "unnerve" : "as-one";
    await abilityChat(opp.actor, k, "PMP.Berry.unnerved", { target: actor.name, item: heldName(actor, key) });
    return false;
  }
  const keys = abilityKeys(actor);
  const ripen = keys.has("ripen");
  const snapshot = berrySnapshot(actor, key);
  const name = heldName(actor, key);
  const text = await effect(ripen);
  await consumeHeld(actor, key);
  await heldChat(actor, key, "PMP.Berry.eaten", { item: name, effect: text ?? "" });
  if (ripen && text) await abilityChat(actor, "ripen", "PMP.Berry.ripen", { item: name });
  if (keys.has("cheek-pouch") && alive(actor)) {
    const amount = cheekPouchHeal(actor.system.details.level);
    await actor.applyDamage(-amount);
    await abilityChat(actor, "cheek-pouch", "PMP.Ability.healed", { amount });
  }
  await actor.setFlag(SYSTEM_ID, "lastBerry", { key, name, data: snapshot });
  if (keys.has("cud-chew")) await abilityChat(actor, "cud-chew", "PMP.Berry.cudChew", { item: name });
  return true;
}

async function heal(actor, key, ripen) {
  const formula = berryHeal(key, { ripen });
  const r = await new foundry.dice.Roll(formula).evaluate();
  await r.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor }), flavor: heldName(actor, key) });
  await actor.applyDamage(-r.total);
  return T("PMP.Berry.heal", { amount: r.total });
}

/** Os PV caíram (qualquer dano): berries de cura e de estágio em PV baixo. */
export async function berriesAfterHPDrop(actor, before) {
  const keys = heldKeys(actor);
  if (!keys.size || !actor.isOwner) return;
  const hp = actor.system.attributes.hp;
  const gluttony = abilityKeys(actor).has("gluttony");
  for (const key of pinchBerries(keys, { before, hp: hp.value, max: hp.max, gluttony })) {
    if (!alive(actor)) return;
    await eat(actor, key, async ripen => {
      if (key === "custap-berry") return T("PMP.Berry.custap");
      if (berryHeal(key)) {
        const text = await heal(actor, key, ripen);
        if (berryConfuses(key, actor.system.details.nature)) {
          await actor.applyCondition("confused");
          return `${text}; ${T("PMP.Berry.confused")}`;
        }
        return text;
      }
      let d6 = null;
      if (key === "starf-berry") {
        do d6 = (await new foundry.dice.Roll("1d6").evaluate()).total; while (d6 === 6);
      }
      const map = berryStages(key, { ripen, d6 });
      if (!map) return null;
      await applyStageMap(actor, map, { by: actor.uuid });
      return stageLine(map);
    });
  }
}

/** Dano de Move: berry de resistência ao tipo (divide o dano). Retorna o novo valor. */
export async function resistBerryDamage(actor, amount, moveType) {
  const keys = heldKeys(actor);
  if (!keys.size || !moveType || !(amount > 0)) return amount;
  const res = resistBerry(keys, moveType, { ripen: abilityKeys(actor).has("ripen") });
  if (!res) return amount;
  let out = amount;
  const ok = await eat(actor, res.key, async () => {
    out = Math.floor(amount / res.divisor);
    return T("PMP.Berry.resist", { amount: amount - out });
  });
  return ok ? out : amount;
}

/** Ao receber dano de ataque: Enigma (super efetivo), Kee (corpo a corpo), Maranga (à distância). */
export async function berriesOnHit(actor, { melee = false, ranged = false, mult = 1 } = {}) {
  const keys = heldKeys(actor);
  if (!keys.size || !alive(actor)) return;
  for (const key of hitBerries(keys, { melee, ranged, mult })) {
    await eat(actor, key, async ripen => {
      if (key === "enigma-berry") return heal(actor, key, ripen);
      const map = berryStages(key, { ripen });
      await applyStageMap(actor, map, { by: actor.uuid });
      return stageLine(map);
    });
  }
}

/** Ganhou um status: berry que o cura. */
export async function berryOnStatus(actor, status) {
  const keys = heldKeys(actor);
  const key = keys.size ? statusBerry(keys, status) : null;
  if (!key) return false;
  return eat(actor, key, async () => {
    await actor.removeCondition(status);
    return T("PMP.Berry.cured", { condition: T(CONFIG.PMP.conditions[status]?.label ?? status) });
  });
}

/** Um Move ficou sem PP: Leppa. */
export async function leppaOnEmpty(actor, item) {
  const keys = heldKeys(actor);
  if (!keys.has("leppa-berry") || item.system.pp.max <= 0 || item.system.pp.value > 0) return;
  await eat(actor, "leppa-berry", async ripen => {
    const pp = Math.min(item.system.pp.max, leppaPP({ ripen }));
    await item.update({ "system.pp.value": pp });
    return T("PMP.Berry.pp", { amount: pp, move: item.name });
  });
}

/** Fim do turno: Harvest (d4 3–4 devolve a última berry comida). */
export async function harvestEndOfTurn(actor) {
  const last = actor.getFlag(SYSTEM_ID, "lastBerry");
  if (!last || !alive(actor) || !abilityKeys(actor).has("harvest")) return;
  const r = await new foundry.dice.Roll("1d4").evaluate();
  const ok = harvestRecovers(r.total);
  if (ok) {
    const same = actor.items.find(i => i.type === "gear" && ["held", "berry"].includes(i.system.category) && (i.system.identifier || itemKey(i.name)) === last.key);
    if (same) await same.update({ "system.quantity": (same.system.quantity ?? 0) + 1 });
    else if (last.data) await actor.createEmbeddedDocuments("Item", [last.data]);
    else await actor.update({ "system.details.heldItem": last.name });
    await actor.unsetFlag(SYSTEM_ID, "lastBerry");
  }
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="pmp-ability-note"><i class="fa-solid fa-star"></i> ${T(ok ? "PMP.Berry.harvestYes" : "PMP.Berry.harvestNo", { name: actor.name, item: last.name, roll: r.total })}</p>`,
    rolls: [r]
  });
}

/** Fim do combate: o Harvest não recupera berries de outra batalha. */
export async function berriesOnCombatEnd(actor) {
  if (actor?.isOwner && actor.getFlag(SYSTEM_ID, "lastBerry")) await actor.unsetFlag(SYSTEM_ID, "lastBerry");
}

/** Dar uma berry de atributo (Pomeg…) a um Pokémon pelo inventário. @returns {Promise<ChatMessage|"cancelled"|null>} */
export async function useTraitBerry(item) {
  const key = item.system.identifier || itemKey(item.name);
  if (!TRAIT_BERRIES[key]) return null;
  const owner = item.actor;
  const trainer = owner?.type === "pokemon" ? owner.system.trainerActor : owner;
  const targeted = [...(game.user.targets ?? [])].map(t => t.actor).filter(a => a?.type === "pokemon");
  const team = trainer ? game.actors.filter(a => a.type === "pokemon" && a.system.details.trainer === trainer.id) : [];
  const candidates = [...new Set([...targeted, ...(owner?.type === "pokemon" ? [owner] : []), ...team])];
  if (!candidates.length) {
    ui.notifications.warn(T("PMP.ClassFx.noPokemon"));
    return "cancelled";
  }
  const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
  const uuid = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name }, rejectClose: false,
    content: `<div class="pmp-wizard"><div class="form-group"><label>${T("PMP.ClassFx.target")}</label><select name="who">${candidates.map(a => `<option value="${a.uuid}">${esc(a.name)}</option>`).join("")}</select></div></div>`,
    ok: { label: T("PMP.Medicine.use"), callback: (ev, b) => b.form.elements.who.value }
  });
  const target = uuid ? await fromUuid(uuid) : null;
  if (!target) return "cancelled";
  if ((item.system.quantity ?? 0) <= 0) {
    ui.notifications.warn(T("PMP.Item.noQuantity", { name: item.name }));
    return "cancelled";
  }
  await item.update({ "system.quantity": item.system.quantity - 1 });
  const mods = addTraitBerry(target.getFlag(SYSTEM_ID, "traitBerries") ?? {}, key);
  await ownerCall(target, "setFlag", SYSTEM_ID, "traitBerries", mods);
  // Pontos de EV no atributo reduzido podem ser redistribuídos (à mão).
  const ab = Object.keys(TRAIT_BERRIES[key].abilities ?? {})[0];
  const evNote = ab && (target.system.abilities[ab]?.ev ?? 0) > 0 ? `<br>${T("PMP.Berry.evNote", { ability: T(CONFIG.PMP.abilities[ab].label) })}` : "";
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: owner }),
    content: `<div class="pmp-chat-card"><p><strong>${esc(item.name)}</strong> → ${esc(target.name)}</p><p>${T("PMP.Berry.trait", { name: esc(target.name) })}${evNote}</p></div>`
  });
}

/** Descanso longo: acaba o efeito das berries de atributo. */
export async function traitBerriesOnLongRest(actor) {
  if (actor?.isOwner && actor.getFlag(SYSTEM_ID, "traitBerries")) await actor.unsetFlag(SYSTEM_ID, "traitBerries");
}

/** Razz Berry segurada por um Pokémon do Treinador que está no combate: +1 na captura. */
export function razzBonus(trainer) {
  if (!trainer || !game.combat) return 0;
  const sets = game.combat.combatants
    .map(c => c.actor)
    .filter(a => a?.type === "pokemon" && a.system.details.trainer === trainer.id && alive(a))
    .map(a => heldKeys(a));
  return razzCaptureBonus(sets);
}

export { isBerry };
