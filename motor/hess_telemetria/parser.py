"""Lectura de archivos AiM CSV exportados desde Race Studio (docs/PROYECTO.md, sección 3).

No asume posiciones fijas: lee los metadatos hasta la primera línea vacía, toma la
siguiente como nombres de columnas y descarta toda fila que no sea numérica
(la de unidades). Las columnas se buscan por nombre y las que falten se omiten.
"""
from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

# Nombre interno -> nombres posibles en el CSV (sin distinguir mayúsculas).
CANALES: dict[str, tuple[str, ...]] = {
    "time": ("Time",),
    "speed": ("GPS Speed",),
    "latacc": ("GPS LatAcc",),
    "lonacc": ("GPS LonAcc",),
    "dist": ("Distance on GPS Speed",),
    "rpm": ("RPM",),
    "gear": ("Calculated Gear",),
    "water": ("Water Temp",),
    "lat": ("GPS Latitude",),
    "lon": ("GPS Longitude",),
    "alt": ("GPS Altitude",),
    "nsat": ("GPS Nsat",),
}


def tiempo_a_segundos(texto: str) -> float:
    """'1:53.799' -> 113.799 ; '0:09.359' -> 9.359 ; '75.2' -> 75.2"""
    texto = str(texto).strip().strip('"')
    if not texto:
        return float("nan")
    total = 0.0
    for parte in texto.split(":"):
        total = total * 60 + float(parte)
    return total


def formato_tiempo(segundos: float) -> str:
    """113.799 -> '1:53.799'"""
    if segundos is None or not np.isfinite(segundos):
        return "—"
    ms = int(round(segundos * 1000))
    m, resto = divmod(ms, 60000)
    return f"{m}:{resto // 1000:02d}.{resto % 1000:03d}"


@dataclass
class Sesion:
    archivo: str
    meta: dict[str, list[str]]
    datos: pd.DataFrame  # columnas internas (ver CANALES) que existan en el archivo
    unidades: dict[str, str] = field(default_factory=dict)
    faltantes: list[str] = field(default_factory=list)

    def _m(self, clave: str, defecto: str = "") -> str:
        v = self.meta.get(clave)
        return v[0] if v else defecto

    @property
    def nombre(self) -> str:
        return Path(self.archivo).stem

    @property
    def trazado(self) -> str:
        return self._m("Session")

    @property
    def piloto_logger(self) -> str:
        return self._m("Racer")

    @property
    def fecha(self) -> str:
        return self._m("Date")

    @property
    def hora(self) -> str:
        return self._m("Time")

    @property
    def frecuencia(self) -> float:
        try:
            return float(self._m("Sample Rate"))
        except ValueError:
            return float("nan")

    @property
    def duracion(self) -> float:
        try:
            return float(self._m("Duration"))
        except ValueError:
            return float(self.datos["time"].iloc[-1])

    @property
    def beacons(self) -> list[float]:
        return [float(x) for x in self.meta.get("Beacon Markers", []) if x.strip()]

    @property
    def tiempos_oficiales(self) -> list[float]:
        return [tiempo_a_segundos(x) for x in self.meta.get("Segment Times", []) if x.strip()]

    def tiene(self, canal: str) -> bool:
        return canal in self.datos.columns and self.datos[canal].notna().any()


def leer_aim_csv(ruta: str | Path) -> Sesion:
    ruta = Path(ruta)
    lineas = ruta.read_text(encoding="utf-8-sig", errors="replace").splitlines()

    meta: dict[str, list[str]] = {}
    i = 0
    while i < len(lineas) and lineas[i].strip():
        fila = next(csv.reader([lineas[i]]))
        if fila:
            meta[fila[0].strip()] = [v.strip() for v in fila[1:]]
        i += 1
    while i < len(lineas) and not lineas[i].strip():
        i += 1
    if i >= len(lineas):
        raise ValueError(f"{ruta.name}: no se encontró la fila de nombres de columnas")

    encabezado = [c.strip() for c in next(csv.reader([lineas[i]]))]
    cuerpo = "\n".join(lineas[i + 1:])
    crudo = pd.read_csv(io.StringIO(cuerpo), header=None, dtype=str, keep_default_na=False)
    crudo = crudo.iloc[:, : len(encabezado)]
    crudo.columns = encabezado[: crudo.shape[1]]

    # La fila de unidades es la primera que no se puede leer como número.
    unidades: dict[str, str] = {}
    if len(crudo) and pd.isna(pd.to_numeric(crudo.iloc[0, 0], errors="coerce")):
        unidades = dict(zip(crudo.columns, crudo.iloc[0].tolist()))
    num = crudo.apply(pd.to_numeric, errors="coerce")

    por_nombre = {c.lower(): c for c in num.columns}
    datos = pd.DataFrame(index=num.index)
    faltantes = []
    for interno, nombres in CANALES.items():
        col = next((por_nombre[n.lower()] for n in nombres if n.lower() in por_nombre), None)
        if col is None:
            faltantes.append(interno)
        else:
            datos[interno] = num[col]

    if "time" not in datos:
        raise ValueError(f"{ruta.name}: falta la columna Time")
    datos = datos.dropna(subset=["time"]).reset_index(drop=True)
    if "speed" not in datos:
        raise ValueError(f"{ruta.name}: falta la columna GPS Speed")

    # Respaldos si faltan canales derivables.
    dt = np.gradient(datos["time"].to_numpy())
    v_ms = datos["speed"].to_numpy() / 3.6
    if "dist" not in datos:
        datos["dist"] = np.concatenate([[0.0], np.cumsum(v_ms[1:] * np.diff(datos["time"].to_numpy()))])
    if "lonacc" not in datos:
        datos["lonacc"] = np.gradient(v_ms) / np.where(dt > 0, dt, np.nan) / 9.81

    return Sesion(archivo=str(ruta), meta=meta, datos=datos, unidades=unidades, faltantes=faltantes)
