/**
 * Catálogo das auras animadas (10 categorias × 10 presets, 10 motores) e dos 20 estilos de vínculo
 * Treinador–Pokémon. Só dados: o desenho fica em canvas/auras.mjs.
 */

export const AURA_ENGINES = Object.freeze([
  "ki-aura", "chakra-flow", "spiritual-pressure", "living-shadow", "elemental-fire",
  "elemental-ice", "elemental-lightning", "elemental-wind", "arcane-runes", "divine-light"
]);

/** Categoria → motor e os 10 presets [nome, cor primária, cor secundária, ajustes]. */
const CATEGORIES = [
  ["Energia de Ki", "ki-aura", [
    ["Ki Dourado", "#facc15", "#fff7ae"], ["Ki Azul", "#38bdf8", "#e0f2fe"], ["Ki Vermelho", "#ef4444", "#fecaca"], ["Ki Verde", "#22c55e", "#dcfce7"],
    ["Ki Branco", "#f8fafc", "#cbd5e1"], ["Ki Roxo", "#a855f7", "#f3e8ff"], ["Ki Rosa", "#ec4899", "#fce7f3"], ["Ki Laranja", "#f97316", "#ffedd5"],
    ["Ki Instável", "#fde047", "#ef4444", { speed: 1.6, intensity: 1.3 }], ["Ki Ancestral", "#d97706", "#fef3c7", { scale: 1.3 }]
  ]],
  ["Chakra", "chakra-flow", [
    ["Chakra Azul", "#3b82f6", "#bfdbfe"], ["Chakra Vermelho", "#dc2626", "#fca5a5"], ["Chakra Verde", "#16a34a", "#bbf7d0"], ["Chakra Laranja", "#ea580c", "#fed7aa"],
    ["Chakra Roxo", "#7c3aed", "#ddd6fe"], ["Chakra Celeste", "#06b6d4", "#cffafe"], ["Chakra Dourado", "#eab308", "#fef9c3"], ["Chakra Natural", "#65a30d", "#ecfccb"],
    ["Chakra Duplo", "#3b82f6", "#ef4444"], ["Chakra Sábio", "#f59e0b", "#7c3aed", { scale: 1.2 }]
  ]],
  ["Energia Espiritual", "spiritual-pressure", [
    ["Pressão Azul", "#60a5fa", "#1e3a8a"], ["Pressão Negra", "#334155", "#a855f7"], ["Pressão Branca", "#f1f5f9", "#93c5fd"], ["Pressão Vermelha", "#f87171", "#7f1d1d"],
    ["Pressão Verde", "#4ade80", "#14532d"], ["Pressão Dourada", "#fcd34d", "#78350f"], ["Pressão Violeta", "#c084fc", "#4c1d95"], ["Pressão Ciano", "#22d3ee", "#164e63"],
    ["Pressão Esmagadora", "#e2e8f0", "#0f172a", { intensity: 1.5 }], ["Pressão Serena", "#bae6fd", "#f0f9ff", { speed: 0.5 }]
  ]],
  ["Sombras", "living-shadow", [
    ["Sombra Viva", "#0f172a", "#7c3aed"], ["Sombra Rubra", "#1c1917", "#dc2626"], ["Sombra Abissal", "#020617", "#1d4ed8"], ["Sombra Tóxica", "#14532d", "#84cc16"],
    ["Sombra Fantasma", "#312e81", "#c4b5fd"], ["Névoa Negra", "#18181b", "#71717a"], ["Sombra Lunar", "#1e1b4b", "#e0e7ff"], ["Sombra Sangrenta", "#450a0a", "#f87171"],
    ["Eclipse", "#000000", "#fbbf24", { intensity: 1.3 }], ["Vazio", "#020617", "#ffffff", { speed: 0.6 }]
  ]],
  ["Elemental - Fogo", "elemental-fire", [
    ["Chama", "#f97316", "#facc15"], ["Inferno", "#dc2626", "#f97316"], ["Fogo Azul", "#2563eb", "#93c5fd"], ["Fogo Verde", "#16a34a", "#bef264"],
    ["Brasa", "#b91c1c", "#fb923c", { particles: 80 }], ["Fogo Negro", "#18181b", "#ef4444"], ["Fogo Sagrado", "#fde68a", "#fffbeb"], ["Fogo Roxo", "#9333ea", "#f0abfc"],
    ["Magma", "#7c2d12", "#fb923c", { speed: 0.7 }], ["Fênix", "#f59e0b", "#ef4444", { scale: 1.4, intensity: 1.3 }]
  ]],
  ["Elemental - Gelo", "elemental-ice", [
    ["Gelo", "#7dd3fc", "#f0f9ff"], ["Nevasca", "#e0f2fe", "#94a3b8", { particles: 90 }], ["Cristal", "#a5f3fc", "#ffffff"], ["Gelo Eterno", "#0ea5e9", "#e0f2fe"],
    ["Geada", "#cbd5e1", "#f8fafc"], ["Gelo Negro", "#0f172a", "#7dd3fc"], ["Aurora Gélida", "#67e8f9", "#c084fc"], ["Zero Absoluto", "#f8fafc", "#38bdf8", { intensity: 1.4 }],
    ["Granizo", "#94a3b8", "#e2e8f0", { speed: 1.4 }], ["Glacial", "#0284c7", "#bae6fd", { scale: 1.3 }]
  ]],
  ["Elemental - Eletricidade", "elemental-lightning", [
    ["Faísca", "#facc15", "#fef9c3"], ["Trovão", "#fde047", "#60a5fa"], ["Raio Azul", "#3b82f6", "#e0f2fe"], ["Raio Roxo", "#a855f7", "#f5d0fe"],
    ["Raio Vermelho", "#ef4444", "#fecaca"], ["Plasma", "#22d3ee", "#f0abfc"], ["Estática", "#e2e8f0", "#facc15", { speed: 1.8 }], ["Tempestade", "#64748b", "#fde047", { particles: 70 }],
    ["Raio Verde", "#22c55e", "#d9f99d"], ["Fúria Elétrica", "#fde047", "#ffffff", { intensity: 1.5 }]
  ]],
  ["Elemental - Vento", "elemental-wind", [
    ["Brisa", "#a7f3d0", "#f0fdf4"], ["Vendaval", "#94a3b8", "#f1f5f9", { speed: 1.6 }], ["Tornado", "#64748b", "#e2e8f0", { intensity: 1.3 }], ["Vento Cortante", "#5eead4", "#ccfbf1"],
    ["Vento Verde", "#4ade80", "#dcfce7"], ["Ciclone", "#38bdf8", "#e0f2fe"], ["Vento Sombrio", "#334155", "#a1a1aa"], ["Vento Solar", "#fcd34d", "#fff7ed"],
    ["Rajada Celeste", "#7dd3fc", "#ffffff"], ["Furacão", "#475569", "#cbd5e1", { scale: 1.4 }]
  ]],
  ["Arcano", "arcane-runes", [
    ["Runas Arcanas", "#8b5cf6", "#ddd6fe"], ["Runas Douradas", "#eab308", "#fef3c7"], ["Runas Azuis", "#3b82f6", "#bfdbfe"], ["Runas Rubras", "#dc2626", "#fecaca"],
    ["Runas Verdes", "#16a34a", "#bbf7d0"], ["Selo Lunar", "#c7d2fe", "#ffffff"], ["Círculo Mágico", "#d946ef", "#fae8ff"], ["Runas Proibidas", "#18181b", "#a855f7"],
    ["Runas Estelares", "#0ea5e9", "#fef08a"], ["Grimório", "#7c3aed", "#f59e0b", { scale: 1.3 }]
  ]],
  ["Divino", "divine-light", [
    ["Luz Divina", "#fef9c3", "#fde047"], ["Halo Sagrado", "#fde68a", "#ffffff"], ["Luz Celeste", "#bae6fd", "#ffffff"], ["Graça", "#fbcfe8", "#ffffff"],
    ["Bênção", "#fcd34d", "#fef3c7"], ["Luz Lunar", "#e0e7ff", "#c7d2fe"], ["Luz Solar", "#fbbf24", "#fff7ed", { intensity: 1.3 }], ["Aura Angelical", "#f8fafc", "#fde68a"],
    ["Juízo", "#fde047", "#f97316", { intensity: 1.5 }], ["Ascensão", "#ffffff", "#93c5fd", { scale: 1.4 }]
  ]]
];

const slug = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** [{id, name, category, engine, color, color2, scale, intensity, speed, opacity, particles}] */
export const AURA_PRESETS = Object.freeze(CATEGORIES.flatMap(([category, engine, list]) => list.map(([name, color, color2, extra = {}]) => ({
  id: slug(name), name, category, engine, color, color2,
  scale: 1, intensity: 1, speed: 1, opacity: 0.8, particles: 40, ...extra
}))));

export const AURA_CATEGORIES = Object.freeze(CATEGORIES.map(([c, engine]) => ({ name: c, engine })));

export const auraPreset = id => AURA_PRESETS.find(p => p.id === id) ?? null;

/** Limites dos controles. */
export function clampAura(a = {}) {
  const n = (v, min, max, d) => Math.max(min, Math.min(max, Number.isFinite(Number(v)) ? Number(v) : d));
  return {
    ...a,
    engine: AURA_ENGINES.includes(a.engine) ? a.engine : "ki-aura",
    scale: n(a.scale, 0.25, 3, 1), intensity: n(a.intensity, 0, 2, 1), speed: n(a.speed, 0, 3, 1),
    opacity: n(a.opacity, 0, 1, 0.8), particles: Math.round(n(a.particles, 0, 120, 40))
  };
}

/** Estilos de vínculo: id → [nome, padrão de desenho, cor padrão]. */
export const LINK_STYLES = Object.freeze({
  "electric": ["Raio Elétrico", "zigzag", "#facc15"],
  "blue-plasma": ["Plasma Azul", "wave", "#38bdf8"],
  "chakra": ["Chakra", "braid", "#3b82f6"],
  "spirit-aura": ["Aura Espiritual", "glow", "#a5b4fc"],
  "arcane-fire": ["Fogo Arcano", "flame", "#f97316"],
  "light-chain": ["Corrente de Luz", "chain", "#fef08a"],
  "purple-ray": ["Raio Roxo", "zigzag", "#a855f7"],
  "golden-bond": ["Vínculo Dourado", "glow", "#fbbf24"],
  "runes": ["Runas Flutuantes", "runes", "#8b5cf6"],
  "psychic": ["Energia Psíquica", "wave", "#ec4899"],
  "stars": ["Partículas Estelares", "particles", "#e0f2fe"],
  "shadow": ["Energia Sombria", "smoke", "#6d28d9"],
  "metal-chain": ["Corrente Metálica", "chain", "#94a3b8"],
  "crystals": ["Cristais Energéticos", "crystals", "#67e8f9"],
  "dna": ["DNA", "helix", "#22c55e"],
  "tech": ["Pulso Tecnológico", "pulse", "#22d3ee"],
  "water": ["Fluxo de Água", "wave", "#0ea5e9"],
  "dragon": ["Energia Dracônica", "braid", "#7c3aed"],
  "mist": ["Névoa Mística", "smoke", "#cbd5e1"],
  "soul-link": ["Soul Link", "helix", "#f472b6"]
});

/** Distância no grid entre dois pontos (em casas e na unidade da cena). */
export function gridDistance(a, b, { size = 100, distance = 1.5 } = {}) {
  const cells = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / size;
  return Math.round(cells * distance * 10) / 10;
}
