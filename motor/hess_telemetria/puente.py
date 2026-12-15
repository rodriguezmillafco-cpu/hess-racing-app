"""Puente para la app web: el mismo motor, corriendo en el navegador con Pyodide.

La app le pasa el CSV como texto y recibe un JSON con todo lo que guarda en Supabase
(tabla `tandas`, columna `analisis`) y lo que dibuja en pantalla.
"""
from __future__ import annotations

import os

import numpy as np
import tempfile
from datetime import datetime

from .align import delta_acumulado
from .compare import comparar_vueltas, resumen_versus
from .engine import resumen_motor
from .laps import tabla_vueltas
from .metrics import analizar_sesion
from .parser import formato_tiempo, leer_aim_csv
from .track import cargar_trazado
from .util import dumps

VERSION = "0.2.0"
CANALES_TRAZA = ("dn", "t", "speed", "lonacc", "latacc", "rpm")


def fecha_iso(texto: str) -> str | None:
    """'Thursday, October 1, 2026' -> '2026-10-01'"""
    for fmt in ("%A, %B %d, %Y", "%B %d, %Y", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(texto.strip(), fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _sesion(texto: str, nombre: str, ruta_trazado: str):
    ruta = os.path.join(tempfile.gettempdir(), os.path.basename(nombre) or "tanda.csv")
    with open(ruta, "w", encoding="utf-8") as f:
        f.write(texto)
    ses = leer_aim_csv(ruta)
    trazado = cargar_trazado(ruta_trazado)
    return ses, trazado, analizar_sesion(ses, trazado)


def _traza(r) -> dict:
    return {c: r[c].round(3).tolist() for c in CANALES_TRAZA if c in r}


def _mapa(r) -> dict | None:
    """Recorrido GPS de la vuelta A en metros (x al este, y al norte desde la meta), en la misma
    grilla de distancia que traza_a, para dibujar el trazado. En metros porque el JSON redondea a 4 decimales
    y 0,0001° de latitud son 11 m."""
    if "lat" not in r or "lon" not in r or not r["lat"].notna().any():
        return None
    lat0 = float(r["lat"].dropna().iloc[0]); lon0 = float(r["lon"].dropna().iloc[0])
    x = (r["lon"] - lon0) * 111_320 * np.cos(np.radians(lat0))
    y = (r["lat"] - lat0) * 110_540
    return {"x": x.round(1).tolist(), "y": y.round(1).tolist()}


def analizar_texto(texto: str, nombre: str, ruta_trazado: str) -> str:
    ses, trazado, an = _sesion(texto, nombre, ruta_trazado)
    mejor = an.mejor
    out = {
        "version_motor": VERSION,
        "meta": {
            "archivo": os.path.basename(nombre),
            "trazado": ses.trazado,
            "circuito": trazado.circuito,
            "racer": ses.piloto_logger,
            "fecha": ses.fecha,
            "fecha_iso": fecha_iso(ses.fecha),
            "hora": ses.hora,
            "frecuencia_hz": ses.frecuencia,
            "canales_faltantes": ses.faltantes,
        },
        "vueltas": tabla_vueltas(an.vueltas).to_dict(orient="records"),
        "mejor": {"numero": mejor.numero, "etiqueta": mejor.etiqueta, "s": mejor.oficial,
                  "tiempo": formato_tiempo(mejor.oficial)} if mejor else None,
        "ideal": {"s": an.ideal_s, "tiempo": formato_tiempo(an.ideal_s)},
        "tramos": {"columnas": list(an.tramos.columns), "vueltas": [int(i) for i in an.tramos.index],
                   "valores": an.tramos.round(3).values.tolist()},
        "disponible_s": an.disponible_por_tramo(),
        "constancia": an.constancia().to_dict(orient="index"),
        "correlacion_tramo_apex": an.correlacion_tramo_apex(),
        "curvas": {str(n): df.reset_index().to_dict(orient="records") for n, df in an.curvas.items()},
        "motor": resumen_motor(an.vueltas),
        "traza_mejor": _traza(an.remuestreadas[mejor.numero]) if mejor else None,
        "curvas_trazado": [{"n": c.n, "apex_m": c.apex_m, "giro": c.giro, "tipo": c.tipo} for c in trazado.curvas],
        "largo_ref_m": trazado.largo_ref,
    }
    return dumps(out)


def comparar_textos(texto_a: str, nombre_a: str, vuelta_a: int, etiqueta_a: str,
                    texto_b: str, nombre_b: str, vuelta_b: int, etiqueta_b: str,
                    ruta_trazado: str) -> str:
    """Vuelta contra vuelta (mismo piloto o versus). vuelta_* = número MyChron; 0 = la mejor."""
    _, trazado, an_a = _sesion(texto_a, "a_" + nombre_a, ruta_trazado)
    _, _, an_b = _sesion(texto_b, "b_" + nombre_b, ruta_trazado)
    va = vuelta_a or (an_a.mejor.numero if an_a.mejor else 0)
    vb = vuelta_b or (an_b.mejor.numero if an_b.mejor else 0)
    if va not in an_a.remuestreadas or vb not in an_b.remuestreadas:
        raise ValueError("Vuelta no disponible para comparar (parcial o inexistente)")
    ra, rb = an_a.remuestreadas[va], an_b.remuestreadas[vb]
    tabla = comparar_vueltas(ra, rb, trazado, etiqueta_a, etiqueta_b)
    delta = delta_acumulado(ra, rb)
    oficial = {v.numero: v.oficial for v in an_a.vueltas}, {v.numero: v.oficial for v in an_b.vueltas}
    return dumps({
        "a": {"etiqueta": etiqueta_a, "vuelta": va, "tiempo": formato_tiempo(oficial[0][va])},
        "b": {"etiqueta": etiqueta_b, "vuelta": vb, "tiempo": formato_tiempo(oficial[1][vb])},
        "dif_oficial_s": oficial[1][vb] - oficial[0][va],
        "tabla": tabla.to_dict(orient="records"),
        "resumen": resumen_versus(tabla, etiqueta_a, etiqueta_b),
        "traza_a": _traza(ra), "traza_b": _traza(rb),
        "delta": {"dn": list(delta.index.round(1)), "s": delta.round(3).tolist()},
        "curvas_trazado": [{"n": c.n, "apex_m": c.apex_m, "giro": c.giro, "tipo": c.tipo} for c in trazado.curvas],
        "mapa": _mapa(ra),
    })
