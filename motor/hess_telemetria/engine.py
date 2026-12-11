"""Motor y relación (docs/PROYECTO.md, sección 7, "Motor y relación")."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .laps import Vuelta


def filtrar_rpm(rpm: pd.Series, maximo: float = 14500, salto: float = 1500) -> pd.Series:
    """Quita picos y caídas falsas aisladas (ej. 4.546 o 14.800 rpm) sin borrar los cambios reales."""
    s = pd.Series(rpm, dtype=float)
    mediana = s.rolling(5, center=True, min_periods=1).median()
    malo = (s > maximo) | (s <= 0) | ((s - mediana).abs() > salto)
    return s.mask(malo)


def cambios_de_marcha(df: pd.DataFrame, caida: float = 2000) -> pd.DataFrame:
    """Upshifts: caída de RPM > `caida` entre muestras consecutivas."""
    if "rpm" not in df:
        return pd.DataFrame(columns=["time", "rpm_antes", "rpm_despues", "speed"])
    r = filtrar_rpm(df["rpm"]).ffill()
    d = r.diff()
    idx = np.where(d < -caida)[0]
    return pd.DataFrame({
        "time": df["time"].to_numpy()[idx],
        "rpm_antes": r.to_numpy()[idx - 1],
        "rpm_despues": r.to_numpy()[idx],
        "speed": df["speed"].to_numpy()[idx],
    })


def resumen_motor(vueltas: list[Vuelta], v_min_relacion: float = 95.0) -> dict:
    """Solo con vueltas válidas (lanzadas con distancia confiable)."""
    validas = [v for v in vueltas if v.valida] or [v for v in vueltas if v.tipo != "parcial"]
    if not validas:
        return {}
    df = pd.concat([v.datos for v in validas], ignore_index=True)
    out: dict = {"rpm_disponible": "rpm" in df and df["rpm"].notna().any()}
    if out["rpm_disponible"]:
        rpm = filtrar_rpm(df["rpm"])
        rapido = (df["speed"] > v_min_relacion) & rpm.notna()
        cambios = pd.concat([cambios_de_marcha(v.datos) for v in validas], ignore_index=True)
        out.update({
            "rpm_max": float(rpm.max()),
            "relacion_efectiva_rpm_por_kmh": float((rpm[rapido] / df["speed"][rapido]).median()) if rapido.any() else np.nan,
            "cambios_por_vuelta": len(cambios) / len(validas),
            "rpm_cambio_mediana": float(cambios["rpm_antes"].median()) if len(cambios) else np.nan,
            "rpm_tras_cambio_mediana": float(cambios["rpm_despues"].median()) if len(cambios) else np.nan,
        })
    out["v_max_kmh"] = float(df["speed"].max())
    if "water" in df and df["water"].notna().any():
        out["agua_c"] = {"min": float(df["water"].min()), "mediana": float(df["water"].median()),
                         "max": float(df["water"].max())}
    return out
