/**
 * Progressão do Treinador ligada ao mundo: Pokédex (espécies registradas) e nível sugerido
 * pelo método da configuração "Progressão do Treinador" (Opção 1: equipe, Opção 2: Pokédex).
 */
import { SYSTEM_ID } from "../config.mjs";
import { trainerLevelProgress } from "../rules/trainer.mjs";
import { onPokemonJoined, pokedexReward } from "./class-actions.mjs";
import { featAllowed } from "../rules/trainer-classes.mjs";

const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** Todos os Pokémon do Treinador (equipe e PC). */
export function trainerPokemon(trainer) {
  if (!trainer) return [];
  return (game.actors ?? []).filter(a => a.type === "pokemon" && a.system.details.trainer === trainer.id);
}

/** Situação da progressão do Treinador, ou null se o nível é definido pelo Mestre. */
export function levelProgress(trainer) {
  if (!trainer || !["trainer", "npc"].includes(trainer.type)) return null;
  const method = game.settings.get(SYSTEM_ID, "trainerLevelMethod");
  const progress = trainerLevelProgress(method, {
    pokemonLevels: trainerPokemon(trainer).map(a => a.system.details.level),
    pokedex: trainer.system.details.pokedex?.count ?? 0
  });
  if (!progress) return null;
  return { ...progress, canLevel: progress.suggested > trainer.system.details.level };
}

/** Registra a espécie do Pokémon na Pokédex do seu Treinador. */
export async function registerSpecies(pokemon) {
  const trainer = pokemon?.system?.trainerActor;
  const name = pokemon?.system?.species?.name;
  if (!trainer?.isOwner || !name) return false;
  const species = trainer.system.details.pokedex?.species;
  if (!species || species.has(name)) return false;
  const before = species.size;
  await trainer.update({ "system.details.pokedex.species": [...species, name] });
  // Especialista em Captura: brindes a cada 40 espécies.
  await pokedexReward(trainer, before, before + 1);
  return true;
}

/**
 * Hook de criação/atualização de Pokémon: registra a espécie e avisa quando o Treinador
 * pode subir de nível pela progressão escolhida.
 */
export async function onPokemonChanged(actor, changed, userId) {
  if (actor.type !== "pokemon" || userId !== game.user.id) return;
  const relevant = !changed
    || foundry.utils.hasProperty(changed, "system.details.trainer")
    || foundry.utils.hasProperty(changed, "system.details.level")
    || foundry.utils.hasProperty(changed, "system.species");
  if (!relevant) return;
  await registerSpecies(actor);
  if (!changed || foundry.utils.hasProperty(changed, "system.details.trainer")) await onPokemonJoined(actor);
  const trainer = actor.system.trainerActor;
  const progress = levelProgress(trainer);
  if (progress?.canLevel && trainer.isOwner) {
    ui.notifications.info(T("PMP.LevelUp.available", { name: trainer.name, level: progress.suggested }));
  }
}

/** Migração: registra na Pokédex dos Treinadores as espécies dos Pokémon que já existem. */
export async function backfillPokedex() {
  const byTrainer = new Map();
  for (const mon of game.actors.filter(a => a.type === "pokemon")) {
    const trainer = mon.system.trainerActor;
    const name = mon.system.species?.name;
    if (!trainer || !name) continue;
    if (!byTrainer.has(trainer)) byTrainer.set(trainer, new Set(trainer.system.details.pokedex?.species ?? []));
    byTrainer.get(trainer).add(name);
  }
  for (const [trainer, species] of byTrainer) {
    if (species.size !== (trainer.system.details.pokedex?.species?.size ?? 0)) {
      await trainer.update({ "system.details.pokedex.species": [...species] });
    }
  }
}

/**
 * Migração 0.3.2: o alvo dos talentos (Treinador/Pokémon/os dois) agora segue os ícones do livro.
 * Atualiza os talentos já nas fichas pelo compêndio e avisa o Mestre dos que ficaram no ator errado.
 */
export async function migrateFeatTargets() {
  const pack = game.packs.get(`${SYSTEM_ID}.feats`);
  if (!pack) return;
  const index = await pack.getIndex({ fields: ["system.identifier", "system.target"] });
  const byKey = new Map();
  for (const e of index) {
    if (e.system?.identifier) byKey.set(e.system.identifier, e.system.target);
    byKey.set(e.name.toLowerCase(), e.system?.target);
  }
  const wrong = [];
  for (const actor of game.actors) {
    const updates = [];
    for (const feat of actor.items.filter(i => i.type === "feat")) {
      const target = byKey.get(feat.system.identifier) ?? byKey.get(feat.name.toLowerCase());
      if (!target) continue;
      if (target !== feat.system.target) updates.push({ _id: feat.id, "system.target": target });
      if (!featAllowed(target, actor.type)) wrong.push(`${actor.name}: ${feat.name}`);
    }
    if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
  }
  if (wrong.length) {
    await ChatMessage.implementation.create({
      content: `<div class="pmp-chat-card"><p>${T("PMP.Feat.migrated", { list: "" })}</p><ul>${wrong.map(w => `<li>${foundry.utils.escapeHTML(w)}</li>`).join("")}</ul></div>`,
      whisper: game.users.filter(u => u.isGM).map(u => u.id)
    });
  }
}
