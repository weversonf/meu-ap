#!/usr/bin/env python3
"""Gera data/imoveis.json a partir de imoveis-export.json (export do Muse).

Decisões:
- Imóveis com status "excluido" ficam FORA do JSON do site.
- O campo "contato" (nome/telefone de anunciante) fica FORA do JSON do site,
  porque o site publicado é acessível por link. O export completo continua
  local (gitignored) e no espaço Meu Ap do Muse.
- Campos de custo total com deslocamento/gasolina ficam fora: o preço em
  destaque é só o aluguel.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "imoveis-export.json")
DST = os.path.join(ROOT, "data", "imoveis.json")

DROP = {
    "contato", "foto_urls", "fotos_status", "fotos_verificadas",
    "gasolina_mensal", "total_com_deslocamento", "total_mensal",
    "total_parcial", "deslocamento_obs", "updated_at",
}


def main():
    with open(SRC, encoding="utf-8") as f:
        export = json.load(f)
    props = []
    for p in export["properties"]:
        if p.get("status") == "excluido":
            continue
        props.append({k: v for k, v in p.items() if k not in DROP})
    out = {
        "gerado_em": export.get("last_sync"),
        "work": export.get("work"),
        "properties": props,
    }
    os.makedirs(os.path.dirname(DST), exist_ok=True)
    with open(DST, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(props)} imóveis -> {DST}")


if __name__ == "__main__":
    main()
