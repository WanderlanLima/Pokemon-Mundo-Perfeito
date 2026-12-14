/**
 * Formas de batalha e tipos que mudam pelas Passivas, no Foundry (regras em rules/forms.mjs).
 * Estado em flags do ator: form, formRest (Schooling/Shields Down esperam descanso), typeOverride (Protean,
 * Color Change), proteanUsed, hangry (Hunger Switch). A ficha lê as flags no cálculo (data/actor/pokemon.mjs).
 */
import { SYSTEM_ID } from "../config.mjs";
import { abilityKeys, abilityChat, abilitiesEnabled, abilityName } from "./abilities.mjs";
import { storedWeather } from "./battlefield.mjs";
import {
  FORM_ABILITY, formAfterHP, schoolingStarts, iceFaceBlocks, proteanType, colorChangeType, stanceForMove, formAfterCombat
} from "../rules/forms.mjs";
import { effectiveMoveType, weatherGroup } from "../rules/abilities.mjs";
import { moveReminders, truantLoafs } from "../rules/reminders.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const isGM = () => !!game.users.activeGM?.isSelf;
const flag = (a, k) => a?.getFlag(SYSTEM_ID, k);
const types = a => [a.system.types.primary, a.system.types.secondary].filter(Boolean);
const typeLabel = t => T(CONFIG.PMP.types[t]?.label ?? t);

export function formsEnabled() {
  try { return game.settings.get(SYSTEM_ID, "autoForms") && abilitiesEnabled(); } catch { return false; }
}

const pokemon = a => a?.type === "pokemon" && a.isOwner;

/** Muda a forma (e a marca de descanso) e avisa no chat. */
export async function setForm(actor, form, { rest } = {}) {
  const cur = flag(actor, "form") ?? null;
  const upd = {};
  if (form !== cur) upd[`flags.${SYSTEM_ID}.${form ? "form" : "-=form"}`] = form ?? null;
  if (rest !== undefined && rest !== !!flag(actor, "formRest")) upd[`flags.${SYSTEM_ID}.formRest`] = rest;
  if (!Object.keys(upd).length) return false;
  await actor.update(upd);
  if (form !== cur) {
    const key = FORM_ABILITY[form ?? cur];
    await abilityChat(actor, key, form ? `PMP.Forms.ability.enter.${form}` : `PMP.Forms.ability.leave.${cur}`);
  }
  return true;
}

/** Troca de tipo (Protean, Libero, Color Change) até sair do combate. */
async function setTypes(actor, list, key) {
  await actor.update({ [`flags.${SYSTEM_ID}.typeOverride`]: list, ...(key === "protean" || key === "libero" ? { [`flags.${SYSTEM_ID}.proteanUsed`]: true } : {}) });
  await abilityChat(actor, key, "PMP.Forms.ability.typeChange", { type: list.map(typeLabel).join("/") });
}

/** PV mudaram: Zen Mode, Shields Down, Schooling. */
export async function formsAfterHP(actor) {
  if (!formsEnabled() || !pokemon(actor)) return;
  const keys = abilityKeys(actor);
  if (!keys.has("zen-mode") && !keys.has("shields-down") && !keys.has("schooling")) return;
  const hp = actor.system.attributes.hp;
  const res = formAfterHP(keys, { form: flag(actor, "form") ?? null, hp: hp.value, max: hp.max, needsRest: !!flag(actor, "formRest") });
  if (res.changed) await setForm(actor, res.form, { rest: res.needsRest });
}

/** Início do turno: Schooling (ação livre, o jogador pode desfazer). */
export async function formsStartOfTurn(actor) {
  if (!formsEnabled() || !pokemon(actor)) return;
  const keys = abilityKeys(actor);
  const hp = actor.system.attributes.hp;
  // Truant: conta os turnos desde a entrada; nos pares, não pode usar Moves.
  if (keys.has("truant") && game.combat?.started) {
    const t = flag(actor, "truant");
    const turn = (t?.combat === game.combat.id ? t.turn : 0) + 1;
    await actor.setFlag(SYSTEM_ID, "truant", { combat: game.combat.id, turn });
    if (truantLoafs(turn)) await abilityChat(actor, "truant", "PMP.Reminder.truant");
  }
  if (schoolingStarts(keys, { form: flag(actor, "form") ?? null, hp: hp.value, max: hp.max, level: actor.system.details.level, needsRest: !!flag(actor, "formRest") })) {
    await setForm(actor, "school");
  }
}

/** Fim do turno: Hunger Switch alterna; Power Construct (lembrete). */
export async function formsEndOfTurn(actor) {
  if (!formsEnabled() || !pokemon(actor) || actor.system.attributes.hp.value <= 0) return;
  const keys = abilityKeys(actor);
  if (keys.has("hunger-switch")) {
    const hangry = !flag(actor, "hangry");
    await actor.setFlag(SYSTEM_ID, "hangry", hangry);
    await abilityChat(actor, "hunger-switch", hangry ? "PMP.Forms.ability.hangry" : "PMP.Forms.ability.fullBelly");
  }
  const hp = actor.system.attributes.hp;
  if (keys.has("power-construct") && hp.value < hp.max / 2 && !actor.system.species.identifier.includes("completa")) {
    await abilityChat(actor, "power-construct", "PMP.Reminder.power-construct");
  }
}

/**
 * Dano de Move recebido: Ice Face bloqueia o primeiro golpe corpo a corpo (retorna true = sem dano).
 * @param {Set<string>} keys  Passivas efetivas do defensor (Mold Breaker já descontado)
 */
export async function iceFaceOnHit(actor, keys, { melee = false, fromMove = false } = {}) {
  if (!formsEnabled() || !iceFaceBlocks(keys, { form: flag(actor, "form") ?? null, melee, fromMove })) return false;
  await setForm(actor, "noice");
  return true;
}

/** Depois de tomar dano de Move: Color Change. */
export async function colorChangeOnHit(actor, { moveType } = {}) {
  if (!formsEnabled() || !pokemon(actor) || actor.system.attributes.hp.value <= 0) return;
  const t = colorChangeType(abilityKeys(actor), { moveType, current: actor.system.typeList });
  if (t) await setTypes(actor, [t], "color-change");
}

/** Antes de usar o Move: Stance Change, Protean/Libero. */
export async function formsBeforeMove(actor, item, override = null) {
  if (!formsEnabled() || !pokemon(actor)) return;
  const keys = abilityKeys(actor);
  const sys = item.system;
  const damaging = override ? !!override.dice : sys.hasDamage && !sys.damage.healing;
  if (keys.has("stance-change")) {
    const cur = flag(actor, "form") ?? null;
    const next = stanceForMove(keys, { identifier: sys.identifier, damaging, form: cur });
    if (next !== cur) await setForm(actor, next);
  }
  if (keys.has("protean") || keys.has("libero")) {
    const moveType = effectiveMoveType(keys, { moveType: sys.moveType, moveName: item.name, damaging, hangry: !!flag(actor, "hangry") }).type;
    const t = proteanType(keys, { moveType, current: actor.system.typeList, used: !!flag(actor, "proteanUsed") });
    if (t && item.name !== "Struggle") await setTypes(actor, [t], keys.has("protean") ? "protean" : "libero");
  }
}

/** Lembretes no card do Move (Prankster, Gale Wings, Triage, Gulp Missile, Truant…). */
export function moveReminderText(actor, item) {
  if (!formsEnabled() || actor?.type !== "pokemon") return "";
  const sys = item.system;
  const hp = actor.system.attributes.hp;
  const list = moveReminders(abilityKeys(actor), {
    identifier: sys.identifier, moveType: sys.moveType, status: !sys.hasDamage, healing: !!sys.damage?.healing, fullHP: hp.value >= hp.max
  });
  return list.map(k => `${abilityName(actor, k)}: ${T(`PMP.Reminder.${k}`)}`).join(" · ");
}

/** Voltou para a Pokébola: Zero to Hero; Stance Change volta a Escudo. */
export async function formsOnRecall(actor) {
  if (!formsEnabled() || !pokemon(actor)) return;
  const keys = abilityKeys(actor, { ignoreGas: true });
  if (keys.has("zero-to-hero") && game.combat?.started && actor.system.attributes.hp.value > 0 && flag(actor, "form") !== "hero") {
    await setForm(actor, "hero");
  }
  if (keys.has("stance-change") && flag(actor, "form") === "blade") await setForm(actor, "shield");
}

/** Fim do combate: desfaz Ice Face, Zero to Hero, Zen Mode e as trocas de tipo. */
export async function formsOnCombatEnd(actor) {
  if (actor?.type !== "pokemon" || !actor.isOwner) return;
  const cur = flag(actor, "form") ?? null;
  const next = formAfterCombat(cur);
  if (next !== cur && formsEnabled()) await setForm(actor, next);
  for (const k of ["typeOverride", "proteanUsed", "hangry"]) if (flag(actor, k) !== undefined) await actor.unsetFlag(SYSTEM_ID, k);
}

/** Descanso (curto ou longo): Shields Down volta a Meteoro; Schooling pode de novo. */
export async function formsOnRest(actor) {
  if (actor?.type !== "pokemon" || !actor.isOwner) return;
  const cur = flag(actor, "form") ?? null;
  if (cur === "core" || cur === "school") await setForm(actor, null, { rest: false });
  else if (flag(actor, "formRest")) await actor.unsetFlag(SYSTEM_ID, "formRest");
}

/** Começou granizo/neve: Noice Face volta a Ice Face. */
async function iceFaceOnSnow() {
  const seen = new Set();
  for (const c of game.combat?.combatants ?? []) {
    const a = c.actor;
    if (!a || seen.has(a.uuid)) continue;
    seen.add(a.uuid);
    if (flag(a, "form") === "noice" && abilityKeys(a).has("ice-face") && a.system.attributes.hp.value > 0) await setForm(a, null);
  }
}

let lastWeather = null;

export function registerForms() {
  Hooks.once("ready", () => { try { lastWeather = weatherGroup(storedWeather()); } catch { lastWeather = ""; } });
  // PV mudaram (dano, cura, edição na ficha).
  Hooks.on("updateActor", (actor, changed) => {
    if (!isGM() || actor.type !== "pokemon") return;
    if (foundry.utils.hasProperty(changed, "system.attributes.hp.value")) formsAfterHP(actor);
  });
  Hooks.on("updateSetting", setting => {
    if (setting.key !== `${SYSTEM_ID}.battleFieldState` || !isGM() || !formsEnabled()) return;
    const now = weatherGroup(storedWeather());
    if (now === "snow" && lastWeather !== "snow") iceFaceOnSnow();
    lastWeather = now;
  });
}
