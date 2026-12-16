/**
 * Itens-X no Foundry (regras em rules/x-items.mjs). Configuração: autoMedicine.
 * Pokémon: flags.pmp.xItems = [ids ativos], flags.pmp.guardSpec = {until, combat} — saem na troca/fim (BATTLE_FLAGS).
 */
import { SYSTEM_ID } from "../config.mjs";
import { X_ITEMS, xItemBlocked, guardSpecUntil, guardSpecActive } from "../rules/x-items.mjs";
import { itemKey } from "../rules/held-items.mjs";
import { ownerCall } from "./socket.mjs";
import { tokenOf, meters } from "./abilities.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));

export const xItemId = item => item?.system?.identifier || itemKey(item?.name ?? "");

/** Guard Spec ativo: reduções de estágio por outros não valem. */
export function guardSpecBlocks(actor) {
  const g = actor?.getFlag?.(SYSTEM_ID, "guardSpec");
  if (!g || !game.combat?.started || g.combat !== game.combat.id) return false;
  return guardSpecActive(g, game.combat.round);
}

/**
 * Usa um Item-X num Pokémon do Treinador.
 * @returns {Promise<"cancelled"|object|null>} null se não for Item-X
 */
export async function useXItem(item) {
  if (item?.type !== "gear" || item.system.category !== "xItem") return null;
  const id = xItemId(item), spec = X_ITEMS[id];
  if (!spec) return null;
  const owner = item.actor;
  const trainer = owner?.type === "pokemon" ? owner.system.trainerActor : owner;
  const targeted = [...(game.user.targets ?? [])].map(t => t.actor).filter(a => a?.type === "pokemon");
  const team = (game.combat?.combatants ?? []).map(c => c.actor).filter(a => a?.type === "pokemon" && (!trainer || a.system.trainerActor === trainer));
  const candidates = [...new Set([...targeted, ...(owner?.type === "pokemon" ? [owner] : []), ...team])];
  if (!candidates.length) {
    ui.notifications.warn(T("PMP.ClassFx.noPokemon"));
    return "cancelled";
  }
  let mon = candidates[0];
  if (candidates.length > 1) {
    const uuid = await foundry.applications.api.DialogV2.prompt({
      window: { title: item.name }, rejectClose: false,
      content: `<div class="form-group"><label>${T("PMP.ClassFx.target")}</label><select name="who">${candidates.map(a => `<option value="${a.uuid}">${esc(a.name)}</option>`).join("")}</select></div>`,
      ok: { label: T("PMP.Medicine.use"), callback: (ev, b) => b.form.elements.who.value }
    });
    if (!uuid) return "cancelled";
    mon = fromUuidSync(uuid);
  }
  if (!mon) return "cancelled";
  const active = mon.getFlag(SYSTEM_ID, "xItems") ?? [];
  if (xItemBlocked(id, active) === "stack") {
    ui.notifications.warn(T("PMP.XItem.stack", { name: mon.name, item: item.name }));
    return "cancelled";
  }
  // O Treinador precisa estar corpo a corpo do Pokémon (só aviso: o Mestre decide).
  const tt = trainer && tokenOf(trainer), mt = tokenOf(mon);
  const d = tt && mt ? meters(tt, mt) : null;
  if (d !== null && d > 1.5) ui.notifications.warn(T("PMP.XItem.range", { name: mon.name }));
  // Consome o item.
  if (item.system.quantity !== undefined) {
    if (item.system.quantity <= 0) {
      ui.notifications.warn(T("PMP.Item.noQuantity", { name: item.name }));
      return "cancelled";
    }
    await item.update({ "system.quantity": item.system.quantity - 1 });
  }
  if (spec.stat) await call(mon, "changeStage", spec.stat, spec.value, { by: trainer?.uuid ?? null });
  if (spec.guardRounds && game.combat?.started) {
    await call(mon, "setFlag", SYSTEM_ID, "guardSpec", { until: guardSpecUntil(game.combat.round), combat: game.combat.id });
  }
  await call(mon, "setFlag", SYSTEM_ID, "xItems", [...active, id]);
  const text = spec.stat
    ? T("PMP.XItem.used", { item: esc(item.name), name: esc(mon.name), stat: T(CONFIG.PMP.stages[spec.stat]), value: spec.value })
    : T("PMP.XItem.guard", { item: esc(item.name), name: esc(mon.name), until: game.combat?.started ? guardSpecUntil(game.combat.round) : "—" });
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: trainer ?? owner }), content: `<p>${text}</p>` });
}
