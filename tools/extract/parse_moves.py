"""
Moves (Livro de Regras, Geração 8, Geração 9, Mega) → moves.json com dados estruturados
para automação (ataque/teste, dados de dano por nível, condições, estágios, área).

Uso: python3 -I parse_moves.py output/moves.json output/regras.txt:regras output/gen8.txt:gen8 ...
"""
import json
import os
import re
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import TYPE_PT, ABILITY_ABBR, join_lines, slugify, strip_art_credits, normalize_name

LABELS = ["Tipo:", "Poder do Move:", "Tempo de Execução:", "PP:", "Duração:", "Alcance:", "Descrição:",
          "Níveis Superiores:", "Observações:", "Observação:"]

ACTIVATION = [("ação bônus", "bonus"), ("reação", "reaction"), ("ação de movimento", "move"),
              ("ação livre", "free"), ("minuto", "minute"), ("hora", "hour"), ("ação", "action")]

CONDITIONS = [
    (r"gravemente envenenad", "badlyPoisoned"), (r"envenenad", "poisoned"), (r"queimad", "burned"),
    (r"paralisad", "paralyzed"), (r"congelad", "frozen"), (r"sonolent", "drowsy"), (r"dormindo|adormec", "asleep"),
    (r"confus", "confused"), (r"atordoad", "stunned"), (r"encantad", "infatuated"), (r"amedrontad", "frightened"),
    (r"agarrad", "grappled"), (r"caíd", "prone"), (r"impedid", "restrained"), (r"cego", "blinded"),
]

STAT_PT = [("Ataque Especial", "spa"), ("Defesa Especial", "spd"), ("Ataque", "atk"), ("Defesa", "def"),
           ("Velocidade", "spe"), ("Precisão", "acc"), ("Evasão", "eva"), ("Margem de Crítico", "crit")]

NUM_PT = {"um": 1, "uma": 1, "dois": 2, "duas": 2, "três": 3, "quatro": 4, "1": 1, "2": 2, "3": 3, "4": 4, "6": 6}


SECTION_END = re.compile(r"Habilidades Passivas\b.*$")

# Estágios que o texto não deixa extrair de forma confiável.
STAGE_OVERRIDES = {
    # Fantasma: sem estágios; outros tipos: +1 Ataque e Defesa, −1 Velocidade (no usuário)
    "curse": [{"stat": "atk", "value": 1, "target": "self"}, {"stat": "def", "value": 1, "target": "self"},
              {"stat": "spe", "value": -1, "target": "self"}],
    "secret-power": [],  # efeito depende do ambiente (tabela)
}


def find_starts(lines):
    starts = []
    for i in range(len(lines) - 3):
        nxt = [l for l in lines[i + 1:i + 4]]
        if nxt[0].startswith("Tipo:") and any(l.startswith("Poder do Move:") for l in nxt[1:3]) \
                and not lines[i].startswith(("Tipo:", "Descrição:")):
            starts.append(i)
    return starts


def parse_fields(lines):
    out, cur = {}, None
    for ln in lines:
        s = ln.strip()
        if not s or s.startswith("Arte feita por") or re.fullmatch(r"\d{1,3}", s) or s.startswith("=== PAGE"):
            continue
        label = next((l for l in LABELS if s.startswith(l)), None)
        if label:
            cur = label[:-1].replace("Observação", "Observações").replace("Observaçõeses", "Observações")
            out.setdefault(cur, []).append(s[len(label):].strip())
        elif cur:
            out[cur].append(s)
    return {k: join_lines(v) for k, v in out.items()}


def meters(text):
    m = re.search(r"\(([\d,\.]+)\s*metros?\)", text) or re.search(r"([\d,\.]+)\s*m(?:etros)?\b", text)
    return float(m.group(1).replace(",", ".")) if m else None


def parse_area(desc):
    for pat, shape in [(r"cone de (\d+) pés \(([\d,\.]+) metros\)", "cone"),
                       (r"linha de (\d+) pés \(([\d,\.]+) metros\)", "line"),
                       (r"raio de (\d+) pés \(([\d,\.]+) metros\)", "radius"),
                       (r"círculo de (\d+) pés \(([\d,\.]+) metros\)", "circle"),
                       (r"cubo de (\d+) pés \(([\d,\.]+) metros\)", "cube")]:
        m = re.search(pat, desc)
        if m:
            size = float(m.group(2).replace(",", "."))
            if shape == "circle":
                shape, size = "radius", size / 2
            return {"shape": shape, "size": size}
    return None


def parse_damage(desc, higher):
    """Dados base e por faixa de nível (1, 5, 10, 17)."""
    dm = re.search(r"(\d+d\d+)(?:\s*\+\s*MOVE)?\s*(?:de dano|pontos de dano)", desc) or \
        re.search(r"causando\s+(\d+d\d+)", desc) or re.search(r"(\d+d\d+)\s*\+\s*MOVE", desc)
    if not dm:
        return None
    base = dm.group(1)
    tiers = {"1": base}
    if higher:
        for dice, lvl in re.findall(r"(\d+d\d+)\s+no\s+nível\s+(\d+)", higher):
            tiers[lvl] = dice
    plus_move = bool(re.search(re.escape(base) + r"\s*\+\s*MOVE", desc))
    heal = bool(re.search(r"(recupera|restaura|cura)[^.]{0,40}" + re.escape(base), desc)) and "dano" not in desc[:dm.start()][-40:]
    return {"tiers": tiers, "addMod": plus_move, "healing": heal}


def parse_effects(desc, notes):
    text = desc + " " + (notes or "")
    eff = {"conditions": [], "stages": [], "crit19": False}
    # Condição causada: procura "fica X", "fique X", "torna-se X"
    for pat, key in CONDITIONS:
        if re.search(r"(?:fica|fique|ficará|ficam|ficar|torna-se|tornar-se|se torna|se tornam|se tornará|estará|deixando-o|deixa-o|ficando)\s+(?:\w+\s+){0,2}" + pat, text, re.I):
            m = re.search(r"natura(?:l|is) de (\d+)(?:(?:, | ou | a )(\d+))?(?: ou (\d+))?([^.]{0,25})", text)
            if m:
                nums = [int(x) for x in m.groups()[:3] if x]
                if "teste" in m.group(4) or max(nums) <= 10:
                    trigger = {"kind": "saveNatural", "max": max(nums)}
                else:
                    trigger = {"kind": "attackNatural", "min": min(nums)}
            elif re.search(r"teste", text):
                trigger = {"kind": "saveFail"}
            elif re.search(r"acert", text):
                trigger = {"kind": "hit"}
            else:
                trigger = {"kind": "auto"}
            eff["conditions"].append({"status": key, "trigger": trigger})
            if key == "badlyPoisoned":
                break  # evita duplicar com "envenenado"
    # Estágios: "aumenta/reduz o Ataque ... em N estágio(s)"
    for m in re.finditer(r"(aument\w+|reduz\w*|diminu\w+)\s+([^.]{0,80}?)\s+em\s+(\w+)\s+estágios?", text):
        sign = 1 if m.group(1).startswith("aument") else -1
        n = NUM_PT.get(m.group(3).lower(), 1)
        seg = m.group(2)
        target = "self" if re.search(r"\bseu\b|\bsua\b|\bseus\b|\bsuas\b|usuário|você", seg) else "target"
        for pt, key in STAT_PT:
            if pt in seg:
                eff["stages"].append({"stat": key, "value": sign * n, "target": target})
                seg = seg.replace(pt, "")
    # Ordem alternativa: "o Ataque e a Defesa do alvo são reduzidos em 1 estágio"
    for m in re.finditer(r"((?:o |a )?(?:Ataque Especial|Defesa Especial|Ataque|Defesa|Velocidade|Precisão|Evasão)[^.]{0,60}?)\s+(?:são|é|será|serão)\s+(aumentad\w+|reduzid\w+)\s+em\s+(\w+)\s+estágios?", text):
        seg, sign, n = m.group(1), 1 if m.group(2).startswith("aument") else -1, NUM_PT.get(m.group(3).lower(), 1)
        target = "self" if re.search(r"\bseu\b|\bsua\b|usuário", seg) else "target"
        for pt, key in STAT_PT:
            if pt in seg and not any(s["stat"] == key for s in eff["stages"]):
                eff["stages"].append({"stat": key, "value": sign * n, "target": target})
                seg = seg.replace(pt, "")
    # Atributo antes do verbo: "o alvo tem sua Defesa reduzida em 1 estágio",
    # "Sua Defesa aumenta em 2 estágios", "sua Velocidade aumenta 1 estágio",
    # "seu Ataque aumenta ao máximo (6 estágios)".
    stat_alt = r"(?:Ataque Especial|Defesa Especial|Ataque|Defesa|Velocidades?|Precisão|Evasão)"
    stat_list = rf"{stat_alt}(?:(?:,\s*|\s+e\s+)(?:a\s+|o\s+|sua\s+|seu\s+)?{stat_alt})*"
    verb = r"aument\w*|reduzid\w*|reduz\w*|diminu\w*|elev\w*|cai\w*"
    pat = rf"({stat_list})(?:\s+(?:dele|dela|deles|do alvo|dos alvos))?\s+(?:também\s+)?({verb})\s+(?:em\s+|ao máximo\s+\()?(\w+)\s+estágios?"
    for m in re.finditer(pat, text, re.I):
        sign = -1 if re.match(r"reduz|diminu|cai", m.group(2), re.I) else 1
        n = NUM_PT.get(m.group(3).lower(), 1)
        sent_start = max(text.rfind(". ", 0, m.start()), text.rfind("Descrição", 0, m.start()), 0)
        sentence = text[sent_start:m.end()]
        target = "target" if re.search(r"alvo|criatura|aqueles|inimig|oponente|\bela tem\b|\beles\b", sentence, re.I) \
            else "self" if re.search(r"\bseu\b|\bsua\b|\bseus\b|\bsuas\b|usuário|você", sentence, re.I) else "target"
        seg = m.group(1)
        for pt, key in STAT_PT:
            if pt in seg:
                seg = seg.replace(pt, "")
                if not any(x["stat"] == key and x["target"] == target for x in eff["stages"]):
                    eff["stages"].append({"stat": key, "value": sign * n, "target": target})
    # Verbo antes, com maiúscula ("Aumente sua Velocidade em 2 estágios") ou "elevando o Ataque ... em dois estágios".
    for m in re.finditer(r"(Aument\w+|Reduz\w*|Diminu\w+|elevando)\s+([^.]{0,80}?)\s+em\s+(\w+)\s+estágios?", text):
        sign = 1 if m.group(1).lower().startswith(("aument", "elev")) else -1
        n = NUM_PT.get(m.group(3).lower(), 1)
        seg = m.group(2)
        target = "target" if re.search(r"\bdele\b|\bdela\b|alvo", seg) else "self" if re.search(r"\bseu\b|\bsua\b|\bseus\b|\bsuas\b|você", seg) else "target"
        for pt, key in STAT_PT:
            if pt in seg:
                seg = seg.replace(pt, "")
                if not any(x["stat"] == key and x["target"] == target for x in eff["stages"]):
                    eff["stages"].append({"stat": key, "value": sign * n, "target": target})
    return eff


def parse_move(name_line, f, book):
    m = re.match(r"(.+?)\s*\((.+)\)\s*$", name_line)
    name, name_pt = (m.group(1).strip(), m.group(2).strip()) if m else (name_line.strip(), "")
    name = normalize_name(name)
    desc = f.get("Descrição", "")
    higher = f.get("Níveis Superiores", "")
    notes = f.get("Observações", "")
    power = [ABILITY_ABBR[p] for p in re.findall(r"FOR|DES|CON|INT|SAB|CAR|CHA", f.get("Poder do Move", ""))]
    act_text = f.get("Tempo de Execução", "").lower()
    activation = next((v for k, v in ACTIVATION if k in act_text), "action")
    pp = re.search(r"\d+", f.get("PP", ""))
    rng = f.get("Alcance", "")
    dur = f.get("Duração", "")

    attack = None
    if re.search(r"ataques? corpo a corpo", desc):
        attack = "melee"
    elif re.search(r"ataques? à distância", desc):
        attack = "ranged"
    save = None
    sm = re.search(r"teste (?:de resistência )?de (FOR|DES|CON|INT|SAB|CAR|CHA)\b", desc)
    if sm:
        dcm = re.search(r"CD igual a (\d+)\s*\+\s*MOVE", desc)
        mod = re.search(r"CD de Move\s*([+-−]\s*\d+)", desc)
        save = {"ability": ABILITY_ABBR[sm.group(1)],
                "statedBase": int(dcm.group(1)) if dcm else None,
                "dcMod": int(mod.group(1).replace("−", "-").replace(" ", "")) if mod else 0,
                "half": bool(re.search(r"metade do dano", desc))}
    damage = parse_damage(desc, higher)
    melee_range = "corpo a corpo" in rng.lower() or rng.lower().startswith("toque")
    return {
        "id": slugify(name),
        "name": name,
        "namePt": name_pt,
        "book": book,
        "type": TYPE_PT.get(f.get("Tipo", "").strip(), f.get("Tipo", "").strip().lower()),
        "power": power,
        "powerText": f.get("Poder do Move", ""),
        "activation": activation,
        "activationText": f.get("Tempo de Execução", ""),
        "pp": int(pp.group()) if pp else 0,
        "duration": dur,
        "concentration": "concentração" in dur.lower(),
        "range": rng,
        "rangeMeters": None if melee_range else meters(rng),
        "melee": melee_range or attack == "melee",
        "self": rng.lower().startswith("pessoal") or rng.lower().startswith("próprio"),
        "area": parse_area(desc),
        "attack": attack,
        "save": save,
        "damage": damage,
        "effects": parse_effects(desc, notes),
        "ignoresSubstitute": "ignora Substitute" in notes or "ignora Substitute" in desc,
        "ignoresProtect": "ignora Protect" in notes or "ignora reações de proteção" in notes.lower(),
        "description": desc,
        "higherLevels": higher,
        "notes": notes,
    }


def main():
    dst = sys.argv[1]
    moves, seen = [], {}
    for spec in sys.argv[2:]:
        path, book = spec.split(":")
        lines = strip_art_credits([l.rstrip() for l in open(path, encoding="utf-8").read().splitlines()
                                   if not l.startswith("=== PAGE")])
        starts = find_starts(lines)
        for i, s in enumerate(starts):
            end = starts[i + 1] if i + 1 < len(starts) else min(len(lines), s + 60)
            # o último Move de um livro não pode invadir o capítulo seguinte (Habilidades)
            end = next((j for j in range(s + 1, end) if SECTION_END.match(lines[j].strip())), end)
            name_line = lines[s]
            if name_line.strip().endswith(")") and "(" not in name_line and s and "(" in lines[s - 1]:
                name_line = lines[s - 1].strip() + " " + name_line.strip()
            elif name_line.strip().startswith("(") and s:  # "Thunderous Kick" / "(Chute Trovejante)"
                name_line = lines[s - 1].strip() + " " + name_line.strip()
            mv = parse_move(name_line, parse_fields(lines[s + 1:end]), book)
            if mv["id"] in STAGE_OVERRIDES:
                mv["effects"]["stages"] = STAGE_OVERRIDES[mv["id"]]
            if mv["id"] in seen:  # suplementos substituem o livro base (versões atualizadas)
                moves[seen[mv["id"]]] = mv
            else:
                seen[mv["id"]] = len(moves)
                moves.append(mv)
    json.dump(moves, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    dmg = sum(1 for m in moves if m["damage"])
    print(f"{len(moves)} Moves ({dmg} com dano, {sum(1 for m in moves if m['save'])} com teste, "
          f"{sum(1 for m in moves if m['attack'])} com ataque, {sum(1 for m in moves if m['effects']['conditions'])} com condição, "
          f"{sum(1 for m in moves if m['effects']['stages'])} com estágios)")


if __name__ == "__main__":
    main()
