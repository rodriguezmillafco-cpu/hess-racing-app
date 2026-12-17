// HESS Racing · app del equipo. Módulo 1: telemetría (subir, ver, comparar) y equipo.
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import { GALERIA } from "./galeria.js";

// Si el link del correo trae un error (vencido, ya usado…), se guarda antes de que Supabase limpie la dirección.
const errorDelLink = (() => {
  const p = new URLSearchParams(location.hash.replace(/^#\/?/, "") + "&" + location.search.slice(1));
  const cod = p.get("error_code"), desc = p.get("error_description");
  if (!cod && !desc) return null;
  if (cod === "otp_expired") return "El link venció o ya se usó. Pide uno nuevo.";
  return "El link no funcionó: " + (desc || cod).replace(/\+/g, " ");
})();
// Flujo "implicit": el link sirve aunque se abra en otro navegador que el que pidió el acceso.
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, detectSessionInUrl: true, flowType: "implicit" },
});
const $vista = document.getElementById("vista");
const estado = { sesion: null, miembro: undefined, pilotos: null };
const GOMAS = ["MG Blanca", "MG Amarilla", "MG Roja"];   // 2027: el equipo usa MG Blanca, que viene marcada de entrada
const CAMPOS_SETUP = [
  ["goma_tipo", "Tipo de goma", "lista", GOMAS],
  ["goma_vueltas", "Vueltas que tenía la goma", "number", "0"],
  ["relacion", "Relación", "text", "35"],
  ["carburacion", "Carburación (chicler, pin y aire)", "text", "ej. 125 / pin 3 / aire 1,5"],
  ["presion_frio", "Presión en frío por goma", "ruedas", "9.5"],
];
// Presión en frío: una por goma, ordenadas como se ve el kart desde arriba (adelante arriba).
const RUEDAS = [["presion_di", "DI"], ["presion_dd", "DD"], ["presion_ti", "TI"], ["presion_td", "TD"]];
const columnas = (k) => (k === "presion_frio" ? RUEDAS.map((r) => r[0]) : [k]);
const COLUMNAS_SETUP = CAMPOS_SETUP.flatMap(([k]) => columnas(k));
const decimal = (v) => { const n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : null; };
// Formulario del setup (lo usan Subir y la vista de una tanda). val: valores por columna; nr: campos "No registrado hoy".
function htmlSetup(val, nr, suf) {
  return CAMPOS_SETUP.map(([k, label, tipo, ph]) => {
    const dis = nr.has(k) ? "disabled" : "";
    const campo = tipo === "lista"
      ? `<label for="${k}-${suf}">${label}</label><select id="${k}-${suf}" data-k="${k}" ${dis}>${[...ph, ...(val[k] && !ph.includes(val[k]) ? [val[k]] : [])].map((o) =>
          `<option ${o === (val[k] || ph[0]) ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
      : tipo === "ruedas"
      ? `<span class="lbl" id="${k}-${suf}">${label}</span><div class="ruedas" role="group" aria-labelledby="${k}-${suf}">${RUEDAS.map(([c, ab]) =>
          `<label><span>${ab}</span><input id="${c}-${suf}" data-k="${c}" type="text" inputmode="decimal" placeholder="${esc(ph)}" value="${esc(val[c] ?? "")}" ${dis} aria-label="Presión en frío ${ab}"></label>`).join("")}</div>`
      : `<label for="${k}-${suf}">${label}</label><input id="${k}-${suf}" data-k="${k}" type="${tipo}" ${tipo === "number" ? 'inputmode="numeric" min="0"' : ""} placeholder="${esc(ph)}" value="${esc(val[k] ?? "")}" ${dis}>`;
    return `<div class="campo">${campo}<label class="nr"><input type="checkbox" data-nr="${k}" ${nr.has(k) ? "checked" : ""}> No registrado hoy</label></div>`;
  }).join("");
}
// Pasa el formulario a columnas de la base.
function filaSetup(val, nr) {
  const fila = { no_registrado: [...nr] };
  for (const [k, , tipo, ph] of CAMPOS_SETUP) for (const c of columnas(k)) {
    const v = nr.has(k) ? "" : String(val[c] ?? "").trim();
    fila[c] = tipo === "lista" && !nr.has(k) && v === "" ? ph[0] : v === "" ? null : tipo === "number" ? parseInt(v, 10) : tipo === "ruedas" ? decimal(v) : v;
  }
  return fila;
}

// ── Utilidades ────────────────────────────────────────────────────────
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v, d = 1) => (v === null || v === undefined || Number.isNaN(+v) ? "—" : (+v).toFixed(d));
function tiempo(s) {
  if (s === null || s === undefined || !isFinite(s)) return "—";
  const ms = Math.round(s * 1000), m = Math.floor(ms / 60000), r = ms % 60000;
  return `${m}:${String(Math.floor(r / 1000)).padStart(2, "0")}.${String(r % 1000).padStart(3, "0")}`;
}
function fechaLarga(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y) return esc(iso);
  return new Date(y, m - 1, d).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
}
function fechaCorta(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" }) : String(iso);
}
function hoyIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
let avisoTimer;
function aviso(texto) {
  const a = document.getElementById("aviso");
  a.textContent = texto;
  a.classList.add("ver");
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => a.classList.remove("ver"), 3500);
}
function pintar(html, ancho = false) {
  $vista.classList.toggle("ancho", ancho);
  $vista.innerHTML = html;
  $vista.focus({ preventScroll: true });
}
// Contraseña: apellido sin tildes ni espacios, en minúsculas, más el número de kart (ej. rodriguez314).
// Quien no corre (mecánicos, coaches, Enzo) lleva "hess" en vez del número (ej. sotomayorhess).
// "Francisco Rodríguez" → "F. Rodriguez" (como los títulos de las bitácoras). Usa el apellido si se escribió.
function nombreCorto(nombre, apellido) {
  const sinTilde = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const partes = sinTilde(nombre).split(/\s+/).filter(Boolean);
  const ap = sinTilde(apellido) || (partes.length > 1 ? partes[partes.length - 1] : "");
  if (!partes.length) return ap;
  return ap ? `${partes[0][0].toUpperCase()}. ${ap}` : partes[0];
}
// Al agregar una persona que corre: si ya está en Pilotos (mismo nombre o nombre corto) se completa; si no, se crea.
async function guardarPilotoDePersona(d, ps) {
  const clave = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const ya = ps.find((p) => clave(p.nombre) === clave(d.nombre) || clave(p.nombre_corto) === clave(d.nombre_corto));
  const datos = Object.fromEntries(Object.entries({ numero: d.numero, categoria: d.categoria, chasis: d.chasis }).filter(([, v]) => v != null));
  let er;
  if (ya) ({ error: er } = Object.keys(datos).length ? await sb.from("pilotos").update(datos).eq("id", ya.id) : { error: null });
  else ({ error: er } = await sb.from("pilotos").insert({ nombre: d.nombre, nombre_corto: d.nombre_corto, motor: "Rotax DD2", ...datos }));
  estado.pilotos = null; LS.set("pilotos", null);
  if (er) return er.code === "23505" ? "No quedó en Pilotos: ya existe otro piloto con ese nombre corto." : "No quedó en Pilotos: " + er.message;
  return ya ? `Ya estaba en Pilotos como ${ya.nombre_corto}${d.numero ? `: se le anotó el N° ${d.numero}` : ""}.` : `También quedó en Pilotos como ${d.nombre_corto}${d.numero ? `, con el N° ${d.numero}` : ""}.`;
}
function claveSugerida(apellido, numero) {
  const base = String(apellido || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const n = String(numero || "").replace(/\D/g, "");
  if (!base) return "";
  return base + (n || "hess");
}
const error = (e) => `<p class="error">${esc(e?.message || e)}</p>`;
function pendientesSetup(t) {
  const nr = new Set(t.no_registrado || []);
  return CAMPOS_SETUP.filter(([k]) => !nr.has(k) && columnas(k).some((c) => t[c] === null || t[c] === undefined || t[c] === "")).length;
}
function ruta() {
  const h = location.hash.replace(/^#\/?/, "");
  const [camino, query] = h.split("?");
  const [nombre, ...partes] = camino.split("/");
  return { nombre: nombre || "inicio", partes, q: new URLSearchParams(query || "") };   // la app parte en Inicio
}
async function pilotos() {
  if (!estado.pilotos) {
    const { data, error: e } = await sb.from("pilotos").select("*").order("nombre_corto");
    if (e) throw e;
    estado.pilotos = data;
  }
  return estado.pilotos;
}

// ── Motor de análisis (Pyodide en un worker) ──────────────────────────
let worker = null, seq = 0, alProgresar = () => {};
const pendientes = new Map();
function motor(accion, args = {}) {
  if (!worker) {
    worker = new Worker("motor-worker.js");
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.tipo === "progreso") return alProgresar(d.texto);
      const p = pendientes.get(d.id);
      pendientes.delete(d.id);
      if (p) d.ok ? p.res(d.resultado) : p.rej(new Error(d.error));
    };
  }
  return new Promise((res, rej) => {
    const id = ++seq;
    pendientes.set(id, { res, rej });
    worker.postMessage({ id, accion, args });
  });
}

// ── Gráfico de líneas (SVG a tamaño real) ─────────────────────────────
// Valor de una serie en la distancia x (las series vienen en una grilla ordenada).
function valorEn(xs, ys, x) {
  let lo = 0, hi = xs.length - 1;
  if (hi < 0) return NaN;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  return Math.abs(xs[hi] - x) < Math.abs(xs[lo] - x) ? ys[hi] : ys[lo];
}
// alCursor(x): se llama al mover el dedo o el mouse sobre el gráfico; div._cursor(x | null) dibuja la línea.
// textoCursor(x) arma lo que se muestra junto a la línea.
function grafico(div, { series, xmax, marcas = [], cero = false, unidad = "", alCursor = null, textoCursor = null }) {
  let escala = null, cursorX = null;
  const dibujarCursor = () => {
    const g = div.querySelector(".cursor"), tip = div.querySelector(".tip");
    if (!g || !escala) return;
    if (cursorX === null) { g.innerHTML = ""; if (tip) tip.hidden = true; return; }
    const { X, Y, m, H, W } = escala, x = X(cursorX);
    let h = `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink)" stroke-width="1"/>`;
    for (const se of series) {
      const y = valorEn(se.x, se.y, cursorX);
      if (isFinite(y)) h += `<circle cx="${x}" cy="${Y(y)}" r="4.5" fill="${se.color}" stroke="var(--bg)" stroke-width="2"/>`;
    }
    g.innerHTML = h;
    if (tip && textoCursor) {
      tip.innerHTML = textoCursor(cursorX);
      tip.hidden = false;
      const izq = x > W / 2;
      tip.style.left = izq ? "" : `${x + 10}px`;
      tip.style.right = izq ? `${W - x + 10}px` : "";
    }
  };
  const dibujar = () => {
    const W = div.clientWidth, H = div.clientHeight;
    if (!W || !H) return;
    const m = { l: 44, r: 10, t: 28, b: 22 };
    let ymin = Infinity, ymax = -Infinity;
    for (const s of series) for (const y of s.y) if (isFinite(y)) { ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
    if (cero) { ymin = Math.min(ymin, 0); ymax = Math.max(ymax, 0); }
    if (!isFinite(ymin)) return;
    const pad = (ymax - ymin) * 0.06 || 1;
    ymin -= pad; ymax += pad;
    const X = (x) => m.l + (x / xmax) * (W - m.l - m.r);
    const Y = (y) => H - m.b - ((y - ymin) / (ymax - ymin)) * (H - m.t - m.b);
    escala = { X, Y, m, H, W };
    let s = "";
    const paso = Math.pow(10, Math.floor(Math.log10((ymax - ymin) / 4)));
    const tick = [1, 2, 5, 10].map((k) => k * paso).find((k) => (ymax - ymin) / k <= 5) || paso * 10;
    for (let y = Math.ceil(ymin / tick) * tick; y <= ymax; y += tick) {
      s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(y)}" y2="${Y(y)}" stroke="var(--line)"/>`;
      s += `<text x="${m.l - 6}" y="${Y(y) + 4}" text-anchor="end">${+y.toFixed(3)}${unidad}</text>`;
    }
    let ult = [-99, -99];
    marcas.forEach((mk) => {
      const x = X(mk.x);
      s += `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${H - m.b}" stroke="var(--line)" stroke-dasharray="2 3"/>`;
      const fila = x - ult[0] >= 26 ? 0 : x - ult[1] >= 26 ? 1 : -1;
      if (fila < 0) return;
      ult[fila] = x;
      s += `<text x="${x}" y="${fila ? m.t - 3 : m.t - 15}" text-anchor="middle">${esc(mk.label)}</text>`;
    });
    if (cero) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--mute)"/>`;
    for (const se of series) {
      let d = "";
      se.x.forEach((x, i) => { if (isFinite(se.y[i])) d += `${d ? "L" : "M"}${X(x).toFixed(1)},${Y(se.y[i]).toFixed(1)}`; });
      s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round"/>`;
    }
    s += `<text x="${W - m.r}" y="${H - 6}" text-anchor="end">m</text>`;
    div.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(div.dataset.titulo || "Gráfico")}">${s}<g class="cursor"></g></svg>`
      + (textoCursor ? '<div class="tip" hidden></div>' : "");
    dibujarCursor();
    if (alCursor) {
      const svg = div.querySelector("svg");
      const mover = (ev) => {
        const r = svg.getBoundingClientRect();
        const x = ((ev.clientX - r.left) - m.l) / (W - m.l - m.r) * xmax;
        alCursor(Math.max(0, Math.min(xmax, x)));
      };
      svg.addEventListener("pointermove", mover);
      svg.addEventListener("pointerdown", mover);
      svg.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse") alCursor(null); });
    }
  };
  div._cursor = (x) => { cursorX = x; dibujarCursor(); };
  const ro = new ResizeObserver(dibujar);
  ro.observe(div);
  div._ro = ro;
  dibujar();
}
const marcasCurvas = (curvas) => (curvas || []).map((c) => ({ x: c.apex_m, label: "C" + c.n }));

// ── Entrar ────────────────────────────────────────────────────────────
// Rol Piloto: ve el setup y el checklist pero no los cambia (para que nadie mueva algo por error).
// Puede subir su telemetría; el setup de esa tanda sale de su ficha. La base de datos aplica la misma regla (0006).
const puedeEditar = () => !!estado.miembro && estado.miembro.rol !== "piloto";
const avisoSoloVer = (que) => `<p class="solo-ver"><span>Tu perfil es <b>Piloto</b>: puedes ver ${que}, pero no hacer cambios. Si algo está mal, avísale a un mecánico o a Enzo.</span></p>`;

function vistaEntrar() {
  document.getElementById("nav").hidden = true;
  document.getElementById("nav-visita").hidden = true;
  document.querySelector(".barra").hidden = true;   // el logo va en la foto
  pintar(`<section class="acceso">
    <div class="acceso-foto">${fotoResp(GALERIA.entrada)}
      <div><img class="placa" src="img/logo-placa.png" alt="Logo HESS Racing"><h1>HESS Racing</h1></div></div>
    <div class="acceso-form">
    <p class="volver"><a href="#/inicio">← Volver al inicio</a></p>
    <h2>Entrar</h2>
    <p class="mute">Solo para el equipo: checklist, setup, telemetría y tandas.</p>
    ${errorDelLink ? error(errorDelLink) : ""}
    <form id="f-clave" class="tarjeta">
      <label for="correo">Correo</label>
      <input id="correo" type="email" autocomplete="username" required inputmode="email" autocapitalize="off">
      <label for="clave" style="margin-top:12px">Contraseña</label>
      <input id="clave" type="password" autocomplete="current-password" required>
      <p style="margin-top:12px"><button type="submit">Entrar</button></p>
      <p class="mute">¿No tienes contraseña o la olvidaste? Pídele a un administrador del equipo que te dé una nueva.</p>
    </form>
    <div id="msg-entrar"></div>
    <details class="mute"><summary>Entrar con un link al correo</summary>
      <form id="f-correo" style="margin-top:8px">
        <label for="correo2">Correo</label>
        <input id="correo2" type="email" autocomplete="email" required inputmode="email" autocapitalize="off">
        <p style="margin-top:12px"><button class="sec" type="submit">Enviar link</button></p>
      </form>
    </details>
    </div>
  </section>`, true);
  const msg = document.getElementById("msg-entrar");
  document.getElementById("f-clave").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.submitter; b.disabled = true;
    const { error: er } = await sb.auth.signInWithPassword({
      email: document.getElementById("correo").value.trim().toLowerCase(),
      password: document.getElementById("clave").value,
    });
    b.disabled = false;
    if (er) msg.innerHTML = error(/invalid/i.test(er.message) ? "Correo o contraseña incorrectos." : er.message);
  };
  document.getElementById("f-correo").onsubmit = async (e) => {
    e.preventDefault();
    const correo = document.getElementById("correo2").value.trim().toLowerCase();
    const b = e.submitter; b.disabled = true;
    const { error: er } = await sb.auth.signInWithOtp({ email: correo, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
    b.disabled = false;
    msg.innerHTML = er ? error(/rate limit/i.test(er.message) ? "Se mandaron demasiados correos. Espera una hora o entra con contraseña." : er.message)
                       : `<p>Listo. Revisa ${esc(correo)} y toca el link.</p>`;
  };
}
// Primera entrada con contraseña temporal, o desde "Mi cuenta".
function vistaClave(obligatoria) {
  document.getElementById("nav").hidden = obligatoria;
  pintar(`<section class="entrar">
    <h1>${obligatoria ? "Elige tu contraseña" : "Mi cuenta"}</h1>
    <p class="mute">${obligatoria ? "Entraste con una contraseña temporal. Elige una tuya para seguir." : `Entraste como <strong>${esc(estado.sesion.user.email)}</strong>.`}</p>
    <form id="f-nueva" class="tarjeta">
      <label for="nueva">Contraseña nueva (mínimo 6 caracteres)</label>
      <input id="nueva" type="password" autocomplete="new-password" minlength="6" required>
      <label for="nueva2" style="margin-top:12px">Repítela</label>
      <input id="nueva2" type="password" autocomplete="new-password" minlength="6" required>
      <p style="margin-top:12px"><button type="submit">Guardar contraseña</button></p>
    </form>
    <div id="msg-clave"></div>
    <p><button class="sec" id="salir3" type="button">Salir</button></p>
  </section>`);
  document.getElementById("salir3").onclick = () => sb.auth.signOut();
  document.getElementById("f-nueva").onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById("msg-clave");
    const a = document.getElementById("nueva").value, b2 = document.getElementById("nueva2").value;
    if (a !== b2) { msg.innerHTML = error("Las dos contraseñas no son iguales."); return; }
    const b = e.submitter; b.disabled = true;
    const { error: er } = await sb.auth.updateUser({ password: a });
    if (er) { b.disabled = false; msg.innerHTML = error(/different/i.test(er.message) ? "Tiene que ser distinta de la temporal." : er.message); return; }
    await sb.rpc("clave_cambiada");
    estado.miembro.debe_cambiar_clave = false;
    aviso("Contraseña guardada");
    if (!obligatoria) { b.disabled = false; e.target.reset(); }
    else if (location.hash === "#/inicio") render();
    else location.hash = "#/inicio";
  };
}
function vistaNoAutorizado() {
  document.getElementById("nav").hidden = true;
  pintar(`<section class="entrar"><h1>Sin acceso todavía</h1>
    <p>Entraste como <strong>${esc(estado.sesion.user.email)}</strong>, pero ese correo no está en el equipo.</p>
    <p>Pídele a un administrador que te agregue en <em>Equipo</em>.</p>
    <p><button class="sec" id="salir2" type="button">Usar otro correo</button></p></section>`);
  document.getElementById("salir2").onclick = () => sb.auth.signOut();
}

// ── Tandas ────────────────────────────────────────────────────────────
async function vistaTandas() {
  pintar(`<div class="entre"><h1>Tandas</h1><a class="boton" href="#/subir">Subir telemetría</a></div><div id="lista" class="lista"><p class="cargando">Cargando…</p></div>`);
  const { data, error: e } = await sb.from("tandas")
    .select("id,fecha,hora_inicio,archivo,trazado,circuito,mejor_vuelta_s,mejor_vuelta_n,ideal_s,goma_tipo,goma_vueltas,relacion,carburacion,presion_di,presion_dd,presion_ti,presion_td,no_registrado,pilotos(nombre_corto)")
    .order("fecha", { ascending: false }).order("subido_en", { ascending: false }).limit(300);
  const $l = document.getElementById("lista");
  if (e) { $l.innerHTML = error(e); return; }
  if (!data.length) { $l.innerHTML = `<div class="tarjeta suave"><p>Todavía no hay tandas. Sube el CSV que exporta Race Studio desde el computador.</p><a class="boton" href="#/subir">Subir la primera</a></div>`; return; }
  const dias = new Map();
  for (const t of data) { if (!dias.has(t.fecha)) dias.set(t.fecha, []); dias.get(t.fecha).push(t); }
  $l.innerHTML = [...dias].map(([fecha, ts]) => `<section class="dia"><h2>${esc(fechaLarga(fecha))}</h2>${ts.map((t) => {
    const p = pendientesSetup(t);
    return `<a class="tanda" href="#/tanda/${esc(t.id)}">
      <span><strong>${esc(t.pilotos?.nombre_corto || "—")}</strong><small>${esc(t.archivo)} · ${esc(t.hora_inicio || "")} · ${esc(t.trazado)} ${esc(t.circuito)}</small></span>
      <span class="t">${tiempo(t.mejor_vuelta_s)}<small>mejor${t.mejor_vuelta_n ? " · V" + esc(t.mejor_vuelta_n) : ""} · ideal ${tiempo(t.ideal_s)}</small></span>
      <span class="setup">${p ? `<span class="chip mal">Setup pendiente (${p})</span>` : '<span class="chip ok">Setup completo</span>'}</span>
    </a>`;
  }).join("")}</section>`).join("");
}

// ── Subir ─────────────────────────────────────────────────────────────
async function vistaSubir() {
  const ps = await pilotos();
  const items = [];
  // Fichas de setup de cada piloto (si el módulo de setup ya está activado en la base de datos).
  let datosSetup = null;
  try { datosSetup = await cargarDatosSetup(); } catch (e) { if (!esFaltaTabla(e)) console.warn(e); }
  const fichas = new Map();
  const fichaPiloto = (id) => {
    if (!datosSetup || !id) return null;
    if (!fichas.has(id)) { const p = datosSetup.ps.find((x) => x.id === id); fichas.set(id, p ? fichaDe(p, datosSetup.cambios) : null); }
    return fichas.get(id);
  };
  // Llena con la ficha lo que el mecánico no ha tocado en esta tanda.
  const aplicarFicha = (it) => {
    const f = fichaPiloto(it.setup.piloto_id);
    if (!f) return;
    const desde = setupTandaDesdeFicha(f);
    for (const [c, v] of Object.entries(desde)) if (!it.tocados.has(c) && !(it.nr.has(c) || (c.startsWith("presion_") && it.nr.has("presion_frio")))) it.setup[c] = v;
  };
  const nombrePiloto = (id) => ps.find((x) => x.id === id)?.nombre_corto || "";
  const difFicha = (it) => {
    const f = fichaPiloto(it.setup.piloto_id);
    if (!f) return [];
    const n = fichaDesdeTanda(filaSetup(it.setup, it.nr));
    return Object.keys(n).filter((k) => !igual(f[k], n[k]) && !(typeof n[k] === "number" && +f[k] === n[k])).map((k) => `${ETIQ_FICHA[k]} ${mostrarCampo(k, f[k])} → ${mostrarCampo(k, n[k])}`);
  };
  const textoDif = (it) => {
    const d = difFicha(it);
    if (!d.length) return "Sin cambios: la ficha queda igual.";
    const vieja = it.res?.meta?.fecha_iso && it.res.meta.fecha_iso < hoyIso();   // queda a la hora de la tanda: no pisa lo anotado después
    return (vieja ? "Se anota en la ficha con la fecha de la tanda (no cambia lo anotado después): " : "Se guarda en la ficha: ") + d.join(" · ");
  };
  pintar(`<h1>Subir telemetría</h1>
    <p class="mute">Exporta cada tanda desde Race Studio como CSV y súbelas aquí. El análisis corre en este computador; después queda guardado para todo el equipo.</p>
    <label class="drop" id="drop" for="archivos"><strong>Arrastra los CSV aquí o toca para elegirlos</strong><br><span class="mute">Puedes subir varias tandas a la vez</span>
      <input id="archivos" type="file" accept=".csv,text/csv" multiple></label>
    <p class="progreso" id="progreso"></p>
    <div id="items"></div>
    <p id="acciones" hidden><button id="subir-todo" type="button">Guardar tandas</button></p>`);
  const $items = document.getElementById("items");
  const $prog = document.getElementById("progreso");
  alProgresar = (t) => { $prog.textContent = t; };
  motor("iniciar").catch(() => {});

  let guardando = false;
  // ✕ para sacar de la lista un archivo agregado por error (antes de guardarlo).
  const x = (it, i) => (guardando ? "" : `<button type="button" class="x-quitar" data-quitar="${i}" aria-label="Quitar ${esc(it.nombre)} de la lista" title="Quitar de la lista">✕</button>`);
  const tarjeta = (it, i) => {
    const r = it.res;
    if (it.estado === "analizando") return `<div class="tarjeta con-x">${x(it, i)}<h3>${esc(it.nombre)}</h3><p class="mute">Analizando…</p></div>`;
    if (it.estado === "error") return `<div class="tarjeta con-x">${x(it, i)}<h3>${esc(it.nombre)}</h3>${error(it.error)}</div>`;
    if (it.estado === "subida") return `<div class="tarjeta suave"><h3>${esc(it.nombre)} <span class="chip ok">Guardada</span></h3><a href="#/tanda/${esc(it.id)}">Ver la tanda</a></div>`;
    const sugerido = ps.find((p) => p.nombre_logger && p.nombre_logger.toLowerCase() === String(r.meta.racer).toLowerCase());
    return `<div class="tarjeta con-x" data-i="${i}">${x(it, i)}
      <div class="entre"><h3>${esc(it.nombre)} · ${esc(r.meta.fecha_iso ? fechaLarga(r.meta.fecha_iso) : r.meta.fecha)} · ${esc(r.meta.hora)}</h3>
        <span class="t num" style="font-size:24px">${esc(r.mejor ? r.mejor.tiempo : "—")} <small class="mute">${esc(r.mejor ? r.mejor.etiqueta : "")}</small></span></div>
      <p class="mute">${esc(r.meta.trazado)} ${esc(r.meta.circuito)} · ${r.vueltas.length} vueltas · ideal ${esc(r.ideal.tiempo)} · el MyChron dice “${esc(r.meta.racer)}”</p>
      ${it.dup ? '<p class="error">Esta tanda ya estaba subida (mismo archivo, día y hora). Si la guardas, queda repetida.</p>' : ""}
      ${r.meta.trazado !== "T-4" ? '<p class="error">El análisis por curvas usa el trazado KLP T-4. Si esta tanda es de otro trazado, los números por curva no sirven.</p>' : ""}
      <div class="campos" style="margin-top:10px">
        <div class="campo"><label for="p-${i}">Piloto (confírmalo)</label>
          <select id="p-${i}" data-k="piloto_id"><option value="">Elegir…</option>${ps.map((p) => `<option value="${esc(p.id)}" ${(it.setup.piloto_id || sugerido?.id) === p.id ? "selected" : ""}>${esc(p.nombre_corto)}</option>`).join("")}</select></div>
        ${htmlSetup(it.setup, it.nr, i)}
      </div>
      ${datosSetup && it.setup.piloto_id && !puedeEditar() ? `<p class="desde">Setup tomado de la ficha de <strong>${esc(nombrePiloto(it.setup.piloto_id))}</strong>. Tu perfil es Piloto: el setup no se puede cambiar aquí. Si algo fue distinto en esta tanda, un mecánico lo corrige después en la tanda.</p>` : ""}
      ${datosSetup && it.setup.piloto_id && puedeEditar() ? `<p class="desde">Setup tomado de la ficha de <strong>${esc(nombrePiloto(it.setup.piloto_id))}</strong>. Cambia solo lo que fue distinto en esta tanda.</p>
        <label class="guardar-ficha"><input type="checkbox" data-guardar="${i}" ${it.guardarFicha ? "checked" : ""}> <span>Guardar en la ficha de ${esc(nombrePiloto(it.setup.piloto_id))} lo que cambie aquí
          <small class="mute" data-dif="${i}">${esc(textoDif(it))}</small></span></label>` : ""}
      ${i > 0 && puedeEditar() ? `<p style="margin-top:10px"><button class="sec" type="button" data-copiar="${i}">Copiar setup de la tanda anterior</button></p>` : ""}
    </div>`;
  };
  const repintar = () => {
    $items.innerHTML = items.map(tarjeta).join("");
    if (!puedeEditar()) $items.querySelectorAll("[data-k]:not([data-k=piloto_id]), [data-nr]").forEach((x) => (x.disabled = true));
    document.getElementById("acciones").hidden = !items.some((it) => it.estado === "listo");
    let otraVez = false;
    items.forEach((it, i) => {
      if (it.estado === "listo" && !it.setup.piloto_id) { const s = document.getElementById("p-" + i); if (s && s.value) { it.setup.piloto_id = s.value; aplicarFicha(it); otraVez = true; } }
    });
    if (otraVez) repintar();
  };
  $items.oninput = $items.onchange = (e) => {
    const card = e.target.closest("[data-i]");
    if (!card) return;
    const it = items[+card.dataset.i];
    if (e.target.dataset.guardar !== undefined) { it.guardarFicha = e.target.checked; return; }
    if (e.target.dataset.k === "piloto_id") {
      it.setup.piloto_id = e.target.value;
      if (e.type === "change") { aplicarFicha(it); repintar(); }
      return;
    }
    if (e.target.dataset.k) { it.setup[e.target.dataset.k] = e.target.value; it.tocados.add(e.target.dataset.k); }
    const d = card.querySelector("[data-dif]");
    if (d) d.textContent = textoDif(it);
    if (e.target.dataset.nr) {
      const k = e.target.dataset.nr;
      e.target.checked ? it.nr.add(k) : it.nr.delete(k);
      if (e.type === "change") repintar();
    }
  };
  $items.onclick = (e) => {
    const q = e.target.closest("[data-quitar]");
    if (q) {
      const [it] = items.splice(+q.dataset.quitar, 1);
      if (it) { it.quitado = true; aviso(`${it.nombre} se quitó de la lista`); }
      repintar();
      return;
    }
    const i = e.target.dataset.copiar;
    if (i === undefined) return;
    const prev = items[i - 1], it = items[i];
    for (const c of COLUMNAS_SETUP) { it.setup[c] = prev.setup[c]; it.tocados.add(c); }
    it.nr = new Set(prev.nr);
    repintar();
  };

  async function agregar(files) {
    for (const f of files) {
      const it = { nombre: f.name, file: f, estado: "analizando", setup: {}, nr: new Set(), tocados: new Set(), guardarFicha: puedeEditar() };
      items.push(it);
      repintar();
      try {
        it.texto = await f.text();
        it.res = await motor("analizar", { texto: it.texto, nombre: f.name });
        if (it.quitado) continue;   // lo sacaron de la lista mientras se analizaba
        const m = it.res.meta;
        const { data: dup } = await sb.from("tandas").select("id").eq("archivo", f.name).eq("fecha", m.fecha_iso || hoyIso()).eq("hora_inicio", m.hora || "").limit(1);
        it.dup = !!(dup && dup.length);
        it.estado = "listo";
        const sugerido = ps.find((p) => p.nombre_logger && p.nombre_logger.toLowerCase() === String(m.racer).toLowerCase());
        if (sugerido) { it.setup.piloto_id = sugerido.id; aplicarFicha(it); }
      } catch (er) {
        it.estado = "error";
        it.error = "No se pudo leer como CSV de AiM: " + (er.message || er);
      }
      repintar();
    }
    $prog.textContent = "";
  }
  const $in = document.getElementById("archivos"), $drop = document.getElementById("drop");
  $in.onchange = () => agregar([...$in.files]);
  $drop.ondragover = (e) => { e.preventDefault(); $drop.classList.add("sobre"); };
  $drop.ondragleave = () => $drop.classList.remove("sobre");
  $drop.ondrop = (e) => { e.preventDefault(); $drop.classList.remove("sobre"); agregar([...e.dataTransfer.files].filter((f) => /\.csv$/i.test(f.name))); };

  document.getElementById("subir-todo").onclick = async (e) => {
    const listos = items.filter((it) => it.estado === "listo");
    const sinPiloto = listos.filter((it) => !it.setup.piloto_id);
    if (sinPiloto.length) { aviso("Elige el piloto de " + sinPiloto.map((it) => it.nombre).join(", ")); return; }
    e.target.disabled = true;
    guardando = true; repintar();
    for (const it of listos) {
      $prog.textContent = `Guardando ${it.nombre}…`;
      try {
        const r = it.res, fecha = r.meta.fecha_iso || hoyIso();
        const path = `${fecha}/${crypto.randomUUID()}-${it.nombre.replace(/[^\w.-]/g, "_")}`;
        const up = await sb.storage.from("telemetria").upload(path, it.file, { contentType: "text/csv", upsert: false });
        if (up.error) throw up.error;
        const fila = {
          piloto_id: it.setup.piloto_id, fecha, hora_inicio: r.meta.hora, circuito: r.meta.circuito, trazado: r.meta.trazado,
          archivo: it.nombre, archivo_path: path, racer_logger: r.meta.racer,
          mejor_vuelta_s: r.mejor?.s ?? null, mejor_vuelta_n: r.mejor?.numero ?? null, ideal_s: r.ideal?.s ?? null,
          analisis: r, version_motor: r.version_motor, ...filaSetup(it.setup, it.nr),
        };
        const { data, error: er } = await sb.from("tandas").insert(fila).select("id").single();
        if (er) throw er;
        it.estado = "subida"; it.id = data.id;
        // Lo que cambió respecto de la ficha queda también en la ficha del piloto.
        const f = it.guardarFicha ? fichaPiloto(fila.piloto_id) : null;
        if (f) {
          const n = fichaDesdeTanda(fila);
          const ks = Object.keys(n).filter((k) => !igual(f[k], n[k]) && !(typeof n[k] === "number" && +f[k] === n[k]));
          if (ks.length) {
            const cambio = { id: crypto.randomUUID(), piloto_id: fila.piloto_id, origen: "tanda", detalle: it.nombre,
              valores: Object.fromEntries(ks.map((k) => [k, n[k]])), antes: Object.fromEntries(ks.map((k) => [k, f[k] ?? null])), por_nombre: primerNombre(),
              en: instanteTanda(fila.fecha, fila.hora_inicio)?.toISOString() || ahora() };   // así una tanda vieja no pisa la ficha de hoy
            encolarSetup("setup_cambios", cambio);
            Object.assign(f, cambio.valores);
          }
        }
      } catch (er) {
        it.estado = "error"; it.error = "No se pudo guardar: " + (er.message || er);
      }
      repintar();
    }
    $prog.textContent = "";
    e.target.disabled = false;
    guardando = false; repintar();
    aviso("Tandas guardadas");
  };
}

// ── Una tanda ─────────────────────────────────────────────────────────
// Subir bitácoras desde la app: listo y probado, pero en pausa (Francisco, 15 Dic). Con false la pantalla queda como antes.
const SUBIR_BITACORAS = false;
async function vistaTanda(id) {
  pintar('<p class="cargando">Cargando…</p>');
  const { data: t, error: e } = await sb.from("tandas").select("*, pilotos(nombre, nombre_corto, chasis, motor, categoria)").eq("id", id).maybeSingle();
  if (e || !t) { pintar(error(e || "No existe esa tanda")); return; }
  const a = t.analisis || {};
  const mejorN = a.mejor?.numero;
  const curvas = (a.curvas && a.curvas[mejorN]) || [];
  const disp = a.disponible_s || {};
  const motorR = a.motor || {};
  const p = t.pilotos || {};
  const { data: bits } = await sb.from("bitacoras").select("id,titulo,tipo,fecha,html_path,tandas").contains("tandas", [id]);
  const admin = SUBIR_BITACORAS && estado.miembro.rol === "admin";
  pintar(`<p><a href="#/tandas">← Tandas</a></p>
    <div class="entre"><div><h1>${esc(p.nombre_corto)} · ${esc(t.archivo)}</h1>
      <p class="mute">${esc(fechaLarga(t.fecha))} · ${esc(t.hora_inicio || "")} · ${esc(t.trazado)} ${esc(t.circuito)}${p.chasis || p.motor ? " · " + esc([p.chasis, p.motor].filter(Boolean).join(", ")) : ""}</p></div>
      <div class="fila"><a class="boton" href="#/versus?a=${esc(id)}">Comparar</a><button class="sec" id="bajar" type="button">Descargar CSV</button></div></div>
    <div class="figs">
      <div class="fig"><div class="num">${tiempo(t.mejor_vuelta_s)}</div><span>mejor vuelta${mejorN ? " (V" + esc(mejorN) + ")" : ""}</span></div>
      <div class="fig"><div class="num">${tiempo(t.ideal_s)}</div><span>vuelta ideal (suma de mejores tramos)</span></div>
      <div class="fig"><div class="num">${t.mejor_vuelta_s && t.ideal_s ? num(t.mejor_vuelta_s - t.ideal_s, 3) + " s" : "—"}</div><span>tiempo disponible</span></div>
      <div class="fig"><div class="num">${num(motorR.v_max_kmh, 1)}</div><span>velocidad máxima (km/h)</span></div>
    </div>
    ${(bits && bits.length) || admin ? `<h2>Bitácoras</h2>
      ${bits && bits.length ? `<div class="bits">${bits.map((b) => `<div class="bit"><button class="sec" type="button" data-bit="${esc(b.html_path)}"><span class="chip">${b.tipo === "versus" ? "Versus" : "Bitácora"}</span> ${esc(b.titulo)}</button>
        ${admin ? `<button class="link" type="button" data-borrar-bit="${esc(b.id)}">Borrar</button>` : ""}</div>`).join("")}</div>` : '<p class="mute">Todavía no hay bitácoras de esta tanda.</p>'}
      ${admin ? '<div id="bit-form"><button class="sec" type="button" id="bit-abrir">+ Subir bitácora</button></div>' : ""}
      <div id="bitacora"></div>` : ""}
    <h2>Setup de la tanda</h2>
    ${puedeEditar() ? "" : avisoSoloVer("el setup de esta tanda")}
    <form id="f-setup" class="tarjeta suave"><fieldset class="sin-marco" ${puedeEditar() ? "" : "disabled"}><div class="campos">
      ${htmlSetup(t, new Set(t.no_registrado || []), "s")}
    </div></fieldset>${t.presion_frio && RUEDAS.every(([c]) => t[c] === null) ? `<p class="mute">Antes se anotó una sola presión para todas las gomas: ${esc(t.presion_frio)}.</p>` : ""}<p style="margin-top:12px">${puedeEditar() ? '<button type="submit">Guardar setup</button> ' : ""}${pendientesSetup(t) ? `<span class="chip mal">Faltan ${pendientesSetup(t)}</span>` : '<span class="chip ok">Completo</span>'}</p></form>
    <h2>Vueltas</h2>
    <div class="scroll"><table><thead><tr><th>Vuelta</th><th class="n">Tiempo</th><th class="n">Dif.</th><th>Tipo</th><th class="n">Dist. GPS</th><th>Nota</th></tr></thead><tbody>
      ${(a.vueltas || []).map((v) => `<tr class="${v.vuelta === "V" + mejorN ? "mejor" : v.tipo === "lanzada" ? "" : "apagada"}"><td>${esc(v.vuelta)}</td><td class="n">${esc(v.tiempo)}</td><td class="n">${v.dif_mejor_s === null ? "" : "+" + num(v.dif_mejor_s, 3)}</td><td>${esc(v.tipo)}</td><td class="n">${num(v.distancia_m, 0)} m</td><td>${esc(v.nota)}</td></tr>`).join("")}
    </tbody></table></div>
    <h2>Velocidad en la mejor vuelta</h2>
    <div class="grafico" id="g-vel" data-titulo="Velocidad contra distancia"></div>
    <h2>Mejor vuelta, curva por curva</h2>
    <p class="mute">Disponible = tramo de la mejor vuelta menos el mejor tramo de la tanda. Las curvas marcadas “en aceleración” no tienen mínimo de velocidad propio.</p>
    <div class="scroll"><table><thead><tr><th>Curva</th><th class="n">Tramo</th><th class="n">Disponible</th><th class="n">Apex</th><th class="n">Frenada</th><th class="n">Vel. frenada</th><th class="n">g frenada</th><th class="n">Salida</th><th class="n">g lateral</th></tr></thead><tbody>
      ${curvas.map((c) => { const d = disp["C" + c.curva]; return `<tr><td>C${esc(c.curva)}${c.en_aceleracion ? ' <span class="chip">en aceleración</span>' : ""}</td>
        <td class="n">${num(c.tramo_s, 3)}</td><td class="n">${d === undefined || d === null ? "—" : d < 0.0005 ? '<span class="chip ok">mejor</span>' : "+" + Math.round(d * 1000) + " ms"}</td>
        <td class="n">${num(c.apex_kmh, 1)} <span class="mute">@${num(c.apex_m, 0)} m</span></td><td class="n">${c.frenada_m === null ? "—" : num(c.frenada_m, 0) + " m"}</td>
        <td class="n">${num(c.v_frenada_kmh, 1)}</td><td class="n">${num(c.g_frenada, 2)}</td><td class="n">${num(c.salida_fija_kmh, 1)}</td><td class="n">${num(c.lat_max_g, 2)}</td></tr>`; }).join("")}
    </tbody></table></div>
    <h2>Motor</h2>
    <div class="figs">
      <div class="fig"><div class="num">${num(motorR.rpm_max, 0)}</div><span>RPM máxima (filtrada)</span></div>
      <div class="fig"><div class="num">${num(motorR.relacion_efectiva_rpm_por_kmh, 1)}</div><span>relación efectiva (rpm por km/h, &gt;95 km/h)</span></div>
      <div class="fig"><div class="num">${num(motorR.rpm_cambio_mediana, 0)}</div><span>RPM típica al cambiar</span></div>
      <div class="fig"><div class="num">${motorR.agua_c ? num(motorR.agua_c.mediana, 1) + " °C" : "—"}</div><span>temperatura de agua (mediana)</span></div>
    </div>
    <p class="mute">Motor de análisis ${esc(t.version_motor || "")} · subida ${esc(new Date(t.subido_en).toLocaleString("es-CL"))}${estado.miembro.rol === "admin" ? ' · <button class="link" id="borrar" type="button">Borrar tanda</button>' : ""}</p>`);

  if (a.traza_mejor) grafico(document.getElementById("g-vel"), {
    series: [{ x: a.traza_mejor.dn, y: a.traza_mejor.speed, color: "var(--a)" }], xmax: a.largo_ref_m || 1772.6, marcas: marcasCurvas(a.curvas_trazado),
  });
  const f = document.getElementById("f-setup");
  f.onchange = (e) => {
    const k = e.target.dataset.nr;
    if (k) for (const c of columnas(k)) document.getElementById(c + "-s").disabled = e.target.checked;
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const val = {}, nr = new Set();
    f.querySelectorAll("[data-k]").forEach((x) => (val[x.dataset.k] = x.value));
    f.querySelectorAll("[data-nr]").forEach((x) => x.checked && nr.add(x.dataset.nr));
    const { error: er } = await sb.from("tandas").update(filaSetup(val, nr)).eq("id", id);
    if (er) aviso("No se pudo guardar: " + er.message); else { aviso("Setup guardado"); vistaTanda(id); }
  };
  document.getElementById("bajar").onclick = async () => {
    const { data, error: er } = await sb.storage.from("telemetria").createSignedUrl(t.archivo_path, 120, { download: t.archivo });
    if (er) aviso(er.message); else location.href = data.signedUrl;
  };
  const $b = document.getElementById("borrar");
  if ($b) $b.onclick = async () => {
    if ($b.dataset.ok !== "1") { $b.dataset.ok = "1"; $b.textContent = "Toca de nuevo para borrar"; return; }
    await sb.storage.from("telemetria").remove([t.archivo_path]);
    const { error: er } = await sb.from("tandas").delete().eq("id", id);
    if (er) aviso(er.message); else { aviso("Tanda borrada"); location.hash = "#/tandas"; }
  };
  // Subir una bitácora (archivo HTML que escribe Claude) y dejarla en las tandas que analiza. Solo administradores.
  const $ab = document.getElementById("bit-abrir");
  if ($ab) $ab.onclick = async () => {
    const { data: delDia } = await sb.from("tandas").select("id,fecha,hora_inicio,archivo,piloto_id,pilotos(nombre_corto)").eq("fecha", t.fecha);
    const tandasDia = (delDia || [t]).map((x) => ({ ...x, en: instanteTanda(x.fecha, x.hora_inicio) })).sort((a, b) => (a.pilotos?.nombre_corto || "").localeCompare(b.pilotos?.nombre_corto || "") || a.en - b.en);
    const marcar = (tipo) => document.querySelectorAll("[data-bit-t]").forEach((c) => {
      const x = tandasDia.find((y) => y.id === c.value);
      c.checked = x.id === id || (tipo === "versus" ? true : x.piloto_id === t.piloto_id);
    });
    document.getElementById("bit-form").innerHTML = `<form id="f-bit" class="tarjeta suave"><h3>Subir bitácora</h3>
      <p class="mute" style="margin-top:0">El archivo que te pasa Claude (termina en .html). Queda en las tandas que marques y lo ve todo el equipo.</p>
      <label for="bit-archivo">Archivo</label><input id="bit-archivo" type="file" accept=".html,.htm,text/html" required>
      <span class="lbl" id="bit-tipo-l" style="margin-top:10px">Tipo</span>
      <div class="seg seg-txt" role="group" aria-labelledby="bit-tipo-l" id="bit-tipo"><button type="button" data-tipo="piloto" aria-pressed="true">Bitácora del piloto</button><button type="button" data-tipo="versus" aria-pressed="false">Versus</button></div>
      <label for="bit-titulo" style="margin-top:10px">Título</label><input id="bit-titulo" required maxlength="120" placeholder="ej. Analisis F. Rodriguez T-4 KLP 12 Dic">
      <fieldset class="sin-marco" style="margin-top:10px"><legend class="lbl">Tandas de ese día donde aparece</legend>
        ${tandasDia.map((x) => `<label class="bit-t"><input type="checkbox" data-bit-t value="${esc(x.id)}"> ${esc(x.pilotos?.nombre_corto || "—")} · ${esc(x.archivo)} · ${esc(x.en ? horaCorta(x.en.toISOString()) : x.hora_inicio || "")}</label>`).join("")}</fieldset>
      <p class="fila" style="margin-top:12px"><button type="submit" id="bit-subir">Subir bitácora</button><button class="sec" type="button" id="bit-cancelar">Cancelar</button></p></form>`;
    let tipo = "piloto";
    const ponerTipo = (v) => { tipo = v; document.querySelectorAll("#bit-tipo [data-tipo]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tipo === v))); marcar(v); };
    marcar(tipo);
    document.getElementById("bit-tipo").onclick = (e) => { const b = e.target.closest("[data-tipo]"); if (b) ponerTipo(b.dataset.tipo); };
    document.getElementById("bit-cancelar").onclick = () => vistaTanda(id);
    // El título sale del <title> del archivo; si dice "Versus", el tipo también.
    document.getElementById("bit-archivo").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const m = (await file.text()).match(/<title[^>]*>([^<]*)<\/title>/i);
      const tit = (m ? m[1] : file.name.replace(/\.html?$/i, "")).replace(/\s+/g, " ").trim();
      document.getElementById("bit-titulo").value = tit;
      ponerTipo(/versus/i.test(tit) ? "versus" : "piloto");
    };
    document.getElementById("f-bit").onsubmit = async (e) => {
      e.preventDefault();
      const file = document.getElementById("bit-archivo").files[0], titulo = document.getElementById("bit-titulo").value.trim();
      const ids = [...document.querySelectorAll("[data-bit-t]:checked")].map((c) => c.value);
      if (!file || !titulo) return;
      if (!/\.html?$/i.test(file.name)) { aviso("El archivo tiene que terminar en .html"); return; }
      if (!ids.length) { aviso("Marca al menos una tanda"); return; }
      const $s = document.getElementById("bit-subir");
      $s.disabled = true; $s.textContent = "Subiendo…";
      const path = `${t.fecha}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, "_")}`;
      const up = await sb.storage.from("bitacoras").upload(path, file, { contentType: "text/html; charset=utf-8", upsert: false });
      let er = up.error;
      if (!er) {
        ({ error: er } = await sb.from("bitacoras").insert({ tipo, titulo, fecha: t.fecha, tandas: ids, html_path: path }));
        if (er) await sb.storage.from("bitacoras").remove([path]);
      }
      if (er) { $s.disabled = false; $s.textContent = "Subir bitácora"; aviso(esRed(er) ? "Sin señal: súbela cuando vuelva la señal" : er.message); return; }
      aviso("Bitácora subida");
      vistaTanda(id);
    };
  };
  $vista.querySelectorAll("[data-borrar-bit]").forEach((b) => b.onclick = async () => {
    if (b.dataset.ok !== "1") { b.dataset.ok = "1"; b.textContent = "Toca de nuevo para borrar"; return; }
    const bit = bits.find((x) => x.id === b.dataset.borrarBit);
    const { error: er } = await sb.from("bitacoras").delete().eq("id", bit.id);
    if (er) { aviso(er.message); return; }
    await sb.storage.from("bitacoras").remove([bit.html_path]);
    aviso("Bitácora borrada");
    vistaTanda(id);
  });
  $vista.querySelectorAll("[data-bit]").forEach((b) => b.onclick = async () => {
    const { data, error: er } = await sb.storage.from("bitacoras").download(b.dataset.bit);
    if (er) { aviso(er.message); return; }
    const fr = document.createElement("iframe");
    fr.setAttribute("sandbox", "");
    fr.style.cssText = "width:100%;height:80vh;border:1px solid var(--line);border-radius:12px;margin-top:12px;background:#fff";
    fr.srcdoc = await data.text();
    const cont = document.getElementById("bitacora");
    cont.replaceChildren(fr);
  });
}

// ── Comparar (vuelta contra vuelta / versus) ──────────────────────────
async function vistaVersus(q) {
  pintar(`<h1>Comparar vueltas</h1><p class="mute">Mismo punto de la pista, no el mismo instante. Sirve para el mismo piloto o para un versus.</p><div id="sel"><p class="cargando">Cargando…</p></div><p class="progreso" id="progreso"></p><div id="res"></div>`);
  const { data: ts, error: e } = await sb.from("tandas").select("id,fecha,hora_inicio,archivo,archivo_path,mejor_vuelta_n,pilotos(nombre_corto),vueltas:analisis->vueltas").order("fecha", { ascending: false }).limit(200);
  if (e) { document.getElementById("sel").innerHTML = error(e); return; }
  if (ts.length < 1) { document.getElementById("sel").innerHTML = '<p>Primero sube tandas.</p>'; return; }
  const opcion = (t) => `<option value="${esc(t.id)}">${esc(t.fecha)} · ${esc(t.pilotos?.nombre_corto)} · ${esc(t.archivo)} (${esc(t.hora_inicio || "")})</option>`;
  const lado = (l, def) => `<div class="campo"><label for="t-${l}">Tanda ${l.toUpperCase()}</label><select id="t-${l}">${ts.map(opcion).join("")}</select>
    <label for="v-${l}" style="margin-top:8px">Vuelta</label><select id="v-${l}"></select></div>`;
  document.getElementById("sel").innerHTML = `<div class="tarjeta suave"><div class="campos">${lado("a")}${lado("b")}</div><p style="margin-top:12px"><button id="comparar" type="button">Comparar</button></p></div>`;
  const llenarVueltas = (l) => {
    const t = ts.find((x) => x.id === document.getElementById("t-" + l).value);
    const vs = (t.vueltas || []).filter((v) => v.tipo !== "parcial");
    document.getElementById("v-" + l).innerHTML = vs.map((v) => `<option value="${esc(v.vuelta.slice(1))}" ${+v.vuelta.slice(1) === t.mejor_vuelta_n ? "selected" : ""}>${esc(v.vuelta)} · ${esc(v.tiempo)} · ${esc(v.tipo)}${+v.vuelta.slice(1) === t.mejor_vuelta_n ? " (mejor)" : ""}</option>`).join("");
  };
  const $ta = document.getElementById("t-a"), $tb = document.getElementById("t-b");
  if (q.get("a") && ts.some((t) => t.id === q.get("a"))) $ta.value = q.get("a");
  if (q.get("b") && ts.some((t) => t.id === q.get("b"))) $tb.value = q.get("b");
  else if (ts.length > 1) $tb.value = (ts.find((t) => t.id !== $ta.value) || ts[0]).id;
  llenarVueltas("a"); llenarVueltas("b");
  $ta.onchange = () => llenarVueltas("a");
  $tb.onchange = () => llenarVueltas("b");
  const $prog = document.getElementById("progreso");
  alProgresar = (t) => { $prog.textContent = t; };

  document.getElementById("comparar").onclick = async (ev) => {
    const ta = ts.find((x) => x.id === $ta.value), tb = ts.find((x) => x.id === $tb.value);
    const va = +document.getElementById("v-a").value, vb = +document.getElementById("v-b").value;
    const base = (t) => (t.pilotos?.nombre_corto || "?");
    let ea = base(ta), eb = base(tb);
    if (ea === eb) { ea = `${ea} ${ta.archivo.replace(/\.csv$/i, "")} V${va}`; eb = `${eb} ${tb.archivo.replace(/\.csv$/i, "")} V${vb}`; }
    if (ea === eb) eb += " (B)";
    ev.target.disabled = true;
    $prog.textContent = "Descargando las tandas…";
    try {
      const bajar = async (t) => { const { data, error: er } = await sb.storage.from("telemetria").download(t.archivo_path); if (er) throw er; return data.text(); };
      const [xa, xb] = await Promise.all([bajar(ta), bajar(tb)]);
      $prog.textContent = "Comparando…";
      const r = await motor("comparar", { a: { texto: xa, nombre: ta.archivo, vuelta: va, etiqueta: ea }, b: { texto: xb, nombre: tb.archivo, vuelta: vb, etiqueta: eb } });
      pintarVersus(r);
    } catch (er) {
      document.getElementById("res").innerHTML = error(er);
    }
    $prog.textContent = "";
    ev.target.disabled = false;
  };
}
// Quién va más rápido en cada punto: pendiente del delta acumulado en ±12 m.
// Sube el delta (B pierde) = A más rápido. Bajo 3 ms en esos 24 m se toma como parejo.
function quienVaMejor(dnMapa, delta) {
  const d = dnMapa.map((x) => valorEn(delta.dn, delta.s, x));
  const k = 6;
  return d.map((_, i) => {
    const i0 = Math.max(0, i - k), i1 = Math.min(d.length - 1, i + k);
    const dd = d[i1] - d[i0];
    return !isFinite(dd) || Math.abs(dd) < 0.003 ? 0 : dd > 0 ? 1 : -1;
  });
}

// Trazado dibujado con el GPS de la vuelta A, pintado según quién va más rápido en cada punto.
function mapaPista(div, { mx, my, dn, mejor, curvas, colorA, colorB, alCursor }) {
  const ok = mx.map((v, i) => v !== null && my[i] !== null && isFinite(v) && isFinite(my[i]));
  const px = mx, py = my.map((v) => -v);   // metros: x al este, y al norte (en pantalla, el norte arriba)
  const xs = px.filter((_, i) => ok[i]), ys = py.filter((_, i) => ok[i]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const ancho = 1000, esc_ = ancho / Math.max(x1 - x0, y1 - y0), pad = 74;
  const W = (x1 - x0) * esc_ + 2 * pad, H = (y1 - y0) * esc_ + 2 * pad;
  const P = (i) => [pad + (px[i] - x0) * esc_, pad + (py[i] - y0) * esc_];
  const cx = W / 2, cy = H / 2;
  let s = "";
  // Pista de fondo y, encima, tramos del color de quien va más rápido.
  let base = "";
  dn.forEach((_, i) => { if (ok[i]) { const [x, y] = P(i); base += `${base ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`; } });
  s += `<path d="${base}Z" fill="none" stroke="var(--line)" stroke-width="20" stroke-linejoin="round" stroke-linecap="round"/>`;
  let i = 0;
  while (i < dn.length) {
    const c = mejor[i]; let j = i, d = "";
    while (j < dn.length && mejor[j] === c) { if (ok[j]) { const [x, y] = P(j); d += `${d ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`; } j++; }
    if (j < dn.length && ok[j]) { const [x, y] = P(j); d += `L${x.toFixed(1)},${y.toFixed(1)}`; }
    const color = c === 1 ? colorA : c === -1 ? colorB : "var(--mute)";
    s += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${c ? 9 : 4}" stroke-linejoin="round" stroke-linecap="round"/>`;
    i = j;
  }
  // Meta: raya a cuadros perpendicular a la pista y flecha del sentido de giro.
  const iA = ok.findIndex(Boolean), iB = Math.min(dn.length - 1, iA + 4);
  const [ex, ey] = P(iA), [nx, ny] = P(iB);
  const L = Math.hypot(nx - ex, ny - ey) || 1, ux = (nx - ex) / L, uy = (ny - ey) / L;
  s += `<line x1="${ex - uy * 22}" y1="${ey + ux * 22}" x2="${ex + uy * 22}" y2="${ey - ux * 22}" stroke="#000" stroke-width="8"/>`;
  s += `<line x1="${ex - uy * 22}" y1="${ey + ux * 22}" x2="${ex + uy * 22}" y2="${ey - ux * 22}" stroke="#fff" stroke-width="8" stroke-dasharray="5.5 5.5"/>`;
  const iF = Math.min(dn.length - 1, iA + 22), [fx, fy] = P(iF), [gx, gy] = P(Math.min(dn.length - 1, iF + 3));
  const ang = (Math.atan2(gy - fy, gx - fx) * 180) / Math.PI;
  s += `<path d="M-9,-8 L9,0 L-9,8 Z" transform="translate(${fx},${fy}) rotate(${ang})" fill="var(--ink)" stroke="var(--bg)" stroke-width="2"/>`;
  // Números de curva, hacia afuera de la pista; si chocan con uno anterior, más afuera.
  const puestos = [];
  for (const c of curvas) {
    const k = dn.reduce((b, x, idx) => (Math.abs(x - c.apex_m) < Math.abs(dn[b] - c.apex_m) ? idx : b), 0);
    const [ax, ay] = P(k), [bx, by] = P(Math.min(dn.length - 1, k + 2)), [zx, zy] = P(Math.max(0, k - 2));
    let vx = -(by - zy), vy = bx - zx;
    const n = Math.hypot(vx, vy) || 1; vx /= n; vy /= n;
    if ((ax - cx) * vx + (ay - cy) * vy < 0) { vx = -vx; vy = -vy; }
    let off = 48, lx = ax + vx * off, ly = ay + vy * off;
    while (puestos.some(([qx, qy]) => Math.hypot(qx - lx, qy - ly) < 54) && off < 150) { off += 18; lx = ax + vx * off; ly = ay + vy * off; }
    puestos.push([lx, ly]);
    s += `<line x1="${ax}" y1="${ay}" x2="${lx}" y2="${ly}" stroke="var(--mute)" stroke-width="1.5"/>`;
    s += `<circle cx="${lx}" cy="${ly}" r="25" fill="var(--bg)" stroke="var(--ink)" stroke-width="2.5"/>`;
    s += `<text x="${lx}" y="${ly + 9}" text-anchor="middle" class="mapa-n">${c.n}</text>`;
  }
  div.innerHTML = `<svg viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" role="img" aria-label="Trazado con el color de quien va más rápido en cada punto">${s}<g class="cursor"></g></svg>`;
  const svg = div.querySelector("svg"), gC = div.querySelector(".cursor");
  div._cursor = (x) => {
    if (x === null) { gC.innerHTML = ""; return; }
    const k = dn.reduce((b, v, idx) => (Math.abs(v - x) < Math.abs(dn[b] - x) ? idx : b), 0);
    if (!ok[k]) return;
    const [qx, qy] = P(k);
    gC.innerHTML = `<circle cx="${qx}" cy="${qy}" r="15" fill="var(--ink)" stroke="var(--bg)" stroke-width="5"/>`;
  };
  const tocar = (ev) => {
    const r = svg.getBoundingClientRect(), sx = W / r.width, sy = H / r.height;
    const x = (ev.clientX - r.left) * sx, y = (ev.clientY - r.top) * sy;
    let k = -1, mejorD = Infinity;
    dn.forEach((_, idx) => { if (!ok[idx]) return; const [qx, qy] = P(idx); const dd = Math.hypot(qx - x, qy - y); if (dd < mejorD) { mejorD = dd; k = idx; } });
    if (k >= 0 && mejorD < 60) alCursor(dn[k]);
  };
  svg.addEventListener("pointerdown", tocar);
  svg.addEventListener("pointermove", (ev) => { if (ev.pointerType === "mouse" || ev.buttons) tocar(ev); });
  svg.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse") alCursor(null); });
}

const GIRO = { Der: "derecha", Izq: "izquierda" };

function pintarVersus(r) {
  const A = r.a.etiqueta, B = r.b.etiqueta, res = r.resumen;
  const dif = r.dif_oficial_s;
  const gana = Math.abs(dif) < 0.0005 ? "Empate" : dif > 0 ? `${A} gana por ${num(Math.abs(dif), 3)} s` : `${B} gana por ${num(Math.abs(dif), 3)} s`;
  const cvs = Object.fromEntries((r.curvas_trazado || []).map((c) => [`C${c.n}`, c]));
  const filas = r.tabla.filter((f) => f.curva === "Recta" || /^C\d+$/.test(f.curva));
  const enlaces = r.tabla.filter((f) => !(f.curva === "Recta" || /^C\d+$/.test(f.curva)));
  const maxMs = Math.max(30, ...r.tabla.map((f) => Math.abs(f.dif_ms || 0)));
  const seg = (ms) => num(Math.abs(ms) / 1000, 3) + "\u00a0s";   // la diferencia en segundos ("ms" se leía como metros por segundo)
  const sv = (v, d = 1) => (v === null || v === undefined || Number.isNaN(+v) ? "—" : num(v, d));

  const barra = (f) => {
    const ms = f.dif_ms || 0, parejo = f.gana === "empate";
    const w = Math.max(parejo ? 2 : 6, (Math.abs(ms) / maxMs) * 50);
    const lado = ms > 0 ? `right:50%` : `left:50%`;
    const color = parejo ? "var(--mute)" : ms > 0 ? "var(--a)" : "var(--b)";
    return `<span class="dbar" aria-hidden="true"><i style="${lado};width:${w.toFixed(1)}%;background:${color}"></i></span>`;
  };
  const quien = (f) => (f.gana === "empate" ? '<span class="mute">parejo</span>' : `<b>${esc(f.gana)}</b>`);
  const det = (f) => {
    if (f.curva === "Recta") return `<p>Recta de meta a la frenada de C1. El tiempo aquí depende sobre todo de la salida de C14.</p>
      <p class="mute">Tiempo en la recta: ${esc(A)} ${sv(f["tramo_" + A], 3)} s · ${esc(B)} ${sv(f["tramo_" + B], 3)} s</p>`;
    if (!/^C\d+$/.test(f.curva)) return `<p>${esc(f.razon)}. Entre las dos curvas: ${f.gana === "empate" ? "parejos" : esc(f.gana) + " gana " + seg(f.dif_ms)}.</p>`;
    const c = cvs[f.curva] || {};
    const fr = isFinite(f["frenada_m_" + A]) || isFinite(f["frenada_m_" + B]);
    const fila = (t, va, vb, u = "") => `<tr><th>${t}</th><td class="n">${va}${u}</td><td class="n">${vb}${u}</td></tr>`;
    return `<p class="mute">${esc(GIRO[c.giro] ? "Hacia la " + GIRO[c.giro] : "")}${c.tipo ? " · " + esc(c.tipo) : ""}</p>
      <table class="cxc-t"><thead><tr><th></th><th class="n"><i class="sw" style="background:var(--a)"></i>${esc(A)}</th><th class="n"><i class="sw" style="background:var(--b)"></i>${esc(B)}</th></tr></thead><tbody>
      <tr class="grupo"><th colspan="3">Entrada</th></tr>
      ${fr ? fila("Empieza a frenar", sv(f["frenada_m_" + A], 0), sv(f["frenada_m_" + B], 0), " m")
        + fila("Velocidad al frenar", sv(f["v_frenada_" + A]), sv(f["v_frenada_" + B]), " km/h")
        + fila("Frenada máxima", sv(f["g_" + A], 2), sv(f["g_" + B], 2), " g")
        : `<tr><th colspan="3" class="mute">Sin frenada marcada: se pasa acelerando o solo levantando.</th></tr>`}
      <tr class="grupo"><th colspan="3">Apex</th></tr>
      ${fila("Velocidad mínima", sv(f["apex_" + A]), sv(f["apex_" + B]), " km/h")}
      ${fila("Dónde", sv(f["apex_m_" + A], 0), sv(f["apex_m_" + B], 0), " m")}
      <tr class="grupo"><th colspan="3">Salida</th></tr>
      ${fila(`Velocidad a los ${c.apex_m ? Math.round(c.apex_m + 40) : "—"} m`, sv(f["salida_" + A]), sv(f["salida_" + B]), " km/h")}
      </tbody></table>
      <p class="porque"><b>Por qué</b> (interpretación): ${esc(f.razon)}</p>
      <p class="mute peq">Tiempo en el tramo de esta curva: ${esc(A)} ${sv(f["tramo_" + A], 3)} s · ${esc(B)} ${sv(f["tramo_" + B], 3)} s</p>`;
  };
  const item = (f, sub = false) => `<li${sub ? ' class="enlace"' : ""}><details><summary>
      <b class="cn">${esc(f.curva)}</b>${barra(f)}<span class="ms">${f.gana === "empate" ? "" : seg(f.dif_ms)}</span><span class="quien">${quien(f)}</span><span class="chev" aria-hidden="true">›</span>
    </summary><div class="det">${det(f)}</div></details></li>`;
  let lista = "";
  for (const f of filas) {
    lista += item(f);
    for (const e of enlaces) if (e.curva.split("–").pop() === f.curva) lista += item(e, true);
  }

  document.getElementById("res").innerHTML = `
    <h2>${esc(gana)}</h2>
    <div class="figs">
      <div class="fig"><div class="num">${esc(r.a.tiempo)}</div><span><i class="sw" style="background:var(--a)"></i>${esc(A)} · V${esc(r.a.vuelta)}</span></div>
      <div class="fig"><div class="num">${esc(r.b.tiempo)}</div><span><i class="sw" style="background:var(--b)"></i>${esc(B)} · V${esc(r.b.vuelta)}</span></div>
      <div class="fig"><div class="num">${esc((res["curvas_gana_" + A] || []).length)} / ${esc((res["curvas_gana_" + B] || []).length)}</div><span>curvas que gana cada uno</span></div>
    </div>
    <div class="vs-graf">
      ${r.mapa ? `<div class="vs-mapa">
        <div class="mapa" id="g-m"></div>
        <div class="leyenda"><span><i style="background:var(--a);height:6px"></i>${esc(A)} más rápido</span><span><i style="background:var(--b);height:6px"></i>${esc(B)} más rápido</span><span><i style="background:var(--mute)"></i>parejos</span></div>
        <p class="mute peq">Dibujado con el GPS de la vuelta de ${esc(A)}. Toca la pista o los gráficos para ver ese punto en los tres.</p>
      </div>` : ""}
      <div class="vs-lineas">
        <div class="leyenda"><span><i style="background:var(--a)"></i>${esc(A)}</span><span><i style="background:var(--b)"></i>${esc(B)}</span></div>
        <div class="grafico" id="g-v" data-titulo="Velocidad de las dos vueltas"></div>
        <p class="mute" style="margin-top:6px">Delta acumulado: sobre cero, ${esc(B)} va perdiendo; bajo cero, va ganando.</p>
        <div class="grafico bajo" id="g-d" data-titulo="Delta acumulado"></div>
      </div>
    </div>
    <h2>Curva por curva</h2>
    <p class="mute">Cuánto gana cada uno en cada curva: la barra va hacia el lado del que gana, con la diferencia en segundos. Menos de 0.020 s (dos centésimas) es ruido. Toca una curva para ver entrada, apex y salida.</p>
    <div class="cxc-cab"><span><i class="sw" style="background:var(--a)"></i>gana ${esc(A)}</span><span>gana ${esc(B)}<i class="sw" style="background:var(--b);margin:0 0 0 6px"></i></span></div>
    <ol class="cxc">${lista}</ol>
    <details class="tabla-todo"><summary>Ver todo como tabla</summary>
    <p class="mute">Tramo = tiempo desde el punto más rápido antes de la curva hasta el punto más rápido antes de la siguiente. Diferencia = ${esc(B)} − ${esc(A)}: positivo, gana ${esc(A)}.</p>
    <div class="scroll"><table><thead><tr><th>Curva</th><th class="n">Tramo ${esc(A)}</th><th class="n">Tramo ${esc(B)}</th><th class="n">Dif.</th><th>Gana</th><th class="n">Apex A / B</th><th>Por qué (interpretación)</th></tr></thead><tbody>
      ${r.tabla.map((f) => `<tr><td class="nw">${esc(f.curva)}</td><td class="n">${sv(f["tramo_" + A], 3)}</td><td class="n">${sv(f["tramo_" + B], 3)}</td>
        <td class="n">${f.dif_ms > 0 ? "+" : f.dif_ms < 0 ? "−" : ""}${seg(f.dif_ms)}</td><td class="nw">${f.gana === "empate" ? '<span class="mute">empate</span>' : `<strong>${esc(f.gana)}</strong>`}</td>
        <td class="n">${f["apex_" + A] === undefined || f["apex_" + A] === null ? "" : num(f["apex_" + A], 1) + " / " + num(f["apex_" + B], 1)}</td><td>${esc(f.razon)}</td></tr>`).join("")}
    </tbody></table></div></details>`;

  const marcas = marcasCurvas(r.curvas_trazado);
  const xmax = Math.max(...r.traza_a.dn);
  const curvaEn = (x) => { let c = null; for (const k of r.curvas_trazado || []) if (Math.abs(k.apex_m - x) < 25) c = k; return c ? ` · cerca de C${c.n}` : ""; };
  const elems = [];
  const alCursor = (x) => elems.forEach((el) => el && el._cursor && el._cursor(x));
  const textoV = (x) => `<b>${Math.round(x)} m</b>${curvaEn(x)}<br><i class="sw" style="background:var(--a)"></i>${num(valorEn(r.traza_a.dn, r.traza_a.speed, x), 1)}
    · <i class="sw" style="background:var(--b)"></i>${num(valorEn(r.traza_b.dn, r.traza_b.speed, x), 1)} km/h`;
  const textoD = (x) => { const d = valorEn(r.delta.dn, r.delta.s, x); return `<b>${Math.round(x)} m</b> · ${d > 0 ? esc(A) + " adelante" : d < 0 ? esc(B) + " adelante" : "iguales"} por ${num(Math.abs(d), 3)} s`; };
  const gv = document.getElementById("g-v"), gd = document.getElementById("g-d"), gm = document.getElementById("g-m");
  elems.push(gv, gd, gm);
  grafico(gv, { xmax, marcas, alCursor, textoCursor: textoV, series: [
    { x: r.traza_a.dn, y: r.traza_a.speed, color: "var(--a)" }, { x: r.traza_b.dn, y: r.traza_b.speed, color: "var(--b)" }] });
  grafico(gd, { xmax, marcas, cero: true, unidad: " s", alCursor, textoCursor: textoD, series: [{ x: r.delta.dn, y: r.delta.s, color: "var(--b)" }] });
  if (gm) mapaPista(gm, { mx: r.mapa.x, my: r.mapa.y, dn: r.traza_a.dn, mejor: quienVaMejor(r.traza_a.dn, r.delta),
    curvas: r.curvas_trazado || [], colorA: "var(--a)", colorB: "var(--b)", alCursor });
}

// ── Equipo (solo administradores) ─────────────────────────────────────
async function vistaEquipo() {
  if (estado.miembro.rol !== "admin") { pintar("<p>Solo para administradores.</p>"); return; }
  const [{ data: ms, error: e1 }, ps, { data: ks, error: e2 }] = await Promise.all([sb.from("miembros").select("*").order("nombre"), pilotos(),
    sb.from("karts").select("*, pilotos(nombre_corto)").order("numero")]);
  if (e1 || e2) { pintar(error(e1 || e2)); return; }
  const kartDe = (p) => ks.find((k) => k.piloto_id === p.id && k.activo)?.numero ?? null;   // si en Pilotos no tiene número, el de su kart
  pintar(`<h1>Equipo</h1>
    <h2>Quién puede entrar</h2>
    <div class="scroll"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Activo</th><th>Contraseña</th></tr></thead><tbody>
      ${ms.map((m) => `<tr><td>${esc(m.nombre)}</td><td>${esc(m.email)}</td><td>${esc(m.rol)}</td><td><input type="checkbox" data-email="${esc(m.email)}" ${m.activo ? "checked" : ""} ${m.email === estado.miembro.email ? "disabled" : ""} aria-label="Activo"></td>
        <td class="nw"><button class="link" type="button" data-clave="${esc(m.email)}" data-nombre="${esc(m.nombre)}">Dar contraseña</button></td></tr>`).join("")}
    </tbody></table></div>
    <div id="clave-dada"></div>
    <form id="f-miembro" class="tarjeta suave" style="margin-top:12px"><h3>Agregar persona</h3><div class="campos">
      <div class="campo"><label for="m-nombre">Nombre</label><input id="m-nombre" required></div>
      <div class="campo"><label for="m-email">Correo</label><input id="m-email" type="email" required></div>
      <div class="campo"><label for="m-rol">Rol</label><select id="m-rol"><option value="mecanico">Mecánico (sube y ve)</option><option value="piloto">Piloto (sube y ve)</option><option value="admin">Administrador (además borra y publica)</option></select></div>
      <div class="campo"><label for="m-apellido">Apellido</label><input id="m-apellido" placeholder="Rodríguez"></div>
      <div class="campo"><label for="m-numero">N° de kart (pilotos)</label><input id="m-numero" inputmode="numeric" placeholder="314"></div>
      <div class="campo"><label for="m-clave">Contraseña</label><input id="m-clave" required minlength="6" autocomplete="off"></div>
    </div>
    <label class="check-linea" style="margin-top:12px"><input type="checkbox" id="m-corre"> Corre con HESS: agregarlo también a Pilotos</label>
    <div class="campos" id="m-piloto" hidden style="margin-top:8px">
      <div class="campo"><label for="m-corto">Nombre corto (títulos)</label><input id="m-corto" placeholder="F. Rodriguez"></div>
      <div class="campo"><label for="m-cat">Categoría</label><input id="m-cat" placeholder="DD2 Senior"></div>
      <div class="campo"><label for="m-chasis">Chasis</label><input id="m-chasis" placeholder="Kart Republic KR2"></div>
    </div>
    <p style="margin-top:12px"><button type="submit">Agregar y dar acceso</button></p>
    <p class="mute">La contraseña se arma sola: apellido + número de kart (pilotos) o apellido + hess (mecánicos y coaches). Mándasela por WhatsApp.</p></form>
    <h2>Karts</h2>
    <p class="mute">Cada checklist se hace sobre un kart.</p>
    <div class="scroll"><table><thead><tr><th class="n">N°</th><th>Piloto</th><th>Chasis</th><th>Categoría</th><th>Se usa</th></tr></thead><tbody>
      ${ks.map((k) => `<tr><td class="n">${esc(k.numero)}</td><td>${esc(k.pilotos?.nombre_corto || "")}</td><td>${esc(k.chasis || "")}</td><td>${esc(k.categoria || "")}</td>
        <td><input type="checkbox" data-kart="${esc(k.id)}" ${k.activo ? "checked" : ""} aria-label="Se usa"></td></tr>`).join("")}
    </tbody></table></div>
    <form id="f-kart" class="tarjeta suave" style="margin-top:12px"><h3>Agregar kart</h3><div class="campos">
      <div class="campo"><label for="k-numero">N°</label><input id="k-numero" required inputmode="numeric" placeholder="314"></div>
      <div class="campo"><label for="k-piloto">Piloto</label><select id="k-piloto"><option value="">Sin piloto fijo</option>${ps.map((p) => `<option value="${esc(p.id)}">${esc(p.nombre_corto)}</option>`).join("")}</select></div>
      <div class="campo"><label for="k-chasis">Chasis</label><input id="k-chasis" placeholder="Kart Republic KR2"></div>
      <div class="campo"><label for="k-cat">Categoría</label><input id="k-cat" placeholder="DD2 Senior"></div>
    </div><p style="margin-top:12px"><button type="submit">Agregar kart</button></p></form>
    <h2>Pilotos</h2>
    <div class="scroll"><table><thead><tr><th>Nombre corto</th><th class="n">N°</th><th>Nombre</th><th>Categoría</th><th>Chasis</th><th>Nombre en el MyChron</th></tr></thead><tbody>
      ${ps.map((p) => `<tr><td>${esc(p.nombre_corto)}<br><button class="link btn-editar" type="button" data-editar-piloto="${esc(p.id)}">Editar</button></td><td class="n">${esc(p.numero ?? kartDe(p) ?? "")}</td><td>${esc(p.nombre)}</td><td>${esc(p.categoria || "")}</td><td>${esc(p.chasis || "")}</td><td>${esc(p.nombre_logger || "")}</td></tr>`).join("")}
    </tbody></table></div>
    <div id="p-editar"></div>
    <form id="f-piloto" class="tarjeta suave" style="margin-top:12px"><h3>Agregar piloto</h3><div class="campos">
      <div class="campo"><label for="p-nombre">Nombre completo</label><input id="p-nombre" required></div>
      <div class="campo"><label for="p-corto">Nombre corto (títulos)</label><input id="p-corto" placeholder="F. Rodriguez" required></div>
      <div class="campo"><label for="p-numero">N° de kart</label><input id="p-numero" inputmode="numeric" placeholder="314"></div>
      <div class="campo"><label for="p-cat">Categoría</label><input id="p-cat" placeholder="DD2 Senior"></div>
      <div class="campo"><label for="p-chasis">Chasis</label><input id="p-chasis"></div>
      <div class="campo"><label for="p-motor">Motor</label><input id="p-motor" value="Rotax DD2"></div>
      <div class="campo"><label for="p-logger">Nombre que graba su MyChron</label><input id="p-logger"></div>
    </div><p style="margin-top:12px"><button type="submit">Agregar piloto</button></p></form>`);
  $vista.querySelectorAll("[data-email]").forEach((c) => c.onchange = async () => {
    const { error: er } = await sb.from("miembros").update({ activo: c.checked }).eq("email", c.dataset.email);
    aviso(er ? er.message : c.checked ? "Activado" : "Desactivado");
  });
  const $clave = document.getElementById("m-clave");
  const sugerir = () => { if (!$clave.dataset.tocada) $clave.value = claveSugerida(document.getElementById("m-apellido").value, document.getElementById("m-numero").value); };
  const $corto = document.getElementById("m-corto"), $corre = document.getElementById("m-corre");
  const sugerirCorto = () => { if (!$corto.dataset.tocada) $corto.value = nombreCorto(document.getElementById("m-nombre").value, document.getElementById("m-apellido").value); };
  document.getElementById("m-apellido").oninput = () => { sugerir(); sugerirCorto(); };
  document.getElementById("m-nombre").oninput = sugerirCorto;
  document.getElementById("m-numero").oninput = sugerir;
  $clave.oninput = () => ($clave.dataset.tocada = "1");
  $corto.oninput = () => ($corto.dataset.tocada = "1");
  const verCorre = () => { document.getElementById("m-piloto").hidden = !$corre.checked; sugerirCorto(); };
  $corre.onchange = verCorre;
  document.getElementById("m-rol").onchange = (e) => { $corre.checked = e.target.value === "piloto"; verCorre(); };
  const mostrarClave = (nombre, email, clave, nota = "") => {
    document.getElementById("clave-dada").innerHTML = `<div class="tarjeta" style="margin-top:12px"><p><strong>${esc(nombre)}</strong> ya puede entrar.${nota ? " " + esc(nota) : ""}</p>
      <p>Correo: <strong>${esc(email)}</strong><br>Contraseña: <strong class="num">${esc(clave)}</strong></p>
      <p class="mute">Mándasela por WhatsApp.</p></div>`;
  };
  document.getElementById("f-miembro").onsubmit = async (e) => {
    e.preventDefault();
    const fila = { nombre: document.getElementById("m-nombre").value.trim(), email: document.getElementById("m-email").value.trim().toLowerCase(), rol: document.getElementById("m-rol").value };
    const clave = $clave.value.trim();
    if (clave.length < 6) { aviso("La contraseña necesita al menos 6 caracteres"); return; }
    const { error: er } = await sb.from("miembros").insert(fila);
    if (er && er.code !== "23505") { aviso(er.message); return; }
    const { error: er2 } = await sb.rpc("admin_dar_clave", { p_email: fila.email, p_clave: clave });
    if (er2) { aviso("Se agregó, pero no se pudo crear la contraseña: " + er2.message); return; }
    let nota = "";
    if ($corre.checked) {
      const v = (id) => document.getElementById(id).value.trim() || null;
      const numero = v("m-numero") ? parseInt(v("m-numero").replace(/\D/g, ""), 10) || null : null;
      nota = await guardarPilotoDePersona({ nombre: fila.nombre, nombre_corto: v("m-corto") || nombreCorto(fila.nombre, v("m-apellido")), numero, categoria: v("m-cat"), chasis: v("m-chasis") }, ps);
    }
    await vistaEquipo();
    mostrarClave(fila.nombre, fila.email, clave, nota);
  };
  $vista.querySelectorAll("[data-clave]").forEach((b) => b.onclick = async () => {
    const propia = b.dataset.clave === estado.miembro.email;
    const clave = prompt(propia ? "Tu contraseña nueva (mínimo 6 caracteres):" : `Contraseña para ${b.dataset.nombre} (apellido + número de kart, o apellido + hess si no corre):`, propia ? "" : claveSugerida(b.dataset.nombre.split(" ").slice(1).join(" ") || b.dataset.nombre, ""));
    if (clave === null) return;
    if (clave.trim().length < 6) { aviso("Muy corta: mínimo 6 caracteres"); return; }
    const { error: er } = await sb.rpc("admin_dar_clave", { p_email: b.dataset.clave, p_clave: clave.trim() });
    if (er) { aviso(er.message); return; }
    await vistaEquipo();
    if (propia) aviso("Tu contraseña quedó guardada"); else mostrarClave(b.dataset.nombre, b.dataset.clave, clave.trim());
  });
  $vista.querySelectorAll("[data-kart]").forEach((c) => c.onchange = async () => {
    const { error: er } = await sb.from("karts").update({ activo: c.checked }).eq("id", c.dataset.kart);
    aviso(er ? er.message : c.checked ? "Kart activo" : "Kart guardado (ya no aparece en el checklist)");
    LS.set("karts", null);
  });
  document.getElementById("f-kart").onsubmit = async (e) => {
    e.preventDefault();
    const v = (id) => document.getElementById(id).value.trim() || null;
    const { error: er } = await sb.from("karts").insert({ numero: v("k-numero"), piloto_id: v("k-piloto"), chasis: v("k-chasis"), categoria: v("k-cat") });
    if (er) aviso(er.message); else { LS.set("karts", null); aviso("Kart agregado"); vistaEquipo(); }
  };
  // Editar un piloto (por ejemplo, anotarle el número de kart) sin crear otro.
  $vista.querySelectorAll("[data-editar-piloto]").forEach((b) => b.onclick = () => {
    const p = ps.find((x) => x.id === b.dataset.editarPiloto);
    const campo = (id, l, v, extra = "") => `<div class="campo"><label for="${id}">${l}</label><input id="${id}" value="${esc(v ?? "")}" ${extra}></div>`;
    const $ed = document.getElementById("p-editar");
    $ed.innerHTML = `<form id="f-editar-piloto" class="tarjeta" style="margin-top:12px"><h3>Editar a ${esc(p.nombre_corto)}</h3><div class="campos">
      ${campo("e-nombre", "Nombre completo", p.nombre, "required")}
      ${campo("e-corto", "Nombre corto (títulos)", p.nombre_corto, "required")}
      ${campo("e-numero", "N° de kart", p.numero ?? kartDe(p), 'inputmode="numeric"')}
      ${campo("e-cat", "Categoría", p.categoria)}
      ${campo("e-chasis", "Chasis", p.chasis)}
      ${campo("e-motor", "Motor", p.motor)}
      ${campo("e-logger", "Nombre que graba su MyChron", p.nombre_logger)}
    </div><p class="fila" style="margin-top:12px"><button type="submit">Guardar cambios</button><button class="sec" type="button" id="e-cancelar">Cancelar</button></p></form>`;
    $ed.scrollIntoView({ behavior: "smooth", block: "start" });
    document.getElementById("e-cancelar").onclick = () => ($ed.innerHTML = "");
    document.getElementById("f-editar-piloto").onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => document.getElementById(id).value.trim() || null;
      const n = v("e-numero") ? parseInt(v("e-numero").replace(/\D/g, ""), 10) || null : null;
      const cambios = { nombre: v("e-nombre"), nombre_corto: v("e-corto"), numero: n, categoria: v("e-cat"), chasis: v("e-chasis"), motor: v("e-motor"), nombre_logger: v("e-logger") };
      const { error: er } = await sb.from("pilotos").update(cambios).eq("id", p.id);
      if (er) { aviso(er.code === "23505" ? "Ya existe otro piloto con ese nombre corto" : er.message); return; }
      estado.pilotos = null; LS.set("pilotos", null);
      aviso(`${cambios.nombre_corto} quedó guardado`);
      vistaEquipo();
    };
  });
  document.getElementById("f-piloto").onsubmit = async (e) => {
    e.preventDefault();
    const v = (id) => document.getElementById(id).value.trim() || null;
    const fila = { nombre: v("p-nombre"), nombre_corto: v("p-corto"), categoria: v("p-cat"), chasis: v("p-chasis"), motor: v("p-motor"), nombre_logger: v("p-logger"), numero: v("p-numero") ? parseInt(v("p-numero"), 10) : null };
    const { error: er } = await sb.from("pilotos").insert(fila);
    if (er) aviso(er.code === "23505" ? "Ya existe un piloto con ese nombre corto" : er.message); else { estado.pilotos = null; aviso("Piloto agregado"); vistaEquipo(); }
  };
}

// ── Datos guardados en el teléfono (para trabajar sin señal) ─────────
const LS = {
  get(k, def) { try { const v = JSON.parse(localStorage.getItem("hess." + k)); return v ?? def; } catch { return def; } },
  set(k, v) { try { localStorage.setItem("hess." + k, JSON.stringify(v)); } catch {} },
};
const esRed = (e) => !navigator.onLine || /fetch|network|load failed|timed? ?out|offline/i.test(String(e?.message || e || ""));
const ahora = () => new Date().toISOString();
const horaCorta = (iso) => (iso ? new Date(iso).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false }) : "");
const primerNombre = () => String(estado.miembro?.nombre || estado.sesion?.user?.email || "").split(/[\s@]/)[0];
function sesionGuardada() {
  try {
    const ref = new URL(SUPABASE_URL).hostname.split(".")[0];
    const s = JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`));
    return s && s.user ? s : null;
  } catch { return null; }
}
// Lee de la base y guarda copia; sin señal, usa la copia.
async function conCopia(clave, consulta) {
  try {
    const { data, error: e } = await consulta();
    if (e) throw e;
    LS.set(clave, data);
    return data;
  } catch (e) {
    if (esRed(e)) return LS.get(clave, null) ?? (() => { throw e; })();
    throw e;
  }
}
const cargarKarts = () => conCopia("karts", () => sb.from("karts").select("*, pilotos(nombre_corto)").eq("activo", true).order("numero"));
const cargarListas = () => conCopia("listas", () => sb.from("checklist_plantillas").select("*").order("orden").order("nombre"));
const nombreKart = (k) => `Kart ${k.numero}${k.pilotos?.nombre_corto ? " · " + k.pilotos.nombre_corto : ""}`;

// Una lista se escribe como texto: "# Sección", "Punto", "Punto = psi" (pide número), "Punto = texto" (pide nota).
function parsearLista(texto) {
  const items = [];
  let seccion = "General";
  for (const bruta of String(texto).split("\n")) {
    const linea = bruta.trim();
    if (!linea) continue;
    if (linea.startsWith("#")) { seccion = linea.replace(/^#+/, "").trim() || "General"; continue; }
    const m = linea.match(/^(.*?)\s*=\s*(.+)$/);
    const txt = (m ? m[1] : linea).trim();
    const tipo = !m ? "check" : /^texto$/i.test(m[2].trim()) ? "texto" : "valor";
    let id = (seccion + "-" + txt).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60);
    while (items.some((i) => i.id === id)) id += "-2";
    items.push({ id, seccion, texto: txt, tipo, unidad: tipo === "valor" ? m[2].trim() : null, estado: null, valor: null, nota: null, por: null, en: null });
  }
  return items;
}
const itemHecho = (i) => i.estado !== null || (i.valor !== null && i.valor !== "");
const avance = (c) => ({ hechos: c.items.filter(itemHecho).length, total: c.items.length, fallas: c.items.filter((i) => i.estado === "falla").length });

// ── Checklists: copia local + cola para subir ────────────────────────
const locales = () => LS.get("checklists", {});
const porSubir = () => new Set(LS.get("pendientes", []));
function guardarLocal(c, pendiente = true) {
  const todos = locales();
  todos[c.id] = c;
  // Se guardan solo los de las últimas dos semanas y los que falta subir.
  const limite = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const pend = porSubir();
  if (pendiente) pend.add(c.id);
  for (const [id, x] of Object.entries(todos)) if (x.fecha < limite && !pend.has(id)) delete todos[id];
  LS.set("checklists", todos);
  LS.set("pendientes", [...pend]);
  if (pendiente) programarSubida();
}
// Junta dos versiones del mismo checklist: en cada punto gana el cambio más reciente.
function fusionar(a, b) {
  const porId = new Map(b.items.map((i) => [i.id, i]));
  const items = a.items.map((i) => { const o = porId.get(i.id); porId.delete(i.id); return o && (o.en || "") > (i.en || "") ? o : i; });
  for (const o of porId.values()) items.push(o);
  const nuevo = (a.actualizado_en || "") >= (b.actualizado_en || "") ? a : b;
  return { ...nuevo, items, cerrado_en: a.cerrado_en || b.cerrado_en, cerrado_por: a.cerrado_en ? a.cerrado_por : b.cerrado_por,
           actualizado_en: [a.actualizado_en, b.actualizado_en].sort().pop() };
}
const COLUMNAS_CHECK = ["id", "plantilla_id", "plantilla_nombre", "kart_id", "kart_nombre", "fecha", "nota", "items", "cerrado_en", "cerrado_por", "creado_por", "creado_en", "actualizado_en"];
const soloColumnas = (c) => Object.fromEntries(COLUMNAS_CHECK.filter((k) => k in c).map((k) => [k, c[k]]));
let estadoSubida = "ok", timerSubida = null, subiendo = false;
function avisarSubida(e) {
  estadoSubida = e;
  document.querySelectorAll("[data-subida]").forEach((x) => (x.innerHTML = textoSubida()));
}
function textoSubida() {
  const n = porSubir().size + colaSetup().length;
  if (estadoSubida === "subiendo") return '<span class="chip">Subiendo…</span>';
  if (n && estadoSubida === "sin-senal") return `<span class="chip mal">Sin señal · ${n} guardado${n > 1 ? "s" : ""} en el teléfono</span> <span class="mute">Se sube solo cuando vuelva la señal.</span>`;
  if (n && estadoSubida === "error") return `<span class="chip mal">No se pudo subir</span> <button class="link" type="button" onclick="window.hessSubir()">Reintentar</button>`;
  if (n) return '<span class="chip">Por subir…</span>';
  return '<span class="chip ok">Todo subido</span>';
}
function programarSubida(ms = 1200) { clearTimeout(timerSubida); timerSubida = setTimeout(subirPendientes, ms); }
async function subirPendientes() {
  if (subiendo || !estado.sesion) return;
  const pend = [...porSubir()];
  if (!pend.length && !colaSetup().length) return avisarSubida("ok");
  subiendo = true;
  avisarSubida("subiendo");
  try {
    for (const id of pend) {
      const local = locales()[id];
      const quitar = () => { const p = porSubir(); p.delete(id); LS.set("pendientes", [...p]); };
      if (!local) { quitar(); continue; }
      const { data: remoto, error: e1 } = await sb.from("checklists").select("*").eq("id", id).maybeSingle();
      if (e1) throw e1;
      const fila = remoto ? fusionar(local, remoto) : local;
      const { error: e2 } = await sb.from("checklists").upsert(soloColumnas(fila));
      if (e2) throw e2;
      // Si alguien cambió algo mientras subía, queda pendiente para la próxima vuelta.
      if ((locales()[id]?.actualizado_en || "") <= (local.actualizado_en || "")) { guardarLocal(fila, false); quitar(); }
      window.dispatchEvent(new CustomEvent("hess:checklist", { detail: id }));
    }
    // Setup: cambios y setups guardados, en el orden en que se anotaron. Subir dos veces el mismo no lo repite.
    let subioSetup = false;
    while (colaSetup().length) {
      const { tabla, fila } = colaSetup()[0];
      let { error: e3 } = await sb.from(tabla).upsert(fila, { onConflict: "id", ignoreDuplicates: true });
      if (e3 && tabla === "setups_guardados" && /'(fecha|trazado)' column|PGRST204/i.test(String(e3.message || e3.code))) {
        const { fecha, trazado, ...sinFecha } = fila;   // la base todavía no tiene la migración 0007
        ({ error: e3 } = await sb.from(tabla).upsert(sinFecha, { onConflict: "id", ignoreDuplicates: true }));
      }
      if (e3) throw e3;
      const clave = tabla === "setup_cambios" ? "setupCambios" : "setupGuardados";
      const copia = LS.get(clave, null);
      if (Array.isArray(copia) && !copia.some((x) => x.id === fila.id)) LS.set(clave, [...copia, fila]);
      LS.set("colaSetup", colaSetup().filter((x) => x.fila.id !== fila.id));
      subioSetup = true;
    }
    if (subioSetup) window.dispatchEvent(new CustomEvent("hess:setup-subido"));
    avisarSubida(porSubir().size || colaSetup().length ? "subiendo" : "ok");
    if (porSubir().size || colaSetup().length) programarSubida(300);
  } catch (e) {
    avisarSubida(esRed(e) ? "sin-senal" : "error");
    if (!esRed(e)) console.error(e);
    else programarSubida(30000);
  } finally {
    subiendo = false;
  }
}
window.hessSubir = () => subirPendientes();
window.addEventListener("online", () => programarSubida(500));

// ── Pantalla: lista de checklists ────────────────────────────────────
async function vistaChecklist() {
  pintar(`<div class="entre"><h1>Checklist</h1>${estado.miembro.rol === "admin" ? '<a class="boton sec" href="#/listas">Editar listas</a>' : ""}</div>
    <p data-subida>${textoSubida()}</p>
    ${puedeEditar() ? "" : avisoSoloVer("los checklists")}
    <form id="f-nuevo" class="tarjeta suave" ${puedeEditar() ? "" : "hidden"}><h3>Empezar un checklist</h3><div class="campos">
      <div class="campo"><label for="n-kart">Kart</label><select id="n-kart" required><option value="">Cargando…</option></select></div>
      <div class="campo"><label for="n-lista">Lista</label><select id="n-lista" required></select></div>
    </div><p style="margin-top:12px"><button type="submit">Empezar</button></p></form>
    <div id="hechos" class="lista"><p class="cargando">Cargando…</p></div>`);
  let karts, listas;
  try { [karts, listas] = await Promise.all([cargarKarts(), cargarListas()]); }
  catch (e) { document.getElementById("hechos").innerHTML = error(esRed(e) ? "Sin señal y sin datos guardados en este teléfono. Abre el checklist una vez con señal." : e); return; }
  listas = (listas || []).filter((l) => l.activo);
  const $k = document.getElementById("n-kart"), $l = document.getElementById("n-lista");
  $k.innerHTML = karts.length ? karts.map((k) => `<option value="${esc(k.id)}">${esc(nombreKart(k))}</option>`).join("") : '<option value="">No hay karts: agrégalos en Equipo</option>';
  $l.innerHTML = listas.map((l) => `<option value="${esc(l.id)}">${esc(l.nombre)}</option>`).join("");
  const ultimo = LS.get("ultimoKart", null);
  if (ultimo && karts.some((k) => k.id === ultimo)) $k.value = ultimo;
  document.getElementById("f-nuevo").onsubmit = (e) => {
    e.preventDefault();
    const k = karts.find((x) => x.id === $k.value), l = listas.find((x) => x.id === $l.value);
    if (!k || !l) { aviso("Elige el kart y la lista"); return; }
    LS.set("ultimoKart", k.id);
    const c = { id: crypto.randomUUID(), plantilla_id: l.id, plantilla_nombre: l.nombre, kart_id: k.id, kart_nombre: nombreKart(k),
      fecha: hoyIso(), nota: null, items: parsearLista(l.texto), cerrado_en: null, cerrado_por: null,
      creado_por: (estado.sesion.user.email || "").toLowerCase(), creado_en: ahora(), actualizado_en: ahora() };
    guardarLocal(c);
    location.hash = "#/check/" + c.id;
  };
  // Los del servidor (últimos 30 días) más los guardados en el teléfono.
  const desde = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const todos = new Map(Object.values(locales()).map((c) => [c.id, c]));
  try {
    const { data, error: e } = await sb.from("checklists").select("*").gte("fecha", desde).order("fecha", { ascending: false }).order("creado_en", { ascending: false }).limit(200);
    if (e) throw e;
    const pend = porSubir();
    for (const r of data) todos.set(r.id, todos.has(r.id) && pend.has(r.id) ? fusionar(todos.get(r.id), r) : r);
  } catch (e) { if (!esRed(e)) throw e; }
  const lista = [...todos.values()].sort((a, b) => (b.fecha + b.creado_en).localeCompare(a.fecha + a.creado_en));
  const pend = porSubir();
  const dias = new Map();
  for (const c of lista) { if (!dias.has(c.fecha)) dias.set(c.fecha, []); dias.get(c.fecha).push(c); }
  document.getElementById("hechos").innerHTML = lista.length ? [...dias].map(([f, cs]) => `<section class="dia"><h2>${esc(fechaLarga(f))}</h2>${cs.map((c) => {
    const a = avance(c);
    return `<a class="tanda" href="#/check/${esc(c.id)}">
      <span><strong>${esc(c.kart_nombre)}</strong><small>${esc(c.plantilla_nombre)} · ${esc(String(c.creado_por).split("@")[0])} · ${horaCorta(c.creado_en)}</small></span>
      <span class="t">${a.hechos}/${a.total}<small>${c.cerrado_en ? "cerrado" : "abierto"}</small></span>
      <span class="setup">${a.fallas ? `<span class="chip mal">${a.fallas} falla${a.fallas > 1 ? "s" : ""}</span> ` : ""}${pend.has(c.id) ? '<span class="chip">sin subir</span>' : ""}</span></a>`;
  }).join("")}</section>`).join("") : '<p class="mute">Todavía no hay checklists. Elige el kart y la lista, y aprieta Empezar.</p>';
}

// ── Pantalla: un checklist ───────────────────────────────────────────
async function vistaCheck(id) {
  let c = locales()[id];
  try {
    const { data: r, error: e } = await sb.from("checklists").select("*").eq("id", id).maybeSingle();
    if (e) throw e;
    if (r) { c = c ? fusionar(c, r) : r; guardarLocal(c, porSubir().has(id)); }
  } catch (e) { if (!esRed(e)) throw e; }
  if (!c) { pintar(`<p><a href="#/checklist">← Checklist</a></p>${error("No encontré ese checklist en este teléfono y no hay señal para buscarlo.")}`); return; }
  const editable = () => !c.cerrado_en && puedeEditar();
  const itemHtml = (i) => {
    const marca = i.estado === "ok" ? "ok" : i.estado === "falla" ? "falla" : "";
    const campo = i.tipo === "check" ? "" : `<input class="valor" data-valor="${esc(i.id)}" ${i.tipo === "valor" ? 'inputmode="decimal"' : ""} value="${esc(i.valor ?? "")}" placeholder="${i.tipo === "valor" ? esc(i.unidad) : "Escribe aquí"}" aria-label="${esc(i.texto)}" ${editable() ? "" : "disabled"}>`;
    return `<li class="item ${marca}" data-item="${esc(i.id)}">
      <div class="item-txt">${esc(i.texto)}${i.tipo === "valor" && i.unidad ? ` <span class="mute">(${esc(i.unidad)})</span>` : ""}
        ${i.por ? `<small>${esc(i.por)} · ${horaCorta(i.en)}</small>` : ""}</div>
      ${campo}
      <div class="item-bts">
        <button type="button" class="b-ok" data-estado="ok" aria-pressed="${i.estado === "ok"}" aria-label="Bien: ${esc(i.texto)}" ${editable() ? "" : "disabled"}>✓</button>
        <button type="button" class="b-falla" data-estado="falla" aria-pressed="${i.estado === "falla"}" aria-label="Falla: ${esc(i.texto)}" ${editable() ? "" : "disabled"}>✗</button>
      </div>
      ${i.estado === "falla" || i.nota ? `<input class="nota" data-nota="${esc(i.id)}" value="${esc(i.nota ?? "")}" placeholder="Nota (opcional): qué se encontró o qué se hizo" aria-label="Nota: ${esc(i.texto)}" ${editable() ? "" : "disabled"}>` : ""}
    </li>`;
  };
  const cabecera = () => {
    const a = avance(c);
    return `<div class="avance" role="progressbar" aria-valuemin="0" aria-valuemax="${a.total}" aria-valuenow="${a.hechos}" aria-label="Avance"><i style="width:${a.total ? (100 * a.hechos) / a.total : 0}%"></i></div>
      <p><strong class="num">${a.hechos}/${a.total}</strong> revisados${a.fallas ? ` · <span class="chip mal">${a.fallas} falla${a.fallas > 1 ? "s" : ""}</span>` : ""}
      ${c.cerrado_en ? ` · <span class="chip ok">Cerrado por ${esc(c.cerrado_por || "")} a las ${horaCorta(c.cerrado_en)}</span>` : ""}</p>`;
  };
  const secciones = () => {
    const grupos = new Map();
    for (const i of c.items) { if (!grupos.has(i.seccion)) grupos.set(i.seccion, []); grupos.get(i.seccion).push(i); }
    return [...grupos].map(([s, is]) => `<h2>${esc(s)}</h2><ul class="items">${is.map(itemHtml).join("")}</ul>`).join("");
  };
  pintar(`<p><a href="#/checklist">← Checklist</a></p>
    <h1>${esc(c.kart_nombre)}</h1>
    ${puedeEditar() ? "" : avisoSoloVer("este checklist")}
    <p class="mute">${esc(c.plantilla_nombre)} · ${esc(fechaLarga(c.fecha))} · empezó ${esc(String(c.creado_por).split("@")[0])} a las ${horaCorta(c.creado_en)}</p>
    <p data-subida>${textoSubida()}</p>
    <div id="cab">${cabecera()}</div>
    <div id="secciones">${secciones()}</div>
    <h2>Nota general</h2>
    <textarea id="nota-gral" rows="3" placeholder="Algo más que el equipo deba saber" ${editable() ? "" : "disabled"}>${esc(c.nota ?? "")}</textarea>
    <div id="cierre" class="fila" style="margin-top:16px"></div>`);
  const pintarCierre = () => {
    if (!puedeEditar()) return;
    document.getElementById("cierre").innerHTML = c.cerrado_en
      ? `<button class="sec" type="button" id="reabrir">Reabrir</button>`
      : `<button type="button" id="cerrar">Cerrar checklist</button>`;
    const $c = document.getElementById("cerrar"), $r = document.getElementById("reabrir");
    if ($c) $c.onclick = () => {
      const a = avance(c);
      const falta = a.total - a.hechos;
      // Las fallas no piden nota ni confirmación: solo se avisa si quedan puntos sin revisar.
      if (falta && $c.dataset.ok !== "1") {
        $c.dataset.ok = "1";
        $c.textContent = `Faltan ${falta}: toca de nuevo para cerrar igual`;
        return;
      }
      c = { ...c, cerrado_en: ahora(), cerrado_por: primerNombre(), actualizado_en: ahora() };
      guardarLocal(c); repintarTodo();
    };
    if ($r) $r.onclick = () => { c = { ...c, cerrado_en: null, cerrado_por: null, actualizado_en: ahora() }; guardarLocal(c); repintarTodo(); };
    if (estado.miembro.rol === "admin") {
      document.getElementById("cierre").insertAdjacentHTML("beforeend", '<button class="link" type="button" id="borrar-check">Borrar</button>');
      document.getElementById("borrar-check").onclick = async (e) => {
        if (e.target.dataset.ok !== "1") { e.target.dataset.ok = "1"; e.target.textContent = "Toca de nuevo para borrar"; return; }
        const { error: er } = await sb.from("checklists").delete().eq("id", c.id);
        if (er && !esRed(er)) { aviso(er.message); return; }
        if (er) { aviso("Sin señal: bórralo cuando vuelva la señal"); return; }
        const t = locales(); delete t[c.id]; LS.set("checklists", t);
        const p = porSubir(); p.delete(c.id); LS.set("pendientes", [...p]);
        location.hash = "#/checklist";
      };
    }
  };
  const repintarTodo = () => {
    document.getElementById("cab").innerHTML = cabecera();
    document.getElementById("secciones").innerHTML = secciones();
    document.getElementById("nota-gral").disabled = !editable();
    pintarCierre();
  };
  const cambiar = (itemId, cambios) => {
    c = { ...c, actualizado_en: ahora(), items: c.items.map((i) => (i.id === itemId ? { ...i, ...cambios, por: primerNombre(), en: ahora() } : i)) };
    guardarLocal(c);
    const li = $vista.querySelector(`[data-item="${CSS.escape(itemId)}"]`);
    if (li) li.outerHTML = itemHtml(c.items.find((i) => i.id === itemId));
    document.getElementById("cab").innerHTML = cabecera();
  };
  const $sec = document.getElementById("secciones");
  $sec.onclick = (e) => {
    const b = e.target.closest("[data-estado]");
    if (!b || !editable()) return;
    const itemId = b.closest("[data-item]").dataset.item;
    const i = c.items.find((x) => x.id === itemId);
    const nuevo = i.estado === b.dataset.estado ? null : b.dataset.estado;   // tocar de nuevo lo desmarca
    cambiar(itemId, { estado: nuevo });   // la nota es opcional: no se abre el teclado solo
  };
  $sec.onchange = (e) => {
    const t = e.target;
    if (t.dataset.valor) {
      const i = c.items.find((x) => x.id === t.dataset.valor);
      const v = t.value.trim();
      cambiar(i.id, { valor: v || null, estado: v ? (i.estado === "falla" ? "falla" : "ok") : i.estado === "ok" ? null : i.estado });
    }
    if (t.dataset.nota) cambiar(t.dataset.nota, { nota: t.value.trim() || null });
  };
  document.getElementById("nota-gral").onchange = (e) => { c = { ...c, nota: e.target.value.trim() || null, actualizado_en: ahora() }; guardarLocal(c); };
  pintarCierre();
  // Si otro mecánico marca algo en el mismo checklist, se ve aquí.
  const alSubir = (ev) => {
    if (ev.detail !== c.id || !document.getElementById("secciones")) return;
    const ultimo = locales()[c.id];
    if (ultimo && !$vista.contains(document.activeElement?.closest?.("input,textarea") || null)) { c = ultimo; repintarTodo(); }
  };
  window.addEventListener("hess:checklist", alSubir);
  const timer = setInterval(async () => {
    if (!document.getElementById("secciones") || location.hash !== "#/check/" + id) { clearInterval(timer); window.removeEventListener("hess:checklist", alSubir); return; }
    if (!navigator.onLine || porSubir().has(id)) return;
    let r = null;
    try { ({ data: r } = await sb.from("checklists").select("*").eq("id", id).maybeSingle()); } catch { return; }
    if (r && (r.actualizado_en || "") > (c.actualizado_en || "")) { c = fusionar(c, r); guardarLocal(c, false); alSubir({ detail: c.id }); }
  }, 20000);
  subirPendientes();
}

// ── Pantalla: editar listas (administradores) ────────────────────────
async function vistaListas() {
  if (estado.miembro.rol !== "admin") { pintar("<p>Solo para administradores.</p>"); return; }
  const { data: ls, error: e } = await sb.from("checklist_plantillas").select("*").order("orden").order("nombre");
  if (e) { pintar(error(e)); return; }
  const tarjeta = (l) => `<form class="tarjeta" data-lista="${esc(l?.id || "")}">
      <div class="campos"><div class="campo"><label>Nombre</label><input name="nombre" required value="${esc(l?.nombre || "")}"></div>
        <div class="campo"><label>Orden</label><input name="orden" inputmode="numeric" value="${esc(l?.orden ?? ls.length + 1)}"></div></div>
      <label style="margin-top:10px">Puntos</label>
      <textarea name="texto" rows="${Math.min(24, Math.max(8, (l?.texto || "").split("\n").length + 1))}" required>${esc(l?.texto || "# Sección\nPunto a revisar\nPresión DI = psi\nComentarios = texto")}</textarea>
      <p class="mute" data-cuenta></p>
      <div class="fila"><label class="nr" style="display:flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" name="activo" style="width:auto;min-height:0" ${l?.activo === false ? "" : "checked"}> Se usa</label>
        <button type="submit">${l ? "Guardar" : "Crear lista"}</button></div>
    </form>`;
  pintar(`<p><a href="#/checklist">← Checklist</a></p><h1>Editar listas</h1>
    <div class="tarjeta suave"><p><strong>Cómo se escribe una lista</strong>: un punto por línea.</p>
      <ul><li><code># Frenos</code> abre una sección.</li><li><code>Pedal firme</code> es un punto para marcar ✓ o ✗.</li>
      <li><code>Presión DI = psi</code> pide un número con su unidad.</li><li><code>Comentarios del piloto = texto</code> pide una nota escrita.</li></ul>
      <p class="mute">Cambiar una lista no cambia los checklists ya hechos.</p></div>
    ${ls.map(tarjeta).join("")}
    <h2>Lista nueva</h2>${tarjeta(null)}`);
  const contar = (f) => { const its = parsearLista(f.texto.value); f.querySelector("[data-cuenta]").textContent = `${its.length} puntos en ${new Set(its.map((i) => i.seccion)).size} secciones.`; };
  $vista.querySelectorAll("form[data-lista]").forEach((f) => {
    contar(f);
    f.texto.oninput = () => contar(f);
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const fila = { nombre: f.nombre.value.trim(), orden: parseInt(f.orden.value, 10) || 0, texto: f.texto.value.trim(), activo: f.activo.checked, actualizado_en: ahora() };
      if (!parsearLista(fila.texto).length) { aviso("La lista no tiene puntos"); return; }
      const q = f.dataset.lista ? sb.from("checklist_plantillas").update(fila).eq("id", f.dataset.lista) : sb.from("checklist_plantillas").insert(fila);
      const { error: er } = await q;
      if (er) aviso(er.code === "23505" ? "Ya hay una lista con ese nombre" : er.message);
      else { aviso("Lista guardada"); LS.set("listas", null); vistaListas(); }
    };
  });
}

// ── Setup por piloto ─────────────────────────────────────────────────
// La ficha de cada piloto es la suma de sus cambios (tabla setup_cambios), en orden: cada cambio se
// agrega y nunca se edita, así que dos mecánicos sin señal no se pisan y el historial sale solo.
// Los setups guardados (setups_guardados) son fotos de la ficha con el nombre que le pongan ellos.
// Tipos de campo: texto, mm, cm, num, pos5 (trocha delantera, 1 la más angosta), lista, ruedas, nota,
// barras (barras de butaca: una lista con cada barra apretada o suelta; [] = sin barras, como en Kart Republic).
// Lista: botones con posiciones; opciones puede depender de la ficha (la altura delantera, del chasis).
const CASTER = ["Full", "Neutro", "Avance negativo"];   // posiciones de la excéntrica (Enzo, 15 Dic)
const ALTURA3 = ["Bajo", "Medio", "Alto"];
const ALTURA5 = ["Bajo", "Medio bajo", "Medio", "Medio alto", "Alto"];
const EJE = ["Soft", "Medium", "Hard"];   // S / M / H
const MASAS = ["Corta", "Media", "Larga"];
const APRIETE = ["Apretado", "Suelto"];
const BARRA = ["Apretada", "Suelta"];
// Kart Republic y Mach1 tienen 5 posiciones de altura delantera; el resto de las marcas, 3.
const alturaCinco = (chasis) => /kart\s*republic|\bkr\s*\d|\bkr\b|ma(?:t)?ch\s*-?\s*1/i.test(chasis || "");
const SECCIONES_FICHA = [
  ["Chasis", [["chasis", "Marca y modelo", "texto", { ph: "ej. Kart Republic KR2" }], ["kart_numero", "Kart N°", "texto"], ["chasis_anio", "Año", "texto"]]],
  ["Tren delantero", [["trocha_del", "Trocha delantera", "pos5"], ["caster", "Excéntrica (cáster)", "lista", { opciones: CASTER, conNota: "excentrica" }], ["camber", "Cámber", "mm", { paso: 1 }],
    ["camber_izq", "Cámber izq. (anotado antes)", "mm", { paso: 1, oculto: true }], ["camber_der", "Cámber der. (anotado antes)", "mm", { paso: 1, oculto: true }], ["excentrica", "Nota de la excéntrica", "texto", { dentroDe: "caster" }], ["convergencia", "Convergencia", "mm"],
    ["altura_del", "Altura delantera", "lista", { opciones: (f) => (alturaCinco(f.chasis) ? ALTURA5 : ALTURA3), nota5: true }], ["barra_del", "Barra delantera", "texto"],
    ["masas_del", "Masas delanteras", "lista", { opciones: MASAS }]]],
  ["Tren trasero", [["trocha_tras", "Trocha trasera", "cm", { paso: 0.5, ph: "ej. 139,0" }], ["eje", "Eje", "lista", { opciones: EJE }], ["largo_masas", "Masas traseras", "lista", { opciones: MASAS }], ["altura_tras", "Altura trasera", "lista", { opciones: ALTURA3 }]]],
  ["Parachoques", [["parachoque_del", "Parachoque delantero", "lista", { opciones: APRIETE }], ["parachoque_tras", "Parachoque trasero", "lista", { opciones: APRIETE }]]],
  ["Butaca", [["butaca", "Modelo y talla", "texto"], ["butaca_pos", "Posición", "texto"], ["barras_butaca", "Barras de butaca", "barras"]]],
  ["Motor y carburación", [["relacion", "Relación", "texto"], ["chicler", "Chicler", "texto"], ["pin_aguja", "Pin de la aguja", "texto"], ["vueltas_aire", "Vueltas de aire", "num", { paso: 0.25 }],
    ["bujia", "Bujía", "lista", { opciones: ["Caliente", "Fría"] }], ["gap_bujia", "Gap bujía", "mm"], ["nivel_carb", "Nivel carburador", "mm"], ["brida", "Brida escape", "mm"]]],
  ["Gomas", [["goma_tipo", "Tipo de goma", "lista", { opciones: GOMAS, fija: true }], ["goma_juego", "Juego", "texto", { ph: "ej. Juego 3" }], ["goma_vueltas", "Vueltas", "num"],
    ["presion", "Presión en frío", "ruedas"], ["llantas", "Llantas", "texto"]]],
  ["Notas", [["notas", "Notas", "nota"]]],
];
const CAMPOS_FICHA = SECCIONES_FICHA.flatMap(([, cs]) => cs);
// Un campo oculto (ej. la excéntrica escrita a mano, reemplazada por los botones del cáster) solo se muestra si tiene algo anotado.
// Un campo "dentroDe" otro (la nota de la excéntrica) se anota y se ve dentro de ese otro, no en una fila propia.
const seMuestra = (f) => ([k, , , o]) => !o?.dentroDe && (!o?.oculto || (f[k] != null && f[k] !== ""));
const CLAVES_FICHA = CAMPOS_FICHA.flatMap(([k, , t]) => (t === "ruedas" ? RUEDAS.map((r) => r[0]) : [k]));
const ETIQ_FICHA = Object.fromEntries([...CAMPOS_FICHA.map(([k, l]) => [k, l]), ...RUEDAS.map(([c, ab]) => [c, "Presión " + ab])]);
const OPC_FICHA = Object.fromEntries(CAMPOS_FICHA.map(([k, , , o]) => [k, o || {}]));
const TIPO_FICHA = Object.fromEntries([...CAMPOS_FICHA.map(([k, , t]) => [k, t]), ...RUEDAS.map(([c]) => [c, "num"])]);
const coma = (v) => String(v).replace("-", "−").replace(".", ",");
function mostrarCampo(k, v) {
  if (v === null || v === undefined || v === "") return "—";
  const t = TIPO_FICHA[k];
  if (t === "mm") return coma(v) + " mm";
  if (t === "cm") return coma((+v).toFixed(1)) + " cm";
  if (t === "pos5") return "Posición " + v + " de 5";
  if (t === "num") return coma(v);
  if (t === "lista" && typeof v === "number") return coma(v) + " mm";   // cáster o masas anotados antes en mm
  if (t === "barras") return !Array.isArray(v) ? String(v) : !v.length ? "Sin barras"
    : `${v.length} ${v.length === 1 ? "barra" : "barras"}: ${v.map((x) => (x || "sin anotar").toLowerCase()).join(", ")}`;
  return String(v);
}
// Ficha de entrada: MG Blanca y el chasis y número que tiene el piloto en Equipo.
const fichaBase = (p) => ({ goma_tipo: GOMAS[0], chasis: p?.chasis || null, kart_numero: p?.numero ? String(p.numero) : null });
const ordenCambio = (a, b) => (a.en || "").localeCompare(b.en || "") || (a.creado_en || "").localeCompare(b.creado_en || "") || a.id.localeCompare(b.id);
function fichaDe(p, cambios) {
  const f = fichaBase(p);
  for (const c of cambios.filter((x) => x.piloto_id === p.id).sort(ordenCambio)) Object.assign(f, c.valores);
  return f;
}
// Hora de inicio de una tanda ("2:30 PM" o "14:30" del MyChron) como fecha local; sin hora, el mediodía.
function instanteTanda(fecha, hora) {
  const [y, m, d] = String(fecha || "").split("-").map(Number);
  if (!y) return null;
  const x = String(hora || "").trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]\.?\s*M\.?)?$/i);
  let h = x ? +x[1] : 12;
  if (x && x[3]) h = (h % 12) + (/^p/i.test(x[3]) ? 12 : 0);
  return new Date(y, m - 1, d, h, x ? +x[2] : 0);
}
// La ficha como estaba en un momento: solo los cambios anotados hasta esa hora.
function fichaEn(p, cambios, instante) {
  const f = fichaBase(p);
  for (const c of cambios.filter((x) => x.piloto_id === p.id && new Date(x.en) <= instante).sort(ordenCambio)) Object.assign(f, c.valores);
  return f;
}
const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const diferencias = (de, a) => CLAVES_FICHA.filter((k) => !igual(de[k], a[k]));
const textoCambios = (antes, valores) => Object.keys(valores).filter((k) => k in ETIQ_FICHA)
  .map((k) => `${ETIQ_FICHA[k]} ${mostrarCampo(k, antes?.[k])} → ${mostrarCampo(k, valores[k])}`).join(" · ");
function cuandoCorto(iso) {
  if (!iso) return "";
  const d = new Date(iso), hoy = new Date(), ayer = new Date(Date.now() - 864e5);
  const dia = (x) => x.toDateString();
  if (dia(d) === dia(hoy)) return "hoy " + horaCorta(iso);
  if (dia(d) === dia(ayer)) return "ayer " + horaCorta(iso);
  return d.toLocaleDateString("es-CL", { day: "numeric", month: "short" }) + (d.getFullYear() !== hoy.getFullYear() ? " " + d.getFullYear() : "");
}

// Cola de lo anotado en el teléfono que falta subir (cambios y setups guardados).
const colaSetup = () => LS.get("colaSetup", []);
function encolarSetup(tabla, fila) {
  LS.set("colaSetup", [...colaSetup(), { tabla, fila }]);
  programarSubida(300);
  window.dispatchEvent(new CustomEvent("hess:setup"));
}
const enCola = (tabla) => colaSetup().filter((x) => x.tabla === tabla).map((x) => x.fila);
const juntarConCola = (filas, tabla) => {
  const ids = new Set((filas || []).map((f) => f.id));
  return [...(filas || []), ...enCola(tabla).filter((f) => !ids.has(f.id)).map((f) => ({ ...f, sinSubir: true }))];
};
const esFaltaTabla = (e) => /setup_cambios|setups_guardados|schema cache|does not exist|42P01|PGRST205/i.test(String(e?.message || e?.code || e));
const cargarPilotos = () => conCopia("pilotos", () => sb.from("pilotos").select("*").order("nombre_corto"));
async function cargarDatosSetup() {
  const [ps0, karts, cambios, guardados] = await Promise.all([
    cargarPilotos(),
    cargarKarts().catch(() => []),   // el número de kart está en Karts (si aún no existe la tabla, sin número)
    conCopia("setupCambios", () => sb.from("setup_cambios").select("*").order("en")),
    conCopia("setupGuardados", () => sb.from("setups_guardados").select("*").order("creado_en", { ascending: false })),
  ]);
  const ps = (ps0 || []).map((p) => ({ ...p, numero: (karts || []).find((k) => k.piloto_id === p.id)?.numero ?? p.numero ?? null }));
  return { ps, cambios: juntarConCola(cambios, "setup_cambios"), guardados: juntarConCola(guardados, "setups_guardados") };
}
const avisoFaltaTabla = () => `<div class="tarjeta suave"><h3>Falta activar el setup en la base de datos</h3>
  <p>Hay que correr una vez el archivo <code>supabase/migrations/0005_setup.sql</code> en el SQL Editor de Supabase. Después, recarga esta página.</p></div>`;

// ── Pantalla: setup de cada piloto ───────────────────────────────────
async function vistaSetup() {
  pintar('<h1>Setup</h1><p class="cargando">Cargando…</p>');
  let d;
  try { d = await cargarDatosSetup(); }
  catch (e) { if (esFaltaTabla(e)) { pintar("<h1>Setup</h1>" + avisoFaltaTabla()); return; } throw e; }
  const activos = d.ps.filter((p) => p.activo !== false);
  pintar(`<h1>Setup</h1>
    <p class="mute">La ficha de cada piloto. Lo que se anota queda hasta que alguien lo cambie, y las tandas que se suben se llenan con ella.</p>
    <p data-subida>${textoSubida()}</p>
    <div class="pils">${activos.map((p) => {
      const f = fichaDe(p, d.cambios);
      const ult = d.cambios.filter((c) => c.piloto_id === p.id).sort(ordenCambio).pop();
      const n = d.guardados.filter((g) => g.piloto_id === p.id).length;
      const chips = [f.goma_tipo, f.relacion ? "Relación " + f.relacion : null, f.trocha_tras != null ? "Trocha tras. " + mostrarCampo("trocha_tras", f.trocha_tras) : null,
        n ? `${n} setup${n > 1 ? "s" : ""} guardado${n > 1 ? "s" : ""}` : null].filter(Boolean);
      return `<a class="pil" href="#/setup/${esc(p.id)}"><b>${esc(p.nombre_corto)}</b>
        <span class="mute">${esc([f.chasis, f.kart_numero ? "kart " + f.kart_numero : null].filter(Boolean).join(" · ") || "Sin chasis anotado")}</span>
        <span class="chips">${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join("")}</span>
        <small>${ult ? `Cambiado ${esc(cuandoCorto(ult.en))} por ${esc(ult.por_nombre || String(ult.por || "").split("@")[0])}` : "Sin cambios anotados todavía"}</small></a>`;
    }).join("") || '<p class="mute">No hay pilotos. Un administrador los agrega en Equipo.</p>'}</div>`);
}

// ── Pantalla: ficha de un piloto (pestañas: ficha, cambiar, guardados) ────
async function vistaFicha(pilotoId, pestana, abrir) {
  let d;
  try { d = await cargarDatosSetup(); }
  catch (e) { if (esFaltaTabla(e)) { pintar('<p><a href="#/setup">← Setup</a></p>' + avisoFaltaTabla()); return; } throw e; }
  const p = d.ps.find((x) => x.id === pilotoId);
  if (!p) { pintar(`<p><a href="#/setup">← Setup</a></p>${error("No encontré ese piloto.")}`); return; }
  const cambios = d.cambios.filter((c) => c.piloto_id === p.id).sort(ordenCambio);
  const guardados = d.guardados.filter((g) => g.piloto_id === p.id);
  const ficha = fichaDe(p, cambios);
  const ult = cambios[cambios.length - 1];
  const base = `#/setup/${esc(p.id)}`;
  const tabs = `<div class="tabs" role="navigation" aria-label="Setup de ${esc(p.nombre_corto)}">
    <a href="${base}" ${pestana !== "guardados" && pestana !== "fechas" ? 'aria-current="page"' : ""}>Ficha</a>
    <a href="${base}/fechas" ${pestana === "fechas" ? 'aria-current="page"' : ""}>Por fecha</a>
    <a href="${base}/guardados" ${pestana === "guardados" ? 'aria-current="page"' : ""}>Guardados (${guardados.length})</a></div>`;
  const cabeza = `<p><a href="#/setup">← Setup</a></p><h1>${esc(p.nombre_corto)}</h1>${tabs}<p data-subida>${textoSubida()}</p>`;
  const quien = (x) => esc(x.por_nombre || String(x.por || "").split("@")[0]);

  if (pestana === "cambiar") {
    if (puedeEditar()) {
      const otros = d.ps.filter((x) => x.id !== p.id && x.activo !== false).map((x) => ({ nombre: x.nombre_corto, ficha: fichaDe(x, d.cambios) }));
      return fichaCambiar(p, ficha, base, { guardados, otros, abrir });
    }
    history.replaceState(null, "", base); pestana = undefined;
  }
  // Cuando termina de subirse lo anotado, se vuelve a pintar (sin interrumpir un formulario a medio llenar).
  const ruta = location.hash;
  window.addEventListener("hess:setup-subido", () => { if (location.hash === ruta && !document.getElementById("f-guardar")) vistaFicha(pilotoId, pestana); }, { once: true });
  if (pestana === "guardados" || pestana === "fechas") {
    // Tandas del piloto (fecha y trazado), para "Por fecha" y para sugerir el trazado al guardar.
    const tandas = await conCopia("tandasPiloto-" + p.id, () => sb.from("tandas")
      .select("id,fecha,hora_inicio,archivo,trazado,circuito,mejor_vuelta_s,mejor_vuelta_n").eq("piloto_id", p.id).order("fecha", { ascending: false })).catch(() => null);
    if (pestana === "fechas") return fichaFechas(p, ficha, cambios, tandas, cabeza, quien);
    return fichaGuardados(p, ficha, guardados, cabeza, quien, tandas || []);
  }

  const valorHtml = (k, t) => {
    if (t === "ruedas") return `<div class="ruedas-ver">${RUEDAS.map(([c, ab]) => `<span><small>${ab}</small> ${esc(mostrarCampo(c, ficha[c]))}</span>`).join("")}</div>`;
    const nota = OPC_FICHA[k]?.conNota && ficha[OPC_FICHA[k].conNota];
    return `<b>${esc(mostrarCampo(k, ficha[k]))}</b>${nota ? `<small class="nota-campo">${esc(nota)}</small>` : ""}`;
  };
  pintar(`${cabeza}
    <p class="mute">${ult ? `Setup actual · cambiado ${esc(cuandoCorto(ult.en))} por ${quien(ult)}` : "Todavía no se ha anotado nada. Lo que se anote queda guardado hasta que alguien lo cambie."}</p>
    ${puedeEditar() ? `<p class="fila"><a class="boton" href="${base}/cambiar">Cambiar setup</a></p><p class="mute" style="margin-top:-4px">O toca un dato para cambiar solo ese.</p>` : avisoSoloVer("el setup")}
    ${SECCIONES_FICHA.map(([s, cs]) => `<h2>${esc(s)}</h2><div class="campos-ver">${cs.filter(seMuestra(ficha)).map(([k, l, t]) =>
      `<${puedeEditar() ? `a href="${base}/cambiar/${k}"` : "div"} class="campo-ver${t === "nota" || t === "ruedas" ? " ancho" : ""}${puedeEditar() ? " editable" : ""}"><span>${esc(l)}</span>${t === "nota" ? `<p>${esc(ficha.notas || "—")}</p>` : valorHtml(k, t)}</${puedeEditar() ? "a" : "div"}>`).join("")}</div>`).join("")}
    <h2>Historial</h2>
    ${cambios.length ? `<ul class="hist">${[...cambios].reverse().map((c) => `<li><b>${esc(cuandoCorto(c.en))} · ${quien(c)}</b>
      ${c.origen === "tanda" ? `<span class="chip">Desde la tanda ${esc(c.detalle || "")}</span>` : c.origen === "guardado" ? `<span class="chip">Cargó “${esc(c.detalle || "")}”</span>` : ""}
      ${c.sinSubir ? '<span class="chip mal">sin subir</span>' : ""}<br>${esc(textoCambios(c.antes, c.valores) || "Sin cambios")}${c.motivo ? `. <span class="mute">Motivo:</span> ${esc(c.motivo)}` : ""}</li>`).join("")}</ul>`
      : '<p class="mute">Sin cambios todavía.</p>'}`);
}

// Campos con botones (listas y barras de butaca) del formulario de setup.
const opcionesDe = (o, f) => (typeof o.opciones === "function" ? o.opciones(f) : o.opciones);
// Botones de un campo lista. Un valor anotado antes que no está entre las opciones (ej. cáster en mm) se muestra debajo.
function botonesLista(k, v, ops, o) {
  const viejo = v !== null && v !== undefined && v !== "" && !ops.includes(v);
  return `<div class="seg seg-txt" role="group" aria-labelledby="f-${k}" data-seg="${k}">
    ${ops.map((x) => `<button type="button" data-v="${esc(x)}" aria-pressed="${igual(v, x)}">${esc(x.replace(/^MG /, ""))}</button>`).join("")}</div>
    ${viejo ? `<div class="seg-viejo" data-viejo>Anotado: ${esc(mostrarCampo(k, v))}, que no es una de estas posiciones. Toca una para reemplazarlo.</div>` : ""}
    ${o.nota5 ? `<div class="seg-viejo">${ops.length === 5 ? "Kart Republic y Mach1: 5 posiciones." : "3 posiciones. Con chasis Kart Republic o Mach1 son 5."}</div>` : ""}`;
}
function barrasHtml(v) {
  const bs = Array.isArray(v) ? v : null;
  return `${bs === null ? '<p class="mute" style="margin:0 0 4px">Sin anotar.</p>' : !bs.length ? '<p class="mute" style="margin:0 0 4px">Sin barras (como en Kart Republic).</p>' : ""}
    ${(bs || []).map((b, i) => `<div class="barra-b"><span>Barra ${i + 1}</span><div class="seg seg-txt" role="group" aria-label="Barra ${i + 1}">
      ${BARRA.map((x) => `<button type="button" data-barra="${i}" data-bv="${x}" aria-pressed="${b === x}">${x}</button>`).join("")}</div>
      <button type="button" class="link" data-quitar-barra="${i}" aria-label="Quitar la barra ${i + 1}">Quitar</button></div>`).join("")}
    <p class="fila" style="margin:8px 0 0"><button type="button" class="sec" data-agregar-barra>+ Agregar barra</button>
      ${bs === null || bs.length ? '<button type="button" class="sec" data-sin-barras>No lleva barras</button>' : ""}</p>`;
}
// Formulario para cambiar el setup: parte con el setup puesto (o uno guardado, o la ficha de otro piloto).
// Cada dato es una fila que se abre al tocarla; se guarda solo lo que cambió.
const NO_COPIAR = new Set(["chasis", "kart_numero", "chasis_anio", "notas"]);   // al partir de la ficha de otro piloto
function fichaCambiar(p, ficha, base, ctx = {}) {
  const guardados = ctx.guardados || [], otros = ctx.otros || [];
  const origenes = [
    ...guardados.map((g, i) => ({ id: "g" + i, txt: g.nombre + (g.fecha ? " · " + fechaCorta(g.fecha) : ""), grupo: "Setups guardados de " + p.nombre_corto,
      valores: Object.fromEntries(CLAVES_FICHA.filter((k) => k !== "notas" && g.valores[k] != null && g.valores[k] !== "").map((k) => [k, g.valores[k]])) })),
    ...otros.map((o, i) => ({ id: "o" + i, txt: "Ficha de " + o.nombre, grupo: "Setup actual de otro piloto",
      valores: Object.fromEntries(CLAVES_FICHA.filter((k) => !NO_COPIAR.has(k) && o.ficha[k] != null && o.ficha[k] !== "").map((k) => [k, o.ficha[k]])) })),
  ];
  const grupos = [...new Set(origenes.map((o) => o.grupo))];
  pintar(`<p class="entre"><a href="${base}">← ${esc(p.nombre_corto)}</a><a href="${base}">Cancelar</a></p><h1>Cambiar setup</h1>
    <p class="mute">Parte con el setup que tiene puesto ${esc(p.nombre_corto)}. Toca solo lo que cambió: se guarda eso y queda en el historial.</p>
    ${origenes.length ? `<div class="partir"><label for="f-partir">Partir de</label><select id="f-partir"><option value="">El setup que tiene puesto</option>
      ${grupos.map((gr) => `<optgroup label="${esc(gr)}">${origenes.filter((o) => o.grupo === gr).map((o) => `<option value="${o.id}">${esc(o.txt)}</option>`).join("")}</optgroup>`).join("")}</select>
      <p id="f-partir-txt" class="mute" style="margin:6px 0 0" aria-live="polite"></p></div>` : ""}
    <form id="f-ficha"></form>`);
  const f = document.getElementById("f-ficha");
  let inicio = { ...ficha }, elegidos = {};
  const editor = (k, l, t, o = {}) => {
    const v = inicio[k];
    const id = "f-" + k;
    if (t === "barras") return `<span class="lbl" id="${id}">${esc(l)}</span><div data-barras="${k}">${barrasHtml(v)}</div>`;
    if (t === "lista") return `<span class="lbl" id="${id}">${esc(l)}</span><div data-lista="${k}">${botonesLista(k, v, opcionesDe(o, inicio), o)}</div>${o.conNota ? `
      <label for="f-${o.conNota}" style="margin-top:12px">Nota <span class="mute">(opcional)</span></label>
      <input id="f-${o.conNota}" data-f="${o.conNota}" type="text" value="${esc(inicio[o.conNota] ?? "")}" placeholder="ej. 3 líneas de avance hacia arriba">
      <p class="mute" style="margin:6px 0 0;font-size:14px">Para las marcas que se anotan distinto. Se guarda junto a la posición.</p>` : ""}`;
    if (t === "pos5") {
      return `<span class="lbl" id="${id}">${esc(l)}</span><div class="seg" role="group" aria-labelledby="${id}" data-seg="${k}">
        ${[1, 2, 3, 4, 5].map((x) => `<button type="button" data-v="${x}" aria-pressed="${igual(v, x)}">${x}</button>`).join("")}</div>
        <div class="seg-ley"><span>1 · más angosta</span><span>5 · más ancha</span></div>`;
    }
    if (t === "ruedas") return `<span class="lbl" id="${id}">${esc(l)}</span><div class="ruedas" role="group" aria-labelledby="${id}">${RUEDAS.map(([c, ab]) =>
      `<label><span>${ab}</span><input data-f="${c}" type="text" inputmode="decimal" value="${inicio[c] === null || inicio[c] === undefined ? "" : esc(coma(inicio[c]))}" placeholder="9,5" aria-label="Presión en frío ${ab}"></label>`).join("")}</div>`;
    if (t === "nota") return `<label for="${id}">${esc(l)}</label><textarea id="${id}" data-f="${k}" rows="3">${esc(v ?? "")}</textarea>`;
    const numerico = t === "mm" || t === "cm" || t === "num";
    const unidad = t === "mm" ? "mm" : t === "cm" ? "cm" : "";
    const input = `<input id="${id}" data-f="${k}" type="text" ${numerico ? 'inputmode="decimal"' : ""} value="${esc(v === null || v === undefined ? "" : numerico ? coma(t === "cm" ? (+v).toFixed(1) : v).replace("−", "-") : v)}" placeholder="${esc(o.ph || "")}">`;
    if (o.paso) return `<label for="${id}">${esc(l)}${unidad ? ` <span class="mute">(${unidad})</span>` : ""}</label><div class="paso">
      <button type="button" class="sec" data-paso="${k}" data-d="${-o.paso}" aria-label="${esc(l)}: bajar ${coma(o.paso)}">−</button>${input}
      <button type="button" class="sec" data-paso="${k}" data-d="${o.paso}" aria-label="${esc(l)}: subir ${coma(o.paso)}">+</button></div>`;
    return `<label for="${id}">${esc(l)}${unidad ? ` <span class="mute">(${unidad})</span>` : ""}</label>${input}`;
  };
  const NOTA_CAMPO = {
    camber: "Un solo valor, igual en los dos lados. En el Sniper cada línea son 2 mm y el punto del medio, 1 mm.",
    vueltas_aire: "Vueltas abiertas desde cerrado del todo, de a ¼.",
  };
  const conNota = (k, n, txt) => { const c = OPC_FICHA[k]?.conNota; return c && n[c] ? `${txt === "—" ? "" : txt + " · "}${n[c]}` : txt; };
  const valorFila = (k, t, n) => conNota(k, n, t === "ruedas" ? (RUEDAS.some(([c]) => n[c] != null) ? RUEDAS.map(([c, ab]) => `${ab} ${mostrarCampo(c, n[c])}`).join(" · ") : "—")
    : t === "nota" ? (n[k] ? String(n[k]).slice(0, 40) + (String(n[k]).length > 40 ? "…" : "") : "—") : mostrarCampo(k, n[k]));
  const cambio = (k, t, n) => (t === "ruedas" ? RUEDAS.some(([c]) => !igual(ficha[c], n[c])) : !igual(ficha[k], n[k]) || (OPC_FICHA[k]?.conNota ? !igual(ficha[OPC_FICHA[k].conNota] ?? null, n[OPC_FICHA[k].conNota] ?? null) : false));
  const armar = (abrir) => {
    elegidos = {};
    f.innerHTML = `${SECCIONES_FICHA.map(([sec, cs]) => `<h2>${esc(sec)}</h2><div class="fcs">${cs.filter(seMuestra(inicio)).map(([k, l, t, o]) =>
      `<details class="fc" data-k="${k}" ${k === abrir ? "open" : ""}><summary><span class="fc-l">${esc(l)}</span><span class="fc-v"></span><span class="chev" aria-hidden="true">›</span></summary>
        <div class="fc-ed campo">${editor(k, l, t, o)}${NOTA_CAMPO[k] ? `<p class="mute" style="margin:8px 0 0;font-size:14px">${NOTA_CAMPO[k]}</p>` : ""}</div></details>`).join("")}</div>`).join("")}
      <div class="guardar-barra"><div id="f-resumen" aria-live="polite">Sin cambios todavía.</div>
        <div class="guardar-fila"><input id="f-motivo" placeholder="Motivo (opcional), ej. subvira en C12" aria-label="Motivo (opcional)">
          <button type="submit">Guardar</button></div></div>`;
    resumir();
    const ab = abrir && f.querySelector(`.fc[data-k="${abrir}"]`);
    if (ab) setTimeout(() => { ab.scrollIntoView({ block: "center" }); ab.querySelector("input,textarea,button")?.focus({ preventScroll: true }); }, 50);
  };
  const leer = () => {
    const n = { ...inicio };
    f.querySelectorAll("[data-f]").forEach((x) => {
      const k = x.dataset.f, t = TIPO_FICHA[k], s = x.value.trim();
      n[k] = s === "" ? null : t === "mm" || t === "cm" || t === "num" ? decimal(s.replace("−", "-")) : s;
      if ((t === "mm" || t === "cm" || t === "num") && s !== "" && n[k] === null) n[k] = inicio[k] ?? null;   // texto que no es número: no cambia
    });
    Object.assign(n, elegidos);
    return n;
  };
  function resumir() {
    const n = leer(), ks = diferencias(ficha, n);
    for (const [k, , t] of CAMPOS_FICHA) {
      const d = f.querySelector(`.fc[data-k="${k}"]`), cam = cambio(k, t, n);
      if (!d) continue;
      d.classList.toggle("cambiado", cam);
      d.querySelector(".fc-v").innerHTML = `<b>${esc(valorFila(k, t, n))}</b>${cam ? `<small>antes ${esc(valorFila(k, t, ficha))}</small>` : ""}`;
    }
    document.getElementById("f-resumen").innerHTML = ks.length
      ? `<b>Cambias ${ks.length === 1 ? "1 cosa" : ks.length + " cosas"}:</b> ${esc(textoCambios(ficha, Object.fromEntries(ks.map((k) => [k, n[k]]))))}` : "Sin cambios todavía.";
  }
  f.addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]");
    if (b) {
      const k = b.closest("[data-seg]").dataset.seg, v = TIPO_FICHA[k] === "pos5" ? +b.dataset.v : b.dataset.v;
      elegidos[k] = igual(leer()[k], v) && !OPC_FICHA[k]?.fija ? null : v;   // tocar de nuevo la posición la borra
      b.parentElement.querySelectorAll("[data-v]").forEach((x) => x.setAttribute("aria-pressed", String(igual(elegidos[k], TIPO_FICHA[k] === "pos5" ? +x.dataset.v : x.dataset.v))));
      b.parentElement.parentElement.querySelectorAll("[data-viejo]").forEach((x) => x.remove());
      resumir();
    }
    const bb = e.target.closest("[data-bv],[data-quitar-barra],[data-agregar-barra],[data-sin-barras]");
    if (bb) {
      const caja = bb.closest("[data-barras]"), k = caja.dataset.barras;
      const bs = Array.isArray(leer()[k]) ? [...leer()[k]] : [];
      if (bb.dataset.bv) { const i = +bb.dataset.barra; bs[i] = bs[i] === bb.dataset.bv ? null : bb.dataset.bv; }
      else if (bb.dataset.quitarBarra !== undefined) bs.splice(+bb.dataset.quitarBarra, 1);
      else if (bb.hasAttribute("data-agregar-barra")) bs.push(null);
      else bs.length = 0;
      elegidos[k] = bs;
      caja.innerHTML = barrasHtml(bs);
      resumir();
    }
    const s = e.target.closest("[data-paso]");
    if (s) {
      const inp = f.querySelector(`[data-f="${s.dataset.paso}"]`);
      if (inp.value.trim() === "" && TIPO_FICHA[s.dataset.paso] === "cm") { inp.focus(); return; }   // la trocha trasera vacía se escribe primero
      const actual = decimal(inp.value.replace("−", "-")) ?? 0;
      let nuevo = Math.round((actual + +s.dataset.d) * 100) / 100;
      if (s.dataset.paso === "vueltas_aire") nuevo = Math.max(0, nuevo);
      inp.value = TIPO_FICHA[s.dataset.paso] === "cm" ? coma(nuevo.toFixed(1)).replace("−", "-") : coma(nuevo).replace("−", "-");
      resumir();
    }
  });
  f.addEventListener("input", (e) => {
    if (e.target.dataset.f === "chasis") {   // las posiciones de la altura delantera dependen del chasis
      const n = leer();
      f.querySelectorAll("[data-lista]").forEach((d) => {
        const k = d.dataset.lista, o = OPC_FICHA[k];
        if (typeof o.opciones === "function") d.innerHTML = botonesLista(k, n[k], o.opciones(n), o);
      });
    }
    resumir();
  });
  const partir = document.getElementById("f-partir");
  if (partir) partir.onchange = () => {
    const o = origenes.find((x) => x.id === partir.value);
    inicio = { ...ficha, ...(o ? o.valores : {}) };
    armar();
    const n = diferencias(ficha, inicio).length;
    document.getElementById("f-partir-txt").textContent = !o ? "" : n
      ? `Se cargó “${o.txt}”: cambia ${n === 1 ? "1 cosa" : n + " cosas"} respecto del setup puesto (marcadas en amarillo). Ajusta lo que quieras y toca Guardar.`
      : `“${o.txt}” es igual al setup puesto.`;
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    const n = leer(), ks = diferencias(ficha, n);
    if (!ks.length) { aviso("No cambiaste nada"); return; }
    const o = partir && origenes.find((x) => x.id === partir.value);
    encolarSetup("setup_cambios", {
      id: crypto.randomUUID(), piloto_id: p.id, origen: o && o.id.startsWith("g") ? "guardado" : "ficha", detalle: o ? o.txt : null,
      motivo: document.getElementById("f-motivo").value.trim() || null,
      valores: Object.fromEntries(ks.map((k) => [k, n[k] ?? null])), antes: Object.fromEntries(ks.map((k) => [k, ficha[k] ?? null])),
      por_nombre: primerNombre(), en: ahora(),
    });
    aviso("Setup guardado");
    location.hash = base;
  };
  armar(ctx.abrir);
}

// La ficha en pocas líneas: solo lo anotado, en el orden de la ficha.
function fichaCompacta(f) {
  return `<div class="campos-ver">${CAMPOS_FICHA.filter(([k, , t]) => k !== "notas" && (t === "ruedas" ? RUEDAS.some(([c]) => f[c] != null) : f[k] != null && f[k] !== ""))
    .map(([k, l, t]) => `<div class="campo-ver"><span>${esc(l)}</span><b>${t === "ruedas" ? RUEDAS.map(([c, ab]) => `${ab} ${esc(mostrarCampo(c, f[c]))}`).join(" · ") : esc(mostrarCampo(k, f[k]))}</b></div>`).join("")}</div>`;
}
const lugarTanda = (t) => [t.circuito, t.trazado].filter(Boolean).join(" ");
// Pestaña "Por fecha": cada día con telemetría, dónde fue y con qué setup salió (según lo anotado en la app a esa hora).
function fichaFechas(p, ficha, cambios, tandas, cabeza, quien) {
  const base = `#/setup/${p.id}`;
  if (tandas === null) { pintar(`${cabeza}${error("Sin señal. Esta pestaña necesita conexión la primera vez.")}`); return; }
  const dias = new Map();
  for (const t of tandas) { if (!dias.has(t.fecha)) dias.set(t.fecha, []); dias.get(t.fecha).push(t); }
  const bloques = [...dias.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([fecha, ts]) => {
    ts = ts.map((t) => ({ ...t, en: instanteTanda(t.fecha, t.hora_inicio) })).sort((a, b) => a.en - b.en);
    const ini = ts[0].en, fin = ts[ts.length - 1].en;
    const f0 = fichaEn(p, cambios, ini);
    const mejor = ts.filter((t) => t.mejor_vuelta_s != null).sort((a, b) => a.mejor_vuelta_s - b.mejor_vuelta_s)[0];
    const lugares = [...new Set(ts.map(lugarTanda))].join(" · ");
    // Línea de tiempo: las tandas y los cambios anotados entre la primera y la última.
    const hechos = [...ts.map((t) => ({ en: t.en, orden: 1, html: `<li><a href="#/tanda/${esc(t.id)}"><b>${esc(horaCorta(t.en.toISOString()))}</b> · ${esc(t.archivo)}${t.mejor_vuelta_s != null ? ` · ${esc(tiempo(+t.mejor_vuelta_s))}${t.mejor_vuelta_n ? ` (V${esc(t.mejor_vuelta_n)})` : ""}` : ""}</a>${t === mejor && ts.length > 1 ? ' <span class="chip ok">mejor del día</span>' : ""}</li>` })),
      ...cambios.filter((c) => new Date(c.en) > ini && new Date(c.en) <= fin).map((c) => ({ en: new Date(c.en), orden: 0,
        html: `<li class="cam"><b>${esc(horaCorta(c.en))}</b> · ${quien(c)} cambió: ${esc(textoCambios(c.antes, c.valores))}</li>` }))].sort((a, b) => a.en - b.en || a.orden - b.orden);
    const ks = diferencias(ficha, f0).filter((k) => f0[k] != null && f0[k] !== "");   // solo lo que estaba anotado ese día
    return `<div class="tarjeta dia" data-dia="${esc(fecha)}"><div class="entre"><h3>${esc(fechaLarga(fecha))}</h3><span class="chip">${esc(lugares || "—")}</span></div>
      <p class="mute" style="margin:4px 0 0">${ts.length} ${ts.length === 1 ? "tanda" : "tandas"}${mejor ? ` · mejor ${esc(tiempo(+mejor.mejor_vuelta_s))}` : ""}</p>
      <ul class="dia-t">${hechos.map((h) => h.html).join("")}</ul>
      <details><summary>Setup con que salió a las ${esc(horaCorta(ini.toISOString()))}</summary>${fichaCompacta(f0)}
        <p class="dif">${ks.length ? `<strong>Respecto del actual:</strong> ${esc(ks.map((k) => `${ETIQ_FICHA[k]} ${mostrarCampo(k, f0[k])} (ahora ${mostrarCampo(k, ficha[k])})`).join(" · "))}` : "Lo anotado ese día es igual al setup actual."}</p></details>
      ${puedeEditar() ? `<p class="fila" style="margin:8px 0 0"><button type="button" class="sec" data-guardar-dia="${esc(fecha)}">Guardar este setup con un nombre</button></p>` : ""}</div>`;
  });
  pintar(`${cabeza}
    <p class="mute">Cada día con telemetría subida: dónde corrió, sus tandas y el setup con que salió, según lo anotado en la app a esa hora. Los cambios del día aparecen entre las tandas.</p>
    <div id="dias">${bloques.join("") || `<p class="mute">Todavía no hay tandas de ${esc(p.nombre_corto)}. Cuando se sube su telemetría, cada día aparece aquí con el setup que tenía.</p>`}</div>`);
  document.getElementById("dias").onclick = (e) => {
    const b = e.target.closest("[data-guardar-dia]");
    if (!b) return;
    const fecha = b.dataset.guardarDia, ts = dias.get(fecha).map((t) => ({ ...t, en: instanteTanda(t.fecha, t.hora_inicio) })).sort((a, c) => a.en - c.en);
    const lugar = lugarTanda(ts[0]);
    const [y, m, d] = fecha.split("-").map(Number);
    formGuardar(b.parentElement, p, fichaEn(p, cambios, ts[0].en), {
      nombre: [lugar, new Date(y, m - 1, d).toLocaleDateString("es-CL", { day: "numeric", month: "short" })].filter(Boolean).join(" · "), fecha, trazado: lugar,
    }, [...new Set(tandas.map(lugarTanda).filter(Boolean))], () => vistaFicha(p.id, "fechas"), () => vistaFicha(p.id, "guardados"));
  };
}

// Formulario para guardar un setup con nombre, fecha en que se usó y trazado.
function formGuardar(donde, p, valores, pre, lugares, alCancelar, alGuardar) {
  donde.innerHTML = `<form id="f-guardar" class="tarjeta suave"><h3>Guardar el setup</h3>
    <label for="g-nombre">Nombre</label><input id="g-nombre" required maxlength="80" placeholder="ej. KLP T-4" value="${esc(pre.nombre || "")}">
    <div class="campos" style="margin-top:10px"><div class="campo"><label for="g-fecha">Fecha en que se usó</label><input id="g-fecha" type="date" value="${esc(pre.fecha || hoyIso())}"></div>
      <div class="campo"><label for="g-trazado">Circuito y trazado</label><input id="g-trazado" list="g-lugares" maxlength="60" placeholder="ej. KLP T-4" value="${esc(pre.trazado || "")}">
        <datalist id="g-lugares">${lugares.map((l) => `<option value="${esc(l)}">`).join("")}</datalist></div></div>
    <label for="g-nota" style="margin-top:10px">Nota <span class="mute">(opcional)</span></label><textarea id="g-nota" rows="2" placeholder="Qué se probó y cómo resultó"></textarea>
    <p class="fila" style="margin-top:12px"><button type="submit">Guardar</button><button class="sec" type="button" id="g-cancelar">Cancelar</button></p></form>`;
  document.getElementById("g-nombre").focus();
  document.getElementById("g-cancelar").onclick = alCancelar;
  document.getElementById("f-guardar").onsubmit = (e) => {
    e.preventDefault();
    const nombre = document.getElementById("g-nombre").value.trim();
    if (!nombre) return;
    encolarSetup("setups_guardados", { id: crypto.randomUUID(), piloto_id: p.id, nombre, nota: document.getElementById("g-nota").value.trim() || null,
      fecha: document.getElementById("g-fecha").value || null, trazado: document.getElementById("g-trazado").value.trim() || null,
      valores: Object.fromEntries(CLAVES_FICHA.map((k) => [k, valores[k] ?? null])), por_nombre: primerNombre(), creado_en: ahora() });
    aviso("Setup guardado como “" + nombre + "”");
    alGuardar();
  };
}

// Lo que un setup guardado tiene anotado y es distinto de la ficha (lo que no tiene anotado no se toca).
const difGuardado = (ficha, valores) => diferencias(ficha, valores).filter((k) => valores[k] != null && valores[k] !== "");
// Pestaña de setups guardados: el nombre lo ponen ellos (ej. "KLP T-4").
function fichaGuardados(p, ficha, guardados, cabeza, quien, tandas) {
  const base = `#/setup/${p.id}`;
  pintar(`${cabeza}
    <p class="mute">Fotos del setup completo con un nombre, la fecha en que se usó y el trazado: la base de la temporada, el de un trazado, una prueba. “Usar este setup” lo carga en la ficha y queda en el historial.</p>
    ${puedeEditar() ? '<div id="g-form"><button class="sec" type="button" id="g-abrir">+ Guardar el setup actual con un nombre</button></div>' : avisoSoloVer("los setups guardados")}
    <div id="g-lista">${guardados.map((g) => {
      const ks = difGuardado(ficha, g.valores);
      const dif = ks.map((k) => `${ETIQ_FICHA[k]} ${mostrarCampo(k, g.valores[k])} (ahora ${mostrarCampo(k, ficha[k])})`).join(" · ");
      const puedeBorrar = puedeEditar() && (estado.miembro.rol === "admin" || (g.por && g.por === estado.sesion?.user?.email?.toLowerCase()) || g.sinSubir);
      const uso = [g.fecha ? "Usado el " + fechaLarga(g.fecha) : null, g.trazado].filter(Boolean).join(" · ");
      return `<div class="tarjeta guar"><div class="entre"><h3>${esc(g.nombre)}</h3><small class="mute">Guardado ${esc(cuandoCorto(g.creado_en))} · ${quien(g)}${g.sinSubir ? ' <span class="chip mal">sin subir</span>' : ""}</small></div>
        ${uso ? `<p class="uso">${esc(uso)}</p>` : ""}
        ${g.nota ? `<p>${esc(g.nota)}</p>` : ""}
        <p class="dif">${ks.length ? `<strong>Respecto del actual:</strong> ${esc(dif)}` : "Igual al setup actual."}</p>
        <p class="fila">${ks.length && puedeEditar() ? `<button type="button" data-usar="${esc(g.id)}">Usar este setup</button>` : ""}
          ${puedeBorrar && !g.sinSubir ? `<button class="link" type="button" data-borrar="${esc(g.id)}">Borrar</button>` : ""}</p></div>`;
    }).join("") || '<p class="mute">Todavía no hay setups guardados.</p>'}</div>`);
  if (document.getElementById("g-abrir")) document.getElementById("g-abrir").onclick = () => {
    const ult = tandas[0];   // la tanda más reciente del piloto sugiere el trazado
    formGuardar(document.getElementById("g-form"), p, ficha, { trazado: ult ? lugarTanda(ult) : "" }, [...new Set(tandas.map(lugarTanda).filter(Boolean))],
      () => fichaGuardados(p, ficha, guardados, cabeza, quien, tandas), () => vistaFicha(p.id, "guardados"));
  };
  document.getElementById("g-lista").onclick = async (e) => {
    const u = e.target.closest("[data-usar]"), b = e.target.closest("[data-borrar]");
    if (u) {
      if (u.dataset.ok !== "1") { u.dataset.ok = "1"; u.textContent = "Toca de nuevo para cargarlo en la ficha"; return; }
      const g = guardados.find((x) => x.id === u.dataset.usar);
      const ks = difGuardado(ficha, g.valores);
      encolarSetup("setup_cambios", { id: crypto.randomUUID(), piloto_id: p.id, origen: "guardado", detalle: g.nombre,
        valores: Object.fromEntries(ks.map((k) => [k, g.valores[k] ?? null])), antes: Object.fromEntries(ks.map((k) => [k, ficha[k] ?? null])),
        por_nombre: primerNombre(), en: ahora() });
      aviso("Se cargó “" + g.nombre + "” en la ficha");
      location.hash = base;
    }
    if (b) {
      if (b.dataset.ok !== "1") { b.dataset.ok = "1"; b.textContent = "Toca de nuevo para borrar"; return; }
      const { error: er } = await sb.from("setups_guardados").delete().eq("id", b.dataset.borrar);
      if (er) { aviso(esRed(er) ? "Sin señal: bórralo cuando vuelva la señal" : er.message); return; }
      LS.set("setupGuardados", (LS.get("setupGuardados", []) || []).filter((x) => x.id !== b.dataset.borrar));
      vistaFicha(p.id, "guardados");
    }
  };
}

// Del setup de la ficha al formulario de una tanda, y de vuelta.
const carburacionDe = (f) => [f.chicler, f.pin_aguja ? "pin " + f.pin_aguja : null, f.vueltas_aire != null && f.vueltas_aire !== "" ? "aire " + coma(f.vueltas_aire) : null]
  .filter((x) => x !== null && x !== undefined && x !== "").join(" / ");
function setupTandaDesdeFicha(f) {
  const s = { goma_tipo: f.goma_tipo ?? null, goma_vueltas: f.goma_vueltas ?? null, relacion: f.relacion ?? null, carburacion: carburacionDe(f) || null };
  for (const [c] of RUEDAS) s[c] = f[c] ?? null;
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v === null ? "" : typeof v === "number" ? coma(v).replace("−", "-") : String(v)]));
}
// Lo que se anotó en la tanda, pasado a campos de la ficha (sin lo vacío ni lo "No registrado hoy").
function fichaDesdeTanda(fila) {
  const nr = new Set(fila.no_registrado || []), r = {};
  if (!nr.has("goma_tipo") && fila.goma_tipo) r.goma_tipo = fila.goma_tipo;
  if (!nr.has("goma_vueltas") && fila.goma_vueltas !== null && fila.goma_vueltas !== undefined) r.goma_vueltas = fila.goma_vueltas;
  if (!nr.has("relacion") && fila.relacion) r.relacion = fila.relacion;
  if (!nr.has("carburacion") && fila.carburacion) {
    // "125 / pin 3 / aire 1,5" (el aire es opcional); si se escribió distinto, no se pasa a la ficha.
    const partes = String(fila.carburacion).split("/").map((x) => x.trim()).filter(Boolean);
    const pin = partes.find((x) => /^pin\s*\S/i.test(x)), aire = partes.find((x) => /^aire\s*\S/i.test(x));
    if (partes.length && !/^(pin|aire)\b/i.test(partes[0]) && pin) {
      r.chicler = partes[0]; r.pin_aguja = pin.replace(/^pin\s*/i, "");
      const v = aire ? decimal(aire.replace(/^aire\s*/i, "")) : null;
      if (v !== null) r.vueltas_aire = v;
    }
  }
  if (!nr.has("presion_frio")) for (const [c] of RUEDAS) if (fila[c] !== null && fila[c] !== undefined) r[c] = fila[c];
  return r;
}

// ── Pantalla: Inicio ─────────────────────────────────────────────────
// Fotos: catálogo en galeria.js (lo arma app/sincronizar_galeria.py). Cada foto en img/galeria/<clave>.jpg y una chica <clave>-m.jpg.
const FOTOS = GALERIA.capitulos.flatMap((c) => c.fotos.map(([k, t, w, h]) => ({ k, t, w, h, cap: c.titulo + (c.lugar ? " · " + c.lugar : "") })));
const FOTO = Object.fromEntries(FOTOS.map((f) => [f.k, f]));
const imgFoto = (k, chica) => `img/galeria/${k}${chica ? "-m" : ""}.jpg`;
// Foto que se adapta: la chica en el teléfono y la grande en el computador.
const fotoResp = (k, lazy) => `<picture><source media="(max-width:700px)" srcset="${imgFoto(k, true)}"><img src="${imgFoto(k)}" alt="${esc(FOTO[k].t)}" width="${FOTO[k].w}" height="${FOTO[k].h}"${lazy ? ' loading="lazy"' : ""}></picture>`;
const HITOS = [
  ["1975", "Subcampeón sudamericano Junior, en Las Vizcachas"],
  ["1983", "Podio sudamericano en Internacional 100 cc, en Neuquén, Argentina"],
  ["1989–91", "Corre en la Fórmula Tres chilena"],
  ["1994", "Vuelve al karting y funda HESS como preparador"],
  ["2027", "Grand Final en casa, en Las Perdices"],
];
// Campeonatos de pilotos HESS, según Enzo Sotomayor y Francisco (14 Dic 2026). Del más nuevo al más antiguo.
// [año, [[piloto, categoría, distinción (opcional)], ...]]. Sin distinción = campeonato nacional de Chile (Rotax o IAME).
// Hay más títulos anteriores a 2012 que el equipo todavía está confirmando.
const PALMARES = [
  ["2024", [["Eduardo Ávila", "DD2 Master", "Sudamericano"], ["Fernando Guzzi", "DD2 Super Master", "Sudamericano"], ["Rafael Ovando", "Master Max", "Sudamericano"]]],
  ["2021", [["Rodrigo Eckholt", "DD2 Master"]]],
  ["2020", [["Rodrigo Eckholt", "DD2 Master"]]],
  ["2018", [["Eduardo Ávila", "DD2 Senior"]]],
  ["2017", [["Pablo Larroquette", "DD2 Senior"]]],
  ["2016", [["Pablo Larroquette", "DD2 Senior"]]],
  ["2015", [["Christian Cornejo", "ROK Master", "Mundial"], ["Lucas Bacigalupo", "DD2 Senior"]]],
  ["2014", [["Lorenzo Mauriziano", "Junior Max"], ["Lucas Bacigalupo", "IAME Senior"], ["Christian Cornejo", "IAME Master"]]],
  ["2013", [["Aldo Salas", "DD2 Master"], ["Lucas Bacigalupo", "Senior Max"], ["Diego Rojo", "DD2 Senior"]]],
  ["2012", [["Lucas Bacigalupo", "Junior Max"], ["Diego Rojo", "DD2 Senior"], ["Aldo Salas", "DD2 Master"]]],
  ["2006", [["Diego Rojo", "Senior Max"]]],
];
// Cada título Rotax (nacional o sudamericano) da un pasaje a la Grand Final (Francisco, 14 Dic 2026).
// La Grand Final de 2020 se canceló por la pandemia (Rotax, 13 ene 2021).
const ROTAX = new Set(["Junior Max", "Senior Max", "DD2 Senior", "DD2 Master", "DD2 Super Master", "Master Max"]);
const GF_CANCELADA = new Set(["2020"]);
// Grand Finals de HESS sin título (cupo de subcampeón o acompañando al piloto), según Francisco y Enzo (14 Dic 2026).
const GF_EXTRA = [["2019", "Rodrigo Eckholt", "DD2 Master"], ["2022", "Max Jaeger", "DD2 Senior"], ["2026", "Rodrigo Eckholt", "DD2 Master"]];
function htmlPalmares() {
  const todos = PALMARES.flatMap(([a, ts]) => ts.map(([pi, cat, d]) => [pi, cat, d || null, a]));   // [piloto, categoría, distinción, año]
  const cuenta = (d) => todos.filter((t) => t[2] === d).length;
  const nacionales = todos.filter((t) => !t[2]).length;
  const grandFinal = todos.filter((t) => ROTAX.has(t[1]) && !GF_CANCELADA.has(t[3])).length + GF_EXTRA.length;
  const partes = GF_EXTRA.map(([a, pi, cat]) => `en ${a} con ${esc(pi)} (${esc(cat)})`);
  const extra = partes.length > 1 ? partes.slice(0, -1).join(", ") + " y " + partes[partes.length - 1] : partes.join("");
  const primero = PALMARES[PALMARES.length - 1][0];
  const dato = (n, t, c = "") => `<div${c ? ` class="${c}"` : ""}><b>${n}</b><span>${t}</span></div>`;
  const etiquetas = (d) => {
    const ts = [];
    if (d) ts.push(`<span class="pal-tag">${d === "Mundial" ? "Campeón del mundo" : "Campeón sudamericano"}</span>`);
    return ts.length ? `<span class="pal-tags">${ts.join("")}</span>` : "";
  };
  return `<section class="palmares" aria-labelledby="pal-t"><div class="in2">
    <div class="pal-cab"><h2 id="pal-t">Campeones con HESS</h2>
      <p>Los títulos de los pilotos del equipo desde ${primero}: campeonatos nacionales de Chile en Rotax e IAME, sudamericanos y un mundial. Cada título Rotax le dio a su campeón un pasaje a la Grand Final.</p></div>
    <div class="pal-datos">${dato(nacionales, "campeonatos nacionales")}${dato(cuenta("Sudamericano"), "títulos sudamericanos")}${dato(cuenta("Mundial"), "título mundial")}${dato(new Set(todos.map((t) => t[0])).size, "pilotos campeones")}${dato(grandFinal, "participaciones en la Grand Final", "gf")}</div>
    ${GF_EXTRA.length ? `<p class="pal-nota">Además de los campeones, HESS fue a la Grand Final ${extra}.</p>` : ""}
    <ol class="pal-lista">${PALMARES.map(([a, ts]) => `<li><b class="pal-ano">${a}</b><ul>${ts.map(([pi, cat, d]) =>
      `<li><span class="pal-pil">${esc(pi)}</span><span class="pal-cat">${esc(cat)}</span>${etiquetas(d)}</li>`).join("")}</ul></li>`).join("")}</ol>
  </div></section>`;
}
const ICONOS = {
  checklist: '<rect x="7" y="5" width="18" height="23" rx="2"/><path d="M12 5v3h8V5M11 15l3 3 6-6M11 23h10"/>',
  setup: '<path d="M20 6a6 6 0 0 0-5.6 8.1L6 22.5 9.5 26l8.4-8.4A6 6 0 0 0 26 12l-3.5 3.5-3.6-.9-.9-3.6L21.5 7.5A6 6 0 0 0 20 6z"/>',
  subir: '<path d="M16 21V6M10 12l6-6 6 6M6 20v5a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-5"/>',
  tandas: '<circle cx="16" cy="18" r="10"/><path d="M16 18l4-5M13 4h6M16 4v4M25 9l2-2"/>',
};
function cuentaGrandFinal() {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dias = Math.round((new Date(2027, 10, 27) - hoy) / 864e5);
  if (dias > 1) return `<b>${dias}</b> días para la Rotax Grand Final en Las Perdices`;
  if (dias === 1) return "<b>Mañana</b> parte la Rotax Grand Final en Las Perdices";
  if (dias > -8) return "<b>Semana de la Grand Final</b> en Las Perdices";
  return "";
}
// Portada: van pasando todas las fotos horizontales de la galería (parte con la portada elegida; el resto al azar).
const fotoChica = () => matchMedia("(max-width:700px)").matches;
const FOTOS_PORTADA = () => FOTOS.filter((f) => f.k !== GALERIA.portada && f.w >= f.h * 1.2).map((f) => f.k);
function carruselPortada(hero) {
  const resto = FOTOS_PORTADA();
  for (let j = resto.length - 1; j > 0; j--) { const r = Math.floor(Math.random() * (j + 1)); [resto[j], resto[r]] = [resto[r], resto[j]]; }
  const fotos = [GALERIA.portada, ...resto];
  let [visible, oculta] = hero.querySelectorAll(".hero-fotos img");
  const ley = hero.querySelector(".hero-ley"), boton = hero.querySelector(".hero-pausa");
  let i = 0, ocupado = false;
  let pausa = matchMedia("(prefers-reduced-motion: reduce)").matches;   // a quien pidió menos movimiento, no le pasan solas
  const pintarBoton = () => { boton.textContent = pausa ? "▶" : "❚❚"; boton.setAttribute("aria-label", pausa ? "Pasar las fotos" : "Pausar las fotos"); };
  boton.onclick = () => { pausa = !pausa; pintarBoton(); };
  pintarBoton();
  const timer = setInterval(async () => {
    if (!document.body.contains(hero)) { clearInterval(timer); return; }
    if (pausa || ocupado || document.hidden) return;
    ocupado = true;
    try {
      for (let intento = 0; intento < 3; intento++) {
        i = (i + 1) % fotos.length;
        const k = fotos[i], pre = new Image();
        pre.src = imgFoto(k, fotoChica());
        try { await pre.decode(); } catch { continue; }   // si una no carga, sigue con la próxima
        if (pausa || !document.body.contains(hero)) return;
        oculta.src = pre.src; oculta.alt = FOTO[k].t; oculta.removeAttribute("aria-hidden");
        visible.alt = ""; visible.setAttribute("aria-hidden", "true");
        oculta.classList.add("ver"); visible.classList.remove("ver");
        [visible, oculta] = [oculta, visible];
        ley.textContent = FOTO[k].t;
        return;
      }
    } finally { ocupado = false; }
  }, 5000);
}
// equipo = true con sesión de un miembro; si no, el Inicio abierto para cualquiera (sin saludo ni herramientas).
function vistaInicio(equipo = true) {
  const cuenta = cuentaGrandFinal();
  const acceso = (href, ico, t, sub, prin) => `<a class="acc${prin ? " prin" : ""}" href="${href}"><svg viewBox="0 0 32 32" aria-hidden="true">${ICONOS[ico]}</svg><div><b>${t}</b><span>${sub}</span></div></a>`;
  pintar(`<div class="inicio">
    <section class="hero">
      <div class="hero-fotos"><img class="ver" src="${imgFoto(GALERIA.portada, fotoChica())}" alt="${esc(FOTO[GALERIA.portada].t)}" fetchpriority="high"><img alt="" aria-hidden="true"></div>
      <div class="hero-pie"><span class="hero-ley">${esc(FOTO[GALERIA.portada].t)}</span><button type="button" class="hero-pausa"></button></div>
      <div class="txt"><img class="placa" src="img/logo-placa.png" alt="Logo HESS Racing">
        <h1>HESS Racing</h1>
        ${cuenta ? `<p class="cuenta">${cuenta}</p>` : ""}</div></section>
    ${equipo ? `<div class="hola"><h2>Hola, ${esc(primerNombre())}</h2><p><span data-subida>${textoSubida()}</span> <span id="hoy-check" class="mute"></span></p></div>
    <div class="accesos" role="navigation" aria-label="Accesos">
      ${acceso("#/checklist", "checklist", "Checklist", "Antes de salir a pista", true)}
      ${acceso("#/setup", "setup", "Setup", "La ficha de cada piloto")}
      ${acceso("#/subir", "subir", "Subir telemetría", "Desde el computador")}
      ${acceso("#/tandas", "tandas", "Tandas", "Tiempos y análisis")}
    </div>` : ""}
    <section class="legado"><div class="in2">
      <div class="collage">${GALERIA.historia.slice(0, 2).map((k, i) => `<button type="button" class="${"ab"[i]}" data-h="${i}"><img src="${imgFoto(k, true)}" alt="${esc(FOTO[k].t)}" loading="lazy"></button>`).join("")}</div>
      <div><h2>Desde 1994</h2>
        <p>Héctor Sotomayor (1961–2016) fue piloto antes que preparador: siete veces campeón nacional de karting y dos veces en el podio de un sudamericano, en Las Vizcachas en 1975 y en Neuquén en 1983. También corrió dos sudamericanos con Ayrton Senna y, entre 1989 y 1991, la Fórmula Tres chilena. En 1994 volvió al karting con su propio equipo: HESS. Hoy lo dirige Enzo, con Diego.</p>
        <ol class="hitos">${HITOS.map(([a, t]) => `<li><b>${a}</b><span>${t}</span></li>`).join("")}</ol></div>
    </div></section>
    ${htmlPalmares()}
    <section class="galeria" aria-labelledby="gal-t">
      <div class="cab"><h2 id="gal-t">Galería</h2><a class="mas" href="#/galeria">Ver las ${FOTOS.length} fotos ›</a></div>
      <div class="tira" tabindex="0" aria-label="Fotos destacadas del equipo">${GALERIA.tira.map((k, i) => `<figure><button type="button" data-i="${i}"><img src="${imgFoto(k, true)}" alt="${esc(FOTO[k].t)}" width="${FOTO[k].w}" height="${FOTO[k].h}" loading="lazy"></button><figcaption>${esc(FOTO[k].t)}</figcaption></figure>`).join("")}</div>
    </section>
    ${equipo ? "" : `<section class="del-equipo"><div><b>¿Eres del equipo HESS?</b><span>Entra para usar el checklist, el setup y la telemetría.</span></div><a class="boton" href="#/entrar">Entrar</a></section>`}
    <p class="creditos">${esc(GALERIA.creditos)} Los derechos son de sus autores.</p>
  </div>`, true);
  const tira = document.querySelector(".tira");
  const mover = (d) => tira.scrollBy({ left: d * tira.clientWidth * 0.8, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  tira.onkeydown = (e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); mover(e.key === "ArrowRight" ? 1 : -1); } };
  const destacadas = GALERIA.tira.map((k) => FOTO[k]);
  tira.onclick = (e) => { const b = e.target.closest("button[data-i]"); if (b) abrirVisor(destacadas, +b.dataset.i, b); };
  const historia = GALERIA.historia.map((k) => FOTO[k]);
  document.querySelector(".collage").onclick = (e) => { const b = e.target.closest("button[data-h]"); if (b) abrirVisor(historia, +b.dataset.h, b); };
  carruselPortada(document.querySelector(".hero"));
  if (equipo) checklistsDeHoy();
}
// ── Pantalla: Galería ────────────────────────────────────────────────
function vistaGaleria() {
  const caps = GALERIA.capitulos.filter((c) => c.fotos.length);
  pintar(`<div class="galeria-pag">
    <header class="gal-cab"><div class="in3"><p class="kick">#HSxSiempre</p><h1>Galería</h1><p>${FOTOS.length} fotos del equipo, de Héctor a la Grand Final.</p></div></header>
    <div class="chips" role="group" aria-label="Capítulos"><button type="button" aria-pressed="true" data-cap="">Todas</button>${caps.map((c) => `<button type="button" aria-pressed="false" data-cap="${c.id}">${esc(c.titulo)}</button>`).join("")}</div>
    <div class="gal-cuerpo">${caps.map((c) => `
      <section class="cap" data-id="${c.id}" aria-labelledby="cap-${c.id}">
        <div class="cap-cab"><h2 id="cap-${c.id}">${esc(c.titulo)}</h2><span>${c.lugar ? esc(c.lugar) + " · " : ""}${c.fotos.length} fotos</span></div>
        <div class="rejilla">${c.fotos.map(([k, t, w, h]) => `<button type="button" class="foto" style="--r:${(w / h).toFixed(3)}" data-k="${k}"><img src="${imgFoto(k, true)}" alt="${esc(t)}" width="${w}" height="${h}" loading="lazy"><span class="ley" aria-hidden="true">${esc(t)}</span></button>`).join("")}</div>
      </section>`).join("")}
    </div>
    <p class="creditos">${esc(GALERIA.creditos)} Los derechos son de sus autores.</p>
  </div>`, true);
  window.scrollTo(0, 0);   // se llega desde abajo del Inicio
  const chips = document.querySelectorAll(".chips button");
  chips.forEach((b) => (b.onclick = () => {
    chips.forEach((x) => x.setAttribute("aria-pressed", x === b));
    document.querySelectorAll(".cap").forEach((s) => (s.hidden = !!b.dataset.cap && s.dataset.id !== b.dataset.cap));
  }));
  document.querySelector(".gal-cuerpo").onclick = (e) => {
    const b = e.target.closest(".foto"); if (!b) return;
    const vis = [...document.querySelectorAll(".cap:not([hidden]) .foto")].map((x) => FOTO[x.dataset.k]);
    abrirVisor(vis, vis.findIndex((f) => f.k === b.dataset.k), b);
  };
}
// Visor a pantalla completa: flechas o deslizar para pasar de foto, Esc o × para cerrar.
let visor = null;
function abrirVisor(lista, pos, desde) {
  if (!visor) {
    document.body.insertAdjacentHTML("beforeend", `<div class="lb" id="visor" role="dialog" aria-modal="true" aria-label="Foto en grande" hidden>
      <div class="lb-top"><span class="lb-n"></span><button type="button" class="lb-x" aria-label="Cerrar">×</button></div>
      <figure class="lb-fig"><img alt=""></figure>
      <div class="lb-pie"><b></b><span></span><p class="pista">Desliza hacia el lado para ver la siguiente</p></div>
      <button type="button" class="lb-nav lb-ant" aria-label="Foto anterior">‹</button>
      <button type="button" class="lb-nav lb-sig" aria-label="Foto siguiente">›</button></div>`);
    visor = { el: document.getElementById("visor"), lista: [], pos: 0, desde: null, x0: null };
    const v = visor, el = v.el;
    const cerrar = () => { el.hidden = true; document.documentElement.style.overflow = ""; v.desde?.focus(); };
    const mover = (d) => { v.pos = (v.pos + d + v.lista.length) % v.lista.length; pintarVisor(); };
    v.cerrar = cerrar;
    el.querySelector(".lb-x").onclick = cerrar;
    el.querySelector(".lb-ant").onclick = () => mover(-1);
    el.querySelector(".lb-sig").onclick = () => mover(1);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") cerrar();
      else if (e.key === "ArrowRight") mover(1);
      else if (e.key === "ArrowLeft") mover(-1);
      else if (e.key === "Tab") {   // el foco no sale del visor
        const bs = [...el.querySelectorAll("button")].filter((x) => x.offsetParent);
        if (e.shiftKey && document.activeElement === bs[0]) { e.preventDefault(); bs.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === bs.at(-1)) { e.preventDefault(); bs[0].focus(); }
      }
    });
    el.addEventListener("pointerdown", (e) => { v.x0 = e.clientX; });
    el.addEventListener("pointerup", (e) => { if (v.x0 !== null && Math.abs(e.clientX - v.x0) > 50) mover(e.clientX < v.x0 ? 1 : -1); v.x0 = null; });
    el.querySelector(".lb-fig").addEventListener("click", (e) => { if (e.target.tagName !== "IMG") cerrar(); });
    window.addEventListener("hashchange", () => { if (!el.hidden) { el.hidden = true; document.documentElement.style.overflow = ""; } });
  }
  Object.assign(visor, { lista, pos: Math.max(0, pos), desde });
  pintarVisor();
  visor.el.hidden = false; document.documentElement.style.overflow = "hidden";
  visor.el.querySelector(".lb-x").focus();
}
function pintarVisor() {
  const { el, lista, pos } = visor, f = lista[pos];
  el.querySelector(".lb-n").textContent = `${pos + 1} / ${lista.length}`;
  const img = el.querySelector(".lb-fig img");
  img.src = imgFoto(f.k); img.alt = f.t; img.width = f.w; img.height = f.h;
  el.querySelector(".lb-pie b").textContent = f.t;
  el.querySelector(".lb-pie span").textContent = f.cap;
  for (const j of [pos - 1, pos + 1]) if (lista[j]) new Image().src = imgFoto(lista[j].k);
}

// Cuántos checklists hay hoy (los del servidor y los guardados en este teléfono).
async function checklistsDeHoy() {
  const hoy = hoyIso(), todos = new Map();
  for (const c of Object.values(locales())) if (c.fecha === hoy) todos.set(c.id, c);
  try {
    const { data, error: e } = await sb.from("checklists").select("id,fecha,cerrado_en").eq("fecha", hoy);
    if (!e) for (const c of data || []) if (!todos.has(c.id)) todos.set(c.id, c);
  } catch { /* sin señal: solo los del teléfono */ }
  const el = document.getElementById("hoy-check");
  if (!el || !todos.size) return;
  const abiertos = [...todos.values()].filter((c) => !c.cerrado_en).length, cerrados = todos.size - abiertos;
  el.textContent = "· Checklist de hoy: " + [abiertos ? `${abiertos} abierto${abiertos > 1 ? "s" : ""}` : null, cerrados ? `${cerrados} cerrado${cerrados > 1 ? "s" : ""}` : null].filter(Boolean).join(", ");
}

// ── Arranque y navegación ────────────────────────────────────────────
// Inicio y Galería los ve cualquiera; las herramientas piden entrar. Quien entra sigue a la pantalla que pidió.
const PUBLICAS = ["inicio", "galeria"];
function vistaPublica(r) {
  document.querySelector(".barra").hidden = false;
  document.getElementById("nav").hidden = true;
  document.getElementById("nav-visita").hidden = false;
  document.querySelectorAll("#nav-visita a").forEach((a) => (a.getAttribute("href") === "#/" + r.nombre ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (r.nombre === "galeria") vistaGaleria(); else vistaInicio(false);
}
async function render() {
  const r0 = ruta();
  if (!estado.sesion) return PUBLICAS.includes(r0.nombre) ? vistaPublica(r0) : vistaEntrar();
  if (r0.nombre === "entrar") { history.replaceState(null, "", location.pathname + "#/inicio"); }
  if (estado.miembro === undefined) {
    const correo = (estado.sesion.user.email || "").toLowerCase();
    const { data, error: e } = await sb.from("miembros").select("*").eq("email", correo).maybeSingle();
    const guardado = LS.get("miembro", null);
    if (e && esRed(e) && guardado?.email === correo) estado.miembro = guardado;   // sin señal: el último conocido
    else { estado.miembro = data || null; LS.set("miembro", data || null); }
  }
  const r = ruta();
  if (!estado.miembro) return PUBLICAS.includes(r.nombre) ? vistaPublica(r) : vistaNoAutorizado();
  document.getElementById("nav-visita").hidden = true;
  document.getElementById("nav").hidden = false;
  document.querySelector(".barra").hidden = false;
  document.getElementById("nav-equipo").hidden = estado.miembro.rol !== "admin";
  const seccion = { tanda: "tandas", check: "checklist", listas: "checklist" }[r.nombre] || r.nombre;
  document.querySelectorAll("nav a").forEach((a) => (a.getAttribute("href") === "#/" + seccion ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  try {
    if (r.nombre === "subir") await vistaSubir();
    else if (r.nombre === "tanda") await vistaTanda(r.partes[0]);
    else if (r.nombre === "versus") await vistaVersus(r.q);
    else if (r.nombre === "equipo") await vistaEquipo();
    else if (r.nombre === "cuenta") vistaClave(false);
    else if (r.nombre === "checklist") await vistaChecklist();
    else if (r.nombre === "check") await vistaCheck(r.partes[0]);
    else if (r.nombre === "listas") await vistaListas();
    else if (r.nombre === "setup") await (r.partes[0] ? vistaFicha(r.partes[0], r.partes[1], r.partes[2]) : vistaSetup());
    else if (r.nombre === "tandas") await vistaTandas();
    else if (r.nombre === "galeria") vistaGaleria();
    else await vistaInicio();
  } catch (e) {
    pintar(esRed(e) ? `${error("Sin señal. Esta pantalla necesita conexión.")}<p>El <a href="#/checklist">checklist</a> y el <a href="#/setup">setup</a> funcionan sin señal.</p>` : error(e));
  }
}

window.addEventListener("hashchange", render);
sb.auth.onAuthStateChange((evento, sesion) => {
  const antes = !!estado.sesion;
  estado.sesion = sesion;
  if (antes !== !!sesion) {
    estado.miembro = undefined; estado.pilotos = null;
    if (!sesion) history.replaceState(null, "", location.pathname + "#/inicio");  // el próximo que entre parte en el Inicio
    setTimeout(render, 0);
  }
});
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("sw.js").catch(() => {});
(async () => {
  const { data, error: e } = await sb.auth.getSession();
  // Sin señal y con la sesión vencida, se sigue con la guardada: el checklist se sube cuando vuelva la señal.
  estado.sesion = data.session || (esRed(e) || !navigator.onLine ? sesionGuardada() : null);
  if (/access_token=|error_code=|error=|code=/.test(location.hash + location.search)) history.replaceState(null, "", location.pathname + "#/inicio");
  render();
  programarSubida(2000);
})();
