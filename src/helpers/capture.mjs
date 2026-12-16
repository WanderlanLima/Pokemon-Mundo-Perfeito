/**
 * Captura automática: o Treinador arremessa uma Pokébola do inventário num Pokémon selvagem.
 * O bônus de cada tipo de Pokébola é calculado pela situação (tipo do alvo, água, escuro, rodada,
 * pesca, espécie, nível do Pokémon ativo…); a Pokébola sai do inventário; o teste é rolado; no
 * sucesso o Mestre transfere o Pokémon ao Treinador (equipe ou PC) e o token sai do mapa.
 * Usado pelo menu da Pokébola (canvas/pokeball.mjs) e pelo botão da ficha (wizards.throwPokeball).
 */
import { spendAction } from "./actions.mjs";
import { SYSTEM_ID } from "../config.mjs";
import {
  captureDC, captureBonus, captureHasAdvantage, ballBonusFromText, ballIdOf, ballInfo, ballModifier,
  ballAfterCapture, captureShakes, captureLocation, ULTRA_BEASTS, slugify, BALLS
} from "../rules/capture.mjs";
import { NATURES } from "../rules/pokemon.mjs";
import { d20Term } from "../rules/core.mjs";
import { razzBonus } from "./berries.mjs";
import { ballFetch } from "./extras.mjs";
import { messageOptions } from "./compat.mjs";
import { effectsFor } from "./trainer-classes.mjs";
import { styledBy, feature } from "./class-actions.mjs";
import { captureTypeBonus, alolaBond } from "./trainer-options.mjs";
import { sceneTerrain } from "./pokemon-feats.mjs";
import { gmRun, registerGMHandler } from "./socket.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const autoBalls = () => game.settings.get(SYSTEM_ID, "autoBallEffects");
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Pokébolas do inventário do Treinador, por id do catálogo: { id: Item[] } (só com quantidade). */
export function ballInventory(trainer) {
  const out = {};
  for (const i of trainer?.items ?? []) {
    if (i.type !== "gear" || i.system.category !== "pokeball" || !(i.system.quantity > 0)) continue;
    const id = ballIdOf(i) ?? `item-${i.id}`;
    (out[id] ??= []).push(i);
  }
  return out;
}

export const ballCount = (inv, id) => (inv[id] ?? []).reduce((n, i) => n + (i.system.quantity ?? 0), 0);

/** Pokébolas fora do catálogo (itens criados pelo Mestre) também podem ser arremessadas. */
export function customBalls(inv) {
  return Object.entries(inv).filter(([id]) => id.startsWith("item-")).map(([id, items]) => ({
    id, name: items[0].name, custom: true, look: BALLS[0].look
  }));
}

/** Pokémon do Treinador em campo nesta cena. */
function activePokemon(trainer, scene) {
  return (scene?.tokens ?? []).map(t => t.actor)
    .filter(a => a?.type === "pokemon" && a.system.details.trainer === trainer.id && (a.system.attributes.hp.value ?? 0) > 0);
}

const speciesKey = a => a?.system?.species?.identifier || slugify(a?.system?.species?.name || a?.name);

/** Tudo o que os efeitos das Pokébolas precisam saber sobre o alvo e a cena. */
export async function captureContext(trainer, target, td = null) {
  const scene = td?.parent ?? canvas?.scene;
  const sys = target.system;
  const terrain = sceneTerrain(scene).terrain;
  const darkness = scene?.environment?.darknessLevel ?? scene?.darkness ?? 0;
  const combat = game.combat?.started && game.combat.combatants.some(c => c.tokenId === td?.id || c.actorId === target.id) ? game.combat : null;
  const active = activePokemon(trainer, scene);
  const key = speciesKey(target);
  const fished = target.getFlag(SYSTEM_ID, "fishedBy");
  let species = null;
  try { species = sys.species?.uuid ? await fromUuid(sys.species.uuid) : null; } catch { /* sem compêndio */ }
  const evo = JSON.stringify(species?.system?.evolutions ?? []);
  const opposite = { male: "female", female: "male" }[sys.details.gender];
  return {
    types: sys.typeList ?? [sys.types?.primary, sys.types?.secondary].filter(Boolean),
    level: sys.details.level,
    size: sys.attributes.size,
    inWater: ["ocean", "river"].includes(terrain) || (td?.elevation ?? 0) < 0 || !!fished,
    dark: darkness >= 0.5 || terrain === "cave",
    inCombat: !!combat,
    round: combat?.round ?? 0,
    fishedByYou: fished === trainer.id,
    ownsSpecies: (game.actors ?? []).some(a => a.type === "pokemon" && a.id !== target.id && a.system.details.trainer === trainer.id && speciesKey(a) === key),
    loveMatch: !!opposite && active.some(a => speciesKey(a) === key && a.system.details.gender === opposite),
    activeLevel: active.reduce((m, a) => Math.max(m, a.system.details.level ?? 0), 0),
    moonStone: /moon stone|pedra da lua/i.test(evo),
    ultraBeast: ULTRA_BEASTS.includes(key) || /ultra criatura|ultra beast/i.test(species?.system?.description ?? "")
  };
}

/** Bônus da Pokébola nesta situação (sem a automação: só o "+N" fixo do texto do item). */
export function ballBonusFor(ballId, item, ctx) {
  if (autoBalls() && !ballId.startsWith("item-")) return ballModifier(ballId, ctx);
  const text = (item?.system?.description ?? "").replace(/<[^>]+>/g, " ").replace(/Pokébolas\s*$/, "");
  const fixed = ballBonusFromText(text);
  if (ballId === "master-ball") return { bonus: 0, auto: true, applies: true };
  return { bonus: fixed ?? 0, auto: false, applies: fixed !== null };
}

/** Item "Tenho que Pegar Todos" com usos (vantagem 1×/descanso longo). */
export function gottaCatchItem(trainer) {
  const fx = effectsFor(trainer);
  return fx.captureAdvantageUse
    ? trainer.items.find(i => i.type === "feature" && i.system.identifier === "tenho-que-pegar-todos" && i.system.uses?.value > 0) ?? null
    : null;
}

/** Checagens antes do arremesso; devolve a mensagem de erro ou null. */
export function captureBlocker(trainer, target) {
  if (!trainer) return T("PMP.Capture.noTrainer");
  if (target?.type !== "pokemon") return T("PMP.Capture.noTarget");
  if (target.system.details.trainer && !target.system.details.wild) return T("PMP.Capture.hasTrainer", { name: target.name });
  const styler = game.settings.get(SYSTEM_ID, "autoClassEffects") ? styledBy(target) : null;
  if (styler) return T("PMP.ClassFx.styledNoCapture", { name: target.name, trainer: styler.name });
  return null;
}

/** Centro do token. */
function centerOf(td) {
  const gs = td.parent?.grid?.size ?? canvas.grid.size;
  return { x: td.x + (td.width * gs) / 2, y: td.y + (td.height * gs) / 2, size: Math.max(td.width, td.height) * gs };
}

/**
 * Arremessa a Pokébola e resolve a captura.
 * @param {Actor} trainer
 * @param {TokenDocument} td  token do Pokémon alvo
 * @param {Item} ball         Item de Pokébola do inventário
 * @param {object} o {extra: bônus extra, adv: forçar vantagem, gotta: gastar "Tenho que Pegar Todos"}
 */
export async function performCapture(trainer, td, ball, { extra = 0, adv = false, gotta = false } = {}) {
  const target = td?.actor;
  const blocked = captureBlocker(trainer, target);
  if (blocked) { ui.notifications.warn(blocked); return null; }
  if (!ball || !(ball.system.quantity > 0)) { ui.notifications.warn(T("PMP.Capture.noBalls")); return null; }
  const ballId = ballIdOf(ball) ?? `item-${ball.id}`;
  const info = ballInfo(ballId);
  const ctx = await captureContext(trainer, target, td);
  const mod = ballBonusFor(ballId, ball, ctx);
  const fx = effectsFor(trainer);

  // Arremessar a Pokébola é uma ação padrão (na janela do Treinador).
  if (game.combat?.started) await spendAction(trainer, "std");
  // A Pokébola sai do inventário no arremesso.
  await ball.update({ "system.quantity": ball.system.quantity - 1 });
  const gc = gotta ? gottaCatchItem(trainer) : null;
  if (gc) await gc.update({ "system.uses.value": gc.system.uses.value - 1 });

  const typeBonus = captureTypeBonus(trainer, target);
  const razz = razzBonus(trainer);
  const advantage = adv || !!gc || captureHasAdvantage([...target.statuses]);
  const prof = trainer.system.attributes.prof;
  const bonus = captureBonus({ prof, ballBonus: mod.bonus, misc: (Number(extra) || 0) + fx.captureAbility + typeBonus + razz, profMult: fx.captureProfMult });
  const reduction = target.getFlag(SYSTEM_ID, "captureDCReduction") ?? 0;
  const dc = captureDC({ sr: target.system.attributes.sr, level: target.system.details.level, hp: target.system.attributes.hp.value }) - reduction;

  let r = null;
  if (!mod.auto) {
    r = new foundry.dice.Roll(`${d20Term(advantage ? 1 : 0)} + ${bonus}`);
    await r.evaluate();
  }
  const success = mod.auto || r.total >= dc;
  const total = r?.total ?? dc;

  // Animação: a Pokébola voa do Treinador até o alvo, balança e prende (ou o Pokémon escapa).
  const shakes = captureShakes(success, total, dc);
  const to = centerOf(td);
  const trainerTd = td.parent?.tokens.find(t => t.actorId === trainer.id);
  const from = trainerTd ? centerOf(trainerTd) : { x: to.x - to.size * 3, y: to.y + to.size * 2 };
  const { broadcastFx, throwDuration } = await import("../canvas/summon-fx.mjs");
  const { fxEnabled } = await import("../canvas/fx-common.mjs");
  broadcastFx("throw", { from, to, size: to.size, look: (info ?? BALLS[0]).look, shakes, success, tokenId: td.id, sceneId: td.parent?.id });
  if (fxEnabled() && canvas?.scene?.id === td.parent?.id) await sleep(throwDuration(shakes) * 1000);

  // Chat
  const showDC = game.settings.get(SYSTEM_ID, "showCaptureDC");
  const ballLine = mod.auto ? T("PMP.Capture.autoSuccess")
    : `${esc(ball.name)} ${mod.bonus >= 0 ? "+" : ""}${mod.bonus}${!mod.applies ? ` (${T("PMP.Capture.noEffect")})` : ""}`;
  const flavor = `<div class="pmp-roll-flavor"><strong>${T("PMP.Capture.throw")}: ${esc(ball.name)} → ${esc(target.name)}</strong>${showDC ? ` (${T("PMP.Capture.dc")} ${dc})` : ""}
    <div class="hint">${ballLine}${advantage ? ` · ${T("PMP.Capture.withAdvantage")}` : ""}</div></div>
    <p class="${success ? "pmp-capture-success" : "pmp-fail"}">${T(success ? "PMP.Capture.success" : "PMP.Capture.failure", { name: esc(target.name) })}</p>`;
  const speaker = ChatMessage.implementation.getSpeaker({ actor: trainer });
  if (r) await r.toMessage({ speaker, flavor }, messageOptions());
  else await ChatMessage.implementation.create({ speaker, content: flavor }, messageOptions());
  if (!showDC && r) {
    await ChatMessage.implementation.create({
      content: `<p>${T("PMP.Capture.gmDC", { name: esc(target.name), dc, total })}</p>`,
      whisper: game.users.filter(u => u.isGM).map(u => u.id)
    });
  }

  if (success) await finishCapture(trainer, td, target, { ball, ballId, fx, dc });
  else if (await ballFetch(trainer, ball)) {
    // Ball Fetch: o Pokémon em campo busca a Pokébola.
  } else if (fx.ballRecovery) {
    // Tenho que Pegar Todos (Colecionador 5): d4 = 4 recupera a Pokébola.
    const d4 = new foundry.dice.Roll("1d4");
    await d4.evaluate();
    const back = d4.total === 4;
    if (back) await ball.update({ "system.quantity": ball.system.quantity + 1 });
    await d4.toMessage({ speaker, flavor: T(back ? "PMP.ClassFx.ballBack" : "PMP.ClassFx.ballLost", { ball: esc(ball.name) }) });
  }
  return { success, total, dc, bonus: mod.bonus };
}

/** Sucesso: o Mestre transfere o Pokémon; depois as escolhas do jogador (Natureza, Alola). */
async function finishCapture(trainer, td, target, { ball, ballId, fx, dc }) {
  const after = autoBalls() ? ballAfterCapture(ballId) : { heal: false, chaBonus: 0, loyalty: null };
  let loyalty = target.system.details.loyalty ?? 0;
  if (after.loyalty !== null) loyalty = Math.max(loyalty, after.loyalty);
  // Comandante (2): +1 de Lealdade nos Pokémon capturados.
  if (fx.captureLoyalty) loyalty = Math.min(3, loyalty + fx.captureLoyalty);
  const team = (game.actors ?? []).filter(a => a.type === "pokemon" && a.system.details.trainer === trainer.id && a.system.details.location === "team").length;
  const update = {
    "system.details.trainer": trainer.id, "system.details.wild": false, "system.details.pokeball": ball.name,
    "system.details.location": captureLocation(team), "system.details.loyalty": loyalty,
    // Nível da captura: os Talentos de níveis já passados são redistribuídos (Talentos dos Pokémon).
    "system.details.capturedLevel": target.system.details.capturedLevel || target.system.details.level
  };
  // Premier Ball: +2 de Carisma permanente.
  if (after.chaBonus) update["system.abilities.cha.value"] = Math.min(40, (target.system.abilities.cha.value ?? 10) + after.chaBonus);
  // Heal Ball / Especialista em Captura (Colecionador 9): saúde plena e sem status.
  const heal = after.heal || fx.captureHeal;
  const newId = td.actorLink ? target.id : foundry.utils.randomID();
  const local = await gmRun("captureFinalize", { sceneId: td.parent.id, tokenId: td.id, trainerId: trainer.id, newId, update, heal });
  const actor = local ?? await waitFor(() => {
    const a = game.actors.get(newId);
    return a?.isOwner && a.system.details.trainer === trainer.id ? a : null;
  });

  const notes = [];
  if (update["system.details.location"] === "box") notes.push(T("PMP.Capture.toBox"));
  if (after.chaBonus) notes.push(T("PMP.Capture.premier"));
  if (after.loyalty !== null) notes.push(T("PMP.Capture.luxury"));
  if (fx.captureLoyalty) notes.push(T("PMP.ClassFx.loyaltyUp"));
  if (heal) notes.push(T("PMP.ClassFx.healed"));
  if (notes.length) await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }), content: `<p>${esc(target.name)}: ${notes.join(" · ")}</p>` });
  if (!actor) return;
  // Ataques Disciplinados (Colecionador 15): rola a Natureza de novo e escolhe.
  if (game.settings.get(SYSTEM_ID, "autoClassEffects") && feature(trainer, "ataques-disciplinados")) await rerollNature(actor);
  // Alola (Uma Conexão Diferente): teste de CAR contra a mesma CD = +1 de Lealdade.
  await alolaBond(trainer, actor, dc);
}

/** Espera algo aparecer (ex.: o Pokémon criado pelo Mestre chegar a este cliente). */
async function waitFor(fn, ms = 8000) {
  for (let t = 0; t < ms; t += 150) {
    const v = fn();
    if (v) return v;
    await sleep(150);
  }
  return null;
}

/** Nova Natureza no d20; o jogador escolhe entre a atual e a nova. */
export async function rerollNature(pokemon) {
  const r = new foundry.dice.Roll("1d20");
  await r.evaluate();
  const next = NATURES[r.total - 1];
  const current = NATURES.find(n => n.key === pokemon.system.details.nature);
  if (!next || next.key === current?.key) return;
  const keep = await foundry.applications.api.DialogV2.wait({
    window: { title: T("PMP.ClassFx.natureReroll") }, rejectClose: false,
    content: `<p>${T("PMP.ClassFx.natureRerollAsk", { name: esc(pokemon.name), roll: r.total })}</p>`,
    buttons: [
      { action: "current", label: current?.name ?? "—", icon: "fa-solid fa-rotate-left" },
      { action: "new", label: next.name, icon: "fa-solid fa-dice-d20", default: true }
    ]
  });
  if (keep === "new") await pokemon.update({ "system.details.nature": next.key });
}

/** Mestre: o Pokémon capturado vira um ator do Treinador e o token sai do mapa (entrou na Pokébola). */
async function gmCaptureFinalize({ sceneId, tokenId, trainerId, newId, update, heal }, userId) {
  const scene = game.scenes.get(sceneId);
  const td = scene?.tokens.get(tokenId);
  const trainer = game.actors.get(trainerId);
  const user = game.users.get(userId);
  if (!td?.actor || !trainer || !user || (!user.isGM && !trainer.testUserPermission(user, "OWNER"))) return null;
  const ownership = { ...td.actor.ownership, ...Object.fromEntries(Object.entries(trainer.ownership).filter(([k]) => k !== "default")) };
  let actor;
  if (td.actorLink) {
    actor = td.actor;
    await actor.update({ ...update, ownership, "prototypeToken.actorLink": true });
  } else {
    // Token sem vínculo (o comum para selvagens): vira um ator próprio, com os dados atuais do token.
    const data = td.actor.toObject();
    data._id = newId;
    data.ownership = ownership;
    data.folder = trainer.folder?.id ?? null;
    data.prototypeToken = { ...data.prototypeToken, actorLink: true, name: td.name, texture: { ...(data.prototypeToken?.texture ?? {}), src: td.texture.src } };
    foundry.utils.mergeObject(data, foundry.utils.expandObject(update));
    actor = await Actor.implementation.create(data, { keepId: true });
  }
  if (heal && actor?.pokemonCenter) await actor.pokemonCenter();
  for (const c of game.combats ?? []) {
    const ids = c.combatants.filter(cb => cb.tokenId === td.id && cb.sceneId === scene.id).map(cb => cb.id);
    if (ids.length) await c.deleteEmbeddedDocuments("Combatant", ids);
  }
  await td.delete();
  return actor;
}

export function registerCapture() {
  registerGMHandler("captureFinalize", gmCaptureFinalize);
}
