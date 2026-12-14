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

NUM_PT = {"um": 1, "uma": 1, "dois": 2, "duas": 2, "três": 3, "quatro": 4, "seis": 6, "1": 1, "2": 2, "3": 3, "4": 4, "6": 6}


SECTION_END = re.compile(r"Habilidades Passivas\b.*$")

# Estágios que o texto não deixa extrair de forma confiável.
STAGE_OVERRIDES = {
    # Fantasma: sem estágios; outros tipos: +1 Ataque e Defesa, −1 Velocidade (no usuário)
    "curse": [{"stat": "atk", "value": 1, "target": "self", "trigger": {"kind": "auto", "min": 0, "max": 0}},
              {"stat": "def", "value": 1, "target": "self", "trigger": {"kind": "auto", "min": 0, "max": 0}},
              {"stat": "spe", "value": -1, "target": "self", "trigger": {"kind": "auto", "min": 0, "max": 0}}],
    # Tabela por ambiente (env); terrenos de batalha entram como ambiente.
    "secret-power": [{"stat": s, "value": -1, "target": "target", "trigger": {"kind": "attackNatural", "min": 15, "max": 0}, "env": e}
                     for s, e in [("acc", "sand"), ("atk", "water"), ("spa", "misty"), ("spe", "psychic"), ("def", "ultra")]],
    # "role um d4. Em um resultado de 3 ou 4, sua Defesa é aumentada em 2 estágios"
    "diamond-storm": [{"stat": "def", "value": 2, "target": "self", "trigger": {"kind": "auto", "min": 0, "max": 0},
                       "roll": {"die": 4, "min": 3, "max": 4}}],
}

# Condições sorteadas por tabela (o alvo rola o dado uma vez).
_TRI = {"kind": "attackNatural", "min": 17, "max": 0}
_SP = {"kind": "attackNatural", "min": 15, "max": 0}
CONDITION_OVERRIDES = {
    "secret-power": [{"status": s, "target": "target", "trigger": _SP, "env": e} for s, e in [
        ("paralyzed", "building,electric"), ("stunned", "cave"), ("frozen", "snow"), ("burned", "volcano"), ("drowsy", "grass,grassy")]],
    "tri-attack": [{"status": "burned", "target": "target", "trigger": _TRI, "roll": {"die": 6, "min": 1, "max": 2}},
                   {"status": "frozen", "target": "target", "trigger": _TRI, "roll": {"die": 6, "min": 3, "max": 4}},
                   {"status": "paralyzed", "target": "target", "trigger": _TRI, "roll": {"die": 6, "min": 5, "max": 6}}],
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


SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+(?=[A-ZÀ-Ý•\"(])|\s*•\s*")
TARGET_WORDS = r"alvo|alvos|criatura|criaturas|aqueles|aquelas|inimig\w*|oponente\w*"
NEGATED = re.compile(r"imune|não (?:pode|fica|é|será|poderá)|nunca|cura(?:do|da|r)?\b|curad|remov|desfaz|termina|acorda|deixa de", re.I)
STAGE_NEGATED = re.compile(r"imune|não (?:pode|é|será|poderá)|nunca", re.I)
# Efeitos que dependem de algo fora do Move (fim do frenesi, quem ataca a proteção, quem entra na armadilha,
# condição do alvo): ficam no botão ("manual").
MANUAL_EFFECTS = {"outrage", "thrash", "petal-dance", "raging-fury", "rage", "alluring-voice", "burning-jealousy",
                  "baneful-bunker", "beak-blast", "burning-bulwark", "king-s-shield", "obstruct", "silk-trap", "spiky-shield",
                  "sticky-web", "toxic-spikes", "flower-shield"}
# Condições citadas no texto que o Move não causa.
DROP_CONDITIONS = {"dream-eater": {"asleep", "drowsy"}, "hail": {"frozen"}}
REACTIVE = re.compile(r"direcionar um ataque|atingir você|agarrá-lo|entrar nessa área", re.I)
STAT_ALT = r"(?:Ataque Especial|Defesa Especial|Ataque|Defesa|Velocidades?|Precisão|Evasão|Margem de Crítico)"


def sentence_trigger(sent):
    """Gatilho de um efeito pela frase: natural no ataque/teste, falha no teste, acerto."""
    m = re.search(r"natura(?:l|is) de (\d+)(?:(?:, | ou | a | e )(\d+))?(?:(?:, | ou | e )(\d+))?(?: ou mais)?([^.]{0,30})", sent)
    if m:
        nums = [int(x) for x in m.groups()[:3] if x]
        tail = m.group(4) or ""
        if "teste" in tail or "resistência" in tail or (max(nums) <= 10 and "acerto" not in tail and "ataque" not in tail):
            return {"kind": "saveNatural", "min": 0, "max": max(nums)}
        return {"kind": "attackNatural", "min": min(nums), "max": 0}
    # "o alvo deve fazer um teste de FOR…, ou ter sua Velocidade reduzida" = falha no teste.
    if re.search(r"\bfalh(?:a|ar|arem|ou|ando)\b|não (?:tiver|tiverem|obtiver) sucesso|\bteste de \w+[^.]*?,?\s+ou\s+(?:ter|ficar|fica|sofrer|ser|terá)\b", sent, re.I):
        return {"kind": "saveFail", "min": 0, "max": 0}
    if re.search(r"\bacert(?:o|ar|e|ou|ado|ada|arem)\b|\batingi(?:r|do|da|dos|das)\b|cada vez que acertar", sent, re.I):
        return {"kind": "hit", "min": 0, "max": 0}
    return None


def default_trigger(target, ctx):
    """Sem gatilho na frase: no alvo, conforme o Move (teste → falha; ataque → acerto); no usuário, ao usar."""
    if target == "target" and ctx.get("save"):
        return {"kind": "saveFail", "min": 0, "max": 0}
    if target == "target" and ctx.get("attack"):
        return {"kind": "hit", "min": 0, "max": 0}
    return {"kind": "auto", "min": 0, "max": 0}


def stage_target(sent, start, end, ctx):
    """Quem recebe a mudança: "do alvo"/"dele" depois do atributo; antes dele, o sujeito mais próximo (alvo ou você)."""
    before = sent[:start]
    after = sent[end:end + 25]
    if re.search(r"^\s*(?:\w+\s+){0,2}(?:do alvo|dos alvos|dele|dela|deles|delas|da criatura|das criaturas|do oponente|do inimigo)\b", after, re.I):
        return "target"
    # Imperativo ou "você" logo antes: o usuário ("aumente sua Velocidade", "você ganha um aumento em sua Evasão").
    if re.search(r"(?:\b(?:aumente|reduza|eleve|diminua)\s+(?:a\s+|o\s+)?(?:sua|seu|suas|seus)|\bseus aliados\b|você\s+(?:\w+\s+){0,5}(?:sua|seu|suas|seus))\s*$", before[-70:], re.I):
        return "self"
    # Gerúndio com possessivo numa frase cujo sujeito é "você": "Você parece menor…, aumentando sua Evasão".
    if re.search(r"\b\w+ndo\s+(?:a\s+|o\s+)?(?:sua|seu|suas|seus)\s*$", before, re.I) and re.match(r"\s*(?:\w+\s+){0,3}você\b", before, re.I):
        return "self"
    tgt = [m.end() for m in re.finditer(rf"\b(?:{TARGET_WORDS}|ele|ela|eles|elas|dele|dela)\b", before, re.I)]
    usr = [m.end() for m in re.finditer(r"\bvocê\b|\busuário\b|\bo exaure\b|\beste (?:Move|ataque)\b", before, re.I)]
    if tgt and (not usr or tgt[-1] > usr[-1]):
        # "Cada vez que acertar este Move em um inimigo, aumente sua…" já tratado acima.
        return "target"
    if usr or re.search(r"\bsua\b|\bseu\b|\bsuas\b|\bseus\b", before[-40:], re.I):
        return "self"
    return "self" if ctx.get("self") and not ctx.get("save") and not ctx.get("attack") else "target"


def condition_target(sent, start):
    before = sent[max(0, start - 50):start]
    if re.search(r"\bvocê\b|usuário|\bo exaure\b", before, re.I) and not re.search(TARGET_WORDS, before, re.I):
        return "self"
    return "target"


def parse_effects(desc, notes, ctx=None):
    """Condições e estágios com gatilho e alvo, frase a frase."""
    ctx = ctx or {}
    text = re.sub(r"\b(Ataque|Defesa) especial\b", r"\1 Especial", desc + " " + (notes or ""))
    eff = {"conditions": [], "stages": [], "crit19": False}
    prev_trigger = None
    found = set()
    for sent in SENTENCE_SPLIT.split(text):
        sent = sent.strip()
        if not sent:
            continue
        trig = sentence_trigger(sent)
        if trig is None and prev_trigger and re.match(r"(?:Além disso|Também|E |Ele também|Ela também|O alvo também)", sent):
            trig = prev_trigger
        prev_trigger = trig or prev_trigger
        # Condições: "fica X", "é X", "torna-se X"… (uma vez cada por Move)
        for pat, key in CONDITIONS:
            for m in re.finditer(r"(?:fica|fique|ficará|ficam|ficar|torna-se|tornar-se|se torna|se tornam|se tornará|estará|deixando-o|deixa-o|ficando|é|são|será|serão)\s+(?:\w+\s+){0,2}?" + pat, sent, re.I):
                if key in found or NEGATED.search(sent[max(0, m.start() - 25):m.end()]):
                    continue
                if key == "poisoned" and "badlyPoisoned" in found:
                    continue
                target = condition_target(sent, m.start())
                found.add(key)
                eff["conditions"].append({"status": key, "target": target, "trigger": trig or default_trigger(target, ctx)})
        # Estágios: atributo(s) + verbo + "N estágio(s)", nas duas ordens.
        # Atributos com maiúscula (não confundir "ataque" com Ataque); verbos em qualquer caixa.
        verb = r"(?i:aument\w*|reduz\w*|diminu\w*|elev\w*|cai\w*|abaix\w*)"
        stat_list = rf"{STAT_ALT}(?:(?:,\s*|\s+e\s+)(?:a\s+|o\s+|sua\s+|seu\s+)?{STAT_ALT})*"
        pats = [
            # verbo antes: "reduz o Ataque do alvo em 1 estágio", "aumente sua Velocidade em 2 estágios"
            rf"({verb}|(?i:um\s+aumento|uma\s+redução|aumento|redução))\s+(?:(?:de|em|no|na|do|da)\s+)?(?:o\s+|a\s+|os\s+|as\s+|sua\s+|seu\s+|suas\s+|seus\s+)?({stat_list})([^.]{{0,40}}?)\s+em\s+(\w+)\s+(?i:estágios?)",
            # atributo antes: "a Defesa do alvo é reduzida em 1 estágio", "sua Velocidade aumenta em 1 estágio"
            rf"({stat_list})((?:\s+(?:dele|dela|deles|delas|do alvo|dos alvos|da criatura))?)\s+(?:também\s+)?(?:(?:é|são|será|serão|fica|ficam)\s+)?({verb})\s+(?:em\s+|ao máximo\s+\()?(\w+)\s+(?i:estágios?)",
        ]
        for i, pt in enumerate(pats):
            for m in re.finditer(pt, sent):
                if i == 0:
                    vb, stats, n = m.group(1), m.group(2), m.group(4)
                    s0, s1 = m.start(2), m.end(2)
                else:
                    stats, vb, n = m.group(1), m.group(3), m.group(4)
                    s0, s1 = m.start(1), m.end(1)
                if STAGE_NEGATED.search(sent[max(0, m.start() - 20):m.start()]):
                    continue
                sign = -1 if re.match(r"reduz|diminu|cai|abaix|uma\s+redução|redução", vb, re.I) else 1
                val = NUM_PT.get(n.lower(), 1) * sign
                target = stage_target(sent, s0, s1, ctx)
                for ptn, key in STAT_PT:
                    if ptn in stats:
                        stats = stats.replace(ptn, "")
                        if any(x["stat"] == key and x["target"] == target for x in eff["stages"]):
                            continue
                        eff["stages"].append({"stat": key, "value": val, "target": target, "trigger": trig or default_trigger(target, ctx)})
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
        "effects": parse_effects(desc, notes, {"attack": attack, "save": save, "self": rng.lower().startswith(("pessoal", "próprio"))}),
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
            eff = mv["effects"]
            eff["conditions"] = [c for c in eff["conditions"] if c["status"] not in DROP_CONDITIONS.get(mv["id"], set())]
            if mv["id"] in MANUAL_EFFECTS or REACTIVE.search(mv["description"]):
                for x in eff["conditions"] + eff["stages"]:
                    if mv["id"] in MANUAL_EFFECTS or x["target"] == "target":
                        x["trigger"] = {"kind": "manual", "min": 0, "max": 0}
            if mv["id"] in STAGE_OVERRIDES:
                mv["effects"]["stages"] = STAGE_OVERRIDES[mv["id"]]
            if mv["id"] in CONDITION_OVERRIDES:
                mv["effects"]["conditions"] = CONDITION_OVERRIDES[mv["id"]]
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
