/* Panel del profesor · Kiron
   Organizado POR CLASE: arriba se elige la clase (TDA I, TDA II, 4.º ESO…) y todo lo de debajo es solo de esa clase.
   El menú lateral (abajo en el móvil) son las secciones: Resumen · Exámenes · Repaso · Directos · Bancos · Alumnos.
   - Entra con tu usuario de Supabase (correo + contraseña).
   - Los NOMBRES reales salen de tu CSV privado y solo se guardan en este navegador (localStorage). Nunca se envían a ningún sitio.
   Exámenes y bancos: js/panel-examenes.js · resultados del directo: js/panel-directo.js. */
import { aFormato2 } from './nucleo/formato.js';
import { leerIndiceTests, rutaTest } from './nucleo/util.js';
import { crearExamenes } from './panel-examenes.js';
import { crearDirectos } from './panel-directo.js';
import { icono } from './nucleo/iconos.js';

(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const CFG = window.CONFIG;
  const LET = 'ABCD';
  const NOMBRE_TIPO = { imprime: '¿Qué imprime?', error: 'Encuentra el error', hueco: 'Completa el hueco' };
  const TESTS_CONOCIDOS = ['tda2-u1-python-practica', 'tda1-u1u2-repaso'];
  const SECCIONES = ['resumen', 'examenes', 'repaso', 'directos', 'bancos', 'alumnos'];
  const NOMBRE_SEC = { resumen: 'Resumen', examenes: 'Exámenes', repaso: 'Tests de repaso', directos: 'Directos', bancos: 'Bancos de preguntas', alumnos: 'Alumnos' };
  // Un color por clase (por su orden): así se distingue de un vistazo en qué clase estás
  const COLORES = ['#1f9bb8', '#d97706', '#8a5cd0', '#2c6fd6', '#c2417a', '#1a8754'];
  const chipTipo = (T, t) => { const d = T && T.categorias && T.categorias[t];
    return d ? '<span class="tipo" style="background:var(--' + d.color + ')">' + esc(d.nombre) + '</span>'
             : '<span class="tipo t-' + t + '">' + (NOMBRE_TIPO[t] || t) + '</span>'; };
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const app = $('#app');

  /* ---------- almacenamiento local (solo este navegador) ---------- */
  const guarda = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  // La sesión del profesor se recuerda en este navegador hasta pulsar «Salir».
  const sesionTab = {
    get() { return guarda.get('pt_sesion_profe', null); },
    set(v) { guarda.set('pt_sesion_profe', v); },
    del() { guarda.del('pt_sesion_profe'); try { sessionStorage.removeItem('pt_sesion'); } catch (e) {} }
  };

  /* ---------- estado ---------- */
  let ses = null;                 // {token, refresh, email, exp}
  let grupos = [], alumnos = [], intentos = [];
  let carga = 0;                  // número de la carga en curso (se invalida al cerrar la sesión)
  let DI = null;                  // el módulo del directo (null si en esta base aún no está instalado el SQL 09)
  let EX = null;                  // el módulo de exámenes y bancos (null si en esta base aún no están instalados los SQL 06-08)
  const tests = {};               // id -> test JSON
  let indice = [];                // tests/index.json: [{id, grupo, carpeta, titulo, tipo}]
  let nombres = guarda.get('pt_nombres', {});   // 'TDA2-07' -> 'Nombre'
  // f.grupo = la clase elegida · f.sec = la sección · f.vista = una vista de detalle dentro de la sección ('test' | 'examen' | 'directo') o null
  const f = { grupo: '', sec: 'resumen', vista: null, test: '', soloPrimero: false, ...guarda.get('pt_filtros', {}) };
  f.vista = null;
  if (!SECCIONES.includes(f.sec)) f.sec = 'resumen';
  const hashSec = location.hash.slice(1);
  if (SECCIONES.includes(hashSec)) f.sec = hashSec;     // panel.html#examenes (desde directo.html o un acceso directo)
  let orden = { col: 'num', asc: true };

  /* ---------- red ---------- */
  let renovando = null;   // una sola renovación aunque haya varias peticiones a la vez
  function renovar() { return renovando || (renovando = renovarYa().finally(() => { renovando = null; })); }
  async function renovarYa() {
    if (!ses || !ses.refresh) return false;
    try {
      const r = await fetch(CFG.supabaseUrl + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: ses.refresh })
      });
      const d = await r.json();
      if (!r.ok || !d.access_token) return false;
      ses = { ...ses, token: d.access_token, refresh: d.refresh_token || ses.refresh, exp: Date.now() + (d.expires_in || 3600) * 1000 };
      sesionTab.set(ses);
      return true;
    } catch (e) { return false; }
  }
  async function api(ruta, opciones = {}, reintento = true) {
    if (ses.exp < Date.now() + 60000) await renovar();
    const r = await fetch(CFG.supabaseUrl + '/rest/v1/' + ruta, {
      ...opciones,
      headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + ses.token, 'Content-Type': 'application/json', ...(opciones.headers || {}) }
    });
    if (r.status === 401) {
      if (reintento && await renovar()) return api(ruta, opciones, false);
      cerrarSesion('Tu sesión ha caducado. Vuelve a entrar.'); throw new Error('401');
    }
    if (!r.ok) {
      const e = new Error('HTTP ' + r.status);
      try { e.detalle = (await r.json()).message || ''; } catch (x) { e.detalle = ''; }   // el motivo que da el servidor (p. ej. «banco_en_uso»)
      e.status = r.status; throw e;
    }
    return r.status === 204 ? null : r.json();
  }

  /* ---------- login ---------- */
  function pantallaLogin(msg) {
    $('#usuario').hidden = true; $('#barraClase').hidden = true;
    app.innerHTML =
      '<form class="login" id="fLogin">' +
        '<h1>Panel del <span>profesor</span></h1>' +
        '<div class="campo"><label for="iEmail">CORREO</label><input id="iEmail" type="email" autocomplete="username" required></div>' +
        '<div class="campo"><label for="iPass">CONTRASEÑA</label><input id="iPass" type="password" autocomplete="current-password" required></div>' +
        '<button class="btn pri" id="bLogin" style="justify-content:center;padding:14px">Entrar →</button>' +
        '<p class="msg-error" id="msgLogin" role="status">' + esc(msg || '') + '</p>' +
      '</form>';
    $('#fLogin').onsubmit = async e => {
      e.preventDefault();
      $('#bLogin').disabled = true; $('#msgLogin').textContent = '';
      try {
        const r = await fetch(CFG.supabaseUrl + '/auth/v1/token?grant_type=password', {
          method: 'POST', headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: $('#iEmail').value.trim(), password: $('#iPass').value })
        });
        const d = await r.json();
        if (!r.ok || !d.access_token) throw new Error(d.error_description || d.msg || 'credenciales');
        ses = { token: d.access_token, refresh: d.refresh_token, email: (d.user && d.user.email) || $('#iEmail').value.trim(), exp: Date.now() + (d.expires_in || 3600) * 1000 };
        sesionTab.set(ses);
        arrancar();
      } catch (err) {
        $('#msgLogin').textContent = /fetch|network/i.test(String(err)) ? 'No hay conexión con Supabase.' : 'Correo o contraseña incorrectos.';
        $('#bLogin').disabled = false;
      }
    };
    $('#iEmail').focus();
  }
  function cerrarSesion(msg) { ses = null; carga++; sesionTab.del(); pantallaLogin(msg); }

  /* ---------- carga ---------- */
  async function arrancar() {
    const mia = ++carga;       // si se pulsa «Salir» (o se vuelve a entrar) mientras carga, esta carga queda anulada y no pinta nada encima
    $('#usuario').hidden = false;
    $('#usuario').innerHTML = '<span class="correo">' + esc(ses.email) + '</span> <button class="btn" id="bSalir">Salir</button>';
    $('#bSalir').onclick = () => cerrarSesion('Has salido.');
    app.innerHTML = '<div class="cargando">Cargando…</div>';
    try {
      [grupos, alumnos, intentos] = await Promise.all([
        api('grupos?select=id,nombre&order=id'),
        api('alumnos?select=id,grupo,activo&order=id'),
        api('intentos?select=id,alumno,test_id,version,empezado,terminado,segundos,total,aciertos,nota,respuestas&order=terminado.desc&limit=5000')
      ]);
    } catch (e) {
      if (mia !== carga) return;
      if (String(e) !== 'Error: 401') app.innerHTML = '<div class="vacio">No se han podido cargar los datos (' + esc(e.message) + ').</div>';
      return;
    }
    if (mia !== carga) return;
    if (!grupos.length) {
      app.innerHTML = '<div class="vacio">Has entrado, pero tu correo no está dado de alta como profesor.<br><br>' +
        'En Supabase → SQL Editor ejecuta:<br><code>insert into public.profesores(email) values (\'' + esc(ses.email) + '\');</code><br><br>y recarga esta página.</div>';
      return;
    }
    // La lista de tests sale de tests/index.json (la misma que lee Kronos)
    indice = await leerIndiceTests();
    const ids = [...new Set([...indice.map(t => t.id), ...TESTS_CONOCIDOS, ...intentos.map(i => i.test_id)])];
    await Promise.all(ids.map(async id => {
      try { const r = await fetch(await rutaTest(id), { cache: 'no-cache' }); if (r.ok) tests[id] = aFormato2(await r.json()); } catch (e) {}
    }));
    if (mia !== carga) return;
    // Una clase cuyos alumnos están todos de baja (se desvinculó de Kronos) no se enseña: así no sale «0 alumnos».
    // Si ninguna tiene alumnos activos, se enseñan todas como siempre.
    const activos = grupos.filter(g => alumnos.some(a => a.grupo === g.id && a.activo));
    if (activos.length) grupos = activos;
    if (!grupos.some(g => g.id === f.grupo)) f.grupo = grupos[0].id;
    try { EX = crearExamenes(P); if (!await EX.cargar()) EX = null; }   // sin las tablas de exámenes, el panel funciona sin esas secciones
    catch (e) { return; }                                                // 401: ya se ha pedido entrar otra vez
    if (mia !== carga) return;
    try { DI = crearDirectos(P); if (!await DI.cargar()) DI = null; }
    catch (e) { return; }
    if (mia !== carga) return;
    pintar();
  }

  /* ---------- utilidades ---------- */
  const nombreDe = id => nombres[id] || '';
  const numDe = id => id.split('-').pop();
  const claseNota = n => n == null ? '' : n >= 9 ? 'n-sb' : n >= 7 ? 'n-nt' : n >= 5 ? 'n-ap' : 'n-ss';
  const fmtNota = n => n == null ? '—' : '<span class="nota ' + claseNota(n) + '">' + Number(n).toFixed(1).replace('.', ',') + '</span>';
  const fmtNotaTxt = n => n == null ? '' : Number(n).toFixed(1).replace('.', ',');
  const fmtSeg = s => { if (s == null || isNaN(s)) return '—'; s = Math.round(s); const m = Math.floor(s / 60); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ':' + String(s % 60).padStart(2, '0'); };
  const fmtFecha = t => t ? new Date(t).toLocaleString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  const media = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const mediana = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const haceCuanto = t => {
    if (!t) return 'nadie todavía';
    const min = Math.round((Date.now() - new Date(t)) / 60000);
    if (min < 60) return 'hace ' + Math.max(1, min) + ' min';
    const h = Math.round(min / 60); if (h < 24) return 'hace ' + h + ' h';
    const d = Math.round(h / 24); return d === 1 ? 'ayer' : 'hace ' + d + ' días';
  };
  const grupoActual = () => grupos.find(g => g.id === f.grupo) || grupos[0];
  const colorDe = id => COLORES[Math.max(0, grupos.findIndex(g => g.id === id)) % COLORES.length];
  const alumnosDe = g => alumnos.filter(a => a.grupo === g && a.activo);
  // Copiar al portapapeles con aviso en el propio botón (si el navegador no deja, se enseña para copiarlo a mano)
  async function copiar(boton, texto) {
    const antes = boton.innerHTML;
    try { await navigator.clipboard.writeText(texto); boton.textContent = '✓ Copiado'; }
    catch (e) { prompt('Copia este enlace:', texto); }
    setTimeout(() => { boton.innerHTML = antes; }, 2000);
  }

  /* ---------- tests de repaso: los de cada clase ---------- */
  // Un test es de una clase según tests/index.json («grupo»: TDA2, 4ESO…) y, si no está en el índice, por el principio de su id (tda2-…)
  function testsDeGrupo(g) {
    const G = g.toUpperCase();
    const ids = [...new Set([...Object.keys(tests), ...intentos.map(i => i.test_id)])];
    return ids.filter(id => {
      const e = indice.find(t => t.id === id);
      const de = (e && e.grupo ? e.grupo : id.split('-')[0]).toUpperCase();
      return G === de || G.startsWith(de + '_');           // «4ESO» es la clase 4ESO_DIGI_I
    });
  }
  const enlaceAlumno = id => new URL('test.html' + (id === TESTS_CONOCIDOS[0] ? '' : '?t=' + encodeURIComponent(id)), location.href).href;
  function datosFiltrados() {
    const als = alumnos.filter(a => a.grupo === f.grupo);
    const idsGrupo = new Set(als.map(a => a.id));
    const ints = intentos.filter(i => i.test_id === f.test && idsGrupo.has(i.alumno));
    return { als, ints };
  }
  function filas() {
    const { als, ints } = datosFiltrados();
    return als.map(a => {
      const mios = ints.filter(i => i.alumno === a.id).sort((x, y) => new Date(x.terminado) - new Date(y.terminado));
      const notas = mios.map(i => Number(i.nota));
      const ult = mios[mios.length - 1];
      return {
        id: a.id, num: numDe(a.id), nombre: nombreDe(a.id), activo: a.activo, intentos: mios,
        n: mios.length, mejor: notas.length ? Math.max(...notas) : null, primera: notas.length ? notas[0] : null,
        ultima: ult ? Number(ult.nota) : null, media: media(notas), tUlt: ult ? ult.segundos : null,
        tTotal: mios.reduce((s, i) => s + (i.segundos || 0), 0), fecha: ult ? ult.terminado : null
      };
    });
  }

  /* ---------- esqueleto: clases arriba, secciones al lado ---------- */
  function pintarMarco() {
    const g = grupoActual();
    document.body.style.setProperty('--clase', colorDe(g.id));
    $('#barraClase').hidden = false;
    $('#clases').innerHTML = grupos.map(x => '<button class="clase-pill' + (x.id === g.id ? ' on' : '') + '" data-clase="' + esc(x.id) + '" aria-pressed="' + (x.id === g.id) + '" style="--c:' + colorDe(x.id) + '">' + esc(x.nombre) + '</button>').join('');
    $('#clases').querySelectorAll('[data-clase]').forEach(b => b.onclick = () => irA(f.sec, b.dataset.clase));
    const bd = $('#bDirecto');
    bd.href = 'directo.html?g=' + encodeURIComponent(g.id);
    bd.innerHTML = icono('directo') + ' <span>Directo con ' + esc(g.nombre) + '</span>';
    bd.hidden = !DI;
    document.querySelectorAll('.lateral [data-sec]').forEach(a => {
      a.classList.toggle('on', a.dataset.sec === f.sec);
      a.hidden = (!EX && (a.dataset.sec === 'examenes' || a.dataset.sec === 'bancos')) || (!DI && a.dataset.sec === 'directos');
    });
  }
  function irA(sec, grupo) {
    if (grupo) { if (grupo !== f.grupo) f.vista = null; f.grupo = grupo; }
    if (sec !== f.sec) f.vista = null;
    f.sec = sec;
    pintar(); window.scrollTo({ top: 0 });
  }
  document.querySelectorAll('.lateral [data-sec], .lateral .lat-logo').forEach(a => a.addEventListener('click', e => {
    if (!ses || !grupos.length) return;                               // sin datos cargados, que el enlace haga su trabajo
    e.preventDefault();
    f.vista = null; irA(a.dataset.sec || 'resumen');
  }));
  // Cabecera de cada sección: título con la clase, una línea que explica qué hay aquí y los botones de la sección
  function cabecera(titulo, ayuda, botones = '') {
    return '<div class="cab-sec"><div class="cab-tit"><h1 class="tit-sec">' + esc(titulo) + ' <span class="de-clase">· ' + esc(grupoActual().nombre) + '</span></h1>' +
      (ayuda ? '<p class="ayuda-sec">' + ayuda + '</p>' : '') + '</div><div class="cab-acc">' + botones + '</div></div>';
  }
  const volver = (sec = f.sec) => '<div class="migas"><button class="btn" id="bVolver">' + icono('volver') + ' ' + esc(NOMBRE_SEC[sec]) + '</button></div>';
  function enlazarVolver() { const b = $('#bVolver'); if (b) b.onclick = () => { f.vista = null; pintar(); window.scrollTo({ top: 0 }); }; }

  /* ---------- pintar ---------- */
  function pintar() {
    if (!ses) return;          // sin sesión no se pinta nada (el acceso ya está en pantalla)
    guarda.set('pt_filtros', { grupo: f.grupo, sec: f.sec, test: f.test, soloPrimero: f.soloPrimero });
    pintarMarco();
    const g = grupoActual().id;
    if (f.vista === 'test') return pintarTest();
    if (EX && f.vista === 'examen') return EX.pintarResultados();
    if (DI && f.vista === 'directo') return DI.pintarResultados();
    f.vista = null;
    if (f.sec === 'examenes' && EX) return EX.pintarSeccion(g);
    if (f.sec === 'bancos' && EX) return EX.pintarBancos(g);
    if (f.sec === 'directos' && DI) return DI.pintarSeccion(g);
    if (f.sec === 'repaso') return pintarRepaso(g);
    if (f.sec === 'alumnos') return pintarAlumnos(g);
    f.sec = 'resumen'; pintarMarco();
    return pintarResumen(g);
  }

  /* ---------- RESUMEN de la clase: lo pendiente y unas cifras ---------- */
  function pintarResumen(g) {
    const als = alumnosDe(g), ids = new Set(als.map(a => a.id));
    const desde = Date.now() - 7 * 86400000;
    const sem = intentos.filter(i => ids.has(i.alumno) && i.terminado && new Date(i.terminado) >= desde);
    const notas = sem.map(i => Number(i.nota)).filter(n => !isNaN(n));
    const pend = [...(EX ? EX.pendientes(g) : []), ...(DI ? DI.pendientes(g) : [])];
    const cifra = (valor, texto, sec) => '<button class="regla cifra" data-ir="' + sec + '"><span class="g">' + valor + '</span><p>' + texto + '</p></button>';
    let h = '<div class="inicio-cab cab-sec"><div class="cab-tit"><h1 class="tit-sec">' + esc(grupoActual().nombre) + '</h1>' +
      '<p class="ayuda-sec">Todo lo de esta clase, en un sitio. Para cambiar de clase, pulsa arriba.</p></div>' +
      '<div class="cab-acc"><button class="btn" id="bRecargar">' + icono('actualizar') + ' Actualizar</button></div></div>';
    h += '<h2 class="subtit">Pendiente de ti</h2><div class="pendientes">' + (pend.length
      ? pend.map((p, k) => '<div class="pendiente"><span class="punto" aria-hidden="true"></span><span class="p-txt">' + esc(p.texto) + '</span><button class="btn pri" data-pend="' + k + '">' + esc(p.boton) + '</button></div>').join('')
      : '<div class="pendiente nada"><span class="p-txt">Nada pendiente en esta clase.</span></div>') + '</div>';
    h += '<div class="resumen resumen-inicio" aria-label="Cifras de la clase">' +
      cifra(als.length, 'alumnos', 'alumnos') +
      cifra(testsDeGrupo(g).length, 'tests de repaso', 'repaso') +
      (EX ? cifra(EX.cuantos(g), 'exámenes', 'examenes') : '') +
      (DI ? cifra(DI.cuantos(g), 'directos jugados', 'directos') : '') +
      cifra(sem.length, 'intentos de repaso esta semana', 'repaso') +
      cifra(notas.length ? fmtNotaTxt(media(notas)) : '—', 'nota media de repaso esta semana', 'repaso') +
    '</div>';
    app.innerHTML = h;
    $('#bRecargar').onclick = arrancar;
    app.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => irA(b.dataset.ir));
    app.querySelectorAll('[data-pend]').forEach(b => b.onclick = () => pend[+b.dataset.pend].accion());
  }

  /* ---------- TESTS DE REPASO de la clase ---------- */
  function pintarRepaso(g) {
    const als = alumnosDe(g), ids = new Set(als.map(a => a.id));
    const ts = testsDeGrupo(g);
    let h = cabecera('Tests de repaso', 'Tests libres de práctica: cada alumno los hace cuantas veces quiera y aquí ves cómo van. ' +
      'Los tests viven en el repositorio (carpeta <code>tests/</code>): se añaden y se quitan desde allí, no desde el panel.',
      '<button class="btn" id="bRecargar">' + icono('actualizar') + ' Actualizar</button>');
    h += ts.length ? '<div class="lista-tarjetas">' + ts.map(id => {
      const T = tests[id];
      const ints = intentos.filter(i => i.test_id === id && ids.has(i.alumno));
      const quien = new Set(ints.map(i => i.alumno));
      const mejores = [...quien].map(a => Math.max(...ints.filter(i => i.alumno === a).map(i => Number(i.nota))));
      const ultimo = ints.reduce((m, i) => (!m || new Date(i.terminado) > new Date(m)) ? i.terminado : m, null);
      const pct = als.length ? quien.size / als.length * 100 : 0;
      return '<div class="test-card" data-test="' + esc(id) + '">' +
        '<div class="tc-tit"><b>' + esc(T ? T.titulo : id) + '</b><span class="dato-p">' + (T ? T.preguntas.length + ' preguntas · ' : '') + 'último intento: ' + haceCuanto(ultimo) + '</span></div>' +
        '<div class="tc-datos">' +
          '<div><span class="g">' + quien.size + '<small>/' + als.length + '</small></span><span class="dato-p">lo han hecho</span><div class="medidor"><i style="width:' + pct + '%"></i></div></div>' +
          '<div><span class="g">' + (mejores.length ? fmtNotaTxt(media(mejores)) : '—') + '</span><span class="dato-p">nota media</span></div>' +
          '<div><span class="g">' + ints.length + '</span><span class="dato-p">intentos</span></div>' +
        '</div>' +
        '<div class="tc-acc">' +
          '<button class="btn pri" data-res="' + esc(id) + '">Ver resultados</button>' +
          (T ? '<a class="btn" href="test.html?t=' + encodeURIComponent(id) + '&modo=profe" target="_blank" rel="noopener">' + icono('probar') + ' Probar</a>' : '') +
          '<button class="btn" data-copiar="' + esc(enlaceAlumno(id)) + '">' + icono('enlace') + ' Enlace</button>' +
        '</div></div>';
    }).join('') + '</div>' : '<div class="vacio">Esta clase todavía no tiene tests de repaso.</div>';
    app.innerHTML = h;
    $('#bRecargar').onclick = arrancar;
    app.querySelectorAll('[data-res]').forEach(b => b.onclick = () => { f.test = b.dataset.res; f.vista = 'test'; pintar(); window.scrollTo({ top: 0 }); });
    app.querySelectorAll('[data-copiar]').forEach(b => b.onclick = () => copiar(b, b.dataset.copiar));
  }

  /* ---------- resultados de UN test de repaso ---------- */
  function pintarTest() {
    const g = grupoActual().id, ts = testsDeGrupo(g);
    if (!ts.includes(f.test)) { if (!ts.length) { f.vista = null; return pintar(); } f.test = ts[0]; }
    const T = tests[f.test];
    const fs = filas();
    const hechos = fs.filter(x => x.n);
    const todos = fs.flatMap(x => x.intentos);
    const pregs = estadisticasPreguntas();
    const peor = pregs[0];
    if (!['alumnos', 'preguntas'].includes(f.pestana)) f.pestana = 'alumnos';

    let h = volver('repaso') +
      '<div class="filtros">' +
      '<div class="campo"><label for="sTest">TEST</label><select id="sTest">' + ts.map(id => '<option value="' + esc(id) + '"' + (id === f.test ? ' selected' : '') + '>' + esc(tests[id] ? tests[id].titulo : id) + '</option>').join('') + '</select></div>' +
      '<span class="espacio"></span>' +
      (T ? '<a class="btn" href="test.html?t=' + encodeURIComponent(T.id) + '&modo=profe" target="_blank" rel="noopener">' + icono('probar') + ' Probar</a>' : '') +
      '<button class="btn" id="bRecargar">' + icono('actualizar') + ' Actualizar</button>' +
      '<button class="btn pri" id="bExcel">' + icono('bajar') + ' Descargar para Excel</button>' +
    '</div>';
    h += barraNombres(g);
    h += '<div class="resumen">' +
      '<div class="regla"><span class="g">' + hechos.length + '<small style="font-size:16px;color:var(--mut)">/' + fs.length + '</small></span><p>alumnos lo han hecho</p></div>' +
      '<div class="regla"><span class="g">' + (hechos.length ? fmtNotaTxt(media(hechos.map(x => x.mejor))) : '—') + '</span><p>nota media (mejor intento)</p></div>' +
      '<div class="regla"><span class="g">' + (hechos.length ? fmtNotaTxt(media(hechos.map(x => x.primera))) : '—') + '</span><p>nota media (primer intento)</p></div>' +
      '<div class="regla"><span class="g">' + todos.length + '</span><p>intentos en total</p></div>' +
      '<div class="regla"><span class="g">' + fmtSeg(mediana(todos.map(i => i.segundos).filter(s => s != null))) + '</span><p>tiempo típico por intento</p></div>' +
      '<div class="regla"><span class="g" style="color:var(--rojo)">' + (peor && peor.n ? Math.round(peor.pct) + '%' : '—') + '</span><p>fallo en la pregunta más difícil' + (peor && peor.n ? ' (' + esc(peor.id) + ')' : '') + '</p></div>' +
    '</div>';
    h += '<div class="tabs"><button data-v="alumnos" class="' + (f.pestana === 'alumnos' ? 'on' : '') + '">ALUMNOS</button><button data-v="preguntas" class="' + (f.pestana === 'preguntas' ? 'on' : '') + '">PREGUNTAS MÁS FALLADAS</button></div>';
    h += '<div id="vista"></div>';
    app.innerHTML = h;
    enlazarVolver();
    $('#sTest').onchange = e => { f.test = e.target.value; pintar(); };
    $('#bRecargar').onclick = arrancar;
    $('#bExcel').onclick = exportar;
    conectarNombres();
    app.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { f.pestana = b.dataset.v; pintar(); });
    if (f.pestana === 'preguntas') vistaPreguntas(pregs, T); else vistaAlumnos(fs);
  }

  /* ---------- vista: alumnos ---------- */
  const COLS = [
    ['num', 'Nº'], ['nombre', 'Nombre'], ['n', 'Intentos'], ['mejor', 'Mejor'], ['primera', 'Primera'], ['ultima', 'Última'],
    ['media', 'Media'], ['tUlt', 'Tiempo último'], ['tTotal', 'Tiempo total'], ['fecha', 'Último intento']
  ];
  function vistaAlumnos(fs) {
    const c = orden.col, s = orden.asc ? 1 : -1;
    fs.sort((a, b) => {
      let x = a[c], y = b[c];
      if (c === 'fecha') { x = x ? +new Date(x) : null; y = y ? +new Date(y) : null; }
      if (x == null || x === '') return 1; if (y == null || y === '') return -1;
      return (typeof x === 'string' ? x.localeCompare(y, 'es') : x - y) * s;
    });
    const hayNombres = Object.keys(nombres).length > 0;
    let h = '<div class="tabla-wrap"><table class="datos"><thead><tr>' +
      COLS.filter(([k]) => hayNombres || k !== 'nombre').map(([k, t]) => '<th data-c="' + k + '" class="' + (k === c ? 'orden' + (orden.asc ? ' asc' : '') : '') + '">' + t + '</th>').join('') +
      '</tr></thead><tbody>';
    h += fs.map(x => '<tr data-id="' + esc(x.id) + '" class="' + (x.n ? '' : 'sin') + '">' +
      '<td class="num">' + esc(x.num) + '</td>' +
      (hayNombres ? '<td>' + (esc(x.nombre) || '<span style="color:var(--mut)">¿?</span>') + '</td>' : '') +
      '<td>' + (x.n ? '<span class="estado"><i></i>' + x.n + '</span>' : '<span class="estado no"><i></i>sin hacer</span>') + '</td>' +
      '<td>' + fmtNota(x.mejor) + '</td><td>' + fmtNota(x.primera) + '</td><td>' + fmtNota(x.ultima) + '</td>' +
      '<td>' + (x.media == null ? '—' : fmtNotaTxt(x.media)) + '</td>' +
      '<td>' + fmtSeg(x.tUlt) + '</td><td>' + (x.n ? fmtSeg(x.tTotal) : '—') + '</td><td>' + fmtFecha(x.fecha) + '</td>' +
    '</tr>').join('');
    h += '</tbody></table></div>';
    h += '<div class="lista-movil">' + fs.map(x => '<button class="al-card' + (x.n ? '' : ' sin') + '" data-id="' + esc(x.id) + '">' +
      '<span class="num">' + esc(x.num) + '</span><span class="al-nom">' + (esc(x.nombre) || 'Nº ' + esc(x.num)) +
      '<small>' + (x.n ? x.n + (x.n === 1 ? ' intento' : ' intentos') + ' · ' + fmtFecha(x.fecha) : 'sin hacer') + '</small></span>' +
      (x.n ? fmtNota(x.mejor) : '') + '</button>').join('') + '</div>';
    h += '<p class="dato-p">Pulsa un alumno para ver sus intentos uno a uno. Pulsa una cabecera para ordenar.</p>';
    $('#vista').innerHTML = h;
    $('#vista').querySelectorAll('th').forEach(th => th.onclick = () => {
      const k = th.dataset.c; orden = { col: k, asc: orden.col === k ? !orden.asc : (k === 'num' || k === 'nombre') }; pintar();
    });
    $('#vista').querySelectorAll('tbody tr, .al-card').forEach(tr => tr.onclick = () => abrirDetalle(tr.dataset.id));
  }

  /* ---------- vista: preguntas ---------- */
  function estadisticasPreguntas() {
    const { ints } = datosFiltrados();
    let usar = ints;
    if (f.soloPrimero) {
      const primero = {};
      [...ints].sort((a, b) => new Date(a.terminado) - new Date(b.terminado)).forEach(i => { if (!primero[i.alumno]) primero[i.alumno] = i; });
      usar = Object.values(primero);
    }
    const st = {};
    const T = tests[f.test];
    if (T) T.preguntas.forEach((p, k) => st[p.id] = { id: p.id, k, p, n: 0, mal: 0, elegidas: {}, ms: [] });
    usar.forEach(i => (i.respuestas || []).forEach(r => {
      const s = st[r.id] || (st[r.id] = { id: r.id, k: 999, p: null, n: 0, mal: 0, elegidas: {}, ms: [] });
      s.n++; if (!r.ok) s.mal++;
      if (r.elegida != null) s.elegidas[r.elegida] = (s.elegidas[r.elegida] || 0) + 1;
      if (r.ms) s.ms.push(r.ms);
    }));
    return Object.values(st).map(s => ({ ...s, pct: s.n ? s.mal / s.n * 100 : 0 }))
      .sort((a, b) => (b.n ? 1 : 0) - (a.n ? 1 : 0) || b.pct - a.pct || a.k - b.k);
  }
  function vistaPreguntas(pregs, T) {
    let h = '<div class="filtros"><div class="campo"><label for="sCuenta">CONTAR</label><select id="sCuenta">' +
      '<option value="todos"' + (f.soloPrimero ? '' : ' selected') + '>Todos los intentos</option>' +
      '<option value="primero"' + (f.soloPrimero ? ' selected' : '') + '>Solo el primer intento de cada alumno</option></select></div></div>';
    if (!pregs.some(p => p.n)) h += '<div class="vacio">Todavía nadie de esta clase ha hecho este test.</div>';
    h += '<div class="preguntas">' + pregs.filter(s => s.n).map(s => {
      const p = s.p;
      const reparto = p ? p.ops.map((o, j) => ({ j, o, c: s.elegidas[j] || 0 })) : [];
      const maxC = Math.max(1, ...reparto.map(x => x.c));
      const peorOp = reparto.filter(x => p && x.j !== p.ok).sort((a, b) => b.c - a.c)[0];
      return '<div class="pfila">' +
        '<div>' +
          '<div class="cab-p"><span class="idp">' + esc(s.id.toUpperCase()) + '</span>' + (p ? chipTipo(T, p.categoria) + '<span class="act">' + esc(p.act) + '</span>' : '') + '</div>' +
          (p ? '<div class="enun-p">' + esc(p.enun) + '</div><details><summary>Ver ' + (p.code ? 'código y ' : '') + 'opciones</summary>' + (p.code ? '<pre class="codigo">' + esc(p.code) + '</pre>' : '') +
            '<div class="reparto" style="margin-top:10px">' + reparto.map(x => '<div class="' + (x.j === p.ok ? 'ok' : '') + '"><span class="l">' + LET[x.j] + '</span><code style="white-space:pre-wrap;font-size:13px">' + esc(x.o) + '</code><span>' + x.c + '</span></div>').join('') + '</div></details>' : '<div class="enun-p">(pregunta que ya no está en el test)</div>') +
          (peorOp && peorOp.c ? '<div class="trampa-mas"><b>LA RESPUESTA EQUIVOCADA MÁS ELEGIDA · ' + peorOp.c + ' VECES</b><code>' + esc(peorOp.o) + '</code></div>' : '') +
        '</div>' +
        '<div class="lado">' +
          '<div class="pct" style="color:' + (s.pct >= 50 ? 'var(--rojo)' : s.pct >= 25 ? 'var(--ambar)' : 'var(--verde)') + '">' + Math.round(s.pct) + '%<small>DE FALLO</small></div>' +
          '<div class="barra-fallo"><i style="width:' + s.pct + '%"></i></div>' +
          '<div class="dato-p">' + s.mal + ' fallos de ' + s.n + ' respuestas</div>' +
          '<div class="dato-p">Tiempo típico: ' + fmtSeg((mediana(s.ms) || 0) / 1000) + '</div>' +
          (p ? '<div class="reparto">' + reparto.map(x => '<div class="' + (x.j === p.ok ? 'ok' : '') + '" title="' + esc(x.o) + '"><span class="l">' + LET[x.j] + (x.j === p.ok ? '✓' : '') + '</span><span class="b"><i style="width:' + (x.c / maxC * 100) + '%"></i></span><span>' + x.c + '</span></div>').join('') + '</div>' : '') +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
    $('#vista').innerHTML = h;
    $('#sCuenta').onchange = e => { f.soloPrimero = e.target.value === 'primero'; pintar(); };
  }

  /* ---------- detalle de un alumno (tests de repaso) ---------- */
  const capa = $('#capaDetalle');
  $('#bCerrarDetalle').onclick = () => capa.classList.remove('on');
  capa.addEventListener('click', e => { if (e.target === capa) capa.classList.remove('on'); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') capa.classList.remove('on'); });

  function abrirDetalle(id) {
    const x = filas().find(r => r.id === id); if (!x) return;
    const T = tests[f.test];
    $('#tituloDetalle').textContent = 'Nº ' + x.num + (x.nombre ? ' · ' + x.nombre.toUpperCase() : '');
    const cuerpo = $('#cuerpoDetalle');
    if (!x.n) { cuerpo.innerHTML = '<div class="vacio">Todavía no ha hecho este test.</div>'; capa.classList.add('on'); return; }
    cuerpo.innerHTML = '<p class="leyenda-mapa">Cada casilla es una pregunta, en el orden en que la contestó, con el tiempo que tardó. <span></span>= tardó mucho más de lo normal para él.</p>' +
      [...x.intentos].reverse().map((i, k) => {
        const rs = i.respuestas || [];
        const med = mediana(rs.map(r => r.ms || 0));
        return '<div class="intento" data-int="' + i.id + '">' +
          '<div class="cab-i">' + fmtNota(Number(i.nota)) + '<span class="fecha">Intento ' + (x.n - k) + ' · ' + esc(fmtFecha(i.terminado)) + '</span>' +
            '<span class="dato-p">' + i.aciertos + '/' + i.total + ' bien · ' + fmtSeg(i.segundos) + '</span>' +
            '<button class="btn peligro" data-borrar="' + i.id + '">' + icono('papelera') + ' Borrar intento</button></div>' +
          '<div class="mapa">' + rs.map((r, j) => {
            const k2 = T ? T.preguntas.findIndex(p => p.id === r.id) : -1;
            return '<button class="' + (r.ok ? 'ok' : 'mal') + (med && r.ms > Math.max(2.5 * med, 20000) ? ' lento' : '') + '" data-q="' + esc(r.id) + '" data-j="' + j + '" title="' + esc(r.id) + '">' + (k2 >= 0 ? k2 + 1 : esc(r.id)) + '<small>' + fmtSeg((r.ms || 0) / 1000) + '</small></button>';
          }).join('') + '</div>' +
          '<div class="ver-p" hidden></div>' +
        '</div>';
      }).join('');
    cuerpo.querySelectorAll('.mapa button').forEach(b => b.onclick = () => {
      const caja = b.closest('.intento'), ver = caja.querySelector('.ver-p');
      const i = x.intentos.find(z => String(z.id) === caja.dataset.int);
      const r = i.respuestas[+b.dataset.j];
      const p = T && T.preguntas.find(q => q.id === r.id);
      caja.querySelectorAll('.mapa button').forEach(o => o.classList.toggle('on', o === b));
      ver.hidden = false;
      ver.innerHTML = !p ? 'Esta pregunta ya no está en el test.' :
        '<div class="cab-p">' + chipTipo(T, p.categoria) + ' <b>' + esc(p.enun) + '</b></div>' +
        (p.code ? '<pre class="codigo" style="font-size:14px;padding:10px 12px">' + esc(p.code) + '</pre>' : '') +
        p.ops.map((o, j) => '<div class="op-mini' + (j === p.ok ? ' ok' : '') + (j === r.elegida ? ' elegida' + (r.ok ? '' : ' mal') : '') + '"><b>' + LET[j] + '</b><code>' + esc(o) + '</code><span class="m">' + (j === r.elegida ? (r.ok ? '✓ eligió esta' : '✗ eligió esta') : (j === p.ok ? '✓ correcta' : '')) + '</span></div>').join('') +
        '<div class="dato-p">Tardó ' + fmtSeg((r.ms || 0) / 1000) + ' en contestar.</div>';
    });
    cuerpo.querySelectorAll('[data-borrar]').forEach(b => b.onclick = () => borrarIntento(+b.dataset.borrar, x));
    capa.classList.add('on');
  }

  function confirmar(texto, boton = 'Borrar', peligro = true) {
    return new Promise(res => {
      const d = $('#dialogo'); $('#dlgTexto').textContent = texto; $('#dlgSi').textContent = boton; $('#dlgSi').classList.toggle('peligro', peligro); d.hidden = false; $('#dlgNo').focus();
      const fin = v => { d.hidden = true; res(v); };
      $('#dlgSi').onclick = () => fin(true); $('#dlgNo').onclick = () => fin(false);
    });
  }
  async function borrarIntento(idInt, x) {
    const i = intentos.find(z => z.id === idInt);
    if (!await confirmar('¿Borrar el intento del ' + fmtFecha(i.terminado) + ' (nota ' + fmtNotaTxt(i.nota) + ') del nº ' + x.num + (x.nombre ? ', ' + x.nombre : '') + '? No se puede deshacer.')) return;
    try {
      await api('intentos?id=eq.' + idInt, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      intentos = intentos.filter(z => z.id !== idInt);
      pintar(); abrirDetalle(x.id);
    } catch (e) { if (String(e) !== 'Error: 401') alert('No se ha podido borrar.'); }
  }

  /* ---------- ALUMNOS de la clase y nombres desde el CSV ---------- */
  function pintarAlumnos(g) {
    const als = alumnosDe(g);
    const conNombre = als.filter(a => nombres[a.id]).length;
    let h = cabecera('Alumnos', 'Los números y los códigos se dan de alta y de baja desde Kronos. Aquí ves la clase y puedes cargar los nombres, que solo se guardan en este navegador.');
    h += barraNombres(g);
    h += '<p class="dato-p">' + als.length + ' alumnos · ' + conNombre + ' con nombre cargado en este navegador.</p>';
    h += als.length ? '<div class="tabla-wrap"><table class="datos tabla-alumnos"><thead><tr><th>Nº</th><th>Nombre</th><th>Intentos de repaso</th><th>Última actividad</th></tr></thead><tbody>' +
      als.map(a => {
        const mios = intentos.filter(i => i.alumno === a.id);
        const ult = mios.reduce((m, i) => (!m || new Date(i.terminado) > new Date(m)) ? i.terminado : m, null);
        return '<tr data-alumno="' + esc(a.id) + '"><td class="num">' + esc(numDe(a.id)) + '</td><td>' + (esc(nombreDe(a.id)) || '<span class="dato-p">—</span>') + '</td><td>' + mios.length + '</td><td>' + esc(haceCuanto(ult)) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="vacio">Esta clase no tiene alumnos activos.</div>';
    app.innerHTML = h;
    conectarNombres();
  }
  // La barra «Nombres cargados / Elegir archivo…»: sale en Alumnos y en los resultados de un test o de un examen
  function barraNombres(grupo) {
    const hay = alumnos.some(a => a.grupo === grupo && a.activo && nombres[a.id]);
    const carpeta = String(grupo).split('_')[0];
    return (hay
      ? '<div class="nombres-ok">' + icono('persona') + ' Nombres cargados desde tu archivo (solo en este navegador). <button class="enlace" id="bCambiarCSV">Cambiar archivo</button> · <button class="enlace" id="bOlvidar">Olvidar nombres</button></div>'
      : '<div class="aviso-nombres">Ahora ves solo números. Para ver los nombres, elige el archivo de alumnos de esta clase (Kiron_privado → ' + esc(carpeta) + ' → alumnos). No se sube a ningún sitio. <button class="btn" id="bCSV">Elegir archivo…</button></div>') +
      '<input type="file" id="iCSV" accept=".csv,text/csv" hidden>';
  }
  function conectarNombres() {
    const iCSV = $('#iCSV'); if (!iCSV) return;
    iCSV.onchange = () => leerCSV(iCSV.files[0]);
    if ($('#bCSV')) $('#bCSV').onclick = () => iCSV.click();
    if ($('#bCambiarCSV')) $('#bCambiarCSV').onclick = () => iCSV.click();
    if ($('#bOlvidar')) $('#bOlvidar').onclick = () => { nombres = {}; guarda.del('pt_nombres'); pintar(); };
  }
  function leerCSV(file) {
    if (!file) return;
    const lector = new FileReader();
    lector.onload = () => {
      const lineas = String(lector.result).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
      const sep = (lineas[0].match(/;/g) || []).length >= (lineas[0].match(/,/g) || []).length ? ';' : ',';
      const nuevo = {};
      lineas.forEach(l => {
        const c = l.split(sep).map(s => s.trim().replace(/^"|"$/g, ''));
        if (/^[A-Z0-9_]+-\d+$/i.test(c[0]) && c[1]) nuevo[c[0].toUpperCase()] = c[1];   // solo número → nombre; el código NO se guarda
      });
      if (!Object.keys(nuevo).length) { alert('No he encontrado alumnos en ese archivo. Cada fila debe empezar por el número del alumno (p. ej. TDA2-07) y su nombre.'); return; }
      nombres = { ...nombres, ...nuevo };
      guarda.set('pt_nombres', nombres);
      pintar();
    };
    lector.readAsText(file, 'utf-8');
  }

  /* ---------- exportar ---------- */
  function exportar() {
    const T = tests[f.test];
    const fs = filas().sort((a, b) => a.num.localeCompare(b.num, 'es', { numeric: true }));
    const cab = ['Nº', 'Nombre', 'Intentos', 'Mejor nota', 'Primera nota', 'Última nota', 'Nota media', 'Tiempo último intento', 'Tiempo total', 'Fecha último intento'];
    const filasCSV = fs.map(x => [x.num, x.nombre, x.n, fmtNotaTxt(x.mejor), fmtNotaTxt(x.primera), fmtNotaTxt(x.ultima), fmtNotaTxt(x.media),
      x.tUlt == null ? '' : fmtSeg(x.tUlt), x.n ? fmtSeg(x.tTotal) : '', x.fecha ? new Date(x.fecha).toLocaleString('es-ES') : '']);
    const csv = '﻿' + [cab, ...filasCSV].map(r => r.map(v => { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = f.grupo + '_' + (T ? T.id : f.test) + '_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------- lo que comparte con los módulos de exámenes y directo ---------- */
  function abrirModal(titulo, html) { $('#tituloDetalle').textContent = titulo; $('#cuerpoDetalle').innerHTML = html; capa.classList.add('on'); return $('#cuerpoDetalle'); }
  const P = {
    app, esc, api, confirmar, abrirModal, cerrarModal: () => capa.classList.remove('on'), f, guarda, icono, copiar,
    pintar: () => pintar(), recargar: () => arrancar(), irA, cabecera, volver, enlazarVolver,
    grupos: () => grupos, grupoActual, alumnos: () => alumnos, alumnosDe, tests: () => tests,
    nombreDe, numDe, barraNombres, conectarNombres, fmtNota, fmtNotaTxt, fmtSeg, fmtFecha, media, haceCuanto, chipTipo
  };

  /* ---------- inicio ---------- */
  ses = sesionTab.get();
  if (ses && (ses.exp > Date.now() + 60000 || ses.refresh)) arrancar(); else pantallaLogin();
})();
