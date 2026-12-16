/**
 * Camada visual dos tokens: utilitários comuns (flags só visuais, dados lidos do sistema).
 * Nada aqui grava dados de regra: HP, estágios e condições passam pelos métodos do PMPActor.
 */
import { SYSTEM_ID } from "../config.mjs";

export const FX = "tokenFx";
export const T = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
export const esc = s => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");

/** A camada visual está ligada (configuração do mundo)? */
export const fxEnabled = () => {
  try { return game.settings.get(SYSTEM_ID, "tokenFx"); } catch { return false; }
};

/** Padrões das opções visuais de um token. */
export function fxDefaults(actor) {
  const pokemon = actor?.type === "pokemon";
  return {
    mirrored: false,
    allowTransparency: pokemon,
    showBorder: true,
    showHpBar: true,
    hideHpBarOutOfCombat: false,
    showHpText: true,
    borderColor: "",
    aura: { enabled: false, preset: "", engine: "ki-aura", scale: 1, intensity: 1, speed: 1, opacity: 0.8, particles: 40, color: "#38bdf8", color2: "#ffffff" },
    link: { enabled: false, style: "electric", intensity: 1, width: 3, color: "" }
  };
}

/** Opções visuais do token (flags.<sistema>.tokenFx sobre os padrões). */
export function fxOf(tokenDoc) {
  const base = fxDefaults(tokenDoc?.actor);
  const f = tokenDoc?.getFlag?.(SYSTEM_ID, FX) ?? {};
  return foundry.utils.mergeObject(base, f, { inplace: false });
}

/** Grava opções visuais (só flags). */
export async function setFx(tokenDoc, data) {
  if (!tokenDoc?.isOwner) return null;
  return tokenDoc.update({ [`flags.${SYSTEM_ID}.${FX}`]: data });
}

export const isPokemon = a => a?.type === "pokemon";
export const isTrainer = a => a?.type === "trainer" || a?.type === "npc";

/** HP do ator (o sistema guarda em system.attributes.hp para Treinador e Pokémon). */
export function hpOf(actor) {
  const hp = actor?.system?.attributes?.hp ?? {};
  return { value: Number(hp.value ?? 0), max: Math.max(1, Number(hp.max ?? 1)), temp: Number(hp.temp ?? 0) };
}

export const levelOf = actor => actor?.system?.details?.level ?? 1;

/** Abreviações dos estágios para as pílulas. */
export const STAGE_ABBR = { atk: "Ata", spa: "AtE", def: "Def", spd: "DfE", spe: "Vel", acc: "Pre", eva: "Eva", crit: "Mar" };

/** Estágios diferentes de 0. */
export function activeStages(actor) {
  const s = actor?.system?.attributes?.stages ?? {};
  return Object.entries(s).filter(([, v]) => Number(v) !== 0).map(([k, v]) => ({ key: k, value: Number(v) }));
}

/** Condições ativas do sistema (as de CONFIG.PMP.conditions). */
export function activeConditions(actor) {
  const conds = CONFIG.PMP?.conditions ?? {};
  return [...(actor?.statuses ?? [])].filter(s => s in conds).map(s => ({ key: s, ...conds[s], name: T(conds[s].label) }));
}

/** Resumo das condições de status (Livro de Regras, "Condições de Status"). */
export const CONDITION_HINTS = {
  burned: "Dano corpo a corpo pela metade; no fim de cada turno sofre dano igual ao bônus de proficiência. Tipo Fogo é imune.",
  frozen: "Incapacitado e impedido. Rola d6 no início do turno para descongelar (6 no 1º turno, mais fácil a cada turno). Fogo descongela. Tipo Gelo é imune.",
  paralyzed: "Desvantagem em testes de DES, deslocamento e iniciativa pela metade. Rola 1d4 ao usar Move: com 1 falha e fica incapacitado. Tipo Elétrico é imune.",
  poisoned: "No fim de cada turno sofre metade do nível (mín. 2). Desvantagem em perícias e testes de CON. Venenoso e Aço são imunes.",
  badlyPoisoned: "No fim de cada turno sofre proficiência × turnos seguidos. Desvantagem em perícias e testes de CON. Vira Envenenado ao fim do combate.",
  drowsy: "Deslocamento pela metade. A partir do 2º turno alterna turnos sem Moves e com Moves. Se ficar sonolento de novo, adormece.",
  asleep: "Incapacitado, impedido e com desvantagem nos testes de resistência. Rola d6 para acordar (5–6, depois 4–6; acorda no 3º turno). Crítico acorda.",
  stunned: "Incapacitado e impedido até o fim do próximo turno (ou até o início do próximo, se atordoado no próprio turno).",
  confused: "Dura 1d4+1 turnos; sem reações. Rola 1d6 ao usar Move: com 5–6 o Move falha e sofre dano.",
  charmed: "Encantado por um Pokémon de gênero oposto: rola 1d4 ao usar Move; com 1–2 o Move falha. Termina se um dos dois sair ou desmaiar.",
  frightened: "Desvantagem em perícias e ataques com a fonte do medo à vista; não se aproxima dela.",
  restrained: "Impedido: deslocamento 0; ataques contra têm vantagem, os dele têm desvantagem; desvantagem em testes de DES.",
  grappled: "Deslocamento 0. Desvantagem nos ataques contra quem não o agarra, e esses resistem aos Moves dele com vantagem.",
  prone: "Caído: desvantagem nos ataques; ataques contra a até 1,5 m têm vantagem, de mais longe, desvantagem. Levantar custa metade do deslocamento.",
  blinded: "Cego: ataques contra têm vantagem e os dele têm desvantagem; falha em perícias que dependem da visão.",
  invisible: "Invisível: ataques contra têm desvantagem e os dele têm vantagem.",
  exhausted: "Exaustão em níveis (toque para escolher): 1 perícias com desvantagem, 2 deslocamento ½, 3 ataques e resistências com desvantagem, 4 PV máximo ½, 5 deslocamento 0, 6 morte.",
  slowed: "Lento: deslocamento pela metade e sem disparada.",
  petrified: "Incapacitado; ataques contra têm vantagem; falha em testes de FOR e DES.",
  incapacitated: "Não pode usar ação padrão, bônus nem reação (sem gastar as ações compartilhadas).",
  fascinated: "Não pode agir, só observar; desvantagem em Percepção. Ações hostis contra ele encerram a condição.",
  nauseated: "Só uma ação padrão ou de movimento por rodada; desvantagem em perícias.",
  bleeding: "No início do turno, teste de CON CD 15: falha perde 1d6 PV e continua sangrando; sucesso encerra.",
  dodging: "Esquivando até o início do próximo turno: ataques contra têm desvantagem e tem vantagem em testes de DES.",
  submerged: "Submerso: sem natação, desvantagem nos ataques; ataques à distância contra têm desvantagem (testes, vantagem); resistência a Fogo.",
  coverHalf: "Meia-cobertura: +2 na CA e nos testes de DES.",
  coverThreeQuarters: "Três-quartos de cobertura: +5 na CA e nos testes de DES.",
  coverTotal: "Cobertura total: não pode ser alvo de ataques diretos, só de Moves de área.",
  hidden: "Escondido: ataques dele têm vantagem e contra ele, desvantagem; atacar revela a posição.",
  surprised: "Surpreso: não se move nem age no 1º turno e não reage até esse turno acabar.",
  concentrating: "Concentrando: cada dano pede CON (CD 10 ou metade do dano). Incapacitado, 0 PV ou recolher quebram. Tire o ícone para encerrar.",
  burrowed: "Escavado: vantagem nas resistências (exceto Moves de Terra), ataques contra com desvantagem; não usa Moves com linha de visão sem emergir.",
  dispirited: "Desanimado: desvantagem em testes de INT, SAB e CAR e nas perícias deles.",
  weakened: "Fraco: desvantagem em testes de FOR, DES e CON e nas perícias deles.",
  onFire: "Em Chamas: 1d6 de fogo no fim do turno. Ação padrão (ou água) apaga.",
  bewitched: "Enfeitiçado: não ataca nem mira efeitos nocivos em quem o enfeitiçou; ele tem vantagem social com a criatura."
};

export function conditionHint(key) {
  return CONDITION_HINTS[key] ?? "";
}

/** Cor da disposição do token (borda padrão). */
export function dispositionColor(tokenDoc) {
  const D = CONST.TOKEN_DISPOSITIONS;
  switch (tokenDoc?.disposition) {
    case D.FRIENDLY: return 0x38bdf8;
    case D.HOSTILE: return 0xef4444;
    case D.NEUTRAL: return 0xfacc15;
    default: return 0xa78bfa;
  }
}

export const hexToNum = (hex, fallback = 0xffffff) => {
  const n = parseInt(String(hex ?? "").replace("#", ""), 16);
  return Number.isFinite(n) ? n : fallback;
};

/** Posição na tela (px da janela) de um ponto do canvas. */
export function toScreen(point) {
  const p = canvas.stage.worldTransform.apply(new PIXI.Point(point.x, point.y));
  const rect = canvas.app.view.getBoundingClientRect();
  return { x: rect.left + p.x, y: rect.top + p.y };
}

export const canvasScale = () => canvas?.stage?.scale?.x ?? 1;

/** Pokémon da equipe de um Treinador (vínculo do sistema: details.trainer + local "team"). */
export function teamOf(trainer) {
  if (!trainer) return [];
  return game.actors.filter(a => a.type === "pokemon" && a.system.details.trainer === trainer.id && (a.system.details.location ?? "team") === "team");
}

/** Token do ator na cena atual. */
export function sceneTokenOf(actor) {
  if (!actor || !canvas?.scene) return null;
  return canvas.scene.tokens.find(t => t.actorId === actor.id) ?? null;
}

/* -------------------------------------------- */
/*  Avisos no topo (estilo do protótipo)        */
/* -------------------------------------------- */

/**
 * Mostra um aviso no topo da tela. Devolve o elemento (remova com .dismiss()).
 * @param {string} text
 * @param {object} o {sticky: não some sozinho, ms: duração}
 */
export function fxToast(text, { sticky = false, ms = 2800 } = {}) {
  let box = document.querySelector(".pmp-toasts");
  if (!box) {
    box = document.createElement("div");
    box.className = "pmp-toasts";
    document.body.appendChild(box);
  }
  const el = document.createElement("div");
  el.className = "pmp-toast";
  el.innerHTML = `<span class="i"><i class="fa-solid fa-info"></i></span><span class="t">${esc(text)}</span>`;
  box.appendChild(el);
  el.dismiss = () => {
    if (el._gone) return;
    el._gone = true;
    el.classList.add("out");
    setTimeout(() => el.remove(), 300);
  };
  if (!sticky) setTimeout(el.dismiss, ms);
  return el;
}

/** Ícone de Pokébola em SVG (botões). */
export const BALL_ICON = `<svg class="pmp-ball-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#fff" stroke="currentColor" stroke-width="2"/><path d="M2 12a10 10 0 0 1 20 0z" fill="#ef4444" stroke="currentColor" stroke-width="2"/><line x1="2" y1="12" x2="22" y2="12" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.2" fill="#fff" stroke="currentColor" stroke-width="2"/></svg>`;
