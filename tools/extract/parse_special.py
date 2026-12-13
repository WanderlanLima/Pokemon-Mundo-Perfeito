"""
Megas, Z-Moves, Max/G-Max Moves e capítulos de regras (diários).

Uso: python3 -I parse_special.py output/
Lê: mega.txt, zmoves.txt, gen8.txt, gen9.txt, regras.txt ; escreve megas.json, zmoves.json, maxmoves.json, journals.json
"""
import json
import os
import re
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import slugify, strip_art_credits, TYPE_PT, join_lines, normalize_name
from parse_character import to_html

ABIL_PT = {"Força": "str", "Destreza": "dex", "Constituição": "con", "Inteligência": "int", "Sabedoria": "wis", "Carisma": "cha"}
SIZES = {"Miúdo": "tiny", "Pequeno": "small", "Médio": "medium", "Grande": "large", "Enorme": "huge", "Imenso": "gargantuan", "Colossal": "gargantuan"}


def clean(lines):
    return [l for l in strip_art_credits(lines) if not l.startswith("=== PAGE") and not re.fullmatch(r"\s*\d{1,3}\s*", l)]


CONT_END = re.compile(r"(?:\b(?:na|no|de|da|do|para|em|e|a|o|ou|sua|seu|com)|[(,+−-])$", re.I)


def mega_bullets(body):
    """Benefícios ("• ...") linha a linha. Uma linha seguinte continua o benefício quando ele
    ficou incompleto (termina em preposição/artigo, parêntese aberto) ou ela começa em minúscula,
    dígito ou parêntese; senão começa o texto descritivo."""
    bullets, cur, done = [], None, False
    for ln in body:
        t = ln.strip()
        if done or not t:
            continue
        if t.startswith("•"):
            if cur is not None:
                bullets.append(cur)
            cur = t[1:].strip()
            continue
        if cur is None:
            continue
        incomplete = not cur or CONT_END.search(cur) or cur.count("(") > cur.count(")")
        if incomplete or re.match(r"[a-zà-ú0-9(]", t):
            cur = f"{cur} {t}".strip()
        else:
            bullets.append(cur)
            cur, done = None, True
    if cur is not None:
        bullets.append(cur)
    return bullets


def mega_delta(bullets):
    delta = {"abilities": {}, "ac": 0, "speed": 0, "speedMult": 1, "fly": None, "noSwim": False,
             "types": None, "ability": None, "size": None, "abilityChoice": None, "choices": []}
    for bl in bullets:
        bl = re.sub(r"\s+", " ", bl.replace("−", "-")).strip()
        am = re.search(r"(?:habilidade passiva muda para|Ganha a habilidade) ([\w' -]+?)\s*$", bl)
        if am and "[" not in bl:
            delta["ability"] = normalize_name(am.group(1).strip())
            continue
        tm = re.search(r"tipo muda para ([\wÀ-ú]+)(?:\s*/\s*([\wÀ-ú]+))?", bl)
        if tm:
            delta["types"] = [TYPE_PT.get(t, t) for t in tm.groups() if t]
            continue
        cm = re.match(r"([+-]\s?\d+) na CA", bl)
        if cm:
            delta["ac"] += int(cm.group(1).replace(" ", ""))
            continue
        sm = re.match(r"([+-])\s?\d+ pés \((?:[+-])?([\d,]+) metros\) em todos", bl)
        if sm:
            delta["speed"] += float(sm.group(2).replace(",", ".")) * (1 if sm.group(1) == "+" else -1)
            continue
        if re.search(r"deslocamento é reduzido pela metade", bl):
            delta["speedMult"] = 0.5
            continue
        fm = re.match(r"Ganha deslocamento de voo(?: \(flutuação\))? (?:igual ao de caminhada|de \d+ pés \(([\d,]+) metros\))", bl)
        if fm:
            delta["fly"] = float(fm.group(1).replace(",", ".")) if fm.group(1) else "walk"
            continue
        if re.match(r"Perde seu deslocamento de nado", bl):
            delta["noSwim"] = True
            continue
        zm = re.search(r"(?:tamanho muda para|Aumenta de tamanho para) (\w+)", bl)
        if zm:
            delta["size"] = SIZES.get(zm.group(1))
            continue
        ab = re.match(r"([+-]\s?\d+) n[ao] (Força|Destreza|Constituição|Inteligência|Sabedoria|Carisma)(?: ou n[ao] (Força|Destreza|Constituição|Inteligência|Sabedoria|Carisma))?", bl)
        if ab:
            val = int(ab.group(1).replace(" ", ""))
            if ab.group(3):
                delta["abilityChoice"] = {"value": val, "options": [ABIL_PT[ab.group(2)], ABIL_PT[ab.group(3)]]}
            else:
                key = ABIL_PT[ab.group(2)]
                delta["abilities"][key] = delta["abilities"].get(key, 0) + val
            continue
        delta["choices"].append(bl)  # texto livre (habilidade ainda não lançada, "mantém Levitate"...)
    return delta


# Formas sem pedra no capítulo "O Trio do Clima" (texto corrido no livro).
WEATHER_TRIO = [
    {"id": "mega-rayquaza", "stone": "", "base": "Rayquaza", "name": "Mega Rayquaza",
     "bullets": ["Sua habilidade passiva muda para Delta Stream", "Aumenta de tamanho para Imenso", "+1 na CA",
                 "+5 na Força", "+5 na Destreza", "+2 na Sabedoria"],
     "intro": "Rayquaza pode Mega Evoluir assim que aprende o Move Dragon Ascent, desde que não esteja segurando um Cristal-Z (o Mestre pode exigir um Meteorite)."},
    {"id": "kyogre-primal", "stone": "Blue Orb", "base": "Kyogre", "name": "Kyogre Primal",
     "bullets": ["Sua habilidade passiva muda para Primordial Sea", "Aumenta de tamanho para Imenso", "+1 na CA",
                 "+3 na Força", "+5 na Destreza", "+2 na Sabedoria"],
     "intro": "Reversão Primal: nível 10 ou mais, segurando a Blue Orb; 1 vez por descanso (2 a partir do nível 15)."},
    {"id": "groudon-primal", "stone": "Red Orb", "base": "Groudon", "name": "Groudon Primal",
     "bullets": ["Sua habilidade passiva muda para Desolate Land", "Aumenta de tamanho para Imenso",
                 "Seu tipo muda para Terra / Fogo", "+2 na CA", "+5 na Força", "+3 na Destreza"],
     "intro": "Reversão Primal: nível 10 ou mais, segurando a Red Orb; 1 vez por descanso (2 a partir do nível 15)."},
]


def parse_megas(lines):
    a = next(i for i, l in enumerate(lines) if l.strip() == "Lista de Mega Evoluções")
    b = next(i for i in range(a + 1, len(lines)) if lines[i].strip() == "Habilidades Passivas")
    seg = clean(lines[a + 1:b])
    trio = next((i for i, l in enumerate(seg) if l.strip() == "O Trio do Clima"), len(seg))
    starts = [i for i in range(trio - 1) if seg[i + 1].startswith("Permite que")]
    megas = []
    for k, s in enumerate(starts):
        body = seg[s + 1:starts[k + 1] if k + 1 < len(starts) else trio]
        text = join_lines(body)
        m = re.search(r"Permite que (.+?) Mega Evolua para (Mega [^\n]+?)\s+enquanto", text)
        if not m:
            m = re.search(r"Permite que (.+?) (?:se transforme|evolua|assuma) (?:em|para) (.+?)[ ,.]", text)
        megas.append({
            "id": slugify(seg[s].strip()), "stone": seg[s].strip(),
            "base": m.group(1).strip() if m else "", "name": m.group(2).strip() if m else seg[s].strip(),
            "delta": mega_delta(mega_bullets(body)), "description": to_html(body)})
    for t in WEATHER_TRIO:
        items = "".join(f"<li>{x}</li>" for x in t["bullets"])
        megas.append({"id": t["id"], "stone": t["stone"], "base": t["base"], "name": t["name"],
                      "delta": mega_delta(t["bullets"]), "description": f"<p>{t['intro']}</p><ul>{items}</ul>"})
    return megas


def parse_zmoves(lines):
    seg = clean(lines)
    out = []
    starts = [i for i in range(len(seg) - 2) if seg[i + 1].strip().startswith("(") and seg[i + 2].strip().startswith("Z-Move")]
    for k, s in enumerate(starts):
        body = seg[s + 2:starts[k + 1] if k + 1 < len(starts) else min(len(seg), s + 40)]
        head = body[0].strip()
        tm = re.search(r"do tipo (\w+)", head)
        text = join_lines(body)
        out.append({"id": slugify(seg[s]), "name": normalize_name(seg[s]), "namePt": seg[s + 1].strip(" ()"),
                    "type": TYPE_PT.get(tm.group(1), "") if tm else "", "kind": "specific" if "exclusiv" in head.lower() or "específic" in head.lower() else "general",
                    "requirement": head, "description": to_html(body), "text": text})
    return out


def parse_maxmoves(lines):
    seg = clean(lines)
    out = []
    for i in range(len(seg) - 2):
        name = seg[i].strip()
        if re.fullmatch(r"(Max|G-Max) [A-Z][\w'-]+(?: [A-Z][\w'-]+)?", name) and seg[i + 1].strip() in TYPE_PT:
            effect = seg[i + 2].strip()
            j = i + 3
            while j < len(seg) and not re.fullmatch(r"(Max|G-Max) [A-Z][\w'-]+(?: [A-Z][\w'-]+)?", seg[j].strip()) and len(effect) < 600 \
                    and not seg[j].strip() in TYPE_PT and seg[j].strip() and not seg[j].strip().endswith(":"):
                if effect.endswith("."):
                    break
                effect += " " + seg[j].strip()
                j += 1
            out.append({"id": slugify(name), "name": name, "type": TYPE_PT[seg[i + 1].strip()], "gmax": name.startswith("G-Max"),
                        "effect": effect})
    uniq = {}
    for m in out:
        uniq.setdefault(m["id"], m)
    return list(uniq.values())


CHAPTERS = [
    ("Como Jogar", "Como Jogar"), ("Atributos", "Atributos, Perícias e Características Básicas"),
    ("Criando um Treinador Pokémon", "Criando um Treinador"), ("Especializações", "Especializações"),
    ("Região de Origem", "Região de Origem"), ("Origem de Jornada", "Origem de Jornada"),
    ("Classes de Treinador", "Classes de Treinador"), ("Experiência do Treinador", "Experiência do Treinador"),
    ("Lidando com Pokémon", "Lidando com Pokémon"), ("Aprimorando seu Pokémon", "Aprimorando seu Pokémon"),
    ("Cuidados do Pokémon", "Cuidados do Pokémon"), ("Reprodução e Ovos", "Reprodução e Ovos"),
    ("Mecânicas de combate Pokémon", "Batalhando"), ("Conduzindo uma Partida", "Conduzindo uma Partida"),
    ("Condições", "Condições"), ("Talentos", "Talentos"), ("Itens", "Itens"),
    ("Pescaria – Guia do Velho Pescador", "Pescaria"), ("TMs", "TMs"), ("Lista de Moves", None),
    ("Apêndice", "Apêndice"), ("Regras opcionais e ideias", "Regras Opcionais e Ideias"),
]


def parse_rule_chapters(lines, after=400):
    """Divide o Livro de Regras em capítulos (exceto listas que viram compêndios)."""
    idx = []
    pos = after
    for title, label in CHAPTERS:
        for i in range(pos, len(lines)):
            if lines[i].strip() == title:
                idx.append((i, label))
                pos = i + 1
                break
    pages = []
    for k, (i, label) in enumerate(idx):
        end = idx[k + 1][0] if k + 1 < len(idx) else len(lines)
        if label is None:
            continue
        seg = clean(lines[i + 1:end])
        if label == "Apêndice":
            seg = seg[:400]
        pages.append({"name": label, "html": to_html(seg)})
    return pages


def supplement_pages(lines, title_lines, stop_at=None):
    seg = clean(lines)
    if stop_at:
        cut = next((i for i, l in enumerate(seg) if l.strip() == stop_at), len(seg))
        seg = seg[:cut]
    return to_html(seg)


def main():
    out = sys.argv[1]
    rd = lambda n: open(os.path.join(out, n), encoding="utf-8").read().splitlines()
    mega = rd("mega.txt")
    json.dump(parse_megas(mega), open(os.path.join(out, "megas.json"), "w"), ensure_ascii=False, indent=1)
    json.dump(parse_zmoves(rd("zmoves.txt")), open(os.path.join(out, "zmoves.json"), "w"), ensure_ascii=False, indent=1)
    json.dump(parse_maxmoves(rd("gen8.txt")), open(os.path.join(out, "maxmoves.json"), "w"), ensure_ascii=False, indent=1)
    regras = rd("regras.txt")
    gen8, gen9 = rd("gen8.txt"), rd("gen9.txt")
    first_move8 = next(i for i, l in enumerate(gen8) if l.startswith("Poder do Move:")) - 3
    first_move9 = next(i for i, l in enumerate(gen9) if l.startswith("Poder do Move:")) - 3
    zl = rd("zmoves.txt")
    zfirst = next(i for i in range(len(zl) - 2) if zl[i + 2].strip().startswith("Z-Move do tipo"))
    mfirst = next(i for i, l in enumerate(mega) if l.strip() == "Lista de Mega Evoluções")
    journals = {
        "Livro de Regras": parse_rule_chapters(regras),
        "Geração 8 — Galar, Dynamax e Gigantamax": [{"name": "Regras da Geração 8", "html": supplement_pages(gen8[:first_move8], None)}],
        "Geração 9 — Paldea e Terastalização": [{"name": "Regras da Geração 9", "html": supplement_pages(gen9[:first_move9], None)}],
        "Mega Evoluções": [{"name": "Regras de Mega Evolução", "html": supplement_pages(mega[:mfirst], None)}],
        "Z-Moves": [{"name": "Regras de Z-Moves", "html": supplement_pages(zl[:zfirst], None)}],
    }
    json.dump(journals, open(os.path.join(out, "journals.json"), "w"), ensure_ascii=False, indent=1)
    m = json.load(open(os.path.join(out, "megas.json")))
    z = json.load(open(os.path.join(out, "zmoves.json")))
    x = json.load(open(os.path.join(out, "maxmoves.json")))
    print(f"{len(m)} megas, {len(z)} Z-Moves, {len(x)} Max/G-Max Moves, capítulos: {[p['name'] for p in journals['Livro de Regras']]}")


if __name__ == "__main__":
    main()
