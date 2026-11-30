"""Carga perezosa de los modelos de lenguaje preentrenados (Sentence-Transformers)."""
from functools import lru_cache

import numpy as np

import config


@lru_cache(maxsize=1)
def bi_encoder():
    from sentence_transformers import SentenceTransformer
    modelo = SentenceTransformer(config.MODELO_EMBEDDINGS)
    modelo.max_seq_length = config.LONGITUD_MAXIMA_MODELO
    return modelo


@lru_cache(maxsize=1)
def cross_encoder():
    from sentence_transformers import CrossEncoder
    return CrossEncoder(config.MODELO_RERANKING, max_length=320)


def disponible():
    try:
        import sentence_transformers  # noqa: F401
        return True
    except Exception:
        return False


def codificar(textos, progreso=False):
    vectores = bi_encoder().encode(list(textos), batch_size=32, normalize_embeddings=True,
                                   convert_to_numpy=True, show_progress_bar=progreso)
    return np.asarray(vectores, dtype="float32")


def texto_reranking(oferta):
    return f"{oferta['titulo']}. {oferta['descripcion'].replace(chr(10), ' ')[:900]}"
