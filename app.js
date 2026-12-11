// HESS Racing · app del equipo. Módulo 1: telemetría (subir, ver, comparar) y equipo.
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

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
const CAMPOS_SETUP = [
  ["goma_tipo", "Tipo de goma", "text", "MG amarilla"],
  ["goma_vueltas", "Vueltas que tenía la goma", "number", "0"],
  ["relacion", "Relación", "text", "35"],
  ["carburacion", "Carburación (chicler y pin)", "text", "ej. 125 / pin 3"],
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
    const campo = tipo === "ruedas"
      ? `<span class="lbl" id="${k}-${suf}">${label}</span><div class="ruedas" role="group" aria-labelledby="${k}-${suf}">${RUEDAS.map(([c, ab]) =>
          `<label><span>${ab}</span><input id="${c}-${suf}" data-k="${c}" type="text" inputmode="decimal" placeholder="${esc(ph)}" value="${esc(val[c] ?? "")}" ${dis} aria-label="Presión en frío ${ab}"></label>`).join("")}</div>`
      : `<label for="${k}-${suf}">${label}</label><input id="${k}-${suf}" data-k="${k}" type="${tipo}" ${tipo === "number" ? 'inputmode="numeric" min="0"' : ""} placeholder="${esc(ph)}" value="${esc(val[k] ?? "")}" ${dis}>`;
    return `<div class="campo">${campo}<label class="nr"><input type="checkbox" data-nr="${k}" ${nr.has(k) ? "checked" : ""}> No registrado hoy</label></div>`;
  }).join("");
}
// Pasa el formulario a columnas de la base.
function filaSetup(val, nr) {
  const fila = { no_registrado: [...nr] };
  for (const [k, , tipo] of CAMPOS_SETUP) for (const c of columnas(k)) {
    const v = nr.has(k) ? "" : String(val[c] ?? "").trim();
    fila[c] = v === "" ? null : tipo === "number" ? parseInt(v, 10) : tipo === "ruedas" ? decimal(v) : v;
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
function pintar(html) {
  $vista.innerHTML = html;
  $vista.focus({ preventScroll: true });
}
// Contraseña temporal: apellido sin tildes ni espacios, en minúsculas, más el número de kart (ej. rodriguez314).
function claveSugerida(apellido, numero) {
  const base = String(apellido || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const n = String(numero || "").replace(/\D/g, "");
  if (!base) return "";
  return base + (n || String(Math.floor(100 + Math.random() * 900)));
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
  return { nombre: nombre || "tandas", partes, q: new URLSearchParams(query || "") };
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
function grafico(div, { series, xmax, marcas = [], cero = false, unidad = "" }) {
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
    div.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(div.dataset.titulo || "Gráfico")}">${s}</svg>`;
  };
  const ro = new ResizeObserver(dibujar);
  ro.observe(div);
  div._ro = ro;
  dibujar();
}
const marcasCurvas = (curvas) => (curvas || []).map((c) => ({ x: c.apex_m, label: "C" + c.n }));

// ── Entrar ────────────────────────────────────────────────────────────
function vistaEntrar() {
  document.getElementById("nav").hidden = true;
  pintar(`<section class="entrar">
    <h1>Entrar</h1>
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
  </section>`);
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
      <label for="nueva">Contraseña nueva (mínimo 8 caracteres)</label>
      <input id="nueva" type="password" autocomplete="new-password" minlength="8" required>
      <label for="nueva2" style="margin-top:12px">Repítela</label>
      <input id="nueva2" type="password" autocomplete="new-password" minlength="8" required>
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
    else if (location.hash === "#/tandas") render();
    else location.hash = "#/tandas";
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

  const tarjeta = (it, i) => {
    const r = it.res;
    if (it.estado === "analizando") return `<div class="tarjeta"><h3>${esc(it.nombre)}</h3><p class="mute">Analizando…</p></div>`;
    if (it.estado === "error") return `<div class="tarjeta"><h3>${esc(it.nombre)}</h3>${error(it.error)}</div>`;
    if (it.estado === "subida") return `<div class="tarjeta suave"><h3>${esc(it.nombre)} <span class="chip ok">Guardada</span></h3><a href="#/tanda/${esc(it.id)}">Ver la tanda</a></div>`;
    const sugerido = ps.find((p) => p.nombre_logger && p.nombre_logger.toLowerCase() === String(r.meta.racer).toLowerCase());
    return `<div class="tarjeta" data-i="${i}">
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
      ${i > 0 ? `<p style="margin-top:10px"><button class="sec" type="button" data-copiar="${i}">Copiar setup de la tanda anterior</button></p>` : ""}
    </div>`;
  };
  const repintar = () => {
    $items.innerHTML = items.map(tarjeta).join("");
    document.getElementById("acciones").hidden = !items.some((it) => it.estado === "listo");
    items.forEach((it, i) => { if (it.estado === "listo" && !it.setup.piloto_id) { const s = document.getElementById("p-" + i); if (s) it.setup.piloto_id = s.value; } });
  };
  $items.oninput = $items.onchange = (e) => {
    const card = e.target.closest("[data-i]");
    if (!card) return;
    const it = items[+card.dataset.i];
    if (e.target.dataset.k) it.setup[e.target.dataset.k] = e.target.value;
    if (e.target.dataset.nr) {
      const k = e.target.dataset.nr;
      e.target.checked ? it.nr.add(k) : it.nr.delete(k);
      if (e.type === "change") repintar();
    }
  };
  $items.onclick = (e) => {
    const i = e.target.dataset.copiar;
    if (i === undefined) return;
    const prev = items[i - 1], it = items[i];
    for (const c of COLUMNAS_SETUP) it.setup[c] = prev.setup[c];
    it.nr = new Set(prev.nr);
    repintar();
  };

  async function agregar(files) {
    for (const f of files) {
      const it = { nombre: f.name, file: f, estado: "analizando", setup: {}, nr: new Set() };
      items.push(it);
      repintar();
      try {
        it.texto = await f.text();
        it.res = await motor("analizar", { texto: it.texto, nombre: f.name });
        const m = it.res.meta;
        const { data: dup } = await sb.from("tandas").select("id").eq("archivo", f.name).eq("fecha", m.fecha_iso || hoyIso()).eq("hora_inicio", m.hora || "").limit(1);
        it.dup = !!(dup && dup.length);
        it.estado = "listo";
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
      } catch (er) {
        it.estado = "error"; it.error = "No se pudo guardar: " + (er.message || er);
      }
      repintar();
    }
    $prog.textContent = "";
    e.target.disabled = false;
    aviso("Tandas guardadas");
  };
}

// ── Una tanda ─────────────────────────────────────────────────────────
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
  const { data: bits } = await sb.from("bitacoras").select("id,titulo,tipo,fecha,html_path").contains("tandas", [id]);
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
    ${bits && bits.length ? `<h2>Bitácoras</h2><div class="fila">${bits.map((b) => `<button class="sec" type="button" data-bit="${esc(b.html_path)}">${esc(b.titulo)}</button>`).join("")}</div><div id="bitacora"></div>` : ""}
    <h2>Setup de la tanda</h2>
    <form id="f-setup" class="tarjeta suave"><div class="campos">
      ${htmlSetup(t, new Set(t.no_registrado || []), "s")}
    </div>${t.presion_frio && RUEDAS.every(([c]) => t[c] === null) ? `<p class="mute">Antes se anotó una sola presión para todas las gomas: ${esc(t.presion_frio)}.</p>` : ""}<p style="margin-top:12px"><button type="submit">Guardar setup</button> ${pendientesSetup(t) ? `<span class="chip mal">Faltan ${pendientesSetup(t)}</span>` : '<span class="chip ok">Completo</span>'}</p></form>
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
function pintarVersus(r) {
  const A = r.a.etiqueta, B = r.b.etiqueta, res = r.resumen;
  const dif = r.dif_oficial_s;
  const gana = Math.abs(dif) < 0.0005 ? "Empate" : dif > 0 ? `${A} gana por ${num(Math.abs(dif), 3)} s` : `${B} gana por ${num(Math.abs(dif), 3)} s`;
  document.getElementById("res").innerHTML = `
    <h2>${esc(gana)}</h2>
    <div class="figs">
      <div class="fig"><div class="num">${esc(r.a.tiempo)}</div><span>${esc(A)} · V${esc(r.a.vuelta)}</span></div>
      <div class="fig"><div class="num">${esc(r.b.tiempo)}</div><span>${esc(B)} · V${esc(r.b.vuelta)}</span></div>
      <div class="fig"><div class="num">${esc((res["curvas_gana_" + A] || []).length)} / ${esc((res["curvas_gana_" + B] || []).length)}</div><span>curvas que gana cada uno</span></div>
    </div>
    <div class="leyenda"><span><i style="background:var(--a)"></i>${esc(A)}</span><span><i style="background:var(--b)"></i>${esc(B)}</span></div>
    <div class="grafico" id="g-v" data-titulo="Velocidad de las dos vueltas"></div>
    <p class="mute" style="margin-top:6px">Delta acumulado: sobre cero, ${esc(B)} va perdiendo; bajo cero, va ganando.</p>
    <div class="grafico bajo" id="g-d" data-titulo="Delta acumulado"></div>
    <h2>Curva por curva</h2>
    <p class="mute">Diferencia = ${esc(B)} − ${esc(A)}: positivo, gana ${esc(A)}. Bajo 20 ms es ruido. Las razones son interpretaciones a partir de velocidad y g; no hay datos de acelerador, freno ni volante.</p>
    <div class="scroll"><table><thead><tr><th>Curva</th><th class="n">${esc(A)}</th><th class="n">${esc(B)}</th><th class="n">Dif.</th><th>Gana</th><th class="n">Apex A / B</th><th>Por qué (interpretación)</th></tr></thead><tbody>
      ${r.tabla.map((f) => `<tr><td class="nw">${esc(f.curva)}</td><td class="n">${num(f["tramo_" + A], 3)}</td><td class="n">${num(f["tramo_" + B], 3)}</td>
        <td class="n">${f.dif_ms > 0 ? "+" : ""}${esc(f.dif_ms)} ms</td><td class="nw">${f.gana === "empate" ? '<span class="mute">empate</span>' : `<strong>${esc(f.gana)}</strong>`}</td>
        <td class="n">${f["apex_" + A] === undefined || f["apex_" + A] === null ? "" : num(f["apex_" + A], 1) + " / " + num(f["apex_" + B], 1)}</td><td>${esc(f.razon)}</td></tr>`).join("")}
    </tbody></table></div>`;
  const marcas = marcasCurvas(r.curvas_trazado);
  const xmax = Math.max(...r.traza_a.dn);
  grafico(document.getElementById("g-v"), { xmax, marcas, series: [
    { x: r.traza_a.dn, y: r.traza_a.speed, color: "var(--a)" }, { x: r.traza_b.dn, y: r.traza_b.speed, color: "var(--b)" }] });
  grafico(document.getElementById("g-d"), { xmax, marcas, cero: true, unidad: " s", series: [{ x: r.delta.dn, y: r.delta.s, color: "var(--b)" }] });
}

// ── Equipo (solo administradores) ─────────────────────────────────────
async function vistaEquipo() {
  if (estado.miembro.rol !== "admin") { pintar("<p>Solo para administradores.</p>"); return; }
  const [{ data: ms, error: e1 }, ps] = await Promise.all([sb.from("miembros").select("*").order("nombre"), pilotos()]);
  if (e1) { pintar(error(e1)); return; }
  pintar(`<h1>Equipo</h1>
    <h2>Quién puede entrar</h2>
    <div class="scroll"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Activo</th><th>Contraseña</th></tr></thead><tbody>
      ${ms.map((m) => `<tr><td>${esc(m.nombre)}</td><td>${esc(m.email)}</td><td>${esc(m.rol)}</td><td><input type="checkbox" data-email="${esc(m.email)}" ${m.activo ? "checked" : ""} ${m.email === estado.miembro.email ? "disabled" : ""} aria-label="Activo"></td>
        <td class="nw">${m.debe_cambiar_clave ? '<span class="chip">temporal</span> ' : ""}<button class="link" type="button" data-clave="${esc(m.email)}" data-nombre="${esc(m.nombre)}">Dar contraseña</button></td></tr>`).join("")}
    </tbody></table></div>
    <div id="clave-dada"></div>
    <form id="f-miembro" class="tarjeta suave" style="margin-top:12px"><h3>Agregar persona</h3><div class="campos">
      <div class="campo"><label for="m-nombre">Nombre</label><input id="m-nombre" required></div>
      <div class="campo"><label for="m-email">Correo</label><input id="m-email" type="email" required></div>
      <div class="campo"><label for="m-rol">Rol</label><select id="m-rol"><option value="mecanico">Mecánico (sube y ve)</option><option value="piloto">Piloto (sube y ve)</option><option value="admin">Administrador (además borra y publica)</option></select></div>
      <div class="campo"><label for="m-apellido">Apellido</label><input id="m-apellido" placeholder="Rodríguez"></div>
      <div class="campo"><label for="m-numero">N° de kart (pilotos)</label><input id="m-numero" inputmode="numeric" placeholder="314"></div>
      <div class="campo"><label for="m-clave">Contraseña temporal</label><input id="m-clave" required minlength="6" autocomplete="off"></div>
    </div><p style="margin-top:12px"><button type="submit">Agregar y dar acceso</button></p>
    <p class="mute">La contraseña temporal se arma con el apellido y el número de kart. Mándasela por WhatsApp: la app le pide cambiarla la primera vez que entra.</p></form>
    <h2>Pilotos</h2>
    <div class="scroll"><table><thead><tr><th>Nombre corto</th><th class="n">N°</th><th>Nombre</th><th>Categoría</th><th>Chasis</th><th>Nombre en el MyChron</th></tr></thead><tbody>
      ${ps.map((p) => `<tr><td>${esc(p.nombre_corto)}</td><td class="n">${esc(p.numero ?? "")}</td><td>${esc(p.nombre)}</td><td>${esc(p.categoria || "")}</td><td>${esc(p.chasis || "")}</td><td>${esc(p.nombre_logger || "")}</td></tr>`).join("")}
    </tbody></table></div>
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
  document.getElementById("m-apellido").oninput = sugerir;
  document.getElementById("m-numero").oninput = sugerir;
  $clave.oninput = () => ($clave.dataset.tocada = "1");
  const mostrarClave = (nombre, email, clave) => {
    document.getElementById("clave-dada").innerHTML = `<div class="tarjeta" style="margin-top:12px"><p><strong>${esc(nombre)}</strong> ya puede entrar.</p>
      <p>Correo: <strong>${esc(email)}</strong><br>Contraseña temporal: <strong class="num">${esc(clave)}</strong></p>
      <p class="mute">Mándasela por WhatsApp. La primera vez que entre, la app le pide elegir una propia.</p></div>`;
  };
  document.getElementById("f-miembro").onsubmit = async (e) => {
    e.preventDefault();
    const fila = { nombre: document.getElementById("m-nombre").value.trim(), email: document.getElementById("m-email").value.trim().toLowerCase(), rol: document.getElementById("m-rol").value };
    const clave = $clave.value.trim();
    if (clave.length < 6) { aviso("La contraseña temporal necesita al menos 6 caracteres"); return; }
    const { error: er } = await sb.from("miembros").insert(fila);
    if (er && er.code !== "23505") { aviso(er.message); return; }
    const { error: er2 } = await sb.rpc("admin_dar_clave", { p_email: fila.email, p_clave: clave });
    if (er2) { aviso("Se agregó, pero no se pudo crear la contraseña: " + er2.message); return; }
    await vistaEquipo();
    mostrarClave(fila.nombre, fila.email, clave);
  };
  $vista.querySelectorAll("[data-clave]").forEach((b) => b.onclick = async () => {
    const propia = b.dataset.clave === estado.miembro.email;
    const clave = prompt(propia ? "Tu contraseña nueva (mínimo 8 caracteres):" : `Contraseña temporal para ${b.dataset.nombre} (mínimo 6 caracteres):`, propia ? "" : claveSugerida(b.dataset.nombre.split(" ").slice(1).join(" ") || b.dataset.nombre, ""));
    if (clave === null) return;
    if (clave.trim().length < (propia ? 8 : 6)) { aviso("Muy corta"); return; }
    const { error: er } = await sb.rpc("admin_dar_clave", { p_email: b.dataset.clave, p_clave: clave.trim() });
    if (er) { aviso(er.message); return; }
    await vistaEquipo();
    if (propia) aviso("Tu contraseña quedó guardada"); else mostrarClave(b.dataset.nombre, b.dataset.clave, clave.trim());
  });
  document.getElementById("f-piloto").onsubmit = async (e) => {
    e.preventDefault();
    const v = (id) => document.getElementById(id).value.trim() || null;
    const fila = { nombre: v("p-nombre"), nombre_corto: v("p-corto"), categoria: v("p-cat"), chasis: v("p-chasis"), motor: v("p-motor"), nombre_logger: v("p-logger"), numero: v("p-numero") ? parseInt(v("p-numero"), 10) : null };
    const { error: er } = await sb.from("pilotos").insert(fila);
    if (er) aviso(er.code === "23505" ? "Ya existe un piloto con ese nombre corto" : er.message); else { estado.pilotos = null; aviso("Piloto agregado"); vistaEquipo(); }
  };
}

// ── Arranque y navegación ────────────────────────────────────────────
async function render() {
  if (!estado.sesion) return vistaEntrar();
  if (estado.miembro === undefined) {
    const { data } = await sb.from("miembros").select("*").eq("email", (estado.sesion.user.email || "").toLowerCase()).maybeSingle();
    estado.miembro = data || null;
  }
  if (!estado.miembro) return vistaNoAutorizado();
  if (estado.miembro.debe_cambiar_clave) return vistaClave(true);
  const r = ruta();
  document.getElementById("nav").hidden = false;
  document.getElementById("nav-equipo").hidden = estado.miembro.rol !== "admin";
  document.querySelectorAll("nav a").forEach((a) => a.toggleAttribute("aria-current", a.getAttribute("href") === "#/" + r.nombre) || a.removeAttribute("aria-current"));
  document.querySelectorAll("nav a").forEach((a) => (a.getAttribute("href") === "#/" + r.nombre ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  try {
    if (r.nombre === "subir") await vistaSubir();
    else if (r.nombre === "tanda") await vistaTanda(r.partes[0]);
    else if (r.nombre === "versus") await vistaVersus(r.q);
    else if (r.nombre === "equipo") await vistaEquipo();
    else if (r.nombre === "cuenta") vistaClave(false);
    else await vistaTandas();
  } catch (e) {
    pintar(error(e));
  }
}

window.addEventListener("hashchange", render);
sb.auth.onAuthStateChange((evento, sesion) => {
  const antes = !!estado.sesion;
  estado.sesion = sesion;
  if (antes !== !!sesion) {
    estado.miembro = undefined; estado.pilotos = null;
    if (!sesion) history.replaceState(null, "", location.pathname + "#/tandas");  // el próximo que entre parte en Tandas
    setTimeout(render, 0);
  }
});
(async () => {
  const { data } = await sb.auth.getSession();
  estado.sesion = data.session;
  if (/access_token=|error_code=|error=|code=/.test(location.hash + location.search)) history.replaceState(null, "", location.pathname + "#/tandas");
  render();
})();
