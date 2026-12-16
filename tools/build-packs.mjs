/**
 * Gera os compêndios do sistema a partir dos JSON extraídos dos livros (tools/extract/output).
 *
 *   node tools/build-packs.mjs            → packs-src/<pack>/*.json + packs/<pack> (LevelDB)
 *   node tools/build-packs.mjs --no-compile
 *
 * IDs são estáveis (hash do pack + identificador), então recompilar não quebra links/UUIDs.
 */
import fs from "node:fs";
import { REGION_GRANTS, ORIGIN_GRANTS, SPECIALIZATION_GRANTS, CLASS_FEATURE_GRANTS, FEAT_GRANTS, FEAT_TARGET } from "./grants.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { NATURES } from "../src/rules/pokemon.mjs";
import { WEATHER, WEATHER_TABLES } from "../src/rules/weather.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "tools/extract/output");
const SRC = path.join(ROOT, "packs-src");
const DEST = path.join(ROOT, "packs");
const SYSTEM_ID = "pokemon-mundo-perfeito";
const SYS = `systems/${SYSTEM_ID}`;

const read = f => JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8"));
const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** ID de 16 caracteres estável para (pack, chave). */
export function stableId(pack, key) {
  const hash = crypto.createHash("sha256").update(`${pack}:${key}`).digest();
  let id = "";
  for (let i = 0; i < 16; i++) id += ALNUM[hash[i] % ALNUM.length];
  return id;
}

const slug = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const para = s => (s ? (String(s).trim().startsWith("<") ? String(s) : String(s).split(/\n{2,}/).map(p => `<p>${esc(p.trim())}</p>`).join("")) : "");

const stats = () => ({ coreVersion: "13.351", systemId: SYSTEM_ID, systemVersion: readSystemVersion(), createdTime: 0, modifiedTime: 0, lastModifiedBy: null, compendiumSource: null, duplicateSource: null, exportSource: null });
let _sysVersion;
/** Rolagem que decide o efeito (Tri Attack d6, Diamond Storm d4); die 0 = sem rolagem. */
const effectRoll = r => ({ die: r?.die ?? 0, min: r?.min ?? 0, max: r?.max ?? 0 });

function readSystemVersion() {
  return (_sysVersion ??= JSON.parse(fs.readFileSync(path.join(ROOT, "system.json"), "utf8")).version);
}

const PACKS = {};
const uuidIndex = { moves: new Map(), abilities: new Map(), species: new Map(), items: new Map() };

function itemDoc(pack, key, { name, type, img, system, sort = 0, folder = null, flags = {} }) {
  const _id = stableId(pack, key);
  return {
    _id, _key: `!items!${_id}`, name, type, img: img ?? "icons/svg/item-bag.svg", system,
    effects: [], folder, sort, ownership: { default: 0 }, flags: { [SYSTEM_ID]: { sourceId: key, ...flags } }, _stats: stats()
  };
}

function add(pack, doc) {
  (PACKS[pack] ??= []).push(doc);
  return doc;
}

const uuid = (pack, type, id) => `Compendium.${SYSTEM_ID}.${pack}.${type}.${id}`;
const moveLink = name => {
  const id = uuidIndex.moves.get(name.toLowerCase());
  return id ? `@UUID[${uuid("moves", "Item", id)}]{${esc(name)}}` : esc(name);
};
const abilityLink = name => {
  // "Pressure + Transformer" (Deoxys): o Pokémon tem as duas ao mesmo tempo.
  if (name.includes(" + ")) return name.split(" + ").map(abilityLink).join(" + ");
  const id = uuidIndex.abilities.get(name.toLowerCase());
  return id ? `@UUID[${uuid("abilities", "Item", id)}]{${esc(name)}}` : esc(name);
};

/* ------------------------------------------------------------------ Moves */
const moves = read("moves.json");
const MOVE_ICON = t => `${SYS}/assets/types/${t}.webp`;
const typeIconsExist = fs.existsSync(path.join(ROOT, "assets/types"));

const TYPE_KEYS = new Set(["normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison", "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark", "steel", "fairy"]);
const SKILL_KEYS = ["acr", "ani", "arc", "ath", "prf", "dec", "ste", "his", "itm", "ins", "inv", "med", "nat", "prc", "per", "slt", "rel", "sur"];
const SKILL_FIX = { Persuaion: "per", "Persuasão": "per" };
/** Perícias da espécie: "Todas" = todas; corrige erros de digitação do livro. */
function fixSkills(list = []) {
  if (list.includes("Todas")) return [...SKILL_KEYS];
  return [...new Set(list.map(k => SKILL_FIX[k] ?? k).filter(k => SKILL_KEYS.includes(k)))];
}

function moveSystem(m, category = "standard") {
  const variableType = !TYPE_KEYS.has(m.type);
  return {
    description: para(m.description),
    source: m.book ?? "",
    identifier: m.id,
    altName: m.namePt ?? "",
    moveType: variableType ? "normal" : m.type,
    category,
    power: m.power ?? [],
    powerText: m.powerText ?? "",
    activation: { type: m.activation ?? "action", text: m.activationText ?? "" },
    pp: { value: m.pp ?? 0, max: m.pp ?? 0 },
    duration: m.duration ?? "",
    concentration: !!m.concentration,
    range: { text: m.range ?? "", meters: m.rangeMeters ?? 0, melee: !!m.melee, self: !!m.self },
    area: { shape: m.area?.shape ?? "", size: m.area?.size ?? 0 },
    attack: m.attack ?? "",
    save: { ability: m.save?.ability ?? "", statedBase: m.save?.statedBase ?? null, dcMod: m.save?.dcMod ?? 0, half: !!m.save?.half },
    damage: { tiers: m.damage?.tiers ?? {}, addMod: m.damage?.addMod ?? true, healing: !!m.damage?.healing },
    effects: {
      conditions: (m.effects?.conditions ?? []).map(c => ({ status: c.status, target: c.target ?? "target", trigger: { kind: c.trigger?.kind ?? "hit", min: c.trigger?.min ?? 0, max: c.trigger?.max ?? 0 }, roll: effectRoll(c.roll), env: c.env ?? "" })),
      stages: (m.effects?.stages ?? []).map(s => ({ stat: s.stat, value: s.value, target: s.target ?? "target", trigger: { kind: s.trigger?.kind ?? "manual", min: s.trigger?.min ?? 0, max: s.trigger?.max ?? 0 }, roll: effectRoll(s.roll), env: s.env ?? "" })),
      crit19: !!m.effects?.crit19,
      version: 4
    },
    ignoresSubstitute: !!m.ignoresSubstitute,
    ignoresProtect: !!m.ignoresProtect,
    higherLevels: para(m.higherLevels),
    notes: [m.notes, variableType ? "Tipo variável (ver descrição)." : ""].filter(Boolean).join(" "),
    known: true
  };
}

moves.sort((a, b) => a.name.localeCompare(b.name)).forEach((m, i) => {
  const doc = add("moves", itemDoc("moves", m.id, {
    name: m.name, type: "move", img: typeIconsExist && TYPE_KEYS.has(m.type) ? MOVE_ICON(m.type) : "icons/svg/explosion.svg",
    system: moveSystem(m), sort: i * 10
  }));
  uuidIndex.moves.set(m.name.toLowerCase(), doc._id);
});

/* --------------------------------------------------------- Z / Max Moves */
for (const z of read("zmoves.json")) {
  add("special-moves", itemDoc("special-moves", `z:${z.id}`, {
    name: z.name, type: "move", img: typeIconsExist ? MOVE_ICON(z.type) : "icons/svg/lightning.svg",
    system: { ...moveSystem({ id: z.id, type: z.type, namePt: z.namePt, description: z.description, book: "zmoves", pp: 0 }, "z"), notes: z.requirement ?? "" }
  }));
}
for (const mx of read("maxmoves.json")) {
  add("special-moves", itemDoc("special-moves", `max:${mx.id}`, {
    name: mx.name, type: "move", img: typeIconsExist ? MOVE_ICON(mx.type) : "icons/svg/sun.svg",
    system: moveSystem({ id: mx.id, type: mx.type, description: mx.effect, book: "gen8", pp: 0 }, mx.gmax ? "gmax" : "max")
  }));
}

/* -------------------------------------------------------------- Abilities */
read("abilities.json").sort((a, b) => a.name.localeCompare(b.name)).forEach((a, i) => {
  const doc = add("abilities", itemDoc("abilities", a.id, {
    name: a.name, type: "pokemonAbility", img: "icons/svg/aura.svg",
    system: { description: para(a.description), source: a.book ?? "", identifier: a.id, hidden: false }, sort: i * 10
  }));
  uuidIndex.abilities.set(a.name.toLowerCase(), doc._id);
});

/* ---------------------------------------------------------------- Species */
const species = read("species.json");
const artPath = id => (fs.existsSync(path.join(ROOT, "assets/pokemon", `${id}.webp`)) ? `${SYS}/assets/pokemon/${id}.webp` : null);

function speciesSystem(s) {
  const list = names => (names ?? []).map(moveLink).join(", ");
  const lm = Object.entries(s.levelMoves ?? {}).sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([lv, ms]) => `<li><strong>${lv}</strong>: ${list(ms)}</li>`).join("");
  const description = [
    para(s.description),
    s.evolutionText ? `<h3>Evolução</h3>${para(s.evolutionText)}` : "",
    s.formChange ? `<h3>Mudança de forma</h3>${para(s.formChange)}` : "",
    `<h3>Habilidades passivas</h3><p>${(s.passives ?? []).map(abilityLink).join(", ") || "—"}${s.hidden?.length ? ` · <em>Oculta:</em> ${s.hidden.map(abilityLink).join(", ")}` : ""}</p>`,
    lm ? `<h3>Moves por nível</h3><ul>${lm}</ul>` : "",
    s.tms?.length ? `<h3>TMs</h3><p>${list(s.tms)}</p>` : "",
    s.eggMoves?.length ? `<h3>Moves de ovo</h3><p>${list(s.eggMoves)}</p>` : ""
  ].join("");
  return {
    description, source: "pokedex", identifier: s.id,
    number: s.num ?? 0, types: s.types ?? [], sr: s.sr ?? 0, srText: s.srText ?? "",
    size: s.size ?? "medium", sizeText: s.sizeText ?? "", height: s.height ?? 0, minLevel: s.minLevel ?? 1,
    eggGroups: s.eggGroups ?? [],
    gender: { male: s.gender?.male ?? 0, female: s.gender?.female ?? 0, text: s.genderText ?? "" },
    stage: s.stage ?? 1, stages: s.stages ?? 1, ac: s.ac ?? 10, hp: Math.max(1, s.hp ?? 1), hitDie: s.hitDie ?? 6,
    speed: { walk: s.speed?.walk ?? 0, swim: s.speed?.swim ?? 0, fly: s.speed?.fly ?? 0, climb: s.speed?.climb ?? 0, burrow: s.speed?.burrow ?? 0, text: s.speedText ?? "" },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...(s.abilities ?? {}) },
    skills: fixSkills(s.skills), senses: s.senses ?? "",
    passives: s.passives ?? [], hiddenPassives: s.hidden ?? [], formChange: s.formChange ?? "",
    evolutionText: s.evolutionText ?? "", evolutions: (s.evolutions ?? []).map(e => ({ to: e.to ?? "", level: e.level ?? null, item: e.item ?? null, condition: e.condition ?? "" })),
    levelMoves: s.levelMoves ?? {}, tms: s.tms ?? [], eggMoves: s.eggMoves ?? [],
    art: artPath(s.id) ?? ""
  };
}

species.forEach((s, i) => {
  const doc = add("species", itemDoc("species", s.id, {
    name: s.name, type: "species", img: artPath(s.id) ?? "icons/svg/mystery-man.svg", system: speciesSystem(s), sort: (s.num ?? 0) * 100 + i
  }));
  uuidIndex.species.set(s.name.toLowerCase(), doc._id);
});

/* ------------------------------------------------------------------ Megas */
const speciesByName = new Map(species.map(s => [s.name.toLowerCase(), s]));
/** Bases com nome diferente na Pokédex (formas). */
const MEGA_BASE_ALIASES = {
  "eternal flower floette": "floette",
  meowstic: "meowstic macho",
  tatsugiri: "tatsugiri forma curva",
  "": null
};
const MEGA_NAME_BASE = { zygardite: "zygarde forma completa" };
for (const mg of read("megas.json")) {
  const baseKey = MEGA_NAME_BASE[mg.name.toLowerCase()] ?? MEGA_BASE_ALIASES[mg.base.toLowerCase()] ?? mg.base.toLowerCase();
  const base = baseKey ? speciesByName.get(baseKey) : null;
  if (!base) { console.warn(`Mega sem espécie base: ${mg.name}`); continue; }
  const sys = speciesSystem(base);
  const d = mg.delta ?? {};
  for (const [k, v] of Object.entries(d.abilities ?? {})) sys.abilities[k] = (sys.abilities[k] ?? 10) + v;
  sys.ac += d.ac ?? 0;
  for (const k of ["walk", "swim", "fly", "climb", "burrow"]) {
    if (sys.speed[k] > 0 && d.speed) sys.speed[k] = Math.max(0, sys.speed[k] + d.speed);
    if (d.speedMult && d.speedMult !== 1) sys.speed[k] = Math.floor((sys.speed[k] * d.speedMult) / 1.5) * 1.5;
  }
  if (d.fly === "walk") sys.speed.fly = Math.max(sys.speed.fly, sys.speed.walk);
  else if (Number(d.fly) > 0) sys.speed.fly = Math.max(sys.speed.fly, Number(d.fly));
  if (d.noSwim) sys.speed.swim = 0;
  if (Array.isArray(d.types) && d.types.length) sys.types = d.types;
  if (d.ability) { sys.passives = [d.ability]; sys.hiddenPassives = []; }
  if (d.size) sys.size = d.size;
  sys.identifier = `mega-${mg.id}`;
  sys.formChange = [mg.stone, d.abilityChoice ? `+${d.abilityChoice.value} à escolha: ${d.abilityChoice.options.map(k => k.toUpperCase()).join(" ou ")}` : ""].filter(Boolean).join(" · ");
  // Passiva ainda não lançada pelo autor: o Mestre escolhe ao Mega Evoluir (helpers/battle-forms.mjs).
  const pendingNote = " <em>(até o lançamento, o Mestre escolhe uma Passiva do compêndio ao Mega Evoluir)</em>";
  sys.description = `${mg.description.replace(/\[ainda a ser lançada\]/g, m => `${m}${pendingNote}`)}${sys.description}`;
  add("megas", itemDoc("megas", mg.id, {
    name: mg.name, type: "species", img: artPath(`mega-${base.id}`) ?? artPath(base.id) ?? "icons/svg/mystery-man.svg", system: sys,
    flags: { mega: { stone: mg.stone, base: mg.base, delta: d } }
  }));
}

/* ------------------------------------------------------------------ Items */
const GEAR_CATEGORIES = new Set(["equipment", "pack", "clothing", "medicine", "pokeball", "xItem", "treasure", "fossil", "evolution", "berry", "held", "key", "consumable", "vitamin", "mint", "tm", "fishing", "misc"]);
const CONSUMABLE = new Set(["medicine", "pokeball", "xItem", "berry", "consumable", "vitamin", "mint"]);
const GEAR_ICON = {
  pokeball: "icons/svg/target.svg", berry: "icons/consumables/fruit/berry-red.webp", medicine: "icons/consumables/potions/potion-tube-corked-red.webp",
  held: "icons/svg/item-bag.svg", evolution: "icons/commodities/gems/gem-faceted-round-white.webp", fossil: "icons/commodities/bones/bone-fossil.webp",
  mint: "icons/consumables/plants/leaf-herb-green.webp", vitamin: "icons/consumables/potions/bottle-round-corked-yellow.webp", key: "icons/sundries/misc/key-steel.webp"
};
/**
 * Imagem do item: sprite oficial (assets/items/<sprite>.png, lista em tools/item-sprites.json, id → sprite)
 * ou um ícone próprio (assets/items/gear-*.svg) escolhido por palavras do nome / pela categoria.
 */
const ITEM_SPRITES = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/item-sprites.json"), "utf8"));
const GEAR_ART_WORDS = [
  [/lanterna|lampiao|acessorio de lanterna/, "lantern"], [/tenda|saco de dormir/, "tent"], [/corda|arpeu|escalada/, "rope"],
  [/primeiros socorros|socorrista/, "medkit"], [/fogao|chaleira|cozinha|refeicao|racao/, "cook"], [/cantil|garrafa/, "flask"],
  [/multi-ferramenta|canivete|jardinagem/, "tool"], [/bussola/, "compass"], [/binoculos/, "binoculars"], [/relogio/, "watch"],
  [/oculos|respirador|filtro|mergulho/, "goggles"], [/celula de energia|carregador/, "battery"], [/mapa/, "map"], [/repelente/, "spray"],
  [/algemas/, "cuffs"], [/mochila/, "backpack"], [/pacote/, "pack"], [/camis|calcas|casaco/, "shirt"], [/tenis/, "shoes"], [/luvas/, "gloves"],
  [/colar|pingente|broche|pulseira/, "necklace"], [/livro|book/, "book"], [/cinto/, "belt"], [/capa|bandana/, "cape"],
  [/stone/, "stone"], [/disk/, "disc"], [/soup/, "soup"]
];
const GEAR_ART_CATEGORY = { equipment: "backpack", clothing: "shirt", pack: "pack", evolution: "stone" };
const fold = t => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function itemArt(it, category) {
  const sprite = ITEM_SPRITES[it.id];
  if (sprite && fs.existsSync(path.join(ROOT, "assets/items", `${sprite}.png`))) return `${SYS}/assets/items/${sprite}.png`;
  const name = fold(it.name);
  const hit = GEAR_ART_WORDS.find(([re]) => re.test(name))?.[1] ?? GEAR_ART_CATEGORY[category];
  return hit ? `${SYS}/assets/items/gear-${hit}.svg` : null;
}

const seenItem = new Set();
read("items.json").forEach((it, i) => {
  let key = it.id;
  if (seenItem.has(key)) key = `${it.id}-${it.book}-${i}`;
  seenItem.add(key);
  const category = GEAR_CATEGORIES.has(it.category) ? it.category : "misc";
  const doc = add("items", itemDoc("items", key, {
    name: it.name, type: "gear", img: itemArt(it, category) ?? GEAR_ICON[category] ?? "icons/svg/item-bag.svg", sort: i * 10,
    system: {
      description: `${para(it.effect)}${it.section ? `<p><em>${esc(it.section)}</em></p>` : ""}`,
      source: it.book ?? "", identifier: it.id,
      activation: { type: "", cost: 1 }, uses: { value: 0, max: "", recovery: "" },
      category, quantity: 1, price: Math.max(0, Math.round(it.price ?? 0)), weight: 0, consumable: CONSUMABLE.has(category)
    }
  }));
  uuidIndex.items.set(it.name.toLowerCase(), doc._id);
});

/* -------------------------------------------------------------------- TMs */
read("tms.json").forEach(tm => {
  const n = String(tm.num).padStart(3, "0");
  add("tms", itemDoc("tms", `tm${n}`, {
    name: `TM${n} — ${tm.move}`, type: "gear", img: "icons/sundries/documents/document-sealed-red.webp", sort: tm.num,
    system: {
      description: `<p>Ensina o Move ${moveLink(tm.move)} a um Pokémon compatível.</p>`, source: "regras", identifier: `tm${n}`,
      activation: { type: "", cost: 1 }, uses: { value: 0, max: "", recovery: "" },
      category: "tm", quantity: 1, price: tm.price ?? 0, weight: 0, consumable: true
    },
    flags: { tm: { move: tm.move, number: tm.num } }
  }));
});

/* -------------------------------------------------- Criação de Treinador */
const character = read("character.json");
const RECOVERY = new Set(["", "sr", "lr", "day", "combat"]);

/* ---------------------------------------------------------------- Automação (tools/grants.mjs) */
const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];
function benefitsData(b = {}) {
  return {
    expertise: b.expertise ?? [], saves: b.saves ?? [], ac: b.ac ?? 0, init: b.init ?? 0, hpPerLevel: b.hpPerLevel ?? 0,
    movement: { walk: 0, swim: 0, climb: 0, fly: 0, ...(b.movement ?? {}) },
    swimWalk: !!b.swimWalk, climbWalk: !!b.climbWalk, rerollLow: b.rerollLow ?? 0, acClassAbility: !!b.acClassAbility, choices: ""
  };
}
/** Aplica a entrada da tabela: campos fixos no system, escolhas e Habilidades nas flags. */
function withGrants(doc, g) {
  const sys = doc.system;
  sys.abilityBonuses = Object.fromEntries(ABILITY_KEYS.map(k => [k, g?.abilities?.[k] ?? 0]));
  sys.grantedSkills = g?.skills ?? [];
  sys.benefits = benefitsData(g?.benefits);
  if (g?.uses) sys.uses = { value: 0, ...g.uses };
  if (sys.uses) sys.formula = g?.formula ?? sys.formula ?? "";
  const flags = {};
  for (const k of ["choose", "features", "ifRegion", "startingMoney"]) if (g?.[k]) flags[k] = g[k];
  if (Object.keys(flags).length) doc.flags[SYSTEM_ID].grants = flags;
  return doc;
}

/** "Habilidade: texto que continua…" virou título na extração: junta de volta ao parágrafo seguinte. */
const fixSpecAbility = html => html.replace(/<h4>Habilidade:\s*(.*?)<\/h4>\s*<p>/g, "<p><strong>Habilidade:</strong> $1 ");

character.specializations.forEach((s, i) => add("specializations", withGrants(itemDoc("specializations", s.id, {
  name: s.name, type: "specialization", img: typeIconsExist ? MOVE_ICON(s.pokemonType) : "icons/svg/target.svg", sort: i * 10,
  system: { description: fixSpecAbility(s.description), source: "regras", identifier: s.id, pokemonType: s.pokemonType ?? "", rank: 1 }
}), SPECIALIZATION_GRANTS[s.id])));

character.regions.forEach((r, i) => add("regions", withGrants(itemDoc("regions", r.id, {
  name: r.name, type: "region", img: "icons/svg/village.svg", sort: i * 10,
  system: { description: r.description, source: r.id === "paldea" ? "gen9" : "regras", identifier: r.id }
}), REGION_GRANTS[r.id])));

character.origins.forEach((o, i) => add("origins", withGrants(itemDoc("origins", o.id, {
  name: o.name, type: "origin", img: "icons/svg/book.svg", sort: i * 10,
  system: { description: o.description, source: "regras", identifier: o.id, equipment: o.equipment ?? "" }
}), { skills: o.skills ?? [], ...(ORIGIN_GRANTS[o.id] ?? {}) })));

character.classes.forEach((c, i) => {
  const links = [];
  c.features.forEach((f, j) => {
    const fid = `${c.id}:${slug(f.name)}`;
    const doc = add("class-features", withGrants(itemDoc("class-features", fid, {
      name: f.name, type: "feature", img: "icons/svg/aura.svg", sort: i * 1000 + j * 10,
      system: {
        description: f.description, source: "regras", identifier: slug(f.name),
        activation: { type: "", cost: 1 },
        uses: { value: 0, max: f.uses ?? "", recovery: RECOVERY.has(f.recovery) ? f.recovery : "" },
        featureSource: "trainerClass", origin: c.name, levelRequirement: f.level ?? 0
      }
    }), CLASS_FEATURE_GRANTS[fid]));
    links.push(`<li><strong>${f.level}º nível</strong> — @UUID[${uuid("class-features", "Item", doc._id)}]{${esc(f.name)}}</li>`);
  });
  add("classes", itemDoc("classes", c.id, {
    name: c.name, type: "trainerClass", img: "icons/svg/statue.svg", sort: i * 10,
    system: { description: `<h3>Habilidades de classe</h3><ul>${links.join("")}</ul>${c.features[0]?.description ?? ""}`, source: "regras", identifier: c.id, ...withGrants({ system: {}, flags: { [SYSTEM_ID]: {} } }, null).system },
    flags: { features: c.features.map(f => ({ name: f.name, level: f.level, uuid: uuid("class-features", "Item", stableId("class-features", `${c.id}:${slug(f.name)}`)) })) }
  }));
});

/** Reservas de pontos cujo máximo depende do nível (o texto diz "igual ao seu nível"). */
const POOL_USES = {
  "capanga:capanga": { max: "@level", recovery: "lr" },
  "tatico:tatico": { max: "@level", recovery: "lr" },
  "enfermeiro:coracao-puro": { max: "@level * 5", recovery: "lr" }
};
for (const doc of PACKS["class-features"] ?? []) {
  const pool = POOL_USES[doc.flags[SYSTEM_ID].sourceId];
  if (pool) Object.assign(doc.system.uses, pool);
}

/** Habilidades gerais de Treinador (Livro de Regras, p. 21): concedidas pelo nível. */
const GENERAL_FEATURES = [
  { id: "rastreador-pokemon", name: "Rastreador Pokémon", level: 10, uses: "1", recovery: "lr", text: "No nível 10, você já passou inúmeras horas na selva, procurando Pokémon altos e baixos. Uma vez por descanso longo, você pode fazer um teste de SAB CD 15 para procurar Pokémon nas proximidades. Se obtiver sucesso, seu Mestre deve lhe dizer quais Pokémon selvagens podem ser encontrados nesse local. Com um sucesso crítico, um Pokémon de sua escolha da lista do Mestre aparece no próximo encontro." },
  { id: "aura-de-treinador", name: "Aura de Treinador", level: 11, text: "Ao atingir o 11º nível, a presença do seu Pokémon se torna mais impactante quando ele está próximo de você. Escolha um de seus Pokémon para receber vantagem em testes de Atuação, Intimidação ou Persuasão enquanto estiver ao seu lado. Para isso, ele precisa estar a até 6 metros de você. O Pokémon escolhido pode ser trocado a cada descanso longo." },
  { id: "determinacao-do-treinador", name: "Determinação do Treinador", level: 13, text: "Quando você atinge o 13º nível, você já obteve bastante experiência em batalhas difíceis e saiu vitorioso e forte. Você agora possui vantagem em testes de resistência contra medo e pode escolher um teste de resistência para se tornar proficiente." },
  { id: "foco-de-treinador", name: "Foco de Treinador", level: 14, text: "Ao atingir o 14º nível, você aprofundou seu domínio em um campo de treinamento. Escolha uma perícia na qual já seja proficiente; você agora é especialista nela." },
  { id: "atencao-agucada", name: "Atenção Aguçada", level: 17, text: "Ao atingir o 17º nível, sua experiência aguçou sua percepção, tornando-o extremamente atento ao ambiente ao seu redor. Enquanto estiver consciente, você não pode ser surpreendido, e inimigos escondidos não recebem vantagem nas jogadas de ataque contra você." },
  { id: "treinador-mestre", name: "Treinador Mestre", level: 20, uses: "2", recovery: "lr", text: "No nível 20, você e seus Pokémon atingem o ápice de seu desempenho em combate. Quando você ou um de seus Pokémon for alvo de um Move que cause dano ou exija um teste de resistência, você pode evitar completamente o ataque ou obter sucesso automático no teste, anulando todo o dano e quaisquer efeitos do Move. Você deve declarar o uso deste recurso antes da rolagem de dano. Você pode usar este recurso duas vezes por descanso longo." }
];
GENERAL_FEATURES.forEach((f, i) => add("trainer-features", withGrants(itemDoc("trainer-features", f.id, {
  name: f.name, type: "feature", img: "icons/svg/aura.svg", sort: i * 10,
  system: {
    description: `<p>${esc(f.text)}</p>`, source: "regras", identifier: f.id,
    activation: { type: "", cost: 1 },
    uses: { value: 0, max: f.uses ?? "", recovery: f.recovery ?? "" },
    featureSource: "general", origin: "", levelRequirement: f.level
  }
}), null)));

/**
 * Alvo do talento: no livro é um ícone ao lado do título (boné = Treinador, Pikachu = Pokémon).
 * Tabela lida das páginas 74–80 do Livro de Regras; o que não estiver aqui serve aos dois.
 */
function featTarget(f) {
  return FEAT_TARGET[f.id] ?? "both";
}

character.feats.forEach((f, i) => add("feats", withGrants(itemDoc("feats", f.id, {
  name: f.name, type: "feat", img: "icons/svg/upgrade.svg", sort: i * 10,
  system: {
    description: f.description, source: "regras", identifier: f.id,
    activation: { type: "", cost: 1 }, uses: { value: 0, max: f.uses ?? "", recovery: RECOVERY.has(f.recovery) ? f.recovery : "" },
    prerequisites: f.prerequisites ?? "", target: featTarget(f), levelTaken: 0
  }
}), FEAT_GRANTS[f.id])));

/* ---------------------------------------------------------------- Regras */
function journal(pack, key, name, pages, sort = 0) {
  const _id = stableId(pack, key);
  const docPages = pages.map((p, i) => {
    const pid = stableId(`${pack}:${key}`, p.name + i);
    return {
      _id: pid, _key: `!journal.pages!${_id}.${pid}`, name: p.name, type: "text", sort: (i + 1) * 100,
      title: { show: true, level: 1 }, text: { format: 1, content: p.html }, image: {}, video: { controls: true, volume: 0.5 }, src: null,
      system: {}, ownership: { default: -1 }, flags: {}, _stats: stats()
    };
  });
  return add(pack, { _id, _key: `!journal!${_id}`, name, pages: docPages, folder: null, sort, ownership: { default: 0 }, flags: {}, _stats: stats() });
}

const books = read("journals.json");
Object.entries(books).forEach(([book, chapters], i) => journal("rules", book, book, chapters, i * 10));
journal("rules", "condicoes", "Condições", [{ name: "Condições", html: character.conditionsHtml }], 100);
journal("rules", "criacao", "Criação de Treinador — Regras", [
  { name: "Especializações", html: character.specializationRules },
  { name: "Talentos", html: character.featRules }
], 110);

const xp = read("xp.json");
{
  const levels = Array.from({ length: 20 }, (_, i) => i + 1);
  const head = `<tr><th>SR</th>${levels.map(l => `<th>${l}</th>`).join("")}</tr>`;
  const rows = Object.entries(xp).map(([sr, vals]) => {
    const arr = Array.isArray(vals) ? vals : levels.map(l => vals[l] ?? vals[String(l)] ?? "");
    return `<tr><th>${esc(sr)}</th>${arr.map(v => `<td>${v ?? ""}</td>`).join("")}</tr>`;
  }).join("");
  journal("rules", "xp", "Tabela de XP por SR e nível", [{ name: "XP por SR", html: `<table>${head}${rows}</table>` }], 120);
}

/* ---------------------------------------------------------------- Tabelas */
function table(key, name, formula, results, description = "") {
  const _id = stableId("tables", key);
  return add("tables", {
    _id, _key: `!tables!${_id}`, name, img: "icons/svg/d20-grey.svg", description, formula, replacement: true, displayRoll: true,
    results: results.map((r, i) => {
      const rid = stableId(`tables:${key}`, String(i));
      return {
        _id: rid, _key: `!tables.results!${_id}.${rid}`, type: "text", name: r.name, description: r.description ?? "", img: r.img ?? "icons/svg/d20-black.svg",
        weight: 1, range: [r.roll, r.roll], drawn: false, flags: {}, _stats: stats()
      };
    }),
    folder: null, sort: 0, ownership: { default: 0 }, flags: {}, _stats: stats()
  });
}

const metronome = read("metronome.json");
table("metronome", "Metronome", `1d${metronome.length}`, metronome.map(r => ({ roll: r.roll, name: r.move, description: moveLink(r.move) })));
const ABBR = { str: "Força", dex: "Destreza", con: "Constituição", int: "Inteligência", wis: "Sabedoria", cha: "Carisma" };
table("natures", "Naturezas", "1d20", NATURES.map(n => ({
  roll: n.roll, name: n.name,
  description: [n.plus ? `+2 ${ABBR[n.plus]}` : "+1 CA", `−2 ${ABBR[n.minus]}`].join(", ")
})));
{
  const t = table("shiny", "Shiny (1d100)", "1d100", [{ roll: 1, name: "Normal" }, { roll: 100, name: "Brilhante!" }],
    "<p>100 = Brilhante. Se um dos pais for brilhante: 96–100.</p>");
  t.results[0].range = [1, 99];
}

for (const [season, label] of [["springSummer", "Clima — Primavera/Verão"], ["autumnWinter", "Clima — Outono/Inverno"]]) {
  let lo = 1;
  const t = table(`weather-${season}`, label, "1d100", WEATHER_TABLES[season].map(([max, key]) => ({ roll: lo, name: WEATHER[key].name })));
  t.results.forEach((r, i) => {
    const max = WEATHER_TABLES[season][i][0];
    r.range = [lo, max];
    lo = max + 1;
  });
}

/* -------------------------------------------------------------- Escrita */
const META = {
  species: { label: "Pokédex", type: "Item" },
  megas: { label: "Mega Evoluções", type: "Item" },
  moves: { label: "Moves", type: "Item" },
  "special-moves": { label: "Z-Moves e Max Moves", type: "Item" },
  abilities: { label: "Habilidades Passivas", type: "Item" },
  items: { label: "Itens", type: "Item" },
  tms: { label: "TMs", type: "Item" },
  classes: { label: "Classes de Treinador", type: "Item" },
  "class-features": { label: "Habilidades de Classe", type: "Item" },
  "trainer-features": { label: "Habilidades Gerais de Treinador", type: "Item" },
  specializations: { label: "Especializações", type: "Item" },
  regions: { label: "Regiões de Origem", type: "Item" },
  origins: { label: "Origens de Jornada", type: "Item" },
  feats: { label: "Talentos", type: "Item" },
  rules: { label: "Livros de Regras", type: "JournalEntry" },
  tables: { label: "Tabelas de Rolagem", type: "RollTable" }
};

export function packManifest() {
  const folders = {
    "Pokémon": ["species", "megas", "moves", "special-moves", "abilities"],
    "Treinador": ["classes", "class-features", "trainer-features", "specializations", "regions", "origins", "feats"],
    "Itens": ["items", "tms"],
    "Regras": ["rules", "tables"]
  };
  const packs = Object.entries(META).map(([name, m]) => ({
    name, label: m.label, type: m.type, path: `packs/${name}`, system: SYSTEM_ID,
    ownership: { PLAYER: "OBSERVER", ASSISTANT: "OWNER" }, flags: {}
  }));
  const packFolders = Object.entries(folders).map(([name, list], i) => ({ name, sorting: "m", color: "#c0392b", packs: list, sort: i }));
  return { packs, packFolders };
}

async function main() {
  const compile = !process.argv.includes("--no-compile");
  fs.rmSync(SRC, { recursive: true, force: true });
  for (const [pack, docs] of Object.entries(PACKS)) {
    const dir = path.join(SRC, pack);
    fs.mkdirSync(dir, { recursive: true });
    for (const doc of docs) {
      const file = `${slug(doc.name).slice(0, 60) || "doc"}_${doc._id}.json`;
      fs.writeFileSync(path.join(dir, file), JSON.stringify(doc, null, 2));
    }
  }

  // Atualiza o system.json com packs e pastas.
  const sysPath = path.join(ROOT, "system.json");
  const system = JSON.parse(fs.readFileSync(sysPath, "utf8"));
  Object.assign(system, packManifest());
  fs.writeFileSync(sysPath, JSON.stringify(system, null, 2) + "\n");

  if (compile) {
    const { compilePack } = await import("@foundryvtt/foundryvtt-cli");
    fs.rmSync(DEST, { recursive: true, force: true });
    for (const pack of Object.keys(PACKS)) {
      await compilePack(path.join(SRC, pack), path.join(DEST, pack), { log: false });
    }
  }
  const summary = Object.entries(PACKS).map(([k, v]) => `${k}: ${v.length}`).join(", ");
  console.log(`Packs gerados — ${summary}${compile ? "" : " (sem compilar)"}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
