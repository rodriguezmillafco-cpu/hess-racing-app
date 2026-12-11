"""Definición de un trazado desde JSON (docs/PROYECTO.md, sección 6)."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Curva:
    n: int
    apex_m: float
    ventana_m: tuple[float, float]
    giro: str
    tipo: str
    frenada_m: float | None = None
    apex_obj_kmh: tuple[float, float] | None = None

    @property
    def nombre(self) -> str:
        return f"C{self.n}"

    @property
    def salida_fija_m(self) -> float:
        """Punto fijo de pista para comparar salidas entre pilotos (apex de referencia + 40 m)."""
        return self.apex_m + 40


@dataclass
class Trazado:
    circuito: str
    trazado: str
    largo_ref: float
    tramos_m: list[float]
    curvas: list[Curva]
    enlaces: list[tuple[int, ...]] = field(default_factory=list)
    meta: dict = field(default_factory=dict)

    @property
    def nombres_tramos(self) -> list[str]:
        """Tramo 0 = recta de meta a C1; tramo i = curva i."""
        return ["Recta"] + [c.nombre for c in self.curvas]

    def tramo(self, i: int) -> tuple[float, float]:
        return self.tramos_m[i], self.tramos_m[i + 1]

    def curva(self, n: int) -> Curva:
        return next(c for c in self.curvas if c.n == n)


def cargar_trazado(ruta: str | Path) -> Trazado:
    j = json.loads(Path(ruta).read_text(encoding="utf-8"))
    curvas = [Curva(
        n=c["n"], apex_m=c["apex_m"], ventana_m=tuple(c["ventana_m"]), giro=c.get("giro", ""),
        tipo=c.get("tipo", ""), frenada_m=c.get("frenada_m"),
        apex_obj_kmh=tuple(c["apex_obj_kmh"]) if c.get("apex_obj_kmh") else None,
    ) for c in j["curvas"]]
    t = Trazado(j["circuito"], j["trazado"], float(j["largo_ref_m"]), [float(x) for x in j["tramos_m"]],
                curvas, [tuple(e) for e in j.get("enlaces", [])], j.get("meta", {}))
    if len(t.tramos_m) != len(curvas) + 2:
        raise ValueError("tramos_m debe tener un límite más que tramos (recta + una por curva)")
    return t
