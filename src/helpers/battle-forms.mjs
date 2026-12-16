/**
 * Formas de batalha: Mega Evolução, Dynamax/Gigantamax e Terastalização.
 * - Mega: Active Effect com os bônus da Mega (atributos, CA, tipos), troca a habilidade passiva; dura a batalha.
 * - Dynamax: 3 turnos; PV conforme a opção configurada; ao terminar, PV atuais voltam proporcionalmente.
 * - Tera: 1 vez por descanso longo; defensivamente vale só o Tera Tipo; STAB também no Tera Tipo.
 */
import { SYSTEM_ID } from "../config.mjs";
import { dynamaxMultiplier } from "../data/actor/pokemon.mjs";
import { findCompendiumItem } from "../applications/wizards.mjs";
import { pendingMegaAbility } from "../rules/forms.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const MODES = () => CONST.ACTIVE_EFFECT_MODES;

async function announce(actor, key, data = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-form-card"><header class="pmp-card-header"><img src="${actor.img}" alt=""><div><h3>${T(key, { name: actor.name, ...data })}</h3></div></header></div>`
  });
}

/* ---------------------------------------------------------------- Mega */

/** Megas disponíveis para a espécie do Pokémon (compêndio "megas"). */
export async function megaOptions(actor) {
  const pack = game.packs.get(`${SYSTEM_ID}.megas`);
  if (!pack) return [];
  const docs = await pack.getDocuments();
  const base = actor.system.species.name?.toLowerCase();
  return docs.filter(d => d.getFlag(SYSTEM_ID, "mega")?.base?.toLowerCase() === base
    || d.name.toLowerCase().includes(base ?? "\u0000"));
}

export async function megaEvolve(actor) {
  if (actor.type !== "pokemon") return;
  if (actor.system.battle.mega) return revertMega(actor);
  const options = await megaOptions(actor);
  if (!options.length) return ui.notifications.warn(T("PMP.Forms.noMega", { name: actor.name }));
  let mega = options[0];
  if (options.length > 1) {
    const html = options.map(o => `<option value="${o.id}">${o.name} (${o.getFlag(SYSTEM_ID, "mega")?.stone ?? ""})</option>`).join("");
    const id = await foundry.applications.api.DialogV2.prompt({
      window: { title: T("PMP.Forms.megaTitle") }, rejectClose: false,
      content: `<div class="form-group"><label>${T("PMP.Forms.chooseMega")}</label><select name="mega">${html}</select></div>`,
      ok: { label: T("PMP.Forms.mega"), callback: (ev, b) => b.form.elements.mega.value }
    });
    if (!id) return;
    mega = options.find(o => o.id === id);
  }
  const info = mega.getFlag(SYSTEM_ID, "mega") ?? {};
  const stone = info.stone ?? "";
  const holds = actor.items.some(i => i.name.toLowerCase() === stone.toLowerCase()) || actor.system.details.heldItem.toLowerCase() === stone.toLowerCase();
  if (stone && !holds) ui.notifications.warn(T("PMP.Forms.noStone", { name: actor.name, stone }));

  const d = info.delta ?? {};
  const changes = [];
  for (const [k, v] of Object.entries(d.abilities ?? {})) changes.push({ key: `system.abilities.${k}.value`, mode: MODES().ADD, value: String(v) });
  if (d.ac) changes.push({ key: "system.attributes.ac.bonus", mode: MODES().ADD, value: String(d.ac) });
  if (Array.isArray(d.types) && d.types.length) {
    changes.push({ key: "system.types.primary", mode: MODES().OVERRIDE, value: d.types[0] });
    changes.push({ key: "system.types.secondary", mode: MODES().OVERRIDE, value: d.types[1] ?? "" });
  }
  // Atributo à escolha do jogador ("+6 na Força ou na Destreza").
  if (d.abilityChoice?.options?.length) {
    const opts = d.abilityChoice.options;
    const html = opts.map(k => `<option value="${k}">${T(CONFIG.PMP.abilities[k]?.label ?? k)}</option>`).join("");
    const key = await foundry.applications.api.DialogV2.prompt({
      window: { title: mega.name }, rejectClose: false,
      content: `<div class="form-group"><label>${T("PMP.Forms.chooseAbility", { value: d.abilityChoice.value })}</label><select name="ability">${html}</select></div>`,
      ok: { label: T("PMP.Forms.mega"), callback: (ev, b) => b.form.elements.ability.value }
    });
    if (!key) return;
    changes.push({ key: `system.abilities.${key}.value`, mode: MODES().ADD, value: String(d.abilityChoice.value) });
  }
  for (const c of megaMovementChanges(actor.system.attributes.movement, d)) changes.push({ ...c, mode: MODES().OVERRIDE });
  if (d.size) changes.push({ key: "system.attributes.size", mode: MODES().OVERRIDE, value: d.size });
  // Passiva "ainda a ser lançada" no livro: o Mestre escolhe uma do compêndio (ou mantém a atual).
  const stoneKey = String(stone).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const suggest = pendingMegaAbility(stoneKey, d);
  let pickedAbility = null;
  if (suggest) {
    pickedAbility = await pickPendingMegaAbility(actor, mega, stoneKey, suggest);
    if (pickedAbility === undefined) return;
  }
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: mega.name, img: mega.img, changes, origin: mega.uuid,
    flags: { [SYSTEM_ID]: { form: "mega", previousImg: actor.img, previousToken: actor.prototypeToken.texture.src } }
  }]);
  // Habilidade passiva da Mega (desativa as outras enquanto durar).
  if (d.ability || pickedAbility) {
    const ability = pickedAbility ?? await findCompendiumItem("abilities", d.ability);
    if (ability) {
      const data = ability.toObject();
      foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.megaAbility`, true);
      await actor.createEmbeddedDocuments("Item", [data]);
    }
  }
  const art = mega.system.art || null;
  await actor.update({ "system.battle.mega": true, ...(art ? { img: art } : {}) });
  if (art) for (const t of actor.getActiveTokens()) await t.document.update({ "texture.src": art });
  await announce(actor, "PMP.Forms.megaDone", { mega: mega.name });
}

/**
 * Escolha da Passiva de uma Mega que o livro ainda não lançou. Sugestões dos jogos no topo, "manter a
 * atual" e todas as Passivas do compêndio. Lembra a última escolha por Mega Pedra (flag megaAbilityPick).
 * @returns {Promise<Item|null|undefined>} a Passiva, null = manter a atual, undefined = cancelado
 */
async function pickPendingMegaAbility(actor, mega, stoneKey, suggest) {
  const pack = game.packs.get(`${SYSTEM_ID}.abilities`);
  if (!pack) return null;
  const index = await pack.getIndex({ fields: ["system.identifier"] });
  const keyOf = e => e.system?.identifier || e.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const all = [...index].sort((a, b) => a.name.localeCompare(b.name));
  const last = actor.getFlag(SYSTEM_ID, `megaAbilityPick.${stoneKey}`) ?? suggest[0] ?? "";
  const opt = e => `<option value="${e._id}" ${keyOf(e) === last ? "selected" : ""}>${foundry.utils.escapeHTML(e.name)}</option>`;
  const sugg = suggest.map(k => all.find(e => keyOf(e) === k)).filter(Boolean);
  const html = `<p class="hint">${T("PMP.Forms.pendingAbilityHint", { mega: mega.name })}</p>
    <div class="form-group"><label>${T("PMP.Forms.pendingAbility")}</label><select name="ability">
      <option value="" ${last === "" ? "selected" : ""}>${T("PMP.Forms.pendingKeep")}</option>
      ${sugg.length ? `<optgroup label="${T("PMP.Forms.pendingSuggested")}">${sugg.map(opt).join("")}</optgroup>` : ""}
      <optgroup label="${T("PMP.Forms.pendingAll")}">${all.filter(e => !sugg.includes(e)).map(opt).join("")}</optgroup>
    </select></div>`;
  const id = await foundry.applications.api.DialogV2.prompt({
    window: { title: mega.name }, rejectClose: false, content: html,
    ok: { label: T("PMP.Forms.mega"), callback: (ev, b) => b.form.elements.ability.value || "keep" }
  });
  if (!id) return undefined;
  if (id === "keep") { await actor.setFlag(SYSTEM_ID, `megaAbilityPick.${stoneKey}`, ""); return null; }
  const entry = all.find(e => e._id === id);
  await actor.setFlag(SYSTEM_ID, `megaAbilityPick.${stoneKey}`, keyOf(entry));
  return pack.getDocument(id);
}

/**
 * Deslocamento da Mega: "+X m em todos os seus deslocamentos" vale para cada deslocamento que o
 * Pokémon já tem; "reduzido pela metade"; voo igual à caminhada ou fixo; perda do nado.
 */
export function megaMovementChanges(movement, d) {
  const changes = [];
  const kinds = ["walk", "swim", "fly", "climb", "burrow"];
  const after = {};
  for (const k of kinds) {
    let v = Number(movement?.[k]) || 0;
    if (v > 0 && d.speed) v = Math.max(0, v + d.speed);
    if (d.speedMult && d.speedMult !== 1) v = Math.floor((v * d.speedMult) / 1.5) * 1.5;
    after[k] = v;
  }
  if (d.fly === "walk") after.fly = Math.max(after.fly, after.walk);
  else if (Number(d.fly) > 0) after.fly = Math.max(after.fly, Number(d.fly));
  if (d.noSwim) after.swim = 0;
  for (const k of kinds) {
    if (after[k] !== (Number(movement?.[k]) || 0)) {
      changes.push({ key: `system.attributes.movement.${k}`, value: String(after[k]) });
    }
  }
  return changes;
}

export async function revertMega(actor) {
  const effects = actor.effects.filter(e => e.getFlag(SYSTEM_ID, "form") === "mega");
  const prev = effects[0]?.getFlag(SYSTEM_ID, "previousImg");
  const prevToken = effects[0]?.getFlag(SYSTEM_ID, "previousToken");
  if (effects.length) await actor.deleteEmbeddedDocuments("ActiveEffect", effects.map(e => e.id));
  const megaAbilities = actor.items.filter(i => i.getFlag(SYSTEM_ID, "megaAbility"));
  if (megaAbilities.length) await actor.deleteEmbeddedDocuments("Item", megaAbilities.map(i => i.id));
  await actor.update({ "system.battle.mega": false, ...(prev ? { img: prev } : {}) });
  if (prevToken) for (const t of actor.getActiveTokens()) await t.document.update({ "texture.src": prevToken });
  await announce(actor, "PMP.Forms.megaEnd");
}

/* ---------------------------------------------------------------- Dynamax */

export async function toggleDynamax(actor, { gigantamax = false } = {}) {
  if (actor.type !== "pokemon") return;
  const dyn = actor.system.battle.dynamax;
  if (dyn.active) return endDynamax(actor);
  const mult = dynamaxMultiplier(actor.system);
  const hp = actor.system.attributes.hp;
  await actor.update({
    "system.battle.dynamax.active": true,
    "system.battle.dynamax.turns": 3,
    "system.battle.dynamax.gigantamax": gigantamax
  });
  await actor.update({ "system.attributes.hp.value": Math.floor(hp.value * mult) });
  for (const t of actor.getActiveTokens()) {
    await t.document.update({ width: t.document.width * 2, height: t.document.height * 2 }, { pmpDynamax: true });
  }
  await announce(actor, gigantamax ? "PMP.Forms.gigantamaxDone" : "PMP.Forms.dynamaxDone", { mult });
}

export async function endDynamax(actor) {
  const mult = dynamaxMultiplier(actor.system);
  const hp = actor.system.attributes.hp;
  const value = Math.ceil(hp.value / mult);
  await actor.update({ "system.battle.dynamax.active": false, "system.battle.dynamax.turns": 0, "system.battle.dynamax.gigantamax": false });
  await actor.update({ "system.attributes.hp.value": Math.min(value, actor.system.attributes.hp.max) });
  for (const t of actor.getActiveTokens()) {
    await t.document.update({ width: Math.max(0.5, t.document.width / 2), height: Math.max(0.5, t.document.height / 2) });
  }
  await announce(actor, "PMP.Forms.dynamaxEnd");
}

/** Conta os turnos do Dynamax (chamado no fim do turno). */
export async function tickDynamax(actor) {
  const dyn = actor.system.battle?.dynamax;
  if (!dyn?.active) return;
  const turns = dyn.turns - 1;
  if (turns <= 0) return endDynamax(actor);
  return actor.update({ "system.battle.dynamax.turns": turns });
}

/* ---------------------------------------------------------------- Tera */

/** Embody Aspect (Ogerpon): estágio que a máscara aumenta ao terastalizar. */
export function embodyAspectStat(speciesId = "") {
  const masks = { "ogerpon-mascara-turquesa": "spe", "ogerpon": "spe", "ogerpon-mascara-nascente": "spd", "ogerpon-mascara-fornalha": "atk", "ogerpon-mascara-alicerce": "def" };
  return masks[speciesId] ?? null;
}

export async function toggleTerastal(actor) {
  if (actor.type !== "pokemon") return;
  if (actor.system.battle.terastal) {
    await actor.update({ "system.battle.terastal": false });
    return announce(actor, "PMP.Forms.teraEnd");
  }
  const tera = actor.system.types.tera;
  if (!tera) return ui.notifications.warn(T("PMP.Forms.noTera", { name: actor.name }));
  if (actor.getFlag(SYSTEM_ID, "teraUsed")) return ui.notifications.warn(T("PMP.Forms.teraUsed", { name: actor.name }));
  await actor.update({ "system.battle.terastal": true, [`flags.${SYSTEM_ID}.teraUsed`]: true });
  await announce(actor, "PMP.Forms.teraDone", { type: T(CONFIG.PMP.types[tera].label) });
  // Embody Aspect: Ogerpon terastalizado ganha +1 estágio conforme a máscara.
  const stat = embodyAspectStat(actor.system.species?.identifier ?? "");
  if (stat && game.settings.get(SYSTEM_ID, "autoAbilities")) {
    await actor.changeStage(stat, 1);
    await announce(actor, "PMP.Forms.embodyAspect", { stat: T(CONFIG.PMP.stages[stat]) });
  }
}
