/**
 * Talentos dos Pokémon no Foundry: Exploradores (Move sempre memorizado), Incansável (+1 PP),
 * Move Extra (5 Moves), Adepto de Terreno (terreno da cena), Mestres de Combate (−5/+10),
 * Investida Poderosa, Corpo Apto, Controlador de Área, Escultor de Poder e Talentos por nível.
 * Tudo respeita a configuração "autoPokemonFeats".
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  explorerCheck, EXPLORERS, TERRAINS, terrainActive, TERRAIN_SKILLS, POWER_ATTACK,
  talentsAtLevel, expectedTalents, capturedAtMax, maxKnownMoves, countsTowardLimit
} from "../rules/pokemon-feats.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const Dialog = () => foundry.applications.api.DialogV2;

export const enabled = () => game.settings.get(SYSTEM_ID, "autoPokemonFeats");

/** Identificadores dos talentos do ator. */
export function featIds(actor) {
  return new Set((actor?.items ?? []).filter(i => i.type === "feat").map(i => i.system.identifier).filter(Boolean));
}

export function hasFeat(actor, id) {
  return actor?.type === "pokemon" && enabled() && featIds(actor).has(id);
}

/* -------------------------------------------- */
/*  Moves                                       */
/* -------------------------------------------- */

const isStandardMove = i => i.type === "move" && i.system.category === "standard";
const alwaysKnown = i => !!i.getFlag?.(SYSTEM_ID, "alwaysKnown");

/** Limite de Moves conhecidos e quantos contam nele. */
export function knownMoves(actor) {
  const moveExtra = hasFeat(actor, "move-extra");
  const max = maxKnownMoves({ moveExtra });
  const count = (actor?.items ?? []).filter(i => isStandardMove(i) && i.system.known
    && countsTowardLimit({ alwaysKnown: enabled() && alwaysKnown(i) }, { moveExtra })).length;
  return { max, count };
}

/** Incansável: Move novo já entra com +1 PP. */
export function preMoveCreate(item, data) {
  const actor = item.parent;
  if (item.type !== "move" || !hasFeat(actor, "incansavel")) return;
  const pp = data.system?.pp ?? item.system.pp;
  if (!(pp?.max > 0) || item.getFlag(SYSTEM_ID, "tirelessPP")) return;
  item.updateSource({ "system.pp.max": pp.max + 1, "system.pp.value": (pp.value ?? pp.max) + 1, [`flags.${SYSTEM_ID}.tirelessPP`]: true });
}

async function tirelessPP(actor, add) {
  const updates = actor.items.filter(i => i.type === "move" && i.system.pp.max > 0 && !!i.getFlag(SYSTEM_ID, "tirelessPP") !== add)
    .map(i => ({
      _id: i.id,
      "system.pp.max": Math.max(0, i.system.pp.max + (add ? 1 : -1)),
      "system.pp.value": Math.max(0, i.system.pp.value + (add ? 1 : -1)),
      [`flags.${SYSTEM_ID}.tirelessPP`]: add
    }));
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
}

/* -------------------------------------------- */
/*  Ao ganhar / perder o talento                */
/* -------------------------------------------- */

/** Moves que a espécie aprende (nível, TM e ovo) e os que já conhece. */
async function learnable(actor) {
  const species = actor.system.species?.uuid ? await fromUuid(actor.system.species.uuid) : null;
  const s = species?.system ?? {};
  return [
    ...Object.values(s.levelMoves ?? {}).flat(), ...(s.tms ?? []), ...(s.eggMoves ?? []),
    ...actor.items.filter(i => i.type === "move").map(i => i.name)
  ];
}

/**
 * Antes de criar um talento no Pokémon. Exploradores: confere o pré-requisito (o Mestre pode
 * liberar) e guarda o Move escolhido. Retorna false para cancelar.
 */
export async function prePokemonFeat(actor, data) {
  if (actor?.type !== "pokemon" || !enabled()) return true;
  const id = data.system?.identifier;
  if (!EXPLORERS[id]) return true;
  const check = explorerCheck(id, {
    level: actor.system.details.level, movement: actor.system.attributes.movement, learnable: await learnable(actor)
  });
  if (!check.ok) {
    const reasons = check.missing.map(k => `<li>${T(`PMP.PokeFeat.missing.${k}`, { level: 8, moves: EXPLORERS[id].moves.join(" / "), speed: T(`PMP.Movement.${EXPLORERS[id].speed}`) })}</li>`).join("");
    const ok = await Dialog().confirm({
      window: { title: data.name },
      content: `<p>${T("PMP.PokeFeat.prereqFail", { name: esc(actor.name) })}</p><ul>${reasons}</ul><p>${T("PMP.PokeFeat.prereqOverride")}</p>`,
      rejectClose: false
    });
    if (!ok) return false;
  }
  let move = check.moves[0];
  if (check.moves.length > 1) {
    move = await Dialog().wait({
      window: { title: data.name },
      content: `<p>${T("PMP.PokeFeat.chooseMove")}</p>`,
      buttons: check.moves.map((m, i) => ({ action: m, label: m, default: !i })),
      rejectClose: false
    });
    if (!move) return false;
  }
  foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.explorerMove`, move);
  return true;
}

/** Depois de criar: Move do Explorador e PP do Incansável. */
export async function onPokemonFeatCreated(actor, item) {
  if (actor?.type !== "pokemon" || item.type !== "feat" || !enabled()) return;
  const id = item.system.identifier;
  if (id === "incansavel") await tirelessPP(actor, true);
  const move = item.getFlag(SYSTEM_ID, "explorerMove");
  if (move) {
    const existing = actor.items.find(i => i.type === "move" && i.name === move);
    const flags = { [`flags.${SYSTEM_ID}.alwaysKnown`]: true, [`flags.${SYSTEM_ID}.grantedBy`]: item.id };
    if (existing) await existing.update({ "system.known": true, ...flags });
    else {
      const { compendiumByName } = await import("./class-actions.mjs");
      const doc = await compendiumByName("moves", move);
      if (!doc) return ui.notifications.warn(T("PMP.ClassFx.moveNotFound", { name: move }));
      const data = doc.toObject();
      delete data._id;
      data.system.known = true;
      foundry.utils.mergeObject(data, foundry.utils.expandObject(flags));
      await actor.createEmbeddedDocuments("Item", [data]);
    }
    ui.notifications.info(T("PMP.PokeFeat.explorerMove", { name: actor.name, move }));
  }
}

/** Ao perder: tira o +1 PP e o Move do Explorador (se ele veio do talento). */
export async function onPokemonFeatDeleted(actor, item) {
  if (actor?.type !== "pokemon" || item.type !== "feat") return;
  if (item.system.identifier === "incansavel" && !featIds(actor).has("incansavel")) await tirelessPP(actor, false);
  const granted = actor.items.filter(i => i.getFlag(SYSTEM_ID, "grantedBy") === item.id && i.getFlag(SYSTEM_ID, "alwaysKnown"));
  if (granted.length) await actor.updateEmbeddedDocuments("Item", granted.map(i => ({
    _id: i.id, [`flags.${SYSTEM_ID}.-=alwaysKnown`]: null, [`flags.${SYSTEM_ID}.-=grantedBy`]: null
  })));
}

/* -------------------------------------------- */
/*  Terreno da cena (Adepto de Terreno)         */
/* -------------------------------------------- */

export function sceneTerrain(scene = canvas?.scene) {
  return { terrain: scene?.getFlag(SYSTEM_ID, "terrain") ?? "", gym: !!scene?.getFlag(SYSTEM_ID, "gym") };
}

/** Item do Adepto de Terreno ativo na cena atual. */
export function terrainAdept(actor) {
  if (!hasFeat(actor, "adepto-de-terreno")) return null;
  const feat = actor.items.find(i => i.type === "feat" && i.system.identifier === "adepto-de-terreno");
  return terrainActive(feat?.system.benefits?.terrain, sceneTerrain()) ? feat : null;
}

/** +2 em Natureza, Percepção e Sobrevivência no terreno escolhido. */
export function terrainSkillBonus(actor, skill) {
  return TERRAIN_SKILLS.includes(skill) && terrainAdept(actor) ? 2 : 0;
}

const turnKey = () => (game.combat?.started ? `${game.combat.id}.${game.combat.round}.${game.combat.turn}` : null);

/** Dano extra = proficiência, uma vez por turno (fora de combate, sempre). */
export async function terrainDamage(actor) {
  if (!terrainAdept(actor)) return 0;
  const key = turnKey();
  if (key && actor.getFlag(SYSTEM_ID, "terrainTurn") === key) return 0;
  if (key) await actor.setFlag(SYSTEM_ID, "terrainTurn", key);
  return actor.system.attributes.prof ?? 2;
}

/** Campos do terreno na configuração da cena. */
export function onRenderSceneConfig(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  const scene = app.document;
  if (!root || !scene || root.querySelector(".pmp-scene-terrain")) return;
  const anchor = root.querySelector('[name="environment.darknessLevel"], [name="darkness"], [name="navigation"]')?.closest(".form-group");
  const target = anchor ?? root.querySelector(".tab, form");
  if (!target) return;
  const { terrain, gym } = sceneTerrain(scene);
  const opts = [`<option value="">—</option>`, ...TERRAINS.map(k =>
    `<option value="${k}" ${k === terrain ? "selected" : ""}>${T(`PMP.Terrain.${k}`)}</option>`)].join("");
  const div = document.createElement("div");
  div.className = "pmp-scene-terrain";
  div.innerHTML = `
    <div class="form-group"><label>${T("PMP.Terrain.scene")}</label><select name="flags.${SYSTEM_ID}.terrain">${opts}</select>
      <p class="hint">${T("PMP.Terrain.sceneHint")}</p></div>
    <div class="form-group"><label>${T("PMP.Terrain.gym")}</label><input type="checkbox" name="flags.${SYSTEM_ID}.gym" ${gym ? "checked" : ""}></div>`;
  if (anchor) anchor.after(div);
  else target.prepend(div);
}

/* -------------------------------------------- */
/*  Move: card, ataque e dano                   */
/* -------------------------------------------- */

/** Opções do card do Move vindas dos talentos. */
export function moveCardExtras(actor, item, ctx) {
  const out = { power: null, notes: [] };
  if (actor?.type !== "pokemon" || !enabled()) return out;
  const ids = featIds(actor);
  const damaging = item.system.hasDamage && !item.system.damage.healing;
  if (damaging && ctx.attackKind && ctx.melee && ids.has("mestre-de-combate-corpo-a-corpo")) out.power = "attack";
  else if (damaging && !ctx.melee && ids.has("mestre-de-combate-a-distancia")) out.power = ctx.attackKind ? "attack" : (ctx.dc ? "save" : null);
  const area = !!item.system.area?.shape;
  if (area && ids.has("controlador-de-area")) out.notes.push(T("PMP.PokeFeat.areaControl"));
  if (area && ids.has("escultor-de-poder")) out.notes.push(T("PMP.PokeFeat.sculptor", { n: 1 + Math.max(0, ctx.mod) }));
  if (terrainAdept(actor)) out.notes.push(T("PMP.PokeFeat.terrainActive", { terrain: T(`PMP.Terrain.${sceneTerrain().terrain}`) }));
  return out;
}

/** +2 no ataque com o Adepto de Terreno ativo. */
export function featAttackBonus(actor) {
  return terrainAdept(actor) ? 2 : 0;
}

/** Campos extras na janela de dano (Investida Poderosa). */
export function featDamageFields(actor, ctx) {
  if (!hasFeat(actor, "investida-poderosa") || !ctx.melee) return "";
  return `<div class="form-group"><label>${T("PMP.PokeFeat.charge")}</label><input type="checkbox" name="charge"><p class="hint">${T("PMP.PokeFeat.chargeHint")}</p></div>`;
}

export const POWER = POWER_ATTACK;

/* -------------------------------------------- */
/*  Corpo Apto                                  */
/* -------------------------------------------- */

/** Rodadas extras do Período de Carência. */
export function graceExtraRounds(actor) {
  return hasFeat(actor, "corpo-apto") ? 3 : 0;
}

/* -------------------------------------------- */
/*  Talentos por nível                          */
/* -------------------------------------------- */

/** Talentos esperados x tidos (Especialista em Aprendizado soma 1 no nível 10). */
export function talentStatus(actor, { extraAt10 = false } = {}) {
  const level = actor.system.details.level;
  const captured = actor.system.details.capturedLevel || null;
  const expected = expectedTalents(level, captured) + (extraAt10 && level >= 10 ? 1 : 0);
  const have = actor.items.filter(i => i.type === "feat").length;
  return { have, expected, missing: Math.max(0, expected - have), atMax: capturedAtMax(captured) };
}

export { talentsAtLevel };

/** Abre o seletor de talentos `count` vezes. */
export async function offerTalents(actor, count) {
  const { pickCompendiumItem, addTrainerItems } = await import("./trainer-items.mjs");
  for (let i = 0; i < count; i++) {
    const uuid = await pickCompendiumItem("feat", actor);
    if (!uuid || uuid === "blank") return;
    const doc = await fromUuid(uuid);
    if (doc) await addTrainerItems(actor, [doc]);
  }
}
