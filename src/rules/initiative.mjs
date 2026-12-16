/**
 * Ordem de iniciativa (Livro de Regras, p. 48): do maior para o menor; empate → maior valor de Destreza;
 * ainda empatado → o sorteio de desempate (maior primeiro). Sem iniciativa fica no fim.
 * @param {{initiative:number|null, dex:number, tiebreak:number, id:string}} a
 * @param {{initiative:number|null, dex:number, tiebreak:number, id:string}} b
 */
export function compareInitiative(a, b) {
  const ia = Number.isFinite(a.initiative) ? a.initiative : -Infinity;
  const ib = Number.isFinite(b.initiative) ? b.initiative : -Infinity;
  if (ia !== ib) return ib > ia ? 1 : -1;
  if ((b.dex ?? 0) !== (a.dex ?? 0)) return (b.dex ?? 0) - (a.dex ?? 0);
  if ((b.tiebreak ?? 0) !== (a.tiebreak ?? 0)) return (b.tiebreak ?? 0) > (a.tiebreak ?? 0) ? 1 : -1;
  return String(a.id) > String(b.id) ? 1 : -1;
}

/**
 * Efeitos "até o seu próximo turno" do Treinador (p. 47): terminam na mesma contagem de iniciativa da
 * rodada seguinte, no início do turno; escolher outra janela não altera esse prazo.
 * @param {{combatId:string|null, round:number|null, turn:number|null, init:number|null}|null} mark quando o efeito começou
 * @param {{started:boolean, combatId:string|null, round:number, turn:number, init:number|null}} now o turno que começa
 * @returns {boolean} se o efeito já venceu
 */
export function untilNextTurnExpired(mark, now) {
  if (!mark) return false;
  if (!now?.started || mark.combatId !== now.combatId) return true;
  const round = mark.round ?? 0;
  if (now.round <= round) return false;
  if (now.round >= round + 2) return true;
  if (Number.isFinite(mark.init) && Number.isFinite(now.init)) return now.init <= mark.init;
  return (now.turn ?? 0) >= (mark.turn ?? 0);
}
