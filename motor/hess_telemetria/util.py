"""Utilidades comunes: convertir resultados a JSON limpio."""
from __future__ import annotations

import json

import numpy as np
import pandas as pd


def limpiar(o):
    """Convierte a tipos JSON: NaN -> null, numpy -> Python, DataFrame/Series -> dict."""
    if isinstance(o, pd.DataFrame):
        return json.loads(o.to_json(orient="split", double_precision=4))
    if isinstance(o, pd.Series):
        return json.loads(o.to_json(double_precision=4))
    if isinstance(o, dict):
        return {str(k): limpiar(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [limpiar(v) for v in o]
    if isinstance(o, (bool, np.bool_)):
        return bool(o)
    if isinstance(o, (int, np.integer)):
        return int(o)
    if isinstance(o, (float, np.floating)):
        return round(float(o), 4) if np.isfinite(o) else None
    return o


def dumps(o, **kw) -> str:
    return json.dumps(limpiar(o), ensure_ascii=False, allow_nan=False, **kw)
