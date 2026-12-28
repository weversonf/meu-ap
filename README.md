# Meu Ap — imóveis para alugar

Site próprio do Weverson com os imóveis acompanhados em Fortaleza e Maracanaú
(mapa, filtros, favoritos). Nasceu como espaço dentro do Muse; esta é a
versão fora dele, rodando no GitHub + Vercel, custo zero.

## Stack

HTML/CSS/JS puro + [Leaflet](https://leafletjs.com/) com tiles CARTO light
(grátis, sem chave; fallback OpenStreetMap se os tiles falharem). Sem
build: o que está no repo é o que vai ao ar. Escolhido em vez de
React+Vite pelo menor custo de manutenção — o app é uma tela só com
dados em JSON.

## Dados

- `data/imoveis.json` — imóveis exibidos no site (gerado, não editar à mão).
- `imoveis-export.json` — export completo vindo do Muse. **Não vai pro Git**
  (está no `.gitignore`): contém contato/telefone de anunciantes.
- Para atualizar: substituir `imoveis-export.json` pelo export novo e rodar

  ```bash
  python3 scripts/gerar-dados.py
  ```

  O script exclui do JSON do site os imóveis `excluido` e o campo `contato`
  (o site é acessível por link; telefone de anunciante não fica público).
  Ele também **espelha as fotos** em `fotos/<sheet_id>/<n>.webp`
  (redimensionadas, máx. 1200px): a OLX bloqueia hotlink com 403 quando o
  Referer é outro site, então foto externa não carrega no navegador do
  visitante — por isso o site serve as fotos do próprio repo. Foto que
  falhar no download sai da lista e aparece no relatório do script.
  Depois é só commitar e dar push — a Vercel republica sozinha.

- Favoritos marcados no site ficam no `localStorage` do navegador
  (`meuap:favoritos`), sem conta nem banco.

## Regras de negócio (não quebrar)

- Preço em destaque é **só o aluguel**. Condomínio/IPTU/extras aparecem
  separados no detalhe. Gasolina/deslocamento nunca somados.
- Água+luz inclusas só com texto explícito no anúncio → selo e primeiro na
  lista. Só água inclusa é selo parcial. Não informado nunca vira confirmado.
- Padrão esconde `historico` (e `excluido` nem entra no JSON).
- Pino ★ Cordeiro é o trabalho (Grupo Cordeiro, Passaré).

## Rodar local

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```

(Precisa de servidor por causa do `fetch` do JSON; abrir o arquivo direto
não funciona.)

## Próximos passos

1. **Busca automática alimentando o site** — as rodadas de busca de AP
   (12h/20h) hoje alimentam o espaço no Muse; migrar para gerar um novo
   `imoveis-export.json` + commit neste repo (ou direto no banco, item 2).
2. **Supabase** — trocar `data/imoveis.json` por tabela no Supabase free
   quando favoritos precisarem sincronizar entre aparelhos. O ponto de
   troca é `carregarDados()` em `app.js`; a UI não muda.
3. Login simples se um dia o link for compartilhado e os dados precisarem
   de proteção.
