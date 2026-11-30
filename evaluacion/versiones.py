"""Experimento: ¿cuánto mejora (o empeora) cada técnica de procesamiento de texto?

Se evalúan, con las mismas consultas y los mismos juicios de relevancia, una
serie de versiones acumulativas del buscador, desde una búsqueda literal sin
procesamiento de lenguaje natural hasta el modo híbrido con re-ranqueo por un
modelo de lenguaje preentrenado. También se reportan los resultados guardados
de los avances anteriores del proyecto.
"""
import json
import re
from collections import Counter

from scipy.stats import wilcoxon

import config
from busqueda.motor import Motor
from evaluacion.evaluar import cumple
from evaluacion.metricas import ndcg_k, precision_k, precision_promedio, recall_k
from indexacion.construir import texto_lexico
from indexacion.lexico import IndiceLexico

METRICAS = ("precision", "recall", "map", "ndcg")
CONSULTAS_ORIGINALES = 14  # las primeras del archivo existían en el avance 2


class BusquedaLiteral:
    """Versión sin PLN: minúsculas, separación por espacios y conteo de coincidencias."""

    def __init__(self, ofertas):
        self.ids = list(ofertas)
        self.bolsas = [Counter(re.split(r"\s+", f"{o['titulo']} {o['descripcion']}".lower())) for o in ofertas.values()]

    def ranking(self, consulta):
        palabras = consulta.lower().split()
        puntajes = [(i, sum(b[p] for p in palabras)) for i, b in zip(self.ids, self.bolsas)]
        return [i for i, p in sorted(puntajes, key=lambda par: (-par[1], par[0])) if p > 0]


def _medir(ranking, relevantes, k):
    return {
        "precision": precision_k(ranking, relevantes, k),
        "recall": recall_k(ranking, relevantes, k),
        "map": precision_promedio(ranking, relevantes),
        "ndcg": ndcg_k(ranking, relevantes, k),
    }


def _promedio(filas):
    return {m: round(sum(f[m] for f in filas) / len(filas), 4) for m in METRICAS} if filas else {}


def _comparar(nombre_a, nombre_b, por_consulta, consultas):
    a = [por_consulta[nombre_a][c]["ndcg"] for c in consultas]
    b = [por_consulta[nombre_b][c]["ndcg"] for c in consultas]
    diferencias = [y - x for x, y in zip(a, b)]
    mejora = sum(d > 1e-9 for d in diferencias)
    empeora = sum(d < -1e-9 for d in diferencias)
    try:
        p = float(wilcoxon(a, b).pvalue) if mejora + empeora else 1.0
    except ValueError:
        p = 1.0
    return {
        "de": nombre_a, "a": nombre_b,
        "ndcg_antes": round(sum(a) / len(a), 4), "ndcg_despues": round(sum(b) / len(b), 4),
        "cambio_relativo": round((sum(b) - sum(a)) / sum(a) * 100, 1) if sum(a) else None,
        "mejora": mejora, "empeora": empeora, "igual": len(a) - mejora - empeora,
        "p_wilcoxon": round(p, 4),
    }


def evaluar_versiones():
    motor = Motor()
    k = config.CORTE_EVALUACION
    consultas = json.loads(config.CONSULTAS_EVALUACION.read_text(encoding="utf-8"))
    ids = list(motor.lexico.ids)
    textos = [texto_lexico(motor.ofertas[i]) for i in ids]
    literal = BusquedaLiteral({i: motor.ofertas[i] for i in ids})
    indices = {e: IndiceLexico(e).construir(ids, textos) for e in ("palabra", "lema", "derivada")}
    lexico_actual = motor.lexico

    def bm25(estrategia):
        return lambda q: [i for i, _ in indices[estrategia].buscar(q)]

    def con_lexico(estrategia, modo):
        def funcion(q):
            motor.lexico = indices[estrategia]
            try:
                return [i for i, *_ in motor.ranking(q, modo)]
            finally:
                motor.lexico = lexico_actual
        return funcion

    versiones = [
        ("v0", "Búsqueda literal", "Sin PLN: minúsculas y conteo de palabras", literal.ranking),
        ("v1", "BM25 + limpieza", "Limpieza, normalización y palabras vacías", bm25("palabra")),
        ("v2", "BM25 + lematización", "Lo anterior + lemas (léxico de los avances 1 y 2)", bm25("lema")),
        ("v3", "BM25 + derivación", "Raíces (stemming) en lugar de lemas", bm25("derivada")),
        ("v4", "Semántico", "Embeddings preentrenados multilingües",
         lambda q: [i for i, *_ in motor.ranking(q, "semantico")]),
        ("v5", "Híbrido (lemas)", "BM25 con lemas + embeddings: versión anterior (avance 2)", con_lexico("lema", "hibrido")),
        ("v6", "Híbrido (derivación)", "BM25 con raíces + embeddings", con_lexico("derivada", "hibrido")),
    ]
    if motor.rerank_disponible:
        versiones.append(("v7", "Híbrido + re-ranqueo", "Cross-encoder preentrenado sobre los 30 mejores: versión actual",
                          con_lexico("derivada", "rerank")))

    evaluables = []
    for posicion, entrada in enumerate(consultas):
        relevantes = {i for i, o in motor.ofertas.items() if cumple(o, entrada["criterios"])}
        if relevantes:
            evaluables.append((posicion, entrada["consulta"], relevantes))

    por_consulta = {}
    for clave, nombre, _, funcion in versiones:
        por_consulta[clave] = {consulta: _medir(funcion(consulta), relevantes, k)
                               for _, consulta, relevantes in evaluables}
        print(f"  {clave} {nombre:<24} nDCG@{k}={_promedio(list(por_consulta[clave].values()))['ndcg']:.3f}")

    todas = [c for _, c, _ in evaluables]
    originales = [c for p, c, _ in evaluables if p < CONSULTAS_ORIGINALES]
    claves = [v[0] for v in versiones]
    resultado = {
        "corte": k,
        "consultas": len(todas),
        "consultas_originales": len(originales),
        "versiones": [{
            "clave": clave, "nombre": nombre, "descripcion": descripcion,
            "promedio": _promedio([por_consulta[clave][c] for c in todas]),
            "promedio_originales": _promedio([por_consulta[clave][c] for c in originales]),
        } for clave, nombre, descripcion, _ in versiones],
        "pasos": [_comparar(a, b, por_consulta, todas) for a, b in zip(claves, claves[1:])],
        "global": _comparar(claves[0], claves[-1], por_consulta, todas),
        "anterior_vs_actual": _comparar("v5", claves[-1], por_consulta, todas),
        "detalle": [{
            "consulta": c, "relevantes": len(r),
            "ndcg": {clave: round(por_consulta[clave][c]["ndcg"], 4) for clave in claves},
        } for _, c, r in evaluables],
        "historial": _historial(),
    }
    config.EVALUACION.mkdir(parents=True, exist_ok=True)
    config.RESULTADOS_VERSIONES.write_text(json.dumps(resultado, ensure_ascii=False, indent=2), encoding="utf-8")
    g = resultado["global"]
    print(f"De {g['de']} a {g['a']}: nDCG {g['ndcg_antes']:.3f} -> {g['ndcg_despues']:.3f} "
          f"({g['cambio_relativo']:+.1f} %), mejora en {g['mejora']}, empeora en {g['empeora']}, p={g['p_wilcoxon']}")
    print(f"Guardado en {config.RESULTADOS_VERSIONES}")
    return resultado


def _historial():
    """Resultados que se guardaron en cada avance (corpus y consultas de ese momento)."""
    filas = []
    for nombre, archivo in (("Avance 1", "avance1.json"), ("Avance 2", "avance2.json")):
        ruta = config.HISTORIAL_EVALUACION / archivo
        if ruta.exists():
            datos = json.loads(ruta.read_text(encoding="utf-8"))
            filas.append({"version": nombre, "documentos": datos.get("documentos"),
                          "consultas": datos.get("consultas_evaluadas"), "promedio": datos.get("promedio", {})})
    if config.RESULTADOS_EVALUACION.exists():
        datos = json.loads(config.RESULTADOS_EVALUACION.read_text(encoding="utf-8"))
        filas.append({"version": "Actual", "documentos": datos.get("documentos"),
                      "consultas": datos.get("consultas_evaluadas"), "promedio": datos.get("promedio", {})})
    return filas
