"""Agrupamiento no supervisado de ofertas en temas.

Se comparan cuatro configuraciones:
  * K-Means sobre embeddings del texto completo (los del índice semántico)
  * K-Means sobre embeddings del "perfil" (título + tecnologías)  <- final
  * K-Means sobre TF-IDF reducido con SVD (LSA)
  * Aglomerativo (Ward) sobre embeddings del perfil
Con el texto completo los grupos se forman por idioma y por el texto
corporativo de cada empresa; con el perfil se forman por tipo de puesto.
El número de grupos se elige con el coeficiente de silueta y cada grupo se
nombra con sus términos más distintivos (c-TF-IDF sobre lemas).
"""
import json
from collections import Counter

import numpy as np
from sklearn.cluster import AgglomerativeClustering, KMeans
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import CountVectorizer, TfidfVectorizer
from sklearn.manifold import TSNE
from sklearn.metrics import (adjusted_rand_score, calinski_harabasz_score, davies_bouldin_score,
                             normalized_mutual_info_score, silhouette_score)
from sklearn.preprocessing import normalize

import config
from aprendizaje import modelos
from procesamiento import almacen
from procesamiento.limpieza import tokenizar

VACIOS_TEMA = {"experience", "experiencia", "team", "equipo", "work", "trabajo", "company", "empresa", "role",
               "job", "skill", "year", "ano", "you", "we", "our", "will", "new", "work", "position", "puesto",
               "wir", "sie", "und", "ihr", "ihre", "unser", "fur", "mit", "bei", "eine", "auf", "als", "oder",
               "senior", "junior", "engineer", "ingeniero", "m/w/d", "w/m/d", "d/f/m", "lead", "sr", "jr", "mid",
               "developer", "desarrollador", "remote", "remoto", "hybrid", "hibrido", "staff", "principal"}


def _tokens(texto):
    return [t for t in tokenizar(texto, "lema") if t not in VACIOS_TEMA and len(t) > 2]


def _metricas(X, etiquetas, referencia):
    return {
        "silueta": round(float(silhouette_score(X, etiquetas, metric="cosine")), 4),
        "davies_bouldin": round(float(davies_bouldin_score(X, etiquetas)), 4),
        "calinski_harabasz": round(float(calinski_harabasz_score(X, etiquetas)), 1),
        "nmi_area": round(float(normalized_mutual_info_score(referencia, etiquetas)), 4),
        "ari_area": round(float(adjusted_rand_score(referencia, etiquetas)), 4),
    }


def _terminos_distintivos(textos, etiquetas, k, n=6):
    """c-TF-IDF: cada grupo es un 'documento' y se pondera contra el resto."""
    contador = CountVectorizer(analyzer=_tokens, min_df=3)
    matriz = contador.fit_transform(textos)
    vocabulario = np.array(contador.get_feature_names_out())
    por_grupo = np.vstack([np.asarray(matriz[etiquetas == g].sum(axis=0)).ravel() for g in range(k)])
    tf = por_grupo / np.maximum(por_grupo.sum(axis=1, keepdims=True), 1)
    idf = np.log(1 + por_grupo.sum() / np.maximum(por_grupo.sum(axis=0), 1))
    pesos = tf * idf
    return [vocabulario[np.argsort(-fila)[:n]].tolist() for fila in pesos]


def agrupar():
    ofertas = almacen.cargar()
    meta = json.loads(config.INDICE_META.read_text(encoding="utf-8"))
    posicion = {i: p for p, i in enumerate(meta["ids"])}
    completo = np.load(config.INDICE_VECTORES)[[posicion[o["id"]] for o in ofertas]]
    perfiles = [f"{o['titulo']}. " + ", ".join(o["tecnologias"][:8]) for o in ofertas]
    # Sin Sentence-Transformers (instalación mínima) se agrupan los vectores del índice semántico.
    embeddings = modelos.codificar(perfiles) if modelos.disponible() and meta.get("backend") == "sbert" else completo
    textos = [f"{o['titulo']} {o['titulo']} {o['descripcion']}" for o in ofertas]
    referencia = [o["area"] for o in ofertas]

    tfidf = TfidfVectorizer(analyzer=_tokens, sublinear_tf=True, min_df=2).fit_transform(textos)
    lsa = normalize(TruncatedSVD(n_components=100, random_state=config.SEMILLA).fit_transform(tfidf))

    minimo, maximo = config.RANGO_GRUPOS
    curva = []
    for k in range(minimo, maximo + 1):
        etiquetas = KMeans(k, n_init=10, random_state=config.SEMILLA).fit_predict(embeddings)
        curva.append({"k": k, "silueta": round(float(silhouette_score(embeddings, etiquetas, metric="cosine")), 4)})
    k = max(curva, key=lambda c: c["silueta"])["k"]
    print(f"  k elegido por silueta: {k}")

    configuraciones = [
        ("K-Means", "Embeddings del texto completo", completo, KMeans(k, n_init=10, random_state=config.SEMILLA), False),
        ("K-Means", "Embeddings del perfil (título + tecnologías)", embeddings,
         KMeans(k, n_init=10, random_state=config.SEMILLA), True),
        ("K-Means", "TF-IDF + LSA (100 dim.)", lsa, KMeans(k, n_init=10, random_state=config.SEMILLA), False),
        ("Aglomerativo (Ward)", "Embeddings del perfil (título + tecnologías)", embeddings,
         AgglomerativeClustering(k, linkage="ward"), False),
    ]
    comparacion, final = [], None
    for algoritmo, representacion, X, modelo, elegido in configuraciones:
        etiquetas = modelo.fit_predict(X)
        comparacion.append({"algoritmo": algoritmo, "representacion": representacion, "k": k, "elegido": elegido,
                            **_metricas(X, etiquetas, referencia)})
        print(f"  {algoritmo:<20} {representacion:<46} silueta={comparacion[-1]['silueta']:.3f} "
              f"NMI={comparacion[-1]['nmi_area']:.3f}")
        if elegido:
            final = etiquetas

    terminos = _terminos_distintivos([f"{o['titulo']} {' '.join(o['tecnologias'])}" for o in ofertas], final, k)
    proyeccion = TSNE(n_components=2, perplexity=30, init="pca", random_state=config.SEMILLA,
                      metric="cosine").fit_transform(embeddings)
    proyeccion = (proyeccion - proyeccion.min(axis=0)) / np.ptp(proyeccion, axis=0)

    grupos = []
    for g in range(k):
        miembros = [o for o, e in zip(ofertas, final) if e == g]
        centro = embeddings[final == g].mean(axis=0)
        cercanos = np.argsort(-(embeddings[final == g] @ centro))[:4]
        areas = Counter(o["area"] for o in miembros).most_common(3)
        tecnologias = Counter(t for o in miembros for t in o["tecnologias"]).most_common(6)
        grupos.append({
            "id": g,
            "nombre": " · ".join(terminos[g][:3]),
            "terminos": terminos[g],
            "tamano": len(miembros),
            "areas": [{"area": a, "n": n} for a, n in areas],
            "tecnologias": [{"tecnologia": t, "n": n} for t, n in tecnologias],
            "idiomas": dict(Counter(o["idioma"] for o in miembros)),
            "representativas": [{"id": miembros[i]["id"], "titulo": miembros[i]["titulo"]} for i in cercanos],
        })

    salida = {
        "k": k,
        "criterio": "Coeficiente de silueta (distancia coseno) con K-Means sobre embeddings del perfil",
        "nota": "La silueta se mide en el espacio de cada representación; NMI y ARI contra el área (reglas) sí son comparables entre configuraciones.",
        "curva_silueta": curva,
        "comparacion": comparacion,
        "grupos": sorted(grupos, key=lambda g: -g["tamano"]),
        "puntos": [{"id": o["id"], "x": round(float(x), 4), "y": round(float(y), 4), "grupo": int(e),
                    "titulo": o["titulo"], "area": o["area"]}
                   for o, (x, y), e in zip(ofertas, proyeccion, final)],
        "proyeccion": "t-SNE (2 dimensiones) de los embeddings del perfil (384 dimensiones)",
    }
    config.APRENDIZAJE.mkdir(parents=True, exist_ok=True)
    config.AGRUPAMIENTO.write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Grupos: {k}. Guardado en {config.AGRUPAMIENTO}")
    return salida
