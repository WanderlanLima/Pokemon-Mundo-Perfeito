"""
Capítulos de criação de personagem e talentos → character.json
  specializations, regions, origins, classes (com recursos por nível), feats, conditions.

Uso: python3 -I parse_character.py output/regras.txt output/character.json
"""
import json
import os
import re
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import slugify, strip_art_credits, TYPE_PT, SKILL_PT

ABIL_PT = {"Força": "str", "Destreza": "dex", "Constituição": "con", "Inteligência": "int", "Sabedoria": "wis", "Carisma": "cha"}
REGIONS = ["Alola", "Galar", "Hoenn", "Johto", "Kalos", "Kanto", "Paldea", "Sinnoh", "Unova", "Hisui", "Orre", "Kitakami"]


def section(lines, start, end):
    seg = lines[start:end]
    seg = [l for l in strip_art_credits(seg) if not l.startswith("=== PAGE") and not re.fullmatch(r"\s*\d{1,3}\s*", l)
           and "Clique aqui para retornar" not in l and l.strip() not in ("aos Itens Iniciais.", "à criação do Treinador.")]
    return seg


def find(lines, title, after=0):
    for i in range(after, len(lines)):
        if lines[i].strip() == title:
            return i
    raise ValueError(title)


def to_html(lines):
    """Linhas → HTML: parágrafos, listas com •, subtítulos em CAIXA ALTA ou curtos."""
    out, para, bullets = [], [], []

    def flush_para():
        if para:
            out.append("<p>" + join(para) + "</p>")
            para.clear()

    def flush_bullets():
        if bullets:
            out.append("<ul>" + "".join(f"<li>{join(b)}</li>" for b in bullets) + "</ul>")
            bullets.clear()

    for ln in lines:
        t = ln.strip()
        if not t:
            continue
        if t == "•" or t.startswith("• "):
            flush_para()
            bullets.append([t[1:].strip()] if t != "•" else [])
            continue
        if is_subtitle(t):
            flush_para(); flush_bullets()
            out.append(f"<h4>{t.title() if t.isupper() else t}</h4>")
            continue
        if bullets and not para:
            bullets[-1].append(t)
            if t.endswith((".", ";")):
                pass
            continue
        para.append(t)
        if t.endswith((".", ":", "!", "?")) and len(t) < 60:
            flush_para()
    flush_para(); flush_bullets()
    return "".join(out)


def is_subtitle(t):
    return (t.isupper() and 3 < len(t) < 45 and not t.startswith("•")) or bool(re.match(r"^Habilidade: ", t))


def join(parts):
    s = ""
    for p in parts:
        p = p.strip()
        s = s[:-1] + p if s.endswith("-") and not s.endswith(" -") else (s + " " + p if s else p)
    return re.sub(r"\s+", " ", s).strip()


def is_title(lines, i):
    t = lines[i].strip()
    if not t or len(t) > 45 or t.endswith((".", ",", ":", ";")) or t.startswith("•") or t.isupper():
        return False
    if not t[0].isupper() and not re.match(r"^[a-zç]+ \(O ", t):
        return False
    if len(t.split()) > 6:
        return False
    prev = lines[i - 1].strip() if i else "."
    nxt = lines[i + 1].strip() if i + 1 < len(lines) else ""
    return prev.endswith((".", ")", ":", "!", "?")) or prev == "" or is_subtitle(prev) or prev.startswith("•") and nxt[:1].isupper()


def split_entries(seg, title_fn=is_title):
    entries, cur = [], None
    for i, ln in enumerate(seg):
        if title_fn(seg, i):
            cur = {"name": ln.strip(), "lines": []}
            entries.append(cur)
        elif cur:
            cur["lines"].append(ln)
    return entries


def skills_in(text):
    found = []
    for pt, key in SKILL_PT.items():
        if re.search(r"(proficiência (?:na perícia |em |nas perícias )?[^.]{0,60}" + pt + r"|Perícias:[^.\n]*" + pt + ")", text):
            found.append(key)
    return found


def ability_bonuses(text):
    out = {}
    for n, ab in re.findall(r"\+(\d)\s+em\s+(?:sua|seu)\s+(Força|Destreza|Constituição|Inteligência|Sabedoria|Carisma)", text):
        out[ABIL_PT[ab]] = out.get(ABIL_PT[ab], 0) + int(n)
    return out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    lines = open(src, encoding="utf-8").read().splitlines()
    data = {}

    # Especializações
    a = find(lines, "Especializações", 1800); b = find(lines, "Região de Origem", a)
    seg = section(lines, a + 1, b)
    first = next(i for i, l in enumerate(seg) if l.strip() == "Guardião dos Pássaros")
    intro, ents = seg[:first], split_entries(seg[first:])
    data["specializationRules"] = to_html(intro)
    specs = []
    for e in ents:
        text = join(e["lines"])
        tm = re.search(r"Pokémon do tipo (\w+)", text)
        specs.append({"id": slugify(e["name"]), "name": e["name"], "pokemonType": TYPE_PT.get(tm.group(1), "") if tm else "",
                      "skills": skills_in(text.split("Habilidade:")[0]), "description": to_html(e["lines"])})
    data["specializations"] = specs

    # Regiões
    a = b; b = find(lines, "Origem de Jornada", a)
    seg = section(lines, a + 1, b)
    # O título de Sinnoh vem como "SinnoH" no PDF: compara sem caixa e usa o nome canônico.
    canon = {r.lower(): r for r in REGIONS}
    ents = split_entries(seg, lambda s, i: s[i].strip().lower() in canon)
    for e in ents:
        e["name"] = canon[e["name"].lower()]
    # Paldea vem do livro da Geração 9 (argumento opcional: caminho do gen9.txt).
    if len(sys.argv) > 3 and os.path.exists(sys.argv[3]):
        g9 = open(sys.argv[3], encoding="utf-8").read().splitlines()
        a9 = next(i for i, l in enumerate(g9) if l.startswith("Região de Origem de Treinador: Paldea"))
        b9 = next(i for i, l in enumerate(g9) if i > a9 and l.startswith("=== PAGE"))
        body = [l for l in g9[a9 + 2:b9] if not re.fullmatch(r"\d+", l.strip())]
        ents.append({"name": "Paldea", "lines": body})
    data["regions"] = [{"id": slugify(e["name"]), "name": e["name"], "abilityBonuses": ability_bonuses(join(e["lines"])),
                        "skills": skills_in(join(e["lines"])), "description": to_html(e["lines"])} for e in ents]

    # Origens de Jornada: títulos "Nome (O Algo)"
    a = b; b = find(lines, "Classes de Treinador", a)
    seg = section(lines, a + 1, b)
    ents = split_entries(seg, lambda s, i: bool(re.match(r"^[\wÀ-ú ]+ \((?:O|A|Os|As) [^)]+\)$", s[i].strip())))
    origins = []
    for e in ents:
        text = join(e["lines"])
        sk = re.search(r"Perícias:\s*([^•]+?)(?:\s+•|\s+Conhecimento|$)", text)
        skills = [SKILL_PT.get(x.strip()) for x in sk.group(1).split(",")] if sk else []
        eq = re.search(r"Equipamento Bônus:\s*([^•]+?)(?:\s+Habilidade:|\s+•|$)", text)
        hab = re.search(r"Habilidade:\s*([^\n•]+?)\s{0,1}(?=[A-Z][a-zà-ú]+ [a-zà-ú])", text)
        name = e["name"][0].upper() + e["name"][1:]
        origins.append({"id": slugify(name), "name": name, "skills": [s for s in skills if s],
                        "equipment": eq.group(1).strip() if eq else "", "feature": hab.group(1).strip() if hab else "",
                        "description": to_html(e["lines"])})
    data["origins"] = origins

    # Classes: blocos de 4 (classe = recurso de 2º nível, depois 5º, 9º e 15º)
    a = b; b = find(lines, "Experiência do Treinador", a)
    seg = section(lines, a + 1, b)
    start = next(i for i, l in enumerate(seg) if l.strip() == "Treinador Ás")
    ents = split_entries(seg[start:])
    classes = []
    for i in range(0, len(ents) - len(ents) % 4, 4):
        group = ents[i:i + 4]
        feats = []
        for e, lvl in zip(group, (2, 5, 9, 15)):
            text = join(e["lines"])
            m = re.search(r"(?:No|Ao atingir o|Quando você alcança o|A partir do|Começando no|Ao alcançar o|Quando você atinge o)\s*(?:nível\s*)?(\d+)", text)
            feats.append({"name": e["name"], "level": int(m.group(1)) if m else lvl, "description": to_html(e["lines"]),
                          "uses": uses_formula(text), "recovery": recovery(text)})
        classes.append({"id": slugify(group[0]["name"]), "name": group[0]["name"], "features": feats})
    data["classes"] = classes
    data["classesLeftover"] = [e["name"] for e in ents[len(ents) - len(ents) % 4:]]

    # Talentos
    a = find(lines, "Talentos", 7000); b = find(lines, "Itens", a)
    seg = section(lines, a + 1, b)
    start = next(i for i, l in enumerate(seg) if l.strip() == "Acrobata")
    data["featRules"] = to_html(seg[:start])
    feats = []
    # Alguns títulos de talento vêm em maiúsculas (CURANDEIRO, MENTE AFIADA, SORTUDO).
    def feat_title(lines_, i):
        t = lines_[i].strip()
        if t.isupper() and 3 < len(t) < 30 and not t.startswith(("•", "===")) and len(t.split()) <= 3:
            prev = lines_[i - 1].strip() if i else "."
            return prev.endswith((".", ")", ":", "!", "?")) or prev == "" or re.fullmatch(r"\d+", prev) is not None
        return is_title(lines_, i)
    for e in split_entries(seg[start:], feat_title):
        if e["name"].isupper():
            e["name"] = " ".join(w.capitalize() for w in e["name"].split())
        text = join(e["lines"])
        pre = re.search(r"Pré-requisitos?:\s*([^•.]+)", text)
        feats.append({"id": slugify(e["name"]), "name": e["name"], "prerequisites": pre.group(1).strip() if pre else "",
                      "abilityIncrease": re.findall(r"Aumente seu valor de (Força|Destreza|Constituição|Inteligência|Sabedoria|Carisma) em 1", text),
                      "uses": uses_formula(text), "recovery": recovery(text), "description": to_html(e["lines"])})
    data["feats"] = feats

    # Condições (humanos e Pokémon) e status
    a = find(lines, "Condições", 7000); b = find(lines, "Talentos", a)
    data["conditionsHtml"] = to_html(section(lines, a + 1, b))

    json.dump(data, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print({k: len(v) for k, v in data.items() if isinstance(v, list)})


def uses_formula(text):
    m = re.search(r"(?:número de vezes|quantidade de vezes|número de dados[^.]*?) igual a 1 \+ seu modificador de (SAB|Sabedoria|CAR|Carisma|INT|Inteligência)", text)
    if m:
        ab = {"SAB": "wis", "Sabedoria": "wis", "CAR": "cha", "Carisma": "cha", "INT": "int", "Inteligência": "int"}[m.group(1)]
        return f"max(1, 1 + @abilities.{ab}.mod)"
    if re.search(r"[Uu]ma vez por descanso", text):
        return "1"
    if re.search(r"duas vezes por descanso", text):
        return "2"
    return ""


def recovery(text):
    if re.search(r"descanso curto", text):
        return "sr"
    if re.search(r"descanso longo", text):
        return "lr"
    return ""


if __name__ == "__main__":
    main()
