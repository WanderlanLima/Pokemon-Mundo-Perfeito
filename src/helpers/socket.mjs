/**
 * Mudanças em documentos que o usuário não controla (ex.: o Pokémon do adversário recebe a reação
 * do seu Treinador): quem é dono aplica direto; os outros pedem ao Mestre ativo pelo socket.
 */
import { SYSTEM_ID } from "../config.mjs";

const CHANNEL = `system.${SYSTEM_ID}`;
/** Métodos que o Mestre aceita executar a pedido. */
const ALLOWED = new Set(["update", "applyDamage", "setFlag", "unsetFlag", "toggleStatusEffect", "updateEmbeddedDocuments"]);

/** Chama um método do documento como dono; sem permissão, pede ao Mestre ativo. */
export async function ownerCall(doc, method, ...args) {
  if (!doc || !ALLOWED.has(method)) return null;
  if (doc.isOwner) return doc[method](...args);
  if (!game.users.activeGM) {
    ui.notifications.warn(game.i18n.localize("PMP.Chat.needGM"));
    return null;
  }
  game.socket.emit(CHANNEL, { action: "call", uuid: doc.uuid, method, args });
  return null;
}

export const ownerUpdate = (doc, data) => ownerCall(doc, "update", data);

export function registerSocket() {
  game.socket.on(CHANNEL, async msg => {
    if (!game.users.activeGM?.isSelf) return;
    if (msg?.action !== "call" || !ALLOWED.has(msg.method)) return;
    const doc = await fromUuid(msg.uuid);
    if (doc) await doc[msg.method](...(msg.args ?? []));
  });
}
