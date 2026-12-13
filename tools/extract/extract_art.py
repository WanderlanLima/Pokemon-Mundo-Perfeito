"""
Extrai as artes das espécies do Livro dos Pokémon (imagem + máscara de transparência),
recorta as bordas vazias, redimensiona e salva em WebP: assets/pokemon/<id>.webp

Uso: python3 -I extract_art.py <pdf> output/species.json <destino> [tamanho=320] [processos=4]
Páginas cujas artes já existem (e abrem sem erro) são puladas.
"""
import json
import os
import subprocess
import sys
import tempfile
from collections import defaultdict

from PIL import Image


def list_images(pdf, page):
    out = subprocess.run(["pdfimages", "-list", "-f", str(page), "-l", str(page), pdf], capture_output=True, text=True).stdout
    rows = []
    for ln in out.splitlines()[2:]:
        p = ln.split()
        if len(p) < 6:
            continue
        rows.append({"num": int(p[1]), "type": p[2], "w": int(p[3]), "h": int(p[4])})
    return rows


def done_ok(path):
    try:
        with Image.open(path) as im:
            im.verify()
        return True
    except Exception:
        return False


def process_page(args):
    pdf, page, sps, dest, size = args
    if all(done_ok(os.path.join(dest, f"{sp['id']}.webp")) for sp in sps):
        return page, len(sps), None, 0
    rows = list_images(pdf, page)
    arts = []
    for i, r in enumerate(rows):
        if r["type"] == "image" and 300 <= r["w"] < 1900:
            mask = rows[i + 1] if i + 1 < len(rows) and rows[i + 1]["type"] == "smask" else None
            arts.append((r, mask))
    mismatch = (page, len(arts), [s["name"] for s in sps]) if len(arts) != len(sps) else None
    done = 0
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["pdfimages", "-png", "-f", str(page), "-l", str(page), pdf, os.path.join(tmp, "i")], check=True)
        for (img_row, mask_row), sp in zip(arts, sps):
            img = Image.open(os.path.join(tmp, f"i-{img_row['num']:03d}.png")).convert("RGB")
            if mask_row:
                mask = Image.open(os.path.join(tmp, f"i-{mask_row['num']:03d}.png")).convert("L").resize(img.size)
                img.putalpha(mask)
            else:
                img = img.convert("RGBA")
            bbox = img.getbbox()
            if bbox:
                img = img.crop(bbox)
            img.thumbnail((size, size), Image.LANCZOS)
            canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            canvas.paste(img, ((size - img.width) // 2, (size - img.height) // 2))
            out = os.path.join(dest, f"{sp['id']}.webp")
            canvas.save(out + ".tmp", "WEBP", quality=82, method=6)
            os.replace(out + ".tmp", out)
            done += 1
    return page, 0, mismatch, done


def main():
    from multiprocessing import Pool
    pdf, species_path, dest = sys.argv[1:4]
    size = int(sys.argv[4]) if len(sys.argv) > 4 else 320
    jobs = int(sys.argv[5]) if len(sys.argv) > 5 else 4
    os.makedirs(dest, exist_ok=True)
    species = json.load(open(species_path, encoding="utf-8"))
    by_page = defaultdict(list)
    for s in species:
        by_page[s["page"]].append(s)
    tasks = [(pdf, page, sps, dest, size) for page, sps in sorted(by_page.items())]
    done, skipped, mismatch, errors = 0, 0, [], []
    with Pool(jobs) as pool:
        for res in pool.imap_unordered(_safe, tasks):
            if isinstance(res, tuple) and res and res[0] == "error":
                errors.append(res[1:])
                continue
            page, sk, mm, d = res
            skipped += sk
            done += d
            if mm:
                mismatch.append(mm)
    print(f"{done} artes salvas agora; {skipped} já existiam; {len(mismatch)} páginas com contagem diferente; {len(errors)} erros")
    for m in sorted(mismatch)[:80]:
        print("  contagem:", m)
    for e in errors[:40]:
        print("  erro:", e)


def _safe(task):
    try:
        return process_page(task)
    except Exception as exc:  # noqa: BLE001
        return ("error", task[1], repr(exc))


if __name__ == "__main__":
    main()
