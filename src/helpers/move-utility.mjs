/**
 * Moves de utilidade, reação, ordem e troca (etapas 10 e 13 do plano). Configuração: autoUtilityMoves.
 *
 * Ganchos no fluxo do Move (move-workflow):
 *  - utilityBeforeUse: Powder, Imprison, Follow Me/Rage Powder (redireciona), Magic Coat (reflete), Snatch (aviso).
 *  - utilityOnUse: Moves sem teste (Camouflage, Refresh, Moonlight…, Helping Hand, Destiny Bond, Bide, After You…).
 *  - utilitySaveFail: Moves com teste (Soak, Skill Swap, Pain Split, Trick, Quash, Spite…), com quem falhou.
 *  - utilityOnHit: Present, Fling, Comeuppance, Beat Up.
 *  - utilityMoveType: Electrify / Ion Deluge (vira Elétrico).
 * Estado em flags do ator (somem ao sair de campo / fim do combate, abilities.mjs BATTLE_FLAGS):
 *  abilityOverride {key,name}, abilitySuppressed, identified {ghost,dark}, statSwap {ac, abilities, speed},
 *  helpingHand {attack, damage}, holdHands {attack, ac}, destinyBond {by, round}, redirect {to, until},
 *  electrify, powder {round}, magicCoat {round}, imprison {known}, bide {round, stored}, heldDisabled, transform.
 */
import { SYSTEM_ID } from "../config.mjs";
import { ownerCall, gmRun, registerGMHandler } from "./socket.mjs";
import { abilityKeys, tokenOf, areAllies } from "./abilities.mjs";
import { edgeMeters } from "./condition-effects.mjs";
import { battleTerrain, abilityWeather } from "./battlefield.mjs";
import {
  weatherHeal, WEATHER_HEAL_MOVES, presentResult, flingDice, FLING_STATUS, CAMOUFLAGE_TERRAIN, addCurseType, SINGLE_TYPE_MOVES,
  invertStages, copyStages, painSplit, averageFloor, comeuppanceDamage, bideDamage, powderDamage, SNATCH_IMMUNE
} from "../rules/move-utility.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const moveId = item => item?.system?.identifier || "";
const call = (doc, method, ...args) => (doc.isOwner ? doc[method](...args) : ownerCall(doc, method, ...args));
const flag = (a, k) => a?.getFlag?.(SYSTEM_ID, k);
const setF = (a, k, v) => call(a, "setFlag", SYSTEM_ID, k, v);
const unsetF = (a, k) => call(a, "unsetFlag", SYSTEM_ID, k);
const round = () => (game.combat?.started ? game.combat.round : null);
const Dialog = () => foundry.applications.api.DialogV2;

export const utilityEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoUtilityMoves"); } catch { return false; }
};

async function say(actor, key, data = {}, rolls = [], { fail = false } = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-utility"><p${fail ? ' class="pmp-fail"' : ""}>${T(`PMP.Util.${key}`, { name: esc(actor?.name), ...data })}</p></div>`,
    rolls
  });
}
const roll = f => new foundry.dice.Roll(f).evaluate();
const moveMod = actor => {
  const ab = actor?.system?.abilities ?? {};
  return Math.max(...Object.values(ab).map(a => a.mod ?? 0), 0);
};
const dcOf = (actor, base = 17) => base + moveMod(actor);
const pokemon = a => a?.type === "pokemon";

/** Faz um teste de resistência e diz se falhou. */
async function saveFails(target, ability, dc) {
  const r = await target.rollSavingThrow(ability, {});
  return !r || r.total < dc;
}

/* -------------------------------------------- */
/*  Leituras para o resto do sistema            */
/* -------------------------------------------- */

/** Passiva substituída (Entrainment, Role Play, Simple Beam, Skill Swap, Doodle) ou suprimida (Gastro Acid). */
export function abilityOverrideOf(actor) {
  const f = actor?.flags?.[SYSTEM_ID] ?? {};
  if (f.abilitySuppressed) return { keys: [] };
  if (f.abilityOverride?.key) return { keys: [f.abilityOverride.key], name: f.abilityOverride.name };
  return null;
}

/** Foresight/Odor Sleuth (Fantasma atingível por Normal e Lutador) e Miracle Eye (Sombrio por Psíquico). */
export function identifiedOf(actor) {
  return actor?.flags?.[SYSTEM_ID]?.identified ?? null;
}

/** Trocas de atributos (Guard/Power/Speed Split e Swap, Power Shift/Trick, Transform). */
export function statSwapOf(actor) {
  return actor?.flags?.[SYSTEM_ID]?.statSwap ?? null;
}

/** Tipo do Move pelo Electrify (próximo Move) e Ion Deluge (Normal vira Elétrico a 15 m). */
export function utilityMoveType(actor, moveType) {
  if (!utilityEnabled() || !actor) return moveType;
  if (flag(actor, "electrify")) return "electric";
  if (moveType === "normal" && ionDelugeNear(actor)) return "electric";
  return moveType;
}
function ionDelugeNear(actor) {
  const r = round();
  return (tokenOf(actor)?.parent?.tokens ?? []).some(t => {
    const d = flag(t.actor, "ionDeluge");
    return d && d.round >= (r ?? 0) - 1 && (edgeMeters(actor, t.actor) ?? 99) <= 15;
  });
}

/** Helping Hand / Hold Hands no ataque do aliado: bônus a somar (texto da fórmula e número). */
export function attackHelpOf(actor) {
  if (!utilityEnabled()) return { formula: "", flat: 0, notes: [] };
  const hh = flag(actor, "helpingHand"), hold = flag(actor, "holdHands");
  const notes = [];
  if (hh?.check) notes.push(T("PMP.Util.hhNote"));
  if (hold?.attack) notes.push(T("PMP.Util.holdNote"));
  return { formula: hh?.check ? " + 1d6" : "", flat: hold?.attack ? 1 : 0, notes };
}
/** Hold Hands: +1 de CA do aliado contra o próximo ataque. */
export const holdHandsAC = target => (utilityEnabled() && flag(target, "holdHands")?.ac ? 1 : 0);
/** Helping Hand no dano (dados extras), quantas ajudas. */
export const helpingDamageOf = actor => (utilityEnabled() ? Number(flag(actor, "helpingHand")?.damage) || 0 : 0);

/** Depois do ataque: consome Helping Hand / Hold Hands. */
export async function consumeAttackHelp(actor, targets = []) {
  if (!utilityEnabled()) return;
  const hh = flag(actor, "helpingHand");
  if (hh?.check) await setF(actor, "helpingHand", { ...hh, check: false });
  if (flag(actor, "holdHands")?.attack) await unsetF(actor, "holdHands");
  for (const t of targets) if (flag(t, "holdHands")?.ac) await unsetF(t, "holdHands");
}
export async function consumeDamageHelp(actor) {
  if (utilityEnabled() && flag(actor, "helpingHand")) await unsetF(actor, "helpingHand");
}

/* -------------------------------------------- */
/*  Antes de usar (do lado de quem usa)         */
/* -------------------------------------------- */

/**
 * @returns {Promise<boolean>} false = o Move não acontece
 */
export async function utilityBeforeUse(actor, item, targets = []) {
  if (!utilityEnabled() || !actor || !game.combat?.started) return true;
  const sys = item.system, id = moveId(item);
  // Powder: Move de fogo explode (dano = nível, mín. 2) e falha.
  const pw = flag(actor, "powder");
  if (pw && sys.moveType === "fire") {
    const dmg = powderDamage(actor.system.details?.level);
    await call(actor, "applyDamage", dmg, { typeless: true });
    await say(actor, "powderBoom", { move: esc(item.name), amount: dmg }, [], { fail: true });
    return false;
  }
  // Imprison: inimigo a até 9 m que conhece o Move → SAB; na falha, não usa os Moves dele.
  for (const t of tokenOf(actor)?.parent?.tokens ?? []) {
    const src = t.actor, imp = flag(src, "imprison");
    if (!imp || src === actor || areAllies(actor, src) || (edgeMeters(actor, src) ?? 99) > 9) continue;
    if (!(imp.known ?? []).includes(item.name) || id === "struggle") continue;
    const locked = (flag(actor, "imprisoned") ?? []).includes(src.uuid);
    if (locked || await saveFails(actor, "wis", imp.dc)) {
      if (!locked) await setF(actor, "imprisoned", [...(flag(actor, "imprisoned") ?? []), src.uuid]);
      await say(actor, "imprisoned", { move: esc(item.name), by: esc(src.name) }, [], { fail: true });
      return false;
    }
  }
  // Follow Me / Rage Powder: o Move de alvo único vai para quem atraiu (Grama e Overcoat ignoram o Rage Powder).
  // Propeller Tail / Stalwart: ignoram os redirecionamentos.
  const unredirectable = ["propeller-tail", "stalwart"].some(k => abilityKeys(actor).has(k));
  // Lightning Rod / Storm Drain: Move Elétrico / de Água à distância de alvo único num aliado a 9 m vai para o portador.
  const rodKey = { electric: "lightning-rod", water: "storm-drain" }[sys.moveType];
  if (rodKey && !unredirectable && !sys.area?.shape && sys.attack !== "melee" && targets.length === 1) {
    const victim = targets[0];
    const rod = (tokenOf(actor)?.parent?.tokens ?? []).map(t => t.actor)
      .find(a => pokemon(a) && a !== victim && a !== actor && areAllies(a, victim) && abilityKeys(a).has(rodKey) && (edgeMeters(a, victim) ?? 99) <= 9 && (a.system.attributes.hp.value ?? 0) > 0);
    const tok = rod && tokenOf(rod)?.object;
    if (tok) {
      tok.setTarget(true, { releaseOthers: true, groupSelection: false });
      await say(rod, "rodRedirect", { move: esc(item.name), from: esc(victim.name) });
    }
  }
  const rd = flag(actor, "redirect");
  if (rd && rd.until >= (round() ?? 0) && !sys.range?.self && !unredirectable) {
    const to = fromUuidSync(rd.to);
    const immune = rd.powder && ((actor.system.typeList ?? []).includes("grass") || abilityKeys(actor).has("overcoat"));
    const tok = to && tokenOf(to)?.object;
    if (to && tok && !immune && !targets.includes(to) && (to.system.attributes?.hp?.value ?? 0) > 0) {
      tok.setTarget(true, { releaseOthers: true, groupSelection: false });
      await say(actor, "redirected", { move: esc(item.name), to: esc(to.name) });
    }
  }
  // Magic Coat: Move de Status contra quem está protegido volta para quem usou.
  if (!sys.hasDamage && !sys.range?.self) {
    const coated = targets.find(t => (flag(t, "magicCoat")?.round ?? -9) >= (round() ?? 0) - 1 && t !== actor);
    if (coated) {
      tokenOf(actor)?.object?.setTarget(true, { releaseOthers: true, groupSelection: false });
      await say(coated, "magicCoat", { move: esc(item.name), user: esc(actor.name) });
    }
  }
  // Snatch: o Mestre decide (aviso para quem tiver Snatch a 9 m).
  if (sys.range?.self && !sys.hasDamage && !SNATCH_IMMUNE.includes(id)) await snatchWarning(actor, item);
  return true;
}

async function snatchWarning(actor, item) {
  const near = (tokenOf(actor)?.parent?.tokens ?? []).map(t => t.actor)
    .filter(a => a && a !== actor && !areAllies(a, actor) && a.items?.some(i => i.type === "move" && moveId(i) === "snatch") && (edgeMeters(a, actor) ?? 99) <= 9);
  for (const a of near) await say(a, "snatchCan", { user: esc(actor.name), move: esc(item.name) });
}

/* -------------------------------------------- */
/*  Ao usar (sem teste de resistência)          */
/* -------------------------------------------- */

export async function utilityOnUse(actor, item, ctx, targets = []) {
  if (!utilityEnabled() || !actor) return;
  const id = moveId(item), r = round();
  const target = targets.find(t => t && t !== actor) ?? null;
  const own = game.combat?.started && game.combat.combatant?.actor?.id === actor.id;
  // Electrify: o tipo do próximo Move é Elétrico (consumido ao usar).
  if (flag(actor, "electrify") && id !== "electrify") await unsetF(actor, "electrify");
  switch (id) {
    case "camouflage": return camouflage(actor);
    case "refresh": {
      for (const s of ["poisoned", "badlyPoisoned", "paralyzed", "burned"]) if (actor.statuses.has(s)) await actor.removeCondition(s);
      return say(actor, "refresh");
    }
    case "moonlight": case "morning-sun": case "synthesis": return weatherHealMove(actor, item, id);
    case "psych-up": {
      if (!target) return null;
      await actor.update({ "system.attributes.stages": copyStages(actor.system.attributes.stages, target.system.attributes?.stages) });
      return say(actor, "psychUp", { target: esc(target.name) });
    }
    case "power-shift": return swapSelf(actor, "str");
    case "power-trick": {
      const k = await pickAbility(actor, ["str", "dex", "int", "wis", "cha"]);
      return k ? swapSelf(actor, k) : null;
    }
    case "healing-wish": case "lunar-dance": {
      const trainer = actor.system.trainerActor;
      if (trainer) await setF(trainer, "healingWish", { pp: id === "lunar-dance", from: actor.name });
      const hp = actor.system.attributes.hp;
      await actor.applyDamage(hp.value + (hp.temp ?? 0), { typeless: true });
      return say(actor, "healingWish", { move: esc(item.name) });
    }
    case "mud-sport": case "water-sport": {
      const key = id === "mud-sport" ? "mudSport" : "waterSport";
      const cur = game.combat?.getFlag(SYSTEM_ID, "sports") ?? {};
      if (game.combat) await gmRun("utilityCombatFlag", { key: "sports", value: { ...cur, [key]: (r ?? 0) + 4 } });
      return say(actor, key);
    }
    case "ion-deluge": await setF(actor, "ionDeluge", { round: r ?? 0 }); return say(actor, "ionDeluge");
    case "bide": return bide(actor, target);
    case "helping-hand": {
      if (!target) return null;
      const hh = flag(target, "helpingHand") ?? {};
      await setF(target, "helpingHand", { check: true, damage: (Number(hh.damage) || 0) + 1 });
      return say(actor, "helpingHand", { target: esc(target.name) });
    }
    case "hold-hands": {
      if (!target) return null;
      const which = await Dialog().wait({
        window: { title: item.name }, rejectClose: false,
        buttons: [{ action: "attack", label: T("PMP.Util.holdAttack") }, { action: "ac", label: T("PMP.Util.holdAC") }]
      });
      if (!which) return null;
      await setF(target, "holdHands", { [which]: true });
      return say(actor, which === "ac" ? "holdHandsAC" : "holdHandsAttack", { target: esc(target.name) });
    }
    case "destiny-bond": {
      const last = flag(actor, "destinyBondUsed");
      if (last !== undefined && last === (r ?? 0) - 1) return say(actor, "destinyFail", {}, [], { fail: true });
      await setF(actor, "destinyBondUsed", r ?? 0);
      await setF(actor, "destinyBond", { by: target?.uuid ?? null, round: r ?? 0 });
      return say(actor, "destinyBond", { target: esc(target?.name ?? "—") });
    }
    case "imprison": {
      const known = actor.items.filter(i => i.type === "move").map(i => i.name);
      await setF(actor, "imprison", { known, dc: dcOf(actor) });
      return say(actor, "imprison");
    }
    case "magic-coat": await setF(actor, "magicCoat", { round: r ?? 0 }); return say(actor, "magicCoatOn");
    case "after-you": return target ? afterYou(actor, target) : null;
    case "instruct": return target ? instruct(actor, target) : null;
    case "mimic": case "sketch": return target ? copyMove(actor, item, target, { permanent: id === "sketch" }) : null;
    case "copycat": case "mirror-move": return target ? copycat(actor, target) : null;
    case "teatime": return teatime(actor);
    case "poison-gas": return poisonGas(actor, targets);
    case "minimize": return say(actor, "minimize");
    case "transform": return target ? transform(actor, target) : null;
    case "trump-card": return say(actor, "trumpCard", { pp: item.system.pp.value });
    case "doodle": return target ? doodle(actor, target) : null;
    // Flower Shield: todo Pokémon Grama a 12 m (inclusive inimigos) ganha +1 de Defesa.
    case "flower-shield": {
      const { stagesTo } = await import("./ability-battle.mjs");
      const grass = (tokenOf(actor)?.parent?.tokens ?? []).map(t => t.actor)
        .filter(a => pokemon(a) && (a === actor || (edgeMeters(actor, a) ?? 99) <= 12) && (a.system.typeList ?? []).includes("grass"));
      for (const a of grass) await stagesTo(a, { def: 1 }, actor, { key: item.name, kind: "status" });
      return say(actor, "flowerShield", { n: grass.length });
    }
    // Powder (sem teste): o alvo fica coberto de pó até o próximo turno dele.
    case "powder": if (!target) return null; await setF(target, "powder", { round: r ?? 0 }); return say(target, "powderOn");
    default: return null;
  }
}

async function camouflage(actor) {
  let type = CAMOUFLAGE_TERRAIN[battleTerrain()] ?? null;
  if (!type) {
    type = await Dialog().prompt({
      window: { title: T("PMP.Util.camouflageTitle") }, rejectClose: false,
      content: `<p class="hint">${T("PMP.Util.camouflageHint")}</p><div class="form-group"><select name="t">${Object.entries(CONFIG.PMP.types).map(([k, v]) => `<option value="${k}">${esc(T(v.label ?? v))}</option>`).join("")}</select></div>`,
      ok: { callback: (ev, b) => b.form.elements.t.value }
    });
  }
  if (!type) return null;
  await actor.setFlag(SYSTEM_ID, "typeOverride", [type]);
  return say(actor, "camouflage", { type: esc(T(CONFIG.PMP.types[type]?.label ?? type)) });
}

async function weatherHealMove(actor, item, id) {
  const darkness = Number(canvas?.environment?.darknessLevel ?? canvas?.scene?.environment?.darknessLevel ?? 0) || 0;
  const night = darkness >= 0.5;
  const halved = WEATHER_HEAL_MOVES[id] === "day" ? !night : night;
  const h = weatherHeal(actor.system.details.level, abilityWeather(), { halved });
  const r = await roll(`${h.formula} + ${moveMod(actor)}`);
  const amount = halved ? Math.floor(r.total / 2) : r.total;
  await actor.applyDamage(-amount);
  return say(actor, "weatherHeal", { move: esc(item.name), amount, half: halved ? T("PMP.Util.halved") : "" }, [r]);
}

async function pickAbility(actor, keys) {
  return Dialog().wait({
    window: { title: T("PMP.Util.pickAbility") }, rejectClose: false,
    buttons: keys.map(k => ({ action: k, label: T(CONFIG.PMP.abilities[k]?.label ?? CONFIG.PMP.abilities[k] ?? k) }))
  });
}

/** Power Shift / Power Trick: troca a CA com um valor de atributo. */
async function swapSelf(actor, key) {
  const ac = actor.system.attributes.ac.value, val = actor.system.abilities[key].total;
  const cur = statSwapOf(actor) ?? {};
  await actor.setFlag(SYSTEM_ID, "statSwap", { ...cur, ac: val, abilities: { ...(cur.abilities ?? {}), [key]: ac } });
  return say(actor, "swapSelf", { ability: esc(T(CONFIG.PMP.abilities[key]?.label ?? key)), ac: val, value: ac });
}

async function bide(actor, target) {
  const b = flag(actor, "bide"), r = round() ?? 0;
  if (!b) {
    await setF(actor, "bide", { round: r, stored: 0 });
    return say(actor, "bideStart");
  }
  if (r < b.round + 2) return say(actor, "bideWait", { stored: b.stored });
  await unsetF(actor, "bide");
  if (!target) return say(actor, "bideNoTarget");
  const dmg = bideDamage(b.stored);
  if (dmg > 0) await call(target, "applyDamage", dmg, { typeless: true, fromMove: true });
  return say(actor, "bideRelease", { target: esc(target.name), amount: dmg });
}

/** After You: o alvo age logo depois; se já agiu, é o primeiro na rodada seguinte. */
async function afterYou(actor, target) {
  const combat = game.combat;
  const c = combat?.combatants.find(x => x.actor?.id === target.id);
  if (!combat?.started || !c) return null;
  const turns = combat.turns, cur = combat.turn ?? 0;
  const idx = turns.findIndex(x => x.id === c.id);
  let init;
  if (idx > cur) {
    const me = turns[cur]?.initiative ?? 0, next = turns[cur + 1];
    init = next && next.id !== c.id ? (me + (next.initiative ?? me)) / 2 : c.initiative;
  } else init = Math.max(...turns.map(x => x.initiative ?? 0)) + 1;
  await gmRun("utilityInitiative", { combatantId: c.id, initiative: init, restore: c.initiative, nextRound: idx <= cur });
  return say(actor, "afterYou", { target: esc(target.name) });
}

async function instruct(actor, target) {
  const last = flag(target, "lastMove");
  const item = last && target.items.find(i => i.type === "move" && (moveId(i) === last.id || i.name === last.name));
  if (!item) return say(actor, "instructNone", { target: esc(target.name) }, [], { fail: true });
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-utility"><p>${T("PMP.Util.instruct", { name: esc(actor.name), target: esc(target.name), move: esc(item.name) })}</p>
      <button type="button" data-pmp-repeat="${item.uuid}"><i class="fa-solid fa-repeat"></i> ${T("PMP.Util.repeat", { move: esc(item.name) })}</button></div>`
  });
}

/** Cópia temporária de um Move (Mimic: 3 PP até o fim do combate; Sketch: permanente, substitui o Sketch). */
async function copyMove(actor, sketchItem, target, { permanent = false } = {}) {
  const last = flag(target, "lastMove");
  const src = last && target.items.find(i => i.type === "move" && (moveId(i) === last.id || i.name === last.name));
  if (!src) return say(actor, "noLastMove", { target: esc(target.name) }, [], { fail: true });
  const data = src.toObject();
  delete data._id;
  if (!permanent) {
    data.system.pp = { value: 3, max: 3 };
    foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.tempMove`, { until: "combat" });
  }
  await actor.createEmbeddedDocuments("Item", [data]);
  if (permanent) await sketchItem.delete();
  return say(actor, permanent ? "sketched" : "mimicked", { move: esc(src.name) });
}

/** Copycat / Mirror Move: usa o último Move do alvo com os próprios valores. */
async function copycat(actor, target) {
  const last = flag(target, "lastMove");
  const src = last && target.items.find(i => i.type === "move" && (moveId(i) === last.id || i.name === last.name));
  if (!src) return say(actor, "noLastMove", { target: esc(target.name) }, [], { fail: true });
  const data = src.toObject();
  delete data._id;
  foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.tempMove`, { until: "combat" });
  const [copy] = await actor.createEmbeddedDocuments("Item", [data]);
  await say(actor, "copycat", { move: esc(src.name), target: esc(target.name) });
  const { useMove } = await import("../documents/move-workflow.mjs");
  return useMove(copy, { skipPP: true, kinds: [] });
}

async function teatime(actor) {
  const dc = dcOf(actor);
  const near = (tokenOf(actor)?.parent?.tokens ?? []).map(t => t.actor).filter(a => pokemon(a) && (a === actor || (edgeMeters(actor, a) ?? 99) <= 12));
  const { heldKeys, consumeHeld } = await import("./held-items.mjs");
  for (const a of near) {
    const berry = a.items.find(i => i.type === "gear" && i.system.category === "berry");
    if (!berry) continue;
    if (a !== actor && !(await saveFails(a, "wis", dc))) continue;
    await say(a, "teatimeEats", { berry: esc(berry.name) });
    if (heldKeys(a).size) await consumeHeld(a, berry.system.identifier || berry.name.toLowerCase().replace(/\s+/g, "-"));
  }
}

async function poisonGas(actor, targets) {
  const dc = 15 + moveMod(actor);
  for (const t of targets) {
    if (!t || t === actor) continue;
    const r = await t.rollSavingThrow("con", { source: actor });
    if (r && r.total < dc) await call(t, "applyCondition", "poisoned", { source: actor.uuid });
  }
  return say(actor, "poisonGas", { dc });
}

async function transform(actor, target) {
  const tSys = target.system;
  const abilities = Object.fromEntries(Object.entries(tSys.abilities ?? {}).filter(([k]) => k !== "con").map(([k, v]) => [k, v.total]));
  const speed = foundry.utils.deepClone(tSys.attributes?.movement ?? {});
  await actor.setFlag(SYSTEM_ID, "statSwap", { abilities, speed, ac: tSys.attributes?.ac?.value });
  await actor.setFlag(SYSTEM_ID, "typeOverride", [...(tSys.typeList ?? [])]);
  const ab = target.items.find(i => i.type === "pokemonAbility");
  if (ab) await actor.setFlag(SYSTEM_ID, "abilityOverride", { key: ab.system.identifier || ab.name.toLowerCase().replace(/\s+/g, "-"), name: ab.name });
  await actor.update({ "system.attributes.stages": copyStages(actor.system.attributes.stages, tSys.attributes?.stages) });
  const moves = target.items.filter(i => i.type === "move").map(i => {
    const d = i.toObject(); delete d._id;
    d.system.pp = { value: Math.min(5, d.system.pp.max), max: Math.min(5, d.system.pp.max) };
    foundry.utils.setProperty(d, `flags.${SYSTEM_ID}.tempMove`, { until: "combat" });
    return d;
  });
  if (moves.length) await actor.createEmbeddedDocuments("Item", moves);
  await actor.setFlag(SYSTEM_ID, "transform", { from: target.uuid });
  return say(actor, "transform", { target: esc(target.name) });
}

async function doodle(actor, target) {
  const ab = target.items.find(i => i.type === "pokemonAbility");
  if (!ab) return null;
  const over = { key: ab.system.identifier || ab.name.toLowerCase().replace(/\s+/g, "-"), name: ab.name };
  const dc = dcOf(actor);
  const allies = (tokenOf(actor)?.parent?.tokens ?? []).map(t => t.actor).filter(a => pokemon(a) && a !== actor && areAllies(a, actor) && (edgeMeters(actor, a) ?? 99) <= 9);
  await setF(actor, "abilityOverride", over);
  for (const a of allies) {
    const keep = await Dialog().confirm({ window: { title: "Doodle" }, content: `<p>${T("PMP.Util.doodleResist", { name: esc(a.name), ability: esc(ab.name), dc })}</p>`, rejectClose: false });
    if (keep && !(await saveFails(a, "cha", dc))) continue;
    await setF(a, "abilityOverride", over);
  }
  return say(actor, "doodle", { ability: esc(ab.name) });
}

/* -------------------------------------------- */
/*  Quem falhou no teste                        */
/* -------------------------------------------- */

export async function utilitySaveFail(actor, item, failed = []) {
  if (!utilityEnabled() || !actor) return;
  const id = moveId(item);
  for (const t of failed) {
    if (!t || t === actor) continue;
    await failEffect(actor, item, id, t);
  }
}

async function failEffect(actor, item, id, t) {
  const tSys = t.system;
  const types = tSys.typeList ?? [];
  switch (id) {
    case "soak": case "magic-powder": {
      const type = SINGLE_TYPE_MOVES[id];
      await setF(t, "typeOverride", [type]);
      return say(t, "typeNow", { type: esc(T(CONFIG.PMP.types[type]?.label ?? type)) });
    }
    case "forest-s-curse": await setF(t, "typeOverride", addCurseType(types, "grass", { replace: "ghost" })); return say(t, "typeAdded", { type: T(CONFIG.PMP.types.grass?.label ?? "grass") });
    case "trick-or-treat": await setF(t, "typeOverride", addCurseType(types, "ghost", { replace: "grass" })); return say(t, "typeAdded", { type: T(CONFIG.PMP.types.ghost?.label ?? "ghost") });
    case "gastro-acid": await setF(t, "abilitySuppressed", true); return say(t, "gastroAcid");
    case "simple-beam": await setF(t, "abilityOverride", { key: "simple", name: "Simple" }); return say(t, "abilityNow", { ability: "Simple" });
    case "entrainment": {
      const ab = actor.items.find(i => i.type === "pokemonAbility");
      if (ab) await setF(t, "abilityOverride", { key: ab.system.identifier || ab.name, name: ab.name });
      return say(t, "abilityNow", { ability: esc(ab?.name ?? "—") });
    }
    case "role-play": {
      const ab = t.items.find(i => i.type === "pokemonAbility");
      if (ab) await setF(actor, "abilityOverride", { key: ab.system.identifier || ab.name, name: ab.name });
      return say(actor, "abilityNow", { ability: esc(ab?.name ?? "—") });
    }
    case "skill-swap": {
      const mine = actor.items.find(i => i.type === "pokemonAbility"), theirs = t.items.find(i => i.type === "pokemonAbility");
      if (theirs) await setF(actor, "abilityOverride", { key: theirs.system.identifier || theirs.name, name: theirs.name });
      if (mine) await setF(t, "abilityOverride", { key: mine.system.identifier || mine.name, name: mine.name });
      return say(actor, "skillSwap", { target: esc(t.name) });
    }
    case "foresight": case "odor-sleuth": case "miracle-eye": {
      const cur = identifiedOf(t) ?? {};
      await setF(t, "identified", { ...cur, [id === "miracle-eye" ? "dark" : "ghost"]: true, eva: true });
      if ((tSys.attributes?.stages?.eva ?? 0) > 0) await call(t, "update", { "system.attributes.stages.eva": 0 });
      return say(t, "identified");
    }
    case "corrosive-gas": {
      const held = t.items.find(i => i.type === "gear" && i.system.category === "held");
      if (held) await setF(t, "heldDisabled", { combat: game.combat?.id ?? null, item: held.name });
      return say(t, held ? "corroded" : "noHeld", { item: esc(held?.name ?? "") });
    }
    case "guard-split": {
      const v = averageFloor(actor.system.attributes.ac.value, tSys.attributes.ac.value);
      await setSwap(actor, { ac: v }); await setSwap(t, { ac: v });
      return say(actor, "guardSplit", { target: esc(t.name), ac: v });
    }
    case "guard-swap": {
      const a = actor.system.attributes.ac.value, b = tSys.attributes.ac.value;
      await setSwap(actor, { ac: b }); await setSwap(t, { ac: a });
      return say(actor, "guardSwap", { target: esc(t.name) });
    }
    case "power-split": case "power-swap": {
      const keys = ["str", "dex", "wis"], mine = {}, theirs = {};
      for (const k of keys) {
        const a = actor.system.abilities[k].total, b = tSys.abilities[k].total;
        if (id === "power-split") mine[k] = theirs[k] = averageFloor(a, b);
        else { mine[k] = b; theirs[k] = a; }
      }
      await setSwap(actor, { abilities: mine }); await setSwap(t, { abilities: theirs });
      return say(actor, id === "power-split" ? "powerSplit" : "powerSwap", { target: esc(t.name) });
    }
    case "speed-swap": {
      const a = foundry.utils.deepClone(actor.system.attributes.movement ?? {}), b = foundry.utils.deepClone(tSys.attributes.movement ?? {});
      await setSwap(actor, { speed: b }); await setSwap(t, { speed: a });
      const c1 = game.combat?.combatants.find(x => x.actor?.id === actor.id), c2 = game.combat?.combatants.find(x => x.actor?.id === t.id);
      if (c1 && c2) await gmRun("utilitySwapInit", { a: c1.id, b: c2.id });
      return say(actor, "speedSwap", { target: esc(t.name) });
    }
    case "heart-swap": {
      const a = foundry.utils.deepClone(actor.system.attributes.stages), b = foundry.utils.deepClone(tSys.attributes.stages);
      await actor.update({ "system.attributes.stages": b }); await call(t, "update", { "system.attributes.stages": a });
      return say(actor, "heartSwap", { target: esc(t.name) });
    }
    case "topsy-turvy": await call(t, "update", { "system.attributes.stages": invertStages(tSys.attributes.stages) }); return say(t, "topsyTurvy");
    case "pain-split": {
      const ha = actor.system.attributes.hp, hb = tSys.attributes.hp;
      const res = painSplit({ a: ha.value, aMax: ha.max, aLevel: actor.system.details.level, b: hb.value, bMax: hb.max, bLevel: tSys.details?.level ?? 1 });
      await actor.update({ "system.attributes.hp.value": res.a }); await call(t, "update", { "system.attributes.hp.value": res.b });
      return say(actor, "painSplit", { target: esc(t.name), a: res.a, b: res.b });
    }
    case "psycho-shift": {
      const { NON_VOLATILE } = await import("../rules/conditions.mjs");
      const s = [...actor.statuses].find(x => NON_VOLATILE.includes(x));
      if (!s) return say(actor, "nothingToShift", {}, [], { fail: true });
      const ok = await call(t, "applyCondition", s, { source: actor.uuid });
      await actor.removeCondition(s);
      return say(actor, ok === false ? "shiftDissipates" : "psychoShift", { target: esc(t.name), condition: esc(T(CONFIG.PMP.conditions[s].label)) });
    }
    case "quash": {
      const combat = game.combat, c = combat?.combatants.find(x => x.actor?.id === t.id);
      if (!c) return null;
      const idx = combat.turns.findIndex(x => x.id === c.id);
      if (idx <= (combat.turn ?? 0)) return say(t, "quashActed");
      const low = Math.min(...combat.turns.map(x => x.initiative ?? 0)) - 1;
      await gmRun("utilityInitiative", { combatantId: c.id, initiative: low, restore: c.initiative, nextRound: false });
      return say(t, "quash");
    }
    case "spite": case "grudge": {
      const last = flag(t, "lastMove");
      const mv = last && t.items.find(i => i.type === "move" && (moveId(i) === last.id || i.name === last.name));
      if (!mv) return say(t, "noLastMove", { target: esc(t.name) });
      const r = id === "spite" ? await roll("1d4") : null;
      const pp = id === "spite" ? Math.max(0, mv.system.pp.value - r.total) : 0;
      await call(t, "updateEmbeddedDocuments", "Item", [{ _id: mv.id, "system.pp.value": pp }]);
      return say(t, id, { move: esc(mv.name), n: r?.total ?? 0 }, r ? [r] : []);
    }
    case "trick": case "switcheroo": return swapHeld(actor, t);
    case "electrify": await setF(t, "electrify", true); return say(t, "electrify");
    case "follow-me": await setF(t, "redirect", { to: actor.uuid, until: round() ?? 0 }); return say(t, "followMe", { to: esc(actor.name) });
    case "rage-powder": await setF(t, "redirect", { to: actor.uuid, until: round() ?? 0, powder: true }); return say(t, "followMe", { to: esc(actor.name) });
    case "snatch": return say(t, "snatched", { by: esc(actor.name) });
    case "powder": await setF(t, "powder", { round: round() ?? 0 }); return say(t, "powderOn");
    default: return null;
  }
}

async function setSwap(a, patch) {
  const cur = statSwapOf(a) ?? {};
  const next = { ...cur, ...patch };
  if (patch.abilities) next.abilities = { ...(cur.abilities ?? {}), ...patch.abilities };
  return setF(a, "statSwap", next);
}

async function swapHeld(actor, t) {
  const mine = actor.items.find(i => i.type === "gear" && ["held", "berry"].includes(i.system.category));
  const theirs = t.items.find(i => i.type === "gear" && ["held", "berry"].includes(i.system.category));
  if (!mine && !theirs) return say(actor, "noHeld", { item: "" });
  await gmRun("utilitySwapHeld", { a: actor.uuid, b: t.uuid, aItem: mine?.id ?? null, bItem: theirs?.id ?? null });
  return say(actor, "swapHeld", { target: esc(t.name), got: esc(theirs?.name ?? "—"), gave: esc(mine?.name ?? "—") });
}

/* -------------------------------------------- */
/*  No acerto                                   */
/* -------------------------------------------- */

export async function utilityOnHit(actor, item, hitTargets = [], ctx = null) {
  if (!utilityEnabled() || !actor || !hitTargets.length) return;
  const id = moveId(item), level = actor.system.details?.level ?? 1, mod = moveMod(actor);
  const t = hitTargets[0];
  switch (id) {
    case "present": {
      const d = await roll("1d20");
      const res = presentResult(d.total + mod, level);
      const r = await roll(`${res.formula} + ${mod}`);
      await call(t, "applyDamage", res.heal ? -r.total : r.total, res.heal ? {} : { moveType: "normal", fromMove: true });
      return say(actor, res.heal ? "presentHeal" : "presentHit", { target: esc(t.name), amount: r.total, d20: d.total }, [d, r]);
    }
    case "fling": {
      const held = actor.items.find(i => i.type === "gear" && ["held", "berry"].includes(i.system.category));
      if (!held) return say(actor, "noHeld", { item: "" }, [], { fail: true });
      const key = held.system.identifier || held.name.toLowerCase().replace(/[’']/g, "-").replace(/\s+/g, "-");
      const r = await roll(`${flingDice(key, level)} + ${mod}`);
      await call(t, "applyDamage", r.total, { moveType: "dark", fromMove: true });
      if (FLING_STATUS[key]) await call(t, "applyCondition", FLING_STATUS[key], { source: actor.uuid });
      const q = held.system.quantity ?? 1;
      if (q > 1) await held.update({ "system.quantity": q - 1 }); else await held.delete();
      return say(actor, "fling", { item: esc(held.name), target: esc(t.name), amount: r.total }, [r]);
    }
    case "comeuppance": {
      const last = flag(actor, "lastHit");
      const dmg = comeuppanceDamage(last?.amount ?? 0, level);
      if (dmg > 0) await call(t, "applyDamage", dmg, { moveType: "dark", fromMove: true });
      return say(actor, "comeuppance", { target: esc(t.name), amount: dmg });
    }
    case "beat-up": return beatUp(actor, t, ctx);
    default: return null;
  }
}

async function beatUp(actor, target, ctx) {
  const { NON_VOLATILE } = await import("../rules/conditions.mjs");
  const trainer = actor.system.details?.trainer;
  const team = (game.actors ?? []).filter(a => pokemon(a) && a.id !== actor.id && trainer && a.system.details.trainer === trainer
    && a.system.details.location === "team" && a.system.attributes.hp.value > 0 && ![...a.statuses].some(s => NON_VOLATILE.includes(s)));
  const ac = target.system.attributes?.ac?.value ?? 10;
  const bonus = ctx?.attackBonus ?? 0;
  const lines = [], rolls = [];
  let total = Math.max(0, actor.system.abilities.str.mod);
  lines.push(`${esc(actor.name)}: ${total}`);
  for (const a of team) {
    const r = await roll(`1d20 + ${bonus}`);
    rolls.push(r);
    const nat = r.dice[0]?.total;
    const hit = nat === 20 || (nat !== 1 && r.total >= ac);
    const dmg = hit ? Math.max(0, a.system.abilities.str.mod) * (nat === 20 ? 2 : 1) : 0;
    total += dmg;
    lines.push(`${esc(a.name)}: ${r.total} ${hit ? `✓ ${dmg}` : "✗"}`);
  }
  if (total > 0) await call(target, "applyDamage", total, { moveType: "dark", fromMove: true });
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-utility"><p>${T("PMP.Util.beatUp", { name: esc(actor.name), target: esc(target.name), amount: total })}</p><p>${lines.join("<br>")}</p></div>`,
    rolls
  });
}

/* -------------------------------------------- */
/*  Ganchos                                     */
/* -------------------------------------------- */

/** Healing Wish / Lunar Dance: o próximo Pokémon liberado pelo Treinador volta cheio. */
export async function healingWishApply(trainer, pokemonIn) {
  const hw = flag(trainer, "healingWish");
  if (!utilityEnabled() || !hw || !pokemonIn) return;
  await unsetF(trainer, "healingWish");
  const hp = pokemonIn.system.attributes.hp;
  await call(pokemonIn, "update", { "system.attributes.hp.value": hp.max });
  for (const s of [...pokemonIn.statuses]) if (CONFIG.PMP.conditions[s] && s !== "gracePeriod") await call(pokemonIn, "toggleStatusEffect", s, { active: false });
  if (hw.pp) {
    const ups = pokemonIn.items.filter(i => i.type === "move").map(i => ({ _id: i.id, "system.pp.value": i.system.pp.max }));
    if (ups.length) await call(pokemonIn, "updateEmbeddedDocuments", "Item", ups);
  }
  return say(pokemonIn, "healingWishIn", { from: esc(hw.from) });
}

function onUpdateActor(actor, changed, options, userId) {
  // Roda no cliente que fez a mudança (só ele tem o PV de antes).
  if (userId !== game.user.id || !utilityEnabled() || !pokemon(actor)) return;
  const hp = foundry.utils.getProperty(changed, "system.attributes.hp.value");
  if (hp === undefined) return;
  const before = options?.pmpHpBefore;
  // Bide: guarda o dano recebido.
  const b = flag(actor, "bide");
  if (b && Number.isFinite(before) && hp < before) setF(actor, "bide", { ...b, stored: b.stored + (before - hp) });
  // Destiny Bond: desmaiou pelo ataque de quem estava ligado → ele desmaia (ou sofre a vida restante, se de nível maior).
  const db = flag(actor, "destinyBond");
  if (hp <= 0 && db && db.round >= (round() ?? 0) - 1) {
    const last = flag(actor, "lastHit");
    const att = last?.attackerUuid ? fromUuidSync(last.attackerUuid) : null;
    if (att && (!db.by || db.by === att.uuid)) {
      unsetF(actor, "destinyBond");
      const ahp = att.system.attributes.hp;
      const higher = (att.system.details?.level ?? 1) > (actor.system.details?.level ?? 1);
      const dmg = higher ? Math.max(0, before ?? 0) : ahp.value + (ahp.temp ?? 0);
      call(att, "applyDamage", dmg, { typeless: true });
      say(actor, "destinyBondFires", { target: esc(att.name), amount: dmg });
    }
  }
}

/** Fim do combate: tira as cópias temporárias (Mimic, Copycat, Transform). */
async function onDeleteCombat(combat) {
  if (!game.users.activeGM?.isSelf) return;
  for (const c of combat.combatants) {
    const a = c.actor;
    if (!a) continue;
    const temp = a.items.filter(i => i.getFlag(SYSTEM_ID, "tempMove")?.until === "combat").map(i => i.id);
    if (temp.length) await a.deleteEmbeddedDocuments("Item", temp);
    for (const k of ["statSwap", "imprisoned", "destinyBondUsed", "ionDeluge", "heldDisabled"]) if (a.getFlag(SYSTEM_ID, k) !== undefined) await a.unsetFlag(SYSTEM_ID, k);
    if (a.getFlag(SYSTEM_ID, "transform")) {
      await a.unsetFlag(SYSTEM_ID, "transform");
      await a.unsetFlag(SYSTEM_ID, "typeOverride");
      await a.unsetFlag(SYSTEM_ID, "abilityOverride");
    }
  }
}

/** Nova rodada: iniciativas mudadas (After You, Quash) voltam; efeitos de 1 rodada acabam. */
async function onUpdateCombat(combat, changed) {
  if (!game.users.activeGM?.isSelf || !("round" in changed) || !utilityEnabled()) return;
  const back = combat.getFlag(SYSTEM_ID, "initRestore") ?? {};
  const updates = [];
  const keep = {};
  for (const [id, v] of Object.entries(back)) {
    if (v.nextRound && v.round >= combat.round) { keep[id] = v; continue; }
    if (v.nextRound && !v.applied) { updates.push({ _id: id, initiative: v.initiative }); keep[id] = { ...v, applied: true, round: combat.round }; continue; }
    updates.push({ _id: id, initiative: v.restore });
  }
  if (updates.length) await combat.updateEmbeddedDocuments("Combatant", updates);
  await combat.setFlag(SYSTEM_ID, "initRestore", keep);
  for (const c of combat.combatants) {
    const a = c.actor;
    if (!a) continue;
    // Redirecionamento, Magic Coat e Powder valem até o início do próximo turno de quem usou: aqui, até a próxima rodada.
    for (const k of ["redirect", "magicCoat", "powder"]) {
      const f = a.getFlag(SYSTEM_ID, k);
      if (f && (f.until ?? f.round ?? 0) < combat.round - 0) await a.unsetFlag(SYSTEM_ID, k);
    }
    const hold = a.getFlag(SYSTEM_ID, "holdHands");
    if (hold) await a.unsetFlag(SYSTEM_ID, "holdHands");
  }
}

/** Card do Instruct: o dono do alvo repete o Move (sem ação). */
function onRenderMessage(message, html) {
  const el = html instanceof HTMLElement ? html : html?.[0];
  el?.querySelectorAll?.("[data-pmp-repeat]").forEach(btn => btn.addEventListener("click", async ev => {
    ev.preventDefault();
    const item = await fromUuid(btn.dataset.pmpRepeat);
    if (!item?.isOwner) return ui.notifications.warn(T("PMP.Util.notOwner"));
    const { useMove } = await import("../documents/move-workflow.mjs");
    return useMove(item, { kinds: [] });
  }));
}

export function registerUtilityMoves() {
  registerGMHandler("utilityInitiative", async ({ combatantId, initiative, restore, nextRound }) => {
    const combat = game.combat;
    if (!combat) return;
    const back = { ...(combat.getFlag(SYSTEM_ID, "initRestore") ?? {}) };
    back[combatantId] = { restore, initiative, nextRound, round: combat.round };
    await combat.setFlag(SYSTEM_ID, "initRestore", back);
    if (!nextRound) await combat.combatants.get(combatantId)?.update({ initiative });
  });
  registerGMHandler("utilitySwapInit", async ({ a, b }) => {
    const combat = game.combat, ca = combat?.combatants.get(a), cb = combat?.combatants.get(b);
    if (!ca || !cb) return;
    await combat.updateEmbeddedDocuments("Combatant", [{ _id: a, initiative: cb.initiative }, { _id: b, initiative: ca.initiative }]);
  });
  registerGMHandler("utilityCombatFlag", async ({ key, value }) => game.combat?.setFlag(SYSTEM_ID, key, value));
  registerGMHandler("utilitySwapHeld", async ({ a, b, aItem, bItem }) => {
    const A = await fromUuid(a), B = await fromUuid(b);
    if (!A || !B) return;
    const ia = aItem && A.items.get(aItem), ib = bItem && B.items.get(bItem);
    const da = ia?.toObject(), db = ib?.toObject();
    if (ia) await ia.delete();
    if (ib) await ib.delete();
    if (da) { delete da._id; await B.createEmbeddedDocuments("Item", [da]); }
    if (db) { delete db._id; await A.createEmbeddedDocuments("Item", [db]); }
  });
  Hooks.on("preUpdateActor", (actor, changed, options) => {
    if (foundry.utils.hasProperty(changed, "system.attributes.hp.value")) options.pmpHpBefore = actor.system.attributes?.hp?.value;
  });
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("deleteCombat", onDeleteCombat);
  Hooks.on("updateCombat", onUpdateCombat);
  Hooks.on("renderChatMessageHTML", onRenderMessage);
}

/** Mud Sport / Water Sport: dano de Elétrico / Fogo pela metade (5 rodadas). */
export function sportsFactor(moveType) {
  if (!utilityEnabled() || !game.combat?.started) return 1;
  const s = game.combat.getFlag(SYSTEM_ID, "sports") ?? {};
  const r = game.combat.round;
  if (moveType === "electric" && (s.mudSport ?? -1) >= r) return 0.5;
  if (moveType === "fire" && (s.waterSport ?? -1) >= r) return 0.5;
  return 1;
}
