/**
 * Captura — Livro de Regras, "Arremessar Pokébola".
 * Teste: 1d20 + 2×Prof + bônus da Pokébola contra
 * CD = 10 + ⌊SR base⌋ + nível + ⌊PV atual / 10⌋.
 */

/** Status que dão vantagem no arremesso. */
export const CAPTURE_ADVANTAGE_STATUSES = Object.freeze([
  "poisoned", "badlyPoisoned", "burned", "paralyzed", "frozen", "drowsy", "asleep", "confused", "charmed", "restrained"
]);

export function captureDC({ sr = 0, level = 1, hp = 0 }) {
  return 10 + Math.floor(Number(sr) || 0) + (Number(level) || 0) + Math.floor(Math.max(0, Number(hp) || 0) / 10);
}

export function captureBonus({ prof = 2, ballBonus = 0, misc = 0, profMult = 2 }) {
  // Colecionador Pokémon: Prof ×3 em vez de ×2.
  return profMult * prof + (Number(ballBonus) || 0) + (Number(misc) || 0);
}

export function captureHasAdvantage(statuses = []) {
  return [...statuses].some(s => CAPTURE_ADVANTAGE_STATUSES.includes(s));
}

/** Lê o bônus de uma Pokébola a partir do texto de efeito ("+5 para Rolagens de Captura"). */
export function ballBonusFromText(text = "") {
  const m = String(text).match(/^\s*([+-]\s*\d+)\s*(para|nas?)\s+Rolagens de Captura\.?\s*$/i);
  return m ? Number(m[1].replace(/\s/g, "")) : null;
}

/** XP de captura = 1/5 do XP normal (arredondado para baixo). */
export function captureXP(xp) {
  return Math.floor((Number(xp) || 0) / 5);
}

export function captureSucceeds(total, dc) {
  return total >= dc;
}

/* -------------------------------------------- */
/*  Tipos de Pokébola                           */
/* -------------------------------------------- */

/**
 * Todas as Pokébolas do jogo (ordem do menu), com o visual usado no menu e na animação.
 * look: top/bottom = metades, band = faixa, mark = desenho extra (cor em markColor).
 */
export const BALLS = Object.freeze([
  { id: "pokebola", name: "Pokébola", look: { top: "#ef4444", bottom: "#f8fafc" } },
  { id: "great-ball", name: "Great Ball", look: { top: "#2563eb", bottom: "#f8fafc", mark: "wings", markColor: "#ef4444" } },
  { id: "ultra-ball", name: "Ultra Ball", look: { top: "#1f2937", bottom: "#f8fafc", mark: "ultra", markColor: "#facc15" } },
  { id: "master-ball", name: "Master Ball", look: { top: "#7c3aed", bottom: "#f8fafc", mark: "master", markColor: "#ec4899" } },
  { id: "premier-ball", name: "Premier Ball", look: { top: "#f8fafc", bottom: "#f8fafc", band: "#ef4444", button: "#ef4444" } },
  { id: "heal-ball", name: "Heal Ball", look: { top: "#f9a8d4", bottom: "#f8fafc", band: "#ec4899", mark: "cross", markColor: "#f8fafc" } },
  { id: "luxury-ball", name: "Luxury Ball", look: { top: "#111827", bottom: "#111827", band: "#facc15", mark: "luxury", markColor: "#ef4444" } },
  { id: "net-ball", name: "Net Ball", look: { top: "#0ea5e9", bottom: "#f8fafc", mark: "net", markColor: "#0f172a" } },
  { id: "dive-ball", name: "Dive Ball", look: { top: "#38bdf8", bottom: "#f8fafc", mark: "waves", markColor: "#1d4ed8" } },
  { id: "nest-ball", name: "Nest Ball", look: { top: "#84cc16", bottom: "#fde68a", band: "#78350f", mark: "rings", markColor: "#3f6212" } },
  { id: "repeat-ball", name: "Repeat Ball", look: { top: "#f97316", bottom: "#f8fafc", mark: "rings", markColor: "#facc15" } },
  { id: "timer-ball", name: "Timer Ball", look: { top: "#f8fafc", bottom: "#f8fafc", mark: "timer", markColor: "#ef4444" } },
  { id: "quick-ball", name: "Quick Ball", look: { top: "#0284c7", bottom: "#0284c7", mark: "bolt", markColor: "#facc15" } },
  { id: "dusk-ball", name: "Dusk Ball", look: { top: "#166534", bottom: "#111827", mark: "dusk", markColor: "#f97316" } },
  { id: "heavy-ball", name: "Heavy Ball", look: { top: "#64748b", bottom: "#f8fafc", mark: "heavy", markColor: "#facc15" } },
  { id: "level-ball", name: "Level Ball", look: { top: "#111827", bottom: "#f8fafc", band: "#facc15", mark: "level", markColor: "#ef4444" } },
  { id: "lure-ball", name: "Lure Ball", look: { top: "#0e7490", bottom: "#f8fafc", mark: "lure", markColor: "#ef4444" } },
  { id: "love-ball", name: "Love Ball", look: { top: "#f472b6", bottom: "#f8fafc", mark: "hearts", markColor: "#be185d" } },
  { id: "moon-ball", name: "Moon Ball", look: { top: "#1e3a8a", bottom: "#f8fafc", mark: "moon", markColor: "#fde047" } },
  { id: "beast-ball", name: "Beast Ball", look: { top: "#1d4ed8", bottom: "#1d4ed8", mark: "beast", markColor: "#fde047" } }
]);

const BALL_ALIASES = { "poke-ball": "pokebola", pokeball: "pokebola", "pokebola-comum": "pokebola" };

export const slugify = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Id do catálogo para um Item de Pokébola (identifier ou nome). */
export function ballIdOf(item) {
  const raw = slugify(item?.system?.identifier || item?.name);
  const id = BALL_ALIASES[raw] ?? raw;
  return BALLS.some(b => b.id === id) ? id : null;
}

export const ballInfo = id => BALLS.find(b => b.id === id) ?? null;

const SIZE_STEP = { tiny: 0, small: 0, medium: 1, large: 2, huge: 3, gargantuan: 4 };

/** Espécies Ultra Beast (Beast Ball). */
export const ULTRA_BEASTS = Object.freeze([
  "nihilego", "buzzwole", "pheromosa", "xurkitree", "celesteela", "kartana", "guzzlord",
  "poipole", "naganadel", "stakataka", "blacephalon"
]);

/**
 * Bônus da Pokébola no arremesso, a partir do contexto do alvo e da cena.
 * ctx: { types, level, size, inWater, dark, inCombat, round, fishedByYou, ownsSpecies,
 *        loveMatch, activeLevel, moonStone, ultraBeast }
 * @returns {{bonus:number, auto:boolean, applies:boolean}}
 */
export function ballModifier(id, ctx = {}) {
  const r = (bonus, applies = bonus > 0) => ({ bonus, auto: false, applies });
  const types = ctx.types ?? [];
  switch (id) {
    case "pokebola": return r(0, true);
    case "great-ball": case "premier-ball": case "heal-ball": case "luxury-ball": return r(5, true);
    case "ultra-ball": return r(10, true);
    case "master-ball": return { bonus: 0, auto: true, applies: true };
    case "dive-ball": return r(ctx.inWater ? 15 : 0);
    case "repeat-ball": return r(ctx.ownsSpecies ? 15 : 0);
    case "heavy-ball": return r(5 * (SIZE_STEP[ctx.size] ?? 1));
    case "love-ball": return r(ctx.loveMatch ? 30 : 0);
    case "net-ball": return r(types.includes("bug") || types.includes("water") ? 15 : 0);
    case "dusk-ball": return r(ctx.dark ? 15 : 0);
    case "quick-ball": return r(ctx.inCombat && (ctx.round ?? 1) <= 1 ? 20 : 0);
    case "lure-ball": return r(ctx.fishedByYou ? 20 : 0);
    case "level-ball": {
      const diff = (Number(ctx.activeLevel) || 0) - (Number(ctx.level) || 0);
      return r(ctx.activeLevel ? Math.min(30, Math.max(0, Math.floor(diff / 5) * 10)) : 0);
    }
    case "moon-ball": return r(ctx.moonStone ? 20 : 0);
    case "beast-ball": return r(ctx.ultraBeast ? 20 : 0);
    case "nest-ball": return r((Number(ctx.level) || 1) <= 5 ? 15 : 0);
    case "timer-ball": return r(ctx.inCombat ? Math.min(20, Math.max(0, ((ctx.round ?? 1) - 1) * 2)) : 0);
    default: return r(0, false);
  }
}

/** Efeitos da Pokébola depois da captura. */
export function ballAfterCapture(id) {
  return {
    heal: id === "heal-ball",
    chaBonus: id === "premier-ball" ? 2 : 0,
    loyalty: id === "luxury-ball" ? 1 : null
  };
}

/** Quantas vezes a Pokébola balança: 3 na captura; na fuga, menos quanto mais longe da CD. */
export function captureShakes(success, total, dc) {
  if (success) return 3;
  const miss = (Number(dc) || 0) - (Number(total) || 0);
  return miss <= 2 ? 3 : miss <= 5 ? 2 : miss <= 9 ? 1 : 0;
}

/** A equipe tem 6 vagas; o resto vai para o PC. */
export const captureLocation = teamSize => (teamSize >= 6 ? "box" : "team");
