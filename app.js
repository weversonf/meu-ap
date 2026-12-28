"use strict";
/* Meu Ap — site próprio (fora do Muse).
   Fonte de dados: data/imoveis.json (gerado por scripts/gerar-dados.py).
   Para trocar a fonte depois (Supabase/API), basta carregarDados()
   devolver o mesmo formato { work, properties }. */

const STATUS_LABEL = {
  ativo: "Ativo",
  em_analise: "Em análise",
  verificar: "Verificar",
  acima_orcamento: "Acima do orçamento",
  historico: "Histórico",
};
const CIDADE_LABEL = { fortaleza: "Fortaleza", maracanau: "Maracanaú" };

const estado = {
  dados: null,
  cidade: "todas",
  status: "visiveis", // visiveis = tudo menos historico (excluido nem vem no JSON)
  busca: "",
  view: "home",
  selecionadoId: null,
  detalheId: null,
  fotoIdx: 0,
  favoritos: new Set(),
};

const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
const brl = (v) =>
  v == null ? null : "R$ " + Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 });

/* Fotos espelhadas no repo como WebP em base64 (fotos/<id>/<n>.txt):
   a OLX bloqueia hotlink (403), então o site serve as próprias cópias.
   O <img> nasce com data-foto; aqui buscamos o .txt e montamos o data URI.
   Falha de busca/decode cai no fallback "Sem foto do anúncio". */
const cacheFotos = new Map();
function carregarFoto(img) {
  const caminho = img.dataset.foto;
  if (!caminho || img.dataset.carregando) return;
  img.dataset.carregando = "1";
  const falhar = () => {
    const div = document.createElement("div");
    div.className = img.dataset.fallback || "sem-foto";
    div.textContent = "Sem foto do anúncio";
    img.replaceWith(div);
  };
  const aplicar = (b64) => {
    img.onerror = falhar;
    img.src = "data:image/webp;base64," + b64;
  };
  if (cacheFotos.has(caminho)) { aplicar(cacheFotos.get(caminho)); return; }
  fetch(caminho)
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
    .then((b64) => { cacheFotos.set(caminho, b64.trim()); aplicar(b64.trim()); })
    .catch(falhar);
}
const observadorFotos = new IntersectionObserver((entradas) => {
  for (const e of entradas) {
    if (e.isIntersecting) {
      observadorFotos.unobserve(e.target);
      carregarFoto(e.target);
    }
  }
}, { rootMargin: "300px" });
new MutationObserver((mutacoes) => {
  for (const m of mutacoes)
    for (const no of m.addedNodes)
      if (no.nodeType === 1) {
        if (no.matches?.("img[data-foto]")) observadorFotos.observe(no);
        no.querySelectorAll?.("img[data-foto]")
          .forEach((img) => observadorFotos.observe(img));
      }
}).observe(document.documentElement, { childList: true, subtree: true });

/* Água+luz: só confirma com texto explícito. Parcial = só água.
   "não inclusas" / "por fora" / "individuais" nunca vira selo. */
function aguaLuz(p) {
  const t = [p.condicoes, p.observacoes, p.caracteristicas]
    .filter(Boolean).join(" | ").toLowerCase();
  if (/n[ãa]o inclus|por fora|individuais/.test(t) &&
      !/[áa]gua\s*(e|\+|\/)\s*(luz|energia)[^.]{0,30}inclus/.test(t.replace(/n[ãa]o inclus\w*/g, ""))) {
    // texto nega inclusão; só volta a valer se outra frase afirmar (tratado abaixo)
    if (!/s[óo] [áa]gua inclus/.test(t)) return null;
  }
  if (/[áa]gua\s*(e|\+|\/)\s*(luz|energia)[^.]{0,40}inclus/.test(t) ||
      /[áa]gua\+luz[^.]{0,40}inclus/.test(t)) return "completa";
  if (/[áa]gua[^.]{0,30}inclus/.test(t)) return "parcial";
  return null;
}

function distanciaTrabalhoKm(p) {
  const w = estado.dados?.work;
  if (!w || p.lat == null || p.lng == null) return null;
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(p.lat - w.lat), dLng = rad(p.lng - w.lng);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(w.lat)) * Math.cos(rad(p.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function filtrados() {
  let lista = estado.dados.properties.slice();
  if (estado.cidade !== "todas") lista = lista.filter((p) => p.cidade === estado.cidade);
  if (estado.status === "visiveis") lista = lista.filter((p) => p.status !== "historico");
  else lista = lista.filter((p) => p.status === estado.status);
  if (estado.busca) {
    const q = estado.busca.toLowerCase();
    lista = lista.filter((p) =>
      [p.bairro, p.endereco, p.caracteristicas].filter(Boolean)
        .join(" ").toLowerCase().includes(q));
  }
  const peso = (p) => (aguaLuz(p) === "completa" ? 0 : aguaLuz(p) === "parcial" ? 1 : 2);
  lista.sort((a, b) =>
    peso(a) - peso(b) ||
    (a.aluguel ?? Infinity) - (b.aluguel ?? Infinity));
  return lista;
}

function selosHtml(p) {
  const al = aguaLuz(p);
  const selos = [];
  if (al === "completa") selos.push('<span class="selo">💧 Água + luz inclusas</span>');
  else if (al === "parcial") selos.push('<span class="selo parcial">💧 Só água inclusa</span>');
  if (p.has_moto) selos.push('<span class="selo">🏍 Vaga p/ moto</span>');
  selos.push(`<span class="selo status">${esc(STATUS_LABEL[p.status] || p.status)}</span>`);
  return `<div class="selos">${selos.join("")}</div>`;
}

function metaHtml(p) {
  const partes = [];
  if (p.quartos) partes.push(`${p.quartos} quarto${p.quartos > 1 ? "s" : ""}`);
  if (p.suites) partes.push(`${p.suites} suíte${p.suites > 1 ? "s" : ""}`);
  const dist = distanciaTrabalhoKm(p);
  if (dist != null) partes.push(`≈${dist.toFixed(1).replace(".", ",")} km do trabalho`);
  return partes.join(" · ");
}

function fotoHtml(p, classe) {
  const foto = (p.fotos || [])[0];
  if (!foto) return `<div class="sem-foto">Sem foto do anúncio</div>`;
  return `<img class="${classe}" data-foto="${esc(foto)}" data-fallback="sem-foto" alt="Foto do imóvel em ${esc(p.bairro)}">`;
}

function cardHtml(p) {
  const salvo = estado.favoritos.has(p.sheet_id);
  return `<article class="card" data-id="${esc(p.sheet_id)}" tabindex="0">
    <button class="coracao ${salvo ? "salvo" : ""}" data-fav="${esc(p.sheet_id)}"
      aria-label="${salvo ? "Remover dos salvos" : "Salvar imóvel"}">${salvo ? "♥" : "♡"}</button>
    ${fotoHtml(p, "foto")}
    <div class="card-corpo">
      <h3>${esc(p.bairro)} · ${esc(CIDADE_LABEL[p.cidade] || p.cidade)}</h3>
      <p class="endereco">${esc(p.endereco || "Endereço não informado")}</p>
      <p class="meta">${esc(metaHtml(p))}</p>
      <div class="preco-linha">
        <span class="preco">${esc(brl(p.aluguel) || "Preço a confirmar")}</span>
        ${p.aluguel != null ? '<span class="preco-sufixo">/mês · só o aluguel</span>' : ""}
      </div>
      ${selosHtml(p)}
    </div>
  </article>`;
}

function renderListas(opcoes = {}) {
  const lista = filtrados();
  $("#lista").innerHTML = lista.map(cardHtml).join("");
  $("#lista-vazia").hidden = lista.length > 0;
  const salvos = estado.dados.properties.filter((p) => estado.favoritos.has(p.sheet_id));
  $("#lista-salvos").innerHTML = salvos.map(cardHtml).join("");
  $("#salvos-vazio").hidden = salvos.length > 0;
  const total = estado.dados.properties.filter((p) => p.status !== "historico").length;
  $("#resumo").textContent =
    `${lista.length} de ${total} imóveis em aberto · Fortaleza e Maracanaú`;
  // seleção precisa existir na lista atual; senão cai pro primeiro card
  if (!lista.some((p) => p.sheet_id === estado.selecionadoId))
    estado.selecionadoId = lista.length ? lista[0].sheet_id : null;
  renderCarrossel(lista, opcoes);
  renderPinos(lista);
  if (opcoes.reenquadrar && estado.view === "mapa") enquadrarMapa(lista);
}

/* ---------- mapa + carrossel ---------- */
let mapa = null, camadaPinos = null;
const marcadores = new Map(); // sheet_id -> L.marker
let observadorCarrossel = null;
let suprimirObserverAte = 0; // evita o observer brigar com rolagem programática
let arrastouCarrossel = false;
function initMapa() {
  if (mapa) return;
  mapa = L.map("mapa", { zoomControl: false, attributionControl: false })
    .setView([-3.81, -38.55], 12);
  L.control.zoom({ position: "topright" }).addTo(mapa);
  // atribuição no topo: embaixo ficaria atrás do carrossel
  L.control.attribution({ position: "topright", prefix: false }).addTo(mapa);
  // CARTO light: gratuito sem chave, combina com o visual claro e carrega
  // rápido; se os tiles falharem em sequência, cai pro OSM padrão.
  const tiles = L.tileLayer(
    "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 19,
      subdomains: "abcd",
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
        '&copy; <a href="https://carto.com/attributions">CARTO</a>',
    }).addTo(mapa);
  let errosTile = 0;
  tiles.on("tileerror", () => {
    if (++errosTile === 6) {
      mapa.removeLayer(tiles);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(mapa);
    }
  });
  window.addEventListener("resize", () => {
    if (estado.view === "mapa") mapa.invalidateSize();
  });
  camadaPinos = L.layerGroup().addTo(mapa);
  const w = estado.dados.work;
  if (w) {
    L.marker([w.lat, w.lng], {
      icon: L.divIcon({ className: "", html: '<div class="pino trabalho">★ Cordeiro</div>', iconSize: [0, 0] }),
      zIndexOffset: 1000,
    }).addTo(mapa).bindTooltip(esc(w.label));
  }
}

function renderPinos(lista) {
  const semLocal = lista.filter((p) => p.lat == null || p.lng == null).length;
  const aviso = $("#mapa-aviso");
  aviso.hidden = semLocal === 0;
  if (semLocal > 0)
    aviso.textContent = `${semLocal} sem localização — nos cards e na lista.`;
  if (!mapa) return;
  camadaPinos.clearLayers();
  marcadores.clear();
  for (const p of lista) {
    if (p.lat == null || p.lng == null) continue;
    const classes = ["pino"];
    if (aguaLuz(p) === "completa") classes.push("agua-luz");
    if (p.sheet_id === estado.selecionadoId) classes.push("selecionado");
    const rotulo = p.aluguel != null ? brl(p.aluguel) : "Consultar";
    const marcador = L.marker([p.lat, p.lng], {
      icon: L.divIcon({
        className: "",
        html: `<div class="${classes.join(" ")}" data-id="${esc(p.sheet_id)}">${esc(rotulo)}</div>`,
        iconSize: [0, 0],
      }),
      zIndexOffset: p.sheet_id === estado.selecionadoId ? 900 : 0,
    }).addTo(camadaPinos).on("click", () => {
      selecionar(p.sheet_id);
      rolarCarrosselAte(p.sheet_id);
    });
    marcadores.set(p.sheet_id, marcador);
  }
}

function alturaCarrossel() {
  const el = $("#carrossel");
  return el ? el.offsetHeight : 140;
}

/* Enquadra os pinos visíveis respeitando o carrossel embaixo. */
function enquadrarMapa(lista = filtrados()) {
  if (!mapa) return;
  const pontos = lista.filter((p) => p.lat != null && p.lng != null)
    .map((p) => [p.lat, p.lng]);
  if (estado.dados.work) pontos.push([estado.dados.work.lat, estado.dados.work.lng]);
  if (!pontos.length) return;
  mapa.fitBounds(pontos, {
    paddingTopLeft: [28, 28],
    paddingBottomRight: [28, alturaCarrossel() + 24],
    maxZoom: 15,
  });
}

/* Destaca card + pino do imóvel; opcionalmente centraliza o mapa nele
   (deslocando o centro pra cima, pra não ficar atrás do carrossel). */
function selecionar(id, opcoes = {}) {
  estado.selecionadoId = id;
  document.querySelectorAll(".card-carrossel").forEach((c) =>
    c.classList.toggle("selecionado", c.dataset.id === id));
  for (const [sheetId, marcador] of marcadores) {
    const el = marcador.getElement()?.querySelector(".pino");
    if (el) el.classList.toggle("selecionado", sheetId === id);
    marcador.setZIndexOffset(sheetId === id ? 900 : 0);
  }
  if (opcoes.moverMapa && mapa) {
    const p = estado.dados.properties.find((x) => x.sheet_id === id);
    if (p && p.lat != null && p.lng != null) {
      const ponto = mapa.project([p.lat, p.lng], mapa.getZoom());
      ponto.y += alturaCarrossel() / 2;
      mapa.panTo(mapa.unproject(ponto, mapa.getZoom()), { animate: true });
    }
  }
}

function cardCarrosselHtml(p) {
  const salvo = estado.favoritos.has(p.sheet_id);
  const foto = (p.fotos || [])[0];
  return `<article class="card-carrossel ${p.sheet_id === estado.selecionadoId ? "selecionado" : ""}"
      data-id="${esc(p.sheet_id)}" tabindex="0">
    <button class="coracao ${salvo ? "salvo" : ""}" data-fav="${esc(p.sheet_id)}"
      aria-label="${salvo ? "Remover dos salvos" : "Salvar imóvel"}">${salvo ? "♥" : "♡"}</button>
    ${foto
      ? `<img class="foto-mini" data-foto="${esc(foto)}" data-fallback="sem-foto-mini" alt="" draggable="false">`
      : '<div class="sem-foto-mini">Sem foto do anúncio</div>'}
    <div class="card-carrossel-corpo">
      <h3>${esc(p.bairro)} · ${esc(CIDADE_LABEL[p.cidade] || p.cidade)}</h3>
      <p>${esc(metaHtml(p) || p.endereco || "")}</p>
      <p class="preco">${esc(brl(p.aluguel) || "Preço a confirmar")}${p.aluguel != null ? " <small>/mês</small>" : ""}</p>
      ${selosHtml(p)}
    </div>
  </article>`;
}

function renderCarrossel(lista, opcoes = {}) {
  const carrossel = $("#carrossel");
  const rolagemAnterior = carrossel.scrollLeft;
  suprimirObserverAte = Date.now() + 700;
  carrossel.innerHTML = lista.length
    ? lista.map(cardCarrosselHtml).join("")
    : '<p class="vazio" style="flex:1">Nenhum imóvel com esses filtros.</p>';
  if (opcoes.manterRolagem) carrossel.scrollLeft = rolagemAnterior;
  else if (estado.selecionadoId) rolarCarrosselAte(estado.selecionadoId, false);
  // deslizar o carrossel destaca o pino e centraliza o mapa
  if (observadorCarrossel) observadorCarrossel.disconnect();
  observadorCarrossel = new IntersectionObserver((entradas) => {
    if (Date.now() < suprimirObserverAte || estado.view !== "mapa") return;
    const visivel = entradas
      .filter((e) => e.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (visivel && visivel.target.dataset.id !== estado.selecionadoId)
      selecionar(visivel.target.dataset.id, { moverMapa: true });
  }, { root: carrossel, threshold: [0.6] });
  carrossel.querySelectorAll(".card-carrossel").forEach((c) =>
    observadorCarrossel.observe(c));
}

function rolarCarrosselAte(id, suave = true) {
  const carrossel = $("#carrossel");
  const card = carrossel.querySelector(`.card-carrossel[data-id="${CSS.escape(id)}"]`);
  if (!card) return;
  suprimirObserverAte = Date.now() + 900;
  const destino = card.offsetLeft - (carrossel.clientWidth - card.clientWidth) / 2;
  carrossel.scrollTo({ left: Math.max(0, destino), behavior: suave ? "smooth" : "auto" });
}

/* ---------- detalhe ---------- */
function custoLinha(rotulo, valor) {
  return `<tr><td>${rotulo}</td><td>${valor == null
    ? '<span class="nao-informado">não informado</span>'
    : valor === 0 ? "isento / R$ 0" : esc(brl(valor))}</td></tr>`;
}

function abrirDetalhe(id) {
  const lista = filtrados();
  const p = estado.dados.properties.find((x) => x.sheet_id === id) ||
            lista.find((x) => x.sheet_id === id);
  if (!p) return;
  estado.detalheId = id;
  estado.fotoIdx = 0;
  renderDetalhe(p);
  $("#detalhe").hidden = false;
  document.body.style.overflow = "hidden";
}

function fecharDetalhe() {
  $("#detalhe").hidden = true;
  estado.detalheId = null;
  document.body.style.overflow = "";
}

function vizinhoDetalhe(delta) {
  const lista = filtrados();
  const idx = lista.findIndex((p) => p.sheet_id === estado.detalheId);
  if (idx < 0 || lista.length < 2) return;
  const prox = lista[(idx + delta + lista.length) % lista.length];
  estado.detalheId = prox.sheet_id;
  estado.fotoIdx = 0;
  renderDetalhe(prox);
  $("#detalhe").scrollTop = 0;
}

function renderDetalhe(p) {
  const fotos = p.fotos || [];
  const salvo = estado.favoritos.has(p.sheet_id);
  const fotoAtual = fotos[estado.fotoIdx];
  const dist = distanciaTrabalhoKm(p);
  const grade = [
    p.quartos ? [p.quartos, "quartos"] : null,
    p.suites ? [p.suites, "suítes"] : null,
    p.varanda ? [p.varanda, "varanda"] : null,
    p.garagem_moto ? ["Sim", "vaga p/ moto"] : null,
    dist != null ? [`≈${dist.toFixed(1).replace(".", ",")} km`, "do trabalho"] : null,
  ].filter(Boolean);

  $("#detalhe").innerHTML = `
    <div class="detalhe-foto-wrap" id="detalhe-foto-wrap">
      ${fotoAtual
        ? `<img class="detalhe-foto" data-foto="${esc(fotoAtual)}" data-fallback="detalhe-sem-foto" alt="Foto do imóvel em ${esc(p.bairro)}">`
        : '<div class="detalhe-sem-foto">Sem foto do anúncio</div>'}
      <button class="detalhe-btn detalhe-voltar" id="detalhe-voltar" aria-label="Voltar">←</button>
      <button class="detalhe-btn detalhe-coracao ${salvo ? "salvo" : ""}" data-fav="${esc(p.sheet_id)}"
        aria-label="${salvo ? "Remover dos salvos" : "Salvar imóvel"}">${salvo ? "♥" : "♡"}</button>
      ${fotos.length > 1 ? `
        <button class="foto-nav foto-anterior" id="foto-anterior" aria-label="Foto anterior">‹</button>
        <button class="foto-nav foto-proxima" id="foto-proxima" aria-label="Próxima foto">›</button>
        <span class="foto-contador">${estado.fotoIdx + 1} / ${fotos.length}</span>` : ""}
    </div>
    <div class="detalhe-card" id="detalhe-card">
      <h2>${esc(p.bairro)} · ${esc(CIDADE_LABEL[p.cidade] || p.cidade)}</h2>
      <p class="endereco">${esc(p.endereco || "Endereço não informado")}</p>
      ${selosHtml(p)}
      <div class="detalhe-preco">${esc(brl(p.aluguel) || "Preço a confirmar")}
        ${p.aluguel != null ? "<small>/mês · só o aluguel</small>" : ""}</div>
      ${grade.length ? `<div class="grade">${grade.map(([v, r]) =>
        `<div><b>${esc(v)}</b><span>${esc(r)}</span></div>`).join("")}</div>` : ""}
      <h4>Custos mensais</h4>
      <table class="custos">
        ${custoLinha("Aluguel", p.aluguel)}
        ${custoLinha("Condomínio", p.condominio)}
        ${custoLinha("IPTU", p.iptu)}
        ${custoLinha("Extras", p.extras_mensais)}
        ${p.caucao != null ? custoLinha("Caução (única vez)", p.caucao) : ""}
      </table>
      ${p.caracteristicas ? `<h4>Características</h4><p class="texto">${esc(p.caracteristicas)}</p>` : ""}
      ${p.condicoes ? `<h4>Condições</h4><p class="texto">${esc(p.condicoes)}</p>` : ""}
      ${p.observacoes ? `<h4>Observações</h4><p class="texto">${esc(p.observacoes)}</p>` : ""}
      ${p.historico_precos ? `<h4>Histórico de preço</h4><p class="texto">${esc(p.historico_precos)}</p>` : ""}
      ${p.link ? `<a class="botao-acao" href="${esc(p.link)}" target="_blank" rel="noopener">Abrir anúncio original</a>` : ""}
      <div class="detalhe-nav">
        <button id="detalhe-anterior">‹ Imóvel anterior</button>
        <button id="detalhe-proximo">Próximo imóvel ›</button>
      </div>
      <p class="fonte">Fonte: ${esc(p.fonte || "—")} · consultado em ${esc(p.data_consulta || "—")} ·
        deslize para o lado para trocar de imóvel</p>
    </div>`;

  $("#detalhe-voltar").onclick = fecharDetalhe;
  $("#detalhe-anterior").onclick = () => vizinhoDetalhe(-1);
  $("#detalhe-proximo").onclick = () => vizinhoDetalhe(1);
  const trocarFoto = (d) => {
    estado.fotoIdx = (estado.fotoIdx + d + fotos.length) % fotos.length;
    renderDetalhe(p);
  };
  if (fotos.length > 1) {
    $("#foto-anterior").onclick = () => trocarFoto(-1);
    $("#foto-proxima").onclick = () => trocarFoto(1);
  }
  // deslizar na foto troca a foto; deslizar no card troca o imóvel
  ligarSwipe($("#detalhe-foto-wrap"), (d) => (fotos.length > 1 ? trocarFoto(d) : vizinhoDetalhe(d)));
  ligarSwipe($("#detalhe-card"), (d) => vizinhoDetalhe(d));
}

function ligarSwipe(el, aoDeslizar) {
  if (!el) return;
  let x0 = null, y0 = null;
  el.addEventListener("touchstart", (e) => {
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
  }, { passive: true });
  el.addEventListener("touchend", (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5)
      aoDeslizar(dx < 0 ? 1 : -1);
  }, { passive: true });
}

/* ---------- favoritos ---------- */
function carregarFavoritos() {
  try {
    const salvo = localStorage.getItem("meuap:favoritos");
    if (salvo) { estado.favoritos = new Set(JSON.parse(salvo)); return; }
  } catch { /* localStorage indisponível */ }
  estado.favoritos = new Set(
    estado.dados.properties.filter((p) => p.favorito).map((p) => p.sheet_id));
}
function alternarFavorito(id) {
  estado.favoritos.has(id) ? estado.favoritos.delete(id) : estado.favoritos.add(id);
  try {
    localStorage.setItem("meuap:favoritos", JSON.stringify([...estado.favoritos]));
  } catch { /* segue sem persistir */ }
  renderListas({ manterRolagem: true });
  if (estado.detalheId) {
    const p = estado.dados.properties.find((x) => x.sheet_id === estado.detalheId);
    if (p) renderDetalhe(p);
  }
}

/* ---------- navegação e filtros ---------- */
function trocarView(view) {
  estado.view = view;
  document.querySelectorAll(".view").forEach((v) =>
    v.classList.toggle("ativa", v.id === `view-${view}`));
  document.querySelectorAll(".aba").forEach((a) =>
    a.classList.toggle("ativa", a.dataset.view === view));
  document.body.classList.toggle("mapa-aberto", view === "mapa");
  if (view === "mapa") {
    initMapa();
    requestAnimationFrame(() => {
      mapa.invalidateSize();
      const lista = filtrados();
      renderPinos(lista);
      suprimirObserverAte = Date.now() + 700;
      if (estado.selecionadoId) {
        selecionar(estado.selecionadoId);
        rolarCarrosselAte(estado.selecionadoId, false);
      }
      enquadrarMapa(lista);
    });
  }
}

function ligarEventos() {
  document.querySelectorAll(".aba").forEach((a) =>
    a.addEventListener("click", () => trocarView(a.dataset.view)));
  $("#chips-cidade").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cidade]"); if (!btn) return;
    estado.cidade = btn.dataset.cidade;
    document.querySelectorAll("#chips-cidade .chip").forEach((c) =>
      c.classList.toggle("ativo", c === btn));
    renderListas({ reenquadrar: true });
  });
  $("#chips-status").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-status]"); if (!btn) return;
    estado.status = btn.dataset.status;
    document.querySelectorAll("#chips-status .chip").forEach((c) =>
      c.classList.toggle("ativo", c === btn));
    renderListas({ reenquadrar: true });
  });
  let buscaTimer = null;
  $("#busca").addEventListener("input", (e) => {
    estado.busca = e.target.value.trim();
    renderListas();
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(() => {
      if (estado.view === "mapa") enquadrarMapa();
    }, 500);
  });
  // carrossel: arrastar com o mouse + rodinha vertical vira rolagem lateral
  const carrossel = $("#carrossel");
  let arrasto = null;
  carrossel.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse") return;
    arrasto = { x: e.clientX, rolagem: carrossel.scrollLeft };
    arrastouCarrossel = false;
  });
  carrossel.addEventListener("pointermove", (e) => {
    if (!arrasto) return;
    const dx = e.clientX - arrasto.x;
    if (Math.abs(dx) > 6) {
      arrastouCarrossel = true;
      carrossel.classList.add("arrastando");
      carrossel.scrollLeft = arrasto.rolagem - dx;
    }
  });
  const fimArrasto = () => {
    arrasto = null;
    carrossel.classList.remove("arrastando");
    setTimeout(() => { arrastouCarrossel = false; }, 50);
  };
  carrossel.addEventListener("pointerup", fimArrasto);
  carrossel.addEventListener("pointercancel", fimArrasto);
  carrossel.addEventListener("pointerleave", fimArrasto);
  carrossel.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      carrossel.scrollLeft += e.deltaY;
    }
  }, { passive: false });
  document.addEventListener("click", (e) => {
    const fav = e.target.closest("[data-fav]");
    if (fav) { e.stopPropagation(); alternarFavorito(fav.dataset.fav); return; }
    if (arrastouCarrossel) return;
    const card = e.target.closest(".card[data-id], .card-carrossel[data-id]");
    if (card) abrirDetalhe(card.dataset.id);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const card = e.target.closest?.(".card[data-id], .card-carrossel[data-id]");
    if (card) abrirDetalhe(card.dataset.id);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && estado.detalheId) fecharDetalhe();
    if (estado.detalheId && e.key === "ArrowRight") vizinhoDetalhe(1);
    if (estado.detalheId && e.key === "ArrowLeft") vizinhoDetalhe(-1);
  });
}

/* ---------- início ---------- */
async function carregarDados() {
  const resp = await fetch("data/imoveis.json");
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

carregarDados()
  .then((dados) => {
    estado.dados = dados;
    carregarFavoritos();
    ligarEventos();
    renderListas();
  })
  .catch((err) => {
    $("#resumo").textContent = "Não consegui carregar os imóveis. Recarregue a página.";
    console.error(err);
  });
