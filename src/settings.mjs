import { SYSTEM_ID } from "./config.mjs";

/**
 * Configurações do sistema. Toda automação pode ser desligada pelo Mestre.
 * Convenção: chaves "auto*" = automações (escopo world).
 */
export function registerSettings() {
  const world = (key, type, def, extra = {}) => game.settings.register(SYSTEM_ID, key, {
    name: `PMP.Settings.${key}.name`,
    hint: `PMP.Settings.${key}.hint`,
    scope: "world",
    config: true,
    type,
    default: def,
    requiresReload: false,
    ...extra
  });

  // --- Progressão
  world("trainerLevelMethod", String, "gm", { choices: CONFIG.PMP.trainerLevelMethods });

  // --- Automações do Treinador
  world("autoTrainerHP", Boolean, true);
  world("autoTrainerAC", Boolean, true);
  world("autoAbilityBonuses", Boolean, true);
  world("autoGrantedSkills", Boolean, true);
  world("autoClassFeatures", Boolean, true);
  world("autoClassEffects", Boolean, true);
  world("autoPokemonFeats", Boolean, true);
  world("autoTrainerOptions", Boolean, true);
  world("autoMedicine", Boolean, true);
  world("autoDeathRules", Boolean, true);
  world("optionalNoDeath", Boolean, false);
  world("lifestyleHitDice", Boolean, true);

  // --- Pokémon
  world("pokemonProfSource", String, "level", { choices: { level: "PMP.Settings.pokemonProfSource.level", trainer: "PMP.Settings.pokemonProfSource.trainer" } });
  world("autoPokemonHP", Boolean, true);
  world("autoApplySpecies", Boolean, true);
  world("autoEvolutionHP", Boolean, true);
  world("autoLevelUp", Boolean, true);

  // --- Combate e Moves
  world("saveDCMode", String, "general", { choices: CONFIG.PMP.saveDCModes });
  world("stabMode", String, "point", { choices: { point: "PMP.Settings.stabMode.point", separate: "PMP.Settings.stabMode.separate" } });
  world("autoEffectiveness", Boolean, true);
  world("autoStab", Boolean, true);
  world("autoStages", Boolean, true);
  world("autoBosses", Boolean, true);
  world("autoEnvironment", Boolean, true);
  world("autoUtilityMoves", Boolean, true);
  world("creationWizard", Boolean, true);
  world("trainerFolders", Boolean, true, { onChange: v => { if (v) import("./helpers/trainer-folders.mjs").then(m => m.syncTrainerFolders()); } });
  world("doubleDice", Boolean, false);
  world("stageStacking", String, "normal", { choices: { normal: "PMP.Settings.stageStacking.normal", sources: "PMP.Settings.stageStacking.sources", none: "PMP.Settings.stageStacking.none" } });
  world("autoHeldItems", Boolean, true);
  world("autoSwitching", Boolean, true);
  world("autoTrainerWindow", Boolean, true);
  world("autoSharedActions", Boolean, true);
  world("autoConcentration", Boolean, true);
  world("autoTerrain", Boolean, true);
  world("autoAbilities", Boolean, true);
  world("autoBattleField", Boolean, true);
  world("autoMoveEffects", Boolean, true);
  world("autoMoveSpecial", Boolean, true);
  // --- Camada visual dos tokens (anéis, HP, menus, Pokébola, auras)
  world("tokenFx", Boolean, true, { requiresReload: true });
  // Escala dos menus da Pokébola/Estágios/Condições e do card de combate (cada jogador ajusta a sua).
  for (const key of ["menuScale", "ringScale", "cardScale"]) {
    game.settings.register(SYSTEM_ID, key, {
      name: `PMP.Settings.${key}.name`, hint: `PMP.Settings.${key}.hint`,
      scope: "client", config: true, type: Number, default: 1,
      range: key === "ringScale" ? { min: 0.5, max: 1.6, step: 0.05 } : { min: 0.6, max: 1.6, step: 0.05 }
    });
  }
  world("autoForms", Boolean, true);
  game.settings.register(SYSTEM_ID, "battleFieldState", {
    scope: "world", config: false, type: Object, default: {},
    // Fichas abertas recalculam deslocamento/CA das Passivas de clima.
    onChange: () => { for (const a of game.actors ?? []) if (a.type === "pokemon") { a.reset(); if (a.sheet?.rendered) a.sheet.render(); } }
  });
  world("autoMoveConditions", Boolean, true);
  world("autoApplyDamage", Boolean, false);
  world("autoPP", Boolean, true);
  world("autoLoyaltyCheck", Boolean, true);
  world("autoStatusTurnEffects", Boolean, true);
  world("autoGracePeriod", Boolean, true);
  world("autoFaint", Boolean, true);
  world("autoAreaTemplate", Boolean, true);
  world("autoCaptureDC", Boolean, true);
  world("showCaptureDC", Boolean, false);
  world("autoBallEffects", Boolean, true);
  world("dynamaxHPMode", String, "double", { choices: CONFIG.PMP.dynamaxHPModes });
  world("weatherEffects", Boolean, true);
  game.settings.register(SYSTEM_ID, "currentWeather", {
    scope: "world", config: false, type: String, default: "",
    onChange: () => { for (const a of game.actors ?? []) if (a.type === "pokemon") { a.reset(); if (a.sheet?.rendered) a.sheet.render(); } }
  });

  // --- Preferências do usuário
  game.settings.register(SYSTEM_ID, "showRollDialog", {
    name: "PMP.Settings.showRollDialog.name",
    hint: "PMP.Settings.showRollDialog.hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });

  // --- Interno: versão do esquema para migrações
  game.settings.register(SYSTEM_ID, "schemaVersion", {
    scope: "world", config: false, type: String, default: ""
  });
}
