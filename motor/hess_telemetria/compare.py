"""Comparar dos vueltas curva por curva, con la diferencia y una razón breve.

Sirve igual para vuelta contra vuelta del mismo piloto y para versus entre pilotos.
Las razones son interpretaciones (no hay datos de acelerador, freno ni volante):
se redactan como hipótesis y van separadas de los números medidos.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .align import delta_acumulado, en
from .metrics import metricas_vuelta
from .track import Trazado

RUIDO_S = 0.02  # ±20 ms por tramo está en el límite del ruido (sección 5)


def _f(x: float, nd: int = 1) -> str:
    return f"{x:.{nd}f}" if np.isfinite(x) else "—"


def razon_breve(ganador: str, g: pd.Series, p: pd.Series) -> str:
    """g = métricas del que gana la curva, p = del que pierde."""
    motivos = []
    if g.apex_kmh - p.apex_kmh >= 1.5:
        motivos.append(f"más velocidad de apex ({_f(g.apex_kmh)} contra {_f(p.apex_kmh)} km/h)")
    if np.isfinite(g.frenada_m) and np.isfinite(p.frenada_m) and g.frenada_m - p.frenada_m >= 3:
        motivos.append(f"frena {g.frenada_m - p.frenada_m:.0f} m más tarde")
    if np.isfinite(g.g_frenada) and np.isfinite(p.g_frenada) and p.g_frenada - g.g_frenada >= 0.1:
        motivos.append(f"frena con más g ({_f(g.g_frenada, 2)} contra {_f(p.g_frenada, 2)} g)")
    if g.salida_fija_kmh - p.salida_fija_kmh >= 1.5:
        motivos.append(f"mejor salida ({_f(g.salida_fija_kmh)} contra {_f(p.salida_fija_kmh)} km/h en punto fijo)")
    if np.isfinite(g.v_frenada_kmh) and np.isfinite(p.v_frenada_kmh) and g.v_frenada_kmh - p.v_frenada_kmh >= 2:
        motivos.append(f"llega más rápido a la frenada ({_f(g.v_frenada_kmh)} contra {_f(p.v_frenada_kmh)} km/h)")
    dif_apex = g.apex_m - p.apex_m
    if abs(dif_apex) >= 6:
        motivos.append(f"apex {abs(dif_apex):.0f} m más {'temprano' if dif_apex < 0 else 'tarde'}")
    if not motivos:
        return f"{ganador}: diferencia repartida, sin un factor claro en velocidad o g"
    return f"{ganador}: " + "; ".join(motivos[:2])


def comparar_vueltas(ra: pd.DataFrame, rb: pd.DataFrame, trazado: Trazado,
                     nombre_a: str = "A", nombre_b: str = "B") -> pd.DataFrame:
    """Una fila por curva (más una por cada enlace, ej. C7–C8). dif_ms = B − A: positivo, gana A."""
    ma, mb = metricas_vuelta(ra, trazado), metricas_vuelta(rb, trazado)
    a0, a1 = trazado.tramo(0)
    ta, tb = en(ra, "t", a1) - en(ra, "t", a0), en(rb, "t", a1) - en(rb, "t", a0)
    filas = [{"curva": "Recta", f"tramo_{nombre_a}": ta, f"tramo_{nombre_b}": tb,
              "dif_ms": round((tb - ta) * 1000), "gana": "empate" if abs(tb - ta) < RUIDO_S
              else (nombre_a if tb > ta else nombre_b), "razon": "Recta de meta a C1 (arrastra la salida de C14)"}]
    for c in trazado.curvas:
        a, b = ma.loc[c.n], mb.loc[c.n]
        dif = b.tramo_s - a.tramo_s
        if abs(dif) < RUIDO_S:
            gana, razon = "empate", "Dentro del ruido (±0.020 s)"
        elif dif > 0:
            gana, razon = nombre_a, razon_breve(nombre_a, a, b)
        else:
            gana, razon = nombre_b, razon_breve(nombre_b, b, a)
        filas.append({
            "curva": c.nombre,
            f"tramo_{nombre_a}": a.tramo_s, f"tramo_{nombre_b}": b.tramo_s,
            "dif_ms": round(dif * 1000),
            "gana": gana,
            f"apex_{nombre_a}": a.apex_kmh, f"apex_{nombre_b}": b.apex_kmh,
            f"apex_m_{nombre_a}": a.apex_m, f"apex_m_{nombre_b}": b.apex_m,
            f"v_frenada_{nombre_a}": a.v_frenada_kmh, f"v_frenada_{nombre_b}": b.v_frenada_kmh,
            f"frenada_m_{nombre_a}": a.frenada_m, f"frenada_m_{nombre_b}": b.frenada_m,
            f"g_{nombre_a}": a.g_frenada, f"g_{nombre_b}": b.g_frenada,
            f"salida_{nombre_a}": a.salida_fija_kmh, f"salida_{nombre_b}": b.salida_fija_kmh,
            "razon": razon,
        })
    for enlace in trazado.enlaces:
        nombres = [f"C{n}" for n in enlace]
        sub = [f for f in filas if f["curva"] in nombres]
        dif = sum(f["dif_ms"] for f in sub)
        filas.append({"curva": "–".join(nombres), "dif_ms": dif,
                      "gana": "empate" if abs(dif) < RUIDO_S * 1000 else (nombre_a if dif > 0 else nombre_b),
                      "razon": "Enlace: evaluar junto (el corte entre curvas es arbitrario)"})
    return pd.DataFrame(filas)


def resumen_versus(tabla: pd.DataFrame, nombre_a: str, nombre_b: str) -> dict:
    curvas = tabla[tabla["curva"].str.fullmatch(r"C\d+")]
    return {
        "total_tramos_ms": int(tabla.loc[tabla["curva"].str.fullmatch(r"C\d+|Recta"), "dif_ms"].sum()),
        f"curvas_gana_{nombre_a}": curvas.loc[curvas["gana"] == nombre_a, "curva"].tolist(),
        f"curvas_gana_{nombre_b}": curvas.loc[curvas["gana"] == nombre_b, "curva"].tolist(),
        "empates": curvas.loc[curvas["gana"] == "empate", "curva"].tolist(),
    }


__all__ = ["comparar_vueltas", "delta_acumulado", "razon_breve", "resumen_versus"]
