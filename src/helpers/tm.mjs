/**
 * Ensinar TM: soltar a TM (do inventário do Treinador ou do compêndio) na ficha do Pokémon.
 * Confere a lista de TMs da espécie, cria o Move e gasta a TM do inventário.
 * Tutor Capacitado (Mentor 9): cada TM do Treinador pode ser usada duas vezes antes de quebrar.
 */
import { SYSTEM_ID } from "../config.mjs";
import { feature, compendiumByName } from "./class-actions.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const MAX_KNOWN = 4;

export const isTM = item => item?.type === "gear" && item.system?.category === "tm" && !!item.getFlag?.(SYSTEM_ID, "tm")?.move;

export async function teachTM(pokemon, tm) {
  const moveName = tm.getFlag(SYSTEM_ID, "tm").move;
  if (pokemon.items.some(i => i.type === "move" && i.name.toLowerCase() === moveName.toLowerCase())) {
    ui.notifications.info(T("PMP.TM.alreadyKnows", { name: pokemon.name, move: moveName }));
    return null;
  }
  const species = pokemon.system.species?.uuid ? await fromUuid(pokemon.system.species.uuid) : null;
  const list = (species?.system?.tms ?? []).map(n => n.toLowerCase());
  if (species && !list.includes(moveName.toLowerCase())) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: tm.name }, rejectClose: false,
      content: `<p>${T("PMP.TM.notInList", { name: pokemon.name, move: moveName })}</p>`
    });
    if (!ok) return null;
  }
  const doc = await compendiumByName("moves", moveName);
  if (!doc) {
    ui.notifications.warn(T("PMP.ClassFx.moveNotFound", { name: moveName }));
    return null;
  }
  const data = doc.toObject();
  delete data._id;
  data.system.known = pokemon.items.filter(i => i.type === "move" && i.system.known).length < MAX_KNOWN;
  const [move] = await pokemon.createEmbeddedDocuments("Item", [data]);

  // Gasta a TM do inventário (a do compêndio não se gasta).
  const owner = tm.actor;
  let note = "";
  if (owner?.isOwner) {
    const trainer = owner.type === "pokemon" ? owner.system.trainerActor : owner;
    const tutor = game.settings.get(SYSTEM_ID, "autoClassEffects") && !!feature(trainer, "tutor-capacitado");
    const used = tm.getFlag(SYSTEM_ID, "tmUsed") ?? 0;
    if (tutor && used < 1) {
      await tm.setFlag(SYSTEM_ID, "tmUsed", used + 1);
      note = T("PMP.TM.oneLeft");
    } else {
      const qty = tm.system.quantity ?? 1;
      if (qty > 1) await tm.update({ "system.quantity": qty - 1, [`flags.${SYSTEM_ID}.-=tmUsed`]: null });
      else await tm.delete();
      note = T("PMP.TM.broken");
    }
  }
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: pokemon }),
    content: `<div class="pmp-chat-card"><p>${T("PMP.TM.learned", { name: pokemon.name, move: move.name })}${move.system.known ? "" : ` ${T("PMP.TM.notKnown")}`}</p>${note ? `<p class="hint">${note}</p>` : ""}</div>`
  });
  return move;
}
