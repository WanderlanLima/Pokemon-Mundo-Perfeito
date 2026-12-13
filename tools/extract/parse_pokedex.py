"""
Livro dos Pokémon (texto em colunas) → species.json

Uso: python3 -I parse_pokedex.py output/pokedex.txt output/species.json [--mega output/mega.txt]
"""
import json
import os
import re
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import (TYPE_PT, ABILITY_PT, SKILL_PT, clean_list, parse_sr, slugify, join_lines,
                    MULT_TOKEN, is_noise, normalize_name, strip_art_credits, join_list_lines)

SIZE_PT = {"Miúdo": "tiny", "Pequeno": "small", "Médio": "medium", "Grande": "large",
           "Enorme": "huge", "Imenso": "gargantuan", "Colossal": "gargantuan"}

LABELS = ["Tipo:", "SR:", "Tamanho:", "Tamanho Variável:", "Nível Mínimo Encontrado:", "Grupo de Ovos:", "Gênero:",
          "Estágio Evolutivo:", "CA:", "Pontos de Vida:", "Deslocamento:", "Perícias:", "Sentidos:",
          "Habilidade Passiva:", "Habilidades Passivas:", "Habilidade Oculta:", "Mudança de Forma:",
          "Evolução:", "TMs:", "Egg Moves:", "Defesas de Tipo:"]


def split_blocks(lines):
    """Divide o texto em blocos de espécie. Cada bloco começa no cabeçalho (#NNNN + nome) antes de 'Tipo:'."""
    blocks, page = [], 1
    pages = []  # página de cada linha
    clean = []
    for ln in lines:
        m = re.match(r"=== PAGE (\d+) ===", ln)
        if m:
            page = int(m.group(1))
            continue
        clean.append(ln.rstrip())
        pages.append(page)
    starts = [i for i, ln in enumerate(clean) if ln.startswith("Tipo: ")]
    for bi, s in enumerate(starts):
        # Cabeçalho: sobe até a linha "Defesas de Tipo:" anterior (pulando multiplicadores)
        h = s - 1
        header = []
        while h >= 0 and not clean[h].startswith("Defesas de Tipo:") and len(header) < 6:
            t = clean[h].strip()
            if ":" in t or len(t) > 40 or (t.endswith((".", ")", ",")) and len(t) > 4) or t.startswith("•") or (t[:1].islower() and len(t.split()) > 2) or len(t.split()) > 5:
                break
            if not MULT_TOKEN.fullmatch(t) and t:
                header.insert(0, clean[h].strip())
            h -= 1
        end = starts[bi + 1] - 1 if bi + 1 < len(starts) else len(clean)
        # o fim real do bloco é a última "Defesas de Tipo:" antes do próximo cabeçalho
        body = clean[s:end]
        blocks.append({"header": header, "body": body, "page": pages[s]})
    # remove do fim de cada corpo as linhas que pertencem ao cabeçalho seguinte
    for i in range(len(blocks) - 1):
        nxt = blocks[i + 1]["header"]
        body = blocks[i]["body"]
        while body and body[-1].strip() in nxt:
            body.pop()
    return blocks


def parse_header(header):
    num, name_parts = None, []
    for h in header:
        m = re.search(r"#(\d{4})", h)
        if m:
            num = int(m.group(1))
            h = (h[:m.start()] + h[m.end():]).strip()
        if h:
            name_parts.append(h)
    name = " ".join(name_parts).strip()
    name = re.sub(r"\s+", " ", name)
    return num, name


def fields_from_body(body):
    """Agrupa as linhas do corpo por rótulo. Linhas sem rótulo continuam o campo anterior."""
    out, cur = {}, None
    order = []
    for ln in body:
        s = ln.strip()
        if not s or s.startswith("Arte feita por"):
            continue
        label = next((l for l in LABELS if s.startswith(l)), None)
        if label:
            cur = label[:-1]
            out.setdefault(cur, []).append(s[len(label):].strip())
            order.append(cur)
        elif cur:
            out[cur].append(s)
    return out


def parse_scores(lines):
    # Cada valor vem como "13 (+1)"; valores altos às vezes vêm só como "30", com o
    # modificador "(+10)" em linha separada (Arceus).
    nums = []
    for ln in lines:
        m = re.fullmatch(r"\s*(\d+)(?:\s*\([+-]?\d+\))?\s*", ln)
        if m:
            nums.append(int(m.group(1)))
    keys = ["str", "dex", "con", "int", "wis", "cha"]
    return dict(zip(keys, nums[:6])) if len(nums) >= 6 else None


def parse_speed(text):
    res = {}
    kinds = {"caminhada": "walk", "natação": "swim", "voo": "fly", "escalada": "climb", "escavação": "burrow",
             "nado": "swim", "levitação": "fly", "planar": "fly"}
    for m in re.finditer(r"([\d,\.]+)\s*m\s*de\s*([a-zçãõéí]+)", text):
        k = kinds.get(m.group(2))
        if k:
            res[k] = max(res.get(k, 0), float(m.group(1).replace(",", ".")))
    return res


def parse_level_moves(lines):
    """Linhas após 'Evolução' até 'TMs': tabela Nível / Moves (nomes podem quebrar entre linhas)."""
    raw, level, pending = {}, None, []
    started = False
    for ln in lines:
        s = ln.strip()
        if s.startswith("Moves adquiridos"):
            started = True
            continue
        if not started:
            continue
        m = re.fullmatch(r"(\d{1,2})(?:\s+(.*))?", s)
        if m and 1 <= int(m.group(1)) <= 20:
            level = int(m.group(1))
            raw.setdefault(level, [])
            if pending:
                raw[level].extend(pending)
                pending = []
            rest = m.group(2)
            if rest and rest != "—":
                raw[level].append(rest)
            continue
        if s == "—":
            continue
        if level is None:
            pending.append(s)
        else:
            raw[level].append(s)
    table = {k: [normalize_name(x) for x in clean_list(join_list_lines(v))] for k, v in raw.items()}
    return {str(k): v for k, v in sorted(table.items()) if v}


def parse_evolution(text):
    """Extrai alvos e níveis de evolução: 'pode evoluir para X no nível N'."""
    evos = []
    for m in re.finditer(r"evoluir para ([A-ZÀ-Ú][\w'’\.\- ]+?)(?: no nível (\d+)| quando| ao| se| usando| com| por|,|\.| caso| durante| após| depois)", text):
        target = m.group(1).strip()
        target = re.sub(r"\s+(de|ou)$", "", target)
        evos.append({"to": target, "level": int(m.group(2)) if m.group(2) else None})
    return evos


ITEM_RE = re.compile(r"(?:com|usando|exposto a|ao usar|ao receber|segurando|segura|ajuda de) (?:uma |um |a |o )?([A-Z][\w'’-]*(?: [A-Z][\w'’-]*)*)")


def resolve_evolutions(text, names):
    """Encontra 'evoluir para X ..., Y ... e Z ...' e devolve um alvo por espécie citada."""
    evos, seen = [], set()
    for m in re.finditer(r"evoluir(?:,[^,]*,)? para ", text):
        sentence = re.split(r"(?<!Mr)(?<!Jr)\. (?=[A-Z])", text[m.end():], maxsplit=1)[0]
        # posições onde começa um nome de espécie (após início, vírgula, "ou", "e")
        hits = []
        for pos in [0] + [mm.end() for mm in re.finditer(r"(?:,\s*(?:ou |e )?| ou | e )", sentence)]:
            n = next((n for n in names if sentence.startswith(n, pos)), None)
            if n:
                hits.append((pos, n))
        for i, (pos, n) in enumerate(hits):
            end = hits[i + 1][0] if i + 1 < len(hits) else len(sentence)
            clause = sentence[pos + len(n):end].strip(" ,.")
            clause = re.sub(r"\s+(ou|e)$", "", clause).strip(" ,.")
            if n in seen:
                continue
            seen.add(n)
            lvl = re.search(r"nível (\d+)", clause)
            item = ITEM_RE.search(clause)
            evos.append({"to": n, "level": int(lvl.group(1)) if lvl else None,
                         "item": item.group(1).strip() if item else None, "condition": clause[:220]})
    return evos


def parse_block(block):
    num, name = parse_header(block["header"])
    f = fields_from_body(block["body"])
    g = lambda k: join_lines(f.get(k, []))

    types = [TYPE_PT.get(t.strip(), t.strip()) for t in g("Tipo").split("/") if t.strip()]
    size_text = g("Tamanho") or g("Tamanho Variável")
    size_m = re.match(r"(\w+)\s*\(([\d,\.]+)\s*m\)", size_text)
    gender_text = g("Gênero")
    gm = re.search(r"([\d,\.]+)%\s*M\s*/\s*([\d,\.]+)%\s*F", gender_text)
    hp_text = g("Pontos de Vida")
    # "1 | Dado de Vida: —" (Shedinja) = PV fixo, sem dado: hitDie 0.
    hpm = re.search(r"(\d+)\s*\|\s*Dado de Vida:\s*(?:d(\d+)|[—–-])", hp_text)
    stage = re.search(r"(\d)\s*/\s*(\d)", g("Estágio Evolutivo"))

    # Descrição: linhas entre "Estágio Evolutivo" e "CA" (continuações do campo Estágio Evolutivo)
    stage_lines = f.get("Estágio Evolutivo", [])
    description = join_lines(stage_lines[1:])

    # Atributos: continuação de "Deslocamento" contém FOR/DES... e os valores
    speed_lines = f.get("Deslocamento", [])
    score_idx = next((i for i, l in enumerate(speed_lines) if l.strip() in ("FOR", "FOR DES CON INT SAB CHA") or l.startswith("FOR")), len(speed_lines))
    speed_text = join_lines(speed_lines[:score_idx])
    scores = parse_scores(speed_lines[score_idx:])

    passive_text = g("Habilidade Passiva") or g("Habilidades Passivas")
    passives = [p for p in re.split(r",| ou |/", passive_text) if p.strip()]
    evo_lines = f.get("Evolução", [])
    evo_idx = next((i for i, l in enumerate(evo_lines) if l.strip() == "Nível" or l.startswith("Moves adquiridos")), len(evo_lines))
    evo_text = join_lines(evo_lines[:evo_idx])

    skills = [SKILL_PT.get(s.strip(), s.strip()) for s in g("Perícias").split(",") if s.strip() and s.strip() != "—"]
    sr = parse_sr(g("SR"))
    data = {
        "num": num,
        "name": name,
        "id": slugify(name),
        "page": block["page"],
        "types": types,
        "sr": sr,
        "srText": g("SR"),
        "size": SIZE_PT.get(size_m.group(1), "medium") if size_m else "medium",
        "sizeText": size_text,
        "height": float(size_m.group(2).replace(",", ".")) if size_m else None,
        "minLevel": int(re.search(r"\d+", g("Nível Mínimo Encontrado")).group()) if re.search(r"\d+", g("Nível Mínimo Encontrado")) else 1,
        "eggGroups": [e.strip() for e in g("Grupo de Ovos").split(",") if e.strip()],
        "gender": {"male": float(gm.group(1).replace(",", ".")), "female": float(gm.group(2).replace(",", "."))} if gm else None,
        "genderText": gender_text,
        "stage": int(stage.group(1)) if stage else 1,
        "stages": int(stage.group(2)) if stage else 1,
        "description": description,
        "ac": int(re.search(r"\d+", g("CA")).group()) if re.search(r"\d+", g("CA")) else 10,
        "hp": int(hpm.group(1)) if hpm else None,
        "hitDie": (int(hpm.group(2)) if hpm.group(2) else 0) if hpm else 6,
        "speed": parse_speed(speed_text),
        "speedText": speed_text,
        "abilities": scores,
        "skills": skills,
        # o livro tem uma frase em inglês esquecida no fim dos Sentidos (Shedinja)
        "senses": re.sub(r"\s*A\s+Shedinja has both.*$", "", g("Sentidos")),
        "passives": [ABILITY_PT.get(p.strip(), p.strip()) for p in passives],
        "hidden": [h.strip() for h in re.split(r",| ou ", g("Habilidade Oculta")) if h.strip()],
        "formChange": g("Mudança de Forma"),
        "evolutionText": evo_text,
        "evolutions": parse_evolution(evo_text),
        "levelMoves": parse_level_moves(evo_lines[evo_idx:]),
        "tms": [normalize_name(x) for x in clean_list(join_list_lines(f.get("TMs", []))) if "não possui" not in x],
        "eggMoves": [normalize_name(x) for x in clean_list(join_list_lines(f.get("Egg Moves", []))) if "não possui" not in x],
    }
    return data


def main():
    src, dst = sys.argv[1], sys.argv[2]
    lines = strip_art_credits(open(src, encoding="utf-8").read().splitlines())
    species = [parse_block(b) for b in split_blocks(lines)]
    # números de formas sem "#": herdam do anterior com o mesmo nome base
    for i, s in enumerate(species):
        if s["num"] is None and i:
            s["num"] = species[i - 1]["num"]
    # Evoluções: casa o alvo com o nome de espécie mais longo e extrai nível/condição.
    names = sorted({s["name"] for s in species if s["name"]}, key=len, reverse=True)
    for s in species:
        s["evolutions"] = resolve_evolutions(s["evolutionText"], names)
    # ids únicos
    seen = {}
    for s in species:
        if s["id"] in seen:
            seen[s["id"]] += 1
            s["id"] = f'{s["id"]}-{seen[s["id"]]}'
        else:
            seen[s["id"]] = 1
    json.dump(species, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    bad = [s["name"] for s in species if not s["abilities"] or not s["hp"] or not s["types"]]
    print(f"{len(species)} espécies; {len(bad)} com problemas: {bad[:20]}")


if __name__ == "__main__":
    main()
