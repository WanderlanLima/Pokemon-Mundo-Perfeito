/**
 * Choque do ovo (Livro de Regras, "Reprodução"): Moves Iniciais herdados (Egg Moves de um dos pais e
 * Moves que os dois conhecem), Habilidade Passiva herdada da mãe (d20) e as Habilidades do Criador:
 * IVs (Criador de Pokémon), herança de IV e Natureza 2× (Cuidado e Carinho), IV máximo ou Talento
 * (Boa Genética), escolher Gênero/Natureza/Passiva/Egg Moves/IVs (Mestre dos Traços).
 */
import { SYSTEM_ID } from "../config.mjs";
import { NATURES } from "../rules/pokemon.mjs";
import { ivFromD20, inheritedMoves, inheritedPassive } from "../rules/trainer-classes.mjs";
import { feature, compendiumByName } from "./class-actions.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const MAX_KNOWN = 4;

async function roll(formula) {
  const r = new foundry.dice.Roll(formula);
  await r.evaluate();
  return r;
}
const split = list => (list ?? []).flatMap(n => n.split(" + ").map(x => x.trim()));

/** Dados dos pais guardados no ovo na hora da reprodução. */
export function parentData(pokemon) {
  if (!pokemon) return null;
  const passive = pokemon.items.find(i => i.type === "pokemonAbility");
  return {
    name: pokemon.name,
    moves: pokemon.items.filter(i => i.type === "move" && i.system.known).map(i => i.name),
    passive: passive?.name ?? null,
    passiveHidden: !!passive?.system?.hidden,
    ivs: pokemon.getFlag(SYSTEM_ID, "ivs") ?? null
  };
}

/**
 * Ajusta o filhote recém-gerado. Retorna linhas para o chat.
 * @param {Actor} baby   Pokémon gerado (nível mínimo)
 * @param {Actor} trainer
 * @param {object} egg   flag do ovo
 */
export async function hatchPokemon(baby, trainer, egg) {
  const lines = [];
  const species = egg.speciesUuid ? await fromUuid(egg.speciesUuid) : null;
  const s = species?.system ?? {};
  const classOn = game.settings.get(SYSTEM_ID, "autoClassEffects");
  const has = id => classOn && !!feature(trainer, id);
  const fx = { ivs: has("criador-de-pokemon"), care: has("cuidado-e-carinho"), genetics: has("boa-genetica"), master: has("mestre-dos-tracos") };
  const mother = egg.parents?.mother ?? null;
  const father = egg.parents?.father ?? null;

  // Moves Iniciais.
  const inh = inheritedMoves({ eggMoves: s.eggMoves ?? [], levelMoves: s.levelMoves ?? {}, motherMoves: mother?.moves ?? [], fatherMoves: father?.moves ?? [] });
  const current = baby.items.filter(i => i.type === "move").map(i => i.name);
  const eggPool = fx.master && inh.egg.length ? (s.eggMoves ?? []) : inh.egg;
  const moveChoices = [...new Set([...current, ...inh.both, ...eggPool])];

  // Habilidade Passiva herdada (d20).
  const normals = split(s.passives);
  let passive = baby.items.find(i => i.type === "pokemonAbility")?.name ?? normals[0] ?? null;
  if (mother?.passive && !fx.master) {
    const d = await roll("1d20");
    passive = inheritedPassive({ d20: d.total, motherPassive: mother.passive, motherHidden: mother.passiveHidden, normals });
    lines.push(T("PMP.Hatch.passive", { name: esc(passive), roll: d.total }));
  }

  // Natureza (Cuidado e Carinho: segunda rolagem).
  const natureNow = baby.system.details.nature;
  let natureAlt = null;
  if (fx.care && !fx.master && !egg.nature) {
    const d = await roll("1d20");
    natureAlt = NATURES[d.total - 1]?.key ?? null;
  }

  // IVs.
  let ivs = null;
  if (fx.ivs) {
    ivs = {};
    for (const k of ABILITIES) ivs[k] = ivFromD20((await roll("1d20")).total);
  }
  let careAbility = null;
  if (fx.care && (mother?.ivs || father?.ivs)) careAbility = ABILITIES[(await roll("1d6")).total - 1];

  const needsDialog = moveChoices.length > current.length || fx.master || natureAlt || careAbility || fx.genetics || (fx.ivs && fx.master);
  let choice = {
    moves: moveChoices.slice(-MAX_KNOWN), nature: natureNow, gender: baby.system.details.gender, passive,
    ivSource: {}, careSource: "rolled", genetics: "", talent: false
  };
  if (needsDialog) {
    const res = await hatchDialog({ baby, s, fx, moveChoices, inh, current, normals, passive, natureNow, natureAlt, ivs, mother, father, careAbility });
    if (res) choice = res;
  }

  // Aplicar.
  const update = {};
  if (choice.nature && choice.nature !== natureNow) update["system.details.nature"] = choice.nature;
  if (choice.gender && choice.gender !== baby.system.details.gender) update["system.details.gender"] = choice.gender;
  if (ivs) {
    const final = { ...ivs };
    for (const k of ABILITIES) {
      const src = choice.ivSource[k];
      if (src === "mother" && mother?.ivs) final[k] = mother.ivs[k] ?? final[k];
      if (src === "father" && father?.ivs) final[k] = father.ivs[k] ?? final[k];
    }
    if (careAbility && choice.careSource !== "rolled") {
      const p = choice.careSource === "mother" ? mother : father;
      if (p?.ivs) final[careAbility] = p.ivs[careAbility] ?? final[careAbility];
    }
    if (choice.genetics && ABILITIES.includes(choice.genetics)) final[choice.genetics] = 2;
    for (const k of ABILITIES) if (final[k]) update[`system.abilities.${k}.value`] = baby.system.abilities[k].value + final[k];
    update[`flags.${SYSTEM_ID}.ivs`] = final;
    lines.push(`${T("PMP.ClassFx.ivs")}: ${ABILITIES.map(k => `${T(CONFIG.PMP.abilities[k].abbr)} ${final[k] > 0 ? "+" : ""}${final[k]}`).join(", ")}`);
  }
  if (!foundry.utils.isEmpty(update)) await baby.update(update);

  // Passiva.
  const owned = baby.items.filter(i => i.type === "pokemonAbility");
  if (choice.passive && !owned.some(i => i.name === choice.passive)) {
    const doc = await compendiumByName("abilities", choice.passive);
    if (doc) {
      if (owned.length) await baby.deleteEmbeddedDocuments("Item", owned.map(i => i.id));
      const data = doc.toObject();
      delete data._id;
      await baby.createEmbeddedDocuments("Item", [data]);
    }
  }

  // Moves.
  const chosen = new Set(choice.moves.map(n => n.toLowerCase()));
  const missing = choice.moves.filter(n => !current.some(c => c.toLowerCase() === n.toLowerCase()));
  const datas = [];
  for (const n of missing) {
    const doc = await compendiumByName("moves", n);
    if (!doc) continue;
    const data = doc.toObject();
    delete data._id;
    datas.push(data);
  }
  if (datas.length) await baby.createEmbeddedDocuments("Item", datas);
  const knownUpdates = baby.items.filter(i => i.type === "move").map(i => ({ _id: i.id, "system.known": chosen.has(i.name.toLowerCase()) }));
  if (knownUpdates.length && chosen.size) await baby.updateEmbeddedDocuments("Item", knownUpdates);
  const inherited = choice.moves.filter(n => !current.includes(n));
  if (inherited.length) lines.push(T("PMP.Hatch.moves", { list: esc(inherited.join(", ")) }));

  // Boa Genética: Talento em vez do IV máximo.
  if (choice.talent) {
    const { pickCompendiumItem } = await import("./trainer-items.mjs");
    const uuid = await pickCompendiumItem("feat", baby);
    const feat = uuid && uuid !== "blank" ? await fromUuid(uuid) : null;
    if (feat) {
      const data = feat.toObject();
      delete data._id;
      await baby.createEmbeddedDocuments("Item", [data]);
      lines.push(T("PMP.Hatch.talent", { name: esc(feat.name) }));
    }
  }
  return lines;
}

async function hatchDialog({ baby, s, fx, moveChoices, inh, current, normals, passive, natureNow, natureAlt, ivs, mother, father, careAbility }) {
  const sections = [];
  const moveRows = moveChoices.map(n => {
    const tag = inh.egg.includes(n) ? " (Egg)" : inh.both.includes(n) ? ` (${T("PMP.Hatch.bothParents")})` : (s.eggMoves ?? []).includes(n) ? " (Egg ★)" : "";
    const checked = moveChoices.slice(-MAX_KNOWN).includes(n) ? "checked" : "";
    return `<label class="pmp-choice"><input type="checkbox" name="move" value="${esc(n)}" ${checked}> ${esc(n)}${tag}</label>`;
  }).join("");
  sections.push(`<fieldset><legend>${T("PMP.Hatch.startingMoves", { max: MAX_KNOWN })}</legend><div class="pmp-choice-grid">${moveRows}</div></fieldset>`);

  const natureOpt = key => { const n = NATURES.find(x => x.key === key); return n ? `<option value="${n.key}">${esc(n.name)}</option>` : ""; };
  if (fx.master) {
    const all = NATURES.map(n => `<option value="${n.key}" ${n.key === natureNow ? "selected" : ""}>${esc(n.name)}</option>`).join("");
    sections.push(`<div class="form-group"><label>${T("PMP.Pokemon.nature")}</label><select name="nature">${all}</select></div>`);
    const g = s.gender ?? {};
    const genders = [...(g.male > 0 ? ["male"] : []), ...(g.female > 0 ? ["female"] : [])];
    if (genders.length > 1) sections.push(`<div class="form-group"><label>${T("PMP.Pokemon.gender")}</label><select name="gender">${genders.map(k => `<option value="${k}" ${k === baby.system.details.gender ? "selected" : ""}>${T(CONFIG.PMP.genders[k])}</option>`).join("")}</select></div>`);
    if (normals.length > 1) sections.push(`<div class="form-group"><label>${T("PMP.ClassFx.passives")}</label><select name="passive">${normals.map(n => `<option ${n === passive ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>`);
  } else if (natureAlt) {
    sections.push(`<div class="form-group"><label>${T("PMP.Hatch.natureChoice")}</label><select name="nature">${natureOpt(natureNow)}${natureAlt !== natureNow ? natureOpt(natureAlt) : ""}</select></div>`);
  }

  if (ivs) {
    const parentOpts = k => [
      `<option value="rolled">${T("PMP.Hatch.rolled")} (${ivs[k] > 0 ? "+" : ""}${ivs[k]})</option>`,
      mother?.ivs ? `<option value="mother">${esc(mother.name)} (${mother.ivs[k] ?? 0})</option>` : "",
      father?.ivs ? `<option value="father">${esc(father.name)} (${father.ivs[k] ?? 0})</option>` : ""
    ].join("");
    if (fx.master && (mother?.ivs || father?.ivs)) {
      const rows = ABILITIES.map(k => `<div class="form-group"><label>IV ${T(CONFIG.PMP.abilities[k].abbr)}</label><select name="iv-${k}">${parentOpts(k)}</select></div>`).join("");
      sections.push(`<fieldset><legend>${T("PMP.ClassFx.ivs")}</legend>${rows}</fieldset>`);
    } else {
      sections.push(`<p>${T("PMP.ClassFx.ivs")}: ${ABILITIES.map(k => `${T(CONFIG.PMP.abilities[k].abbr)} ${ivs[k] > 0 ? "+" : ""}${ivs[k]}`).join(", ")}</p>`);
      if (careAbility) sections.push(`<div class="form-group"><label>${T("PMP.Hatch.careInherit", { ability: T(CONFIG.PMP.abilities[careAbility].label) })}</label><select name="care">${parentOpts(careAbility)}</select></div>`);
    }
  }
  if (fx.genetics) {
    const opts = [`<option value="">—</option>`, ...ABILITIES.map(k => `<option value="${k}">${T("PMP.Hatch.maxIV", { ability: T(CONFIG.PMP.abilities[k].label) })}</option>`), `<option value="talent">${T("PMP.Hatch.giveTalent")}</option>`].join("");
    sections.push(`<div class="form-group"><label>${T("PMP.Hatch.goodGenetics")}</label><select name="genetics">${opts}</select></div>`);
  }

  return foundry.applications.api.DialogV2.prompt({
    window: { title: T("PMP.Hatch.title", { name: baby.name }) }, rejectClose: false, position: { width: 520 },
    content: `<div class="pmp-wizard pmp-grants">${sections.join("")}</div>`,
    ok: {
      label: T("PMP.Grants.confirm"),
      callback: (ev, b) => {
        const f = b.form;
        const moves = [...f.querySelectorAll("input[name=move]:checked")].map(i => i.value);
        if (moves.length > MAX_KNOWN) {
          ui.notifications.warn(T("PMP.Hatch.tooManyMoves", { max: MAX_KNOWN }));
          moves.length = MAX_KNOWN;
        }
        const genetics = f.elements.genetics?.value ?? "";
        return {
          moves: moves.length ? moves : moveChoices.slice(-MAX_KNOWN),
          nature: f.elements.nature?.value ?? natureNow,
          gender: f.elements.gender?.value ?? baby.system.details.gender,
          passive: f.elements.passive?.value ?? passive,
          ivSource: Object.fromEntries(ABILITIES.map(k => [k, f.elements[`iv-${k}`]?.value ?? "rolled"])),
          careSource: f.elements.care?.value ?? "rolled",
          genetics: genetics === "talent" ? "" : genetics,
          talent: genetics === "talent"
        };
      }
    }
  });
}
