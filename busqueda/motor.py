import json

import numpy as np

import config
from aprendizaje import modelos
from indexacion.lexico import IndiceLexico
from indexacion.semantico import IndiceSemantico
from procesamiento import almacen
from procesamiento.limpieza import tokenizar

MODOS = ("rerank", "hibrido", "semantico", "lexico")


class Motor:
    def __init__(self):
        self.ofertas = {o["id"]: o for o in almacen.cargar()}
        self.lexico = IndiceLexico.cargar()
        self.semantico = IndiceSemantico.cargar()
        if set(self.lexico.ids) != set(self.ofertas) or set(self.semantico.ids) != set(self.ofertas):
            raise FileNotFoundError("Los indices no corresponden al corpus actual. Ejecuta: python main.py indexar")
        self.posicion = {i: p for p, i in enumerate(self.semantico.ids)}
        self.predicciones = self._leer(config.PREDICCIONES) or {}
        agrupamiento = self._leer(config.AGRUPAMIENTO) or {}
        self.grupos = {g["id"]: g for g in agrupamiento.get("grupos", [])}
        self.grupo_de = {p["id"]: p["grupo"] for p in agrupamiento.get("puntos", [])}
        self.rerank_disponible = self.semantico.meta.get("backend") == "sbert" and modelos.disponible()

    @staticmethod
    def _leer(ruta):
        return json.loads(ruta.read_text(encoding="utf-8")) if ruta.exists() else None

    def reordenar(self, consulta, orden):
        """Re-ranqueo con un cross-encoder preentrenado sobre los mejores candidatos."""
        n = config.CANDIDATOS_RERANKING
        cabeza, cola = orden[:n], orden[n:]
        if len(cabeza) < 2:
            return orden
        pares = [(consulta, modelos.texto_reranking(self.ofertas[i])) for i, *_ in cabeza]
        logits = np.asarray(modelos.cross_encoder().predict(pares), dtype="float64")
        probabilidad = 1 / (1 + np.exp(-logits))
        mezcla = config.PESO_RERANKING
        reordenados = sorted(((i, mezcla * ce + (1 - mezcla) * p, l, s)
                              for (i, p, l, s), ce in zip(cabeza, probabilidad.tolist())),
                             key=lambda fila: (-fila[1], fila[0]))
        # La cola conserva el orden híbrido y queda por debajo del último candidato reordenado.
        piso = reordenados[-1][1]
        cola = [(i, min(p, piso * 0.999), l, s) for i, p, l, s in cola]
        return reordenados + cola

    def senales(self, consulta, permitidos=None):
        lexico = dict(self.lexico.buscar(consulta, permitidos))
        maximo = max(lexico.values(), default=0.0)
        lexico = {i: s / maximo for i, s in lexico.items()} if maximo > 0 else {}
        semantico = {i: min(1.0, max(0.0, s)) for i, s in self.semantico.buscar(consulta, permitidos)}
        return lexico, semantico

    def ranking(self, consulta, modo="hibrido", permitidos=None):
        lexico, semantico = self.senales(consulta, permitidos)
        if modo == "rerank" and not self.rerank_disponible:
            modo = "hibrido"
        if modo == "lexico":
            puntajes = dict(lexico)
        elif modo == "semantico":
            puntajes = {i: s for i, s in semantico.items() if s > 0}
        else:
            peso = config.PESO_SEMANTICO
            candidatos = set(lexico) | {i for i, s in semantico.items() if s > 0}
            puntajes = {i: peso * semantico.get(i, 0.0) + (1 - peso) * lexico.get(i, 0.0) for i in candidatos}
        orden = sorted(((i, p) for i, p in puntajes.items() if p >= 0.005), key=lambda par: (-par[1], par[0]))
        orden = [(i, p, lexico.get(i, 0.0), semantico.get(i, 0.0)) for i, p in orden]
        if modo == "rerank":
            orden = self.reordenar(consulta, orden)
        return orden

    def info_ml(self, identificador):
        prediccion = self.predicciones.get(identificador) or {}
        grupo = self.grupos.get(self.grupo_de.get(identificador))
        return {
            "area_ml": prediccion.get("area_ml"),
            "confianza_ml": prediccion.get("confianza"),
            "tema": {"id": grupo["id"], "nombre": grupo["nombre"]} if grupo else None,
        }

    def similares(self, identificador, k=5):
        if identificador not in self.posicion:
            return []
        vectores = self.semantico.vectores
        similitud = vectores @ vectores[self.posicion[identificador]]
        orden = [p for p in np.argsort(-similitud) if self.semantico.ids[p] != identificador][:k]
        return [{"id": self.semantico.ids[p], "titulo": self.ofertas[self.semantico.ids[p]]["titulo"],
                 "empresa": self.ofertas[self.semantico.ids[p]]["empresa"],
                 "similitud": round(float(similitud[p]) * 100, 1)} for p in orden]

    def resumen(self, oferta, consulta=""):
        texto = oferta["descripcion"].replace("\n", " ")
        terminos = set(tokenizar(consulta))
        inicio = 0
        if terminos:
            palabras = texto.split(" ")
            acumulado = 0
            for palabra in palabras:
                if set(tokenizar(palabra)) & terminos:
                    inicio = max(0, acumulado - 90)
                    break
                acumulado += len(palabra) + 1
        fragmento = texto[inicio:inicio + 260].strip()
        if inicio > 0:
            fragmento = "…" + fragmento[fragmento.find(" ") + 1:]
        return fragmento + ("…" if inicio + 260 < len(texto) else "")

    def tarjeta(self, identificador, puntaje, lexico, semantico, consulta):
        oferta = self.ofertas[identificador]
        return {
            **{c: oferta[c] for c in ("id", "fuente", "url", "titulo", "empresa", "ubicacion", "modalidad",
                                      "nivel", "area", "tecnologias", "idioma", "fecha_publicacion")},
            "resumen": self.resumen(oferta, consulta),
            **self.info_ml(identificador),
            "relevancia": round(puntaje * 100, 1),
            "lexico": round(lexico * 100, 1),
            "semantico": round(semantico * 100, 1)
        }

    def buscar(self, consulta, modo="hibrido", filtros=None, k=None):
        k = k or config.RESULTADOS_POR_PAGINA
        modo = modo if modo in MODOS else "hibrido"
        if modo == "rerank" and not self.rerank_disponible:
            modo = "hibrido"
        filtros = dict(filtros or {})
        tema = str(filtros.pop("tema", "") or "")
        permitidos = almacen.ids_filtrados(filtros)
        if tema.isdigit():
            del_tema = {i for i, g in self.grupo_de.items() if g == int(tema)}
            permitidos = del_tema if permitidos is None else permitidos & del_tema
        consulta = (consulta or "").strip()
        if not consulta:
            recientes = [o for o in self.ofertas.values() if permitidos is None or o["id"] in permitidos]
            recientes.sort(key=lambda o: (o["fecha_publicacion"], o["id"]), reverse=True)
            return {
                "consulta": "", "modo": "recientes", "total": len(recientes),
                "resultados": [{**self.tarjeta(o["id"], 0, 0, 0, ""), "relevancia": None} for o in recientes[:k]]
            }
        orden = self.ranking(consulta, modo, permitidos)
        return {
            "consulta": consulta, "modo": modo, "total": len(orden),
            "resultados": [self.tarjeta(i, p, l, s, consulta) for i, p, l, s in orden[:k]]
        }

    def comparar(self, consulta, k=8):
        lexico = self.buscar(consulta, "lexico", k=k)["resultados"]
        semantico = self.buscar(consulta, "semantico", k=k)["resultados"]
        ids_lexico, ids_semantico = {r["id"] for r in lexico}, {r["id"] for r in semantico}
        for r in lexico:
            r["exclusivo"] = r["id"] not in ids_semantico
        for r in semantico:
            r["exclusivo"] = r["id"] not in ids_lexico
        final = self.buscar(consulta, "rerank" if self.rerank_disponible else "hibrido", k=k)
        for r in final["resultados"]:
            r["en_lexico"] = r["id"] in ids_lexico
            r["en_semantico"] = r["id"] in ids_semantico
        return {"consulta": consulta, "lexico": lexico, "semantico": semantico,
                "final": final["resultados"], "modo_final": final["modo"],
                "coincidencias": len(ids_lexico & ids_semantico)}

    def detalle(self, identificador):
        oferta = self.ofertas.get(identificador)
        if oferta is None:
            return None
        return {**oferta, **self.info_ml(identificador), "similares": self.similares(identificador)}
