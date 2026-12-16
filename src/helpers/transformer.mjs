/**
 * Transformer e Teraform Zero (Passivas). Configuração: autoForms.
 */
import { SYSTEM_ID } from "../config.mjs";
import { TRANSFORMER_FORMS, transformerMods } from "../rules/forms.mjs";
import { abilityKeys } from "./abilities.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const enabled = () => { try { return game.settings.get(SYSTEM_ID, "autoForms"); } catch { return false; } };

/** Forma atual do Transformer (ou null). */
export function transformerForm(actor) {
  if (!enabled() || actor?.type !== "pokemon") return null;
  const f = actor.getFlag?.(SYSTEM_ID, "transformerForm");
  return TRANSFORMER_FORMS.includes(f) ? f : null;
}
export const transformerOf = actor => transformerMods(transformerForm(actor));

/** Tem a Passiva Transformer? */
export const hasTransformer = actor => enabled() && actor?.type === "pokemon" && abilityKeys(actor).has("transformer");

/** Troca de forma (ação bônus). */
export async function transformerAction(actor, { spendAction } = {}) {
  if (!hasTransformer(actor)) return null;
  const cur = transformerForm(actor);
  const pick = await foundry.applications.api.DialogV2.wait({
    window: { title: T("PMP.Transformer.title", { name: actor.name }) }, rejectClose: false,
    buttons: ["normal", ...TRANSFORMER_FORMS].filter(f => f !== (cur ?? "normal")).map(f => ({ action: f, label: T(`PMP.Transformer.form.${f}`) }))
  });
  if (!pick) return null;
  if (game.combat?.started && spendAction) await spendAction(actor, "bonus");
  if (pick === "normal") await actor.unsetFlag(SYSTEM_ID, "transformerForm");
  else await actor.setFlag(SYSTEM_ID, "transformerForm", pick);
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-gears"></i> ${T("PMP.Transformer.changed", { name: esc(actor.name), form: T(`PMP.Transformer.form.${pick}`) })}</p>`
  });
}

/* Teraform Zero: em campo, anula clima e terreno criados em batalha (não o clima natural). */
let busy = false;
export function teraformZeroActive() {
  if (busy) return false;
  busy = true;
  try {
    return (canvas?.scene?.tokens ?? []).some(t => {
      const a = t.actor;
      return a?.type === "pokemon" && a.system.attributes.hp.value > 0 && abilityKeys(a).has("teraform-zero");
    });
  } catch { return false; } finally { busy = false; }
}

/* Formas do Rotom: a Passiva dá um "quinto Move", esquecido ao mudar de forma (sair a Passiva). */
export const FIFTH_MOVE = Object.freeze({ "air-slash": "Air Slash", "hydro-pump": "Hydro Pump", "leaf-storm": "Leaf Storm", overheat: "Overheat" });

async function grantFifthMove(actor, key) {
  const name = FIFTH_MOVE[key];
  if (!name || actor.items.some(i => i.type === "move" && i.getFlag(SYSTEM_ID, "fifthMove") === key)) return;
  const pack = game.packs.get(`${SYSTEM_ID}.moves`);
  const entry = pack?.index.find(e => e.name === name);
  const doc = entry ? await pack.getDocument(entry._id) : null;
  if (!doc) return;
  const data = doc.toObject();
  delete data._id;
  foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.fifthMove`, key);
  await actor.createEmbeddedDocuments("Item", [data]);
  ui.notifications.info(T("PMP.Transformer.fifthGained", { name: actor.name, move: name }));
}

async function dropFifthMove(actor, key) {
  const ids = actor.items.filter(i => i.type === "move" && i.getFlag(SYSTEM_ID, "fifthMove") === key).map(i => i.id);
  if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids);
}

export function registerTransformer() {
  const ident = item => item?.system?.identifier || String(item?.name ?? "").toLowerCase().replace(/\s+/g, "-");
  Hooks.on("createItem", (item, options, userId) => {
    if (userId !== game.user.id || !enabled() || item.type !== "pokemonAbility" || item.parent?.type !== "pokemon") return;
    if (FIFTH_MOVE[ident(item)]) grantFifthMove(item.parent, ident(item));
  });
  Hooks.on("deleteItem", (item, options, userId) => {
    if (userId !== game.user.id || !enabled() || item.type !== "pokemonAbility" || item.parent?.type !== "pokemon") return;
    if (FIFTH_MOVE[ident(item)]) dropFifthMove(item.parent, ident(item));
  });
  if (globalThis.pmp) Object.assign(globalThis.pmp, { transformerAction, teraformZeroActive });
}
