"""Alinear vueltas por distancia (docs/PROYECTO.md, sección 5).

Se compara el mismo punto físico de la pista: la distancia de cada vuelta se normaliza
al largo de referencia y todos los canales se interpolan sobre una grilla común.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .laps import Vuelta

CANALES = ("t", "speed", "latacc", "lonacc", "rpm", "water", "lat", "lon")


def suavizar(df: pd.DataFrame) -> pd.DataFrame:
    """Rolling centrado: 5 muestras velocidad y LatAcc, 3 muestras LonAcc."""
    out = df.copy()
    for col, n in (("speed", 5), ("latacc", 5), ("lonacc", 3)):
        if col in out:
            out[col] = out[col].rolling(n, center=True, min_periods=1).mean()
    return out


def remuestrear(vuelta: Vuelta, largo_ref: float, paso: float = 2.0) -> pd.DataFrame:
    """Devuelve un DataFrame con columna dn (m normalizados) cada `paso` metros."""
    df = suavizar(vuelta.datos)
    d = np.maximum.accumulate(df["d"].to_numpy(dtype=float))
    if vuelta.distancia <= 0:
        raise ValueError(f"{vuelta.etiqueta}: distancia nula")
    dn = d * largo_ref / vuelta.distancia
    dn_u, idx = np.unique(dn, return_index=True)
    grilla = np.arange(0.0, largo_ref, paso)
    grilla = np.append(grilla, largo_ref)
    out = {"dn": grilla}
    for c in CANALES:
        if c in df and df[c].notna().sum() >= 2:
            y = df[c].to_numpy(dtype=float)[idx]
            ok = np.isfinite(y)
            out[c] = np.interp(grilla, dn_u[ok], y[ok])
    return pd.DataFrame(out)


def en(r: pd.DataFrame, canal: str, m: float) -> float:
    """Valor de un canal en una distancia normalizada."""
    return float(np.interp(m, r["dn"].to_numpy(), r[canal].to_numpy()))


def delta_acumulado(ra: pd.DataFrame, rb: pd.DataFrame) -> pd.Series:
    """t_B(dn) − t_A(dn). Positivo = B va perdiendo."""
    tb = np.interp(ra["dn"].to_numpy(), rb["dn"].to_numpy(), rb["t"].to_numpy())
    return pd.Series(tb - ra["t"].to_numpy(), index=ra["dn"], name="delta_s")
