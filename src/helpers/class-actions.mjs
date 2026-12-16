/**
 * Ações das Habilidades de Classe que precisam de escolhas: usar pela ficha (Coração Puro, Alegria,
 * Analista, Capture Styler, Tutor Mestre…) e efeitos ao ganhar a Habilidade (Comandante, Pesquisador,
 * Muitas Faces, Corpo). Tudo respeita a configuração "autoClassEffects".
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  POOLS, strategicTier, STYLER_DC, stylerHours, bodyPassives, manyFacesValid, nextLevelMoves,
  pokedexRewards, POKEDEX_REWARDS
} from "../rules/trainer-classes.mjs";
import { NATURES } from "../rules/pokemon.mjs";
import { ownerUpdate } from "./socket.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const enabled = () => game.settings.get(SYSTEM_ID, "autoClassEffects");
const Dialog = () => foundry.applications.api.DialogV2;
const MAX_TEAM = 6;

/* -------------------------------------------- */
/*  Utilidades                                  */
/* -------------------------------------------- */

/** Habilidade (feature) do ator pelo identificador. */
export function feature(actor, id) {
  return actor?.items?.find(i => i.type === "feature" && i.system.identifier === id) ?? null;
}

/** Todos os Pokémon do Treinador (equipe primeiro). */
export function pokemonOf(trainer, { teamOnly = false } = {}) {
  if (!trainer) return [];
  const all = (game.actors ?? []).filter(a => a.type === "pokemon" && a.system.details.trainer === trainer.id);
  const team = all.filter(a => a.system.details.location === "team");
  return teamOnly ? team : [...team, ...all.filter(a => a.system.details.location !== "team")];
}

/**
 * Reserva de pontos de uma reação (POOLS): o item que guarda os usos, se o Treinador tem a Habilidade.
 * @returns {{item: Item, value: number, cost: number|null}|null}
 */
export function pool(trainer, key) {
  const def = POOLS[key];
  if (!def || !trainer || !enabled()) return null;
  if (!feature(trainer, def.feature)) return null;
  const item = feature(trainer, def.pool);
  if (!item) return null;
  return { item, value: item.system.uses?.value ?? 0, cost: def.cost };
}

/** Gasta pontos da reserva. */
export async function spend(item, amount) {
  const value = item.system.uses?.value ?? 0;
  if (amount > value) {
    ui.notifications.warn(T("PMP.ClassFx.notEnough", { name: item.name, value }));
    return false;
  }
  await item.update({ "system.uses.value": value - amount });
  return true;
}

async function say(actor, html, { rolls = [], whisper = null } = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-class-action">${html}</div>`,
    rolls, ...(whisper ? { whisper } : {})
  });
}

async function roll(formula, data = {}) {
  const r = new foundry.dice.Roll(formula, data);
  await r.evaluate();
  return r;
}

const _index = new Map();
/** Documento do compêndio pelo nome. */
export async function compendiumByName(packName, name) {
  const pack = game.packs.get(`${SYSTEM_ID}.${packName}`);
  if (!pack || !name) return null;
  if (!_index.has(packName)) _index.set(packName, await pack.getIndex());
  const entry = _index.get(packName).find(e => e.name.toLowerCase() === name.toLowerCase());
  return entry ? pack.getDocument(entry._id) : null;
}

/** Alvos atuais do usuário. */
const targets = () => [...(game.user.targets ?? [])].map(t => t.actor).filter(Boolean);

/**
 * Janela para escolher Pokémon (rádio ou caixas). Pré-seleciona os alvos atuais.
 * @returns {Promise<Actor[]|null>}
 */
export async function choosePokemon(list, { title, multi = false, max = MAX_TEAM, hint = "", checkedAll = false } = {}) {
  if (!list.length) {
    ui.notifications.warn(T("PMP.ClassFx.noPokemon"));
    return null;
  }
  const targeted = new Set(targets().map(a => a.id));
  const type = multi ? "checkbox" : "radio";
  const rows = list.map((a, i) => {
    const hp = a.system.attributes.hp;
    const checked = multi ? (checkedAll ? i < max : targeted.has(a.id)) : (targeted.has(a.id) || (!targeted.size && i === 0));
    return `<label class="pmp-choice"><input type="${type}" name="mon" value="${a.id}" ${checked ? "checked" : ""}> ${esc(a.name)} <small>(${hp.value}/${hp.max} PV)</small></label>`;
  }).join("");
  const ids = await Dialog().prompt({
    window: { title }, rejectClose: false,
    content: `<div class="pmp-wizard">${hint ? `<p class="hint">${hint}</p>` : ""}${rows}</div>`,
    ok: { label: T("PMP.Grants.confirm"), callback: (ev, b) => [...b.form.querySelectorAll("input[name=mon]:checked")].map(i => i.value) }
  });
  if (!ids?.length) return null;
  if (multi && ids.length > max) {
    ui.notifications.warn(T("PMP.ClassFx.tooMany", { max }));
    return null;
  }
  return ids.map(id => game.actors.get(id)).filter(Boolean);
}

/** Escolha simples numa lista de opções {value, label}. */
async function chooseOption(title, options, { hint = "" } = {}) {
  if (!options.length) return null;
  const opts = options.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
  return Dialog().prompt({
    window: { title }, rejectClose: false,
    content: `<div class="pmp-wizard">${hint ? `<p class="hint">${hint}</p>` : ""}<div class="form-group"><select name="opt">${opts}</select></div></div>`,
    ok: { label: T("PMP.Grants.confirm"), callback: (ev, b) => b.form.elements.opt.value }
  });
}

/** Documento da espécie do Pokémon. */
async function speciesOf(pokemon) {
  const uuid = pokemon?.system?.species?.uuid;
  return uuid ? fromUuid(uuid) : null;
}

/** Cria um Move do compêndio no Pokémon (temporário: "use" some após usar; "longRest" no descanso longo). */
export async function grantMove(pokemon, name, { temp = null, known = true, source = "" } = {}) {
  const doc = await compendiumByName("moves", name);
  if (!doc) {
    ui.notifications.warn(T("PMP.ClassFx.moveNotFound", { name }));
    return null;
  }
  const data = doc.toObject();
  delete data._id;
  data.system.known = known;
  if (temp) foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.tempMove`, { until: temp, source });
  const [item] = await pokemon.createEmbeddedDocuments("Item", [data]);
  return item;
}

/* -------------------------------------------- */
/*  Uso pela ficha                              */
/* -------------------------------------------- */

/**
 * Ações por identificador. Retornam:
 *  {handled: true} — a ação fez tudo (inclusive gastar usos);
 *  {cancelled: true} — desistiu; null — segue o uso normal (card + fórmula).
 */
export const USE_HANDLERS = {
  "coracao-puro": pureHeart,
  "espirito-de-cura": healingSpirit,
  "alegria": joy,
  "analista": analyst,
  "preparacao-estrategica": strategicPrep,
  "conexao-profunda": captureStyler,
  "ligacao-forte": strongBond,
  "mostre-me-o-que-voce-tem": showMe,
  "tutor-mestre": masterTutor,
  "troca-de-habilidade": abilitySwap,
  "prepare-se-para-lutar": copyMeowth,
  "ritmo-de-combate": combatRhythm,
  "muitas-faces": item => manyFaces(item.actor, item).then(r => r ?? { cancelled: true })
};

export async function runUseHandler(item) {
  const fn = USE_HANDLERS[item.system.identifier];
  if (!fn || !enabled()) return null;
  return fn(item);
}

const consumeOne = item => item.update({ "system.uses.value": Math.max(0, (item.system.uses?.value ?? 0) - 1) });

/** Coração Puro (Enfermeiro 5): cura qualquer quantidade da reserva (nível × 5). */
async function pureHeart(item) {
  const trainer = item.actor;
  const left = item.system.uses?.value ?? 0;
  const list = [...new Set([...targets(), trainer, ...pokemonOf(trainer, { teamOnly: true })])].filter(a => a.system?.attributes?.hp);
  const opts = list.map(a => `<option value="${a.uuid}">${esc(a.name)} (${a.system.attributes.hp.value}/${a.system.attributes.hp.max})</option>`).join("");
  const res = await Dialog().prompt({
    window: { title: item.name }, rejectClose: false,
    content: `<div class="pmp-wizard">
      <div class="form-group"><label>${T("PMP.ClassFx.target")}</label><select name="who">${opts}</select></div>
      <div class="form-group"><label>${T("PMP.ClassFx.amount", { left })}</label><input type="number" name="amount" min="1" max="${left}" value="${Math.min(left, 10)}"></div></div>`,
    ok: { label: T("PMP.ClassFx.heal"), callback: (ev, b) => ({ uuid: b.form.elements.who.value, amount: Number(b.form.elements.amount.value) || 0 }) }
  });
  if (!res || res.amount <= 0) return { cancelled: true };
  const target = await fromUuid(res.uuid);
  const amount = Math.min(res.amount, left);
  if (!target || !(await spend(item, amount))) return { cancelled: true };
  const hp = target.system.attributes.hp;
  await ownerUpdate(target, { "system.attributes.hp.value": Math.min(hp.max, hp.value + amount) });
  await say(trainer, `<p>${T("PMP.ClassFx.pureHeart", { name: esc(target.name), amount, source: esc(item.name) })}</p>`);
  return { handled: true };
}

/** Espírito de Cura (Enfermeiro 9): fora de combate, 1 PV para um Pokémon desmaiado. */
async function healingSpirit(item) {
  if (game.combat?.started) ui.notifications.warn(T("PMP.ClassFx.outOfCombat"));
  const fainted = pokemonOf(item.actor).filter(a => a.system.attributes.hp.value <= 0);
  const [mon] = (await choosePokemon(fainted, { title: item.name })) ?? [];
  if (!mon) return { cancelled: true };
  await consumeOne(item);
  await mon.update({ "system.attributes.hp.value": 1 });
  await say(item.actor, `<p>${T("PMP.ClassFx.revived", { name: esc(mon.name) })}</p>`);
  return { handled: true };
}

/** Alegria (Enfermeiro 15): Centro Pokémon para até 6 Pokémon. */
async function joy(item) {
  const list = await choosePokemon(pokemonOf(item.actor), { title: item.name, multi: true, max: MAX_TEAM, checkedAll: true });
  if (!list) return { cancelled: true };
  await consumeOne(item);
  for (const mon of list) await mon.pokemonCenter();
  await say(item.actor, `<p>${T("PMP.ClassFx.joy", { names: esc(list.map(a => a.name).join(", ")) })}</p>`);
  return { handled: true };
}

/** Lista guardada no Treinador (analisados, estudados, Capture Styler). */
const listFlag = (trainer, key) => trainer?.getFlag(SYSTEM_ID, key) ?? [];

/** Analista (Pesquisador 5): Investigação CD 12 → nível, Passiva e Natureza; aliados +2 na CA e resistências contra ele. */
async function analyst(item) {
  const trainer = item.actor;
  const [target] = targets();
  if (!target) {
    ui.notifications.warn(T("PMP.ClassFx.needTarget"));
    return { cancelled: true };
  }
  const r = await trainer.rollSkill("inv");
  if (!r) return { cancelled: true };
  await consumeOne(item);
  if (r.total < 12) {
    await say(trainer, `<p class="pmp-fail">${T("PMP.ClassFx.analystFail", { name: esc(target.name), total: r.total })}</p>`);
    return { handled: true };
  }
  await trainer.setFlag(SYSTEM_ID, "analyzed", [...new Set([...listFlag(trainer, "analyzed"), target.uuid])]);
  const passives = target.items.filter(i => i.type === "pokemonAbility").map(i => i.name).join(", ") || "—";
  const nature = NATURES.find(n => n.key === target.system.details?.nature)?.name ?? "—";
  await say(trainer, `<p>${T("PMP.ClassFx.analystOk", { name: esc(target.name) })}</p>`);
  await say(trainer, `<p><strong>${esc(target.name)}</strong> — ${T("PMP.Pokemon.level")} ${target.system.details?.level ?? "?"}; ${T("PMP.ClassFx.passives")}: ${esc(passives)}; ${T("PMP.Pokemon.nature")}: ${esc(nature)}</p>`,
    { whisper: [game.user.id, ...game.users.filter(u => u.isGM).map(u => u.id)] });
  return { handled: true };
}

/** Preparação Estratégica (Pesquisador 15): Investigação; 15+ → +2 ataque, dano e margem de crítico contra o alvo. */
async function strategicPrep(item) {
  const trainer = item.actor;
  const r = await trainer.rollSkill("inv");
  if (!r) return { cancelled: true };
  const tier = strategicTier(r.total);
  const lines = [T(`PMP.ClassFx.strategic.${tier}`)];
  if (tier >= 15) {
    const [target] = targets();
    if (target) {
      await trainer.setFlag(SYSTEM_ID, "studied", [...new Set([...listFlag(trainer, "studied"), target.uuid])]);
      lines.push(T("PMP.ClassFx.studied", { name: esc(target.name) }));
    } else lines.push(T("PMP.ClassFx.studiedNoTarget"));
  }
  if (item.system.uses?.hasUses) await consumeOne(item);
  await say(trainer, `<p><strong>${esc(item.name)}</strong> (${r.total})</p><p>${lines.join("<br>")}</p>`);
  return { handled: true };
}

/** Conexão Profunda (Patrulheiro 5): Capture Styler — Adestrar Animais contra CD pela atitude. */
async function captureStyler(item) {
  const trainer = item.actor;
  const [target] = targets();
  if (target?.type !== "pokemon") {
    ui.notifications.warn(T("PMP.ClassFx.needTarget"));
    return { cancelled: true };
  }
  const attitude = await chooseOption(item.name, Object.entries(STYLER_DC).map(([k, dc]) => ({ value: k, label: `${T(`PMP.ClassFx.attitude.${k}`)} (${T("PMP.Move.dc")} ${dc})` })),
    { hint: T("PMP.ClassFx.stylerHint") });
  if (!attitude) return { cancelled: true };
  const r = await trainer.rollSkill("ani");
  if (!r) return { cancelled: true };
  if (item.system.uses?.hasUses) await consumeOne(item);
  const hours = stylerHours(r.total, STYLER_DC[attitude]);
  if (!hours) {
    await say(trainer, `<p class="pmp-fail">${T("PMP.ClassFx.stylerFail", { name: esc(target.name) })}</p>`);
    return { handled: true };
  }
  const until = (game.time?.worldTime ?? 0) + hours * 3600;
  const list = listFlag(trainer, "styler").filter(s => s.uuid !== target.uuid);
  await trainer.setFlag(SYSTEM_ID, "styler", [...list, { uuid: target.uuid, until }]);
  await say(trainer, `<p class="pmp-capture-success">${T("PMP.ClassFx.stylerOk", { name: esc(target.name), hours })}</p>`);
  return { handled: true };
}

/** Pokémon ligado por algum Capture Styler (não pode ser capturado). */
export function styledBy(pokemon) {
  const now = game.time?.worldTime ?? 0;
  return (game.actors ?? []).find(a => a.type !== "pokemon"
    && (a.getFlag(SYSTEM_ID, "styler") ?? []).some(s => s.uuid === pokemon.uuid && s.until > now)) ?? null;
}

/** Ligação Forte (Patrulheiro 9): Adestrar Animais com proficiência dobrada, ou criar vínculo (2 por descanso longo). */
async function strongBond(item) {
  const trainer = item.actor;
  const choice = await Dialog().wait({
    window: { title: item.name }, rejectClose: false,
    content: `<p>${T("PMP.ClassFx.bondHint")}</p>`,
    buttons: [
      { action: "calm", label: T("PMP.ClassFx.bondCalm"), icon: "fa-solid fa-hand-holding-heart", default: true },
      { action: "bond", label: T("PMP.ClassFx.bondCreate"), icon: "fa-solid fa-link" },
      { action: "whistle", label: T("PMP.Narrative.whistle"), icon: "fa-solid fa-bullhorn" }
    ]
  });
  if (!choice) return { cancelled: true };
  if (choice === "whistle") return whistle(item);
  if (choice === "calm") {
    const skill = trainer.system.skills.ani;
    const mod = trainer.system.abilities[skill.ability].mod;
    const prof = trainer.system.attributes.prof;
    const r = await roll(`1d20 + ${mod} + ${2 * prof}${skill.bonus ? ` + ${skill.bonus}` : ""}`);
    await r.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }), flavor: `<div class="pmp-roll-flavor"><strong>${esc(item.name)}: ${T("PMP.Skill.ani")} (${T("PMP.ClassFx.doubleProf")})</strong></div>` });
    return { handled: true };
  }
  if ((item.system.uses?.value ?? 1) <= 0) {
    ui.notifications.warn(T("PMP.Item.noUses", { name: item.name }));
    return { cancelled: true };
  }
  const [mon] = (await choosePokemon(pokemonOf(trainer), { title: item.name })) ?? [];
  if (!mon) return { cancelled: true };
  if (item.system.uses?.hasUses) await consumeOne(item);
  await say(trainer, `<p>${T("PMP.ClassFx.bonded", { name: esc(mon.name) })}</p>`);
  return { handled: true };
}

/**
 * Assobio da Ligação Forte: chama os Pokémon do Treinador fora da Pokébola a até 200 m. Os que estão
 * na cena e no raio são listados (com a distância) e marcados no mapa; o Mestre narra a chegada.
 */
const WHISTLE_RANGE = 200;
async function whistle(item) {
  const trainer = item.actor;
  const { pokemonAround } = await import("./abilities.mjs");
  const mine = pokemonAround(trainer).filter(p => p.actor.system.details.trainer === trainer.id && p.distance <= WHISTLE_RANGE);
  const list = mine.length
    ? `<ul>${mine.map(p => `<li>${esc(p.actor.name)} (${Math.round(p.distance * 10) / 10} m)</li>`).join("")}</ul>`
    : `<p class="hint">${T("PMP.Narrative.whistleNone")}</p>`;
  await say(trainer, `<p>${T("PMP.Narrative.whistleCall", { name: esc(trainer.name), range: WHISTLE_RANGE })}</p>${list}`);
  for (const p of mine) {
    for (const tok of p.actor.getActiveTokens()) canvas.ping?.(tok.center, { style: "pulse" });
  }
  return { handled: true };
}

/** Mostre-Me o Que Você Tem (Comandante 9): Move de Nível Superior (1/descanso curto). Dano Dobrado fica no dano. */
async function showMe(item) {
  const trainer = item.actor;
  const [mon] = (await choosePokemon(pokemonOf(trainer, { teamOnly: true }), { title: item.name, hint: T("PMP.ClassFx.showMeHint") })) ?? [];
  if (!mon) return { cancelled: true };
  const species = await speciesOf(mon);
  const known = mon.items.filter(i => i.type === "move").map(i => i.name);
  const list = nextLevelMoves(species?.system?.levelMoves ?? {}, mon.system.details.level, known);
  const name = await chooseOption(item.name, list.map(n => ({ value: n, label: n })), { hint: T("PMP.ClassFx.higherMove") });
  if (!name) return { cancelled: true };
  await consumeOne(item);
  const move = await grantMove(mon, name, { temp: "use", source: item.name });
  if (move) await say(trainer, `<p>${T("PMP.ClassFx.tempMove", { name: esc(mon.name), move: esc(move.name) })}</p>`);
  return { handled: true };
}

/** Tutor Mestre (Mentor 15): ensinar um Move de TM ou aprimorar um Move até o descanso longo. */
async function masterTutor(item) {
  const trainer = item.actor;
  const mons = [...new Set([...targets().filter(a => a.type === "pokemon"), ...pokemonOf(trainer)])];
  const [mon] = (await choosePokemon(mons, { title: item.name })) ?? [];
  if (!mon) return { cancelled: true };
  const mode = await Dialog().wait({
    window: { title: item.name }, rejectClose: false,
    content: `<p>${T("PMP.ClassFx.tutorHint")}</p>`,
    buttons: [
      { action: "teach", label: T("PMP.ClassFx.tutorTeach"), icon: "fa-solid fa-chalkboard-user", default: true },
      { action: "enhance", label: T("PMP.ClassFx.tutorEnhance"), icon: "fa-solid fa-arrow-up-right-dots" }
    ]
  });
  if (!mode) return { cancelled: true };
  const known = new Set(mon.items.filter(i => i.type === "move").map(i => i.name.toLowerCase()));
  if (mode === "teach") {
    const species = await speciesOf(mon);
    const list = (species?.system?.tms ?? []).filter(n => !known.has(n.toLowerCase()));
    const name = await chooseOption(item.name, list.map(n => ({ value: n, label: n })));
    if (!name) return { cancelled: true };
    await consumeOne(item);
    const move = await grantMove(mon, name, { temp: "longRest", source: item.name });
    if (move) await say(trainer, `<p>${T("PMP.ClassFx.taught", { name: esc(mon.name), move: esc(move.name) })}</p>`);
    return { handled: true };
  }
  const moves = mon.items.filter(i => i.type === "move" && i.system.known && i.system.hasDamage);
  const id = await chooseOption(item.name, moves.map(m => ({ value: m.id, label: m.name })));
  if (!id) return { cancelled: true };
  await consumeOne(item);
  const move = mon.items.get(id);
  await ownerUpdate(move, { [`flags.${SYSTEM_ID}.enhanced`]: { source: item.name } });
  await say(trainer, `<p>${T("PMP.ClassFx.enhanced", { name: esc(mon.name), move: esc(move.name) })}</p>`);
  return { handled: true };
}

/** Troca de Habilidade (Versátil 15): um Talento para todos os Pokémon até o próximo descanso longo. */
async function abilitySwap(item) {
  const trainer = item.actor;
  const mons = pokemonOf(trainer);
  if (!mons.length) {
    ui.notifications.warn(T("PMP.ClassFx.noPokemon"));
    return { cancelled: true };
  }
  const { pickCompendiumItem } = await import("./trainer-items.mjs");
  const uuid = await pickCompendiumItem("feat", mons[0]);
  if (!uuid || uuid === "blank") return { cancelled: true };
  const feat = await fromUuid(uuid);
  if (!feat) return { cancelled: true };
  for (const mon of mons) {
    const old = mon.items.filter(i => i.getFlag(SYSTEM_ID, "sharedTalent") === trainer.id).map(i => i.id);
    if (old.length) await mon.deleteEmbeddedDocuments("Item", old);
    if (mon.items.some(i => i.type === "feat" && i.name === feat.name)) continue;
    const data = feat.toObject();
    delete data._id;
    foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.sharedTalent`, trainer.id);
    await mon.createEmbeddedDocuments("Item", [data]);
  }
  await trainer.setFlag(SYSTEM_ID, "sharedTalent", uuid);
  await say(trainer, `<p>${T("PMP.ClassFx.sharedTalent", { feat: esc(feat.name) })}</p>`);
  return { handled: true };
}

/** Prepare-se para Lutar (Capanga 15): 5 Pontos Sombrios → um Pokémon invoca Me First. */
async function copyMeowth(item) {
  const trainer = item.actor;
  const p = pool(trainer, "meFirst");
  if (!p) return null;
  if (p.value < p.cost) {
    ui.notifications.warn(T("PMP.ClassFx.notEnough", { name: p.item.name, value: p.value }));
    return { cancelled: true };
  }
  const [mon] = (await choosePokemon(pokemonOf(trainer, { teamOnly: true }), { title: item.name })) ?? [];
  if (!mon) return { cancelled: true };
  if (!(await spend(p.item, p.cost))) return { cancelled: true };
  const move = await grantMove(mon, "Me First", { temp: "use", source: item.name });
  if (move) await say(trainer, `<p>${T("PMP.ClassFx.tempMove", { name: esc(mon.name), move: esc(move.name) })}</p>`);
  return { handled: true };
}

/** Ritmo de Combate (Ás 9): +1d6 na iniciativa do Treinador ou de um Pokémon dele no combate. */
async function combatRhythm(item) {
  const trainer = item.actor;
  const combat = game.combat;
  if (!combat) return null;
  const mine = combat.combatants.filter(c => c.actor && (c.actor.id === trainer.id || c.actor.system?.details?.trainer === trainer.id) && c.initiative !== null);
  if (!mine.length) return null;
  const id = mine.length === 1 ? mine[0].id
    : await chooseOption(item.name, mine.map(c => ({ value: c.id, label: `${c.name} (${c.initiative})` })));
  const c = combat.combatants.get(id);
  if (!c) return { cancelled: true };
  await consumeOne(item);
  const r = await roll("1d6");
  await ownerUpdate(c, { initiative: (c.initiative ?? 0) + r.total });
  await r.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }), flavor: `<div class="pmp-roll-flavor"><strong>${esc(item.name)}</strong>: ${T("PMP.ClassFx.initiative", { name: esc(c.name), value: (c.initiative ?? 0) + r.total })}</div>` });
  return { handled: true };
}

/* -------------------------------------------- */
/*  Ao ganhar a Habilidade                      */
/* -------------------------------------------- */

/** Chamado depois de criar uma Habilidade no Treinador (addTrainerItems / sync da Classe). */
export async function onFeatureCreated(actor, item) {
  if (item.type !== "feature" || !enabled() || !actor?.isOwner) return;
  switch (item.system.identifier) {
    case "comandante": return commanderStarter(actor);
    case "pesquisador": return researcherStarter(actor);
    case "muitas-faces": return manyFaces(actor, item);
    case "corpo": for (const mon of pokemonOf(actor)) await syncBody(mon); return;
  }
}

/** Pokémon inicial: marcado na criação do Treinador; senão, pergunta. */
async function starterOf(trainer, title) {
  const mons = pokemonOf(trainer);
  const flagged = mons.find(a => a.getFlag(SYSTEM_ID, "starter"));
  if (flagged) return flagged;
  if (!mons.length) return null;
  const [mon] = (await choosePokemon(mons, { title, hint: T("PMP.ClassFx.whichStarter") })) ?? [];
  if (mon) await mon.setFlag(SYSTEM_ID, "starter", true);
  return mon ?? null;
}

/** Comandante (2): Lealdade do inicial vira "Leal" (+3). */
async function commanderStarter(trainer) {
  const mon = await starterOf(trainer, T("PMP.ClassFx.commander"));
  if (!mon) return;
  await mon.update({ "system.details.loyalty": 3 });
  await say(trainer, `<p>${T("PMP.ClassFx.starterLoyal", { name: esc(mon.name) })}</p>`);
}

/** Pesquisador (2): o inicial aprende um Move do próximo nível em que aprenderia Moves. */
async function researcherStarter(trainer) {
  const mon = await starterOf(trainer, T("PMP.ClassFx.researcher"));
  if (!mon) return;
  const species = await speciesOf(mon);
  const known = mon.items.filter(i => i.type === "move").map(i => i.name);
  const list = nextLevelMoves(species?.system?.levelMoves ?? {}, mon.system.details.level, known);
  const name = await chooseOption(T("PMP.ClassFx.researcher"), list.map(n => ({ value: n, label: n })), { hint: T("PMP.ClassFx.researcherHint", { name: esc(mon.name) }) });
  if (!name) return;
  const knownCount = mon.items.filter(i => i.type === "move" && i.system.known).length;
  const move = await grantMove(mon, name, { known: knownCount < 4 });
  if (move) await say(trainer, `<p>${T("PMP.ClassFx.learned", { name: esc(mon.name), move: esc(move.name) })}</p>`);
}

/** Muitas Faces (Versátil 9): duas Habilidades de nível 2 ou uma de 5/9 de outras Classes. */
export async function manyFaces(trainer, item) {
  const already = trainer.items.filter(i => i.getFlag(SYSTEM_ID, "grantedBy") === item.id);
  if (already.length) {
    ui.notifications.info(T("PMP.ClassFx.manyFacesDone", { names: already.map(i => i.name).join(", ") }));
    return { handled: true };
  }
  const pack = game.packs.get(`${SYSTEM_ID}.class-features`);
  if (!pack) return null;
  const myClasses = new Set(trainer.items.filter(i => i.type === "trainerClass").map(i => i.name.toLowerCase()));
  const index = [...await pack.getIndex({ fields: ["system.levelRequirement", "system.origin"] })]
    .filter(e => [2, 5, 9].includes(e.system?.levelRequirement) && !myClasses.has((e.system?.origin ?? "").toLowerCase()))
    .sort((a, b) => (a.system.origin ?? "").localeCompare(b.system.origin ?? "") || a.system.levelRequirement - b.system.levelRequirement);
  const rows = index.map(e => `<label class="pmp-choice"><input type="checkbox" name="f" value="${e._id}" data-level="${e.system.levelRequirement}"> ${esc(e.system.origin)} — ${esc(e.name)} (${e.system.levelRequirement}º)</label>`).join("");
  let picked = null;
  while (!picked) {
    const ids = await Dialog().prompt({
      window: { title: item.name }, rejectClose: false, position: { width: 480, height: 600 },
      content: `<div class="pmp-wizard pmp-scroll"><p class="hint">${T("PMP.ClassFx.manyFacesHint")}</p>${rows}</div>`,
      ok: { label: T("PMP.Grants.confirm"), callback: (ev, b) => [...b.form.querySelectorAll("input[name=f]:checked")].map(i => ({ id: i.value, level: Number(i.dataset.level) })) }
    });
    if (!ids) return { cancelled: true };
    if (manyFacesValid(ids.map(i => i.level))) picked = ids;
    else ui.notifications.warn(T("PMP.ClassFx.manyFacesInvalid"));
  }
  const { resolveGrants } = await import("./grants.mjs");
  const datas = [];
  for (const { id } of picked) {
    const doc = await pack.getDocument(id);
    if (!doc) continue;
    const data = game.items?.fromCompendium ? game.items.fromCompendium(doc) : doc.toObject();
    foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.grantedBy`, item.id);
    const resolved = await resolveGrants(trainer, data);
    if (resolved) datas.push(data);
  }
  const created = await trainer.createEmbeddedDocuments("Item", datas);
  for (const c of created) await onFeatureCreated(trainer, c);
  await say(trainer, `<p>${T("PMP.ClassFx.manyFacesGot", { names: esc(created.map(i => i.name).join(", ")) })}</p>`);
  return { handled: true };
}

/** Corpo (Guru 9): o Pokémon tem as duas Habilidades Passivas não ocultas (ou oculta + uma). */
export async function syncBody(pokemon) {
  const trainer = pokemon?.system?.trainerActor;
  if (!trainer || !feature(trainer, "corpo") || !enabled() || !pokemon.isOwner) return;
  const species = await speciesOf(pokemon);
  const s = species?.system;
  if (!s) return;
  const split = list => (list ?? []).flatMap(n => n.split(" + ").map(x => x.trim()));
  const owned = pokemon.items.filter(i => i.type === "pokemonAbility").map(i => i.name);
  const missing = bodyPassives({ normals: split(s.passives), hidden: split(s.hiddenPassives), owned });
  const datas = [];
  for (const name of missing) {
    const doc = await compendiumByName("abilities", name);
    if (!doc) continue;
    const data = doc.toObject();
    delete data._id;
    foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.grantedBy`, "corpo");
    datas.push(data);
  }
  if (datas.length) await pokemon.createEmbeddedDocuments("Item", datas);
}

/** Pokémon entrou no time do Treinador (captura, ovo, troca): Corpo e Troca de Habilidade. */
export async function onPokemonJoined(pokemon) {
  const trainer = pokemon?.system?.trainerActor;
  if (!trainer || !enabled()) return;
  await syncBody(pokemon);
  const shared = trainer.getFlag(SYSTEM_ID, "sharedTalent");
  if (shared && feature(trainer, "troca-de-habilidade") && pokemon.isOwner
    && !pokemon.items.some(i => i.getFlag(SYSTEM_ID, "sharedTalent") === trainer.id)) {
    const feat = await fromUuid(shared);
    if (feat && !pokemon.items.some(i => i.type === "feat" && i.name === feat.name)) {
      const data = feat.toObject();
      delete data._id;
      foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.sharedTalent`, trainer.id);
      await pokemon.createEmbeddedDocuments("Item", [data]);
    }
  }
}

/* -------------------------------------------- */
/*  Pokédex (Especialista em Captura)           */
/* -------------------------------------------- */

/** A cada 40 espécies capturadas: 2d6 de brindes, criados no inventário. */
export async function pokedexReward(trainer, before, after) {
  if (!enabled() || !feature(trainer, "especialista-em-captura")) return;
  const times = pokedexRewards(before, after);
  const pack = game.packs.get(`${SYSTEM_ID}.items`);
  if (!times || !pack) return;
  const index = [...await pack.getIndex({ fields: ["system.category", "sort"] })];
  for (let n = 0; n < times; n++) {
    const r = await roll("2d6");
    const faces = r.dice[0].results.map(x => x.result);
    const lines = [];
    const datas = [];
    for (const face of faces) {
      const def = POKEDEX_REWARDS[face];
      let candidates = index.filter(e => e.system?.category === def.category);
      if (def.firstN) candidates = candidates.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).slice(0, def.firstN);
      const got = [];
      for (let i = 0; i < def.count && candidates.length; i++) {
        const e = candidates[Math.floor(Math.random() * candidates.length)];
        const doc = await pack.getDocument(e._id);
        if (!doc) continue;
        const data = doc.toObject();
        delete data._id;
        const same = datas.find(d => d.name === data.name);
        if (same) same.system.quantity = (same.system.quantity ?? 1) + 1;
        else datas.push(data);
        got.push(data.name);
      }
      lines.push(`${face}: ${esc(got.join(", "))}`);
    }
    for (const data of datas) {
      const owned = trainer.items.find(i => i.type === "gear" && i.name === data.name);
      if (owned) await owned.update({ "system.quantity": (owned.system.quantity ?? 0) + (data.system.quantity ?? 1) });
      else await trainer.createEmbeddedDocuments("Item", [data]);
    }
    await say(trainer, `<p>${T("PMP.ClassFx.pokedexReward", { count: after })}</p><p>${lines.join("<br>")}</p>`, { rolls: [r] });
  }
}
