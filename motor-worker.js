// Corre el motor de telemetría (Python) dentro del navegador con Pyodide, fuera del hilo de la pantalla.
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.28.3/full/";
importScripts(PYODIDE + "pyodide.js");

const TRAZADO = "/motor/trazados/klp_t4.json";
let arranque = null;

async function iniciar() {
  postMessage({ tipo: "progreso", texto: "Cargando el motor de análisis (la primera vez tarda un poco)…" });
  const py = await loadPyodide({ indexURL: PYODIDE });
  await py.loadPackage(["numpy", "pandas"]);
  const lista = await (await fetch("motor/lista.json")).json();
  py.FS.mkdirTree("/motor/hess_telemetria");
  py.FS.mkdirTree("/motor/trazados");
  for (const f of lista) {
    const r = await fetch("motor/" + f);
    if (!r.ok) throw new Error("No se pudo cargar motor/" + f);
    py.FS.writeFile("/motor/" + f, await r.text());
  }
  py.runPython("import sys; sys.path.insert(0, '/motor'); import hess_telemetria.puente as puente");
  postMessage({ tipo: "progreso", texto: "Motor listo." });
  return py.globals.get("puente");
}

onmessage = async (e) => {
  const { id, accion, args } = e.data;
  try {
    arranque = arranque || iniciar();
    const puente = await arranque;
    let json;
    if (accion === "analizar") {
      json = puente.analizar_texto(args.texto, args.nombre, TRAZADO);
    } else if (accion === "comparar") {
      const a = args.a, b = args.b;
      json = puente.comparar_textos(a.texto, a.nombre, a.vuelta, a.etiqueta,
                                    b.texto, b.nombre, b.vuelta, b.etiqueta, TRAZADO);
    } else if (accion === "iniciar") {
      json = "{}";
    } else {
      throw new Error("Acción desconocida: " + accion);
    }
    postMessage({ id, ok: true, resultado: JSON.parse(json) });
  } catch (err) {
    arranque = arranque && (await arranque.catch(() => null)) ? arranque : null;
    const msg = String((err && err.message) || err);
    postMessage({ id, ok: false, error: msg.split("\n").filter(Boolean).slice(-1)[0] || msg });
  }
};
