/**
 * Campo de batalha no Foundry: clima e terreno criados por Moves (Rain Dance, Electric Terrain…) e Passivas
 * (Drizzle, Electric Surge, Primal…). Guardado numa configuração do mundo; só o Mestre grava (gmRun "battlefield").
 * Dura 5 rodadas do combate; o clima Primal dura enquanto o portador estiver em campo; Cloud Nine/Air Lock suprimem o clima.
 * Configuração: autoBattleField. Regras em rules/battlefield.mjs.
 */
import { groundedOverride } from "./continuous-moves.mjs";
import { teraformZeroActive } from "./transformer.mjs";
import { isFlying as isFlyingNow } from "./condition-effects.mjs";
import { SYSTEM_ID } from "../config.mjs";
import {
  BATTLE_WEATHER, BATTLE_TERRAINS, FIELD_MOVES, weatherChange, fieldUntil, fieldExpired, isGrounded
} from "../rules/battlefield.mjs";
import { itemKey } from "../rules/held-items.mjs";
import { SECRET_POWER_ENVS } from "../rules/move-effects.mjs";
import { registerGMHandler, gmRun } from "./socket.mjs";
import { abilityKeys } from "./abilities.mjs";
import { heldKeys } from "./held-items.mjs";
import { fieldExtension } from "../rules/extras.mjs";
import { seedsOnTerrain } from "./extras.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const STATE = "battleFieldState";

export function fieldEnabled() {
  return game.settings.get(SYSTEM_ID, "autoBattleField");
}

function state() {
  return foundry.utils.deepClone(game.settings.get(SYSTEM_ID, STATE) ?? {}) ?? {};
}

export const weatherLabel = key => (key ? T(`PMP.Field.weather.${key}`) : T("PMP.Field.none"));
export const terrainLabel = key => (key ? T(`PMP.Field.terrain.${key}`) : T("PMP.Field.none"));

/** Pokémon nos tokens da cena (vivos). */
function fieldPokemon() {
  return (canvas?.scene?.tokens ?? []).map(t => t.actor).filter(a => a?.type === "pokemon" && a.system.attributes.hp.value > 0);
}

/** Cloud Nine / Air Lock em campo: o clima não tem efeito. */
export function weatherSuppressed() {
  return fieldPokemon().some(a => { const k = abilityKeys(a); return k.has("cloud-nine") || k.has("air-lock"); });
}

/** O portador do clima Primal continua em campo? */
function holderPresent(entry) {
  if (!entry?.holder) return true;
  const a = fromUuidSync(entry.holder);
  return !!a && a.system?.attributes?.hp?.value > 0 && fieldPokemon().includes(a);
}

/** Clima de batalha em vigor (chave de BATTLE_WEATHER ou ""). */
export function battleWeather({ raw = false } = {}) {
  if (!fieldEnabled()) return "";
  const w = state().weather;
  if (!w?.key || fieldExpired(w, game.combat?.round ?? 0) || !holderPresent(w)) return "";
  if (!raw && (weatherSuppressed() || teraformZeroActive())) return "";
  return w.key;
}

/** Terreno de batalha em vigor. */
export function battleTerrain() {
  if (!fieldEnabled()) return "";
  const t = state().terrain;
  if (!t?.key || fieldExpired(t, game.combat?.round ?? 0)) return "";
  // Teraform Zero: o terreno criado em batalha não tem efeito.
  if (teraformZeroActive()) return "";
  return t.key;
}

/** Clima natural (tabela d100) em vigor, se não houver clima de batalha nem supressão. */
export function naturalWeather() {
  if (!game.settings.get(SYSTEM_ID, "weatherEffects")) return "";
  if (battleWeather({ raw: true }) || (fieldEnabled() && weatherSuppressed())) return "";
  return game.settings.get(SYSTEM_ID, "currentWeather") ?? "";
}

/**
 * Clima para o cálculo da ficha (deslocamento, CA): só configurações, sem olhar os tokens da cena
 * (percorrer tokens durante o preparo dos dados pode criar atores sintéticos em recursão).
 * Não considera Cloud Nine nem a saída do portador do clima Primal.
 */
export function storedWeather() {
  if (fieldEnabled()) {
    const w = state().weather;
    if (w?.key && !fieldExpired(w, game.combat?.round ?? 0)) return w.key;
  }
  return game.settings.get(SYSTEM_ID, "weatherEffects") ? game.settings.get(SYSTEM_ID, "currentWeather") ?? "" : "";
}

/** Clima para as Passivas (Swift Swim, Solar Power, Leaf Guard…): o de batalha, senão o natural. */
export function abilityWeather() {
  return battleWeather() || naturalWeather();
}

/** O Pokémon está no chão (terrenos)? */
export function grounded(actor) {
  if (actor?.type !== "pokemon") return true;
  // Gravity, Smack Down, Ingrain, Roost (no chão); Magnet Rise, Telekinesis (elevado).
  const forced = groundedOverride(actor);
  if (forced !== null) return forced;
  // Em voo a mais de 3 m do chão: elevado (p. 52).
  try { if (isFlyingNow(actor)) return false; } catch { /* sem cena */ }
  return isGrounded({ types: actor.system.typeList ?? [], abilityKeys: abilityKeys(actor), heldKeys: heldKeys(actor) });
}

/* -------------------------------------------- */
/*  Mudar o campo                               */
/* -------------------------------------------- */

/**
 * Pede ao Mestre para criar clima/terreno.
 * @param {object} p {weather?, terrain?, actorUuid?, source: nome do Move/Passiva}
 */
export function setBattleField(p) {
  if (!fieldEnabled() || (!p.weather && !p.terrain)) return null;
  return gmRun("battlefield", p);
}

/** O Move cria clima/terreno? */
export function fieldFromMove(actor, item) {
  const f = FIELD_MOVES[item.system.identifier || itemKey(item.name)];
  if (!f) return null;
  return setBattleField({ ...f, actorUuid: actor.uuid, source: item.name });
}

async function announce(html) {
  return ChatMessage.implementation.create({
    content: `<div class="pmp-chat-card pmp-field-card"><p><i class="fa-solid fa-cloud-sun-rain"></i> ${html}</p></div>`
  });
}

async function gmSetField({ weather = null, terrain = null, actorUuid = null, source = "", primal = false, clear = null, manual = false }, userId) {
  const user = game.users.get(userId) ?? game.user;
  const actor = actorUuid ? fromUuidSync(actorUuid) : null;
  // O campo vale para todos e não tira nada de ninguém: qualquer jogador pode pedir (Seed Sower no Pokémon do Mestre…).
  if (manual && !user.isGM) return;
  const s = state();
  const round = game.combat?.started ? game.combat.round : null;
  const until = round === null ? null : fieldUntil(round);
  const who = esc(actor?.name ?? "");
  if (clear === "weather" || clear === "all") s.weather = null;
  if (clear === "terrain" || clear === "all") s.terrain = null;
  const lines = [];
  let newTerrain = null;
  if (clear) lines.push(T("PMP.Field.cleared"));
  if (weather && BATTLE_WEATHER[weather]) {
    const current = s.weather && !fieldExpired(s.weather, round ?? 0) && holderPresent(s.weather) ? s.weather : null;
    const change = weatherChange(current, weather);
    if (change === "same") lines.push(T("PMP.Field.same", { field: weatherLabel(weather) }));
    else if (change === "blocked") lines.push(T("PMP.Field.blocked", { source: esc(source), field: weatherLabel(current.key) }));
    else {
      const isPrimal = !!BATTLE_WEATHER[weather].primal || primal;
      // Damp/Heat/Icy/Smooth Rock: +3 rodadas no clima criado pelo portador.
      const ext = until !== null && actor ? fieldExtension(heldKeys(actor), { weather }) : 0;
      s.weather = { key: weather, until: isPrimal || manual ? null : (until === null ? null : until + ext), holder: isPrimal ? actorUuid : null, source };
      lines.push(T("PMP.Field.weatherSet", { name: who, source: esc(source), field: weatherLabel(weather) })
        + (s.weather.until ? ` ${T("PMP.Field.until", { round: s.weather.until })}` : ""));
    }
  }
  if (terrain && BATTLE_TERRAINS.includes(terrain)) {
    const current = s.terrain && !fieldExpired(s.terrain, round ?? 0) ? s.terrain : null;
    if (current?.key === terrain) lines.push(T("PMP.Field.same", { field: terrainLabel(terrain) }));
    else {
      // Terrain Extender: +3 rodadas no terreno criado pelo portador.
      const ext = until !== null && actor ? fieldExtension(heldKeys(actor), { terrain }) : 0;
      s.terrain = { key: terrain, until: manual ? null : (until === null ? null : until + ext), source };
      newTerrain = terrain;
      lines.push(T("PMP.Field.terrainSet", { name: who, source: esc(source), field: terrainLabel(terrain) })
        + (s.terrain.until ? ` ${T("PMP.Field.until", { round: s.terrain.until })}` : ""));
    }
  }
  await game.settings.set(SYSTEM_ID, STATE, s);
  if (lines.length) await announce(lines.join("<br>"));
  // Seeds: quem está no campo consome a do terreno novo.
  if (newTerrain) await seedsOnTerrain(newTerrain, fieldPokemon());
  // Electric Terrain acorda quem está no chão.
  if (terrain === "electric" && s.terrain?.key === "electric") {
    for (const a of fieldPokemon()) {
      if (!grounded(a)) continue;
      for (const st of ["asleep", "drowsy"]) {
        if (!a.statuses.has(st)) continue;
        await a.toggleStatusEffect(st, { active: false });
        await announce(T("PMP.Field.woke", { name: esc(a.name), field: terrainLabel("electric") }));
      }
    }
  }
}

/** Fim do combate: o campo volta ao normal. */
export async function clearBattleField({ silent = false } = {}) {
  const s = state();
  if (!s.weather && !s.terrain) return;
  await game.settings.set(SYSTEM_ID, STATE, {});
  if (!silent) await announce(T("PMP.Field.cleared"));
}

/** Início de rodada: clima/terreno que acabaram; Primal sem portador. */
export async function expireBattleField(combat) {
  const s = state();
  const lines = [];
  if (s.weather && (fieldExpired(s.weather, combat.round) || !holderPresent(s.weather))) {
    lines.push(T("PMP.Field.ended", { field: weatherLabel(s.weather.key) }));
    s.weather = null;
  }
  if (s.terrain && fieldExpired(s.terrain, combat.round)) {
    lines.push(T("PMP.Field.ended", { field: terrainLabel(s.terrain.key) }));
    s.terrain = null;
  }
  if (!lines.length) return;
  await game.settings.set(SYSTEM_ID, STATE, s);
  await announce(lines.join("<br>"));
}

/* -------------------------------------------- */
/*  Ferramenta do Mestre                        */
/* -------------------------------------------- */

export async function battleFieldDialog() {
  if (!game.user.isGM) return;
  const s = state();
  const opt = (list, cur, label) => [`<option value="">${T("PMP.Field.none")}</option>`,
    ...list.map(k => `<option value="${k}" ${k === cur ? "selected" : ""}>${label(k)}</option>`)].join("");
  const res = await foundry.applications.api.DialogV2.wait({
    window: { title: T("PMP.Field.title") }, rejectClose: false,
    content: `<div class="pmp-wizard">
      <div class="form-group"><label>${T("PMP.Field.weatherLabel")}</label><select name="weather">${opt(Object.keys(BATTLE_WEATHER), battleWeather({ raw: true }), weatherLabel)}</select></div>
      <div class="form-group"><label>${T("PMP.Field.terrainLabel")}</label><select name="terrain">${opt(BATTLE_TERRAINS, battleTerrain(), terrainLabel)}</select></div>
      <div class="form-group"><label>${T("PMP.Field.duration")}</label><input type="checkbox" name="timed" ${game.combat?.started ? "checked" : ""}></div>
      <div class="form-group"><label>${T("PMP.Field.environment")}</label><select name="environment">${opt(SECRET_POWER_ENVS, canvas?.scene?.getFlag(SYSTEM_ID, "environment") ?? "", k => T(`PMP.Field.env.${k}`))}</select></div>
      <p class="hint">${T("PMP.Field.hint")}</p></div>`,
    buttons: [
      { action: "clear", label: T("PMP.Field.clear"), icon: "fa-solid fa-eraser", callback: () => ({ clear: true }) },
      { action: "set", label: T("PMP.Weather.set"), icon: "fa-solid fa-check", default: true,
        callback: (ev, b) => ({ weather: b.form.elements.weather.value, terrain: b.form.elements.terrain.value, timed: b.form.elements.timed.checked,
          environment: b.form.elements.environment.value }) }
    ]
  });
  if (!res) return;
  if (res.clear) return clearBattleField();
  // Ambiente da cena (Secret Power): fica na cena, não acaba com o combate.
  if (canvas?.scene && (res.environment ?? "") !== (canvas.scene.getFlag(SYSTEM_ID, "environment") ?? "")) {
    if (res.environment) await canvas.scene.setFlag(SYSTEM_ID, "environment", res.environment);
    else await canvas.scene.unsetFlag(SYSTEM_ID, "environment");
  }
  const round = game.combat?.started ? game.combat.round : null;
  const until = res.timed && round !== null ? fieldUntil(round) : null;
  const next = {
    weather: res.weather ? { key: res.weather, until: BATTLE_WEATHER[res.weather]?.primal ? null : until, holder: null, source: T("PMP.Field.gm") } : null,
    terrain: res.terrain ? { key: res.terrain, until, source: T("PMP.Field.gm") } : null
  };
  await game.settings.set(SYSTEM_ID, STATE, next);
  await announce(`${T("PMP.Field.weatherLabel")}: <strong>${weatherLabel(res.weather)}</strong> · ${T("PMP.Field.terrainLabel")}: <strong>${terrainLabel(res.terrain)}</strong>`
    + (until ? ` ${T("PMP.Field.until", { round: until })}` : ""));
}

export function registerBattleField() {
  registerGMHandler("battlefield", gmSetField);
  // Clima Primal acaba quando o portador sai.
  Hooks.on("pmp.pokemonRecalled", async actor => {
    if (!game.users.activeGM?.isSelf) return;
    const w = state().weather;
    if (w?.holder && w.holder === actor.uuid) {
      await game.settings.set(SYSTEM_ID, STATE, { ...state(), weather: null });
      await announce(T("PMP.Field.ended", { field: weatherLabel(w.key) }));
    }
  });
}
