const $ = (selector, raiz = document) => raiz.querySelector(selector);
const $$ = (selector, raiz = document) => [...raiz.querySelectorAll(selector)];

function leerPreferencia(clave, defecto) {
  try { return localStorage.getItem(clave) || defecto; } catch { return defecto; }
}
function guardarPreferencia(clave, valor) {
  try { localStorage.setItem(clave, valor); } catch { /* sin almacenamiento */ }
}

const estado = {
  q: "",
  modo: "rerank",
  filtros: { modalidad: "", nivel: "", area: "", idioma: "", fuente: "", tema: "", tecnologias: [] },
  vista: "buscar",
  corpus: null,
  texto: null,
  datos: null,
  aprendizaje: null,
  ultimo: null,
  porId: {},
  muestra: 0,
  fuenteFrec: "frecuencias",
  ngrama: "2",
  temaSeleccionado: null,
  peticion: 0,
};

const NOMBRES = {
  modalidad: { remoto: "Remoto", hibrido: "Híbrido", presencial: "Presencial", "no especificada": "Sin especificar" },
  nivel: { practicante: "Prácticas", junior: "Junior", "semi-senior": "Semi senior", senior: "Senior", "no especificado": "Sin especificar" },
  area: {
    backend: "Backend", frontend: "Frontend", fullstack: "Full stack", movil: "Móvil", datos: "Datos",
    devops: "DevOps y nube", qa: "Pruebas y QA", seguridad: "Seguridad", soporte: "Soporte y redes",
    "desarrollo general": "Desarrollo general", otra: "Otra",
  },
  idioma: { es: "Español", en: "Inglés", de: "Alemán", fr: "Francés", desconocido: "Sin detectar" },
  modo: { rerank: "IA (re-ranqueo)", hibrido: "híbrido", semantico: "por significado", lexico: "por palabras", recientes: "por fecha" },
};

const ICONOS = {
  altavoz: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4Z"/><path d="M16 9.5a4 4 0 0 1 0 5"/></svg>',
  flecha: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  externo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/></svg>',
  copiar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  chispa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>',
  tema: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="8" r="2.5"/><circle cx="16" cy="7" r="2.5"/><circle cx="12" cy="16" r="2.5"/></svg>',
};

const TITULOS = {
  buscar: "Buscar", comparar: "Comparar", modelos: "Modelos IA", evaluacion: "Evaluación",
  texto: "Texto", datos: "Datos", corpus: "Corpus",
};
const ORDEN_VISTAS = ["buscar", "comparar", "modelos", "evaluacion", "texto", "datos", "corpus"];

function limpio(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function numero(n) {
  const valor = Number(n);
  return Number.isFinite(valor) ? valor.toLocaleString("es-MX") : "—";
}
function dec(n, cifras = 3) {
  const valor = Number(n);
  return Number.isFinite(valor) ? valor.toFixed(cifras) : "—";
}
function pct(n, cifras = 0) {
  const valor = Number(n);
  return Number.isFinite(valor) ? `${(valor * 100).toFixed(cifras)} %` : "—";
}
function nombre(grupo, valor) {
  return (NOMBRES[grupo] && NOMBRES[grupo][valor]) || valor || "Sin dato";
}
function fecha(iso) {
  if (!iso) return "";
  const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  if (!a || !m || !d) return iso;
  return new Date(a, m - 1, d).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
}
function resaltar(texto, consulta) {
  const seguro = limpio(texto);
  const terminos = String(consulta || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9+#.]+/).filter((t) => t.length > 2).slice(0, 7);
  if (!terminos.length) return seguro;
  const patron = terminos.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  try { return seguro.replace(new RegExp(`(${patron})`, "gi"), "<mark>$1</mark>"); } catch { return seguro; }
}
function cambio(antes, despues, { relativo = true, cifras = 3 } = {}) {
  const d = Number(despues) - Number(antes);
  if (!Number.isFinite(d)) return "";
  const clase = d > 1e-9 ? "sube" : d < -1e-9 ? "baja" : "igual";
  const signo = d > 1e-9 ? "▲" : d < -1e-9 ? "▼" : "=";
  const texto = relativo && Number(antes) ? `${d > 0 ? "+" : ""}${((d / Number(antes)) * 100).toFixed(1)} %` : `${d > 0 ? "+" : ""}${d.toFixed(cifras)}`;
  return `<span class="cambio ${clase}">${signo} ${texto}</span>`;
}

async function pedir(ruta, opciones = {}) {
  const respuesta = await fetch(ruta, opciones);
  let datos = {};
  try { datos = await respuesta.json(); } catch { datos = {}; }
  if (!respuesta.ok) throw new Error(datos.error || `No se pudo completar la solicitud (${respuesta.status}).`);
  return datos;
}

function toast(mensaje, tipo = "") {
  const caja = document.createElement("div");
  caja.className = `toast ${tipo}`.trim();
  caja.textContent = mensaje;
  $("#toasts").appendChild(caja);
  setTimeout(() => { caja.style.opacity = "0"; caja.style.transform = "translateY(6px)"; }, 4200);
  setTimeout(() => caja.remove(), 4700);
}

/* Tooltip compartido por los gráficos ------------------------------------ */
function mostrarTooltip(evento, html) {
  const t = $("#tooltip");
  t.innerHTML = html;
  t.hidden = false;
  const x = Math.min(window.innerWidth - t.offsetWidth - 12, evento.clientX + 14);
  const y = Math.min(window.innerHeight - t.offsetHeight - 12, evento.clientY + 14);
  t.style.left = `${x}px`;
  t.style.top = `${y}px`;
}
function ocultarTooltip() { $("#tooltip").hidden = true; }
document.addEventListener("mousemove", (evento) => {
  const objetivo = evento.target.closest("[data-tip]");
  if (objetivo) mostrarTooltip(evento, objetivo.dataset.tip);
  else if (!$("#tooltip").hidden) ocultarTooltip();
});

/* ------------------------------------------------------------------ */
/* Voz: reconocimiento y síntesis                                     */
/* ------------------------------------------------------------------ */
const Voz = {
  reconocimiento: null,
  activo: false,
  soportado: !!(window.SpeechRecognition || window.webkitSpeechRecognition),
  sintesis: "speechSynthesis" in window,

  iniciar() {
    const boton = $("#micro");
    if (this.activo) { this.detener(); return; }
    if (!this.soportado) {
      toast("Tu navegador no permite dictado por voz. Prueba con Chrome o Edge.", "error");
      return;
    }
    const Reconocimiento = window.SpeechRecognition || window.webkitSpeechRecognition;
    const reconocimiento = new Reconocimiento();
    reconocimiento.lang = "es-MX";
    reconocimiento.interimResults = true;
    reconocimiento.continuous = false;
    reconocimiento.maxAlternatives = 1;
    reconocimiento.onstart = () => {
      this.activo = true;
      boton.classList.add("escuchando");
      boton.setAttribute("aria-pressed", "true");
      $("#voz-estado").textContent = "Escuchando… habla ahora y pulsa de nuevo para detener.";
    };
    reconocimiento.onresult = (evento) => {
      const texto = [...evento.results].map((r) => r[0].transcript).join(" ").trim();
      $("#consulta").value = texto;
      estado.q = texto;
      const final = evento.results[evento.results.length - 1].isFinal;
      if (final && texto) {
        $("#voz-estado").textContent = `Entendí: “${texto}”. Buscando…`;
        setTimeout(() => buscar(), 350);
      }
    };
    reconocimiento.onerror = (evento) => {
      const mensajes = {
        "not-allowed": "El navegador bloqueó el micrófono. Revisa los permisos del sitio.",
        "no-speech": "No se escuchó nada. Intenta de nuevo.",
        "audio-capture": "No se encontró un micrófono disponible.",
        network: "El servicio de dictado necesita conexión a internet.",
      };
      toast(mensajes[evento.error] || "No se pudo usar el micrófono.", "error");
    };
    reconocimiento.onend = () => {
      this.activo = false;
      boton.classList.remove("escuchando");
      boton.setAttribute("aria-pressed", "false");
      setTimeout(() => { if (!this.activo) $("#voz-estado").textContent = ""; }, 1800);
    };
    try {
      reconocimiento.start();
      this.reconocimiento = reconocimiento;
    } catch {
      toast("El dictado ya estaba activo. Espera un momento e inténtalo otra vez.", "error");
    }
  },

  detener() {
    if (this.reconocimiento) this.reconocimiento.stop();
    this.activo = false;
    $("#micro")?.classList.remove("escuchando");
    $("#micro")?.setAttribute("aria-pressed", "false");
    $("#voz-estado").textContent = "";
  },

  hablar(texto, boton = null) {
    if (!this.sintesis) { toast("Tu navegador no permite síntesis de voz.", "error"); return; }
    const limpioTexto = String(texto || "").replace(/\s+/g, " ").trim();
    if (!limpioTexto) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(limpioTexto.slice(0, 2200));
    utterance.lang = "es-MX";
    utterance.rate = 1.02;
    const voces = window.speechSynthesis.getVoices();
    const voz = voces.find((v) => /es[-_]MX/i.test(v.lang)) || voces.find((v) => /^es/i.test(v.lang));
    if (voz) utterance.voice = voz;
    if (boton) boton.setAttribute("aria-pressed", "true");
    utterance.onend = utterance.onerror = () => { if (boton) boton.setAttribute("aria-pressed", "false"); };
    window.speechSynthesis.speak(utterance);
  },
};
if (Voz.sintesis) window.speechSynthesis.onvoiceschanged = () => {};

/* ------------------------------------------------------------------ */
/* Resultados                                                         */
/* ------------------------------------------------------------------ */
function etiquetasOferta(oferta, maxTec = 5) {
  const piezas = [];
  if (oferta.modalidad && oferta.modalidad !== "no especificada") piezas.push(`<li class="fuerte">${limpio(nombre("modalidad", oferta.modalidad))}</li>`);
  if (oferta.nivel && oferta.nivel !== "no especificado") piezas.push(`<li class="fuerte">${limpio(nombre("nivel", oferta.nivel))}</li>`);
  const generica = ["otra", "desarrollo general"].includes(oferta.area);
  if (oferta.area && !generica) piezas.push(`<li class="fuerte">${limpio(nombre("area", oferta.area))}</li>`);
  if (generica && oferta.area_ml && oferta.confianza_ml >= 0.5) {
    piezas.push(`<li class="ia" data-tip="<b>Área predicha por el clasificador</b>Las reglas no encontraron el área en el título; el modelo la infiere de la descripción con ${Math.round(oferta.confianza_ml * 100)} % de confianza.">${ICONOS.chispa}${limpio(nombre("area", oferta.area_ml))} · IA</li>`);
  }
  if (oferta.tema) piezas.push(`<li class="tema" data-tip="<b>Tema descubierto con K-Means</b>${limpio(oferta.tema.nombre)}">${ICONOS.tema}${limpio(oferta.tema.nombre)}</li>`);
  (oferta.tecnologias || []).slice(0, maxTec).forEach((t) => piezas.push(`<li>${limpio(t)}</li>`));
  if ((oferta.tecnologias || []).length > maxTec) piezas.push(`<li>+${oferta.tecnologias.length - maxTec}</li>`);
  return `<ul class="etiquetas">${piezas.join("")}</ul>`;
}

function tarjeta(oferta) {
  const meta = [
    oferta.empresa ? `<b>${limpio(oferta.empresa)}</b>` : "<b>Empresa no indicada</b>",
    oferta.ubicacion ? limpio(oferta.ubicacion) : "",
    limpio(oferta.fuente),
  ].filter(Boolean).join('<span class="sep">·</span>');
  const tieneRelevancia = oferta.relevancia !== null && oferta.relevancia !== undefined;
  const puntaje = tieneRelevancia
    ? `<b>${Math.round(oferta.relevancia)}<small>%</small></b><span>relevancia</span><div class="medidor"><i style="width:${Math.min(100, oferta.relevancia)}%"></i></div>`
    : `<span class="fecha">${limpio(fecha(oferta.fecha_publicacion))}</span>`;
  return `<article class="oferta">
    <div>
      <h3><button type="button" class="titulo" data-id="${limpio(oferta.id)}">${limpio(oferta.titulo)}</button></h3>
      <p class="meta-oferta">${meta}</p>
      <p class="resumen">${resaltar(oferta.resumen, estado.q)}</p>
      ${etiquetasOferta(oferta)}
    </div>
    <div class="puntaje">
      ${puntaje}
      <div class="acciones">
        <button type="button" class="boton-icono" data-leer-id="${limpio(oferta.id)}" aria-label="Escuchar oferta" title="Escuchar">${ICONOS.altavoz}</button>
        <button type="button" class="boton-icono" data-id="${limpio(oferta.id)}" aria-label="Ver detalle" title="Ver detalle">${ICONOS.flecha}</button>
      </div>
    </div>
  </article>`;
}

function parametros() {
  const p = new URLSearchParams({ q: estado.q, modo: estado.modo, k: "30" });
  ["modalidad", "nivel", "area", "idioma", "fuente", "tema"].forEach((c) => estado.filtros[c] !== "" && p.set(c, estado.filtros[c]));
  if (estado.filtros.tecnologias.length) p.set("tecnologias", estado.filtros.tecnologias.join(","));
  return p.toString();
}

function hayFiltros() {
  const f = estado.filtros;
  return Boolean(f.modalidad || f.nivel || f.area || f.idioma || f.fuente || f.tema !== "" || f.tecnologias.length);
}

function nombreTema(id) {
  const tema = (estado.corpus?.temas || []).find((t) => String(t.id) === String(id));
  return tema ? tema.nombre : `Tema ${id}`;
}

function pintarChips() {
  const etiquetas = [];
  ["tema", "modalidad", "nivel", "area", "idioma", "fuente"].forEach((campo) => {
    if (estado.filtros[campo] !== "") {
      const texto = campo === "tema" ? `Tema: ${nombreTema(estado.filtros.tema)}` : nombre(campo, estado.filtros[campo]);
      etiquetas.push(`<span class="chip-activo">${limpio(texto)}<button type="button" data-quitar="${campo}" aria-label="Quitar filtro">×</button></span>`);
    }
  });
  estado.filtros.tecnologias.forEach((t) => {
    etiquetas.push(`<span class="chip-activo">${limpio(t)}<button type="button" data-quitar="tecnologias" data-valor="${limpio(t)}" aria-label="Quitar tecnología">×</button></span>`);
  });
  $("#chips-activos").innerHTML = etiquetas.join("");
  $("#limpiar").hidden = !hayFiltros();
}

async function buscar() {
  const actual = ++estado.peticion;
  $("#estado").textContent = estado.modo === "rerank" && estado.q ? "Buscando y reordenando con el modelo de lenguaje…" : "Buscando…";
  $("#resultados").innerHTML = Array.from({ length: 4 }, () => '<div class="skeleton"></div>').join("");
  try {
    const datos = await pedir("/api/buscar?" + parametros());
    if (actual !== estado.peticion) return;
    estado.ultimo = datos;
    datos.resultados.forEach((r) => { estado.porId[r.id] = { ...r, modo: datos.modo }; });
    const mostrados = datos.resultados.length;
    if (!mostrados) {
      $("#estado").textContent = "";
      $("#resultados").innerHTML = `<div class="vacio"><b>Ninguna oferta coincide</b><span>${hayFiltros() ? "Quita algún filtro o describe el puesto con otras palabras." : "Describe el puesto con otras palabras."}</span></div>`;
    } else {
      $("#estado").innerHTML = datos.consulta
        ? `<strong>${numero(datos.total)}</strong> ofertas para “${limpio(datos.consulta)}” · orden ${limpio(nombre("modo", datos.modo))} · ${mostrados} mostradas`
        : `<strong>${numero(datos.total)}</strong> ofertas · las ${mostrados} más recientes`;
      $("#resultados").innerHTML = datos.resultados.map(tarjeta).join("");
    }
  } catch (error) {
    if (actual !== estado.peticion) return;
    $("#estado").textContent = "";
    $("#resultados").innerHTML = `<div class="vacio"><b>No se pudo buscar</b><span>${limpio(error.message)}</span></div>`;
    toast(error.message, "error");
  }
  pintarChips();
}

function grupoFiltro(titulo, campo, conteos, maximo, { abierto = false, chips = false, nota = "" } = {}) {
  const entradas = Object.entries(conteos || {})
    .filter(([valor]) => valor !== "" && !String(valor).startsWith("no especific") && valor !== "sin dato")
    .sort((a, b) => b[1] - a[1])
    .slice(0, maximo);
  if (!entradas.length) return "";
  const activos = campo === "tecnologias" ? estado.filtros.tecnologias.length : (estado.filtros[campo] !== "" ? 1 : 0);
  const botones = entradas.map(([valor, cantidad]) => {
    const activo = campo === "tecnologias" ? estado.filtros.tecnologias.includes(valor) : String(estado.filtros[campo]) === String(valor);
    const texto = campo === "tema" ? nombreTema(valor) : nombre(campo, valor);
    return `<button type="button" class="opcion" data-campo="${campo}" data-valor="${limpio(valor)}" aria-pressed="${activo}"><span>${limpio(texto)}</span> <small>${numero(cantidad)}</small></button>`;
  }).join("");
  return `<details class="grupo" ${abierto || activos ? "open" : ""}><summary><span>${titulo}${activos ? `<small>${activos}</small>` : ""}</span></summary>${nota ? `<p class="nota-filtro">${nota}</p>` : ""}<div class="opciones ${chips ? "chips" : ""}">${botones}</div></details>`;
}

function pintarFiltros() {
  const e = estado.corpus && estado.corpus.estadisticas;
  if (!e) {
    $("#grupos-filtro").innerHTML = '<p class="nota">Ejecuta <code>python main.py analizar</code> para ver los filtros.</p>';
    return;
  }
  const temas = Object.fromEntries((estado.corpus.temas || []).map((t) => [t.id, t.tamano]));
  $("#grupos-filtro").innerHTML =
    grupoFiltro("Modalidad", "modalidad", e.por_modalidad, 4, { abierto: true }) +
    grupoFiltro("Nivel", "nivel", e.por_nivel, 5, { abierto: true }) +
    grupoFiltro("Tema (IA)", "tema", temas, 20, { nota: "Grupos descubiertos con K-Means sobre embeddings." }) +
    grupoFiltro("Área", "area", e.por_area, 11) +
    grupoFiltro("Tecnología", "tecnologias", e.tecnologias, 24, { chips: true }) +
    grupoFiltro("Idioma", "idioma", e.por_idioma, 5) +
    grupoFiltro("Fuente", "fuente", e.por_fuente, 10);
  pintarChips();
}

/* ------------------------------------------------------------------ */
/* Detalle                                                            */
/* ------------------------------------------------------------------ */
let detalleActual = null;

function razonesDe(r) {
  if (!r || r.relevancia === null || r.relevancia === undefined) return "";
  const filas = [
    ["Palabras (BM25)", r.lexico, "Coincidencia de términos con el índice invertido, normalizada al mejor resultado."],
    ["Significado (embeddings)", r.semantico, "Similitud coseno entre el embedding de la consulta y el de la oferta."],
    [r.modo === "rerank" ? "Puntaje final (IA)" : "Puntaje final", r.relevancia, r.modo === "rerank" ? "Cross-encoder preentrenado que lee consulta y oferta juntas, mezclado con el puntaje híbrido." : "Combinación ponderada de las señales."],
  ];
  return `<div class="bloque-detalle"><h3>Por qué aparece en “${limpio(estado.ultimo?.consulta || "")}”</h3><div class="razones">${filas.map(([n, v, tip]) =>
    `<div class="razon" data-tip="${limpio(tip)}"><span>${n}</span><div class="medidor"><i style="width:${Math.min(100, v || 0)}%"></i></div><b>${Math.round(v || 0)}</b></div>`).join("")}</div></div>`;
}

async function abrirDetalle(id) {
  try {
    const o = await pedir("/api/oferta/" + encodeURIComponent(id));
    detalleActual = o;
    const enLista = estado.porId[id];
    const enlace = /^https?:\/\//.test(o.url) && !o.url.includes(".invalid")
      ? `<a class="boton-secundario" href="${limpio(o.url)}" target="_blank" rel="noopener noreferrer">${ICONOS.externo} Ver original</a>` : "";
    const areaIa = o.area_ml
      ? `${limpio(nombre("area", o.area_ml))} <small>${Math.round((o.confianza_ml || 0) * 100)} %</small>` : "—";
    const similares = (o.similares || []).map((s) => `<button type="button" data-id="${limpio(s.id)}"><span>${limpio(s.titulo)}${s.empresa ? ` <small>· ${limpio(s.empresa)}</small>` : ""}</span><small>${Math.round(s.similitud)} %</small></button>`).join("");
    $("#detalle-contenido").innerHTML = `
      <div class="detalle-cabeza">
        <div><h2 id="detalle-titulo">${limpio(o.titulo)}</h2><p>${limpio([o.empresa, o.ubicacion, o.fuente, fecha(o.fecha_publicacion)].filter(Boolean).join(" · "))}</p></div>
        <button type="button" class="boton-icono" id="cerrar-detalle" aria-label="Cerrar detalle">✕</button>
      </div>
      <div class="detalle-cuerpo">
        <div class="detalle-acciones">
          ${enlace}
          <button type="button" class="boton-secundario" data-leer-detalle aria-pressed="false">${ICONOS.altavoz} Escuchar</button>
          <button type="button" class="boton-secundario" data-copiar-detalle>${ICONOS.copiar} Copiar</button>
        </div>
        <dl class="ficha-detalle">
          <div><dt>Modalidad</dt><dd>${limpio(nombre("modalidad", o.modalidad))}</dd></div>
          <div><dt>Nivel</dt><dd>${limpio(nombre("nivel", o.nivel))}</dd></div>
          <div><dt>Idioma</dt><dd>${limpio(nombre("idioma", o.idioma))}</dd></div>
          <div><dt>Área (reglas)</dt><dd>${limpio(nombre("area", o.area))}</dd></div>
          <div data-tip="Predicción del clasificador entrenado con las descripciones."><dt>Área (clasificador)</dt><dd>${areaIa}</dd></div>
          <div><dt>Tema (K-Means)</dt><dd>${o.tema ? limpio(o.tema.nombre) : "—"}</dd></div>
        </dl>
        ${razonesDe(enLista)}
        ${(o.tecnologias || []).length ? `<div class="bloque-detalle"><h3>Tecnologías detectadas</h3><ul class="etiquetas" style="margin:0">${o.tecnologias.map((t) => `<li>${limpio(t)}</li>`).join("")}</ul></div>` : ""}
        <div class="bloque-detalle"><h3>Descripción</h3><div class="descripcion">${limpio(o.descripcion)}</div></div>
        ${similares ? `<div class="bloque-detalle"><h3>Ofertas similares (vecinos más cercanos en el espacio de embeddings)</h3><div class="similares">${similares}</div></div>` : ""}
      </div>`;
    if (!$("#detalle").open) $("#detalle").showModal();
    $(".detalle-cuerpo").scrollTop = 0;
  } catch (error) {
    toast(error.message, "error");
  }
}

async function hablarOferta(id) {
  try {
    const o = await pedir("/api/oferta/" + encodeURIComponent(id));
    Voz.hablar(`${o.titulo}. ${o.empresa || ""}. ${nombre("modalidad", o.modalidad)}. ${o.descripcion || ""}`);
  } catch (error) {
    toast(error.message, "error");
  }
}

/* ------------------------------------------------------------------ */
/* Comparar                                                           */
/* ------------------------------------------------------------------ */
function columna(titulo, subtitulo, color, lista, campo, marca) {
  const items = (lista || []).map((r, n) => `<li>
      <span class="puesto">${n + 1}</span>
      <div><button type="button" class="titulo" data-id="${limpio(r.id)}">${limpio(r.titulo)}</button>
        <p>${limpio([r.empresa, nombre("modalidad", r.modalidad)].filter(Boolean).join(" · "))}</p>
        ${marca(r)}</div>
      <span class="valor">${Math.round(r[campo])}</span>
    </li>`).join("");
  return `<div class="columna"><header><h2><i style="background:${color}"></i>${titulo}</h2><p>${subtitulo}</p></header><ol>${items || '<li><span></span><div>Sin resultados.</div><span></span></li>'}</ol></div>`;
}

async function comparar(consulta) {
  $("#estado-comparar").textContent = "Comparando…";
  $("#duelo").innerHTML = '<div class="skeleton" style="height:320px"></div>'.repeat(3);
  try {
    const d = await pedir("/api/comparar?q=" + encodeURIComponent(consulta));
    d.final.forEach((r) => { estado.porId[r.id] = { ...r, modo: d.modo_final }; });
    $("#estado-comparar").innerHTML = `Palabras y significado coinciden en <strong>${d.coincidencias}</strong> de sus primeras ${Math.max(d.lexico.length, d.semantico.length)} ofertas para “${limpio(d.consulta)}”.`;
    const exclusiva = (r) => (r.exclusivo ? '<span class="exclusiva">Solo en este ranking</span>' : "");
    const origen = (r) => {
      if (r.en_lexico && r.en_semantico) return "";
      if (!r.en_lexico && !r.en_semantico) return '<span class="exclusiva">Fuera del top 8 de ambos: la subió el reordenamiento</span>';
      return `<span class="exclusiva">Viene de ${r.en_lexico ? "palabras" : "significado"}</span>`;
    };
    $("#duelo").innerHTML =
      columna("Palabras exactas", "BM25 sobre el índice invertido", "var(--serie-2)", d.lexico, "lexico", exclusiva) +
      columna("Significado", "Similitud coseno entre embeddings", "var(--serie-3)", d.semantico, "semantico", exclusiva) +
      columna(d.modo_final === "rerank" ? "Final con IA" : "Final híbrido", d.modo_final === "rerank" ? "Híbrido reordenado por un cross-encoder" : "Combinación ponderada", "var(--serie-1)", d.final, "relevancia", origen);
  } catch (error) {
    $("#estado-comparar").textContent = error.message;
    $("#duelo").innerHTML = "";
    toast(error.message, "error");
  }
}

/* ------------------------------------------------------------------ */
/* Modelos IA                                                         */
/* ------------------------------------------------------------------ */
function celdaBarra(valor, maximo = 1) {
  return `<div class="celda-barra"><div class="medidor"><i style="width:${Math.max(0, (valor / maximo) * 100)}%"></i></div><b>${dec(valor)}</b></div>`;
}

function matrizConfusion(mc) {
  const n = mc.etiquetas.length;
  const totales = mc.valores.map((fila) => fila.reduce((a, b) => a + b, 0) || 1);
  const pasos = ["--sec-0", "--sec-1", "--sec-2", "--sec-3", "--sec-4", "--sec-5", "--sec-6"];
  const celdas = [];
  celdas.push("<span></span>");
  mc.etiquetas.forEach((e) => celdas.push(`<span class="eje arriba">${limpio(nombre("area", e))}</span>`));
  mc.valores.forEach((fila, i) => {
    celdas.push(`<span class="eje">${limpio(nombre("area", mc.etiquetas[i]))}</span>`);
    fila.forEach((v, j) => {
      const proporcion = v / totales[i];
      const paso = v === 0 ? 0 : Math.min(6, 1 + Math.floor(proporcion * 6));
      const tinta = paso >= 4 ? "#ffffff" : "var(--texto)";
      celdas.push(`<span class="celda" style="background:var(${pasos[paso]});color:${tinta}" data-tip="<b>Real: ${limpio(nombre("area", mc.etiquetas[i]))} · Predicha: ${limpio(nombre("area", mc.etiquetas[j]))}</b>${v} ofertas (${Math.round(proporcion * 100)} % de su clase)">${v || ""}</span>`);
    });
  });
  return `<div class="matriz" style="grid-template-columns: 110px repeat(${n}, minmax(0, 1fr))">${celdas.join("")}</div>
    <div class="escala"><span>${pasos.slice(1).map((p) => `<i style="background:var(${p})"></i>`).join("")}</span> % de la clase real (filas) · eje horizontal: clase predicha</div>`;
}

function dispersion(ag) {
  const ancho = 640, alto = 430, margen = 14;
  const sel = estado.temaSeleccionado;
  const puntos = ag.puntos.map((p) => {
    const x = margen + p.x * (ancho - 2 * margen);
    const y = margen + (1 - p.y) * (alto - 2 * margen);
    const activo = sel !== null && p.grupo === sel;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${activo ? 5 : 4}" class="${activo ? "activo" : ""}" data-id="${limpio(p.id)}" data-tip="<b>${limpio(p.titulo)}</b>${limpio(nombreTemaAg(ag, p.grupo))} · área: ${limpio(nombre("area", p.area))}"></circle>`;
  });
  // los puntos activos se dibujan al final para quedar encima
  const ordenados = puntos.filter((c) => !c.includes('class="activo"')).concat(puntos.filter((c) => c.includes('class="activo"')));
  return `<svg class="dispersion ${sel !== null ? "con-seleccion" : ""}" viewBox="0 0 ${ancho} ${alto}" role="img" aria-label="Proyección t-SNE de las ofertas por tema">${ordenados.join("")}</svg>`;
}

function nombreTemaAg(ag, id) {
  const g = ag.grupos.find((x) => x.id === id);
  return g ? g.nombre : `Tema ${id}`;
}

function panelTema(ag) {
  const g = ag.grupos.find((x) => x.id === estado.temaSeleccionado);
  if (!g) return '<p class="nota">Selecciona un tema para resaltarlo en el mapa y ver sus ofertas representativas.</p>';
  return `<div class="detalle-tema">
    <b>${limpio(g.nombre)}</b> · ${g.tamano} ofertas
    <p class="nota" style="margin-top:.3rem">Términos distintivos (c-TF-IDF): ${g.terminos.map(limpio).join(", ")}</p>
    <p class="nota" style="margin-top:.2rem">Áreas: ${g.areas.map((a) => `${limpio(nombre("area", a.area))} ${a.n}`).join(" · ")}</p>
    <ul>${g.representativas.map((r) => `<li><button type="button" class="titulo" data-id="${limpio(r.id)}">${limpio(r.titulo)}</button></li>`).join("")}</ul>
    <button type="button" class="boton-secundario" style="margin-top:.6rem" data-filtrar-tema="${g.id}">Buscar ofertas de este tema ${ICONOS.flecha}</button>
  </div>`;
}

function pintarModelos() {
  const contenedor = $("#modelos-contenido");
  const a = estado.aprendizaje;
  if (!a) { contenedor.innerHTML = '<div class="skeleton" style="height:300px"></div>'; return; }
  const c = a.clasificacion, ag = a.agrupamiento;
  if (!c && !ag) {
    contenedor.innerHTML = '<div class="vacio"><b>Aún no hay modelos entrenados</b><span>Ejecuta <code>python main.py aprender</code> y recarga la página.</span></div>';
    return;
  }
  const base = c ? c.modelos.find((m) => m.modelo.includes("línea base")) : null;
  const elegido = ag ? ag.comparacion.find((x) => x.elegido) : null;
  const kpis = `<div class="kpis">
    ${c ? `<div class="kpi acento"><b>${dec(c.mejor.f1_macro)}</b><span>F1-macro del mejor clasificador</span><small>${limpio(c.mejor.modelo)} · línea base ${dec(base?.f1_macro)}</small></div>
    <div class="kpi"><b>${pct(c.mejor.accuracy, 1)}</b><span>exactitud (validación cruzada)</span><small>${c.ejemplos_entrenamiento} ofertas etiquetadas</small></div>
    <div class="kpi"><b>${numero(c.reasignadas_total)} <small style="font-size:.8rem;color:var(--texto-3)">de ${numero(c.sin_etiqueta)}</small></b><span>ofertas sin área que la IA clasificó</span><small>con confianza ≥ 50 %</small></div>` : ""}
    ${ag ? `<div class="kpi"><b>${ag.k}</b><span>temas descubiertos</span><small>NMI con el área: ${dec(elegido?.nmi_area)}</small></div>` : ""}
  </div>`;

  const clasificacion = c ? `
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Clasificación supervisada del área</h2>
        <p>${limpio(c.entrada)}. ${limpio(c.validacion)}. Las etiquetas vienen de las reglas aplicadas al título, así que el modelo tiene que aprender del contenido.</p></div></div>
      <div class="tabla-envoltura"><table>
        <thead><tr><th>Modelo</th><th>Representación</th><th class="num">Exactitud</th><th>F1-macro</th><th class="num">F1 ponderado</th></tr></thead>
        <tbody>${c.modelos.map((m) => `<tr class="${m.clave === c.mejor.clave ? "destacada" : ""}">
          <td>${limpio(m.modelo)}${m.clave === c.mejor.clave ? ' <span class="pildora acento">elegido</span>' : ""}</td>
          <td>${limpio(m.representacion)}</td><td class="num">${pct(m.accuracy, 1)}</td><td>${celdaBarra(m.f1_macro)}</td><td class="num">${dec(m.f1_ponderado)}</td></tr>`).join("")}</tbody>
      </table></div>
      <p class="nota">F1-macro promedia todas las clases por igual, por eso castiga a la línea base que siempre responde “datos”. El zero-shot usa el modelo preentrenado sin ningún entrenamiento: compara cada descripción con una frase que describe cada área.</p>
    </section>
    <div class="rejilla-2">
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Matriz de confusión</h2><p>${limpio(c.mejor.clave)}, predicciones fuera de pliegue.</p></div></div>
        ${matrizConfusion(c.matriz_confusion)}
      </section>
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Desempeño por clase</h2><p>Las clases con pocos ejemplos son las más difíciles.</p></div></div>
        <div class="tabla-envoltura"><table>
          <thead><tr><th>Área</th><th class="num">Precisión</th><th class="num">Recall</th><th class="num">F1</th><th class="num">Ejemplos</th></tr></thead>
          <tbody>${c.reporte.map((r) => `<tr><td>${limpio(nombre("area", r.clase))}</td><td class="num">${dec(r.precision, 2)}</td><td class="num">${dec(r.recall, 2)}</td><td class="num">${dec(r.f1, 2)}</td><td class="num">${r.soporte}</td></tr>`).join("")}</tbody>
        </table></div>
      </section>
    </div>
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Integración en el buscador</h2><p>Ofertas que las reglas dejaron como “otra” o “desarrollo general” y que el clasificador sí pudo ubicar. En los resultados aparecen con la etiqueta <span class="pildora acento">IA</span>.</p></div></div>
      <div class="rejilla-2">
        <div>${barrasSimples(c.reasignadas, "area")}</div>
        <div class="tabla-envoltura"><table>
          <thead><tr><th>Oferta</th><th>Reglas</th><th>Clasificador</th></tr></thead>
          <tbody>${c.ejemplos_reasignados.slice(0, 6).map((e) => `<tr><td><button type="button" class="titulo" data-id="${limpio(e.id)}">${limpio(e.titulo)}</button></td><td>${limpio(nombre("area", e.area_reglas))}</td><td><b>${limpio(nombre("area", e.area_ml))}</b> <small style="color:var(--texto-3)">${Math.round(e.confianza * 100)} %</small></td></tr>`).join("")}</tbody>
        </table></div>
      </div>
    </section>` : "";

  const agrupamiento = ag ? `
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Agrupamiento en temas</h2><p>K-Means sobre embeddings del perfil de cada oferta (título y tecnologías). ${limpio(ag.proyeccion)}. Pasa el cursor sobre un punto para ver la oferta; haz clic para abrirla.</p></div></div>
      <div class="mapa-temas">
        <div>${dispersion(ag)}</div>
        <div>
          <div class="lista-temas">${ag.grupos.map((g) => `<button type="button" data-tema-mapa="${g.id}" aria-pressed="${estado.temaSeleccionado === g.id}"><b>${limpio(g.nombre)}</b><span>${g.tamano} ofertas · ${limpio(g.areas.slice(0, 2).map((a) => nombre("area", a.area)).join(", "))}</span></button>`).join("")}</div>
          ${panelTema(ag)}
        </div>
      </div>
    </section>
    <div class="rejilla-3">
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Comparación de configuraciones</h2><p>${limpio(ag.nota || "")}</p></div></div>
        <div class="tabla-envoltura"><table>
          <thead><tr><th>Algoritmo</th><th>Representación</th><th class="num">Silueta</th><th class="num">Davies-Bouldin</th><th>NMI con el área</th><th class="num">ARI</th></tr></thead>
          <tbody>${ag.comparacion.map((x) => `<tr class="${x.elegido ? "destacada" : ""}"><td>${limpio(x.algoritmo)}</td><td>${limpio(x.representacion)}${x.elegido ? ' <span class="pildora acento">elegido</span>' : ""}</td><td class="num">${dec(x.silueta)}</td><td class="num">${dec(x.davies_bouldin, 2)}</td><td>${celdaBarra(x.nmi_area, 0.5)}</td><td class="num">${dec(x.ari_area)}</td></tr>`).join("")}</tbody>
        </table></div>
        <p class="nota">Con el texto completo los grupos se formaban por idioma y por el texto corporativo de cada empresa; usar solo el perfil del puesto triplicó la concordancia con el área (NMI).</p>
      </section>
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Elección de k</h2><p>Silueta media para cada número de grupos.</p></div></div>
        <div class="silueta">${ag.curva_silueta.map((p) => {
          const max = Math.max(...ag.curva_silueta.map((q) => q.silueta));
          return `<div class="${p.k === ag.k ? "elegido" : ""}" data-tip="<b>k = ${p.k}</b>silueta ${dec(p.silueta)}"><i style="height:${(p.silueta / max) * 100}%"></i><small>${p.k}</small></div>`;
        }).join("")}</div>
        <p class="nota">Se elige k = ${ag.k}, el máximo de la silueta en el rango probado.</p>
      </section>
    </div>` : "";

  const m = a.modelos || {};
  const preentrenados = `
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Modelos de lenguaje preentrenados</h2><p>Se usan sin reentrenar; aportan conocimiento del idioma que no está en el corpus.</p></div></div>
      <div class="modelos-pre">
        <div class="modelo-pre"><h3>Bi-encoder de oraciones</h3><code>${limpio(m.embeddings)}</code><p>Convierte ofertas y consultas en vectores de 384 dimensiones en más de 50 idiomas. Se usa en la búsqueda semántica, las ofertas similares, el agrupamiento, el clasificador con embeddings y el zero-shot.</p></div>
        <div class="modelo-pre"><h3>Cross-encoder de re-ranqueo</h3><code>${limpio(m.reranking)}</code><p>Lee la consulta y cada oferta juntas y estima su relevancia. Reordena los 30 mejores candidatos del modo híbrido (modo “IA” del buscador). ${m.rerank_activo ? "Activo." : "<b>No disponible</b>: instala sentence-transformers."}</p></div>
      </div>
    </section>`;

  contenedor.innerHTML = kpis + clasificacion + agrupamiento + preentrenados;
}

function barrasSimples(conteos, grupo) {
  const entradas = Object.entries(conteos || {});
  if (!entradas.length) return '<p class="nota">Sin datos.</p>';
  const tope = Math.max(1, ...entradas.map(([, n]) => n));
  return `<div class="grafico">${entradas.map(([valor, n]) =>
    `<div class="fila-grafico"><span class="nombre">${limpio(nombre(grupo, valor))}</span><div class="barra"><i style="width:${(n / tope) * 100}%"></i></div><b>${numero(n)}</b></div>`).join("")}</div>`;
}

/* ------------------------------------------------------------------ */
/* Evaluación                                                         */
/* ------------------------------------------------------------------ */
function pintarEvaluacion() {
  const contenedor = $("#evaluacion-contenido");
  const a = estado.aprendizaje;
  if (!a) { contenedor.innerHTML = '<div class="skeleton" style="height:300px"></div>'; return; }
  const v = a.versiones, ev = a.evaluacion;
  if (!v) {
    contenedor.innerHTML = '<div class="vacio"><b>Falta el experimento por versiones</b><span>Ejecuta <code>python main.py versiones</code> y recarga.</span></div>';
    return;
  }
  const k = v.corte;
  const av = v.anterior_vs_actual;
  const g = v.global;
  const tope = Math.max(...v.versiones.map((x) => x.promedio.ndcg));
  const nombres = Object.fromEntries(v.versiones.map((x) => [x.clave, x.nombre]));
  const marcadas = new Set([av?.de, av?.a]);
  const etiquetaMarca = (clave) => (clave === av?.de ? " · anterior" : clave === av?.a ? " · actual" : "");
  const valorP = (p) => (p < 0.001 ? "p < 0.001" : `p = ${dec(p)}`);
  const significativo = (p) => (p < 0.05 ? `significativo (${valorP(p)})` : `no significativo (${valorP(p)})`);

  const titular = av ? `<section class="panel">
    <div class="titular">
      <span class="grande">${dec(av.ndcg_antes)}</span><span class="flecha">→</span><span class="grande">${dec(av.ndcg_despues)}</span>
      ${cambio(av.ndcg_antes, av.ndcg_despues)}
      <p>nDCG@${k} de la <b>versión anterior</b> (${limpio(nombres[av.de])}, avance 2) a la <b>versión actual</b> (${limpio(nombres[av.a])}) sobre ${v.consultas} consultas.
      Mejora en ${av.mejora} consultas, empeora en ${av.empeora} y queda igual en ${av.igual}; prueba de Wilcoxon: ${significativo(av.p_wilcoxon)}.
      Desde la búsqueda literal sin PLN la mejora es ${cambio(g.ndcg_antes, g.ndcg_despues)} (${significativo(g.p_wilcoxon)}).</p>
    </div>
  </section>` : "";

  const grafico = `<section class="panel">
    <div class="panel-cabeza"><div><h2>nDCG@${k} por versión</h2><p>Cada versión agrega o cambia una técnica. En azul, la versión anterior y la actual.</p></div></div>
    <div class="versiones-grafico">${v.versiones.map((x) => `<div class="version-fila ${marcadas.has(x.clave) ? "marcada" : ""}" data-tip="<b>${limpio(x.nombre)}</b>P@${k} ${dec(x.promedio.precision)} · R@${k} ${dec(x.promedio.recall)} · MAP ${dec(x.promedio.map)} · nDCG ${dec(x.promedio.ndcg)}">
      <span class="clave">${x.clave}</span>
      <span class="nombre">${limpio(x.nombre)}${etiquetaMarca(x.clave)}<small>${limpio(x.descripcion)}</small></span>
      <div class="barra"><i style="width:${(x.promedio.ndcg / tope) * 100}%"></i></div>
      <b>${dec(x.promedio.ndcg)}</b></div>`).join("")}</div>
  </section>`;

  const pasos = `<section class="panel">
    <div class="panel-cabeza"><div><h2>Efecto de cada paso</h2><p>Comparación pareada consulta por consulta. Un cambio solo es confiable si la prueba de Wilcoxon da p &lt; 0.05.</p></div></div>
    <div class="tabla-envoltura"><table>
      <thead><tr><th>De → a</th><th class="num">nDCG antes</th><th class="num">nDCG después</th><th>Cambio</th><th class="num">Mejora</th><th class="num">Empeora</th><th class="num">Igual</th><th class="num">p (Wilcoxon)</th></tr></thead>
      <tbody>${v.pasos.map((p) => `<tr><td>${limpio(nombres[p.de])} → <b>${limpio(nombres[p.a])}</b></td><td class="num">${dec(p.ndcg_antes)}</td><td class="num">${dec(p.ndcg_despues)}</td><td>${cambio(p.ndcg_antes, p.ndcg_despues)}</td><td class="num">${p.mejora}</td><td class="num">${p.empeora}</td><td class="num">${p.igual}</td><td class="num">${p.p_wilcoxon < 0.001 ? "&lt; 0.001" : dec(p.p_wilcoxon)}${p.p_wilcoxon < 0.05 ? " *" : ""}</td></tr>`).join("")}</tbody>
    </table></div>
    <p class="nota">Lectura: la limpieza y BM25 duplican la calidad frente a la búsqueda literal; la lematización <b>empeoró</b> BM25 frente a no lematizar, mientras que la derivación lo mejoró, por eso el índice actual usa raíces. El semántico solo es peor que el léxico, pero combinado (híbrido) suma. El re-ranqueo aporta una mejora pequeña que todavía no es estadísticamente significativa con ${v.consultas} consultas.</p>
  </section>`;

  const metricas = `<section class="panel">
    <div class="panel-cabeza"><div><h2>Todas las métricas</h2><p>Promedio sobre ${v.consultas} consultas; entre paréntesis, solo las ${v.consultas_originales} consultas que ya existían en el avance 2.</p></div></div>
    <div class="tabla-envoltura"><table>
      <thead><tr><th>Versión</th><th class="num">P@${k}</th><th class="num">R@${k}</th><th class="num">MAP</th><th class="num">nDCG@${k}</th></tr></thead>
      <tbody>${v.versiones.map((x) => `<tr class="${x.clave === av?.a ? "destacada" : ""}"><td><span class="pildora">${x.clave}</span> ${limpio(x.nombre)}</td>${["precision", "recall", "map", "ndcg"].map((m) => `<td class="num">${dec(x.promedio[m])} <small style="color:var(--texto-3)">(${dec(x.promedio_originales?.[m])})</small></td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>
  </section>`;

  const detalle = `<section class="panel">
    <div class="panel-cabeza"><div><h2>Consulta por consulta</h2><p>nDCG@${k} de la versión anterior frente a la actual. Las consultas donde empeora indican hacia dónde mejorar.</p></div></div>
    <div class="tabla-envoltura"><table>
      <thead><tr><th>Consulta</th><th class="num">Relevantes</th><th class="num">Sin PLN</th><th class="num">Anterior</th><th class="num">Actual</th><th>Cambio</th></tr></thead>
      <tbody>${v.detalle.map((d) => `<tr><td>${limpio(d.consulta)}</td><td class="num">${d.relevantes}</td><td class="num">${dec(d.ndcg.v0, 2)}</td><td class="num">${dec(d.ndcg[av.de], 2)}</td><td class="num">${dec(d.ndcg[av.a], 2)}</td><td>${cambio(d.ndcg[av.de], d.ndcg[av.a], { relativo: false, cifras: 2 })}</td></tr>`).join("")}</tbody>
    </table></div>
    <p class="nota">Juicios automáticos: una oferta es relevante si sus campos extraídos (área, nivel, modalidad, tecnologías) cumplen los criterios de <code>evaluacion/consultas.json</code>.</p>
  </section>`;

  const historial = (v.historial || []).length ? `<section class="panel">
    <div class="panel-cabeza"><div><h2>Historial de entregas</h2><p>Resultados guardados al cierre de cada avance. El corpus y el número de consultas cambiaron entre entregas, así que la comparación justa es la del experimento de arriba.</p></div></div>
    <div class="tabla-envoltura"><table>
      <thead><tr><th>Entrega</th><th class="num">Ofertas</th><th class="num">Consultas</th><th class="num">nDCG léxico</th><th class="num">nDCG semántico</th><th class="num">nDCG híbrido</th><th class="num">nDCG IA</th></tr></thead>
      <tbody>${v.historial.map((h) => `<tr class="${h.version === "Actual" ? "destacada" : ""}"><td>${limpio(h.version)}</td><td class="num">${numero(h.documentos)}</td><td class="num">${numero(h.consultas)}</td>${["lexico", "semantico", "hibrido", "rerank"].map((m) => `<td class="num">${h.promedio?.[m] ? dec(h.promedio[m].ndcg) : "—"}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>
  </section>` : "";

  contenedor.innerHTML = titular + grafico + pasos + metricas + detalle + historial;
}

/* ------------------------------------------------------------------ */
/* Laboratorio de texto                                               */
/* ------------------------------------------------------------------ */
function barras(conteos, maximo, grupo) {
  const entradas = Object.entries(conteos || {}).slice(0, maximo);
  const tope = Math.max(1, ...entradas.map(([, n]) => n));
  return `<div class="grafico">${entradas.map(([valor, n]) =>
    `<div class="fila-grafico"><span class="nombre" title="${limpio(nombre(grupo, valor))}">${limpio(nombre(grupo, valor))}</span><div class="barra"><i style="width:${(n / tope) * 100}%"></i></div><b>${numero(n)}</b></div>`
  ).join("")}</div>`;
}

function barrasTerminos(datos, maximo = 18) {
  const entradas = (datos || []).slice(0, maximo);
  const tope = Math.max(1, ...entradas.map(([, n]) => n));
  return `<div class="grafico">${entradas.map(([termino, total, df]) =>
    `<div class="fila-grafico" data-tip="<b>${limpio(termino)}</b>${numero(total)} apariciones · ${numero(df)} ofertas"><span class="nombre">${limpio(termino)}</span><div class="barra"><i style="width:${(total / tope) * 100}%"></i></div><b>${numero(total)}</b></div>`
  ).join("")}</div>`;
}

function nube(datos) {
  const entradas = (datos || []).slice(0, 55);
  if (!entradas.length) return '<p class="nota">Sin datos de frecuencia.</p>';
  const tope = Math.max(1, ...entradas.map(([, n]) => n));
  return `<div class="nube">${entradas.map(([termino, n]) => {
    const escala = 0.75 + (n / tope) * 1.25;
    return `<span style="font-size:${escala.toFixed(2)}rem" data-tip="${numero(n)} apariciones">${limpio(termino)}</span>`;
  }).join("")}</div>`;
}

function renderFrecuencias() {
  const d = estado.texto;
  if (!d) return;
  const mapa = {
    frecuencias: d.frecuencias,
    derivadas: d.derivadas,
    palabras_vacias: (d.palabras_vacias || []).map(([t, n]) => [t, n, n]),
  };
  const datos = mapa[estado.fuenteFrec] || [];
  $("#grafico-frecuencias").innerHTML = datos.length ? barrasTerminos(datos, 20) : '<p class="nota">Sin datos para esta representación.</p>';
  $$("#texto-contenido [data-fuente-frec]").forEach((b) => b.classList.toggle("activa", b.dataset.fuenteFrec === estado.fuenteFrec));
}

function renderNgramas() {
  const d = estado.texto;
  if (!d) return;
  const filas = (d.ngramas && d.ngramas[estado.ngrama]) || [];
  $("#tabla-ngramas").innerHTML = filas.length ? `<div class="tabla-envoltura"><table>
    <thead><tr><th>${estado.ngrama === "2" ? "Bigrama" : "Trigrama"}</th><th class="num">Apariciones</th><th class="num">Ofertas</th></tr></thead>
    <tbody>${filas.slice(0, 16).map(([gram, total, df]) => `<tr><td>${limpio(gram)}</td><td class="num">${numero(total)}</td><td class="num">${numero(df)}</td></tr>`).join("")}</tbody>
  </table></div>` : '<p class="nota">Sin n-gramas.</p>';
  $$("#texto-contenido [data-ngrama]").forEach((b) => b.classList.toggle("activa", b.dataset.ngrama === estado.ngrama));
}

function pintarTexto() {
  const d = estado.texto;
  const contenedor = $("#texto-contenido");
  if (!d || !d.resumen) {
    contenedor.innerHTML = `<div class="vacio"><b>Falta el análisis de texto</b><span>Ejecuta <code>python main.py analizar</code> y recarga la página.</span></div>`;
    return;
  }
  const r = d.resumen;
  const muestras = d.muestras || [];
  const muestra = muestras[Math.min(estado.muestra, Math.max(0, muestras.length - 1))] || null;
  const muestraTabs = muestras.length > 1
    ? `<div class="tabs">${muestras.map((m, i) => `<button type="button" data-muestra="${i}" class="${i === estado.muestra ? "activa" : ""}">${limpio(m.idioma ? nombre("idioma", m.idioma) : "Muestra " + (i + 1))}</button>`).join("")}</div>`
    : "";
  const chips = muestra ? muestra.detalle.map((item) => {
    const cambioLema = item.lema !== item.palabra;
    return `<span class="${item.vacia ? "vacia" : ""}" data-tip="lema: ${limpio(item.lema)} · raíz: ${limpio(item.derivada)}">${limpio(item.palabra)}${cambioLema ? ` <b>→ ${limpio(item.lema)}</b>` : ""}</span>`;
  }).join("") : "";
  const tablaLemas = (d.lematizacion || []).map(([palabra, lema, derivada]) =>
    `<tr><td>${limpio(palabra)}</td><td>${limpio(lema)}</td><td><span class="pildora">${limpio(derivada)}</span></td></tr>`).join("");
  const estrategia = estado.corpus?.estrategia_tokens || r.estrategia;

  contenedor.innerHTML = `
    <div class="kpis">
      <div class="kpi acento"><b>${numero(r.tokens)}</b><span>tokens útiles</span></div>
      <div class="kpi"><b>${numero(r.tipos)}</b><span>lemas distintos</span></div>
      <div class="kpi"><b>${numero(r.hapax)}</b><span>hapax (aparecen 1 vez)</span></div>
      <div class="kpi"><b>${r.reduccion_tokens} %</b><span>menos ruido</span></div>
      <div class="kpi"><b>${numero(r.ngramas_distintos?.["2"] || 0)}</b><span>bigramas distintos</span></div>
    </div>
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Pipeline de preprocesamiento</h2><p>El mismo recorrido se aplica a las ofertas y a tu consulta.</p></div></div>
      <div class="pipeline">${(d.pipeline || []).map((p, i) => `<div class="paso"><span class="num">${i + 1}</span><h3>${limpio(p.nombre)}</h3><p>${limpio(p.descripcion)}</p><small>${limpio(p.detalle)}</small></div>`).join("")}</div>
    </section>
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Antes y después</h2><p>Una oferta real recorre limpieza, normalización, tokenización, palabras vacías, lematización y derivación.</p></div>${muestraTabs}</div>
      ${muestra ? `
        <div class="comparador">
          <div><h3>Texto original</h3><pre>${limpio(muestra.original)}</pre></div>
          <div><h3>Normalizado y limpio</h3><pre>${limpio(muestra.normalizado)}</pre></div>
        </div>
        <div class="chips-tokens">${chips}</div>
        <p class="nota">${numero(muestra.estadisticas.tokens_brutos)} tokens → ${numero(muestra.estadisticas.tokens_utiles)} útiles; ${numero(muestra.estadisticas.palabras_vacias)} palabras vacías; ${numero(muestra.estadisticas.tipos)} tipos.</p>
      ` : '<p class="nota">Sin muestras disponibles.</p>'}
    </section>
    <div class="rejilla-2">
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Palabras más frecuentes</h2><p>Frecuencia total en el corpus.</p></div>
          <div class="tabs">
            <button type="button" data-fuente-frec="frecuencias">Lemas</button>
            <button type="button" data-fuente-frec="derivadas">Raíces</button>
            <button type="button" data-fuente-frec="palabras_vacias">Vacías</button>
          </div></div>
        <div id="grafico-frecuencias"></div>
      </section>
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Nube de lemas</h2><p>Tamaño proporcional a la frecuencia.</p></div></div>
        ${nube(d.nube)}
      </section>
    </div>
    <div class="rejilla-2">
      <section class="panel">
        <div class="panel-cabeza"><div><h2>N-gramas</h2><p>Expresiones frecuentes de varias palabras.</p></div>
          <div class="tabs"><button type="button" data-ngrama="2">Bigramas</button><button type="button" data-ngrama="3">Trigramas</button></div></div>
        <div id="tabla-ngramas"></div>
      </section>
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Lematización y derivación</h2><p>Palabras reales reducidas a su lema y a su raíz.</p></div></div>
        <div class="tabla-envoltura"><table>
          <thead><tr><th>Palabra</th><th>Lema</th><th>Raíz derivada</th></tr></thead>
          <tbody>${tablaLemas || '<tr><td colspan="3">Sin ejemplos.</td></tr>'}</tbody>
        </table></div>
        <p class="nota">El índice BM25 usa actualmente la estrategia <b>${limpio(estrategia)}</b>: en la evaluación por versiones las raíces dieron mejor nDCG que los lemas. Hay ${numero(r.stopwords)} palabras vacías en cuatro idiomas.</p>
      </section>
    </div>`;
  renderFrecuencias();
  renderNgramas();
}

/* ------------------------------------------------------------------ */
/* Datos y exportación                                                */
/* ------------------------------------------------------------------ */
function archivoDe(datos, idFormato, archivo) {
  const grupo = idFormato === "mongodb" ? "no_relacional" : "procesado";
  return (datos.archivos || []).find((a) => a.grupo === grupo && a.nombre.endsWith(archivo));
}

function pintarDatos() {
  const d = estado.datos;
  const contenedor = $("#datos-contenido");
  if (!d) {
    contenedor.innerHTML = '<div class="vacio"><b>Sin información de archivos</b><span>Recarga la página o ejecuta <code>python main.py procesar</code>.</span></div>';
    return;
  }
  const formatos = (d.formatos || []).map((f) => {
    const archivo = archivoDe(d, f.id, f.archivo);
    return `<article class="formato">
      <span class="icono-formato">${limpio(f.nombre.toUpperCase())}</span>
      <h3>${limpio(f.nombre)}</h3>
      <p>${limpio(f.descripcion)}</p>
      <span class="meta">${archivo ? `${archivo.tamano} · ${limpio(archivo.nombre)}` : "Por generar"}</span>
      ${archivo ? `<a href="${archivo.descarga}">Descargar ↓</a>` : ""}
    </article>`;
  }).join("");
  const archivos = (d.archivos || []).map((a) => `<div class="archivo" data-tip="${limpio(a.descripcion)}">
    <span class="nombre">${limpio(a.nombre)}</span><span class="grupo">${limpio(a.grupo)}</span><span class="tamano">${limpio(a.tamano)}</span><a href="${a.descarga}">Descargar</a>
  </div>`).join("");
  const esquema = (d.esquema_relacional || []).map((t) => `<div class="tabla-esquema">
    <header><b>${limpio(t.tabla)}</b><span>${numero(t.filas)} filas</span></header>
    <ul>${t.columnas.map((c) => `<li><b>${limpio(c.nombre)}</b><span>${limpio(c.tipo.toLowerCase())}${c.rol ? ` <i class="rol">${limpio(c.rol)}</i>` : ""}</span></li>`).join("")}</ul>
  </div>`).join("");
  const comandos = (d.comandos || []).map((c, i) => `<div class="codigo">
    <div class="codigo-cabeza"><span>${limpio(c.titulo)} · ${limpio(c.lenguaje)}</span><button type="button" data-copiar="codigo-${i}">Copiar</button></div>
    <code id="codigo-${i}">${limpio(c.codigo)}</code>
  </div>`).join("");

  contenedor.innerHTML = `
    <div class="kpis">
      <div class="kpi acento"><b>${numero(d.conteos?.ofertas)}</b><span>ofertas exportadas</span></div>
      <div class="kpi"><b>${numero(d.conteos?.empresas)}</b><span>empresas</span></div>
      <div class="kpi"><b>${numero(d.conteos?.tecnologias)}</b><span>tecnologías</span></div>
      <div class="kpi"><b>${numero(d.archivos?.length)}</b><span>archivos generados</span></div>
      <div class="kpi"><b>${limpio(d.total_legible || "—")}</b><span>tamaño total</span></div>
    </div>
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Formatos disponibles</h2><p>La misma información en cinco representaciones, regeneradas desde el corpus procesado.</p></div></div>
      <div class="formatos">${formatos}</div>
    </section>
    <div class="rejilla-2">
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Archivos generados</h2><p>Incluye índices, modelos entrenados y resultados de evaluación.</p></div></div>
        <div class="archivos">${archivos}</div>
      </section>
      <section class="panel">
        <div class="panel-cabeza"><div><h2>Documento de ejemplo</h2><p>Una oferta en el modelo no relacional.</p></div></div>
        <div class="codigo documento"><code>${limpio(JSON.stringify(d.documento_ejemplo || {}, null, 2))}</code></div>
      </section>
    </div>
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Esquema relacional</h2><p>Modelo normalizado en SQLite: catálogos, ofertas y relación N:M con tecnologías.</p></div></div>
      <div class="esquema">${esquema || '<p class="nota">Sin base de datos. Ejecuta <code>python main.py procesar</code>.</p>'}</div>
    </section>
    <section class="panel">
      <div class="panel-cabeza"><div><h2>Consultas y carga</h2><p>Comandos listos para usar sobre los archivos generados.</p></div></div>
      <div class="rejilla-2">${comandos}</div>
    </section>`;
}

async function cargarDatos(forzar = false) {
  if (estado.datos && !forzar) { pintarDatos(); return; }
  try {
    estado.datos = await pedir("/api/datos");
    pintarDatos();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function regenerar() {
  const boton = $("#regenerar");
  boton.disabled = true;
  const texto = boton.textContent;
  boton.textContent = "Regenerando…";
  try {
    const res = await pedir("/api/exportar", { method: "POST" });
    estado.datos = res.datos;
    pintarDatos();
    toast(res.mensaje, "exito");
  } catch (error) {
    toast(error.message, "error");
  } finally {
    boton.disabled = false;
    boton.textContent = texto;
  }
}

/* ------------------------------------------------------------------ */
/* Corpus                                                             */
/* ------------------------------------------------------------------ */
function pintarCorpus() {
  const c = estado.corpus;
  const e = c && c.estadisticas;
  const contenedor = $("#corpus");
  if (!e) {
    contenedor.innerHTML = `<div class="vacio"><b>Falta el análisis del corpus</b><span>Ejecuta <code>python main.py construir</code> y recarga la página.</span></div>`;
    return;
  }
  const i = c.indices || {};
  const lex = i.lexico || {};
  const p = e.proceso;
  const v = c.vectorizacion || {};
  const proceso = p ? `<section class="panel"><div class="panel-cabeza"><div><h2>Del acopio al corpus final</h2><p>Limpieza de HTML y dos rondas de eliminación de duplicados antes de indexar.</p></div></div>
    <ol class="pasos">
      <li><b>${numero(p.crudas)}</b>ofertas crudas</li>
      <li><b>${numero(p.sin_texto_suficiente)}</b>sin texto suficiente</li>
      <li><b>${numero(p.duplicados_exactos)}</b>duplicados exactos</li>
      <li><b>${numero(p.casi_duplicados)}</b>casi duplicados</li>
      <li><b>${numero(p.finales)}</b>ofertas finales</li>
    </ol></section>` : "";
  const vector = v.matriz ? `<section class="panel">
    <div class="panel-cabeza"><div><h2>Vectorización</h2><p>La matriz TF-IDF es dispersa; los embeddings son densos.</p></div>
      <a class="boton-secundario" href="/descargas/indices/estructura.json">Descargar estructura.json</a></div>
    <div class="rejilla-2">
      <dl class="ficha">
        <dt>Matriz TF-IDF</dt><dd>${numero(v.matriz.documentos)} × ${numero(v.matriz.dimensiones)}</dd>
        <dt>Valores no cero</dt><dd>${numero(v.matriz.valores_no_cero)} de ${numero(v.matriz.celdas_totales)}</dd>
        <dt>Densidad</dt><dd>${v.matriz.densidad_pct} %</dd>
        <dt>Vocabulario</dt><dd>${numero(v.vocabulario?.terminos)} términos</dd>
        <dt>Embeddings</dt><dd>${numero(v.embeddings?.dimensiones)} dimensiones · ${limpio(v.embeddings?.motor_vectorial || "")}</dd>
      </dl>
      <div>
        <p class="nota" style="margin-top:0">Vector de ejemplo: <b>${limpio(v.vector_ejemplo?.titulo || "")}</b></p>
        <div class="chips-tokens" style="margin-top:.4rem">${(v.vector_ejemplo?.componentes || []).map(([t, w]) => `<span data-tip="peso TF-IDF">${limpio(t)} <b>${w}</b></span>`).join("")}</div>
        <p class="nota">Las demás ${numero(v.vector_ejemplo?.dimensiones)} dimensiones valen cero: eso es la dispersión.</p>
      </div>
    </div>
  </section>` : "";
  contenedor.innerHTML = `
    <div class="cifras">
      <div class="cifra"><b>${numero(e.total)}</b><span>ofertas indexadas</span></div>
      <div class="cifra"><b>${numero(e.empresas)}</b><span>empresas distintas</span></div>
      <div class="cifra"><b>${numero(lex.terminos ?? e.vocabulario)}</b><span>términos del índice invertido</span></div>
      <div class="cifra"><b>${numero(i.dimensiones)}</b><span>dimensiones por embedding</span></div>
    </div>
    ${proceso}
    <div class="rejilla-2">
      <section class="panel"><h2>Ofertas por fuente</h2><p>Portales y API de origen.</p><div style="margin-top:.8rem">${barras(e.por_fuente, 10, "fuente")}</div></section>
      <section class="panel"><h2>Modalidad de trabajo</h2><p>Del campo original o del texto.</p><div style="margin-top:.8rem">${barras(e.por_modalidad, 5, "modalidad")}</div></section>
    </div>
    <section class="panel columnas-2"><h2>Tecnologías más solicitadas</h2><p>${numero(e.sin_tecnologias)} ofertas no mencionan ninguna del diccionario.</p><div style="margin-top:.8rem">${barras(e.tecnologias, 24, "tecnologias")}</div></section>
    <div class="rejilla-2">
      <section class="panel"><h2>Nivel de experiencia</h2><p>Según título, campo original o años solicitados.</p><div style="margin-top:.8rem">${barras(e.por_nivel, 6, "nivel")}</div></section>
      <section class="panel"><h2>Área del puesto (reglas)</h2><p>Por palabras del título y tecnologías. El clasificador de <button type="button" class="enlace" data-vista="modelos">Modelos IA</button> completa las genéricas.</p><div style="margin-top:.8rem">${barras(e.por_area, 12, "area")}</div></section>
      <section class="panel"><h2>Índice léxico</h2><p>Índice invertido en <code>lexico.json.gz</code>.</p>
        <dl class="ficha"><dt>Modelo</dt><dd>${limpio(lex.modelo || "BM25")}</dd><dt>Términos</dt><dd>${numero(lex.terminos ?? e.vocabulario)}</dd><dt>Postings</dt><dd>${numero(lex.postings)}</dd><dt>Longitud media</dt><dd>${lex.longitud_promedio ?? e.longitud_media} términos</dd><dt>Reducción</dt><dd>${limpio(c.estrategia_tokens || "")}</dd></dl></section>
      <section class="panel"><h2>Índice semántico</h2><p>Vectores en <code>vectores.npy</code>.</p>
        <dl class="ficha"><dt>Modelo</dt><dd>${limpio(i.modelo)}</dd><dt>Dimensiones</dt><dd>${numero(i.dimensiones)}</dd><dt>Búsqueda</dt><dd>${limpio(i.motor_vectorial)}</dd><dt>Peso híbrido</dt><dd>${Math.round(c.peso_semantico * 100)} % significado · ${Math.round((1 - c.peso_semantico) * 100)} % palabras</dd><dt>Re-ranqueo</dt><dd>${c.rerank ? limpio(c.modelo_reranking) : "no disponible"}</dd></dl></section>
    </div>
    ${vector}`;
}

/* ------------------------------------------------------------------ */
/* Navegación y eventos                                               */
/* ------------------------------------------------------------------ */
function aplicarTema(tema) {
  if (tema !== "claro" && tema !== "oscuro") return;
  document.documentElement.dataset.tema = tema;
  guardarPreferencia("sysjobs-tema", tema);
}
function temaActual() {
  const fijado = document.documentElement.dataset.tema;
  if (fijado) return fijado;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro";
}

async function cargarAprendizaje() {
  if (estado.aprendizaje) return;
  try {
    estado.aprendizaje = await pedir("/api/aprendizaje");
  } catch (error) {
    estado.aprendizaje = {};
    toast(error.message, "error");
  }
}

async function mostrarVista(vista) {
  if (!TITULOS[vista]) vista = "buscar";
  estado.vista = vista;
  $$(".vista").forEach((s) => (s.hidden = s.id !== "vista-" + vista));
  $$(".pestanas button").forEach((b) => b.classList.toggle("activa", b.dataset.vista === vista));
  document.title = `${TITULOS[vista]} · SysJobs`;
  cerrarFiltros();
  history.replaceState(null, "", vista === "buscar" ? location.pathname : "#" + vista);
  window.scrollTo({ top: 0 });
  if (vista === "comparar" && !$("#duelo").innerHTML.trim()) {
    const consulta = estado.q || "programador de servicios web y APIs";
    $("#consulta-comparar").value = consulta;
    comparar(consulta);
  }
  if (vista === "texto") pintarTexto();
  if (vista === "datos") cargarDatos();
  if (vista === "corpus") pintarCorpus();
  if (vista === "modelos" || vista === "evaluacion") {
    if (!estado.aprendizaje) { pintarModelos(); pintarEvaluacion(); }
    await cargarAprendizaje();
    if (vista === "modelos") pintarModelos(); else pintarEvaluacion();
  }
}

function leerResumen() {
  if (!estado.ultimo) return;
  const titulos = (estado.ultimo.resultados || []).slice(0, 4).map((r) => `${r.titulo}, ${r.empresa || "empresa no indicada"}`);
  Voz.hablar(`${$("#estado").textContent}. ${titulos.join(". ")}`, $("#escuchar-resumen"));
}
function leerTexto() {
  const r = estado.texto && estado.texto.resumen;
  if (!r) return;
  Voz.hablar(`El corpus tiene ${r.documentos} ofertas y ${r.tokens} tokens útiles. Se conservaron ${r.tipos} lemas y se eliminó el ${r.reduccion_tokens} por ciento del ruido.`, $("#escuchar-texto"));
}
function leerCorpus() {
  const c = estado.corpus;
  if (!c || !c.estadisticas) return;
  const e = c.estadisticas;
  const tecnologia = Object.entries(e.tecnologias || {})[0];
  Voz.hablar(`El corpus tiene ${e.total} ofertas de ${e.empresas} empresas. La tecnología más solicitada es ${tecnologia ? tecnologia[0] : "no disponible"}.`, $("#escuchar-corpus"));
}

function alternarFiltros() {
  const abierto = $("#panel-filtros").classList.toggle("abierto");
  $("#velo-filtros").classList.toggle("visible", abierto);
  if (abierto) $("#cerrar-filtros").focus();
}
function cerrarFiltros() {
  $("#panel-filtros").classList.remove("abierto");
  $("#velo-filtros").classList.remove("visible");
}

function filtrarPorTema(id) {
  estado.filtros = { modalidad: "", nivel: "", area: "", idioma: "", fuente: "", tema: String(id), tecnologias: [] };
  pintarFiltros();
  mostrarVista("buscar");
  buscar();
}

document.addEventListener("click", (evento) => {
  const circulo = evento.target.closest("circle[data-id]");
  if (circulo) return abrirDetalle(circulo.dataset.id);
  const boton = evento.target.closest("button, a");
  if (!boton) {
    if (evento.target === $("#detalle")) $("#detalle").close();
    return;
  }
  if (boton.dataset.vista) return mostrarVista(boton.dataset.vista);
  if (boton.dataset.modo) {
    estado.modo = boton.dataset.modo;
    $$("#modos button").forEach((b) => b.setAttribute("aria-checked", String(b === boton)));
    return buscar();
  }
  if (boton.dataset.ejemplo) {
    $("#consulta").value = estado.q = boton.dataset.ejemplo;
    return buscar();
  }
  if (boton.dataset.campo) {
    const { campo, valor } = boton.dataset;
    if (campo === "tecnologias") {
      const lista = estado.filtros.tecnologias;
      estado.filtros.tecnologias = lista.includes(valor) ? lista.filter((t) => t !== valor) : [...lista, valor];
    } else {
      estado.filtros[campo] = String(estado.filtros[campo]) === valor ? "" : valor;
    }
    pintarFiltros();
    return buscar();
  }
  if (boton.dataset.quitar) {
    const campo = boton.dataset.quitar;
    if (campo === "tecnologias") estado.filtros.tecnologias = estado.filtros.tecnologias.filter((t) => t !== boton.dataset.valor);
    else estado.filtros[campo] = "";
    pintarFiltros();
    return buscar();
  }
  if (boton.dataset.temaMapa !== undefined) {
    const id = Number(boton.dataset.temaMapa);
    estado.temaSeleccionado = estado.temaSeleccionado === id ? null : id;
    return pintarModelos();
  }
  if (boton.dataset.filtrarTema !== undefined) return filtrarPorTema(boton.dataset.filtrarTema);
  if (boton.id === "limpiar") {
    estado.filtros = { modalidad: "", nivel: "", area: "", idioma: "", fuente: "", tema: "", tecnologias: [] };
    pintarFiltros();
    return buscar();
  }
  if (boton.id === "cerrar-detalle") return $("#detalle").close();
  if (boton.id === "mostrar-filtros") return alternarFiltros();
  if (boton.id === "cerrar-filtros" || boton.id === "velo-filtros") return cerrarFiltros();
  if (boton.id === "micro") return Voz.iniciar();
  if (boton.id === "escuchar-resumen") return leerResumen();
  if (boton.id === "escuchar-texto") return leerTexto();
  if (boton.id === "escuchar-corpus") return leerCorpus();
  if (boton.classList.contains("alternar-tema")) return aplicarTema(temaActual() === "claro" ? "oscuro" : "claro");
  if (boton.id === "regenerar") return regenerar();
  if (boton.dataset.muestra !== undefined) { estado.muestra = Number(boton.dataset.muestra); return pintarTexto(); }
  if (boton.dataset.fuenteFrec) { estado.fuenteFrec = boton.dataset.fuenteFrec; return renderFrecuencias(); }
  if (boton.dataset.ngrama) { estado.ngrama = boton.dataset.ngrama; return renderNgramas(); }
  if (boton.dataset.copiar) {
    const codigo = document.getElementById(boton.dataset.copiar);
    if (codigo) navigator.clipboard?.writeText(codigo.textContent).then(() => toast("Código copiado.", "exito")).catch(() => toast("No se pudo copiar.", "error"));
    return;
  }
  if (boton.dataset.copiarDetalle !== undefined) {
    if (detalleActual) navigator.clipboard?.writeText(`${detalleActual.titulo}\n${detalleActual.empresa}\n${detalleActual.descripcion}`)
      .then(() => toast("Oferta copiada.", "exito")).catch(() => toast("No se pudo copiar.", "error"));
    return;
  }
  if (boton.dataset.leerDetalle !== undefined) {
    if (detalleActual) Voz.hablar(`${detalleActual.titulo}. ${detalleActual.empresa || ""}. ${detalleActual.descripcion || ""}`, boton);
    return;
  }
  if (boton.dataset.leerId) return hablarOferta(boton.dataset.leerId);
  if (boton.dataset.id) return abrirDetalle(boton.dataset.id);
});

document.addEventListener("keydown", (evento) => {
  const escribiendo = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
  if (evento.key === "Escape") {
    if (Voz.activo) Voz.detener();
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    cerrarFiltros();
  }
  if (evento.key === "/" && !escribiendo) {
    evento.preventDefault();
    mostrarVista("buscar");
    $("#consulta").focus();
  }
  if (!escribiendo && !evento.metaKey && !evento.ctrlKey && /^[1-7]$/.test(evento.key) && !$("#detalle").open) {
    mostrarVista(ORDEN_VISTAS[Number(evento.key) - 1]);
  }
});

window.addEventListener("hashchange", () => {
  const vista = (location.hash || "").replace("#", "") || "buscar";
  if (TITULOS[vista] && vista !== estado.vista) mostrarVista(vista);
});

$("#formulario").addEventListener("submit", (evento) => {
  evento.preventDefault();
  estado.q = $("#consulta").value.trim();
  buscar();
});
$("#consulta").addEventListener("search", () => {
  if (!$("#consulta").value) { estado.q = ""; buscar(); }
});
$("#formulario-comparar").addEventListener("submit", (evento) => {
  evento.preventDefault();
  const consulta = $("#consulta-comparar").value.trim();
  if (consulta) comparar(consulta);
});

/* ------------------------------------------------------------------ */
/* Arranque                                                           */
/* ------------------------------------------------------------------ */
(async function iniciar() {
  const [corpus, datos] = await Promise.allSettled([pedir("/api/corpus"), pedir("/api/datos")]);
  if (corpus.status === "fulfilled") {
    estado.corpus = corpus.value;
    estado.texto = corpus.value.texto || null;
    $("#riel-estado").textContent = `${numero(corpus.value.estadisticas?.total)} ofertas`;
    if (!corpus.value.rerank) {
      estado.modo = "hibrido";
      const ia = $('#modos [data-modo="rerank"]');
      ia.hidden = true;
      $('#modos [data-modo="hibrido"]').setAttribute("aria-checked", "true");
    }
  } else {
    $("#riel-estado").textContent = "sin conexión";
    toast(corpus.reason.message, "error");
  }
  if (datos.status === "fulfilled") estado.datos = datos.value;
  pintarFiltros();
  const vista = (location.hash || "").replace("#", "");
  if (TITULOS[vista] && vista !== "buscar") mostrarVista(vista);
  buscar();
})();
