"""Métricas por curva, por vuelta y por sesión (docs/PROYECTO.md, sección 7)."""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from .align import en, remuestrear
from .laps import Vuelta, separar_vueltas
from .parser import Sesion
from .track import Curva, Trazado

UMBRAL_FRENADA_G = -0.4
UMBRAL_GIRO_G = 0.8


def metricas_curva(r: pd.DataFrame, trazado: Trazado, curva: Curva) -> dict:
    a, b = trazado.tramo(curva.n)
    dn, v, lon = r["dn"].to_numpy(), r["speed"].to_numpy(), r["lonacc"].to_numpy()

    lat = r["latacc"].to_numpy() if "latacc" in r else np.full_like(dn, np.nan)
    w0, w1 = curva.ventana_m
    idx = np.where((dn >= w0) & (dn <= w1))[0]
    # Apex = velocidad mínima mientras el kart gira hacia el lado de la curva (|LatAcc| > 0.8 g
    # con el signo de su giro; negativo = izquierda). Así la salida de la curva anterior, que
    # gira al otro lado, no se lee como apex de una curva fluida (C3 tras C2, C8 tras C7).
    signo = {"Der": 1, "Izq": -1}.get(curva.giro, 0)
    giro = idx[(np.sign(lat[idx]) == signo) & (np.abs(lat[idx]) > UMBRAL_GIRO_G)] if signo else idx[:0]
    zona = giro if len(giro) else idx
    i_apex = zona[np.argmin(v[zona])]
    apex_m = float(dn[i_apex])
    # Sin mínimo real: la velocidad más baja está en la entrada del giro y de ahí solo sube.
    en_aceleracion = bool(len(giro) and i_apex == giro[0] and en(r, "speed", apex_m + 8) > v[i_apex] + 1)

    # Frenada: primera muestra del tramo, antes del apex, con LonAcc < umbral.
    cand = np.where((dn >= a) & (dn <= apex_m) & (lon < UMBRAL_FRENADA_G))[0]
    if len(cand):
        i_f = cand[0]
        frenada_m, v_frenada = float(dn[i_f]), float(v[i_f])
        g_frenada = float(lon[i_f:i_apex + 1].min())
    else:
        frenada_m = v_frenada = g_frenada = np.nan

    return {
        "curva": curva.n,
        "tramo_s": en(r, "t", b) - en(r, "t", a),
        "apex_kmh": float(v[i_apex]),
        "apex_m": apex_m,
        "en_aceleracion": en_aceleracion,
        "frenada_m": frenada_m,
        "v_frenada_kmh": v_frenada,
        "g_frenada": g_frenada,
        "salida40_kmh": en(r, "speed", min(apex_m + 40, trazado.largo_ref)),
        "salida_fija_kmh": en(r, "speed", min(curva.salida_fija_m, trazado.largo_ref)),
        "lat_max_g": float(np.nanmax(np.abs(lat[idx]))) if np.isfinite(lat[idx]).any() else np.nan,
    }


def metricas_vuelta(r: pd.DataFrame, trazado: Trazado) -> pd.DataFrame:
    return pd.DataFrame([metricas_curva(r, trazado, c) for c in trazado.curvas]).set_index("curva")


def tiempos_tramos(r: pd.DataFrame, trazado: Trazado) -> list[float]:
    t = [en(r, "t", m) for m in trazado.tramos_m]
    return list(np.diff(t))


@dataclass
class AnalisisSesion:
    sesion: Sesion
    trazado: Trazado
    vueltas: list[Vuelta]
    remuestreadas: dict[int, pd.DataFrame] = field(default_factory=dict)
    curvas: dict[int, pd.DataFrame] = field(default_factory=dict)   # numero de vuelta -> métricas por curva
    tramos: pd.DataFrame = field(default_factory=pd.DataFrame)       # filas: vuelta, columnas: tramo

    @property
    def validas(self) -> list[Vuelta]:
        return [v for v in self.vueltas if v.valida]

    @property
    def mejor(self) -> Vuelta | None:
        return min(self.validas, key=lambda v: v.oficial, default=None)

    @property
    def ideal_s(self) -> float:
        if self.tramos.empty:
            return np.nan
        return float(self.tramos.min().sum())

    def disponible_por_tramo(self) -> pd.Series:
        """Tramo de la mejor vuelta − mejor tramo de la sesión (s)."""
        if self.mejor is None:
            return pd.Series(dtype=float)
        return self.tramos.loc[self.mejor.numero] - self.tramos.min()

    def constancia(self) -> pd.DataFrame:
        return pd.DataFrame({"desv_s": self.tramos.std(), "rango_s": self.tramos.max() - self.tramos.min()})

    def correlacion_tramo_apex(self) -> pd.Series:
        """Correlación tiempo de tramo vs velocidad de apex. −0.8 a −0.99: manda el apex."""
        out = {}
        nums = list(self.tramos.index)
        for c in self.trazado.curvas:
            if len(nums) < 4:
                out[c.nombre] = np.nan
                continue
            t = self.tramos.loc[nums, c.nombre].to_numpy()
            a = np.array([self.curvas[n].loc[c.n, "apex_kmh"] for n in nums])
            out[c.nombre] = float(np.corrcoef(t, a)[0, 1]) if t.std() > 0 and a.std() > 0 else np.nan
        return pd.Series(out)


def analizar_sesion(ses: Sesion, trazado: Trazado, paso: float = 2.0) -> AnalisisSesion:
    vueltas = separar_vueltas(ses)
    an = AnalisisSesion(ses, trazado, vueltas)
    filas = {}
    for v in vueltas:
        if v.tipo == "parcial":
            continue
        r = remuestrear(v, trazado.largo_ref, paso)
        an.remuestreadas[v.numero] = r
        an.curvas[v.numero] = metricas_vuelta(r, trazado)
        if v.valida:
            filas[v.numero] = tiempos_tramos(r, trazado)
    an.tramos = pd.DataFrame.from_dict(filas, orient="index", columns=trazado.nombres_tramos)
    return an
