import { SYSTEM_ID } from "../config.mjs";
import { d20Term } from "../rules/core.mjs";
import { messageOptions } from "../helpers/compat.mjs";
import { pool, spend } from "../helpers/class-actions.mjs";
import { situationalExtras, paySituational, applyFloor10 } from "../helpers/trainer-options.mjs";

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
async function rollDialog(title, extras = []) {
  const extraRows = extras.map(e => `<div class="form-group"><label>${e.label}</label><input type="checkbox" name="${e.name}"></div>`).join("");
  const content = `
    <div class="pmp-roll-dialog">
      <div class="form-group">
        <label>${game.i18n.localize("PMP.Roll.situationalBonus")}</label>
        <input type="text" name="bonus" placeholder="${game.i18n.localize("PMP.Roll.bonusPlaceholder")}">
      </div>
      ${extraRows}
    </div>`;
  const choice = (action) => (event, button) => ({
    mode: ADV[action], bonus: button.form.elements.bonus.value.trim(),
    extras: Object.fromEntries(extras.map(e => [e.name, !!button.form.elements[e.name]?.checked]))
  });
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
export async function d20Roll({ actor, parts = [], data = {}, title, event, mode, flags = {}, chatMessage = true, reroll = 0, sources = null }) {
  const fromEvent = modeFromEvent(event);
  let rollMode = mode ?? fromEvent.mode;
  // Fontes automáticas (condições, clima…): somam com a escolha do jogador; vantagem + desvantagem = normal.
  const withSources = m => {
    if (!sources) return m;
    const adv = (sources.adv ?? 0) + (m > 0 ? 1 : 0);
    const dis = (sources.dis ?? 0) + (m < 0 ? 1 : 0);
    return adv && !dis ? 1 : dis && !adv ? -1 : 0;
  };
  let bonus = "";
  let situ = { dice: [], floor10: false, notes: [] };

  const showDialog = game.settings.get(SYSTEM_ID, "showRollDialog") && !fromEvent.fastForward && mode === undefined;
  if (showDialog) {
    // Opções do Treinador: 1d4 das Especializações e vantagens situacionais (Regiões, Origens, Talentos).
    const situational = situationalExtras(actor, flags);
    const extras = [...classRollExtras(actor), ...situational];
    const result = await rollDialog(title, extras);
    if (!result) return null;
    rollMode = result.mode;
    bonus = result.bonus;
    // Vantagem Sombria (Capanga 5) e Inspiração do Pokémon (Tutor Mestre) dão vantagem.
    if (await payRollExtras(actor, result.extras)) rollMode = rollMode < 0 ? 0 : 1;
    situ = await paySituational(actor, situational, result.extras);
    if (situ.adv) rollMode = rollMode < 0 ? 0 : 1;
  }
  rollMode = withSources(rollMode);

  const terms = [d20Term(rollMode, reroll), ...parts.filter(p => p !== "" && p !== null && p !== undefined)];
  if (bonus) terms.push(bonus);
  terms.push(...situ.dice);
  const formula = terms.join(" + ").replace(/\+\s*-/g, "- ");

  const roll = new foundry.dice.Roll(formula, data);
  await roll.evaluate();

  // Rank 3 da Especialização: natural de 2 a 9 conta como 10 (o natural original fica para crítico/falha).
  const floored = situ.floor10 ? applyFloor10(roll) : null;
  const d20 = roll.dice[0];
  const natural = floored ? floored.before : d20?.total;
  const isCrit = natural === 20;
  const isFumble = natural === 1;

  if (chatMessage) {
    const modeLabel = rollMode > 0 ? game.i18n.localize("PMP.Roll.advantage")
      : rollMode < 0 ? game.i18n.localize("PMP.Roll.disadvantage") : "";
    const flavor = `<div class="pmp-roll-flavor${isCrit ? " critical" : ""}${isFumble ? " fumble" : ""}">
      <strong>${title}</strong>${modeLabel ? ` <span class="pmp-roll-mode">(${modeLabel})</span>` : ""}
      ${situ.notes.length ? `<div class="pmp-roll-notes">${situ.notes.map(n => foundry.utils.escapeHTML?.(n) ?? n).join(" · ")}</div>` : ""}
      ${sources?.notes?.length ? `<div class="pmp-roll-notes">${sources.notes.map(n => foundry.utils.escapeHTML?.(n) ?? n).join(" · ")}</div>` : ""}
      ${sources?.autoFail ? `<div class="pmp-roll-notes pmp-fail">${foundry.utils.escapeHTML?.(sources.autoFail) ?? sources.autoFail}</div>` : ""}
      ${floored ? `<div class="pmp-roll-notes">${game.i18n.format("PMP.Situ.flooredNote", floored)}</div>` : ""}
    </div>`;
    await roll.toMessage({
      speaker: ChatMessage.implementation.getSpeaker({ actor }),
      flavor,
      flags: { [SYSTEM_ID]: { roll: { natural, isCrit, isFumble, ...flags } } }
    }, messageOptions());
  }
  if (sources?.autoFail) roll.pmpAutoFail = true;
  return roll;
}

/** Opções das Habilidades de Classe na janela de rolagem. */
function classRollExtras(actor) {
  if (!actor || !game.settings.get(SYSTEM_ID, "autoClassEffects")) return [];
  const out = [];
  const trainer = actor.type === "pokemon" ? actor.system.trainerActor : actor;
  const dark = pool(trainer, "darkAdvantage");
  if (dark && dark.value >= dark.cost && trainer?.isOwner) {
    out.push({ name: "darkAdvantage", label: game.i18n.format("PMP.React.darkAdvantageRoll", { left: dark.value }) });
  }
  if (actor.type === "pokemon" && actor.getFlag(SYSTEM_ID, "inspiration")) {
    out.push({ name: "inspiration", label: game.i18n.localize("PMP.React.useInspiration") });
  }
  return out;
}

async function payRollExtras(actor, extras = {}) {
  let adv = false;
  if (extras.darkAdvantage) {
    const trainer = actor.type === "pokemon" ? actor.system.trainerActor : actor;
    const dark = pool(trainer, "darkAdvantage");
    if (dark && await spend(dark.item, dark.cost)) adv = true;
  }
  if (extras.inspiration) {
    await actor.unsetFlag(SYSTEM_ID, "inspiration");
    adv = true;
  }
  return adv;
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
