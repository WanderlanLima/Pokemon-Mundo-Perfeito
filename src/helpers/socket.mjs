/**
 * Mudanças em documentos que o usuário não controla (ex.: o Pokémon do adversário recebe a reação
 * do seu Treinador): quem é dono aplica direto; os outros pedem ao Mestre ativo pelo socket.
 */
import { SYSTEM_ID } from "../config.mjs";

const CHANNEL = `system.${SYSTEM_ID}`;
/** Métodos que o Mestre aceita executar a pedido. */
const ALLOWED = new Set(["update", "applyDamage", "applyCondition", "changeStage", "setFlag", "unsetFlag", "toggleStatusEffect", "updateEmbeddedDocuments"]);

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

/** Operações nomeadas que só o Mestre pode fazer (criar/apagar tokens e combatentes…). */
const GM_HANDLERS = new Map();

export function registerGMHandler(name, fn) {
  GM_HANDLERS.set(name, fn);
}

/** Executa a operação como Mestre: direto se for o Mestre ativo; senão, pede pelo socket. */
export async function gmRun(name, payload) {
  const fn = GM_HANDLERS.get(name);
  if (!fn) return null;
  if (game.users.activeGM?.isSelf) return fn(payload, game.user.id);
  if (!game.users.activeGM) {
    ui.notifications.warn(game.i18n.localize("PMP.Chat.needGM"));
    return null;
  }
  game.socket.emit(CHANNEL, { action: "run", name, payload });
  return null;
}

export function registerSocket() {
  game.socket.on(CHANNEL, async (msg, userId) => {
    if (!game.users.activeGM?.isSelf) return;
    if (msg?.action === "run") return GM_HANDLERS.get(msg.name)?.(msg.payload ?? {}, userId);
    if (msg?.action !== "call" || !ALLOWED.has(msg.method)) return;
    const doc = await fromUuid(msg.uuid);
    if (doc) await doc[msg.method](...(msg.args ?? []));
  });
}
