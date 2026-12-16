/**
 * Combate: ordem de iniciativa com o desempate do livro (p. 48) — "Em caso de empate, deve-se conferir
 * o valor de Destreza, sendo o mais alto o vencedor. Caso ainda haja empate, todos os envolvidos podem
 * rolar um d20 para desempatar." O d20 do desempate é sorteado uma vez por combatente (flag tiebreak).
 */
import { SYSTEM_ID } from "../config.mjs";
import { compareInitiative } from "../rules/initiative.mjs";
import { trickRoomInitiative } from "../rules/continuous-moves.mjs";
import { globalActive } from "../helpers/continuous-moves.mjs";

export default class PMPCombat extends Combat {
  /** @override */
  _sortCombatants(a, b) {
    // Trick Room: ordem invertida (vale a partir da rodada seguinte ao uso).
    const trick = globalActive("trickRoom", this);
    const info = c => ({
      initiative: trick ? trickRoomInitiative(c.initiative) : c.initiative,
      dex: c.actor?.system?.abilities?.dex?.total ?? c.actor?.system?.abilities?.dex?.value ?? 0,
      tiebreak: c.flags?.[SYSTEM_ID]?.tiebreak ?? 0,
      id: c.id
    });
    return compareInitiative(info(a), info(b));
  }
}
