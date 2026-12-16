/**
 * Recursos narrativos do Treinador com uso pela ficha (toque na imagem do Talento/Habilidade):
 * sentidos do Místico e do Domador de Dragões, telepatia do Psíquico, ações bônus do Acrobata e dos
 * Dedos Rápidos, Mente Afiada, lembretes (Sorrateiro, Esquivo, Musculoso, Atenção Aguçada) e o aviso
 * da Atenção Aguçada no início do combate. Regras puras em rules/narrative.mjs.
 */
import { SYSTEM_ID } from "../config.mjs";
import { SENSES, sensePresence, SKILL_ACTIONS, skillActionResult, sunHours, NOTE_FEATURES } from "../rules/narrative.mjs";
import { pokemonAround } from "./abilities.mjs";
import { pokemonOf, choosePokemon } from "./class-actions.mjs";
import { messageOptions } from "./compat.mjs";
import { combatTrainers } from "./trainer-window.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);

async function say(actor, html, { whisper = null } = {}) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="pmp-chat-card pmp-narrative">${html}</div>`,
    ...(whisper ? { whisper } : {})
  }, messageOptions());
}

const head = (item, sub = "") => `<header class="pmp-card-header"><img src="${esc(item.img)}" alt=""><h3>${esc(item.name)}${sub ? ` <small>${esc(sub)}</small>` : ""}</h3></header>`;

/** Místico / Domador de Dragões: há presença do tipo no raio? (só para quem usou e o Mestre) */
async function sense(item) {
  const actor = item.actor;
  const cfg = SENSES[item.system.identifier];
  if (cfg.concentration) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name }, rejectClose: false,
      content: `<p>${T("PMP.Narrative.concentrate", { name: esc(actor.name) })}</p>`
    });
    if (!ok) return { cancelled: true };
  }
  const around = pokemonAround(actor).map(p => ({ types: p.actor.system.typeList ?? [], distance: p.distance }));
  const res = sensePresence(around, cfg);
  const type = T(CONFIG.PMP.types?.[cfg.type]?.label ?? cfg.type);
  const key = res.found ? "PMP.Narrative.senseFound" : "PMP.Narrative.senseNone";
  const extra = cfg.type === "ghost" ? `<p class="hint">${T("PMP.Narrative.senseSupernatural")}</p>` : "";
  await say(actor, `${head(item, T("PMP.Narrative.senseSub", { range: cfg.range }))}
    <p>${T(key, { name: esc(actor.name), type, range: cfg.range })}</p>${extra}`, { whisper: [game.user.id, ...gmIds()] });
  return { handled: true };
}

/** Psíquico: liga a telepatia a um Pokémon (troca só depois de um descanso longo). */
async function telepathy(item) {
  const actor = item.actor;
  const link = actor.getFlag(SYSTEM_ID, "telepathy");
  if (link?.locked) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name }, rejectClose: false,
      content: `<p>${T("PMP.Narrative.telepathyLocked", { name: esc(link.name) })}</p>`
    });
    if (!ok) return { cancelled: true };
  }
  const [mon] = (await choosePokemon(pokemonOf(actor), { title: item.name, hint: T("PMP.Narrative.telepathyHint") })) ?? [];
  if (!mon) return { cancelled: true };
  await actor.setFlag(SYSTEM_ID, "telepathy", { uuid: mon.uuid, name: mon.name, locked: true });
  await say(actor, `${head(item)}<p>${T("PMP.Narrative.telepathyOn", { name: esc(actor.name), pokemon: esc(mon.name) })}</p>`);
  return { handled: true };
}

/** Acrobata / Dedos Rápidos: ação bônus com teste de perícia. */
async function skillAction(item) {
  const actor = item.actor;
  const { skill } = SKILL_ACTIONS[item.system.identifier];
  const roll = await actor.rollSkill(skill);
  if (!roll) return { cancelled: true };
  const ok = skillActionResult(item.system.identifier, roll.total);
  const id = item.system.identifier;
  const key = ok === null ? `PMP.Narrative.${id}.done` : ok ? `PMP.Narrative.${id}.ok` : `PMP.Narrative.${id}.fail`;
  await say(actor, `${head(item, T("PMP.Narrative.bonusAction"))}<p>${T(key, { name: esc(actor.name), total: roll.total })}</p>`);
  return { handled: true };
}

/** Hora do dia do mundo (calendário do Foundry v13; sem ele, meio-dia). */
function worldHour() {
  try {
    const c = game.time.calendar?.timeToComponents?.(game.time.worldTime);
    if (c && Number.isFinite(c.hour)) return c.hour + (c.minute ?? 0) / 60;
  } catch { /* sem calendário */ }
  return null;
}

/** Mente Afiada: norte, horas até o sol nascer/se pôr e memória do último mês. */
async function sharpMind(item) {
  const actor = item.actor;
  const hour = worldHour();
  const sun = hour === null ? null : sunHours(hour);
  const fmt = h => (Number.isInteger(h) ? `${h}` : h.toFixed(1).replace(".", ","));
  const sunLine = sun
    ? T(sun.day ? "PMP.Narrative.sunDay" : "PMP.Narrative.sunNight", { sunset: fmt(sun.sunset), sunrise: fmt(sun.sunrise) })
    : T("PMP.Narrative.sunUnknown");
  await say(actor, `${head(item)}<ul><li>${T("PMP.Narrative.north")}</li><li>${sunLine}</li><li>${T("PMP.Narrative.memory")}</li></ul>`,
    { whisper: [game.user.id, ...gmIds()] });
  return { handled: true };
}

/** Lembretes (Sorrateiro, Esquivo, Musculoso, Atenção Aguçada): cartão com o efeito. */
async function note(item) {
  await say(item.actor, `${head(item)}<p>${T(`PMP.Narrative.note.${item.system.identifier}`, { name: esc(item.actor.name) })}</p>`);
  return { handled: true };
}

export const NARRATIVE_HANDLERS = {
  mistico: sense,
  "domador-de-dragoes": sense,
  psiquico: telepathy,
  acrobata: skillAction,
  "dedos-rapidos": skillAction,
  "mente-afiada": sharpMind,
  ...Object.fromEntries(NOTE_FEATURES.map(k => [k, note]))
};

/** Descanso longo: a telepatia do Psíquico pode trocar de Pokémon. */
export async function narrativeRest(actor, { long = false } = {}) {
  const link = actor.getFlag?.(SYSTEM_ID, "telepathy");
  if (long && link?.locked) await actor.setFlag(SYSTEM_ID, "telepathy", { ...link, locked: false });
}

/** Início do combate: avisa que Treinadores com Atenção Aguçada não podem ser surpreendidos. */
export function registerNarrative() {
  Hooks.on("combatStart", async combat => {
    if (!game.user.isGM) return;
    const names = combatTrainers(combat).filter(a => a?.type === "trainer"
      && a.items.some(i => i.system.identifier === "atencao-agucada") && a.system.attributes.hp.value > 0).map(a => a.name);
    if (!names.length) return;
    await ChatMessage.implementation.create({
      content: `<div class="pmp-chat-card pmp-narrative"><p>${T("PMP.Narrative.alertCombat", { names: esc(names.join(", ")) })}</p></div>`
    }, messageOptions());
  });
}
