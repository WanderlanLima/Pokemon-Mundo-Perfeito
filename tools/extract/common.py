"""Utilitários compartilhados pelos parsers dos livros."""
import re
import unicodedata

TYPE_PT = {
    "Normal": "normal", "Fogo": "fire", "Água": "water", "Elétrico": "electric", "Grama": "grass",
    "Gelo": "ice", "Lutador": "fighting", "Venenoso": "poison", "Terrestre": "ground", "Terra": "ground",
    "Voador": "flying", "Psíquico": "psychic", "Inseto": "bug", "Pedra": "rock", "Fantasma": "ghost",
    "Dragão": "dragon", "Sombrio": "dark", "Aço": "steel", "Fada": "fairy", "Metálico": "steel",
    "Lutadora": "fighting", "Elétrica": "electric", "Venenosa": "poison", "Voadora": "flying",
    "Psíquica": "psychic", "Sombria": "dark", "Noturno": "dark", "Planta": "grass", "Sem tipo": "",
}

ABILITY_ABBR = {"FOR": "str", "DES": "dex", "CON": "con", "INT": "int", "SAB": "wis", "CAR": "cha", "CHA": "cha"}

SKILL_PT = {
    "Acrobacia": "acr", "Adestrar Animais": "ani", "Arcanismo": "arc", "Atletismo": "ath", "Atuação": "prf",
    "Enganação": "dec", "Furtividade": "ste", "História": "his", "Intimidação": "itm", "Intuição": "ins",
    "Investigação": "inv", "Medicina": "med", "Natureza": "nat", "Percepção": "prc", "Persuasão": "per",
    "Prestidigitação": "slt", "Religião": "rel", "Sobrevivência": "sur",
}

ABILITY_PT = {}  # nomes de habilidades passivas já estão em inglês no livro

MULT_TOKEN = re.compile(r"((x2|x4|½|¼|0)\s*)+")


def is_noise(s):
    return s.startswith("Arte feita por") or re.fullmatch(r"\d{1,3}", s) is not None


def slugify(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = text.replace("♀", "f").replace("♂", "m")
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def join_lines(lines):
    """Junta linhas quebradas, desfazendo hifenização de fim de linha."""
    out = ""
    for ln in lines:
        ln = ln.strip()
        if not ln:
            continue
        if out.endswith("-") and not out.endswith(" -"):
            out = out[:-1] + ln
        elif out:
            out += " " + ln
        else:
            out = ln
    return re.sub(r"\s+", " ", out).strip()


def clean_list(text):
    """Lista separada por vírgulas → nomes limpos (junta palavras quebradas entre linhas)."""
    text = re.sub(r"\s+", " ", text or "")
    items = [t.strip(" .;") for t in text.split(",")]
    return [t for t in items if t and t != "—"]


def parse_sr(text):
    text = (text or "").strip()
    m = re.match(r"(\d+)\s*/\s*(\d+)", text)
    if m:
        return int(m.group(1)) / int(m.group(2))
    m = re.match(r"\d+", text)
    return int(m.group()) if m else 0


def strip_art_credits(lines):
    """Remove 'Arte feita por' e o nome do artista (uma palavra) que aparece em uma das 2 linhas seguintes."""
    out, window = [], 0
    for ln in lines:
        t = ln.strip()
        if t.startswith("Arte feita por"):
            window = 0 if t[len("Arte feita por"):].strip() else 2
            continue
        if window:
            window -= 1
            if t and " " not in t and ":" not in t and not t.endswith((".", ",")) and not re.fullmatch(r"\d{1,3}", t):
                window = 0
                continue
        out.append(ln)
    return out


def join_list_lines(lines):
    """Junta linhas de listas de nomes preservando hífens reais (Double-Edge, U-turn)."""
    out = ""
    for ln in lines:
        ln = ln.strip()
        if not ln:
            continue
        out = out + ln if out.endswith("-") else (out + " " + ln if out else ln)
    return re.sub(r"\s+", " ", out).strip()


def normalize_name(name):
    return re.sub(r"\s+", " ", name.replace("’", "'").replace("‘", "'")).strip()
