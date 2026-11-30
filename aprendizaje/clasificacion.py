"""Clasificación supervisada del área de cada oferta.

Las etiquetas de entrenamiento provienen de las reglas aplicadas al TÍTULO
(procesamiento/entidades.py). Los modelos solo ven la DESCRIPCIÓN, de modo que
deben aprender del contenido y no pueden copiar la regla. Después el mejor
modelo se usa para asignar un área a las ofertas que las reglas dejaron como
"otra" o "desarrollo general".
"""
import json
import time
from collections import Counter

import joblib
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.dummy import DummyClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import make_pipeline
from sklearn.svm import LinearSVC

import config
from aprendizaje import modelos
from procesamiento import almacen
from procesamiento.limpieza import tokenizar

SIN_ETIQUETA = ("otra", "desarrollo general")

# Descripciones de cada clase para la clasificación "zero-shot" con el modelo preentrenado.
DESCRIPCION_CLASES = {
    "backend": "Desarrollo backend: APIs REST, microservicios, servidores, bases de datos y lógica de negocio del lado del servidor.",
    "frontend": "Desarrollo frontend: interfaces web, HTML, CSS, JavaScript, React, Angular o Vue y experiencia de usuario.",
    "fullstack": "Desarrollo full stack: frontend y backend a la vez, aplicaciones web completas.",
    "movil": "Desarrollo de aplicaciones móviles para Android e iOS con Kotlin, Swift, Flutter o React Native.",
    "datos": "Ciencia e ingeniería de datos: análisis, inteligencia de negocio, machine learning, ETL, SQL y modelos predictivos.",
    "devops": "DevOps e infraestructura en la nube: AWS, Azure, Kubernetes, Docker, CI/CD, automatización y SRE.",
    "qa": "Aseguramiento de calidad: pruebas de software, testing manual y automatizado, Selenium y Cypress.",
    "seguridad": "Ciberseguridad: protección de sistemas, análisis de vulnerabilidades, pentesting y seguridad de la información.",
    "soporte": "Soporte técnico, mesa de ayuda, redes y administración de equipos.",
}


def _tokens_lema(texto):
    return tokenizar(texto, "lema")


def _tokens_palabra(texto):
    return tokenizar(texto, "palabra")


def _tfidf(analizador):
    return TfidfVectorizer(analyzer=analizador, sublinear_tf=True, min_df=2)


def _svm():
    return CalibratedClassifierCV(LinearSVC(class_weight="balanced", random_state=config.SEMILLA), cv=3)


def candidatos():
    """(nombre, representación, fábrica del estimador, usa embeddings)."""
    return [
        ("Clase mayoritaria (línea base)", "—", lambda: DummyClassifier(strategy="most_frequent"), False),
        ("Naive Bayes", "TF-IDF lemas", lambda: make_pipeline(_tfidf(_tokens_lema), ComplementNB()), False),
        ("Regresión logística", "TF-IDF lemas",
         lambda: make_pipeline(_tfidf(_tokens_lema), LogisticRegression(max_iter=3000, C=10, class_weight="balanced")), False),
        ("SVM lineal", "TF-IDF sin lematizar", lambda: make_pipeline(_tfidf(_tokens_palabra), _svm()), False),
        ("SVM lineal", "TF-IDF lemas", lambda: make_pipeline(_tfidf(_tokens_lema), _svm()), False),
        ("Regresión logística", "Embeddings preentrenados",
         lambda: LogisticRegression(max_iter=3000, C=10, class_weight="balanced"), True),
    ]


def embeddings_descripciones(ofertas):
    """Embeddings de la descripción (sin título) con caché en disco."""
    ids = [o["id"] for o in ofertas]
    ruta_ids = config.EMBEDDINGS_DESCRIPCION.with_suffix(".ids.json")
    if config.EMBEDDINGS_DESCRIPCION.exists() and ruta_ids.exists():
        if json.loads(ruta_ids.read_text(encoding="utf-8")) == ids:
            return np.load(config.EMBEDDINGS_DESCRIPCION)
    vectores = modelos.codificar([o["descripcion"][:2000] for o in ofertas], progreso=True)
    config.APRENDIZAJE.mkdir(parents=True, exist_ok=True)
    np.save(config.EMBEDDINGS_DESCRIPCION, vectores)
    ruta_ids.write_text(json.dumps(ids), encoding="utf-8")
    return vectores


def _metricas(y, prediccion):
    return {
        "accuracy": round(float(accuracy_score(y, prediccion)), 4),
        "f1_macro": round(float(f1_score(y, prediccion, average="macro", zero_division=0)), 4),
        "f1_ponderado": round(float(f1_score(y, prediccion, average="weighted", zero_division=0)), 4),
    }


def clasificar():
    ofertas = almacen.cargar()
    conteo = Counter(o["area"] for o in ofertas if o["area"] not in SIN_ETIQUETA)
    clases = sorted(c for c, n in conteo.items() if n >= config.MIN_EJEMPLOS_CLASE)
    indices = [i for i, o in enumerate(ofertas) if o["area"] in clases]
    y = np.array([ofertas[i]["area"] for i in indices])
    textos = [ofertas[i]["descripcion"] for i in indices]

    usar_embeddings = modelos.disponible()
    embeddings = embeddings_descripciones(ofertas) if usar_embeddings else None
    pliegues = StratifiedKFold(config.PLIEGUES_VALIDACION, shuffle=True, random_state=config.SEMILLA)

    resultados, predicciones_cv = [], {}
    for nombre, representacion, fabrica, con_embeddings in candidatos():
        if con_embeddings and embeddings is None:
            continue
        X = embeddings[indices] if con_embeddings else textos
        inicio = time.time()
        prediccion = cross_val_predict(fabrica(), X, y, cv=pliegues)
        clave = f"{nombre} · {representacion}"
        predicciones_cv[clave] = prediccion
        resultados.append({"modelo": nombre, "representacion": representacion, "clave": clave,
                           **_metricas(y, prediccion), "segundos": round(time.time() - inicio, 1)})
        print(f"  {clave:<52} acc={resultados[-1]['accuracy']:.3f}  F1-macro={resultados[-1]['f1_macro']:.3f}")

    if embeddings is not None:
        prototipos = modelos.codificar([DESCRIPCION_CLASES.get(c, c) for c in clases])
        prediccion = np.array(clases)[np.argmax(embeddings[indices] @ prototipos.T, axis=1)]
        clave = "Zero-shot (sin entrenamiento) · Embeddings preentrenados"
        predicciones_cv[clave] = prediccion
        resultados.append({"modelo": "Zero-shot (sin entrenamiento)", "representacion": "Embeddings preentrenados",
                           "clave": clave, **_metricas(y, prediccion), "segundos": 0.0})
        print(f"  {clave:<52} acc={resultados[-1]['accuracy']:.3f}  F1-macro={resultados[-1]['f1_macro']:.3f}")

    mejor = max((r for r in resultados if "línea base" not in r["modelo"]), key=lambda r: r["f1_macro"])
    prediccion = predicciones_cv[mejor["clave"]]
    precision, recall, f1, soporte = precision_recall_fscore_support(y, prediccion, labels=clases, zero_division=0)
    reporte = [{"clase": c, "precision": round(float(p), 3), "recall": round(float(r), 3), "f1": round(float(f), 3),
                "soporte": int(s)} for c, p, r, f, s in zip(clases, precision, recall, f1, soporte)]

    # Modelo final: se entrena con todos los ejemplos etiquetados y se aplica a todo el corpus.
    fabrica = next(f for n, r, f, e in candidatos() if f"{n} · {r}" == mejor["clave"])
    con_embeddings = mejor["representacion"].startswith("Embeddings")
    final = fabrica().fit(embeddings[indices] if con_embeddings else textos, y)
    todos = embeddings if con_embeddings else [o["descripcion"] for o in ofertas]
    probabilidades = final.predict_proba(todos)
    clases_modelo = list(final.classes_)
    predicciones = {}
    for oferta, fila in zip(ofertas, probabilidades):
        orden = np.argsort(-fila)
        predicciones[oferta["id"]] = {
            "area_ml": clases_modelo[orden[0]],
            "confianza": round(float(fila[orden[0]]), 3),
            "alternativa": clases_modelo[orden[1]],
            "area_reglas": oferta["area"],
        }

    sin_etiqueta = [o for o in ofertas if o["area"] in SIN_ETIQUETA]
    reasignadas = Counter(predicciones[o["id"]]["area_ml"] for o in sin_etiqueta
                          if predicciones[o["id"]]["confianza"] >= 0.5)
    ejemplos = sorted(sin_etiqueta, key=lambda o: -predicciones[o["id"]]["confianza"])[:8]
    acuerdo = [predicciones[ofertas[i]["id"]]["area_ml"] == ofertas[i]["area"] for i in indices]

    salida = {
        "objetivo": "Área profesional de la oferta",
        "entrada": "Solo la descripción (el título, de donde salen las etiquetas, queda fuera)",
        "validacion": f"Validación cruzada estratificada de {config.PLIEGUES_VALIDACION} pliegues",
        "clases": clases,
        "distribucion": {c: conteo[c] for c in clases},
        "ejemplos_entrenamiento": len(indices),
        "sin_etiqueta": len(sin_etiqueta),
        "modelos": resultados,
        "mejor": mejor,
        "reporte": reporte,
        "matriz_confusion": {"etiquetas": clases,
                             "valores": confusion_matrix(y, prediccion, labels=clases).tolist()},
        "reasignadas": dict(reasignadas.most_common()),
        "reasignadas_total": sum(reasignadas.values()),
        "acuerdo_entrenamiento": round(sum(acuerdo) / len(acuerdo), 4),
        "ejemplos_reasignados": [{
            "id": o["id"], "titulo": o["titulo"], "area_reglas": o["area"],
            "area_ml": predicciones[o["id"]]["area_ml"], "confianza": predicciones[o["id"]]["confianza"]
        } for o in ejemplos],
    }
    config.APRENDIZAJE.mkdir(parents=True, exist_ok=True)
    config.CLASIFICACION.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
    config.PREDICCIONES.write_text(json.dumps(predicciones, ensure_ascii=False), encoding="utf-8")
    joblib.dump(final, config.MODELO_CLASIFICADOR)
    print(f"Mejor modelo: {mejor['clave']} (F1-macro {mejor['f1_macro']:.3f}). "
          f"Ofertas sin área reasignadas con confianza >= 0.5: {salida['reasignadas_total']} de {len(sin_etiqueta)}")
    return salida
