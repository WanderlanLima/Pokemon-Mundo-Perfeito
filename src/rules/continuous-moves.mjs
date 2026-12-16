/**
 * Moves de efeito contínuo (Livro de Regras, Moves). Regras puras; o Foundry fica em helpers/continuous-moves.mjs.
 */

/** Efeitos de campo inteiro: rodadas de duração e se começam na rodada seguinte. */
export const GLOBAL_MOVES = Object.freeze({
  "trick-room": { key: "trickRoom", rounds: 5, nextRound: true, toggle: true },
  "gravity": { key: "gravity", rounds: 5 },
  "magic-room": { key: "magicRoom", rounds: 5, toggle: true },
  "wonder-room": { key: "wonderRoom", rounds: 5, toggle: true }
});

/** Efeitos de um lado (aliados do usuário). */
export const SIDE_MOVES = Object.freeze({
  "safeguard": { key: "safeguard", rounds: 5 },
  "mist": { key: "mist", rounds: 5 },
  "lucky-chant": { key: "luckyChant", rounds: 5 },
  "tailwind": { key: "tailwind", rounds: 4, nextRound: true }
});

/** Janela {from, until} em rodadas a partir do uso na rodada `round`. */
export function roundWindow(round, { rounds, nextRound = false }) {
  const from = round + (nextRound ? 1 : 0);
  return { from, until: from + rounds - 1 };
}
/** O efeito vale nesta rodada? */
export const activeIn = (w, round) => !!w && round >= (w.from ?? 0) && round <= (w.until ?? Infinity);

/** Moves de frenesi: duram este turno e mais 1d2; ao fim, o usuário fica confuso. */
export const RAMPAGE = new Set(["outrage", "thrash", "petal-dance", "raging-fury"]);

/** Stockpile: até 3 cargas; Spit Up e Swallow multiplicam os dados pelas cargas. */
export const STOCKPILE_MAX = 3;
export const stockpileMult = n => Math.max(1, Math.min(STOCKPILE_MAX, Math.trunc(Number(n) || 0)));

/** Fury Cutter: dados dobram a cada acerto em rodadas seguidas, até 4×. */
export function furyCutterMult(prev, { consecutive, hit }) {
  if (!hit) return 1;
  return consecutive ? Math.min(4, Math.max(1, prev) * 2) : 1;
}
/** O multiplicador desta jogada (o acerto anterior já dobrou). */
/** Rollout / Ice Ball: dobra a cada rodada seguida com acerto, até 16×. */
export const rolloutNow = (state, round) => (state && state.round === round - 1 ? Math.min(16, (state.mult ?? 1) * 2) : 1);
export const furyCutterNow = (state, round) => (state && state.round === round - 1 ? Math.min(4, (state.mult ?? 1) * 2) : 1);

/** Echoed Voice: cresce 1× por rodada seguida em que alguém o usa, até 5×; só uma vez por rodada. */
export function echoedVoiceMult(state, round) {
  if (!state) return 1;
  if (state.round === round) return state.mult ?? 1;
  if (state.round === round - 1) return Math.min(5, (state.mult ?? 1) + 1);
  return 1;
}

/** Perish Song no fim da contagem: desmaia, ou perde 5×nível se for de nível maior que o usuário. */
export function perishOutcome({ userLevel = 1, targetLevel = 1 } = {}) {
  return targetLevel > userLevel ? { faint: false, loss: 5 * targetLevel } : { faint: true, loss: 0 };
}

/** Dados extras por efeito contínuo neste Move (multiplicador sobre os dados). */
export function continuousDiceMult({ id = "", moveType = "", damaging = false, stockpile = 0, charge = false, defenseCurl = false, fury = 1, echoed = 1, rollout = 1 } = {}) {
  let m = 1;
  if (id === "spit-up" || id === "swallow") m *= stockpileMult(stockpile);
  if (charge && damaging && moveType === "electric") m *= 2;
  if (defenseCurl && (id === "rollout" || id === "ice-ball")) m *= 2;
  if (id === "fury-cutter") m *= Math.max(1, fury);
  if (id === "rollout" || id === "ice-ball") m *= Math.max(1, rollout);
  if (id === "echoed-voice") m *= Math.max(1, echoed);
  return m;
}

/** Ordem invertida da Trick Room: iniciativa negada (o desempate segue o mesmo). */
export const trickRoomInitiative = init => (init === null || init === undefined ? init : -init);
