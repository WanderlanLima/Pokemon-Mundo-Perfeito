/**
 * Camada de compatibilidade v13 / v14.
 * Tudo que pode mudar de nome entre versões passa por aqui, para corrigir em um único lugar.
 */

/** Modo de rolagem atual do usuário (público, privado, cego…). */
export function currentRollMode() {
  try {
    return game.settings.get("core", "rollMode");
  } catch {
    return undefined;
  }
}

/** Opções da mensagem com o modo de rolagem atual. */
export function messageOptions() {
  const rollMode = currentRollMode();
  return rollMode ? { rollMode } : {};
}

/** Enriquecedor de texto (TextEditor foi movido para foundry.applications.ux no v13). */
export function enrichHTML(content, options = {}) {
  const TextEditor = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
  return TextEditor.enrichHTML(content ?? "", options);
}

/** Renderiza um template Handlebars. */
export function renderTemplate(path, data) {
  const fn = foundry.applications?.handlebars?.renderTemplate ?? globalThis.renderTemplate;
  return fn(path, data);
}

/** Pré-carrega templates/partials. */
export function loadTemplates(paths) {
  const fn = foundry.applications?.handlebars?.loadTemplates ?? globalThis.loadTemplates;
  return fn(paths);
}

/** Registro de fichas (DocumentSheetConfig mudou de lugar no v13). */
export function registerSheet(documentClass, scope, sheetClass, options) {
  const Config = foundry.applications?.apps?.DocumentSheetConfig ?? globalThis.DocumentSheetConfig;
  return Config.registerSheet(documentClass, scope, sheetClass, options);
}

export function unregisterSheet(documentClass, scope, sheetClass, options) {
  const Config = foundry.applications?.apps?.DocumentSheetConfig ?? globalThis.DocumentSheetConfig;
  return Config.unregisterSheet(documentClass, scope, sheetClass, options);
}
