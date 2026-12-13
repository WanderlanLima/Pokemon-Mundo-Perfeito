"""
Extrai o texto dos PDFs em ordem de leitura correta para páginas em duas colunas.

Usa `pdftotext -bbox-layout` (poppler) e reagrupa as linhas por coluna:
  - linhas que atravessam o meio da página (largura total) ficam na ordem vertical;
  - o resto é lido coluna esquerda inteira, depois coluna direita.

Uso: python3 -I columns.py <pdf> <saida.txt> [--split 297.6]
Saída: texto com marcadores "=== PAGE n ===" no início de cada página.
"""
import html
import re
import subprocess
import sys
import tempfile
import os

LINE_RE = re.compile(r'<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</line>', re.S)
WORD_RE = re.compile(r'<word xMin="([\d.]+)" yMin="[\d.]+" xMax="([\d.]+)" yMax="[\d.]+">(.*?)</word>', re.S)
PAGE_RE = re.compile(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', re.S)


def line_text(inner):
    words = WORD_RE.findall(inner)
    out, last_x = [], None
    for x0, x1, w in words:
        x0, x1 = float(x0), float(x1)
        if last_x is not None and x0 - last_x > 12:
            out.append("  ")  # separa células de tabela
        elif out:
            out.append(" ")
        out.append(html.unescape(w))
        last_x = x1
    return "".join(out)


def page_lines(page_xml, width, split):
    lines = []
    for x0, y0, x1, y1, inner in LINE_RE.findall(page_xml):
        x0, y0, x1, y1 = map(float, (x0, y0, x1, y1))
        text = line_text(inner)
        if text.strip():
            lines.append((x0, y0, x1, y1, text))
    mid = split
    full, left, right = [], [], []
    for ln in lines:
        x0, y0, x1, _, _ = ln
        if x0 < mid - 5 and x1 > mid + 15:
            full.append(ln)
        elif x0 < mid:
            left.append(ln)
        else:
            right.append(ln)
    # Linhas de largura total separam "faixas"; dentro de cada faixa: esquerda e depois direita.
    full.sort(key=lambda l: l[1])
    bands, prev = [], -1
    for f in full + [(0, 10**9, 0, 0, None)]:
        y = f[1]
        band_left = sorted([l for l in left if prev <= l[1] < y], key=lambda l: (round(l[1]), l[0]))
        band_right = sorted([l for l in right if prev <= l[1] < y], key=lambda l: (round(l[1]), l[0]))
        bands.extend(t[4] for t in band_left)
        bands.extend(t[4] for t in band_right)
        if f[4] is not None:
            bands.append(f[4])
        prev = y
    return bands


def main():
    pdf, out = sys.argv[1], sys.argv[2]
    split = float(sys.argv[sys.argv.index("--split") + 1]) if "--split" in sys.argv else None
    with tempfile.TemporaryDirectory() as tmp:
        xml_path = os.path.join(tmp, "bbox.html")
        subprocess.run(["pdftotext", "-bbox-layout", pdf, xml_path], check=True)
        xml = open(xml_path, encoding="utf-8").read()
    with open(out, "w", encoding="utf-8") as fh:
        for n, (w, h, body) in enumerate(PAGE_RE.findall(xml), start=1):
            width = float(w)
            fh.write(f"=== PAGE {n} ===\n")
            for text in page_lines(body, width, split or width / 2):
                fh.write(text + "\n")


if __name__ == "__main__":
    main()
