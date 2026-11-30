# SysJobs

Buscador semántico de vacantes y residencias profesionales para el área de
Ingeniería en Sistemas. El proyecto cubre el ciclo completo de recuperación de
información: acopio, limpieza y normalización del texto, análisis lingüístico,
indexación léxica y vectorial, evaluación y una interfaz web.

La interfaz está en español y los datos pueden estar en español, inglés, alemán
o francés. El corpus incluido tiene **467 ofertas** procesadas.

## Características

- Acopio automatizado de Get on Board, Remotive, Arbeitnow y Computrabajo, más
  carga manual desde CSV.
- Limpieza de HTML, URLs, correos, emojis, signos y números; normalización
  Unicode, tokenización y palabras vacías en español, inglés, alemán y francés.
- Lematización y derivación (stemming) con reglas propias de español e inglés,
  sin depender de spaCy ni NLTK.
- Estadísticas de contenido: frecuencias, vocabulario, hapax, diversidad léxica,
  n-gramas (bigramas y trigramas), nube de palabras y muestras del pipeline.
- Búsqueda léxica BM25, búsqueda semántica con embeddings multilingües (384
  dimensiones) y ranking híbrido ponderado.
- Vectorización explícita: matriz TF-IDF dispersa (CSR), vocabulario con IDF,
  índice invertido y embeddings densos.
- Exportación del mismo corpus a CSV, JSON, JSONL, SQLite normalizado y
  documentos listos para MongoDB.
- **Aprendizaje automático**: clasificador supervisado del área (Naive Bayes,
  regresión logística, SVM, embeddings y zero-shot comparados con validación
  cruzada) y agrupamiento en temas con K-Means (silueta, NMI, ARI, t-SNE).
- **Modelos de lenguaje preentrenados**: bi-encoder multilingüe para embeddings y
  un cross-encoder que reordena los mejores resultados (modo "IA").
- **Evaluación por versiones**: experimento que mide cuánto mejora o empeora cada
  técnica de procesamiento de texto, con prueba de Wilcoxon por consulta.
- Interfaz con siete vistas (Buscar, Comparar, Modelos IA, Evaluación, Texto,
  Datos, Corpus), tema claro y oscuro, filtros con conteos, ofertas similares y
  dictado/lectura por voz con la Web Speech API.

## Requisitos

- Python 3.10, 3.11 o 3.12.
- Windows, macOS o Linux.
- ~3 GB libres si se instala la versión completa (PyTorch).
- Conexión a internet solo para instalar dependencias, hacer acopio y descargar
  el modelo de embeddings la primera vez.

```powershell
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
```

Si la versión completa falla, `requirements-minimo.txt` instala todo lo necesario
para trabajar con LSA y NumPy en lugar de Sentence-Transformers y FAISS.

## Inicio rápido

```powershell
python main.py demo        # corpus sintético para probar sin internet
python main.py construir   # procesar + analizar + indexar + evaluar
python main.py web         # http://127.0.0.1:5000
```

Con datos reales:

```powershell
python main.py acopio      # recolecta de las fuentes configuradas
python main.py construir   # pipeline completo
python main.py web
```

También puede ejecutarse cada etapa por separado:

| Comando | Qué hace | Salidas principales |
| --- | --- | --- |
| `python main.py acopio` | Recolecta ofertas nuevas | `data/crudo/<fuente>/...` |
| `python main.py procesar` | Limpia, extrae entidades, deduplica y guarda | `data/procesado/ofertas.csv`, `sysjobs.db`, JSON, JSONL |
| `python main.py analizar` | Estadísticas del corpus y del texto | `data/analisis/estadisticas.json`, `texto.json` |
| `python main.py indexar` | Índice BM25, embeddings, FAISS y TF-IDF | `data/indices/*` |
| `python main.py clasificar` | Entrena y compara clasificadores de área | `data/aprendizaje/clasificacion.json`, `predicciones.json` |
| `python main.py agrupar` | Descubre temas con K-Means y proyecta con t-SNE | `data/aprendizaje/agrupamiento.json` |
| `python main.py aprender` | Clasificar + agrupar | Todo lo anterior |
| `python main.py evaluar` | Métricas de los cuatro modos de búsqueda | `data/evaluacion/resultados.json` |
| `python main.py versiones` | Experimento: qué técnica mejoró o empeoró la búsqueda | `data/evaluacion/versiones.json` |
| `python main.py exportar` | Regenera todos los formatos desde SQLite | CSV, JSON, JSONL y `data/no_relacional/*` |
| `python main.py construir` | Ejecuta procesar, analizar, indexar, aprender, evaluar y versiones | Todo lo anterior |
| `python main.py todo` | Acopio + construir | Todo lo anterior |
| `python main.py buscar "python remoto"` | Búsqueda desde la terminal | Resultados en consola |
| `python main.py web` | Servidor Flask | `http://127.0.0.1:5000` |

Opciones útiles:

```powershell
python main.py acopio --fuentes getonboard remotive --limite 150
python main.py buscar "ingeniero de apis" --modo semantico -k 5
python main.py web --puerto 8000
```

## Flujo de datos

```text
data/crudo/*.json
      │
      ├─ limpieza de HTML, normalización y tokenización
      ├─ entidades: tecnologías, modalidad, nivel, área e idioma
      ├─ duplicados exactos y casi duplicados (TF-IDF + coseno)
      ▼
data/procesado/  →  CSV · JSON · JSONL · SQLite · documentos MongoDB
      │
      ├─ estadísticas y análisis de texto
      ├─ índice invertido BM25
      ├─ matriz TF-IDF dispersa + vocabulario
      └─ embeddings densos + FAISS
      ▼
Buscador web (léxico / semántico / híbrido)
```

## Preprocesamiento del texto

El mismo recorrido se aplica a las ofertas y a la consulta:

1. **Limpieza**: se quita HTML, scripts, URLs, correos, emojis, signos y números
   sueltos, conservando términos técnicos como `c++`, `c#`, `node.js` y `.net`.
2. **Normalización**: minúsculas, Unicode NFC/NFD y eliminación de acentos.
3. **Tokenización**: separación en palabras con longitud mínima configurable.
4. **Palabras vacías**: listas en español, inglés, alemán y francés.
5. **Lematización**: diccionarios de formas irregulares y reglas de plural,
   género y conjugación para español e inglés.
6. **Derivación**: raíz más agresiva para agrupar variantes de una misma palabra.
7. **N-gramas**: bigramas y trigramas consecutivos para detectar expresiones.

La estrategia de indexación se controla en `config.py` con `ESTRATEGIA_TOKENS`
(`lema`, `derivada` o `palabra`). Desde la tercera entrega el índice usa
`derivada`: en el experimento por versiones las raíces dieron nDCG@10 de 0.545
contra 0.480 de los lemas (los lemas incluso quedaron por debajo de no reducir). En la corrida incluida se obtuvieron 189,141
tokens útiles, 15,648 lemas distintos y una reducción de ruido del 32.7 %.

## Vectorización e índices

- `data/indices/lexico.json.gz`: índice invertido `término → [[documento, frecuencia]]`
  con IDF y longitudes de documento para BM25.
- `data/indices/matriz_tfidf.npz`: matriz CSR de 467 × 15,693 con 119,430 valores
  no cero (densidad 1.63 %).
- `data/indices/vocabulario.json.gz`: término, índice, frecuencia documental e IDF.
- `data/indices/vectores.npy`: embeddings densos de 467 × 384, normalizados L2.
- `data/indices/vectorial.faiss`: índice `IndexFlatIP` para similitud coseno.
- `data/indices/estructura.json`: resumen legible de todas las estructuras, con un
  vector de ejemplo y los componentes de mayor peso.

`data/indices/estructura.json` es la vista recomendada para explicar cómo una
oferta se convierte en una fila de números: incluye dimensiones, densidad, valores
no cero y los términos con mayor peso TF-IDF.

## Formatos de datos

| Formato | Archivo | Uso |
| --- | --- | --- |
| CSV | `data/procesado/ofertas.csv` | Hojas de cálculo, Excel, pandas |
| JSON | `data/procesado/ofertas.json` | APIs y documentos anidados |
| JSONL | `data/procesado/ofertas.jsonl` | Carga masiva y streaming |
| SQLite | `data/procesado/sysjobs.db` | Modelo relacional normalizado |
| MongoDB | `data/no_relacional/*.json(l)` | Colecciones documentales |

El modelo relacional tiene cinco tablas (`fuentes`, `empresas`, `tecnologias`,
`ofertas`, `oferta_tecnologia`) y la vista `vista_ofertas` que reconstruye cada
oferta con su fuente, empresa y tecnologías.

El modelo no relacional incluye `ofertas.jsonl`, `empresas.json`, `fuentes.json`,
`tecnologias.json`, un `importar_mongo.py` opcional y un `README.txt` con consultas
de ejemplo.

```powershell
# SQLite
sqlite3 data/procesado/sysjobs.db
SELECT * FROM vista_ofertas LIMIT 5;

# MongoDB (opcional)
pip install pymongo
python data/no_relacional/importar_mongo.py --drop
```

## Interfaz web

- **Buscar**: consulta en lenguaje natural, cuatro modos de orden (IA, híbrido,
  significado, palabras), filtros por modalidad, nivel, tema, área, tecnología,
  idioma y fuente, dictado por micrófono y un panel de detalle que explica por
  qué aparece cada oferta y sugiere ofertas similares.
- **Comparar**: rankings léxico, semántico y final con re-ranqueo lado a lado.
- **Modelos IA**: comparación de clasificadores, matriz de confusión, desempeño
  por clase, mapa de temas (t-SNE) y modelos preentrenados usados.
- **Evaluación**: nDCG por versión, efecto de cada técnica con prueba de
  Wilcoxon, métricas completas, resultados por consulta e historial de entregas.
- **Texto**: pipeline paso a paso, comparación antes/después, frecuencias, nube de
  lemas, n-gramas y ejemplos de lematización/derivación.
- **Datos**: tamaños, descargas, esquema relacional, documento de ejemplo,
  consultas listas y regeneración de exportaciones.
- **Corpus**: embudo de limpieza, distribución por fuente/modalidad/nivel/área,
  tecnologías, índice léxico, índice semántico y vectorización.

La voz usa las APIs del navegador: `SpeechRecognition` para dictar la consulta y
`speechSynthesis` para escuchar ofertas y resúmenes. Funciona mejor en Chrome o
Edge y requiere permisos de micrófono. No se envía audio al servidor.

Atajos: `1`–`7` cambian de vista, `/` enfoca el buscador y `Esc` cierra el detalle,
los filtros o detiene la lectura.

## API REST

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/` | Interfaz web |
| GET | `/api/buscar` | `q`, `modo` (`rerank`, `hibrido`, `semantico`, `lexico`), `k`, `modalidad`, `nivel`, `area`, `idioma`, `fuente`, `tema`, `tecnologias` |
| GET | `/api/comparar?q=` | Comparación léxico vs semántico vs final |
| GET | `/api/oferta/<id>` | Detalle, área predicha, tema y ofertas similares |
| GET | `/api/aprendizaje` | Clasificación, agrupamiento, versiones y evaluación |
| GET | `/api/corpus` | Estadísticas, índices, evaluación, texto y vectorización |
| GET | `/api/texto` | Análisis de texto |
| GET | `/api/vectorizacion` | Resumen de la matriz TF-IDF y embeddings |
| GET | `/api/datos` | Inventario de archivos, esquema y comandos |
| POST | `/api/exportar` | Regenera CSV, JSON, JSONL, SQLite y MongoDB |
| GET | `/descargas/<grupo>/<archivo>` | Descarga de un archivo generado |

## Estructura del proyecto

```text
sysjobs/
├─ main.py                 comandos de terminal
├─ config.py               rutas, parámetros y fuentes
├─ acopio/                 recolectores por portal
├─ procesamiento/          limpieza, lematización, entidades, estadísticas y exportación
├─ indexacion/             BM25, embeddings, FAISS y vectorización TF-IDF
├─ aprendizaje/            clasificación, agrupamiento y modelos preentrenados
├─ busqueda/               motor híbrido, re-ranqueo y detalle de ofertas
├─ evaluacion/             consultas, métricas, resultados y experimento por versiones
├─ web/                    Flask, plantilla, CSS y JavaScript
└─ data/
   ├─ crudo/               ofertas originales en JSON
   ├─ procesado/           CSV, JSON, JSONL y SQLite
   ├─ analisis/            estadísticas y texto
   ├─ indices/             índices léxico, semántico y TF-IDF
   ├─ no_relacional/       documentos para MongoDB
   ├─ aprendizaje/         modelos entrenados, predicciones y temas
   └─ evaluacion/          métricas, versiones e historial de avances
```

## Aprendizaje automático

### Clasificación del área (`aprendizaje/clasificacion.py`)

Las reglas de `procesamiento/entidades.py` asignan el área con palabras del
título; 144 de 467 ofertas quedan como "otra" o "desarrollo general". Con las
320 ofertas etiquetadas se entrenan modelos que solo ven la **descripción**, para
que tengan que aprender del contenido en vez de copiar la regla. Validación
cruzada estratificada de 5 pliegues:

| Modelo | Representación | Exactitud | F1-macro |
| --- | --- | --- | --- |
| Clase mayoritaria (línea base) | — | 0.481 | 0.081 |
| Naive Bayes | TF-IDF lemas | 0.575 | 0.383 |
| **Regresión logística** | **TF-IDF lemas** | **0.725** | **0.583** |
| SVM lineal | TF-IDF sin lematizar | 0.731 | 0.574 |
| SVM lineal | TF-IDF lemas | 0.731 | 0.557 |
| Regresión logística | Embeddings preentrenados | 0.569 | 0.454 |
| Zero-shot (sin entrenamiento) | Embeddings preentrenados | 0.409 | 0.307 |

El mejor modelo se reentrena con todo y clasifica el corpus: 48 de las 144 ofertas
sin área reciben una con confianza ≥ 50 %, que aparece en la interfaz como `IA`.

### Agrupamiento en temas (`aprendizaje/agrupamiento.py`)

K-Means con k elegido por silueta (k = 9). Con los embeddings del texto completo
los grupos se formaban por idioma y por el texto corporativo de cada empresa
(NMI con el área 0.131); con embeddings del perfil (título + tecnologías) los
grupos corresponden a tipos de puesto (NMI 0.366). Cada tema se nombra con sus
términos más distintivos (c-TF-IDF) y se proyecta en 2D con t-SNE.

### Modelos preentrenados

- `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`: embeddings para
  la búsqueda semántica, ofertas similares, agrupamiento y zero-shot.
- `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`: reordena los 30 mejores
  candidatos del modo híbrido (modo `rerank`, "IA" en la interfaz). Si
  sentence-transformers no está instalado, el modo se desactiva solo.

## Evaluación

`python main.py evaluar` ejecuta 28 consultas de prueba (27 con documentos
relevantes) en los cuatro modos y mide precisión, recall, MAP y nDCG@10. Los
juicios de relevancia son automáticos: una oferta cuenta como relevante si sus
campos extraídos cumplen los criterios de `evaluacion/consultas.json`.

`python main.py versiones` evalúa, con las mismas consultas, versiones
acumulativas del buscador y compara cada paso consulta por consulta:

| Versión | Técnica | nDCG@10 | Cambio |
| --- | --- | --- | --- |
| v0 | Búsqueda literal, sin PLN | 0.247 | — |
| v1 | BM25 + limpieza y palabras vacías | 0.504 | +104 % (p = 0.001) |
| v2 | + lematización | 0.480 | **−4.7 %** (p = 0.006) |
| v3 | derivación en lugar de lemas | 0.545 | +13.5 % |
| v4 | Semántico (embeddings) | 0.439 | −19.5 % frente a v3 |
| v5 | Híbrido con lemas (avance 2) | 0.527 | — |
| v6 | Híbrido con derivación | 0.565 | +7.2 % |
| v7 | Híbrido + re-ranqueo (actual) | 0.584 | +3.3 % (p = 0.78) |

De la versión anterior (v5) a la actual (v7) el nDCG@10 sube 10.8 %: mejora en
13 consultas y empeora en 9 (Wilcoxon p = 0.16, todavía no significativo). La
lematización empeoró la búsqueda y por eso el índice ahora usa raíces.

Las métricas sirven para comparar estrategias entre sí, no como una medida
absoluta de calidad. El peso del re-ranqueo y la estrategia de tokens se
eligieron con estas mismas consultas, así que conviene confirmarlos con
consultas nuevas o con una muestra etiquetada a mano.

## Notas y limitaciones

- Sin Sentence-Transformers o FAISS el sistema sigue funcionando con LSA y NumPy;
  la vista Corpus indica qué backend se usó realmente.
- LinkedIn y OCC no se automatizan por restricciones de sus términos o por cargar
  las ofertas con JavaScript. Se pueden integrar por `data/manual`.
- El dictado por voz depende del navegador y de una conexión a internet en algunos
  navegadores; la lectura en voz alta usa las voces instaladas en el sistema.
- El texto se guarda en UTF-8. Algunas terminales de Windows muestran mal los
  acentos, pero los archivos y la interfaz son correctos.

## Documentación adicional

- `LEEME_PASOS.txt`: instalación y ejecución paso a paso.
- `EXPLICACION.txt`: qué hace cada archivo y las decisiones de diseño.
