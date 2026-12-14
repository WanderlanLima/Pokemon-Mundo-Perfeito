"""
Habilidades Passivas (Livro de Regras + Gen 8 + Gen 9 + Mega) → abilities.json

Uso: python3 -I parse_abilities.py output/abilities.json output/species.json \
        output/regras.txt:23427:24496 output/gen8.txt:3435:end ...
"""
import json
import os
import re
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import join_lines, slugify, strip_art_credits, normalize_name

NAME_RE = re.compile(r"^[A-Z][A-Za-z'’\-]*(?: [A-Z][A-Za-z'’\-]*| of| the| to| as){0,4}$")


# Linhas que não são texto de Habilidade: resto de diagramação no fim do capítulo do livro Mega.
JUNK_LINES = {"Zero, Tera", "Tabela de Consulta Rápida"}
# Títulos de seção que o parser confunde com nomes de Habilidade.
NOT_ABILITIES = {"Habilidades Passivas"}


def main():
    dst, species_path = sys.argv[1], sys.argv[2]
    species = json.load(open(species_path, encoding="utf-8"))
    known = {normalize_name(n) for s in species for n in s["passives"] + s["hidden"]}
    abilities = {}
    for spec in sys.argv[3:]:
        path, start, end = spec.split(":")
        book = os.path.basename(path).split(".")[0]
        lines = open(path, encoding="utf-8").read().splitlines()
        lines = lines[int(start):(None if end == "end" else int(end))]
        lines = [l for l in strip_art_credits(lines) if not l.startswith("=== PAGE") and not re.fullmatch(r"\s*\d{1,3}\s*", l)
                 and l.strip() not in JUNK_LINES]
        cur, buf = None, []

        def flush():
            if cur and buf and cur not in NOT_ABILITIES:
                text = re.sub(r"\s*Observações:\s*$", "", join_lines(buf))
                if slugify(cur) in abilities and len(abilities[slugify(cur)]["description"]) > len(text):
                    return
                abilities[slugify(cur)] = {"id": slugify(cur), "name": cur, "book": book, "description": text}

        for i, ln in enumerate(lines):
            t = normalize_name(ln.strip())
            nxt = lines[i + 1].strip() if i + 1 < len(lines) else ""
            is_name = t in known or (NAME_RE.match(t) and len(t) < 30 and nxt[:1].isupper() and not t.endswith(".")
                                     and (not buf or buf[-1].rstrip().endswith((".", ":", ")"))))
            if is_name and t not in ("Pokémon", "Move", "Moves"):
                flush()
                cur, buf = t, []
            elif cur:
                buf.append(ln)
        flush()
    out = sorted(abilities.values(), key=lambda a: a["name"])
    json.dump(out, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    missing = sorted(k for k in known if slugify(k) not in abilities)
    print(f"{len(out)} habilidades; {len(missing)} citadas nas espécies sem descrição: {missing[:30]}")


if __name__ == "__main__":
    main()
