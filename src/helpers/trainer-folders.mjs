/**
 * Pastas dos Treinadores na aba Atores. Configuração: trainerFolders.
 *
 *  - Cada ficha de Treinador ganha uma pasta "Jogador (Personagem)". O jogador é o primeiro usuário
 *    (não Mestre) com permissão de Dono; sem jogador, quem criou a ficha. Muda o nome ou o dono → a pasta
 *    é renomeada.
 *  - Todo Pokémon do Treinador (campo Treinador da ficha, preenchido por captura, troca, doação ou à mão)
 *    vai para a pasta dele. Deixou de ser dele → vai para a pasta do novo Treinador, ou fica solto
 *    (fora de pastas), se não tiver Treinador.
 *  - Apagar o Treinador: os Pokémon dele ficam soltos e a pasta é apagada.
 * Só o Mestre ativo mexe nas pastas (jogadores não podem criar pastas).
 */
import { SYSTEM_ID } from "../config.mjs";

const enabled = () => {
  try { return game.settings.get(SYSTEM_ID, "trainerFolders"); } catch { return false; }
};
const isGM = () => game.users.activeGM?.isSelf;
const worldActor = a => !!a && !a.isToken && !a.pack && game.actors.has(a.id);

/** Pasta do Treinador (pela marca na pasta). */
export const folderOf = trainer => game.folders.find(f => f.type === "Actor" && f.getFlag(SYSTEM_ID, "trainer") === trainer?.id) ?? null;

/** Jogador dono da ficha (o primeiro não Mestre com permissão de Dono); senão, quem criou. */
function ownerName(trainer) {
  const OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  const player = game.users.find(u => !u.isGM && (trainer.ownership?.[u.id] ?? trainer.ownership?.default ?? 0) >= OWNER);
  if (player) return player.name;
  const creator = game.users.get(trainer.getFlag(SYSTEM_ID, "createdBy") ?? trainer._stats?.createdBy ?? "");
  return creator?.name ?? game.i18n.localize("PMP.Folders.noPlayer");
}
const folderName = trainer => `${ownerName(trainer)} (${trainer.name})`;

/** Cria a pasta do Treinador, ou acerta o nome dela. */
export async function ensureFolder(trainer) {
  if (!enabled() || trainer?.type !== "trainer" || !worldActor(trainer)) return null;
  const name = folderName(trainer);
  const cur = folderOf(trainer);
  if (cur) {
    if (cur.name !== name) await cur.update({ name });
    return cur;
  }
  return Folder.implementation.create({ name, type: "Actor", flags: { [SYSTEM_ID]: { trainer: trainer.id } } });
}

/** Treinador atual do Pokémon (o campo aceita id ou uuid). */
function trainerOf(pokemon) {
  const id = pokemon?.system?.details?.trainer;
  if (!id) return null;
  const t = game.actors.get(id) ?? (String(id).includes(".") ? fromUuidSync(id) : null);
  return t?.type === "trainer" ? t : null;
}

/** Põe o Pokémon na pasta do Treinador dele, ou solto se ele saiu de uma pasta de Treinador. */
export async function placePokemon(pokemon) {
  if (!enabled() || pokemon?.type !== "pokemon" || !worldActor(pokemon)) return;
  const trainer = trainerOf(pokemon);
  if (trainer) {
    const folder = await ensureFolder(trainer);
    if (folder && pokemon.folder?.id !== folder.id) await pokemon.update({ folder: folder.id });
    return;
  }
  // Sem Treinador: se estava numa pasta de Treinador, fica solto.
  if (pokemon.folder?.getFlag(SYSTEM_ID, "trainer")) await pokemon.update({ folder: null });
}

/** Acerta todas as pastas e Pokémon (ao ligar a configuração ou ao carregar o mundo). */
export async function syncTrainerFolders() {
  if (!enabled() || !isGM()) return;
  for (const t of game.actors.filter(a => a.type === "trainer")) {
    const folder = await ensureFolder(t);
    // O Treinador solto vai para a própria pasta (um que já está noutra pasta fica onde está).
    if (folder && !t.folder) await t.update({ folder: folder.id });
  }
  for (const p of game.actors.filter(a => a.type === "pokemon")) await placePokemon(p);
}

export function registerTrainerFolders() {
  Hooks.on("createActor", async (actor, options, userId) => {
    if (!isGM() || !enabled()) return;
    if (actor.type === "trainer") {
      if (!actor.getFlag(SYSTEM_ID, "createdBy")) await actor.setFlag(SYSTEM_ID, "createdBy", userId);
      const folder = await ensureFolder(actor);
      // O Treinador fica na própria pasta também.
      if (folder && actor.folder?.id !== folder.id) await actor.update({ folder: folder.id });
    } else if (actor.type === "pokemon") await placePokemon(actor);
  });
  Hooks.on("updateActor", async (actor, changed) => {
    if (!isGM() || !enabled()) return;
    if (actor.type === "trainer" && ("name" in changed || "ownership" in changed)) await ensureFolder(actor);
    if (actor.type === "pokemon" && foundry.utils.hasProperty(changed, "system.details.trainer")) await placePokemon(actor);
  });
  Hooks.on("deleteActor", async actor => {
    if (!isGM() || !enabled() || actor.type !== "trainer") return;
    const folder = folderOf(actor);
    if (!folder) return;
    const inside = game.actors.filter(a => a.folder?.id === folder.id);
    if (inside.length) await Actor.implementation.updateDocuments(inside.map(a => ({ _id: a.id, folder: null })));
    await folder.delete();
  });
  Hooks.once("ready", () => syncTrainerFolders());
  if (globalThis.pmp) Object.assign(globalThis.pmp, { syncTrainerFolders });
}
