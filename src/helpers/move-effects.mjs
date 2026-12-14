/**
 * Efeitos secundários dos Moves no Foundry: de onde vêm os dados e quem aplica.
 * Itens de Move criados antes da versão 2 dos efeitos (sem gatilho nos estágios, alvo nas condições)
 * usam os efeitos do compêndio do sistema com o mesmo identificador, sem reescrever o item.
 * Configuração: autoMoveEffects (desligada = só os botões do card, como antes).
 */
import { SYSTEM_ID } from "../config.mjs";
import { EFFECTS_VERSION } from "../rules/move-effects.mjs";
import { itemKey } from "../rules/held-items.mjs";

let cache = null;

/** Efeitos dos Moves dos compêndios (índice com só os campos necessários). */
async function compendiumEffects() {
  if (cache) return cache;
  const map = new Map();
  for (const name of ["moves", "special-moves"]) {
    const pack = game.packs.get(`${SYSTEM_ID}.${name}`);
    if (!pack) continue;
    const index = await pack.getIndex({ fields: ["system.effects", "system.identifier"] });
    for (const e of index) {
      const eff = e.system?.effects;
      if ((eff?.version ?? 0) >= EFFECTS_VERSION) map.set(e.system?.identifier || itemKey(e.name), eff);
    }
  }
  cache = map;
  return map;
}

/** Efeitos do Move: os do item, ou os do compêndio se o item for de uma versão antiga. */
export async function moveEffects(item) {
  const own = item.system.effects;
  if ((own.version ?? 0) >= EFFECTS_VERSION) return own;
  const map = await compendiumEffects();
  return map.get(item.system.identifier || itemKey(item.name)) ?? own;
}

export function moveEffectsEnabled() {
  return game.settings.get(SYSTEM_ID, "autoMoveEffects");
}

/** Versão síncrona (cálculos do card): usa o compêndio já carregado (warmMoveEffects no "ready"). */
export function moveEffectsSync(item) {
  const own = item.system.effects;
  if ((own.version ?? 0) >= EFFECTS_VERSION || !cache) return own;
  return cache.get(item.system.identifier || itemKey(item.name)) ?? own;
}

/** Carrega o índice dos compêndios uma vez. */
export async function warmMoveEffects() {
  try { await compendiumEffects(); } catch (err) { console.warn("PMP | efeitos dos Moves:", err); }
}
