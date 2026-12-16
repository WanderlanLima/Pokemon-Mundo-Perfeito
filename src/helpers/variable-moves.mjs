/**
 * Moves de tipo variável e restos do campo de batalha no Foundry (regras em rules/variable-moves.mjs).
 * Configuração: autoMoveSpecial (tipos) e o campo de batalha (Psychic Terrain).
 */
import { SYSTEM_ID } from "../config.mjs";
import { variableMoveType, naturalGiftDice, psychicTerrainBlocks, typeFromName, hiddenPowerType } from "../rules/variable-moves.mjs";
import { heldKeys, heldName, consumeHeld, heldChat } from "./held-items.mjs";
import { battleWeather, battleTerrain, grounded, fieldEnabled } from "./battlefield.mjs";
import { abilityKeys } from "./abilities.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const enabled = () => game.settings.get(SYSTEM_ID, "autoMoveSpecial");
const moveId = item => item?.system?.identifier || "";

/** Tipo (e dados) do Move variável para este usuário, ou null. */
export function variableFor(actor, item) {
  if (actor?.type !== "pokemon") return null;
  const keys = heldKeys(actor);
  const names = Object.fromEntries([...keys].map(k => [k, heldName(actor, k)]));
  let weather = "", terrain = "";
  try { weather = fieldEnabled() ? battleWeather() ?? "" : ""; terrain = fieldEnabled() ? battleTerrain() ?? "" : ""; } catch { /* sem campo */ }
  // Mega Sol: os Moves do portador agem como sob luz solar intensa.
  if (abilityKeys(actor).has("mega-sol")) weather = "sun";
  const sys = actor.system;
  // Natural Gift: a berry já foi consumida ao usar; o dano usa a que foi guardada.
  const ng = moveId(item) === "natural-gift" ? actor.getFlag(SYSTEM_ID, "naturalGift") : null;
  if (ng?.berry && !keys.has(ng.berry)) keys.add(ng.berry);
  return variableMoveType(moveId(item), {
    heldKeys: keys, heldNames: names, weather, terrain, grounded: grounded(actor), userTypes: sys.typeList ?? [],
    tera: sys.battle?.terastal ? sys.types?.tera : null, species: sys.species?.identifier ?? "", level: sys.details?.level ?? 1,
    hiddenPower: actor.getFlag(SYSTEM_ID, "hiddenPower")?.type ?? null
  });
}

/** Tipo da Arceus Plate segurada (pelo nome do item; sem tipo no nome, o 1º tipo do Pokémon). */
export function plateTypeOf(actor) {
  if (actor?.type !== "pokemon") return null;
  const keys = heldKeys(actor);
  if (!keys.has("arceus-plate")) return null;
  return typeFromName(heldName(actor, "arceus-plate")) ?? actor.system.typeList?.[0] ?? null;
}

/** Dados do Natural Gift num nível (para Passivas que olham os dados do nível 17). */
export function variableDiceAt(item, level) {
  const actor = item.actor;
  const ng = actor?.getFlag?.(SYSTEM_ID, "naturalGift")?.berry;
  const berry = [...heldKeys(actor)].find(k => naturalGiftDice(k, 1)) ?? ng;
  return berry ? naturalGiftDice(berry, level) : item.system.diceAt(level);
}

/** Natural Gift sem berry falha (motivo para o chat). */
export function variableFails(actor, item) {
  if (!enabled() || moveId(item) !== "natural-gift" || actor?.type !== "pokemon") return null;
  return [...heldKeys(actor)].some(k => naturalGiftDice(k, 1)) ? null : T("PMP.Variable.noBerry");
}

/** Antes do ataque: Hidden Power rola o d20 do tipo (19–20 rolam de novo) e guarda na flag hiddenPower. */
export async function beforeVariableMove(actor, item) {
  if (!enabled() || moveId(item) !== "hidden-power" || actor?.type !== "pokemon" || !actor.isOwner) return;
  const rolls = [];
  let type = null;
  for (let i = 0; i < 20 && !type; i++) {
    const r = await new Roll("1d20").evaluate();
    rolls.push(r);
    type = hiddenPowerType(r.total);
  }
  type ??= "normal";
  await actor.setFlag(SYSTEM_ID, "hiddenPower", { type });
  const label = T(CONFIG.PMP.types[type]?.label ?? type);
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }), rolls,
    content: `<p>${T("PMP.Variable.hiddenPower", { move: foundry.utils.escapeHTML(item.name), rolls: rolls.map(r => r.total).join(" → "), type: label })}</p>`
  });
}

/** Depois de usar: Natural Gift consome a berry. */
export async function afterVariableMove(actor, item) {
  if (!enabled() || moveId(item) !== "natural-gift" || !actor.isOwner) return;
  const berry = [...heldKeys(actor)].find(k => naturalGiftDice(k, 1));
  if (!berry) return;
  await actor.setFlag(SYSTEM_ID, "naturalGift", { berry });
  const v = variableFor(actor, item);
  const name = await consumeHeld(actor, berry);
  await heldChat(actor, berry, "PMP.Variable.berryUsed", { item: name, type: T(CONFIG.PMP.types[v.type]?.label ?? v.type) });
}

/** Psychic Terrain: quem está no chão não usa Moves de ação bônus. */
export function terrainBlocks(actor, item) {
  if (!fieldEnabled() || actor?.type !== "pokemon") return null;
  let terrain = "";
  try { terrain = battleTerrain() ?? ""; } catch { return null; }
  return psychicTerrainBlocks({ terrain, grounded: grounded(actor), activation: item.system.activation?.type ?? "" })
    ? T("PMP.Field.terrain.psychic") : null;
}
