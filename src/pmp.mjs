/**
 * Pokémon Mundo Perfeito — sistema para Foundry VTT v13+ (preparado para v14).
 */
import { registerContinuousMoves } from "./helpers/continuous-moves.mjs";
import { registerCombatActions } from "./helpers/combat-actions.mjs";
import { registerConcentration } from "./helpers/concentration.mjs";
import { registerTerrain, registerTerrainBehavior } from "./helpers/terrain.mjs";
import { registerGrapple } from "./helpers/grapple.mjs";
import { registerBosses } from "./helpers/bosses.mjs";
import { registerTransformer } from "./helpers/transformer.mjs";
import { registerEnvironment } from "./helpers/environment.mjs";
import { registerUtilityMoves } from "./helpers/move-utility.mjs";
import { registerTrainerFolders } from "./helpers/trainer-folders.mjs";
import { registerTrainerCreator } from "./applications/trainer-creator.mjs";
import { registerNarrative } from "./helpers/trainer-narrative.mjs";
import { PMP, SYSTEM_ID } from "./config.mjs";
import { registerSettings } from "./settings.mjs";
import { registerSheet, unregisterSheet, loadTemplates } from "./helpers/compat.mjs";
import { signed } from "./rules/core.mjs";
import TrainerData from "./data/actor/trainer.mjs";
import PokemonData from "./data/actor/pokemon.mjs";
import { pokemonItemModels } from "./data/item/pokemon-items.mjs";
import { itemDataModels } from "./data/item/types.mjs";
import PMPActor from "./documents/actor.mjs";
import PMPItem from "./documents/item.mjs";
import PMPCombat from "./documents/combat.mjs";
import { registerTrainerWindow } from "./helpers/trainer-window.mjs";
import { registerActions } from "./helpers/actions.mjs";
import TrainerSheet from "./applications/sheets/trainer-sheet.mjs";
import PokemonSheet from "./applications/sheets/pokemon-sheet.mjs";
import { onRenderChatMessage } from "./documents/move-workflow.mjs";
import { onRenderSpecialMessage } from "./helpers/move-special.mjs";
import { onHeldConsumed, registerExtras } from "./helpers/extras.mjs";
import { attemptFlee } from "./helpers/trapping.mjs";
import { registerFieldEffects, onRenderFieldFxMessage } from "./helpers/field-effects.mjs";
import { registerTokenFx } from "./canvas/token-fx.mjs";
import { registerTokenMenus } from "./canvas/token-menus.mjs";
import { registerSummonFx } from "./canvas/summon-fx.mjs";
import { registerPokeball } from "./canvas/pokeball.mjs";
import { registerCapture } from "./helpers/capture.mjs";
import { registerAuras } from "./canvas/auras.mjs";
import * as moveWorkflow from "./documents/move-workflow.mjs";
import { registerCombatHooks } from "./helpers/combat.mjs";
import * as wizards from "./applications/wizards.mjs";
import * as gmTools from "./applications/gm-tools.mjs";
import * as battleForms from "./helpers/battle-forms.mjs";
import PMPItemSheet from "./applications/sheets/item-sheet.mjs";
import * as rules from "./rules/index.mjs";
import { onPokemonChanged, backfillPokedex, migrateFeatTargets } from "./helpers/trainer-progress.mjs";
import { levelUpTrainer } from "./applications/trainer-level-up.mjs";
import { registerSocket } from "./helpers/socket.mjs";
import { registerSwitching } from "./helpers/switching.mjs";
import { registerBattleField, battleFieldDialog } from "./helpers/battlefield.mjs";
import { registerAbilityBattle } from "./helpers/ability-battle.mjs";
import { warmMoveEffects } from "./helpers/move-effects.mjs";
import { registerForms } from "./helpers/forms.mjs";
import { addReactionButtons } from "./helpers/class-reactions.mjs";
import { onRenderSceneConfig } from "./helpers/pokemon-feats.mjs";
import { migrateTrainerOptions } from "./helpers/trainer-options.mjs";
import { migrateItemArt } from "./helpers/item-shop.mjs";

Hooks.once("init", () => {
  console.log(`${SYSTEM_ID} | Inicializando Pokémon Mundo Perfeito`);

  CONFIG.PMP = PMP;
  globalThis.pmp = game.pmp = { config: PMP, rules, documents: { PMPActor, PMPItem }, moves: moveWorkflow, wizards, tools: gmTools, forms: battleForms, levelUp: wizards.levelUp, levelUpTrainer, flee: attemptFlee };

  // Documentos
  CONFIG.Actor.documentClass = PMPActor;
  CONFIG.Item.documentClass = PMPItem;
  CONFIG.Combat.documentClass = PMPCombat;

  // Modelos de dados
  Object.assign(CONFIG.Actor.dataModels, { trainer: TrainerData, npc: TrainerData, pokemon: PokemonData });
  Object.assign(CONFIG.Item.dataModels, itemDataModels, pokemonItemModels);
  // Comportamento de Região "Terreno" (difícil, perigoso, molhado…).
  registerTerrainBehavior();

  // Iniciativa: d20 + DES (+ bônus). Desempate pelo valor de DES e depois por sorteio (documents/combat.mjs).
  CONFIG.Combat.initiative = { formula: "1d20 + @attributes.init.value", decimals: 0 };

  // Ícones de tipo de documento na barra lateral
  CONFIG.Actor.typeIcons = { trainer: "fa-solid fa-user", npc: "fa-solid fa-user-tie", pokemon: "fa-solid fa-paw" };
  CONFIG.Item.typeIcons = { move: "fa-solid fa-burst", pokemonAbility: "fa-solid fa-star", species: "fa-solid fa-book-atlas" };

  registerSettings();

  // Condições do sistema no HUD do token (mantém "morto" do core para Treinadores).
  const dead = CONFIG.statusEffects.find(e => e.id === "dead");
  CONFIG.statusEffects = [
    ...Object.entries(PMP.conditions).map(([id, c]) => ({ id, name: c.label, img: c.img })),
    ...(dead ? [dead] : [])
  ];
  CONFIG.specialStatusEffects.DEFEATED = "fainted";

  // Fichas
  // Remove as fichas genéricas do core (o caminho muda entre versões; falhar aqui não é crítico).
  try {
    unregisterSheet(Actor, "core", foundry.appv1.sheets.ActorSheet);
    unregisterSheet(Item, "core", foundry.appv1.sheets.ItemSheet);
  } catch (err) {
    console.debug(`${SYSTEM_ID} | Fichas core não removidas`, err);
  }
  registerSheet(Actor, SYSTEM_ID, TrainerSheet, {
    types: ["trainer", "npc"], makeDefault: true, label: "PMP.Sheet.trainer"
  });
  registerSheet(Actor, SYSTEM_ID, PokemonSheet, {
    types: ["pokemon"], makeDefault: true, label: "PMP.Sheet.pokemon"
  });
  registerSheet(Item, SYSTEM_ID, PMPItemSheet, { makeDefault: true, label: "PMP.Sheet.item" });

  registerHandlebarsHelpers();
  loadTemplates([
    `systems/${SYSTEM_ID}/templates/item/parts/uses.hbs`,
    `systems/${SYSTEM_ID}/templates/actor/parts/item-row.hbs`,
    `systems/${SYSTEM_ID}/templates/actor/parts/move-row.hbs`
  ]);

  registerCombatHooks();
  registerTrainerWindow();
  registerActions();
  registerContinuousMoves();
  registerCombatActions();
  registerConcentration();
  registerTerrain();
  registerGrapple();
  registerBosses();
  registerTransformer();
  registerEnvironment();
  registerUtilityMoves();
  registerTrainerFolders();
  registerTrainerCreator();
  registerSwitching();
  registerNarrative();
  registerExtras();
  registerFieldEffects();
  registerTokenFx();
  registerTokenMenus();
  registerSummonFx();
  registerPokeball();
  registerCapture();
  registerAuras();
  registerBattleField();
  registerAbilityBattle();
  registerForms();
  // Botões do Mestre no diretório de Atores.
  Hooks.on("renderActorDirectory", (app, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    // Jogadores que podem criar atores: só o assistente de criação de Treinador.
    if (!game.user.isGM) {
      const head = root?.querySelector(".directory-header .header-actions") ?? root?.querySelector(".directory-header");
      if (!head || head.querySelector(".pmp-creator-btn") || !game.user.can("ACTOR_CREATE")) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pmp-creator-btn";
      b.innerHTML = `<i class="fa-solid fa-user-plus"></i> ${game.i18n.localize("PMP.Wizard.trainerTitle")}`;
      b.addEventListener("click", () => wizards.createTrainer());
      head.after(b);
      return;
    }
    const header = root?.querySelector(".directory-header .header-actions") ?? root?.querySelector(".directory-header");
    if (!header || header.querySelector(".pmp-gm-tools")) return;
    const bar = document.createElement("div");
    bar.className = "pmp-gm-tools action-buttons flexrow";
    const buttons = [
      ["fa-user-plus", "PMP.Wizard.trainerTitle", () => wizards.createTrainer()],
      ["fa-dice", "PMP.Encounter.title", () => gmTools.encounter()],
      ["fa-star", "PMP.XP.title", () => wizards.distributeXP()],
      ["fa-fish", "PMP.Fishing.title", () => gmTools.fishing()],
      ["fa-cloud-sun", "PMP.Weather.title", () => gmTools.weather()],
      ["fa-cloud-bolt", "PMP.Field.title", () => battleFieldDialog()]
    ];
    for (const [icon, label, fn] of buttons) {
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `<i class="fa-solid ${icon}"></i> ${game.i18n.localize(label)}`;
      b.addEventListener("click", fn);
      bar.append(b);
    }
    header.after(bar);
  });

  // Fichas de Treinador abertas acompanham mudanças nos seus Pokémon.
  Hooks.on("updateActor", actor => {
    if (actor.type !== "pokemon") return;
    const trainer = game.actors.get(actor.system.details.trainer);
    if (trainer?.sheet?.rendered) trainer.sheet.render();
  });
  // Pokédex do Treinador e aviso de nível disponível.
  Hooks.on("createActor", (actor, options, userId) => onPokemonChanged(actor, null, userId));
  Hooks.on("updateActor", (actor, changed, options, userId) => onPokemonChanged(actor, changed, userId));
  // Soltar uma espécie do compêndio na cena gera um Pokémon selvagem e cria o token.
  Hooks.on("dropCanvasData", (canvas, data) => {
    if (data.type !== "Item" || !game.user.isGM) return;
    let indexed = null;
    try { indexed = fromUuidSync(data.uuid, { strict: false }); } catch { indexed = null; }
    if (indexed?.type !== "species") return;
    fromUuid(data.uuid).then(async item => {
      const actor = await wizards.generatePokemon({ species: item, wild: true });
      if (!actor) return;
      const td = await actor.getTokenDocument({ x: data.x, y: data.y });
      td.updateSource({ x: data.x - (td.width * canvas.grid.size) / 2, y: data.y - (td.height * canvas.grid.size) / 2 });
      await canvas.scene.createEmbeddedDocuments("Token", [td.toObject()]);
    });
    return false;
  });
  Hooks.on("renderChatMessageHTML", onRenderChatMessage);
  Hooks.on("renderChatMessageHTML", onRenderSpecialMessage);
  Hooks.on("renderChatMessageHTML", onRenderFieldFxMessage);
  Hooks.on("pmp.heldConsumed", onHeldConsumed);
  // Reações das Habilidades de Classe (Mestre de Batalha, Sabotagem, Apoiador…).
  Hooks.on("renderChatMessageHTML", addReactionButtons);
  // Terreno da cena (talento Adepto de Terreno).
  Hooks.on("renderSceneConfig", onRenderSceneConfig);
});

Hooks.once("ready", async () => {
  console.log(`${SYSTEM_ID} | Pronto`);
  registerSocket();
  await migrateWorld();
  // Efeitos dos Moves dos compêndios (itens antigos usam estes).
  warmMoveEffects();
});

/** Espécies que ganharam arte na 0.3.26: Pokémon já criados com a imagem padrão recebem a arte. */
const NEW_ART_0326 = ["castform-forma-sol", "castform-forma-chuva", "castform-forma-neve", "darmanitan-modo-zen", "walking-wake",
  "iron-leaves", "dipplin", "poltchageist", "sinistcha", "okidogi", "munkidori", "fezandipiti", "archaludon", "raging-bolt",
  "iron-crown", "terapagos", "terapagos-forma-terastal", "pecharunt"];
async function migrateNewSpeciesArt() {
  const plain = img => !img || img === CONST.DEFAULT_TOKEN || img.startsWith("icons/");
  let n = 0;
  for (const a of game.actors ?? []) {
    const id = a.type === "pokemon" ? a.system.species?.identifier : null;
    if (!id || !NEW_ART_0326.includes(id)) continue;
    const art = `systems/${SYSTEM_ID}/assets/pokemon/${id}.webp`;
    const upd = {};
    if (plain(a.img)) upd.img = art;
    if (plain(a.prototypeToken?.texture?.src)) upd["prototypeToken.texture.src"] = art;
    if (Object.keys(upd).length) { await a.update(upd); n++; }
  }
  if (n) ui.notifications.info(game.i18n.format("PMP.Migration.speciesArt", { n }));
}

/** Migrações do mundo (só o Mestre ativo), guiadas pela configuração schemaVersion. */
async function migrateWorld() {
  if (!game.user.isActiveGM) return;
  const current = game.settings.get(SYSTEM_ID, "schemaVersion") || "0.0.0";
  const isNewer = foundry.utils.isNewerVersion;
  try {
    if (isNewer("0.3.1", current)) await backfillPokedex();
    if (isNewer("0.3.2", current)) await migrateFeatTargets();
    if (isNewer("0.3.4", current)) await migrateTrainerOptions();
    if (isNewer("0.3.24", current)) await migrateItemArt();
    if (isNewer("0.3.26", current)) await migrateNewSpeciesArt();
    await game.settings.set(SYSTEM_ID, "schemaVersion", game.system.version);
  } catch (err) {
    console.error(`${SYSTEM_ID} | Falha na migração`, err);
  }
}

function registerHandlebarsHelpers() {
  Handlebars.registerHelper("pmpSigned", n => signed(n));
  Handlebars.registerHelper("pmpTypeColor", type => CONFIG.PMP.types[type]?.color ?? "#888");
  Handlebars.registerHelper("pmpArray", (...args) => args.slice(0, -1));
  Handlebars.registerHelper("pmpRange", n => Array.from({ length: Math.max(0, Number(n) || 0) }, (_, i) => i));
  Handlebars.registerHelper("pmpTypeLabel", type => game.i18n.localize(CONFIG.PMP.types[type]?.label ?? ""));
}
