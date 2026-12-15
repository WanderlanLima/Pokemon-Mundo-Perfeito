/**
 * Assistentes (DialogV2): gerar Pokémon, subir de nível, evoluir, capturar, distribuir XP.
 * Acessíveis em game.pmp.wizards.* (e por botões nas fichas).
 */
import { heldKeys, heldName } from "../helpers/held-items.mjs";
import { luckyEggXP } from "../rules/held-items.mjs";
import { SYSTEM_ID } from "../config.mjs";
import {
  NATURES, isShinyRoll, learnableMoves, evPointsAtLevel, evolutionHPGain, pokemonLevelFromXP,
  POKEMON_XP, MAX_KNOWN_MOVES
} from "../rules/pokemon.mjs";
import { razzBonus } from "../helpers/berries.mjs";
import { ballFetch } from "../helpers/extras.mjs";
import { captureDC, captureBonus, captureHasAdvantage, ballBonusFromText, captureXP } from "../rules/capture.mjs";
import { d20Term } from "../rules/core.mjs";
import { XP_BY_SR, xpForDefeat } from "../rules/xp.mjs";
import { messageOptions } from "../helpers/compat.mjs";
import { addTrainerItems } from "../helpers/trainer-items.mjs";
import { effectsFor } from "../helpers/trainer-classes.mjs";
import { styledBy, feature } from "../helpers/class-actions.mjs";
import { talentsAtLevel, offerTalents, enabled as pokemonFeatsOn } from "../helpers/pokemon-feats.mjs";
import { captureTypeBonus, alolaBond } from "../helpers/trainer-options.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const { DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");

async function roll(formula) {
  const r = new foundry.dice.Roll(formula);
  await r.evaluate();
  return r;
}

/** Procura um Item por nome nos compêndios do sistema (com cache do índice). */
const _index = new Map();
export async function findCompendiumItem(packName, name) {
  const pack = game.packs.get(`${SYSTEM_ID}.${packName}`);
  if (!pack || !name) return null;
  if (!_index.has(packName)) _index.set(packName, await pack.getIndex());
  const idx = _index.get(packName);
  const lower = name.toLowerCase();
  const entry = idx.find(e => e.name.toLowerCase() === lower);
  return entry ? pack.getDocument(entry._id) : null;
}

/* ---------------------------------------------------------------- Gerar Pokémon */

/**
 * Gera um Pokémon a partir de uma espécie: nível, natureza (d20), gênero (%), shiny (1d100),
 * habilidade (oculta opcional), Moves até o nível (os 4 mais recentes aprendidos), PV cheios.
 */
export async function generatePokemon({ species, level, trainer = null, wild = false, silent = false } = {}) {
  if (!species) return ui.notifications.warn(T("PMP.Wizard.noSpecies"));
  const s = species.system;
  let opts = { level: Math.max(level ?? s.minLevel, s.minLevel), nature: "random", hidden: false, wild, shinyRoll: true, name: species.name };
  if (!silent) {
    const natureOpts = [`<option value="random">${T("PMP.Wizard.random")}</option>`, ...NATURES.map(n => `<option value="${n.key}">${n.roll}. ${n.name}</option>`)].join("");
    const content = `
      <div class="pmp-wizard">
        <div class="form-group"><label>${T("PMP.Wizard.name")}</label><input type="text" name="name" value="${esc(species.name)}"></div>
        <div class="form-group"><label>${T("PMP.Pokemon.level")} (${T("PMP.Pokemon.minLevel")}: ${s.minLevel})</label><input type="number" name="level" min="${s.minLevel}" max="20" value="${opts.level}"></div>
        <div class="form-group"><label>${T("PMP.Pokemon.nature")}</label><select name="nature">${natureOpts}</select></div>
        <div class="form-group"><label>${T("PMP.Wizard.hiddenAbility")}</label><input type="checkbox" name="hidden"></div>
        <div class="form-group"><label>${T("PMP.Wizard.shinyRoll")}</label><input type="checkbox" name="shinyRoll" checked></div>
        <div class="form-group"><label>${T("PMP.Pokemon.wild")}</label><input type="checkbox" name="wild" ${wild ? "checked" : ""}></div>
      </div>`;
    const result = await DialogV2.prompt({
      window: { title: T("PMP.Wizard.generateTitle", { name: species.name }) },
      content, rejectClose: false,
      ok: {
        label: T("PMP.Wizard.generate"), icon: "fa-solid fa-paw",
        callback: (ev, button) => {
          const f = button.form.elements;
          return { name: f.name.value || species.name, level: Number(f.level.value), nature: f.nature.value, hidden: f.hidden.checked, shinyRoll: f.shinyRoll.checked, wild: f.wild.checked };
        }
      }
    });
    if (!result) return null;
    opts = result;
  }

  const lines = [];
  let nature = opts.nature;
  if (nature === "random") {
    const r = await roll("1d20");
    nature = NATURES[r.total - 1].key;
    lines.push(`${T("PMP.Pokemon.nature")}: ${NATURES[r.total - 1].name} (d20 = ${r.total})`);
  }
  let gender = "genderless";
  if ((s.gender.male + s.gender.female) > 0) {
    const r = await roll("1d100");
    gender = r.total <= s.gender.male ? "male" : "female";
    lines.push(`${T("PMP.Pokemon.gender")}: ${T(CONFIG.PMP.genders[gender])} (d100 = ${r.total})`);
  }
  let shiny = false;
  if (opts.shinyRoll) {
    const r = await roll("1d100");
    shiny = isShinyRoll(r.total);
    if (shiny) lines.push(`✨ ${T("PMP.Pokemon.shiny")}! (d100 = 100)`);
  }

  const actor = await Actor.implementation.create({
    name: opts.name, type: "pokemon", img: s.art || species.img,
    system: {
      details: { nature, gender, shiny, wild: opts.wild, location: opts.wild ? "wild" : "team", trainer: trainer?.id ?? "" }
    },
    prototypeToken: { actorLink: !opts.wild, name: opts.name, texture: { src: s.art || species.img } }
  });
  await actor.applySpecies(species, { keepLevel: false });
  await actor.update({ "system.details.level": opts.level, "system.details.xp": POKEMON_XP[opts.level] ?? 0 });

  // Habilidade passiva: escolhe a primeira normal (ou sorteia entre as normais) / a oculta.
  const pool = opts.hidden && s.hiddenPassives.length ? s.hiddenPassives : s.passives;
  if (pool.length) {
    const pick = pool.length > 1 ? pool[(await roll(`1d${pool.length}`)).total - 1] : pool[0];
    // "A + B" (Deoxys): o Pokémon tem as duas.
    const datas = [];
    for (const name of pick.split(" + ")) {
      const ability = await findCompendiumItem("abilities", name.trim());
      if (!ability) continue;
      const data = ability.toObject();
      data.system.hidden = opts.hidden && s.hiddenPassives.includes(pick);
      datas.push(data);
    }
    if (datas.length) await actor.createEmbeddedDocuments("Item", datas);
  }

  // Moves: os da espécie até o nível; os 4 mais recentes ficam "aprendidos".
  const names = learnableMoves(s.levelMoves, opts.level);
  const docs = [];
  for (const n of names) {
    const m = await findCompendiumItem("moves", n);
    if (m) docs.push(m.toObject());
  }
  docs.forEach((d, i) => { d.system.known = i >= docs.length - MAX_KNOWN_MOVES; d.sort = i * 10; });
  if (docs.length) await actor.createEmbeddedDocuments("Item", docs);
  await actor.update({ "system.attributes.hp.value": actor.system.attributes.hp.max });

  if (!silent) {
    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor }),
      content: `<div class="pmp-chat-card"><div class="pmp-card-description"><p><strong>${esc(actor.name)}</strong> — ${T("PMP.Pokemon.level")} ${opts.level}</p><p>${lines.join("<br>")}</p></div></div>`,
      whisper: game.users.filter(u => u.isGM).map(u => u.id)
    });
    actor.sheet.render(true);
  }
  return actor;
}

/* ---------------------------------------------------------------- Subir de nível */

/** Sobe 1 nível: aviso de PV, EV, talento, aumento de dano, novos Moves e evolução disponível. */
export async function levelUp(actor) {
  if (actor?.type !== "pokemon") return;
  const from = actor.system.details.level;
  if (from >= 20) return ui.notifications.info(T("PMP.Wizard.maxLevel"));
  const to = from + 1;
  const hpBefore = actor.system.attributes.hp.max;
  await actor.update({ "system.details.level": to });
  const hpGain = actor.system.attributes.hp.max - hpBefore;
  if (hpGain > 0) await actor.update({ "system.attributes.hp.value": actor.system.attributes.hp.value + hpGain });

  const notes = [`${T("PMP.Trainer.hp")} +${hpGain}`];
  if (evPointsAtLevel(to) > evPointsAtLevel(from)) notes.push(T("PMP.Wizard.evPoint"));
  // Talentos (4, 8, 12, 16, 20), com os de níveis anteriores à captura redistribuídos.
  let talents = talentsAtLevel(to, actor.system.details.capturedLevel || null);
  if (talents === 1) notes.push(T("PMP.Wizard.talent"));
  else if (talents > 1) notes.push(T("PMP.PokeFeat.talentsN", { n: talents }));
  // Especialista em Aprendizado (Pesquisador 9): Talento extra no nível 10.
  if (to === 10 && effectsFor(actor.system.trainerActor).extraTalentAt10) { notes.push(T("PMP.ClassFx.extraTalent")); talents += 1; }
  // Corpo (Guru 9): todos os Pokémon podem aprender o talento Incansável no nível 10.
  if (to === 10 && game.settings.get(SYSTEM_ID, "autoClassEffects") && feature(actor.system.trainerActor, "corpo")) notes.push(T("PMP.ClassFx.tirelessTalent"));
  if ([5, 10, 17].includes(to)) notes.push(T("PMP.Wizard.damageUp"));
  if ([5, 9, 13, 17].includes(to)) notes.push(T("PMP.Wizard.profUp"));

  const species = actor.system.species.uuid ? await fromUuid(actor.system.species.uuid) : null;
  const newMoves = species ? (species.system.levelMoves[to] ?? []) : [];
  const moveLinks = [];
  for (const n of newMoves) {
    const m = await findCompendiumItem("moves", n);
    moveLinks.push(m ? `@UUID[${m.uuid}]{${n}}` : n);
  }
  if (moveLinks.length) notes.push(`${T("PMP.Wizard.newMoves")}: ${moveLinks.join(", ")}`);
  const evo = species?.system.evolutions.find(e => e.level && e.level <= to);
  if (evo) notes.push(T("PMP.Wizard.canEvolve", { name: evo.to }));

  const content = `<div class="pmp-chat-card"><header class="pmp-card-header"><img src="${actor.img}" alt=""><div><h3>${esc(actor.name)}</h3><span class="pmp-card-subtitle">${T("PMP.Wizard.levelUpTo", { level: to })}</span></div></header>
    <div class="pmp-card-description"><ul>${notes.map(n => `<li>${n}</li>`).join("")}</ul></div></div>`;
  await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }), content });
  // Escolher os Talentos ganhos agora.
  if (talents && pokemonFeatsOn() && game.settings.get(SYSTEM_ID, "autoLevelUp") && actor.isOwner) await offerTalents(actor, talents);
  if (evo && game.settings.get(SYSTEM_ID, "autoLevelUp")) {
    const ok = await DialogV2.confirm({ window: { title: T("PMP.Wizard.evolveTitle") }, content: `<p>${T("PMP.Wizard.evolveConfirm", { name: actor.name, to: evo.to })}</p>`, rejectClose: false });
    if (ok) await evolve(actor, evo.to);
  }
  return actor;
}

/* ---------------------------------------------------------------- Evolução */

/** Evolui para a espécie `toName` (ou a primeira da lista): PV atuais + 2×nível, novo dado de vida. */
export async function evolve(actor, toName = null) {
  const species = actor.system.species.uuid ? await fromUuid(actor.system.species.uuid) : null;
  const target = toName ?? species?.system.evolutions[0]?.to;
  const next = target ? await findCompendiumItem("species", target) : null;
  if (!next) return ui.notifications.warn(T("PMP.Wizard.evolutionNotFound", { name: target ?? "?" }));
  if (heldKeys(actor).has("everstone")) {
    return ui.notifications.warn(T("PMP.Held.everstone", { name: actor.name, item: heldName(actor, "everstone") }));
  }
  const oldName = actor.name;
  const level = actor.system.details.level;
  const hpValue = actor.system.attributes.hp.value;
  const oldMax = actor.system.attributes.hp.max;
  const oldBonus = actor.system.attributes.hp.bonus;
  const renamed = actor.name === species?.name;
  const ev = Object.fromEntries(Object.entries(actor.system.abilities).map(([k, a]) => [k, a.ev]));
  await actor.applySpecies(next, { keepLevel: true });
  const updates = {};
  for (const [k, v] of Object.entries(ev)) updates[`system.abilities.${k}.ev`] = v;
  if (renamed) updates.name = next.name;
  await actor.update(updates);
  if (game.settings.get(SYSTEM_ID, "autoEvolutionHP")) {
    // Ao evoluir: PV máximos = anteriores + 2×nível; os próximos níveis já usam o novo dado de vida.
    // A diferença para a fórmula da nova espécie fica guardada no bônus de PV.
    const gain = evolutionHPGain(level);
    const computed = actor.system.attributes.hp.max - actor.system.attributes.hp.bonus + oldBonus;
    await actor.update({
      "system.attributes.hp.bonus": oldBonus + (oldMax + gain - computed),
      "system.attributes.hp.value": hpValue + gain
    });
  }
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card"><div class="pmp-card-description"><p>✨ ${T("PMP.Wizard.evolved", { from: esc(oldName), to: esc(next.name) })}</p></div></div>`
  });
  return actor;
}

/* ---------------------------------------------------------------- Captura */

/** Arremessa uma Pokébola do Treinador no alvo (Pokémon selvagem). */
export async function throwPokeball(trainer, { target = null } = {}) {
  target ??= [...game.user.targets][0]?.actor;
  if (!trainer) return ui.notifications.warn(T("PMP.Capture.noTrainer"));
  if (target?.type !== "pokemon") return ui.notifications.warn(T("PMP.Capture.noTarget"));
  // Capture Styler (Patrulheiro): o Pokémon ligado não pode ser capturado.
  const styler = game.settings.get(SYSTEM_ID, "autoClassEffects") ? styledBy(target) : null;
  if (styler) return ui.notifications.warn(T("PMP.ClassFx.styledNoCapture", { name: target.name, trainer: styler.name }));
  const balls = trainer.items.filter(i => i.type === "gear" && i.system.category === "pokeball" && i.system.quantity > 0);
  if (!balls.length) return ui.notifications.warn(T("PMP.Capture.noBalls"));
  const ballOpts = balls.map(b => {
    const bonus = ballBonusFromText(b.system.description.replace(/<[^>]+>/g, " ")) ?? 0;
    return `<option value="${b.id}" data-bonus="${bonus}">${esc(b.name)} (${bonus >= 0 ? "+" : ""}${bonus}) ×${b.system.quantity}</option>`;
  }).join("");
  const statuses = [...target.statuses];
  const adv = captureHasAdvantage(statuses);
  const fx = effectsFor(trainer);
  // Mestre do Tipo: + SAB ou CAR contra Pokémon do tipo escolhido.
  const typeBonus = captureTypeBonus(trainer, target);
  // Razz Berry segurada por um Pokémon do Treinador no combate: +1.
  const razz = razzBonus(trainer);
  // Tenho que Pegar Todos (Colecionador 5): vantagem 1×/descanso longo, mesmo sem status.
  const gottaCatch = fx.captureAdvantageUse
    ? trainer.items.find(i => i.type === "feature" && i.system.identifier === "tenho-que-pegar-todos" && i.system.uses?.value > 0)
    : null;
  const content = `<div class="pmp-wizard">
    <div class="form-group"><label>${T("PMP.Capture.ball")}</label><select name="ball">${ballOpts}</select></div>
    <div class="form-group"><label>${T("PMP.Capture.extraBonus")}</label><input type="number" name="extra" value="0"></div>
    <div class="form-group"><label>${T("PMP.Capture.advantage")}</label><input type="checkbox" name="adv" ${adv ? "checked" : ""}></div>
    ${gottaCatch && !adv ? `<div class="form-group"><label>${esc(gottaCatch.name)} (${gottaCatch.system.uses.value})</label><input type="checkbox" name="gotta"></div>` : ""}
    ${fx.captureProfMult !== 2 || fx.captureAbility ? `<p class="hint">${T("PMP.ClassFx.captureHint", { mult: fx.captureProfMult, cha: fx.captureAbility })}</p>` : ""}
    ${typeBonus ? `<p class="hint">${T("PMP.TrainerOpt.captureType", { bonus: typeBonus })}</p>` : ""}
    ${razz ? `<p class="hint">${T("PMP.Berry.razz")}</p>` : ""}
    <p class="hint">${T("PMP.Capture.hint")}</p></div>`;
  const choice = await DialogV2.prompt({
    window: { title: T("PMP.Capture.throw") }, content, rejectClose: false,
    ok: {
      label: T("PMP.Capture.throw"), icon: "fa-solid fa-circle-dot",
      callback: (ev, button) => {
        const f = button.form.elements;
        const opt = f.ball.selectedOptions[0];
        return { ballId: f.ball.value, bonus: Number(opt.dataset.bonus) || 0, extra: Number(f.extra.value) || 0, adv: f.adv.checked || !!f.gotta?.checked, gotta: !!f.gotta?.checked };
      }
    }
  });
  if (!choice) return null;
  const ball = trainer.items.get(choice.ballId);
  await ball.update({ "system.quantity": ball.system.quantity - 1 });

  if (choice.gotta && gottaCatch) await gottaCatch.update({ "system.uses.value": gottaCatch.system.uses.value - 1 });
  const prof = trainer.system.attributes.prof;
  const bonus = captureBonus({ prof, ballBonus: choice.bonus, misc: choice.extra + fx.captureAbility + typeBonus + razz, profMult: fx.captureProfMult });
  const r = new foundry.dice.Roll(`${d20Term(choice.adv ? 1 : 0)} + ${bonus}`);
  await r.evaluate();
  // Pokémon pescado: CD reduzida em 5/10/15 conforme a vara.
  const reduction = target.getFlag(SYSTEM_ID, "captureDCReduction") ?? 0;
  const dc = captureDC({ sr: target.system.attributes.sr, level: target.system.details.level, hp: target.system.attributes.hp.value }) - reduction;
  const success = r.total >= dc;
  const showDC = game.settings.get(SYSTEM_ID, "showCaptureDC");
  const dcText = showDC ? ` (${T("PMP.Capture.dc")} ${dc})` : "";
  await r.toMessage({
    speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }),
    flavor: `<div class="pmp-roll-flavor"><strong>${T("PMP.Capture.throw")}: ${esc(ball.name)} → ${esc(target.name)}</strong>${dcText}</div>
      <p class="${success ? "pmp-capture-success" : "pmp-fail"}">${T(success ? "PMP.Capture.success" : "PMP.Capture.failure", { name: esc(target.name) })}</p>`
  }, messageOptions());
  if (!showDC) {
    await ChatMessage.implementation.create({
      content: `<p>${T("PMP.Capture.gmDC", { name: esc(target.name), dc, total: r.total })}</p>`,
      whisper: game.users.filter(u => u.isGM).map(u => u.id)
    });
  }
  if (success && (game.user.isGM || target.isOwner)) {
    const update = {
      "system.details.trainer": trainer.id, "system.details.wild": false, "system.details.pokeball": ball.name,
      "system.details.location": "team", "prototypeToken.actorLink": true,
      // Nível da captura: os Talentos de níveis já passados são redistribuídos (Talentos dos Pokémon).
      "system.details.capturedLevel": target.system.details.capturedLevel || target.system.details.level,
      ownership: { ...target.ownership, ...Object.fromEntries(Object.entries(trainer.ownership).filter(([k]) => k !== "default")) }
    };
    // Comandante (2): +1 de Lealdade nos Pokémon capturados.
    if (fx.captureLoyalty) update["system.details.loyalty"] = Math.min(3, (target.system.details.loyalty ?? 0) + fx.captureLoyalty);
    await target.update(update);
    // Especialista em Captura (Colecionador 9): curado de status e com saúde plena.
    if (fx.captureHeal) await target.pokemonCenter();
    // Ataques Disciplinados (Colecionador 15): rola a Natureza de novo e escolhe.
    if (game.settings.get(SYSTEM_ID, "autoClassEffects") && feature(trainer, "ataques-disciplinados")) await rerollNature(target);
    const notes = [];
    if (fx.captureLoyalty) notes.push(T("PMP.ClassFx.loyaltyUp"));
    if (fx.captureHeal) notes.push(T("PMP.ClassFx.healed"));
    if (notes.length) await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }), content: `<p>${esc(target.name)}: ${notes.join(" · ")}</p>` });
    // Alola (Uma Conexão Diferente): teste de CAR contra a mesma CD = +1 de Lealdade.
    await alolaBond(trainer, target, dc);
  } else if (!success && await ballFetch(trainer, ball)) {
    // Ball Fetch: o Pokémon em campo busca a Pokébola.
  } else if (!success && fx.ballRecovery) {
    // Tenho que Pegar Todos (Colecionador 5): d4 = 4 recupera a Pokébola.
    const d4 = await roll("1d4");
    const back = d4.total === 4;
    if (back) await ball.update({ "system.quantity": ball.system.quantity + 1 });
    await d4.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }), flavor: T(back ? "PMP.ClassFx.ballBack" : "PMP.ClassFx.ballLost", { ball: esc(ball.name) }) });
  }
  return { success, total: r.total, dc };
}

/** Nova Natureza no d20; o jogador escolhe entre a atual e a nova. */
async function rerollNature(pokemon) {
  const r = await roll("1d20");
  const next = NATURES[r.total - 1];
  const current = NATURES.find(n => n.key === pokemon.system.details.nature);
  if (!next || next.key === current?.key) return;
  const keep = await DialogV2.wait({
    window: { title: T("PMP.ClassFx.natureReroll") }, rejectClose: false,
    content: `<p>${T("PMP.ClassFx.natureRerollAsk", { name: esc(pokemon.name), roll: r.total })}</p>`,
    buttons: [
      { action: "current", label: current?.name ?? "—", icon: "fa-solid fa-rotate-left" },
      { action: "new", label: next.name, icon: "fa-solid fa-dice-d20", default: true }
    ]
  });
  if (keep === "new") await pokemon.update({ "system.details.nature": next.key });
}

/* ---------------------------------------------------------------- XP */

/**
 * Distribui XP por derrotar Pokémon (tabela SR × nível) entre os Pokémon escolhidos.
 * Captura dá 1/5. O Mestre pode editar o total antes.
 */
export async function distributeXP({ defeated = [], recipients = [], capture = false } = {}) {
  let total = defeated.reduce((sum, a) => sum + xpForDefeat(a.system.attributes.sr, a.system.details.level), 0);
  if (capture) total = captureXP(total);
  if (!recipients.length) recipients = canvas?.tokens?.controlled.map(t => t.actor).filter(a => a?.type === "pokemon") ?? [];
  const rows = recipients.map(a => `<label><input type="checkbox" name="r" value="${a.uuid}" checked> ${esc(a.name)} (${a.system.details.xp} XP)</label>`).join("");
  const content = `<div class="pmp-wizard">
    <div class="form-group"><label>${T("PMP.XP.total")}</label><input type="number" name="total" value="${total}" min="0"></div>
    <div class="form-group"><label>${T("PMP.XP.mode")}</label><select name="mode"><option value="split">${T("PMP.XP.split")}</option><option value="each">${T("PMP.XP.each")}</option></select></div>
    <div class="pmp-xp-recipients">${rows || `<p class="hint">${T("PMP.XP.selectTokens")}</p>`}</div></div>`;
  const res = await DialogV2.prompt({
    window: { title: T("PMP.XP.title") }, content, rejectClose: false,
    ok: {
      label: T("PMP.XP.give"), icon: "fa-solid fa-star",
      callback: (ev, button) => {
        const f = button.form;
        return { total: Number(f.elements.total.value) || 0, mode: f.elements.mode.value, uuids: [...f.querySelectorAll("input[name=r]:checked")].map(i => i.value) };
      }
    }
  });
  if (!res?.uuids.length) return;
  const each = res.mode === "split" ? Math.floor(res.total / res.uuids.length) : res.total;
  const lines = [];
  for (const uuid of res.uuids) {
    const a = await fromUuid(uuid);
    if (!a) continue;
    const gain = luckyEggXP(heldKeys(a), each);
    const xp = a.system.details.xp + gain;
    await a.update({ "system.details.xp": xp });
    const lv = pokemonLevelFromXP(xp);
    lines.push(`${esc(a.name)}: +${gain} XP${gain !== each ? ` (${esc(heldName(a, "lucky-egg"))})` : ""}${lv > a.system.details.level ? ` — ${T("PMP.Pokemon.canLevelUp", { level: lv })}` : ""}`);
  }
  await ChatMessage.implementation.create({ content: `<div class="pmp-chat-card"><div class="pmp-card-description"><p><strong>${T("PMP.XP.title")}</strong></p><p>${lines.join("<br>")}</p></div></div>` });
}

export { XP_BY_SR };

/* ---------------------------------------------------------------- Criação de Treinador */

async function packOptions(packName) {
  const pack = game.packs.get(`${SYSTEM_ID}.${packName}`);
  if (!pack) return "";
  const idx = await pack.getIndex();
  return [...idx].sort((a, b) => a.name.localeCompare(b.name)).map(e => `<option value="${e.uuid ?? `Compendium.${SYSTEM_ID}.${packName}.Item.${e._id}`}">${esc(e.name)}</option>`).join("");
}

/**
 * Criação de Treinador: Região, Origem e Especialização (dos compêndios), ₽ inicial
 * (1000 + 100 × 4d4) e Pokémon inicial (não evoluído, SR ≤ 1/2).
 */
export async function createTrainer(actor = null) {
  const [regions, origins, specs] = await Promise.all([packOptions("regions"), packOptions("origins"), packOptions("specializations")]);
  const speciesPack = game.packs.get(`${SYSTEM_ID}.species`);
  const idx = speciesPack ? await speciesPack.getIndex({ fields: ["system.sr", "system.stage"] }) : [];
  const starters = [...idx].filter(e => (e.system?.sr ?? 9) <= 0.5 && (e.system?.stage ?? 1) <= 1)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(e => `<option value="${e._id}">${esc(e.name)}</option>`).join("");
  const content = `<div class="pmp-wizard">
    ${actor ? "" : `<div class="form-group"><label>${T("PMP.Wizard.name")}</label><input type="text" name="name" value=""></div>`}
    <div class="form-group"><label>${T("TYPES.Item.region")}</label><select name="region"><option value="">—</option>${regions}</select></div>
    <div class="form-group"><label>${T("TYPES.Item.origin")}</label><select name="origin"><option value="">—</option>${origins}</select></div>
    <div class="form-group"><label>${T("TYPES.Item.specialization")}</label><select name="spec"><option value="">—</option>${specs}</select></div>
    <div class="form-group"><label>${T("PMP.Wizard.starter")}</label><select name="starter"><option value="">—</option>${starters}</select></div>
    <div class="form-group"><label>${T("PMP.Wizard.rollMoney")}</label><input type="checkbox" name="money" checked></div>
    <p class="hint">${T("PMP.Wizard.trainerHint")}</p></div>`;
  const res = await DialogV2.prompt({
    window: { title: T("PMP.Wizard.trainerTitle") }, content, rejectClose: false, position: { width: 480 },
    ok: {
      label: T("PMP.Wizard.create"), icon: "fa-solid fa-user-plus",
      callback: (ev, b) => {
        const f = b.form.elements;
        return { name: f.name?.value, region: f.region.value, origin: f.origin.value, spec: f.spec.value, starter: f.starter.value, money: f.money.checked };
      }
    }
  });
  if (!res) return null;
  actor ??= await Actor.implementation.create({ name: res.name || T("TYPES.Actor.trainer"), type: "trainer" });
  const docs = [];
  for (const uuid of [res.region, res.origin, res.spec]) {
    if (!uuid) continue;
    const doc = await fromUuid(uuid);
    if (doc) docs.push(doc);
  }
  if (docs.length) await addTrainerItems(actor, docs, { confirm: false });
  // Origem Nobre: começa com o valor máximo (₽2.600) em vez de rolar.
  const fixedMoney = docs.map(d => d.flags?.[SYSTEM_ID]?.grants?.startingMoney).find(Boolean);
  if (res.money && fixedMoney) {
    await actor.update({ "system.currency.pokedollars": fixedMoney });
  } else if (res.money) {
    const r = await roll("4d4");
    const money = 1000 + 100 * r.total;
    await actor.update({ "system.currency.pokedollars": money });
    await r.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor }), flavor: T("PMP.Wizard.moneyRolled", { money }) });
  }
  if (res.starter && speciesPack) {
    const species = await speciesPack.getDocument(res.starter);
    const starter = await generatePokemon({ species, level: 1, trainer: actor });
    if (starter) await starter.update({ ownership: actor.ownership, "system.details.loyalty": 1, [`flags.${SYSTEM_ID}.starter`]: true });
  }
  actor.sheet.render(true);
  return actor;
}
