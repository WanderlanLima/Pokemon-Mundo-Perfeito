/**
 * Passivas e itens segurados da etapa 2 no Foundry (regras em rules/extras.mjs).
 * Passivas respeitam autoAbilities (abilityKeys vazio); itens, autoHeldItems (heldKeys vazio).
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  SYNC_STATUSES, badDreamsDamage, healerCures, spicySprayDC, crossedHalf, honeyGatherNeed, NO_COPY, DANCE_MOVES,
  TERRAIN_SEEDS, whiteHerbReset
} from "../rules/extras.mjs";
import { SOUND_MOVES } from "../rules/abilities.mjs";
import { itemKey } from "../rules/held-items.mjs";
import { ownerCall, registerGMHandler, gmRun } from "./socket.mjs";
import { abilityKeys, abilityName, abilityChat, pokemonAround } from "./abilities.mjs";
import { heldKeys, heldName, consumeHeld, heldChat } from "./held-items.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const alive = a => (a?.system?.attributes?.hp?.value ?? 0) > 0;
const NON_VOLATILE = ["burned", "frozen", "paralyzed", "poisoned", "badlyPoisoned", "asleep", "drowsy"];
const CURABLE = [...NON_VOLATILE, "confused", "charmed"];

async function say(actor, html, rolls = []) {
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }), content: html, rolls });
}
async function roll(formula) {
  const r = new foundry.dice.Roll(formula);
  await r.evaluate();
  return r;
}
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const resolve = src => (!src ? null : typeof src === "string" ? fromUuidSync(src) : src);

/* -------------------------------------------- */
/*  Ao receber uma condição                     */
/* -------------------------------------------- */

/**
 * Corrosion: quem tem pode envenenar os tipos Venenoso e Aço.
 * @returns {string[]} tipos a considerar na imunidade
 */
export function corrosionTypes(types, status, source) {
  const s = resolve(source);
  if (!s || !["poisoned", "badlyPoisoned"].includes(status) || !abilityKeys(s).has("corrosion")) return types;
  return types.filter(t => t !== "poison" && t !== "steel");
}

/** Steadfast, Tangled Feet, Synchronize, Poison Puppeteer e Mental Herb, depois que a condição pegou. */
export async function onConditionGained(actor, status, source) {
  if (actor?.type !== "pokemon") return;
  const keys = abilityKeys(actor);
  const src = resolve(source);
  if (status === "stunned" && keys.has("steadfast")) {
    await abilityChat(actor, "steadfast", "PMP.Extra.stageSelf", { stages: `+1 ${T(CONFIG.PMP.stages.spe)}` });
    await actor.changeStage("spe", 1, { by: actor.uuid });
  }
  if (status === "confused" && keys.has("tangled-feet")) {
    await abilityChat(actor, "tangled-feet", "PMP.Extra.stageSelf", { stages: `+1 ${T(CONFIG.PMP.stages.eva)}` });
    await actor.changeStage("eva", 1, { by: actor.uuid });
  }
  // Synchronize: devolve queimadura, paralisia e envenenamento para quem causou.
  if (SYNC_STATUSES.has(status) && keys.has("synchronize") && src && src.uuid !== actor.uuid && src.type === "pokemon") {
    await abilityChat(actor, "synchronize", "PMP.Extra.synchronize", { target: src.name, condition: T(CONFIG.PMP.conditions[status].label) });
    await call(src, "applyCondition", status);
  }
  // Poison Puppeteer (Pecharunt): envenenado por ele também fica confuso.
  if (["poisoned", "badlyPoisoned"].includes(status) && src && abilityKeys(src).has("poison-puppeteer") && !actor.statuses.has("confused")) {
    await abilityChat(src, "poison-puppeteer", "PMP.Extra.puppeteer", { target: actor.name });
    await actor.applyCondition("confused");
  }
  // Mental Herb: cura o encanto.
  if (status === "charmed" && heldKeys(actor).has("mental-herb")) {
    const name = await consumeHeld(actor, "mental-herb");
    await actor.removeCondition("charmed", { grace: false });
    await heldChat(actor, "mental-herb", "PMP.Extra.mentalHerb", { item: name });
  }
}

/* -------------------------------------------- */
/*  Turnos                                      */
/* -------------------------------------------- */

/** Fim do turno: Bad Dreams (de quem dorme) e Healer (aliados do portador). */
export async function extrasEndOfTurn(actor, { phase = "all" } = {}) {
  if (actor?.type !== "pokemon" || !alive(actor)) return;
  const on = p => phase === "all" || phase === p;
  if (on("damage") && actor.statuses.has("asleep") && !abilityKeys(actor).has("magic-guard")) {
    for (const n of pokemonAround(actor)) {
      if (n.ally || n.distance > 15 || !alive(n.actor) || !abilityKeys(n.actor).has("bad-dreams")) continue;
      const dmg = badDreamsDamage(actor.system.details.level);
      await actor.applyDamage(dmg, { typeless: true });
      await abilityChat(n.actor, "bad-dreams", "PMP.Extra.badDreams", { target: actor.name, damage: dmg });
      break;
    }
  }
  if (on("counters") && alive(actor) && abilityKeys(actor).has("healer")) {
    for (const n of pokemonAround(actor)) {
      if (!n.ally || n.distance > 6 || !alive(n.actor)) continue;
      const cond = CURABLE.find(s => n.actor.statuses.has(s));
      if (!cond) continue;
      const r = await roll("1d20");
      const ok = healerCures(r.total);
      if (ok) await call(n.actor, "removeCondition", cond);
      await abilityChat(actor, "healer", ok ? "PMP.Extra.healerOk" : "PMP.Extra.healerFail", { target: n.actor.name, roll: r.total, condition: T(CONFIG.PMP.conditions[cond].label) }, [r]);
    }
  }
}

/** Início do turno: Healing Rain na chuva (botão de cura). */
export async function extrasStartOfTurn(actor, weather) {
  if (actor?.type !== "pokemon" || !alive(actor) || !abilityKeys(actor).has("healing-rain")) return;
  if (!["rain", "primalRain"].includes(weather)) return;
  const hp = actor.system.attributes.hp;
  if (hp.value >= hp.max) return;
  const amount = actor.system.details.level;
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-star"></i> ${T("PMP.Extra.healingRain", { ability: esc(abilityName(actor, "healing-rain")), n: amount })}</p>
      <div class="pmp-card-buttons"><button type="button" data-pmp-special="heal" data-uuid="${actor.uuid}" data-amount="${amount}"><i class="fa-solid fa-heart"></i> ${T("PMP.Extra.healNow", { n: amount })}</button></div>`,
    flags: { [SYSTEM_ID]: { special: { heal: actor.uuid } } }
  });
}

/* -------------------------------------------- */
/*  Ao receber dano de um Move                  */
/* -------------------------------------------- */

/**
 * Depois do dano de um Move: Spicy Spray, Emergency Exit/Wimp Out, Eject Button, Magician/Thief/Covet.
 * @param {Actor} target
 * @param {Actor} attacker
 * @param {object} o {hpBefore, melee, moveId, fromAttack}
 */
export async function afterMoveDamage(target, attacker, { hpBefore = 0, melee = false, moveId = "", fromAttack = false } = {}) {
  if (target?.type !== "pokemon") return;
  const hp = target.system.attributes.hp;
  const tKeys = abilityKeys(target);
  // Spicy Spray: quem atacou a até 4,5 m faz CON ou fica queimado (mesmo se o portador desmaiar).
  if (tKeys.has("spicy-spray") && attacker && attacker !== target) {
    const near = pokemonAround(target).find(n => n.actor.uuid === attacker.uuid);
    if (near && near.distance <= 4.5) {
      const s = target.system.abilities;
      const dc = spicySprayDC({ prof: target.system.attributes.prof, dex: s.dex?.mod, con: s.con?.mod });
      const save = attacker.system.abilities?.con?.save ?? attacker.system.abilities?.con?.mod ?? 0;
      const r = await roll(`1d20 + ${save}`);
      const ok = r.total >= dc;
      await abilityChat(target, "spicy-spray", ok ? "PMP.Extra.spicyOk" : "PMP.Extra.spicyFail", { target: attacker.name, roll: r.total, dc }, [r]);
      if (!ok) await call(attacker, "applyCondition", "burned");
    }
  }
  if (!alive(target)) return;
  // Emergency Exit / Wimp Out: caiu para menos da metade.
  const exitKey = ["emergency-exit", "wimp-out"].find(k => tKeys.has(k));
  if (exitKey && crossedHalf(hpBefore, hp.value, hp.max)) {
    await switchPrompt(target, T("PMP.Extra.emergencyExit", { name: target.name, ability: abilityName(target, exitKey) }));
  } else if (fromAttack && heldKeys(target).has("eject-button") && game.combat?.started) {
    const name = await consumeHeld(target, "eject-button");
    await switchPrompt(target, T("PMP.Extra.ejectButton", { name: target.name, item: name }));
  }
  // Magician (corpo a corpo), Thief e Covet: rouba o item se não tiver um.
  if (attacker && (["thief", "covet"].includes(moveId) || (melee && abilityKeys(attacker).has("magician")))) {
    await stealHeld(attacker, target);
  }
}

/** Aviso de troca com botão "Recolher agora" (mensagem tratada por onRenderSpecialMessage). */
export async function switchPrompt(actor, text, { forced = true } = {}) {
  if (!game.combat?.started) return;
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${text}</p><div class="pmp-card-buttons"><button type="button" data-pmp-special="recall" data-forced="${forced ? 1 : 0}" data-uuid="${actor.uuid}"><i class="fa-solid fa-arrow-rotate-left"></i> ${T("PMP.Special.recallNow")}</button></div>`,
    flags: { [SYSTEM_ID]: { special: { recall: actor.uuid } } }
  });
}

/** Itens que não saem do portador (Plates do Arceus, Drives do Genesect, Mega Pedras, Griseous Orb). */
const FIXED_ITEMS = /plate|drive|memory|mega|pedra|griseous|z-?crystal|cristal/i;

/** Registro do Mestre: a transferência de itens precisa de permissão nos dois atores. */
export function registerExtras() {
  registerGMHandler("stealHeld", async ({ thief, victim }) => {
    const a = await fromUuid(thief), b = await fromUuid(victim);
    if (a && b) await transferHeld(a, b);
  });
}

/** Rouba o item segurado do alvo (Sticky Hold impede; Mold Breaker ignora o Sticky Hold). */
export async function stealHeld(thief, victim) {
  if (!thief || !victim || thief === victim || victim.type !== "pokemon") return;
  if (heldKeys(thief).size) return;
  const breaker = ["mold-breaker", "teravolt", "turboblaze"].some(k => abilityKeys(thief).has(k));
  if (abilityKeys(victim).has("sticky-hold") && !breaker) {
    await abilityChat(victim, "sticky-hold", "PMP.Extra.stickyHold", { target: thief.name });
    return;
  }
  if (thief.isOwner && victim.isOwner) return transferHeld(thief, victim);
  return gmRun("stealHeld", { thief: thief.uuid, victim: victim.uuid });
}

async function transferHeld(thief, victim) {
  const doc = victim.items.find(i => i.type === "gear" && i.system.category === "held" && (i.system.quantity ?? 1) > 0 && !FIXED_ITEMS.test(i.name));
  if (!doc) return;
  const data = doc.toObject();
  delete data._id;
  data.system.quantity = 1;
  await thief.createEmbeddedDocuments("Item", [data]);
  const q = doc.system.quantity ?? 1;
  if (q > 1) await doc.update({ "system.quantity": q - 1 });
  else await doc.delete();
  await say(thief, `<p class="pmp-held-item"><i class="fa-solid fa-hand-holding"></i> ${T("PMP.Extra.stole", { name: esc(thief.name), item: esc(doc.name), target: esc(victim.name) })}</p>`);
  Hooks.callAll("pmp.heldConsumed", victim, itemKey(doc.name));
}

/* -------------------------------------------- */
/*  Itens consumidos                            */
/* -------------------------------------------- */

/** Unburden (deslocamento ×2, +2×Prof na iniciativa), lembretes de Pickup e Symbiosis. */
export async function onHeldConsumed(actor, key) {
  if (actor?.type !== "pokemon" || !game.users.activeGM?.isSelf && !actor.isOwner) return;
  if (actor.isOwner && abilityKeys(actor).has("unburden") && !heldKeys(actor).size && !actor.getFlag(SYSTEM_ID, "unburden")) {
    await actor.setFlag(SYSTEM_ID, "unburden", true);
    await abilityChat(actor, "unburden", "PMP.Extra.unburden");
  }
  if (!game.users.activeGM?.isSelf) return;
  for (const n of pokemonAround(actor)) {
    if (!alive(n.actor)) continue;
    const keys = abilityKeys(n.actor);
    if (keys.has("pickup") && n.distance <= 9 && !heldKeys(n.actor).size) {
      await abilityChat(n.actor, "pickup", "PMP.Extra.pickup", { target: actor.name });
    }
    if (keys.has("symbiosis") && n.ally && n.distance <= 4.5) {
      await abilityChat(n.actor, "symbiosis", "PMP.Extra.symbiosis", { target: actor.name });
    }
  }
}

/* -------------------------------------------- */
/*  Desmaio                                     */
/* -------------------------------------------- */

/** Soul-Heart (aliados veem o desmaio), Receiver e Power of Alchemy (copiam a Passiva). */
export async function onFaintExtras(actor) {
  if (actor?.type !== "pokemon" || !game.users.activeGM?.isSelf) return;
  const faintedKeys = [...abilityKeys(actor, { ignoreGas: true })];
  const copyKey = faintedKeys.find(k => !NO_COPY.has(k));
  for (const n of pokemonAround(actor)) {
    if (!n.ally || !alive(n.actor)) continue;
    const keys = abilityKeys(n.actor);
    if (keys.has("soul-heart")) {
      await abilityChat(n.actor, "soul-heart", "PMP.Extra.stageSelf", { stages: `+1 ${T(CONFIG.PMP.stages.spa)}` });
      await call(n.actor, "changeStage", "spa", 1, { by: n.actor.uuid });
    }
    const copier = ["receiver", "power-of-alchemy"].find(k => keys.has(k));
    if (copier && copyKey && n.distance <= 9) {
      const name = abilityName(actor, copyKey);
      await call(n.actor, "setFlag", SYSTEM_ID, "copiedAbility", { key: copyKey, name, from: copier });
      await abilityChat(n.actor, copier, "PMP.Extra.copied", { ability: name, target: actor.name });
    }
  }
}

/* -------------------------------------------- */
/*  Ao usar um Move                             */
/* -------------------------------------------- */

/** Dancer (lembrete para quem pode repetir a dança) e Throat Spray (Moves sonoros). */
export async function afterMoveUsed(actor, item) {
  const id = item.system.identifier || itemKey(item.name);
  if (DANCE_MOVES.has(id)) {
    for (const n of pokemonAround(actor)) {
      if (alive(n.actor) && abilityKeys(n.actor).has("dancer")) {
        await abilityChat(n.actor, "dancer", "PMP.Extra.dancer", { move: item.name });
      }
    }
  }
  if (actor.type === "pokemon" && SOUND_MOVES.has(item.name.toLowerCase()) && heldKeys(actor).has("throat-spray") && actor.isOwner) {
    const name = await consumeHeld(actor, "throat-spray");
    await actor.changeStage("spa", 1, { by: actor.uuid });
    await heldChat(actor, "throat-spray", "PMP.Held.consumedStages", { item: name, stages: `${T(CONFIG.PMP.stages.spa)} +1` });
  }
}

/**
 * Dazzling / Queenly Majesty: inimigos a até 15 m não usam Moves de ação bônus ou reação.
 * @returns {string|null} nome da Passiva que impede
 */
export function majestyBlocks(actor, item) {
  const type = item.system.activation?.type;
  if (!["reaction", "bonus"].includes(type) || actor.type !== "pokemon") return null;
  for (const n of pokemonAround(actor)) {
    if (n.ally || n.distance > 15 || !alive(n.actor)) continue;
    const k = ["dazzling", "queenly-majesty"].find(x => abilityKeys(n.actor).has(x));
    if (k) return `${abilityName(n.actor, k)} (${n.actor.name})`;
  }
  return null;
}

/* -------------------------------------------- */
/*  Estágios                                    */
/* -------------------------------------------- */

/** White Herb (zera os negativos), Eject Pack (troca) e Mirror Herb dos oponentes (copia aumentos). */
export async function afterStageChange(actor, stat, delta) {
  if (actor?.type !== "pokemon" || !actor.isOwner) return;
  const keys = heldKeys(actor);
  if (delta < 0) {
    if (keys.has("white-herb")) {
      const reset = whiteHerbReset(actor.system.attributes.stages);
      if (reset) {
        const name = await consumeHeld(actor, "white-herb");
        const update = Object.fromEntries(Object.keys(reset).map(k => [`system.attributes.stages.${k}`, 0]));
        await actor.update(update);
        await heldChat(actor, "white-herb", "PMP.Extra.whiteHerb", { item: name });
      }
    } else if (keys.has("eject-pack") && game.combat?.started) {
      const name = await consumeHeld(actor, "eject-pack");
      await switchPrompt(actor, T("PMP.Extra.ejectPack", { name: actor.name, item: name }));
    }
  }
}

/** Mirror Herb: um oponente a até 15 m copia o aumento e consome o item. */
export async function mirrorHerb(actor, stat, gained) {
  if (gained <= 0 || !game.combat?.started) return;
  for (const n of pokemonAround(actor)) {
    if (n.ally || n.distance > 15 || !alive(n.actor) || !n.actor.isOwner || !heldKeys(n.actor).has("mirror-herb")) continue;
    const name = await consumeHeld(n.actor, "mirror-herb");
    await n.actor.changeStage(stat, gained, { by: n.actor.uuid, opportunist: true });
    await heldChat(n.actor, "mirror-herb", "PMP.Held.consumedStages", { item: name, stages: `${T(CONFIG.PMP.stages[stat])} +${gained}` });
  }
}

/* -------------------------------------------- */
/*  Campo, captura e fim do combate             */
/* -------------------------------------------- */

/** Seeds: ao surgir o terreno (ou ao entrar nele), +1 estágio e consome. */
export async function seedsOnTerrain(terrain, list) {
  const seed = TERRAIN_SEEDS[terrain];
  if (!seed) return;
  const [key, stat] = seed;
  for (const a of list) {
    if (!a?.isOwner || a.type !== "pokemon" || !alive(a) || !heldKeys(a).has(key)) continue;
    const name = await consumeHeld(a, key);
    await a.changeStage(stat, 1, { by: a.uuid });
    await heldChat(a, key, "PMP.Held.consumedStages", { item: name, stages: `${T(CONFIG.PMP.stages[stat])} +1` });
  }
}

/** Ball Fetch: Pokémon em campo do Treinador, sem item, recupera a Pokébola perdida (1×/combate). */
export async function ballFetch(trainer, ball) {
  const mons = (canvas?.scene?.tokens ?? []).map(t => t.actor)
    .filter(a => a?.type === "pokemon" && a.system.trainerActor?.id === trainer.id && alive(a) && abilityKeys(a).has("ball-fetch") && !heldKeys(a).size);
  const combat = game.combat?.id ?? "none";
  const mon = mons.find(a => a.getFlag(SYSTEM_ID, "ballFetch") !== combat);
  if (!mon) return false;
  if (mon.isOwner) await mon.setFlag(SYSTEM_ID, "ballFetch", combat);
  await ball.update({ "system.quantity": ball.system.quantity + 1 });
  await abilityChat(mon, "ball-fetch", "PMP.Extra.ballFetch", { ball: ball.name });
  return true;
}

/** Honey Gather no fim da batalha: Honey no inventário do Treinador. */
export async function honeyGather(actor) {
  if (actor?.type !== "pokemon" || !alive(actor) || !abilityKeys(actor).has("honey-gather")) return;
  const need = honeyGatherNeed(actor.system.details.level);
  const r = await roll("1d20");
  const ok = r.total >= need;
  const trainer = actor.system.trainerActor;
  if (ok && trainer) {
    const own = trainer.items.find(i => itemKey(i.name) === "honey");
    if (own) await own.update({ "system.quantity": (own.system.quantity ?? 1) + 1 });
    else {
      const pack = game.packs.get(`${SYSTEM_ID}.items`);
      const entry = pack?.index.find(e => itemKey(e.name) === "honey");
      const doc = entry ? await pack.getDocument(entry._id) : null;
      if (doc) await trainer.createEmbeddedDocuments("Item", [doc.toObject()]);
    }
  }
  await abilityChat(actor, "honey-gather", ok ? "PMP.Extra.honeyOk" : "PMP.Extra.honeyFail", { roll: r.total, need }, [r]);
}

/** Botão de cura (Healing Rain). */
export async function specialHeal(actor, amount) {
  if (!actor || !alive(actor)) return;
  await call(actor, "applyDamage", -Math.abs(Number(amount) || 0));
}
