"""Separar y clasificar vueltas (docs/PROYECTO.md, sección 4)."""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from .parser import Sesion, formato_tiempo

TIPOS = ("parcial", "salida", "lanzada", "error", "entrada")


@dataclass
class Vuelta:
    numero: int          # numeración del MyChron: V1 = primer segmento aunque sea parcial
    inicio: float        # s desde el inicio de la sesión
    fin: float
    oficial: float       # Segment Times (manda sobre el reconstruido)
    distancia: float     # m por GPS
    datos: pd.DataFrame  # columnas internas + t (s) y d (m) relativos a la vuelta
    tipo: str = "lanzada"
    distancia_confiable: bool = True
    nota: str = ""

    @property
    def valida(self) -> bool:
        """Entra en vuelta ideal, tramos y comparaciones."""
        return self.tipo == "lanzada" and self.distancia_confiable

    @property
    def etiqueta(self) -> str:
        return f"V{self.numero}"


def _recorte(df: pd.DataFrame, a: float, b: float) -> pd.DataFrame:
    """Muestras entre a y b, más filas interpoladas exactamente en a y en b."""
    t = df["time"].to_numpy()
    dentro = df[(df["time"] > a) & (df["time"] < b)]
    bordes = {}
    for col in df.columns:
        y = df[col].to_numpy(dtype=float)
        ok = np.isfinite(y)
        bordes[col] = np.interp([a, b], t[ok], y[ok]) if ok.sum() >= 2 else [np.nan, np.nan]
    ini = pd.DataFrame({c: [v[0]] for c, v in bordes.items()})
    fin = pd.DataFrame({c: [v[1]] for c, v in bordes.items()})
    return pd.concat([ini, dentro, fin], ignore_index=True)


def separar_vueltas(ses: Sesion, umbral_error: float = 1.0, umbral_entrada: float = 4.0,
                    tolerancia_dist: float = 0.02) -> list[Vuelta]:
    beacons, oficiales = ses.beacons, ses.tiempos_oficiales
    n = max(len(beacons), len(oficiales))
    t_fin_sesion = float(ses.datos["time"].iloc[-1])
    vueltas: list[Vuelta] = []
    inicio = 0.0
    for i in range(n):
        if i < len(beacons):
            fin = beacons[i]
        elif i < len(oficiales):
            fin = inicio + oficiales[i]
        else:
            fin = t_fin_sesion
        fin = min(fin, t_fin_sesion)
        if fin - inicio <= 0.1:
            inicio = fin
            continue
        df = _recorte(ses.datos, inicio, fin)
        df["t"] = df["time"] - inicio
        df["d"] = df["dist"] - df["dist"].iloc[0]
        oficial = oficiales[i] if i < len(oficiales) else fin - inicio
        vueltas.append(Vuelta(i + 1, inicio, fin, oficial, float(df["d"].iloc[-1]), df))
        inicio = fin
    clasificar(vueltas, umbral_error, umbral_entrada, tolerancia_dist)
    return vueltas


def clasificar(vueltas: list[Vuelta], umbral_error: float = 1.0, umbral_entrada: float = 4.0,
               tolerancia_dist: float = 0.02) -> None:
    if not vueltas:
        return
    dmax = max(v.distancia for v in vueltas)
    largas = [v.distancia for v in vueltas if v.distancia >= 0.8 * dmax]
    tipica = float(np.median(largas))

    for v in vueltas:
        if v.distancia < 0.9 * tipica:
            v.tipo, v.nota = "parcial", f"Tramo parcial ({v.distancia:.0f} m)"
    completas = [v for v in vueltas if v.tipo != "parcial"]
    for v in completas:
        desvio = abs(v.distancia - tipica) / tipica
        if desvio > tolerancia_dist:
            v.distancia_confiable = False
            v.nota = (f"Distancia GPS {v.distancia:.0f} m (típica {tipica:.0f} m): "
                      "no confiable para cruce por distancia")
    if not completas:
        return

    resto = completas[1:] if len(completas) > 1 else completas
    mejor = min(v.oficial for v in resto)

    if len(completas) > 1 and completas[0].oficial > mejor + umbral_error:
        completas[0].tipo, completas[0].nota = "salida", "Vuelta de salida"
        cuerpo = completas[1:]
    else:
        cuerpo = completas

    # Entrada / enfriamiento: las últimas, muy lentas.
    j = len(cuerpo) - 1
    while j > 0 and cuerpo[j].oficial > mejor + umbral_entrada:
        cuerpo[j].tipo, cuerpo[j].nota = "entrada", "Entrada / enfriamiento"
        j -= 1
    for v in cuerpo[: j + 1]:
        if v.oficial > mejor + umbral_error:
            v.tipo = "error"
            v.nota = f"+{v.oficial - mejor:.2f} s sobre la mejor: revisar dónde"


def tabla_vueltas(vueltas: list[Vuelta]) -> pd.DataFrame:
    mejor = min((v.oficial for v in vueltas if v.valida), default=np.nan)
    return pd.DataFrame([{
        "vuelta": v.etiqueta,
        "tiempo": formato_tiempo(v.oficial),
        "dif_mejor_s": round(v.oficial - mejor, 3) if np.isfinite(mejor) and v.tipo != "parcial" else np.nan,
        "tipo": v.tipo if v.distancia_confiable or v.tipo not in ("lanzada", "error")
        else f"{v.tipo} (dist. GPS mala)",
        "distancia_m": round(v.distancia, 1),
        "nota": v.nota,
    } for v in vueltas])
