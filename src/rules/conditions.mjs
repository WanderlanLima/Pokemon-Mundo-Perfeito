/**
 * Condições de Status do Pokémon — Livro de Regras, "Condições de Status".
 * Funções puras: recebem os números/rolagens e devolvem o que acontece.
 */
import { isImmuneToStatus } from "./types.mjs";

/** Status não voláteis: só um por vez. */
export const NON_VOLATILE = Object.freeze(["burned", "frozen", "paralyzed", "poisoned", "badlyPoisoned", "drowsy", "asleep"]);
/** Status voláteis: terminam fora de combate. */
export const VOLATILE = Object.freeze(["stunned", "confused", "charmed"]);

/**
 * Pode receber o status?
 * @param {string} status
 * @param {object} o
 * @param {string[]} o.types        tipos do Pokémon
 * @param {Set<string>|string[]} o.current  status atuais
 * @param {Set<string>|string[]} [o.grace]  status em período de carência
 * @param {string} [o.gender]       para Encantado
 * @returns {{ok:boolean, reason?:string, becomes?:string}}
 */
export function canApplyStatus(status, { types = [], current = [], grace = [], gender = "" } = {}) {
  const cur = new Set(current);
  if (isImmuneToStatus(status, types)) return { ok: false, reason: "typeImmune" };
  if (new Set(grace).has(status)) return { ok: false, reason: "grace" };
  if (status === "charmed" && (cur.has("charmed") || gender === "genderless" || !gender)) {
    return { ok: false, reason: cur.has("charmed") ? "already" : "genderless" };
  }
  // Sonolento de novo enquanto sonolento → Dormindo.
  if (status === "drowsy" && cur.has("drowsy")) return { ok: true, becomes: "asleep" };
  if (NON_VOLATILE.includes(status)) {
    const other = [...cur].find(s => NON_VOLATILE.includes(s) && s !== status);
    if (other && !(status === "asleep" && other === "drowsy")) return { ok: false, reason: "nonVolatile" };
  }
  if (cur.has(status)) return { ok: false, reason: "already" };
  return { ok: true };
}

/** Queimado: dano sem tipo = Prof ao fim do turno. */
export function burnDamage(prof) {
  return prof;
}

/** Envenenado: metade do nível (para cima), mínimo 2. */
export function poisonDamage(level) {
  return Math.max(2, Math.ceil(level / 2));
}

/** Gravemente envenenado: Prof × turnos consecutivos (começa em 1). */
export function badPoisonDamage(prof, turn) {
  return prof * Math.max(1, turn);
}

/** Congelado: d6 no início do turno; turno 1 precisa de 6, depois 5, 4…; sai sozinho quando qualquer resultado bastaria. */
export function frozenThreshold(turn) {
  return 7 - Math.max(1, turn);
}

export function thawCheck(turn, d6) {
  const need = frozenThreshold(turn);
  return need <= 1 || d6 >= need;
}

/** Dormindo: d6 ao fim do turno; turno 1 acorda com 5–6, turno 2 com 4–6, no fim do 3º acorda sozinho. */
export function wakeCheck(turn, d6) {
  if (turn >= 3) return true;
  return d6 >= (turn <= 1 ? 5 : 4);
}

/** Sonolento: turno 1 age normalmente; do 2º em diante alterna, começando sem poder usar Moves. */
export function drowsyCanUseMoves(turn) {
  if (turn <= 1) return true;
  return turn % 2 === 1;
}

/** Paralisado: d4 = 1 → o Move falha (sem gastar PP). */
export function paralysisFails(d4) {
  return d4 === 1;
}

/** Confuso: d6 de 5–6 → perde a concentração. */
export function confusionFails(d6) {
  return d6 >= 5;
}

/** Dano da confusão: ⌊nível/2⌋ (mín. 2) + modificador de FOR. */
export function confusionDamage(level, strMod) {
  return Math.max(0, Math.max(2, Math.floor(level / 2)) + strMod);
}

/** Duração da confusão: 1d4 + 1 turnos. */
export const CONFUSION_DURATION = "1d4 + 1";

/** Encantado: d4 de 1–2 → o Move falha. */
export function charmFails(d4) {
  return d4 <= 2;
}

/** Ordem das verificações antes de usar um Move. */
export const PRE_MOVE_ORDER = Object.freeze(["paralyzed", "confused", "charmed"]);

/** Moves que podem ser usados Dormindo ("Moves que permitam expressamente sua execução durante o sono"). */
export const SLEEP_MOVES = Object.freeze(["sleep-talk", "snore"]);

/**
 * Status que impedem usar Moves no turno (incapacitado): Congelado, Dormindo, Atordoado, Desmaiado,
 * Fascinado, Petrificado e Incapacitado. Sleep Talk e Snore funcionam Dormindo.
 */
export function blocksMoves(statuses = [], moveId = "") {
  const s = new Set(statuses);
  return ["frozen", "asleep", "stunned", "fainted", "fascinated", "petrified", "incapacitated"]
    .find(k => s.has(k) && !(k === "asleep" && SLEEP_MOVES.includes(moveId))) ?? null;
}

/** Status que um golpe crítico remove. */
export const CRIT_REMOVES = Object.freeze(["drowsy", "asleep"]);

/** Paralisado e Sonolento: deslocamento pela metade. */
export function statusMovementMult(statuses = []) {
  const s = new Set(statuses);
  return s.has("paralyzed") || s.has("drowsy") ? 0.5 : 1;
}

/** Paralisado: iniciativa pela metade (arredondado para baixo). */
export function paralyzedInitiative(init) {
  return Math.floor(Number(init) / 2);
}

/** Queimado: fórmula do dado de vida no descanso (rola 2×, fica com o menor). */
export function hitDieFormula(die, { burned = false } = {}) {
  return burned ? `2${die}kl` : `1${die}`;
}

/* -------------------------------------------- */
/*  Etapa 8: humanos e ajustes (p. 70–72)       */
/* -------------------------------------------- */

/** Número do turno sob Sonolento (1-based) a partir dos turnos já completados. */
export const drowsyTurn = completed => Math.max(0, Number(completed) || 0) + 1;

/** Confuso (humano), 1d6 no início do turno: 1–2 anda numa direção, 3–4 não age, 5–6 acaba. */
export const humanConfusion = d6 => (d6 <= 2 ? "wander" : d6 <= 4 ? "idle" : "end");

/** Direção do 1d8 (1 = norte, sentido horário). */
export const COMPASS = Object.freeze(["N", "NE", "L", "SE", "S", "SO", "O", "NO"]);
export const compass = d8 => COMPASS[(Math.max(1, Math.min(8, Number(d8) || 1)) - 1)];

/** Em Chamas (humano): 1d6 de fogo no fim do turno. Envenenado (humano): 1d6 no fim do turno. */
export const ON_FIRE_DAMAGE = "1d6";
export const HUMAN_POISON_DAMAGE = "1d6";

/** Perícias sociais (Enfeitiçado: quem enfeitiçou tem vantagem com a criatura). */
export const SOCIAL_SKILLS = Object.freeze(["per", "dec", "itm", "prf", "ins"]);

/** Petrificado: resistência a todo dano. */
export const petrifiedDamage = amount => Math.floor(Math.max(0, Number(amount) || 0) / 2);
