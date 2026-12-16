/**
 * Itens segurados no Foundry: quais itens o Pokémon segura, consumo e mensagens.
 * As regras ficam em rules/held-items.mjs; aqui só se lê o ator e se aplica.
 *
 * Um Pokémon segura: os itens da categoria "Segurável" no inventário dele e o item escrito no
 * campo "Item segurado" da aba Detalhes (pelo nome).
 */
import { heldSuppressed } from "./continuous-moves.mjs";
import { SYSTEM_ID } from "../config.mjs";
import { itemKey } from "../rules/held-items.mjs";
import { abilityKeys } from "./abilities.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

export function heldItemsEnabled() {
  return game.settings.get(SYSTEM_ID, "autoHeldItems");
}

/** Itens segurados (documentos) e o texto do campo. No Pokémon, berry no inventário = berry segurada. */
function heldDocs(actor) {
  return actor?.items?.filter(i => i.type === "gear" && (i.system.category === "held" || i.system.category === "berry") && (i.system.quantity ?? 1) > 0) ?? [];
}

/** Chaves dos itens que o ator segura (vazio se a automação estiver desligada ou não for Pokémon). */
export function heldKeys(actor, { force = false } = {}) {
  const keys = new Set();
  if (actor?.type !== "pokemon" || (!force && !heldItemsEnabled())) return keys;
  // Klutz: o Pokémon não é afetado pelo item que segura.
  // Sem checar Neutralizing Gas: heldKeys roda no preparo dos dados e não deve percorrer os tokens da cena.
  if (!force && abilityKeys(actor, { ignoreGas: true }).has("klutz")) return keys;
  // Magic Room e Embargo suprimem os itens segurados.
  if (!force && heldSuppressed(actor)) return keys;
  // Corrosive Gas: o item fica inutilizável até o fim do combate.
  const dis = actor.flags?.[SYSTEM_ID]?.heldDisabled;
  if (!force && dis && (!dis.combat || dis.combat === globalThis.game?.combat?.id)) return keys;
  for (const i of heldDocs(actor)) keys.add(i.system.identifier || itemKey(i.name));
  const text = actor.system.details?.heldItem;
  if (text) keys.add(itemKey(text));
  return keys;
}

/** Nome legível do item segurado. */
export function heldName(actor, key) {
  const doc = heldDocs(actor).find(i => (i.system.identifier || itemKey(i.name)) === key);
  if (doc) return doc.name;
  const text = actor.system.details?.heldItem;
  return text && itemKey(text) === key ? text : key;
}

/** Consome um item segurado: tira 1 da quantidade (apaga se acabar) ou limpa o campo de texto. */
export async function consumeHeld(actor, key) {
  const doc = heldDocs(actor).find(i => (i.system.identifier || itemKey(i.name)) === key);
  const name = heldName(actor, key);
  if (doc) {
    const q = doc.system.quantity ?? 1;
    if (q > 1) await doc.update({ "system.quantity": q - 1 });
    else await doc.delete();
  } else if (itemKey(actor.system.details?.heldItem) === key) {
    await actor.update({ "system.details.heldItem": "" });
  }
  // Unburden, Pickup, Symbiosis (helpers/extras.mjs).
  Hooks.callAll("pmp.heldConsumed", actor, key);
  return name;
}

/** Mensagem curta no chat sobre o efeito de um item. */
export async function heldChat(actor, key, i18nKey, data = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p class="pmp-held-item"><i class="fa-solid fa-hand-holding"></i> ${T(i18nKey, { name: actor.name, item: heldName(actor, key), ...data })}</p>`
  });
}

/** Aplica estágios (objeto {stat: n}) em um Pokémon. */
export async function applyStageMap(actor, stages, options = {}) {
  for (const [stat, value] of Object.entries(stages)) await actor.changeStage(stat, value, options);
}

export { SYSTEM_ID };
