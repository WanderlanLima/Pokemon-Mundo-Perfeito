"""
Tabelas do Livro de Regras:
  - TMs (Nº, Move, preço)            → tms.json
  - XP por Nível × SR (Apêndice)     → xp.json
  - Tabela do Move Metronome         → metronome.json
  - Itens (Nº / Item / Efeito / Preço) por coordenadas das palavras → items.json

Uso: python3 -I parse_tables.py <layout.txt> <pdf> <outdir> <primeira_pag_itens> <ultima_pag_itens> [pdf:ini:fim:livro ...]
"""
import html
import json
import os
import re
import subprocess
import sys
import tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import slugify, normalize_name

PRICE = r"₽\s?[\d\.,]+"
MAX_LINE_GAP = 14


def parse_tms(text):
    start = text.rfind("Lista de TMs")
    end = text.find("Lista de Moves", start)
    seg = text[start:end if end > 0 else None]
    tms = {}
    for num, name, price in re.findall(r"(\d{3})\s{2,}(.+?)\s{2,}₽\s?([\d\.]+)", seg):
        tms[int(num)] = {"num": int(num), "move": normalize_name(name), "price": int(price.replace(".", ""))}
    return [tms[k] for k in sorted(tms)]


def parse_xp(text):
    start = text.rfind("Experiência Pokémon por Nível e SR")
    seg = text[start:text.find("Lista de Pokémon por Classificação", start)]
    table, cols = {}, []
    for ln in seg.splitlines():
        if ln.strip().startswith("Nível // SR"):
            cols = ln.split("SR", 1)[1].split()
            continue
        m = re.match(r"\s*(\d{1,2})\s{2,}(.+)$", ln)
        if m and cols:
            vals = m.group(2).split()
            for c, v in zip(cols, vals):
                if v not in ("—", "-"):
                    table.setdefault(c, {})[m.group(1)] = int(v.replace(",", "").replace(".", ""))
    return table


def parse_metronome(text):
    start = text.rfind("Tabela para o Move Metronome")
    seg = text[start:text.find("Moves que Ignoram", start) if text.find("Moves que Ignoram", start) > 0 else start + 40000]
    out = {}
    for num, name in re.findall(r"(\d{1,3})\.\s+([A-Z][\w'’\- ]+?)(?=\s{2,}|\s*$)", seg, re.M):
        out.setdefault(int(num), normalize_name(name))
    return [{"roll": k, "move": out[k]} for k in sorted(out)]


# ---------------------------------------------------------------- itens por coordenadas

WORD_RE = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>')
PAGE_RE = re.compile(r'<page width="[\d.]+" height="[\d.]+">(.*?)</page>', re.S)

SECTIONS = ["Pacotes para Treinador", "Itens para Treinador", "Vestimentas para Treinador",
            "Restauradores e Medicamentos Básicos", "Pokébolas", "Itens-X", "Tesouros e itens destinados à venda",
            "Fósseis", "Itens Evolutivos", "Berries", "Itens Seguráveis não consumíveis", "Itens Seguráveis consumíveis",
            "Itens Seguráveis Específicos", "Itens Seguráveis", "Itens-Chave", "Consumíveis Específicos", "Vitaminas",
            "Hortelãs de Natureza", "Diversos", "Ferramentas de Pesca", "Iscas", "Novos Itens", "Itens"]

CATEGORY = {
    "Pacotes para Treinador": "pack", "Itens para Treinador": "equipment", "Vestimentas para Treinador": "clothing",
    "Restauradores e Medicamentos Básicos": "medicine", "Pokébolas": "pokeball", "Itens-X": "xItem",
    "Tesouros e itens destinados à venda": "treasure", "Fósseis": "fossil", "Itens Evolutivos": "evolution",
    "Berries": "berry", "Itens Seguráveis não consumíveis": "held", "Itens Seguráveis consumíveis": "held",
    "Itens Seguráveis Específicos": "held", "Itens Seguráveis": "held", "Itens-Chave": "key",
    "Consumíveis Específicos": "consumable", "Vitaminas": "vitamin", "Hortelãs de Natureza": "mint",
    "Diversos": "misc", "Ferramentas de Pesca": "fishing", "Iscas": "fishing", "Novos Itens": "misc", "Itens": "misc",
}


def page_words(pdf, first, last):
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "b.html")
        subprocess.run(["pdftotext", "-bbox", "-f", str(first), "-l", str(last), pdf, out], check=True)
        xml = open(out, encoding="utf-8").read()
    pages = []
    for body in PAGE_RE.findall(xml):
        words = [(float(a), float(b), float(c), float(d), html.unescape(w)) for a, b, c, d, w in WORD_RE.findall(body)]
        pages.append(words)
    return pages


def group_lines(words, tol=3):
    lines = []
    for w in sorted(words, key=lambda w: (w[1], w[0])):
        if lines and abs(lines[-1][0] - w[1]) <= tol:
            lines[-1][1].append(w)
        else:
            lines.append([w[1], [w]])
    return [(y, sorted(ws, key=lambda w: w[0])) for y, ws in lines]


def extract_items(pdf, first, last, book):
    items, section, cols = [], None, None
    for pi, words in enumerate(page_words(pdf, first, last)):
        page = first + pi
        lines = group_lines(words)
        # títulos de seção e cabeçalhos de tabela (com as posições x das colunas)
        events = []
        for y, ws in lines:
            big = [w for w in ws if w[3] - w[1] >= 12]
            text = " ".join(w[4] for w in big).strip()
            for s in sorted(SECTIONS, key=len, reverse=True):
                if text == s or text.startswith(s + " "):
                    events.append((y, "section", s))
                    break
            names = [w[4] for w in ws]
            eff_label = next((l for l in ("Efeito", "Descrição", "Pokémon") if l in names), None)
            name_label = next((l for l in ("Item", "Erva") if l in names), None)
            if name_label and eff_label and ws[0][4] in ("Nº", "N°", "No", name_label):
                xi = next(w[0] for w in ws if w[4] == name_label)
                xe = next(w[0] for w in ws if w[4] == eff_label)
                xp = next((w[0] for w in ws if w[4] == "Preço"), None)
                has_num = any(w[4] in ("Nº", "N°", "No") for w in ws)
                events.append((y, "header", (xi, xe, xp, has_num)))
        # linhas numeradas (Nº) na coluna mais à esquerda
        rows = []
        auto_num = 0
        for y, ws in lines:
            hdr = current_header(cols, events, y)
            if not hdr:
                continue
            first_w = ws[0]
            if hdr[3]:
                if len(ws) == 1 and y > 790:
                    continue  # número da página
                if re.fullmatch(r"\d{1,3}", first_w[4]) and first_w[0] < hdr[0] - 5:
                    rows.append((y, int(first_w[4])))
                elif first_w[4] in ("—", "–") and first_w[0] < hdr[0] - 5:  # linha sem número (acessórios)
                    rows.append((y, rows[-1][1] if rows else 0))
            elif hdr[2] and any(w[0] >= hdr[2] - 8 and (w[4].startswith("₽") or w[4] in ("N/A", "—")) for w in ws):
                auto_num += 1
                rows.append((y, auto_num))
        # palavras de preço podem estar desalinhadas, vamos atribuí-las por proximidade vertical
        ev_iter = sorted(events)
        prev_below = 0
        for ri, (y, num) in enumerate(rows):
            # atualiza seção/cabeçalho vigente
            for ey, kind, val in ev_iter:
                if ey <= y:
                    if kind == "section":
                        section = val
                    else:
                        cols = val
            if not cols:
                continue
            xi, xe, xp, _ = cols
            # Limites da célula: o texto de uma célula longa fica centralizado verticalmente na
            # linha do número/preço, com o mesmo número de linhas acima e abaixo. As linhas entre
            # duas linhas numeradas são divididas assim, em cadeia; a 1ª da tabela usa as linhas
            # contíguas logo acima dela.
            lo = rows[ri - 1][0] if ri else y - 80
            hi = rows[ri + 1][0] if ri + 1 < len(rows) else y + 80
            fresh = ri == 0
            for ey, kind, _ in ev_iter:  # não atravessa cabeçalho/seção
                if y < ey < hi:
                    hi = ey
                if lo < ey < y:
                    lo, fresh = ey, True

            def is_cell_line(lws):
                cells = [w for w in lws if w[0] >= xi - 5 and not re.fullmatch(PRICE, w[4]) and w[4] != "₽"
                         and not (xp and w[0] >= xp - 8)]
                return bool(cells)

            tl = sorted(ly for ly, lws in lines if lo < ly < hi and abs(ly - y) > 2 and is_cell_line(lws))
            above = [ly for ly in tl if ly < y]
            below = [ly for ly in tl if ly > y]
            if fresh:
                n_above, last = 0, y
                for ly in reversed(above):
                    if last - ly > MAX_LINE_GAP:
                        break
                    n_above, last = n_above + 1, ly
            else:
                n_above = max(0, len(above) - prev_below)
            used_above = above[len(above) - n_above:] if n_above else []
            n_below, last = 0, y
            for ly in below[:n_above]:
                if ly - last > MAX_LINE_GAP:
                    break
                n_below, last = n_below + 1, ly
            prev_below = n_below
            top = (used_above[0] if used_above else y) - 1
            bottom = (below[n_below - 1] if n_below else y) + 1
            name_w, eff_w, price_w = [], [], []
            for w in words:
                if not (top <= w[1] <= bottom):
                    continue
                if w[0] < xi - 5:
                    continue
                if re.fullmatch(PRICE, w[4]) or (w[4] == "₽") or (xp and w[0] >= xp - 8):
                    price_w.append(w)
                elif w[0] < xe - 5:
                    name_w.append(w)
                else:
                    eff_w.append(w)
            txt = lambda ws: " ".join(w[4] for w in sorted(ws, key=lambda w: (round(w[1] / 4), w[0])))
            name = re.sub(r"^(Nº\s+)?Item\s+", "", normalize_name(txt(name_w)))
            price_txt = txt(price_w)
            pm = re.search(r"(\d[\d\.,]*)", price_txt.replace("₽", ""))
            if not name:
                continue
            items.append({
                "id": slugify(name), "num": num, "name": name, "book": book, "page": page,
                "section": section, "category": CATEGORY.get(section, "misc"),
                "effect": re.sub(r"\s+", " ", txt(eff_w)).strip(),
                "price": int(re.sub(r"[.,]", "", pm.group(1))) if pm else 0,
                "priceText": price_txt.strip(),
            })
    return items


def current_header(cols, events, y):
    hdr = [v for ey, k, v in sorted(events) if k == "header" and ey < y - 2]
    return hdr[-1] if hdr else cols


GEM_TYPES = ["Fire", "Water", "Grass", "Electric", "Ice", "Fighting", "Poison", "Ground", "Flying", "Psychic",
             "Bug", "Rock", "Ghost", "Dragon", "Dark", "Steel", "Normal", "Fairy"]
GEM_EFFECT = ("Ao usar um Move danoso do mesmo tipo da gema, você pode consumi-la com uma ação livre para rolar "
              "os dados de dano duas vezes e escolher o maior resultado. Caso o tipo do Move seja alterado por algum "
              "efeito, como Pixilate ou Normalize, o tipo considerado será sempre o resultado após a modificação.")


def fix_items(items):
    """Correções de tabelas que a leitura por coordenadas não resolve: as 18 Gems dividem
    uma única célula de efeito e preço (₽200)."""
    gems = {x["name"]: x for x in items if x["section"] == "Itens Seguráveis consumíveis" and x["name"].endswith(" Gem")}
    if gems:
        tpl = next(iter(gems.values()))
        at = items.index(tpl)
        items = [x for x in items if x["name"] not in gems]
        for i, t in enumerate(GEM_TYPES):
            g = dict(tpl, id=slugify(f"{t} Gem"), num=15 + i, name=f"{t} Gem", effect=GEM_EFFECT, price=200, priceText="₽200")
            items.insert(at + i, g)
    # Varas de pesca: estão em "Diversos"; as regras de cada uma ficam na página de Pescaria.
    for x in items:
        rule = ROD_RULES.get(x["name"])
        if rule and x["section"] == "Diversos":
            x["category"] = "fishing"
            if rule not in x["effect"]:
                x["effect"] = f'{x["effect"]} {rule}'.strip()
    return items


ROD_RULES = {
    "Old Rod": "Aguenta Pokémon de SR até 5. Reduz a CD de captura do Pokémon pescado em 5.",
    "Good Rod": "Aguenta Pokémon de SR até 10 e dá +1 nos testes de Força para puxar. Reduz a CD de captura do Pokémon pescado em 10.",
    "Super Rod": "Aguenta qualquer Pokémon e dá +2 nos testes de Força para puxar. Reduz a CD de captura do Pokémon pescado em 15.",
}


def main():
    layout, pdf, outdir, first, last = sys.argv[1:6]
    text = open(layout, encoding="utf-8").read()
    json.dump(parse_tms(text), open(os.path.join(outdir, "tms.json"), "w"), ensure_ascii=False, indent=1)
    json.dump(parse_xp(text), open(os.path.join(outdir, "xp.json"), "w"), ensure_ascii=False, indent=1)
    json.dump(parse_metronome(text), open(os.path.join(outdir, "metronome.json"), "w"), ensure_ascii=False, indent=1)
    items = extract_items(pdf, int(first), int(last), "regras")
    for extra in sys.argv[6:]:
        p, a, b, book = extra.rsplit(":", 3)
        items += extract_items(p, int(a), int(b), book)
    items = fix_items(items)
    json.dump(items, open(os.path.join(outdir, "items.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"TMs/XP/Metronome ok; {len(items)} itens")


if __name__ == "__main__":
    main()
