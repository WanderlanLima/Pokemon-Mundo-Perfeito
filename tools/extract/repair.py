"""
Corrige nomes de Moves quebrados nas listas das espécies usando a lista de Moves conhecidos.

Casos: célula de tabela com a 1ª linha acima do número do nível ("Quick" | 1 | "Attack, ..."),
hífens perdidos e variações de grafia. Relata o que não conseguiu resolver.

Uso: python3 -I repair.py output/species.json output/moves.json
"""
import json
import re
import sys


def key(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def main():
    sp_path, mv_path = sys.argv[1], sys.argv[2]
    species = json.load(open(sp_path, encoding="utf-8"))
    moves = json.load(open(mv_path, encoding="utf-8"))
    by_key = {key(m["name"]): m["name"] for m in moves}

    def canon(n):
        return by_key.get(key(n))

    unresolved = {}
    for s in species:
        levels = sorted(s["levelMoves"].items(), key=lambda kv: int(kv[0]))
        prev = None
        for lvl, lst in levels:
            fixed = []
            for i, n in enumerate(lst):
                c = canon(n)
                if c:
                    fixed.append(c)
                    continue
                # junta com o último do nível anterior ("Quick" + "Attack")
                if prev and prev[1] and canon(prev[1][-1] + " " + n):
                    joined = canon(prev[1][-1] + " " + n)
                    prev[1].pop()
                    fixed.append(joined)
                    continue
                # junta com o próximo do mesmo nível ("Power Gem Diamond Storm" → separa)
                parts = n.split(" ")
                split_ok = None
                for cut in range(1, len(parts)):
                    a, b = canon(" ".join(parts[:cut])), canon(" ".join(parts[cut:]))
                    if a and b:
                        split_ok = [a, b]
                if split_ok:
                    fixed.extend(split_ok)
                    continue
                unresolved[n] = unresolved.get(n, 0) + 1
                fixed.append(n)
            s["levelMoves"][lvl] = fixed
            prev = (lvl, fixed)
        for field in ("tms", "eggMoves"):
            out = []
            for n in s[field]:
                c = canon(n)
                if c:
                    out.append(c)
                else:
                    unresolved[n] = unresolved.get(n, 0) + 1
            s[field] = out
        s["levelMoves"] = {k: v for k, v in s["levelMoves"].items() if v}
    json.dump(species, open(sp_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"Moves não resolvidos ({len(unresolved)}): {sorted(unresolved.items(), key=lambda x: -x[1])[:30]}")


if __name__ == "__main__":
    main()
