import { SYSTEM_ID } from "../config.mjs";
import { d20Term } from "../rules/core.mjs";
import { messageOptions } from "../helpers/compat.mjs";

const ADV = { advantage: 1, normal: 0, disadvantage: -1 };

/**
 * Modo de rolagem a partir das teclas: Alt = vantagem, Ctrl/Cmd = desvantagem, Shift = pula o diálogo.
 */
function modeFromEvent(event) {
  if (!event) return { mode: 0, fastForward: false };
  const mode = event.altKey ? 1 : (event.ctrlKey || event.metaKey) ? -1 : 0;
  return { mode, fastForward: event.shiftKey || mode !== 0 };
}

/** Diálogo de rolagem: bônus situacional + vantagem/normal/desvantagem. */
async function rollDialog(title) {
  const content = `
    <div class="pmp-roll-dialog">
      <div class="form-group">
        <label>${game.i18n.localize("PMP.Roll.situationalBonus")}</label>
        <input type="text" name="bonus" placeholder="${game.i18n.localize("PMP.Roll.bonusPlaceholder")}">
      </div>
    </div>`;
  const choice = (action) => (event, button) => ({ mode: ADV[action], bonus: button.form.elements.bonus.value.trim() });
  return foundry.applications.api.DialogV2.wait({
    window: { title },
    content,
    rejectClose: false,
    buttons: [
      { action: "advantage", label: game.i18n.localize("PMP.Roll.advantage"), icon: "fa-solid fa-angles-up", callback: choice("advantage") },
      { action: "normal", label: game.i18n.localize("PMP.Roll.normal"), icon: "fa-solid fa-dice-d20", default: true, callback: choice("normal") },
      { action: "disadvantage", label: game.i18n.localize("PMP.Roll.disadvantage"), icon: "fa-solid fa-angles-down", callback: choice("disadvantage") }
    ]
  });
}

/**
 * Rola um teste d20 (atributo, perícia, resistência, ataque) e envia ao chat.
 * @param {object} options
 * @param {Actor}  options.actor
 * @param {string[]} options.parts   termos somados ao d20 (ex.: ["@mod", "@prof"])
 * @param {object} options.data      dados para as fórmulas
 * @param {string} options.title     título exibido no chat e no diálogo
 * @param {Event}  [options.event]   evento do clique (teclas modificadoras)
 * @param {number} [options.mode]    força vantagem (1) / desvantagem (-1)
 * @param {object} [options.flags]   flags extras para a mensagem
 * @param {number} [options.reroll]  rola de novo d20 de 1 até este valor (uma vez)
 * @returns {Promise<Roll|null>}
 */
export async function d20Roll({ actor, parts = [], data = {}, title, event, mode, flags = {}, chatMessage = true, reroll = 0 }) {
  const fromEvent = modeFromEvent(event);
  let rollMode = mode ?? fromEvent.mode;
  let bonus = "";

  const showDialog = game.settings.get(SYSTEM_ID, "showRollDialog") && !fromEvent.fastForward && mode === undefined;
  if (showDialog) {
    const result = await rollDialog(title);
    if (!result) return null;
    rollMode = result.mode;
    bonus = result.bonus;
  }

  const terms = [d20Term(rollMode, reroll), ...parts.filter(p => p !== "" && p !== null && p !== undefined)];
  if (bonus) terms.push(bonus);
  const formula = terms.join(" + ").replace(/\+\s*-/g, "- ");

  const roll = new foundry.dice.Roll(formula, data);
  await roll.evaluate();

  const d20 = roll.dice[0];
  const natural = d20?.total;
  const isCrit = natural === 20;
  const isFumble = natural === 1;

  if (chatMessage) {
    const modeLabel = rollMode > 0 ? game.i18n.localize("PMP.Roll.advantage")
      : rollMode < 0 ? game.i18n.localize("PMP.Roll.disadvantage") : "";
    const flavor = `<div class="pmp-roll-flavor${isCrit ? " critical" : ""}${isFumble ? " fumble" : ""}">
      <strong>${title}</strong>${modeLabel ? ` <span class="pmp-roll-mode">(${modeLabel})</span>` : ""}
    </div>`;
    await roll.toMessage({
      speaker: ChatMessage.implementation.getSpeaker({ actor }),
      flavor,
      flags: { [SYSTEM_ID]: { roll: { natural, isCrit, isFumble, ...flags } } }
    }, messageOptions());
  }
  return roll;
}

/** Rolagem simples (dano, cura, dados de vida) enviada ao chat. */
export async function simpleRoll({ actor, formula, data = {}, title, flags = {} }) {
  const roll = new foundry.dice.Roll(formula, data);
  await roll.evaluate();
  await roll.toMessage({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    flavor: `<div class="pmp-roll-flavor"><strong>${title}</strong></div>`,
    flags: { [SYSTEM_ID]: flags }
  }, messageOptions());
  return roll;
}
