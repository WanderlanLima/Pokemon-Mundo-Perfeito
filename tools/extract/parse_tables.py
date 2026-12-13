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

PRICE = r"₽\s?[\d\.]+"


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
            eff_label = "Efeito" if "Efeito" in names else ("Descrição" if "Descrição" in names else None)
            if "Item" in names and eff_label:
                xi = next(w[0] for w in ws if w[4] == "Item")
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
                if re.fullmatch(r"\d{1,3}", first_w[4]) and first_w[0] < hdr[0] - 5:
                    rows.append((y, int(first_w[4])))
            elif hdr[2] and any(w[0] >= hdr[2] - 8 and (w[4].startswith("₽") or w[4] in ("N/A", "—")) for w in ws):
                auto_num += 1
                rows.append((y, auto_num))
        # palavras de preço podem estar desalinhadas, vamos atribuí-las por proximidade vertical
        ev_iter = sorted(events)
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
            top = (rows[ri - 1][0] + y) / 2 if ri else y - 14
            bottom = (rows[ri + 1][0] + y) / 2 if ri + 1 < len(rows) else y + 30
            # não atravessa um novo cabeçalho/seção
            for ey, kind, _ in ev_iter:
                if y < ey < bottom:
                    bottom = ey
                if top < ey < y:
                    top = ey + 7
            xi, xe, xp, _ = cols
            name_w, eff_w, price_w = [], [], []
            for w in words:
                cy = (w[1] + w[3]) / 2
                if not (top <= cy < bottom):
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
            pm = re.search(r"(\d[\d\.]*)", price_txt.replace("₽", ""))
            if not name:
                continue
            items.append({
                "id": slugify(name), "num": num, "name": name, "book": book, "page": page,
                "section": section, "category": CATEGORY.get(section, "misc"),
                "effect": re.sub(r"^(Efeito|Descrição)\s+", "", re.sub(r"\s+", " ", txt(eff_w)).strip()),
                "price": int(pm.group(1).replace(".", "")) if pm else 0,
                "priceText": price_txt.strip(),
            })
    return items


def current_header(cols, events, y):
    hdr = [v for ey, k, v in sorted(events) if k == "header" and ey < y - 2]
    return hdr[-1] if hdr else cols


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
    json.dump(items, open(os.path.join(outdir, "items.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"TMs/XP/Metronome ok; {len(items)} itens")


if __name__ == "__main__":
    main()
