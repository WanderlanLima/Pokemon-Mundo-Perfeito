/**
 * Ligação das Habilidades de Classe do Treinador com os Pokémon (rules/trainer-classes.mjs).
 * Configuração "autoClassEffects" desliga tudo.
 */
import { SYSTEM_ID } from "../config.mjs";
import { classEffects, buffOptions, TEMP_HP_FEATURES } from "../rules/trainer-classes.mjs";
import { runUseHandler } from "./class-actions.mjs";
import { combatMark } from "./trainer-window.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const enabled = () => game.settings.get(SYSTEM_ID, "autoClassEffects");
const TEAM_TEMP_HP_MAX = 6;

/** Identificadores das Habilidades (de Classe) que o Treinador possui. */
export function featureIds(trainer) {
  return new Set((trainer?.items ?? []).filter(i => i.type === "feature").map(i => i.system.identifier).filter(Boolean));
}

/** Efeitos passivos do Treinador (zerados se a automação estiver desligada ou sem Treinador). */
export function effectsFor(trainer) {
  if (!trainer || !enabled()) return classEffects([]);
  const a = trainer.system.abilities ?? {};
  return classEffects(featureIds(trainer), {
    wisMod: a.wis?.mod ?? 0, chaMod: a.cha?.mod ?? 0, level: trainer.system.details?.level ?? 1
  });
}

/** Efeito temporário ativo do Treinador (Mentor, Espírito, Melhores Amigos, Somos Uma Equipe). */
export function teamBuff(trainer) {
  if (!trainer || !enabled()) return null;
  return trainer.getFlag?.(SYSTEM_ID, "teamBuff") ?? null;
}

/** Efeitos que valem para um Pokémon: passivos + temporário do seu Treinador. */
export function pokemonEffects(pokemon) {
  const trainer = pokemon?.system?.trainerActor ?? null;
  const fx = effectsFor(trainer);
  const buff = teamBuff(trainer) ?? {};
  return {
    ...fx,
    attack: fx.attack + (Number(buff.attack) || 0),
    damage: fx.damage + (Number(buff.damage) || 0),
    ac: Number(buff.ac) || 0,
    advantage: !!buff.advantage,
    saveDisadvantage: !!buff.saveDisadvantage,
    buff: buff.label ? buff : null
  };
}

/* -------------------------------------------- */
/*  Uso das Habilidades                         */
/* -------------------------------------------- */

/**
 * Chamado ao usar uma Habilidade (PMPItem#use). Ativa o efeito temporário, ajusta a fórmula
 * do Pokéchef e aplica PV temporários aos alvos. Devolve { formula } para a rolagem, ou null.
 */
export async function onFeatureUse(item) {
  const actor = item.actor;
  const id = item.system.identifier;
  if (!actor || !enabled() || item.type !== "feature") return null;
  const a = actor.system.abilities ?? {};

  const handled = await runUseHandler(item);
  if (handled) return handled;
  const options = buffOptions(id, { wisMod: a.wis?.mod ?? 0, chaMod: a.cha?.mod ?? 0 });
  if (options) {
    const pick = options.length === 1 ? options[0] : await chooseBuff(item, options);
    if (!pick) return { cancelled: true };
    await setTeamBuff(actor, { ...pick, label: `${item.name}: ${buffLabel(pick)}`, source: item.id });
    return null;
  }
  if (TEMP_HP_FEATURES.includes(id)) {
    const formula = id === "pokechef" ? effectsFor(actor).treatFormula : item.system.formula;
    // Tutor Mestre: a Guloseima também dá Inspiração e 1d6 para uma perícia ou resistência.
    const treatBonus = id === "pokechef" && !!actor.items.find(i => i.type === "feature" && i.system.identifier === "tutor-mestre");
    return formula ? { formula, tempHP: true, treatBonus } : null;
  }
  return null;
}

function buffLabel(opt) {
  const parts = [];
  if (opt.attack) parts.push(T("PMP.ClassFx.attackBonus", { value: opt.attack }));
  if (opt.damage) parts.push(T("PMP.ClassFx.damageBonus", { value: opt.damage }));
  if (opt.ac) parts.push(T("PMP.ClassFx.acBonus", { value: opt.ac }));
  if (opt.advantage) parts.push(T("PMP.ClassFx.advantage"));
  if (opt.saveDisadvantage) parts.push(T("PMP.ClassFx.saveDisadvantage"));
  return parts.join(", ");
}

async function chooseBuff(item, options) {
  const radios = options.map((o, i) => `<label class="pmp-choice"><input type="radio" name="opt" value="${i}" ${i ? "" : "checked"}> ${buffLabel(o)}</label>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="pmp-wizard"><p>${T("PMP.ClassFx.chooseBuff")}</p>${radios}</div>`,
    rejectClose: false,
    ok: { label: T("PMP.Grants.confirm"), callback: (ev, b) => options[Number(b.form.querySelector("input[name=opt]:checked")?.value ?? 0)] }
  });
}

/** Grava o efeito temporário no Treinador (dura até o início do próximo turno dele). */
export async function setTeamBuff(trainer, buff) {
  const combat = game.combat;
  // Dura até o início do próximo turno: a mesma contagem de iniciativa na rodada seguinte (p. 47).
  await trainer.setFlag(SYSTEM_ID, "teamBuff", { ...buff, ...combatMark(combat) });
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }),
    content: `<div class="pmp-chat-card"><p>${T("PMP.ClassFx.buffOn", { name: esc(trainer.name), effect: esc(buff.label) })}</p></div>`
  });
  rerenderTeam(trainer);
}

export async function clearTeamBuff(trainer) {
  if (!trainer?.getFlag(SYSTEM_ID, "teamBuff")) return;
  await trainer.unsetFlag(SYSTEM_ID, "teamBuff");
  rerenderTeam(trainer);
}

/** Fichas abertas dos Pokémon do Treinador mostram a CA nova. */
function rerenderTeam(trainer) {
  for (const a of game.actors ?? []) {
    if (a.type === "pokemon" && a.system.details.trainer === trainer.id && a.sheet?.rendered) a.sheet.render();
  }
}

/** PV temporários nos alvos (não acumulam: fica o maior). treatBonus: Inspiração + 1d6 (Tutor Mestre). */
export async function applyTempHP(actors, amount, { treatBonus = false } = {}) {
  const done = [];
  for (const t of actors) {
    if (!t?.isOwner && !game.user.isGM) continue;
    const temp = t.system.attributes?.hp?.temp ?? 0;
    const update = {};
    if (amount > temp) update["system.attributes.hp.temp"] = amount;
    if (treatBonus && t.type === "pokemon") {
      update[`flags.${SYSTEM_ID}.inspiration`] = true;
      update[`flags.${SYSTEM_ID}.bonusDie`] = "1d6";
    }
    if (!foundry.utils.isEmpty(update)) await t.update(update);
    done.push(t.name);
  }
  return done;
}

/** Enfermeiro: no descanso longo/Centro Pokémon, até 6 Pokémon da equipe recebem PV temporários = nível. */
export async function nurseTempHP(trainer) {
  const amount = effectsFor(trainer).teamTempHP;
  if (!amount) return;
  const team = (game.actors ?? []).filter(a => a.type === "pokemon" && a.system.details.trainer === trainer.id
    && a.system.details.location === "team").slice(0, TEAM_TEMP_HP_MAX);
  const names = await applyTempHP(team, amount);
  if (names.length) await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }),
    content: `<div class="pmp-chat-card"><p>${T("PMP.ClassFx.nurse", { amount, names: esc(names.join(", ")) })}</p></div>`
  });
}
