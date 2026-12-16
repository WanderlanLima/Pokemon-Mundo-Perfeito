/**
 * Opções do Treinador no Foundry (rules/trainer-options.mjs): opções situacionais na janela de
 * rolagem (1d4 das Especializações, vantagens de Regiões, Origens e Talentos), usos pela ficha
 * (Curandeiro, Análise Estratégica, Rastreador, Alquimista, Metalúrgico, Aura, Brilho Terastal,
 * Jogador de Equipe), Mestre do Tipo e Pequeno Grande nos Pokémon, e o que acaba nos descansos.
 * Configuração "autoTrainerOptions" desliga tudo.
 */
import { SYSTEM_ID } from "../config.mjs";
import {
  situationalOptions, floorNatural, typeMasterEffects, littleBigEffects, healerFormula, metalProtectionFormula,
  TERASTAL_GLOW_METERS, TRACKER_DC, analysisDC, nextEvolutionLevel
} from "../rules/trainer-options.mjs";
import { effectiveness, TYPES } from "../rules/types.mjs";
import { learnableMoves } from "../rules/pokemon.mjs";
import { feature, pokemonOf, spend, choosePokemon, compendiumByName } from "./class-actions.mjs";
import { ownerCall } from "./socket.mjs";
import { NARRATIVE_HANDLERS, narrativeRest } from "./trainer-narrative.mjs";
import { messageOptions } from "./compat.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const Dialog = () => foundry.applications.api.DialogV2;

export const enabled = () => {
  try { return game.settings.get(SYSTEM_ID, "autoTrainerOptions"); } catch { return false; }
};

const targets = () => [...(game.user.targets ?? [])].map(t => t.actor).filter(Boolean);
const typeLabel = t => T(CONFIG.PMP.types[t]?.label ?? t);

/** Item do ator pelo tipo e identificador. */
export function itemOf(actor, type, id) {
  return actor?.items?.find(i => i.type === type && i.system.identifier === id) ?? null;
}

/** Rank da Especialização (0 = não tem). */
export function specRank(actor, id) {
  return itemOf(actor, "specialization", id)?.system.rank ?? 0;
}

/** Treinador de um ator (o próprio, se for Treinador). */
export function trainerOf(actor) {
  if (!actor) return null;
  return actor.type === "pokemon" ? actor.system.trainerActor ?? null : actor;
}

async function say(actor, html, { whisper = null, rolls = [] } = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card">${html}</div>`,
    rolls, ...(whisper ? { whisper } : {})
  }, messageOptions());
}

const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);

/* -------------------------------------------- */
/*  Janela de rolagem                           */
/* -------------------------------------------- */

/** Itens do ator no formato que as regras esperam. */
function optionItems(actor) {
  return (actor?.items ?? []).filter(i => ["specialization", "region", "origin", "feat", "feature"].includes(i.type)).map(i => ({
    type: i.type, identifier: i.system.identifier, rank: i.system.rank ?? 1,
    uses: i.system.uses?.hasUses ? i.system.uses.value : null,
    environment: i.system.benefits?.environment ?? "",
    advUsed: !!i.getFlag?.(SYSTEM_ID, "advUsed")
  }));
}

/** Tipo de rolagem a partir das flags do d20Roll. */
function rollKind(actor, flags = {}) {
  if (!["skill", "ability", "save"].includes(flags.type) || !flags.key) return null;
  const ability = flags.type === "skill" ? actor.system.skills?.[flags.key]?.ability : flags.key;
  return { kind: flags.type, key: flags.key, ability };
}

/**
 * Caixas extras da janela de rolagem: [{name, label, apply}].
 * apply: { die, adv, floor10, spendItem, advOnceItem }.
 */
export function situationalExtras(actor, flags = {}) {
  if (!actor || !enabled()) return [];
  const roll = rollKind(actor, flags);
  if (!roll) return [];
  const out = [];
  if (actor.type !== "pokemon") {
    for (const opt of situationalOptions(optionItems(actor), roll)) {
      const item = itemOf(actor, opt.type, opt.source);
      if (!item) continue;
      const label = T(`PMP.Situ.${opt.id}`, { name: item.name });
      if (opt.effect === "d4") {
        out.push({ name: `situ-${opt.id}`, label: `${label} (+${opt.die}${opt.floor10 ? `, ${T("PMP.Situ.floor10")}` : ""})`, apply: { die: opt.die, floor10: opt.floor10 } });
        if (opt.advantageOnce) out.push({ name: `situ-${opt.id}-adv`, label: T("PMP.Situ.specAdvantage", { name: item.name }), apply: { adv: true, advOnceItem: item.id } });
      } else {
        const uses = opt.spend ? ` (${item.system.uses.value})` : "";
        out.push({ name: `situ-${opt.id}`, label: `${label}${uses}`, apply: { adv: true, spendItem: opt.spend ? item.id : null } });
      }
    }
  } else {
    // Aura de Treinador: o Pokémon escolhido tem vantagem em Atuação, Intimidação e Persuasão a até 6 m.
    const trainer = trainerOf(actor);
    if (trainer?.getFlag(SYSTEM_ID, "auraPokemon") === actor.id && roll.kind === "skill" && ["prf", "itm", "per"].includes(roll.key)) {
      out.push({ name: "situ-aura", label: T("PMP.Situ.aura", { trainer: trainer.name }), apply: { adv: true } });
    }
  }
  // Dedup pelo nome (Especializações com duas entradas que valem na mesma rolagem).
  return out.filter((e, i) => out.findIndex(o => o.label === e.label) === i);
}

/** Paga as opções marcadas. Devolve { adv, dice: [], floor10 }. */
export async function paySituational(actor, extras, checked = {}) {
  const res = { adv: false, dice: [], floor10: false, notes: [] };
  for (const e of extras) {
    if (!e.apply || !checked[e.name]) continue;
    const a = e.apply;
    if (a.spendItem) {
      const item = actor.items.get(a.spendItem);
      if (!item || !(await spend(item, 1))) continue;
    }
    if (a.advOnceItem) await actor.items.get(a.advOnceItem)?.setFlag(SYSTEM_ID, "advUsed", true);
    if (a.adv) res.adv = true;
    if (a.die) res.dice.push(a.die);
    if (a.floor10) res.floor10 = true;
    res.notes.push(e.label);
  }
  return res;
}

/** Rank 3 da Especialização: troca o natural de 2–9 por 10 no resultado. */
export function applyFloor10(roll) {
  const die = roll?.dice?.[0];
  const active = die?.results?.filter(r => r.active !== false) ?? [];
  if (active.length !== 1) return null;
  const r = active[0];
  const before = r.result;
  const after = floorNatural(before);
  if (after === before) return null;
  r.result = after;
  try { roll._total = roll._evaluateTotal(); } catch { roll._total = (roll._total ?? 0) + (after - before); }
  return { before, after };
}

/* -------------------------------------------- */
/*  Efeitos nos Pokémon                         */
/* -------------------------------------------- */

/** Mestre do Tipo e Pequeno Grande do Treinador + Brilho Terastal, para um Pokémon. */
export function trainerOptionEffects(pokemon) {
  const none = { attack: 0, dc: 0, damage: 0, stabDamage: 0, ac: 0, hp: 0, speed: 0, skillDie: null, typeMaster: null, littleBig: null };
  if (pokemon?.type !== "pokemon" || !enabled()) return none;
  const trainer = pokemon.system.trainerActor;
  const types = pokemon.system.typeList ?? [pokemon.system.types?.primary, pokemon.system.types?.secondary].filter(Boolean);
  const out = { ...none };
  const master = itemOf(trainer, "feat", "mestre-do-tipo");
  const tm = master ? typeMasterEffects(master.system.benefits?.masterType, types) : null;
  if (tm) {
    out.typeMaster = tm;
    out.attack += tm.attack;
    out.damage += tm.damage;
    out.stabDamage += tm.stabDamage;
    out.skillDie = tm.skillDie;
  }
  if (itemOf(trainer, "feat", "pequeno-grande")) {
    const d = pokemon.system.details;
    const lb = littleBigEffects({
      stage: d.evolutionStage, stages: d.evolutionStages, level: d.level, nextEvoLevel: d.nextEvoLevel,
      prof: pokemon.system.attributes?.prof ?? 2
    });
    if (lb) {
      out.littleBig = lb;
      out.attack += lb.attack;
      out.dc += lb.dc;
      out.damage += lb.damage;
      out.ac += lb.ac;
      out.hp += lb.hp;
    }
  }
  if (pokemon.getFlag?.(SYSTEM_ID, "terastalGlow")) out.speed += TERASTAL_GLOW_METERS;
  return out;
}

/** Mestre do Tipo: +1 dado de dano 1×/combate num Move do tipo escolhido. */
export function typeMasterDieAvailable(pokemon, moveType) {
  const fx = trainerOptionEffects(pokemon);
  if (!fx.typeMaster || fx.typeMaster.type !== moveType) return false;
  const used = pokemon.getFlag(SYSTEM_ID, "typeMasterDie");
  return !(game.combat?.started && used === game.combat.id);
}

export async function markTypeMasterDie(pokemon) {
  if (game.combat?.started) await pokemon.setFlag(SYSTEM_ID, "typeMasterDie", game.combat.id);
}

/** Mestre do Tipo na captura: + SAB ou CAR (o maior) contra Pokémon do tipo escolhido. */
export function captureTypeBonus(trainer, target) {
  if (!enabled()) return 0;
  const master = itemOf(trainer, "feat", "mestre-do-tipo");
  const type = master?.system.benefits?.masterType;
  const types = target?.system?.typeList ?? [];
  if (!type || !types.includes(type)) return 0;
  const a = trainer.system.abilities;
  return Math.max(a.wis?.mod ?? 0, a.cha?.mod ?? 0);
}

/** Alola: depois da captura, teste de CAR contra a mesma CD; sucesso = +1 de Lealdade. */
export async function alolaBond(trainer, pokemon, dc) {
  if (!enabled() || !itemOf(trainer, "region", "alola")) return;
  const ok = await Dialog().confirm({
    window: { title: T("PMP.TrainerOpt.alolaTitle") }, rejectClose: false,
    content: `<p>${T("PMP.TrainerOpt.alolaAsk", { name: esc(pokemon.name) })}</p>`
  });
  if (!ok) return;
  const r = new foundry.dice.Roll(`1d20 + ${trainer.system.abilities.cha.mod}`);
  await r.evaluate();
  const success = r.total >= dc;
  if (success) {
    const loyalty = Math.min(3, (pokemon.system.details.loyalty ?? 0) + 1);
    await ownerCall(pokemon, "update", { "system.details.loyalty": loyalty });
  }
  await r.toMessage({
    speaker: ChatMessage.implementation.getSpeaker({ actor: trainer }),
    flavor: `<div class="pmp-roll-flavor"><strong>${T("PMP.TrainerOpt.alolaTitle")}</strong></div>
      <p class="${success ? "pmp-capture-success" : "pmp-fail"}">${T(success ? "PMP.TrainerOpt.alolaSuccess" : "PMP.TrainerOpt.alolaFail", { name: esc(pokemon.name) })}</p>`
  }, messageOptions());
}

/* -------------------------------------------- */
/*  Pequeno Grande: Moves da forma final        */
/* -------------------------------------------- */

/**
 * Formas finais da linha evolutiva do Pokémon (para o Pequeno Grande).
 * @returns {Promise<{finals: Item[], branched: boolean, chosen: string|null}>}
 */
export async function finalForms(pokemon) {
  const start = pokemon.system.species?.uuid ? await fromUuid(pokemon.system.species.uuid) : null;
  const finals = [];
  if (!start) return { finals, branched: false, chosen: null };
  const seen = new Set();
  const walk = async (species, depth) => {
    const evos = species.system.evolutions ?? [];
    if (!evos.length || depth > 4) {
      if (species !== start && !seen.has(species.name)) { seen.add(species.name); finals.push(species); }
      return;
    }
    for (const e of evos) {
      const next = await compendiumByName("species", e.to);
      if (next) await walk(next, depth + 1);
    }
  };
  await walk(start, 0);
  const chosen = pokemon.getFlag(SYSTEM_ID, "littleBigFinal") ?? null;
  return { finals, branched: finals.length > 1, chosen: finals.some(f => f.name === chosen) ? chosen : null };
}

/**
 * Moves da forma final que o Pokémon pode aprender com o Pequeno Grande (respeita o nível).
 * Com mais de uma forma final, usa a escolhida (flag littleBigFinal); sem escolha, lista todas.
 * @returns {Promise<{name: string, from: string}[]>}
 */
export async function finalFormMoves(pokemon) {
  if (!trainerOptionEffects(pokemon).littleBig) return [];
  const { finals, chosen } = await finalForms(pokemon);
  const level = pokemon.system.details.level;
  const out = [];
  for (const f of finals.filter(f => !chosen || f.name === chosen)) {
    for (const name of learnableMoves(f.system.levelMoves, level)) out.push({ name, from: f.name });
  }
  return out;
}

/** Pequeno Grande: escolher a forma final quando a linha evolutiva se divide. */
export async function chooseLittleBigFinal(pokemon) {
  const { finals, chosen } = await finalForms(pokemon);
  if (finals.length < 2) return null;
  const name = await Dialog().prompt({
    window: { title: T("PMP.TrainerOpt.littleBigPick") }, rejectClose: false,
    content: `<div class="pmp-wizard"><p class="hint">${T("PMP.TrainerOpt.littleBigHint", { name: esc(pokemon.name) })}</p>
      <div class="form-group"><select name="to">${finals.map(f => `<option ${f.name === chosen ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></div></div>`,
    ok: { label: T("PMP.Grants.confirm"), callback: (ev, b) => b.form.elements.to.value }
  });
  if (name) await pokemon.setFlag(SYSTEM_ID, "littleBigFinal", name);
  return name;
}

/* -------------------------------------------- */
/*  Análise Estratégica (orientar)              */
/* -------------------------------------------- */

/** Aliado orientado ataca o alvo analisado com vantagem (gasta a orientação). */
export async function guidanceOnAttack(attacker, targets) {
  if (!enabled()) return false;
  const g = attacker?.getFlag?.(SYSTEM_ID, "guidance");
  if (!g || !targets.some(t => t.uuid === g.target)) return false;
  await ownerCall(attacker, "unsetFlag", SYSTEM_ID, "guidance");
  return true;
}

/** Aliado orientado resiste com vantagem a um Move do alvo analisado (gasta a orientação). */
export async function guidanceOnSave(saver, attacker) {
  if (!enabled()) return false;
  const g = saver?.getFlag?.(SYSTEM_ID, "guidance");
  if (!g || g.target !== attacker?.uuid) return false;
  await ownerCall(saver, "unsetFlag", SYSTEM_ID, "guidance");
  return true;
}

/* -------------------------------------------- */
/*  Disputador                                  */
/* -------------------------------------------- */

/** O alvo está agarrado por este ator (agarrão marcado pelo Disputador, não por Move)? */
export function grappledBy(target, actor) {
  if (!target?.statuses?.has?.("grappled") || !actor) return false;
  // Marca do Disputador ou o Agarrar geral (Ações de Combate).
  return target.getFlag?.(SYSTEM_ID, "grappledBy") === actor.uuid
    || [].concat(target.getFlag?.(SYSTEM_ID, "traps") ?? []).some(t => t?.id === "grapple" && t.by === actor.uuid);
}

/** Disputador: vantagem nos ataques contra quem você agarra (exceto se você estiver Impedido). */
export function grapplerAdvantage(attacker, targets) {
  if (!enabled() || !itemOf(attacker, "feat", "disputador")) return false;
  if (attacker.statuses?.has?.("restrained")) return false;
  return targets.some(t => grappledBy(t, attacker));
}

/* -------------------------------------------- */
/*  Usos pela ficha                             */
/* -------------------------------------------- */

const HANDLERS = {
  ...NARRATIVE_HANDLERS,
  curandeiro: healer,
  "kit-de-primeiros-socorros": firstAid,
  "analise-estrategica-orientar": guideAlly,
  disputador: grapple,
  "analise-estrategica": strategicAnalysis,
  "rastreador-pokemon": tracker,
  "alquimista-pocao": alchemistPotion,
  "metalurgico-protecao": metalProtection,
  "aura-de-treinador": trainerAura,
  "brilho-terastal": terastalGlow,
  "jogador-de-equipe-inspirar": teamPlayer
};

/** Uso de Talento/Habilidade com ação própria. Devolve {handled} / {cancelled} / null. */
export async function trainerOptionUse(item) {
  const fn = HANDLERS[item.system.identifier];
  if (!fn || !enabled() || !item.actor) return null;
  if (item.system.uses?.hasUses && item.system.uses.value <= 0) {
    ui.notifications.warn(T("PMP.Item.noUses", { name: item.name }));
    return { cancelled: true };
  }
  return fn(item);
}

const consume = item => (item.system.uses?.hasUses ? spend(item, 1) : true);

/** Lista de criaturas: alvos, o próprio ator e a equipe. */
function creatures(actor) {
  return [...new Set([...targets(), actor, ...pokemonOf(actor, { teamOnly: true })])].filter(a => a?.system?.attributes?.hp);
}

/* Kit de Primeiros Socorros: 10 usos por kit (flag kitUses quando o item não tem usos próprios). */
const KIT_ID = "kit-de-primeiros-socorros";
const KIT_USES = 10;

function kitOf(actor) {
  return actor?.items?.find(i => i.type === "gear" && i.system.identifier === KIT_ID && (i.system.quantity ?? 1) > 0) ?? null;
}

function kitLeft(kit) {
  if (kit.system.uses?.hasUses) return kit.system.uses.value;
  return kit.getFlag(SYSTEM_ID, "kitUses") ?? KIT_USES;
}

/** Gasta um uso do kit; sem kit, pergunta se segue assim mesmo. Devolve false se desistiu. */
async function spendKit(actor) {
  const kit = kitOf(actor);
  if (!kit) {
    return Dialog().confirm({
      window: { title: T("PMP.TrainerOpt.noKitTitle") }, rejectClose: false,
      content: `<p>${T("PMP.TrainerOpt.noKit", { name: esc(actor.name) })}</p>`
    });
  }
  if (kit.system.uses?.hasUses) return spend(kit, 1);
  const left = kitLeft(kit) - 1;
  if (left > 0) await kit.setFlag(SYSTEM_ID, "kitUses", left);
  else {
    await kit.update({ "system.quantity": Math.max(0, (kit.system.quantity ?? 1) - 1), [`flags.${SYSTEM_ID}.kitUses`]: KIT_USES });
  }
  return true;
}

const dying = a => a?.system?.attributes?.hp?.value <= 0;

/** Estabiliza uma criatura a 0 PV (com o Curandeiro, ela recupera 1 PV). */
async function stabilize(actor, target, source) {
  if (!(await spendKit(actor))) return { cancelled: true };
  const healer = !!itemOf(actor, "feat", "curandeiro");
  const update = { "system.attributes.death.success": 0, "system.attributes.death.failure": 0 };
  if (healer) Object.assign(update, { "system.attributes.hp.value": 1, "system.attributes.death.stable": false });
  else update["system.attributes.death.stable"] = true;
  await ownerCall(target, "update", update);
  await say(actor, `<p>${T(healer ? "PMP.TrainerOpt.stabilizedHealer" : "PMP.TrainerOpt.stabilized", { name: esc(target.name), source: esc(source) })}</p>`);
  return { handled: true };
}

/** Usar o Kit de Primeiros Socorros: estabiliza quem está a 0 PV, sem teste de Medicina. */
async function firstAid(item) {
  const actor = item.actor;
  const list = [...new Set([...targets(), actor, ...pokemonOf(actor), ...game.actors.filter(a => a.type === "trainer")])].filter(dying);
  if (!list.length) {
    ui.notifications.warn(T("PMP.TrainerOpt.noneDying"));
    return { cancelled: true };
  }
  const picked = await choosePokemon(list, { title: item.name, hint: T("PMP.TrainerOpt.stabilizeHint") });
  return picked?.[0] ? stabilize(actor, picked[0], item.name) : { cancelled: true };
}

/** Curandeiro: a 0 PV estabiliza com 1 PV; senão trata 1d6 + 4 + Dados de Vida (1× por criatura até um descanso). */
async function healer(item) {
  const actor = item.actor;
  const picked = await choosePokemon(creatures(actor), { title: item.name, hint: T("PMP.TrainerOpt.healerHint") });
  const target = picked?.[0];
  if (!target) return { cancelled: true };
  if (dying(target)) return stabilize(actor, target, item.name);
  if (target.getFlag(SYSTEM_ID, "healerUsed")) {
    ui.notifications.warn(T("PMP.TrainerOpt.healerUsed", { name: target.name }));
    return { cancelled: true };
  }
  if (!(await spendKit(actor))) return { cancelled: true };
  const hd = target.type === "pokemon" ? target.system.details.level : (target.system.attributes.hitDice?.max ?? target.system.details?.level ?? 1);
  const r = new foundry.dice.Roll(healerFormula(hd));
  await r.evaluate();
  const hp = target.system.attributes.hp;
  await ownerCall(target, "update", { "system.attributes.hp.value": Math.min(hp.max, hp.value + r.total) });
  await ownerCall(target, "setFlag", SYSTEM_ID, "healerUsed", true);
  await r.toMessage({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    flavor: `<div class="pmp-roll-flavor"><strong>${esc(item.name)}</strong></div><p>${T("PMP.TrainerOpt.healed", { name: esc(target.name), amount: r.total })}</p>`
  }, messageOptions());
  return { handled: true };
}

/** Análise Estratégica (Estudioso): Investigação contra CD 10 + nível; revela tipos e fraquezas. */
async function strategicAnalysis(item) {
  const actor = item.actor;
  const target = targets().find(a => a.type === "pokemon");
  if (!target) {
    ui.notifications.warn(T("PMP.TrainerOpt.needTarget"));
    return { cancelled: true };
  }
  const roll = await actor.rollSkill("inv");
  if (!roll) return { cancelled: true };
  if (!(await consume(item))) return { cancelled: true };
  const dc = analysisDC(target.system.details.level);
  if (roll.total < dc) {
    await say(actor, `<p class="pmp-fail">${T("PMP.TrainerOpt.analysisFail", { name: esc(target.name) })}</p>`, { whisper: [game.user.id, ...gmIds()] });
    return { handled: true };
  }
  const defTypes = target.system.defensiveTypes ?? target.system.typeList ?? [];
  const groups = { 4: [], 2: [], 0.5: [], 0.25: [], 0: [] };
  for (const t of TYPES) {
    const m = effectiveness(t, defTypes);
    if (groups[m]) groups[m].push(typeLabel(t));
  }
  // Guarda o alvo para a Análise Estratégica (orientar).
  await actor.setFlag(SYSTEM_ID, "analysisTarget", { uuid: target.uuid, name: target.name });
  const line = (key, list) => (list.length ? `<li><strong>${T(key)}</strong>: ${list.join(", ")}</li>` : "");
  await say(actor, `<p class="pmp-capture-success">${T("PMP.TrainerOpt.analysisOk", { name: esc(target.name), types: defTypes.map(typeLabel).join(" / ") })}</p>
    <ul>${line("PMP.TrainerOpt.weak4", groups[4])}${line("PMP.TrainerOpt.weak2", groups[2])}${line("PMP.TrainerOpt.resist", [...groups[0.5], ...groups[0.25]])}${line("PMP.TrainerOpt.immune", groups[0])}</ul>`,
  { whisper: [game.user.id, ...gmIds()] });
  return { handled: true };
}

/** Análise Estratégica (orientar): um aliado tem vantagem num ataque ou resistência contra o alvo analisado. */
async function guideAlly(item) {
  const actor = item.actor;
  const analyzed = actor.getFlag(SYSTEM_ID, "analysisTarget");
  if (!analyzed) {
    ui.notifications.warn(T("PMP.TrainerOpt.needAnalysis"));
    return { cancelled: true };
  }
  const list = [...new Set([...targets(), ...pokemonOf(actor, { teamOnly: true }), ...game.actors.filter(a => a.type === "trainer" && a.hasPlayerOwner)])]
    .filter(a => a?.system?.attributes?.hp && a.uuid !== analyzed.uuid);
  const picked = await choosePokemon(list, { title: item.name, hint: T("PMP.TrainerOpt.guideHint", { target: esc(analyzed.name) }) });
  const ally = picked?.[0];
  if (!ally || !(await consume(item))) return { cancelled: true };
  await ownerCall(ally, "setFlag", SYSTEM_ID, "guidance", { target: analyzed.uuid, name: analyzed.name, by: actor.name });
  await say(actor, `<p>${T("PMP.TrainerOpt.guided", { name: esc(ally.name), target: esc(analyzed.name) })}</p>`);
  return { handled: true };
}

/** Disputador: marcar o agarrão (fora de Moves), imobilizar quem você já agarra, ou soltar. */
async function grapple(item) {
  const actor = item.actor;
  const target = targets().find(a => a !== actor);
  if (!target) {
    ui.notifications.warn(T("PMP.TrainerOpt.grappleTarget"));
    return { cancelled: true };
  }
  const mine = grappledBy(target, actor);
  const action = await Dialog().wait({
    window: { title: `${item.name}: ${target.name}` }, rejectClose: false,
    content: `<p class="hint">${T(mine ? "PMP.TrainerOpt.grappleHeldHint" : "PMP.TrainerOpt.grappleHint", { name: esc(target.name) })}</p>`,
    buttons: mine ? [
      { action: "pin", label: T("PMP.TrainerOpt.grapplePin"), icon: "fa-solid fa-lock", default: true },
      { action: "release", label: T("PMP.TrainerOpt.grappleRelease"), icon: "fa-solid fa-lock-open" }
    ] : [
      { action: "grab", label: T("PMP.TrainerOpt.grappleGrab"), icon: "fa-solid fa-hand-back-fist", default: true }
    ]
  });
  if (!action) return { cancelled: true };
  if (action === "grab") {
    await ownerCall(target, "toggleStatusEffect", "grappled", { active: true });
    await ownerCall(target, "setFlag", SYSTEM_ID, "grappledBy", actor.uuid);
  } else if (action === "pin") {
    await ownerCall(target, "toggleStatusEffect", "restrained", { active: true });
    await actor.toggleStatusEffect?.("restrained", { active: true });
  } else {
    await ownerCall(target, "toggleStatusEffect", "grappled", { active: false });
    await ownerCall(target, "toggleStatusEffect", "restrained", { active: false });
    await ownerCall(target, "unsetFlag", SYSTEM_ID, "grappledBy");
    if (actor.statuses?.has("restrained")) await actor.toggleStatusEffect?.("restrained", { active: false });
  }
  await say(actor, `<p>${T(`PMP.TrainerOpt.grapple.${action}`, { name: esc(actor.name), target: esc(target.name) })}</p>`);
  return { handled: true };
}

/** Rastreador Pokémon: SAB CD 15; o Mestre recebe o resultado. */
async function tracker(item) {
  const actor = item.actor;
  const roll = await actor.rollAbilityCheck("wis");
  if (!roll) return { cancelled: true };
  if (!(await consume(item))) return { cancelled: true };
  const natural = roll.dice[0]?.total;
  const key = natural === 20 ? "PMP.TrainerOpt.trackerCrit" : roll.total >= TRACKER_DC ? "PMP.TrainerOpt.trackerOk" : "PMP.TrainerOpt.trackerFail";
  await say(actor, `<p>${T(key, { name: esc(actor.name), total: roll.total, dc: TRACKER_DC })}</p>`, { whisper: [game.user.id, ...gmIds()] });
  return { handled: true };
}

/** Alquimista: cria uma Poção (vale por 24 h). */
async function alchemistPotion(item) {
  const actor = item.actor;
  const potion = await compendiumByName("items", "Poção");
  if (!potion) return null;
  if (!(await consume(item))) return { cancelled: true };
  const data = potion.toObject();
  delete data._id;
  data.name = `${potion.name} (${item.name})`;
  data.system.quantity = 1;
  foundry.utils.setProperty(data, `flags.${SYSTEM_ID}.alchemist`, { createdAt: game.time.worldTime });
  await actor.createEmbeddedDocuments("Item", [data]);
  await say(actor, `<p>${T("PMP.TrainerOpt.potion", { name: esc(actor.name) })}</p>`);
  return { handled: true };
}

/** Metalúrgico: proteção improvisada em você ou num Pokémon até o próximo descanso. */
async function metalProtection(item) {
  const actor = item.actor;
  const picked = await choosePokemon([actor, ...pokemonOf(actor, { teamOnly: true })], { title: item.name, hint: T("PMP.TrainerOpt.metalHint") });
  const target = picked?.[0];
  if (!target) return { cancelled: true };
  for (const a of [actor, ...pokemonOf(actor)]) {
    if (a.getFlag(SYSTEM_ID, "metalProtection")?.by === actor.uuid && a !== target) await ownerCall(a, "unsetFlag", SYSTEM_ID, "metalProtection");
  }
  const formula = metalProtectionFormula(specRank(actor, "metalurgico") || 1, actor.system.attributes.prof);
  await ownerCall(target, "setFlag", SYSTEM_ID, "metalProtection", { by: actor.uuid, formula });
  await say(actor, `<p>${T("PMP.TrainerOpt.metalSet", { name: esc(target.name), formula })}</p>`);
  return { handled: true };
}

/** Aura de Treinador: escolhe o Pokémon (troca a cada descanso longo). */
async function trainerAura(item) {
  const actor = item.actor;
  const picked = await choosePokemon(pokemonOf(actor), { title: item.name, hint: T("PMP.TrainerOpt.auraHint") });
  const target = picked?.[0];
  if (!target) return { cancelled: true };
  await actor.setFlag(SYSTEM_ID, "auraPokemon", target.id);
  await say(actor, `<p>${T("PMP.TrainerOpt.auraSet", { name: esc(target.name) })}</p>`);
  return { handled: true };
}

/** Paldea (Brilho Terastal): Pokémon que se exercitaram no descanso longo ganham +1,5 m. */
async function terastalGlow(item) {
  const actor = item.actor;
  const team = pokemonOf(actor, { teamOnly: true });
  const picked = await choosePokemon(team, { title: item.name, multi: true, checkedAll: true, max: team.length || 6, hint: T("PMP.TrainerOpt.glowHint") });
  if (!picked?.length) return { cancelled: true };
  for (const p of picked) await ownerCall(p, "setFlag", SYSTEM_ID, "terastalGlow", true);
  await say(actor, `<p>${T("PMP.TrainerOpt.glowSet", { names: picked.map(p => esc(p.name)).join(", ") })}</p>`);
  return { handled: true };
}

/** Jogador de Equipe: 1d4 no próximo teste de perícia ou ataque de um aliado. */
async function teamPlayer(item) {
  const actor = item.actor;
  const list = [...new Set([...targets(), ...pokemonOf(actor, { teamOnly: true }), ...game.actors.filter(a => a.type === "trainer" && a !== actor && a.hasPlayerOwner)])]
    .filter(a => a?.system?.attributes?.hp);
  const picked = await choosePokemon(list, { title: item.name, hint: T("PMP.TrainerOpt.teamPlayerHint") });
  const target = picked?.[0];
  if (!target) return { cancelled: true };
  if (!(await consume(item))) return { cancelled: true };
  await ownerCall(target, "setFlag", SYSTEM_ID, "bonusDie", "1d4");
  await say(actor, `<p>${T("PMP.TrainerOpt.teamPlayerSet", { name: esc(target.name) })}</p>`);
  return { handled: true };
}

/* -------------------------------------------- */
/*  Descansos                                   */
/* -------------------------------------------- */

/** Fim dos efeitos "até o próximo descanso". long = descanso longo. */
export async function onTrainerRest(actor, { long = false } = {}) {
  if (!enabled() || !actor) return;
  if (actor.getFlag(SYSTEM_ID, "healerUsed")) await actor.unsetFlag(SYSTEM_ID, "healerUsed");
  const mine = [actor, ...pokemonOf(actor)];
  for (const a of mine) {
    if (a.getFlag(SYSTEM_ID, "metalProtection")?.by === actor.uuid) await ownerCall(a, "unsetFlag", SYSTEM_ID, "metalProtection");
  }
  await narrativeRest(actor, { long });
  if (!long) return remindRest(actor, false);
  for (const i of actor.items.filter(i => i.getFlag(SYSTEM_ID, "advUsed"))) await i.unsetFlag(SYSTEM_ID, "advUsed");
  for (const p of pokemonOf(actor)) {
    if (p.getFlag(SYSTEM_ID, "terastalGlow")) await ownerCall(p, "unsetFlag", SYSTEM_ID, "terastalGlow");
  }
  if (actor.getFlag(SYSTEM_ID, "auraPokemon")) await actor.unsetFlag(SYSTEM_ID, "auraPokemon");
  if (actor.getFlag(SYSTEM_ID, "analysisTarget")) await actor.unsetFlag(SYSTEM_ID, "analysisTarget");
  await johtoStudy(actor);
  // Alquimista: a Poção feita perde o efeito depois de 24 h (o descanso longo é o marco prático).
  const old = actor.items.filter(i => i.getFlag(SYSTEM_ID, "alchemist")).map(i => i.id);
  if (old.length) await actor.deleteEmbeddedDocuments("Item", old);
  return remindRest(actor, true);
}

/** Johto: durante o descanso longo, estudar uma perícia e ser proficiente nela até o próximo. */
async function johtoStudy(actor) {
  if (!itemOf(actor, "region", "johto")) return;
  const current = actor.getFlag(SYSTEM_ID, "johtoSkill");
  const skills = Object.entries(CONFIG.PMP.skills)
    .filter(([k]) => k === current || (actor.system.skills?.[k]?.effective ?? 0) < 1)
    .map(([k, v]) => [k, T(v.label)]).sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang));
  const pick = await Dialog().prompt({
    window: { title: T("PMP.TrainerOpt.johtoTitle") }, rejectClose: false,
    content: `<div class="pmp-wizard"><p class="hint">${T("PMP.TrainerOpt.johtoHint")}</p><div class="form-group"><select name="skill">
      <option value="">—</option>${skills.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></div></div>`,
    ok: { label: T("PMP.Grants.confirm"), callback: (ev, b) => b.form.elements.skill.value }
  });
  if (pick) await actor.setFlag(SYSTEM_ID, "johtoSkill", pick);
  else if (current) await actor.unsetFlag(SYSTEM_ID, "johtoSkill");
}

/** Lembretes de escolhas que o livro manda fazer ao terminar o descanso. */
async function remindRest(actor, long) {
  const names = [];
  for (const id of ["metalurgico-protecao", ...(long ? ["brilho-terastal", "aura-de-treinador"] : [])]) {
    const f = feature(actor, id);
    if (f) names.push(f.name);
  }
  if (names.length) await say(actor, `<p class="hint">${T("PMP.TrainerOpt.restReminder", { names: names.join(", ") })}</p>`, { whisper: [game.user.id] });
}

/** Pokémon no Centro Pokémon: Curandeiro volta a valer para ele. */
export async function onPokemonRest(pokemon) {
  if (pokemon.getFlag(SYSTEM_ID, "healerUsed")) await pokemon.unsetFlag(SYSTEM_ID, "healerUsed");
  // Pomeg, Kelpsy… valem até o próximo descanso longo.
  if (pokemon.getFlag(SYSTEM_ID, "traitBerries")) await pokemon.unsetFlag(SYSTEM_ID, "traitBerries");
}

/* -------------------------------------------- */
/*  Migração 0.3.4                              */
/* -------------------------------------------- */

/** Nomes das Habilidades concedidas antes de terem identificador. */
const LEGACY_FEATURE_IDS = {
  "Caminho da Serenidade": "caminho-da-serenidade",
  "Bonne Chance (19 crítico)": "bonne-chance",
  "Corpo e Mente (reduzir dano)": "corpo-e-mente",
  "Pessoa de Muitos Talentos (vantagem urbana)": "pessoa-de-muitos-talentos",
  "Espírito Competitivo (vantagem)": "espirito-competitivo",
  "Cuidado Natural (vantagem)": "cuidado-natural",
  "Cuidado Natural (uma vez por dia)": "cuidado-natural-dia",
  "Presença Aristocrática (vantagem)": "presenca-aristocratica",
  "Presença Aristocrática (uma vez por dia)": "presenca-aristocratica-dia",
  "Fuga Rápida (vantagem)": "fuga-rapida",
  "Fuga Rápida (uma vez por dia)": "fuga-rapida-dia",
  "Análise Estratégica": "analise-estrategica",
  "Análise Estratégica (orientar)": "analise-estrategica-orientar",
  "Jogador de Equipe (inspirar)": "jogador-de-equipe-inspirar",
  "Esquiador (reduzir dano de Gelo)": "esquiador-reducao"
};

const PACK_OF = { region: "regions", origin: "origins", specialization: "specializations", feat: "feats" };

/**
 * Fichas antigas: dá identificador às Habilidades concedidas, cria as Habilidades novas
 * (Paldea, Metalúrgico, Artista Marcial, Alquimista), grava o nível da próxima evolução dos
 * Pokémon e avisa o Mestre do que precisa ser escolhido de novo (Hoenn, Mestre do Tipo).
 */
export async function migrateTrainerOptions() {
  const { grantedFeatureData } = await import("./grants.mjs");
  const notes = [];
  const packDocs = new Map();
  const fromPack = async (type, name) => {
    const key = `${type}:${name}`;
    if (!packDocs.has(key)) packDocs.set(key, await compendiumByName(PACK_OF[type], name));
    return packDocs.get(key);
  };
  for (const actor of game.actors) {
    if (actor.type === "pokemon") {
      const d = actor.system.details;
      if (d.evolutionStage < d.evolutionStages && !d.nextEvoLevel && actor.system.species?.uuid) {
        const species = await fromUuid(actor.system.species.uuid);
        const lvl = nextEvolutionLevel(species?.system?.evolutions ?? []);
        if (lvl) await actor.update({ "system.details.nextEvoLevel": lvl });
      }
      continue;
    }
    const updates = actor.items.filter(i => i.type === "feature" && i.getFlag(SYSTEM_ID, "grantedBy") && !i.system.identifier && LEGACY_FEATURE_IDS[i.name])
      .map(i => ({ _id: i.id, "system.identifier": LEGACY_FEATURE_IDS[i.name] }));
    if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
    const create = [];
    for (const item of actor.items.filter(i => PACK_OF[i.type])) {
      const source = await fromPack(item.type, item.name);
      const grants = source?.flags?.[SYSTEM_ID]?.grants;
      if (!grants) continue;
      const have = new Set(actor.items.filter(i => i.getFlag(SYSTEM_ID, "grantedBy") === item.id).map(i => i.system.identifier));
      const fresh = grantedFeatureData({ ...source.toObject(), img: item.img, system: { ...source.toObject().system, source: item.system.source } })
        .map(f => foundry.utils.setProperty(f, `flags.${SYSTEM_ID}.grantedBy`, item.id) && f)
        .filter(f => f.system.identifier && !have.has(f.system.identifier));
      create.push(...fresh);
      if (item.system.identifier === "hoenn" && !item.system.benefits?.environment) {
        const env = item.system.benefits?.swimWalk ? "coast" : item.system.benefits?.movement?.climb ? "mountain" : "";
        if (env) await item.update({ "system.benefits.environment": env });
        else notes.push(`${actor.name}: ${item.name} — ${T("PMP.TrainerOpt.migrateHoenn")}`);
      }
      if (item.system.identifier === "mestre-do-tipo" && !item.system.benefits?.masterType) {
        notes.push(`${actor.name}: ${item.name} — ${T("PMP.TrainerOpt.migrateTypeMaster")}`);
      }
      await item.update({ [`flags.${SYSTEM_ID}.grants`]: grants });
    }
    if (create.length) await actor.createEmbeddedDocuments("Item", create);
  }
  if (notes.length) {
    await ChatMessage.implementation.create({
      content: `<div class="pmp-chat-card"><p>${T("PMP.TrainerOpt.migrated")}</p><ul>${notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul></div>`,
      whisper: gmIds()
    });
  }
}
