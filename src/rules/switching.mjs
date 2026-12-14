/**
 * Recolher e liberar Pokémon (Livro de Regras, "Recolhendo e Liberando um Pokémon"):
 *  - recolher: o Treinador deve estar a até 18 m do Pokémon;
 *  - liberar: o Pokémon aparece a até 4,5 m do Treinador;
 *  - trocar antes de desmaiar custa uma ação (ação bônus com Troca Rápida), o novo Pokémon fica na posição
 *    de iniciativa do que saiu e rola a própria iniciativa no início da próxima rodada;
 *  - trocar depois do desmaio é ação livre, mas o novo Pokémon só entra no início da próxima rodada;
 *  - um Pokémon não pode ser trocado até o fim do seu primeiro turno completo em combate;
 *  - ao recolher: estágios e bônus de itens são anulados; condições de status ficam e pausam.
 */

export const RECALL_RANGE_M = 18;
export const RELEASE_RANGE_M = 4.5;

const FEET = /^(ft|feet|foot|p[ée]s?)\.?$/i;

/** Distância da cena em metros (cenas em pés são convertidas). */
export function toMeters(distance, units = "m") {
  if (distance === null || distance === undefined || Number.isNaN(distance)) return null;
  return FEET.test(String(units).trim()) ? distance * 0.3 : distance;
}

/**
 * Avisos antes de recolher.
 * @param {object} o
 * @param {number|null} o.distance   metros até o Treinador (null = sem token do Treinador na cena)
 * @param {boolean} o.fainted
 * @param {boolean|null} o.firstTurnDone  null = fora de combate / sem registro
 */
export function recallWarnings({ distance = null, fainted = false, firstTurnDone = null } = {}) {
  const out = [];
  if (distance !== null && distance > RECALL_RANGE_M) out.push("tooFar");
  if (!fainted && firstTurnDone === false) out.push("tooEarly");
  return out;
}

/**
 * Como a entrada acontece.
 * @param {object} o
 * @param {boolean} o.inCombat
 * @param {boolean} o.replacing       há um Pokémon saindo para este entrar
 * @param {boolean} o.replacedFainted o que sai está desmaiado
 * @param {boolean} o.quick           Troca Rápida (ação bônus)
 * @returns {{action: "none"|"action"|"bonus"|"free", entry: "now"|"keep"|"nextRound", reroll: boolean}}
 *  entry "now" = entra e rola iniciativa já; "keep" = assume a iniciativa de quem saiu e rola no início
 *  da próxima rodada; "nextRound" = só entra (e rola iniciativa) no início da próxima rodada.
 */
export function switchPlan({ inCombat = false, replacing = false, replacedFainted = false, quick = false } = {}) {
  if (!inCombat) return { action: "none", entry: "now", reroll: false };
  if (replacing && replacedFainted) return { action: "free", entry: "nextRound", reroll: false };
  const action = quick ? "bonus" : "action";
  if (replacing) return { action, entry: "keep", reroll: true };
  return { action, entry: "now", reroll: false };
}

/**
 * Casa livre mais próxima do Treinador, a até `maxCells` casas (distância de Chebyshev, como a grade
 * quadrada do Foundry mede por padrão). Ordem: mais perto primeiro; empate: à direita, abaixo, à esquerda, acima.
 * @param {{col:number,row:number}} origin  casa do Treinador
 * @param {Set<string>} occupied  "col,row" ocupadas
 * @param {number} maxCells
 * @param {number} size  lado do token em casas
 * @returns {{col:number,row:number}|null}
 */
export function freeCellNear(origin, occupied, maxCells, size = 1) {
  const fits = (c, r) => {
    for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) if (occupied.has(`${c + i},${r + j}`)) return false;
    return true;
  };
  for (let ring = 1; ring <= Math.max(1, maxCells); ring++) {
    const cells = [];
    for (let dc = -ring; dc <= ring; dc++) {
      for (let dr = -ring; dr <= ring; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
        cells.push([dc, dr]);
      }
    }
    // Direita primeiro, depois baixo, esquerda, cima (ângulo a partir do leste, sentido horário).
    cells.sort((a, b) => angle(a) - angle(b));
    for (const [dc, dr] of cells) {
      const c = origin.col + dc, r = origin.row + dr;
      if (fits(c, r)) return { col: c, row: r };
    }
  }
  return null;
}

function angle([dc, dr]) {
  const a = Math.atan2(dr, dc);
  return a < 0 ? a + 2 * Math.PI : a;
}

/** Casas que um token ocupa (x/y em pixels, width/height em casas). */
export function tokenCells({ x, y, width = 1, height = 1 }, gridSize) {
  const col = Math.round(x / gridSize), row = Math.round(y / gridSize);
  const out = [];
  for (let i = 0; i < Math.max(1, Math.round(width)); i++) {
    for (let j = 0; j < Math.max(1, Math.round(height)); j++) out.push(`${col + i},${row + j}`);
  }
  return out;
}
