"""Setup de cada tanda (docs/PROYECTO.md, sección 9.1).

Archivo JSON por día, por ejemplo datos/2026-10-01/setup.json:

{
  "no_registrado_hoy": ["carburacion"],
  "tandas": {
    "183": {"piloto": "F. Rodriguez", "goma_tipo": "MG amarilla", "goma_vueltas": 0,
            "relacion": "35", "presion_frio": "10.5 psi"}
  }
}

Campo ausente = "Pendiente" (hay que preguntarlo). Campo listado en
"no_registrado_hoy" = "No registrado hoy" (Francisco dijo que ese día no se anota).
"""
from __future__ import annotations

import json
from pathlib import Path

CAMPOS = {
    "goma_tipo": "Tipo de goma",
    "goma_vueltas": "Vueltas que tenía la goma",
    "relacion": "Relación",
    "carburacion": "Carburación (chicler y pin de aguja)",
    "presion_frio": "Presión en frío",
}
PENDIENTE = "Pendiente"
NO_REGISTRADO = "No registrado hoy"


def cargar_setup(ruta: str | Path | None) -> dict:
    if not ruta or not Path(ruta).exists():
        return {"no_registrado_hoy": [], "tandas": {}}
    j = json.loads(Path(ruta).read_text(encoding="utf-8"))
    j.setdefault("no_registrado_hoy", [])
    j.setdefault("tandas", {})
    return j


def setup_de(setup: dict, tanda: str) -> dict:
    t = setup["tandas"].get(tanda, {})
    out = {}
    for campo in CAMPOS:
        if campo in t and t[campo] not in (None, ""):
            out[campo] = t[campo]
        elif campo in setup["no_registrado_hoy"]:
            out[campo] = NO_REGISTRADO
        else:
            out[campo] = PENDIENTE
    out["piloto"] = t.get("piloto")
    return out


def pendientes(setup: dict, tandas: list[str]) -> dict[str, list[str]]:
    """Qué hay que preguntar antes de analizar, por tanda."""
    return {t: [CAMPOS[c] for c, v in setup_de(setup, t).items() if v == PENDIENTE and c in CAMPOS]
            for t in tandas}
