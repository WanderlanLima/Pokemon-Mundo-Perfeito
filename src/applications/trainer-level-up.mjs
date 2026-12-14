/**
 * Assistente de subir de nível do Treinador (Livro de Regras, "Progressão de Níveis do Treinador").
 * Um nível por vez: mostra os ganhos, pede as escolhas do nível e aplica tudo de uma vez.
 * - Incremento no Valor de Atributo (4, 8, 12, 16, 19): +2 em um, +1 em dois, ou um Talento.
 * - Classe de Treinador (2) e nova Especialização (7, 18): escolhidas do compêndio.
 * - Determinação do Treinador (13): proficiência em um teste de resistência.
 * - Foco de Treinador (14): especialista em uma perícia proficiente.
 * As Habilidades de Classe e gerais entram sozinhas ao mudar o nível (helpers/trainer-items).
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  trainerProgression, trainerMaxHP, ASI_LEVELS, SPECIALIZATION_LEVELS, CLASS_LEVEL, ASI_CAP, applyASI, TRAINER_MAX_LEVEL
} from "../rules/trainer.mjs";
import { addTrainerItems, pickCompendiumItem } from "../helpers/trainer-items.mjs";
import { levelProgress } from "../helpers/trainer-progress.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const { DialogV2 } = foundry.applications.api;

const DETERMINATION_LEVEL = 13;
const FOCUS_LEVEL = 14;

/**
 * Sobe o Treinador de nível. Sem `to`, sobe um nível (ou até o nível sugerido pela
 * progressão escolhida, se for maior e o usuário aceitar).
 */
export async function levelUpTrainer(actor, { to = null } = {}) {
  if (!actor || !["trainer", "npc"].includes(actor.type) || !actor.isOwner) return null;
  const from = actor.system.details.level;
  if (from >= TRAINER_MAX_LEVEL) {
    ui.notifications.info(T("PMP.LevelUp.max", { name: actor.name }));
    return null;
  }
  let target = to ?? from + 1;
  const progress = levelProgress(actor);
  if (to === null && progress?.suggested > from + 1) target = progress.suggested;
  target = Math.min(target, TRAINER_MAX_LEVEL);

  for (let level = from + 1; level <= target; level++) {
    const ok = await levelUpOnce(actor, level, { step: level - from, steps: target - from });
    if (!ok) break;
  }
  return actor;
}

/** Monta, pergunta e aplica um único nível. Devolve false se o usuário cancelou. */
async function levelUpOnce(actor, level, { step = 1, steps = 1 } = {}) {
  const sys = actor.system;
  const before = trainerProgression(level - 1);
  const after = trainerProgression(level);
  const autoHP = game.settings.get(SYSTEM_ID, "autoTrainerHP");
  const hpGain = autoHP ? trainerMaxHP(level, sys.abilities.con.total) - trainerMaxHP(level - 1, sys.abilities.con.total) : null;

  const gains = [];
  if (after.prof > before.prof) gains.push(T("PMP.LevelUp.gain.prof", { value: after.prof }));
  if (hpGain !== null) gains.push(T("PMP.LevelUp.gain.hp", { value: hpGain }));
  if (after.slots > before.slots) gains.push(T("PMP.LevelUp.gain.slots", { value: after.slots }));
  if (after.maxSR > before.maxSR) gains.push(T("PMP.LevelUp.gain.sr", { value: after.maxSR }));
  for (const f of after.features) {
    if (["pokeslot", "controlUpgrade"].includes(f)) continue;
    gains.push(T(CONFIG.PMP.trainerFeatures[f]));
  }
  const classItem = actor.items.find(i => i.type === "trainerClass");
  const classFeatures = (classItem?.flags?.[SYSTEM_ID]?.features ?? []).filter(f => f.level === level);
  for (const f of classFeatures) gains.push(`${esc(classItem.name)}: ${esc(f.name)}`);

  const isASI = ASI_LEVELS.includes(level);
  const needsClass = level === CLASS_LEVEL && !classItem;
  const isSpec = SPECIALIZATION_LEVELS.includes(level);
  const isDetermination = level === DETERMINATION_LEVEL;
  const isFocus = level === FOCUS_LEVEL;

  const abilityLabel = k => T(CONFIG.PMP.abilities[k].label);
  const abilityOptions = Object.entries(sys.abilities)
    .map(([k, a]) => `<option value="${k}" ${a.total >= ASI_CAP ? "disabled" : ""}>${abilityLabel(k)} (${a.total})</option>`).join("");
  const saveOptions = Object.entries(sys.abilities).filter(([, a]) => !a.proficient)
    .map(([k]) => `<option value="${k}">${abilityLabel(k)}</option>`).join("");
  const focusOptions = Object.entries(sys.skills).filter(([, s]) => s.effective === 1)
    .map(([k]) => [k, T(CONFIG.PMP.skills[k].label)]).sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang))
    .map(([k, label]) => `<option value="${k}">${label}</option>`).join("");

  const sections = [];
  if (isASI) sections.push(`<fieldset><legend>${T("PMP.LevelUp.asi")}</legend>
    <div class="form-group"><label><input type="radio" name="asiMode" value="double" checked> ${T("PMP.LevelUp.asiDouble")}</label></div>
    <div class="form-group"><label><input type="radio" name="asiMode" value="split"> ${T("PMP.LevelUp.asiSplit")}</label></div>
    <div class="form-group"><label><input type="radio" name="asiMode" value="feat"> ${T("PMP.LevelUp.asiFeat")}</label></div>
    <div class="form-group"><label>${T("PMP.LevelUp.asiFirst")}</label><select name="asiFirst">${abilityOptions}</select></div>
    <div class="form-group"><label>${T("PMP.LevelUp.asiSecond")}</label><select name="asiSecond"><option value="">—</option>${abilityOptions}</select></div>
    <p class="hint">${T("PMP.LevelUp.asiHint")}</p></fieldset>`);
  if (isDetermination) sections.push(`<fieldset><legend>${T("PMP.Trainer.Feature.trainerDetermination")}</legend>
    ${saveOptions
      ? `<div class="form-group"><label>${T("PMP.LevelUp.saveProficiency")}</label><select name="save">${saveOptions}</select></div>`
      : `<p class="hint">${T("PMP.LevelUp.noSaveLeft")}</p>`}</fieldset>`);
  if (isFocus) sections.push(`<fieldset><legend>${T("PMP.Trainer.Feature.trainerFocus")}</legend>
    ${focusOptions
      ? `<div class="form-group"><label>${T("PMP.LevelUp.expertise")}</label><select name="focus">${focusOptions}</select></div>`
      : `<p class="hint">${T("PMP.LevelUp.noSkillLeft")}</p>`}</fieldset>`);
  const next = [];
  if (needsClass) next.push(T("PMP.LevelUp.nextClass"));
  if (isSpec) next.push(T("PMP.LevelUp.nextSpec"));
  if (next.length) sections.push(`<p class="hint"><i class="fa-solid fa-circle-info"></i> ${next.join(" ")}</p>`);

  const counter = steps > 1 ? ` (${step}/${steps})` : "";
  const content = `<div class="pmp-wizard pmp-level-up">
    <h3>${T("PMP.LevelUp.heading", { name: esc(actor.name), level })}${counter}</h3>
    <ul class="pmp-level-gains">${gains.map(g => `<li>${g}</li>`).join("")}</ul>
    ${sections.join("")}
  </div>`;

  let choice = null;
  while (true) {
    choice = await DialogV2.prompt({
      window: { title: T("PMP.LevelUp.title") },
      position: { width: 460 },
      content,
      rejectClose: false,
      ok: {
        label: T("PMP.LevelUp.confirm"), icon: "fa-solid fa-arrow-up",
        callback: (event, button) => {
          const f = button.form.elements;
          return {
            asiMode: f.asiMode?.value, asiFirst: f.asiFirst?.value, asiSecond: f.asiSecond?.value,
            save: f.save?.value, focus: f.focus?.value
          };
        }
      }
    });
    if (!choice) return false;
    if (!isASI) break;
    const scores = Object.fromEntries(Object.entries(sys.abilities).map(([k, a]) => [k, a.total]));
    const asi = applyASI(scores, { mode: choice.asiMode, first: choice.asiFirst, second: choice.asiSecond });
    if (!asi.error) { choice.asi = asi.changes; break; }
    ui.notifications.warn(T(`PMP.LevelUp.asiError.${asi.error}`, { ability: asi.ability ? abilityLabel(asi.ability) : "" }));
  }

  // Escolhas do compêndio (com a descrição ao lado).
  const toAdd = [];
  const pick = async type => {
    const uuid = await pickCompendiumItem(type, actor);
    if (!uuid || uuid === "blank") return;
    const doc = await fromUuid(uuid);
    if (doc) toAdd.push(doc);
  };
  if (isASI && choice.asiMode === "feat") await pick("feat");
  if (needsClass) await pick("trainerClass");
  if (isSpec) await pick("specialization");

  // Aplicar.
  const update = { "system.details.level": level };
  for (const [k, v] of Object.entries(choice.asi ?? {})) update[`system.abilities.${k}.value`] = sys.abilities[k].value + v;
  if (isDetermination && choice.save) update[`system.abilities.${choice.save}.proficient`] = true;
  if (isFocus && choice.focus) update[`system.skills.${choice.focus}.value`] = 2;
  const { max: maxBefore, value: valueBefore } = sys.attributes.hp;
  await actor.update(update);
  if (autoHP) {
    const gain = actor.system.attributes.hp.max - maxBefore;
    if (gain > 0) await actor.update({ "system.attributes.hp.value": valueBefore + gain });
  }
  const added = toAdd.length ? await addTrainerItems(actor, toAdd) : [];

  // Resumo no chat.
  const done = [...gains];
  for (const [k, v] of Object.entries(choice.asi ?? {})) done.push(`${abilityLabel(k)} +${v}`);
  if (isDetermination && choice.save) done.push(T("PMP.LevelUp.doneSave", { ability: abilityLabel(choice.save) }));
  if (isFocus && choice.focus) done.push(T("PMP.LevelUp.doneFocus", { skill: T(CONFIG.PMP.skills[choice.focus].label) }));
  for (const item of added) done.push(`${T(CONFIG.Item.typeLabels[item.type])}: @UUID[${item.uuid}]{${esc(item.name)}}`);
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card"><header class="pmp-card-header"><img src="${actor.img}" alt=""><div><h3>${esc(actor.name)}</h3>
      <span class="pmp-card-subtitle">${T("PMP.LevelUp.reached", { level })}</span></div></header>
      <div class="pmp-card-description"><ul>${done.map(d => `<li>${d}</li>`).join("")}</ul></div></div>`
  });
  return true;
}
