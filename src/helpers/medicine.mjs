/**
 * Usar remédios e berries (Poção, Revive, Antidote, Ether…) num Pokémon: cura, revive, status,
 * PV temporários e PP. Espírito de Cura (Enfermeiro 9) rola a cura duas vezes e fica com a maior;
 * Tático soma +1d6 por Ponto Tático gasto. Configuração "autoMedicine".
 */
import { SYSTEM_ID } from "../config.mjs";
import { messageOptions } from "./compat.mjs";
import { parseMedicine, healFormula } from "../rules/medicine.mjs";
import { feature, pool, spend, pokemonOf } from "./class-actions.mjs";
import { ownerCall } from "./socket.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const CATEGORIES = new Set(["medicine", "berry", "consumable"]);

/** @returns {Promise<ChatMessage|"cancelled"|null>} null = não é remédio (segue o uso normal) */
export async function useMedicine(item, { consume = true } = {}) {
  if (!CATEGORIES.has(item.system.category)) return null;
  const med = parseMedicine(item.system.description);
  if (!med) return null;
  const owner = item.actor;
  const trainer = owner?.type === "pokemon" ? owner.system.trainerActor : owner;
  const classOn = game.settings.get(SYSTEM_ID, "autoClassEffects");

  const targeted = [...(game.user.targets ?? [])].map(t => t.actor).filter(a => a?.type === "pokemon");
  const candidates = [...new Set([...targeted, ...(owner?.type === "pokemon" ? [owner] : []), ...pokemonOf(trainer)])];
  if (!candidates.length) {
    ui.notifications.warn(T("PMP.ClassFx.noPokemon"));
    return "cancelled";
  }
  const tac = med.heal ? pool(trainer, "tacticalHeal") : null;
  const monOpts = candidates.map(a => `<option value="${a.uuid}">${esc(a.name)} (${a.system.attributes.hp.value}/${a.system.attributes.hp.max} PV)</option>`).join("");
  const res = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name }, rejectClose: false,
    content: `<div class="pmp-wizard">
      <div class="form-group"><label>${T("PMP.ClassFx.target")}</label><select name="who">${monOpts}</select></div>
      ${med.pp && !med.ppAll ? `<div class="form-group"><label>${T("PMP.Medicine.move")}</label><select name="move"></select></div>` : ""}
      ${tac?.value > 0 ? `<div class="form-group"><label>${T("PMP.React.tacticalHeal", { left: tac.value })}</label><input type="number" name="tactical" min="0" max="${tac.value}" value="0"></div>` : ""}
    </div>`,
    render: (event, dialog) => {
      const form = dialog.element.querySelector("form") ?? dialog.element;
      const who = form.querySelector("[name=who]");
      const move = form.querySelector("[name=move]");
      if (!move) return;
      const fill = () => {
        const mon = fromUuidSync(who.value);
        move.innerHTML = (mon?.items ?? []).filter(i => i.type === "move" && i.system.pp?.max > 0)
          .map(m => `<option value="${m.id}">${esc(m.name)} (${m.system.pp.value}/${m.system.pp.max})</option>`).join("");
      };
      who.addEventListener("change", fill);
      fill();
    },
    ok: {
      label: T("PMP.Medicine.use"),
      callback: (ev, b) => ({ uuid: b.form.elements.who.value, move: b.form.elements.move?.value ?? null, tactical: Number(b.form.elements.tactical?.value) || 0 })
    }
  });
  if (!res) return "cancelled";
  const target = await fromUuid(res.uuid);
  if (!target) return "cancelled";
  const hp = target.system.attributes.hp;
  const fainted = hp.value <= 0;
  if (fainted && !med.revive) {
    ui.notifications.warn(T("PMP.Pokemon.faintedNoHeal", { name: target.name }));
    return "cancelled";
  }
  if (!fainted && med.revive && !med.heal) {
    ui.notifications.warn(T("PMP.Medicine.notFainted", { name: target.name }));
    return "cancelled";
  }

  if (consume && item.system.consumable !== false) {
    if ((item.system.quantity ?? 0) <= 0) {
      ui.notifications.warn(T("PMP.Item.noQuantity", { name: item.name }));
      return "cancelled";
    }
    await item.update({ "system.quantity": item.system.quantity - 1 });
  }

  const lines = [];
  const update = {};
  const rolls = [];
  if (med.heal) {
    const tactical = res.tactical > 0 && tac && await spend(tac.item, res.tactical) ? res.tactical : 0;
    const formula = healFormula(med.heal, { tacticalPoints: tactical });
    let roll = new foundry.dice.Roll(formula);
    await roll.evaluate();
    // Espírito de Cura (Enfermeiro 9): rola duas vezes, fica com a maior.
    if (classOn && feature(trainer, "espirito-de-cura")) {
      const second = new foundry.dice.Roll(formula);
      await second.evaluate();
      if (second.total > roll.total) roll = second;
      lines.push(T("PMP.Medicine.healingSpirit"));
    }
    if (tactical) lines.push(T("PMP.Medicine.tactical", { points: tactical }));
    rolls.push(roll);
    const value = Math.min(hp.max, (fainted ? 0 : hp.value) + roll.total);
    update["system.attributes.hp.value"] = value;
    lines.push(T(fainted ? "PMP.Medicine.revived" : "PMP.Medicine.healed", { name: esc(target.name), amount: value - (fainted ? 0 : hp.value) }));
  }
  if (med.tempHP && med.tempHP > hp.temp) {
    update["system.attributes.hp.temp"] = med.tempHP;
    lines.push(T("PMP.Medicine.temp", { amount: med.tempHP }));
  }
  if (!foundry.utils.isEmpty(update)) await ownerCall(target, "update", update);

  // Condições.
  const statuses = med.cures === "all" ? Object.keys(CONFIG.PMP.conditions) : med.cures;
  const cured = statuses.filter(s => target.statuses.has(s));
  for (const s of cured) await ownerCall(target, "toggleStatusEffect", s, { active: false });
  if (cured.length) {
    lines.push(T("PMP.Medicine.cured", { list: cured.map(s => T(CONFIG.PMP.conditions[s].label)).join(", ") }));
  }

  // PP.
  if (med.pp) {
    const moves = med.ppAll ? target.items.filter(i => i.type === "move" && i.system.pp?.max > 0) : [target.items.get(res.move)].filter(Boolean);
    const updates = moves.map(m => ({ _id: m.id, "system.pp.value": Math.min(m.system.pp.max, m.system.pp.value + med.pp) }));
    if (updates.length) await ownerCall(target, "updateEmbeddedDocuments", "Item", updates);
    if (moves.length) lines.push(T("PMP.Medicine.pp", { amount: med.pp, moves: esc(moves.map(m => m.name).join(", ")) }));
  }

  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: owner }),
    rolls,
    content: `<div class="pmp-chat-card"><p><strong>${esc(item.name)}</strong> → ${esc(target.name)}</p><p>${lines.join("<br>")}</p></div>`
  }, messageOptions());
}
