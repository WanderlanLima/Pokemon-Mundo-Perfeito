/**
 * Ferramentas de mesa: gerador de encontros, pesca, reprodução/ovos.
 * game.pmp.tools.encounter(), .fishing(trainer), .breed(trainer), .incubate(trainer)
 */
import { SYSTEM_ID } from "../config.mjs";
import { generatePokemon } from "./wizards.mjs";
import { canBreed, hatchTime, fishingDC, RODS, reelSucceeded, FISHING_TIME } from "../rules/breeding.mjs";
import { d20Term } from "../rules/core.mjs";
import { effectsFor } from "../helpers/trainer-classes.mjs";
import { shinyEggThreshold } from "../rules/trainer-classes.mjs";
import { hatchPokemon, parentData } from "../helpers/hatch.mjs";
import { messageOptions } from "../helpers/compat.mjs";
import { WEATHER, weatherFromRoll } from "../rules/weather.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const { DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");

async function roll(formula, data) {
  const r = new foundry.dice.Roll(formula, data);
  await r.evaluate();
  return r;
}

let _speciesIndex = null;
async function speciesIndex() {
  const pack = game.packs.get(`${SYSTEM_ID}.species`);
  if (!pack) return [];
  _speciesIndex ??= await pack.getIndex({ fields: ["system.types", "system.sr", "system.minLevel", "system.evolutions", "system.stage", "system.eggGroups"] });
  return _speciesIndex;
}

function typeChecks(name) {
  return Object.entries(CONFIG.PMP.types).map(([k, v]) =>
    `<label class="pmp-type-check"><input type="checkbox" name="${name}" value="${k}"> <span class="pmp-type-chip small" style="--type-color: ${v.color}">${T(v.label)}</span></label>`).join("");
}

/* ---------------------------------------------------------------- Encontros */

/**
 * Sorteia espécies pelos filtros e gera Pokémon selvagens (com tokens na cena, se pedir).
 * @returns {Promise<Actor[]>}
 */
export async function encounter({ types = null, maxSR = null, count = null, level = null, place = null } = {}) {
  let opts = { types: types ?? [], minSR: 0, maxSR: maxSR ?? 2, count: count ?? 1, minLevel: level ?? 1, maxLevel: level ?? 5, place: place ?? true, basicOnly: false };
  if (types === null) {
    const content = `<div class="pmp-wizard pmp-encounter">
      <fieldset><legend>${T("PMP.Pokemon.types")}</legend><div class="pmp-type-checks">${typeChecks("types")}</div><p class="hint">${T("PMP.Encounter.typesHint")}</p></fieldset>
      <div class="form-group"><label>SR</label><div class="form-fields"><input type="number" name="minSR" value="0" step="0.125" min="0"> – <input type="number" name="maxSR" value="2" step="0.125" min="0"></div></div>
      <div class="form-group"><label>${T("PMP.Pokemon.level")}</label><div class="form-fields"><input type="number" name="minLevel" value="1" min="1" max="20"> – <input type="number" name="maxLevel" value="5" min="1" max="20"></div></div>
      <div class="form-group"><label>${T("PMP.Encounter.count")}</label><input type="text" name="count" value="1" placeholder="1d4"></div>
      <div class="form-group"><label>${T("PMP.Encounter.basicOnly")}</label><input type="checkbox" name="basicOnly"></div>
      <div class="form-group"><label>${T("PMP.Encounter.place")}</label><input type="checkbox" name="place" checked></div>
    </div>`;
    const res = await DialogV2.prompt({
      window: { title: T("PMP.Encounter.title") }, content, rejectClose: false, position: { width: 520 },
      ok: {
        label: T("PMP.Encounter.generate"), icon: "fa-solid fa-dice",
        callback: (ev, b) => {
          const f = b.form;
          return {
            types: [...f.querySelectorAll("input[name=types]:checked")].map(i => i.value),
            minSR: Number(f.elements.minSR.value) || 0, maxSR: Number(f.elements.maxSR.value) || 0,
            minLevel: Number(f.elements.minLevel.value) || 1, maxLevel: Number(f.elements.maxLevel.value) || 1,
            count: f.elements.count.value || "1", basicOnly: f.elements.basicOnly.checked, place: f.elements.place.checked
          };
        }
      }
    });
    if (!res) return [];
    opts = res;
  }
  const idx = await speciesIndex();
  const pool = idx.filter(e => {
    const s = e.system ?? {};
    if (opts.types.length && !(s.types ?? []).some(t => opts.types.includes(t))) return false;
    if ((s.sr ?? 0) < opts.minSR || (s.sr ?? 0) > opts.maxSR) return false;
    if ((s.minLevel ?? 1) > opts.maxLevel) return false;
    if (opts.basicOnly && (s.stage ?? 1) > 1) return false;
    return true;
  });
  if (!pool.length) { ui.notifications.warn(T("PMP.Encounter.none")); return []; }
  const n = Number.isFinite(Number(opts.count)) ? Number(opts.count) : (await roll(String(opts.count))).total;
  const pack = game.packs.get(`${SYSTEM_ID}.species`);
  const actors = [];
  for (let i = 0; i < Math.max(1, n); i++) {
    const entry = pool[Math.floor(Math.random() * pool.length)];
    const species = await pack.getDocument(entry._id);
    const lo = Math.max(opts.minLevel, species.system.minLevel);
    const hi = Math.max(lo, opts.maxLevel);
    const level = lo + Math.floor(Math.random() * (hi - lo + 1));
    const actor = await generatePokemon({ species, level, wild: true, silent: true });
    if (actor) actors.push(actor);
  }
  if (opts.place && canvas?.scene) await placeTokens(actors);
  await ChatMessage.implementation.create({
    content: `<div class="pmp-chat-card"><div class="pmp-card-description"><p><strong>${T("PMP.Encounter.title")}</strong></p><ul>${actors.map(a => `<li>@UUID[${a.uuid}]{${esc(a.name)}} — ${T("PMP.Pokemon.level")} ${a.system.details.level}${a.system.details.shiny ? " ✨" : ""}</li>`).join("")}</ul></div></div>`,
    whisper: game.users.filter(u => u.isGM).map(u => u.id)
  });
  return actors;
}

/** Coloca tokens no centro da vista atual, lado a lado. */
async function placeTokens(actors) {
  const grid = canvas.grid.size;
  const center = canvas.stage.pivot ?? { x: canvas.dimensions.width / 2, y: canvas.dimensions.height / 2 };
  const docs = [];
  for (const [i, a] of actors.entries()) {
    const td = await a.getTokenDocument({ x: center.x + (i - actors.length / 2) * grid * 1.5, y: center.y, hidden: true });
    docs.push(td.toObject());
  }
  return canvas.scene.createEmbeddedDocuments("Token", docs);
}

/* ---------------------------------------------------------------- Pesca */

export async function fishing(trainer) {
  trainer ??= canvas?.tokens?.controlled[0]?.actor ?? game.user.character;
  if (!trainer || trainer.type === "pokemon") return ui.notifications.warn(T("PMP.Capture.noTrainer"));
  const loc = ["river", "lake", "beach", "ocean"].map(k => `<option value="${k}">${T(`PMP.Fishing.location.${k}`)}</option>`).join("");
  const rods = Object.keys(RODS).map(k => `<option value="${k}">${T(`PMP.Fishing.rod.${k}`)}</option>`).join("");
  const res = await DialogV2.prompt({
    window: { title: T("PMP.Fishing.title") }, rejectClose: false,
    content: `<div class="pmp-wizard">
      <div class="form-group"><label>${T("PMP.Fishing.where")}</label><select name="loc">${loc}</select></div>
      <div class="form-group"><label>${T("PMP.Fishing.rodLabel")}</label><select name="rod">${rods}</select></div>
      <p class="hint">${T("PMP.Fishing.hint")}</p></div>`,
    ok: { label: T("PMP.Fishing.cast"), icon: "fa-solid fa-fish", callback: (ev, b) => ({ loc: b.form.elements.loc.value, rod: b.form.elements.rod.value }) }
  });
  if (!res) return;
  const time = await roll(FISHING_TIME);
  const cell = fishingDC(res.loc, res.rod);
  const rod = RODS[res.rod];
  const speaker = ChatMessage.implementation.getSpeaker({ actor: trainer });
  let critical = false;
  let hooked = cell.guaranteed;
  let survival = null;
  if (!cell.guaranteed) {
    const sk = trainer.system.skills.sur;
    survival = await roll(`${d20Term(cell.advantage ? 1 : 0)} + ${sk.total}`);
    critical = survival.dice[0].total === 20;
    hooked = critical || survival.total >= cell.dc;
  }
  const lines = [T("PMP.Fishing.timeSpent", { minutes: time.total })];
  if (survival) lines.push(`${T("PMP.Skill.sur")}: ${survival.total} ${T("PMP.Fishing.vsDC", { dc: cell.dc })}`);
  lines.push(hooked ? (critical ? T("PMP.Fishing.critical") : T("PMP.Fishing.hooked")) : T("PMP.Fishing.nothing"));
  await ChatMessage.implementation.create({ speaker, content: `<div class="pmp-chat-card"><div class="pmp-card-description"><p><strong>${T("PMP.Fishing.title")}</strong></p><p>${lines.join("<br>")}</p></div></div>`, rolls: survival ? [time, survival] : [time] }, messageOptions());
  if (!hooked || !game.user.isGM) return { hooked, critical };

  // O Mestre escolhe/sorteia o Pokémon (Água por padrão, limitado pelo SR da vara).
  const [pokemon] = await encounter({ types: ["water"], maxSR: Number.isFinite(rod.maxSR) ? rod.maxSR : 30, count: 1, level: null, place: false });
  if (!pokemon) return { hooked, critical };
  // Puxar: 3 testes resistidos de Força (Treinador + bônus da vara contra o Pokémon).
  let wins = 0;
  const rolls = [];
  for (let i = 0; i < 3; i++) {
    const t = await roll(`1d20 + ${trainer.system.abilities.str.mod + rod.strBonus}`);
    const p = await roll(`1d20 + ${pokemon.system.abilities.str.mod}`);
    rolls.push(t, p);
    if (t.total >= p.total) wins++;
    if (reelSucceeded(wins, { critical })) break;
  }
  const success = reelSucceeded(wins, { critical });
  if (success) {
    await pokemon.setFlag(SYSTEM_ID, "captureDCReduction", rod.captureDCReduction);
    // Lure Ball: +20 contra Pokémon pescados por este Treinador.
    await pokemon.setFlag(SYSTEM_ID, "fishedBy", trainer.id);
    if (canvas?.scene) await placeTokens([pokemon]);
  }
  await ChatMessage.implementation.create({
    speaker, rolls,
    content: `<p class="${success ? "pmp-capture-success" : "pmp-fail"}">${T(success ? "PMP.Fishing.reeled" : "PMP.Fishing.escaped", { name: esc(pokemon.name), wins, reduction: rod.captureDCReduction })}</p>`
  }, messageOptions());
  if (!success) await pokemon.delete();
  return { hooked, critical, success, pokemon: success ? pokemon : null };
}

/* ---------------------------------------------------------------- Reprodução e ovos */

/** Forma evolutiva mais baixa de uma espécie (pela lista de evoluções da Pokédex). */
async function lowestForm(speciesName) {
  const idx = await speciesIndex();
  let current = speciesName;
  for (let guard = 0; guard < 5; guard++) {
    const pre = idx.find(e => (e.system?.evolutions ?? []).some(ev => ev.to?.toLowerCase() === current.toLowerCase()));
    if (!pre) break;
    current = pre.name;
  }
  return idx.find(e => e.name.toLowerCase() === current.toLowerCase());
}

export async function breed(trainer) {
  trainer ??= canvas?.tokens?.controlled[0]?.actor ?? game.user.character;
  if (!trainer || trainer.type === "pokemon") return ui.notifications.warn(T("PMP.Capture.noTrainer"));
  const mine = game.actors.filter(a => a.type === "pokemon" && a.system.details.trainer === trainer.id);
  if (mine.length < 2) return ui.notifications.warn(T("PMP.Breeding.needTwo"));
  const opts = mine.map(a => `<option value="${a.id}">${esc(a.name)} (${T(CONFIG.PMP.genders[a.system.details.gender] ?? "PMP.Gender.none")}, ${a.system.details.loyalty >= 0 ? "+" : ""}${a.system.details.loyalty})</option>`).join("");
  const res = await DialogV2.prompt({
    window: { title: T("PMP.Breeding.title") }, rejectClose: false,
    content: `<div class="pmp-wizard">
      <div class="form-group"><label>${T("PMP.Breeding.mother")}</label><select name="a">${opts}</select></div>
      <div class="form-group"><label>${T("PMP.Breeding.father")}</label><select name="b">${opts}</select></div>
      <p class="hint">${T("PMP.Breeding.hint")}</p></div>`,
    ok: { label: T("PMP.Breeding.try"), icon: "fa-solid fa-egg", callback: (ev, b) => ({ a: b.form.elements.a.value, b: b.form.elements.b.value }) }
  });
  if (!res || res.a === res.b) return;
  const A = game.actors.get(res.a);
  const B = game.actors.get(res.b);
  const info = a => ({
    trainer: a.system.details.trainer, loyalty: a.system.details.loyalty, gender: a.system.details.gender,
    eggGroups: a.system.details.eggGroups, isDitto: a.system.species.name?.toLowerCase() === "ditto"
  });
  const check = canBreed(info(A), info(B));
  if (!check.ok) return ui.notifications.warn(T(`PMP.Breeding.blocked.${check.reason}`));
  // Cuidado e Carinho (Criador 5): +2 para convencer Pokémon a se reproduzirem.
  const breedBonus = effectsFor(trainer).breedBonus;
  const r = await roll(breedBonus ? `1d20 + ${breedBonus}` : "1d20");
  const success = r.total >= check.dc;
  const speaker = ChatMessage.implementation.getSpeaker({ actor: trainer });
  if (!success) {
    return ChatMessage.implementation.create({ speaker, rolls: [r], content: `<p class="pmp-fail">${T("PMP.Breeding.failed", { roll: r.total, dc: check.dc })}</p>` }, messageOptions());
  }
  // Filhote: forma mais baixa da mãe (ou do outro pai, se a "mãe" for Ditto).
  const mother = info(A).isDitto ? B : A;
  const baby = await lowestForm(mother.system.species.name);
  if (!baby) return ui.notifications.warn(T("PMP.Wizard.evolutionNotFound", { name: mother.system.species.name }));
  const counter = hatchTime(baby.system?.sr ?? 1);
  const shinyParents = [A, B].filter(p => p.system.details.shiny).length;
  const parentShiny = shinyParents > 0;
  const everstone = [A, B].find(p => /everstone/i.test(p.system.details.heldItem) || p.items.some(i => /everstone/i.test(i.name)));
  const [egg] = await trainer.createEmbeddedDocuments("Item", [{
    name: T("PMP.Breeding.eggName"), type: "gear", img: "icons/commodities/biological/egg-white.webp",
    system: { category: "egg", quantity: 1, description: `<p>${T("PMP.Breeding.eggDesc")}</p>` },
    flags: { [SYSTEM_ID]: { egg: { speciesUuid: `Compendium.${SYSTEM_ID}.species.Item.${baby._id}`, speciesName: baby.name, counter, total: counter, parentShiny, shinyParents,
      parents: { mother: parentData(mother), father: parentData(mother === A ? B : A) }, nature: everstone?.system.details.nature ?? null } } }
  }]);
  await ChatMessage.implementation.create({ speaker, rolls: [r], content: `<p class="pmp-capture-success">${T("PMP.Breeding.success", { roll: r.total, dc: check.dc, counter })}</p>` }, messageOptions());
  return egg;
}

/** Rola 1d100 para cada ovo do Treinador e choca os que chegarem a 0. */
export async function incubate(trainer) {
  const eggs = trainer.items.filter(i => i.getFlag(SYSTEM_ID, "egg"));
  if (!eggs.length) return ui.notifications.info(T("PMP.Breeding.noEggs"));
  const lines = [];
  const fx = effectsFor(trainer);
  for (const egg of eggs) {
    const data = egg.getFlag(SYSTEM_ID, "egg");
    // Cuidado e Carinho (Criador 5): rola 2× e fica com o maior.
    const r = await roll(fx.incubateBestOf2 ? "2d100kh" : "1d100");
    const counter = data.counter - r.total;
    if (counter > 0) {
      await egg.setFlag(SYSTEM_ID, "egg", { ...data, counter });
      lines.push(T("PMP.Breeding.progress", { roll: r.total, counter }));
      continue;
    }
    const species = await fromUuid(data.speciesUuid);
    const shinyRoll = await roll("1d100");
    const actor = await generatePokemon({ species, trainer, silent: true });
    if (actor) {
      // Hereditariedade Brilhante: 96+ (um dos pais), 91+ (ambos); Boa Genética (Criador 9): −5.
      const shinyParents = data.shinyParents ?? (data.parentShiny ? 1 : 0);
      const threshold = shinyEggThreshold(shinyParents, fx.goodGenetics);
      const upd = { "system.details.shiny": shinyRoll.total >= threshold, "system.details.loyalty": 1 };
      if (data.nature) upd["system.details.nature"] = data.nature;
      await actor.update(upd);
      lines.push(T("PMP.Breeding.hatched", { name: `@UUID[${actor.uuid}]{${esc(actor.name)}}` }));
      // Herança (Moves Iniciais, Passiva) e Habilidades do Criador (IVs, Natureza, Mestre dos Traços).
      lines.push(...await hatchPokemon(actor, trainer, data));
    }
    await egg.delete();
  }
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }),
    content: `<div class="pmp-chat-card"><div class="pmp-card-description"><p><strong>${T("PMP.Breeding.incubate")}</strong></p><p>${lines.join("<br>")}</p></div></div>`
  });
}


/* ---------------------------------------------------------------- Clima */

/** Define o clima atual: rolar d100 pela estação ou escolher. */
export async function weather() {
  if (!game.user.isGM) return;
  const current = game.settings.get(SYSTEM_ID, "currentWeather");
  const options = [`<option value="">${T("PMP.Weather.none")}</option>`, ...Object.entries(WEATHER).map(([k, w]) => `<option value="${k}" ${k === current ? "selected" : ""}>${w.name}</option>`)].join("");
  const res = await DialogV2.wait({
    window: { title: T("PMP.Weather.title") }, rejectClose: false,
    content: `<div class="pmp-wizard"><div class="form-group"><label>${T("PMP.Weather.choose")}</label><select name="w">${options}</select></div><p class="hint">${T("PMP.Weather.hint")}</p></div>`,
    buttons: [
      { action: "springSummer", label: T("PMP.Weather.rollSpring"), icon: "fa-solid fa-sun", callback: () => ({ roll: "springSummer" }) },
      { action: "autumnWinter", label: T("PMP.Weather.rollAutumn"), icon: "fa-solid fa-snowflake", callback: () => ({ roll: "autumnWinter" }) },
      { action: "set", label: T("PMP.Weather.set"), icon: "fa-solid fa-check", default: true, callback: (ev, b) => ({ key: b.form.elements.w.value }) }
    ]
  });
  if (!res) return;
  let key = res.key;
  let r = null;
  if (res.roll) {
    r = await roll("1d100");
    key = weatherFromRoll(res.roll, r.total);
  }
  await game.settings.set(SYSTEM_ID, "currentWeather", key ?? "");
  const w = WEATHER[key];
  const types = w?.types.map(t => T(CONFIG.PMP.types[t].label)).join(", ");
  return ChatMessage.implementation.create({
    rolls: r ? [r] : [],
    content: `<div class="pmp-chat-card"><div class="pmp-card-description"><p><i class="fa-solid fa-cloud-sun"></i> <strong>${T("PMP.Weather.title")}:</strong> ${w ? w.name : T("PMP.Weather.none")}</p>${types ? `<p>${T("PMP.Weather.boosted", { types })}</p>` : ""}${w?.rangedDisadvantage ? `<p>${T("PMP.Weather.ranged")}</p>` : ""}</div></div>`
  });
}
