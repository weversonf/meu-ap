#!/usr/bin/env python3
"""Gera data/imoveis.json a partir de imoveis-export.json (export do Muse).

Decisões:
- Imóveis com status "excluido" ficam FORA do JSON do site.
- O campo "contato" (nome/telefone de anunciante) fica FORA do JSON do site,
  porque o site publicado é acessível por link. O export completo continua
  local (gitignored) e no espaço Meu Ap do Muse.
- Campos de custo total com deslocamento/gasolina ficam fora: o preço em
  destaque é só o aluguel.
- Fotos são ESPELHADAS no repo (fotos/<sheet_id>/<n>.txt, WebP em base64):
  a OLX bloqueia hotlink (403 quando o Referer é outro site), então URL
  externa não carrega no navegador do visitante. O download aqui vai SEM
  Referer (a OLX aceita) e a imagem é redimensionada (largura máx. 1200px,
  WebP q80). Base64 porque o push pelo conector do GitHub só aceita UTF-8;
  o app.js busca o .txt e monta o data URI.
  Foto que falhar no download sai da lista (o site mostra o fallback
  "Sem foto do anúncio") e é listada no fim da execução.
"""
import base64
import io
import json
import os
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "imoveis-export.json")
DST = os.path.join(ROOT, "data", "imoveis.json")
FOTOS_DIR = os.path.join(ROOT, "fotos")

DROP = {
    "contato", "foto_urls", "fotos_status", "fotos_verificadas",
    "gasolina_mensal", "total_com_deslocamento", "total_mensal",
    "total_parcial", "deslocamento_obs", "updated_at",
}

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")


def espelhar_foto(url, destino):
    """Baixa (sem Referer) e salva redimensionada em WebP. True se ok."""
    if os.path.exists(destino) and os.path.getsize(destino) > 0:
        return True
    from PIL import Image
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        bruto = r.read()
    img = Image.open(io.BytesIO(bruto)).convert("RGB")
    if img.width > 1200:
        img = img.resize((1200, round(img.height * 1200 / img.width)),
                         Image.LANCZOS)
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=80)
    with open(destino, "w", encoding="ascii") as f:
        f.write(base64.b64encode(buf.getvalue()).decode("ascii"))
    return True


def main():
    with open(SRC, encoding="utf-8") as f:
        export = json.load(f)
    props = []
    ok = 0
    falhas = []
    for p in export["properties"]:
        if p.get("status") == "excluido":
            continue
        item = {k: v for k, v in p.items() if k not in DROP}
        locais = []
        for i, url in enumerate(p.get("fotos") or []):
            rel = f"fotos/{p['sheet_id']}/{i}.txt"
            try:
                espelhar_foto(url, os.path.join(ROOT, rel))
                locais.append(rel)
                ok += 1
            except Exception as e:  # noqa: BLE001 - lista e segue
                falhas.append(f"{p['sheet_id']}[{i}] {url} -> {e}")
        item["fotos"] = locais
        props.append(item)
    out = {
        "gerado_em": export.get("last_sync"),
        "work": export.get("work"),
        "properties": props,
    }
    os.makedirs(os.path.dirname(DST), exist_ok=True)
    with open(DST, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(props)} imóveis -> {DST}")
    print(f"fotos espelhadas: {ok} ok, {len(falhas)} falhas")
    for falha in falhas:
        print("FALHOU:", falha)


if __name__ == "__main__":
    main()
