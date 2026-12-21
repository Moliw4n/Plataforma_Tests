/* Panel del profesor · EXÁMENES y BANCOS de una clase (módulo de panel.js).
   Exámenes: tres columnas por clase — Preparando (creado, ningún alumno lo ve) → En marcha (puesto a la clase) → Terminados
   (cerrado o con las notas publicadas). Cada tarjeta dice qué se puede hacer con ella y, si algo NO se puede borrar, por qué.
   Bancos: las preguntas con soluciones (el archivo se elige en tu ordenador y solo viaja al servidor, nunca al repositorio).
   Habla con Supabase solo por las funciones profe_* (supabase/06, 07, 08 y 11). P = lo que le presta panel.js. */
import { aFormato2, validarBanco } from './nucleo/formato.js';
import { NOMBRES_TIPO } from './nucleo/preguntas/comun.js';
import { icono } from './nucleo/iconos.js';

export function crearExamenes(P) {
  const { esc } = P;
  const $ = s => document.querySelector(s);
  let bancos = [], juegos = [], asignaciones = [];
  let usos = null;                  // intentos hechos por examen {id: n}; null = no se ha podido saber (no se bloquea nada: el servidor es quien manda)
  let usosAsig = null;              // intentos hechos por asignación {id: n}
  let nItems = null;                // preguntas por banco {id: n}
  let res = null, est = null, tab = 'alumnos';
  let orden = { col: 'num', asc: true };

  const rpc = (fn, args) => P.api('rpc/' + fn, { method: 'POST', body: JSON.stringify(args) });
  const fecha = t => new Date(String(t).replace(/(\.\d{3})\d+/, '$1'));            // Postgres da microsegundos y zona
  const ventana = a => { const n = Date.now(); return a.desde && n < fecha(a.desde) ? 'pronto' : a.hasta && n > fecha(a.hasta) ? 'cerrado' : 'abierto'; };
  const ROTULO = { abierto: 'Abierto', pronto: 'Aún no abierto', cerrado: 'Cerrado' };
  const ESTADO = { en_curso: 'En curso', entregada: 'Entregado', caducada: 'Se acabó el tiempo' };
  const PENAL = { 0: 'los fallos no restan', 0.25: 'cada fallo resta ¼', 0.33: 'cada fallo resta ⅓', 0.5: 'cada fallo resta ½', 1: 'cada fallo resta 1' };
  // El enlace para los alumnos. Si el panel está en el entorno de PRUEBAS, el enlace también (si no, los móviles abrirían la web con la base real)
  const enlaceExamen = id => new URL('jugar.html?j=' + encodeURIComponent(id) + (window.ENTORNO === 'pruebas' ? '&entorno=pruebas' : ''), location.href).href;
  const chip = t => '<span class="tipo t-' + esc(t) + '">' + esc(NOMBRES_TIPO[t] || t) + '</span>';
  const juegoDe = id => juegos.find(j => j.id === id) || { id, titulo: id, reglas: {} };
  const nombreGrupo = id => (P.grupos().find(g => g.id === id) || { nombre: id }).nombre;
  const veces = n => n + (n === 1 ? ' intento' : ' intentos');

  /* El motivo que da el servidor, en cristiano */
  function errorLegible(e) {
    const d = (e && e.detalle) || '';
    if (/no_autorizado/.test(d)) return 'Tu sesión no tiene permiso de profesor.';
    if (/profe_borrar_juego/.test(d) && /Could not find|PGRST202/.test(d)) return 'Para borrar exámenes falta instalar en Supabase el archivo 11_borrar_examen.sql.';
    if (/banco_en_uso/.test(d)) return 'Este banco ya lo usa algún examen (o ya hay exámenes hechos con él), así que no se puede cambiar ni borrar. Súbelo con otro id.';
    if (/juego_en_uso/.test(d)) return 'Ya hay alumnos que han hecho este examen: no se puede cambiar ni borrar. Si quieres repetirlo, usa Duplicar.';
    if (/asignacion_con_partidas/.test(d)) return 'Ya hay alumnos que lo han hecho en esta clase: no se puede quitar (son notas).';
    const m = d.match(/^(?:banco_no_valido|item_no_valido|juego_no_valido|reglas_no_validas|asignacion_no_valida): (.*)$/);
    if (m) return m[1];
    if (/demasiados|banco_demasiado_grande/.test(d)) return 'El banco es demasiado grande.';
    return e && e.status ? 'El servidor ha dicho que no (' + (d || 'HTTP ' + e.status) + ').' : 'No hay conexión con Supabase.';
  }
  function aviso(el, texto, malo = false) {
    if (!el) return;
    const lineas = [].concat(texto).filter(Boolean);
    el.className = 'msg-ex ' + (malo ? 'mal' : 'bien'); el.setAttribute('role', malo ? 'alert' : 'status');
    el.innerHTML = lineas.map(l => '<div>' + esc(l) + '</div>').join('');
  }
  const noEs401 = e => String(e) !== 'Error: 401';

  /* ---------- datos ---------- */
  async function cargar() {
    try {
      [bancos, juegos, asignaciones] = await Promise.all([
        P.api('bancos?select=id,titulo,materia,unidad,version&order=id'),
        P.api('juegos?select=id,modo,titulo,bancos,reglas&order=id'),
        P.api('asignaciones?select=id,juego,grupo,desde,hasta,intentos,mostrar_soluciones,notas_publicadas&order=id')
      ]);
      juegos = juegos.filter(j => !j.modo || j.modo === 'examen');
      try {
        const ps = await P.api('partidas?select=asignacion&limit=10000');
        const juegoDeAsig = Object.fromEntries(asignaciones.map(a => [a.id, a.juego]));
        usos = {}; usosAsig = {};
        ps.forEach(x => { usosAsig[x.asignacion] = (usosAsig[x.asignacion] || 0) + 1; const j = juegoDeAsig[x.asignacion]; if (j) usos[j] = (usos[j] || 0) + 1; });
      } catch (e) { if (!noEs401(e)) throw e; usos = null; usosAsig = null; }
      try {
        const its = await P.api('items?select=banco&limit=20000');
        nItems = {}; its.forEach(i => { nItems[i.banco] = (nItems[i.banco] || 0) + 1; });
      } catch (e) { if (!noEs401(e)) throw e; nItems = null; }
      return true;
    } catch (e) {
      if (!noEs401(e)) throw e;
      return false;                // las tablas de exámenes no existen todavía en esta base (o fallan): el panel sigue sin estas secciones
    }
  }
  const hechos = id => (usos ? usos[id] || 0 : 0);
  const hechosAsig = id => (usosAsig ? usosAsig[id] || 0 : 0);

  /* ---------- de qué clase es cada cosa ---------- */
  // Un banco es de la clase que diga su «materia» (TDA II, TDA2…) o la del principio de su id (tda2-…).
  // Un examen es de las clases a las que está puesto; si aún no está puesto a ninguna, la del principio de su id o la de sus bancos.
  // Lo que no es de ninguna sale en TODAS las clases, marcado «Sin clase».
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const porPrefijo = id => P.grupos().filter(g => String(id).toLowerCase().startsWith(g.id.toLowerCase() + '-')).map(g => g.id);
  function claseDirectaBanco(b) {
    const m = norm(b.materia);
    const r = m ? P.grupos().filter(g => norm(g.nombre) === m || norm(g.id) === m).map(g => g.id) : [];
    return r.length ? r : porPrefijo(b.id);
  }
  function clasesDeJuego(j) {
    const asig = [...new Set(asignaciones.filter(a => a.juego === j.id).map(a => a.grupo))];
    if (asig.length) return asig;
    const r = porPrefijo(j.id);
    if (r.length) return r;
    return [...new Set((j.bancos || []).flatMap(id => { const b = bancos.find(x => x.id === id); return b ? claseDirectaBanco(b) : []; }))];
  }
  function clasesDeBanco(b) {
    const r = claseDirectaBanco(b);
    if (r.length) return r;
    return [...new Set(juegos.filter(j => (j.bancos || []).includes(b.id)).flatMap(clasesDeJuego))];
  }
  const deLaClase = (clases, g) => !clases.length || clases.includes(g);

  // Los exámenes de una clase, cada uno en su columna
  function examenesDe(g) {
    return juegos.map(j => {
      const a = asignaciones.find(x => x.juego === j.id && x.grupo === g);
      if (a) return { j, a, fase: ventana(a) === 'cerrado' || a.notas_publicadas ? 'hecho' : 'marcha' };
      if (asignaciones.some(x => x.juego === j.id)) return null;          // está puesto solo a otras clases
      const clases = clasesDeJuego(j);
      return deLaClase(clases, g) ? { j, a: null, fase: 'prep', sinClase: !clases.length } : null;
    }).filter(Boolean);
  }
  const cuantos = g => examenesDe(g).length;

  /* ---------- lo pendiente (para el Resumen de la clase) ---------- */
  function pendientes(g) {
    const out = [];
    for (const x of examenesDe(g)) {
      const n = x.a ? hechosAsig(x.a.id) : 0;
      if (x.fase === 'hecho' && !x.a.notas_publicadas && n) out.push({ texto: '«' + x.j.titulo + '»: ' + veces(n) + ' y las notas siguen ocultas.', boton: 'Ver y publicar', accion: () => abrirResultados(x.a.id) });
      else if (x.fase === 'marcha' && ventana(x.a) === 'abierto') out.push({ texto: '«' + x.j.titulo + '» está abierto ahora (' + veces(n) + ').', boton: 'Seguir en vivo', accion: () => abrirResultados(x.a.id) });
      else if (x.fase === 'prep' && !x.sinClase) out.push({ texto: '«' + x.j.titulo + '» está preparado pero no está puesto a la clase.', boton: 'Ponerlo', accion: () => { P.irA('examenes'); formAsignar(x.j, g); } });
    }
    return out;
  }
  function abrirResultados(id) { P.f.asignacion = id; P.f.vista = 'examen'; P.f.sec = 'examenes'; tab = 'alumnos'; P.pintar(); window.scrollTo({ top: 0 }); }

  /* ---------- EXÁMENES de la clase: tres columnas ---------- */
  const COLUMNAS = [
    ['prep', '1 · Preparando', 'Creado, pero ningún alumno lo ve todavía.'],
    ['marcha', '2 · En marcha', 'Puesto a la clase: abierto o programado.'],
    ['hecho', '3 · Terminados', 'Cerrado o con las notas publicadas.']
  ];
  function pintarSeccion(g) {
    const xs = examenesDe(g);
    let h = P.cabecera('Exámenes', 'Cada examen pasa por tres columnas. Lo que se puede borrar lleva su botón; lo que no, dice por qué y qué hacer.',
      '<button class="btn" id="bRecargar">' + icono('actualizar') + ' Actualizar</button>' +
      '<button class="btn pri" id="bNuevoExamen">' + icono('mas') + ' Nuevo examen</button>');
    h += '<div class="msg-ex" id="msgEx"></div>';
    if (!bancos.length) h += '<div class="aviso-examen">Para crear un examen primero hace falta un banco de preguntas. <button class="btn" data-ir="bancos">' + icono('banco') + ' Ir a Bancos</button></div>';
    h += '<div class="columnas-ex">' + COLUMNAS.map(([fase, tit, ayuda]) => {
      const mias = xs.filter(x => x.fase === fase);
      return '<section class="col-ex" data-fase="' + fase + '"><div class="col-cab"><h2>' + tit + ' <span class="cuenta">' + mias.length + '</span></h2><p>' + ayuda + '</p></div>' +
        (mias.length ? mias.map(x => tarjeta(x, g)).join('') : '<div class="vacio">Ninguno.</div>') + '</section>';
    }).join('') + '</div>';
    P.app.innerHTML = h;
    $('#bRecargar').onclick = () => P.recargar();
    $('#bNuevoExamen').onclick = () => formJuego('nuevo', null, g);
    enlazarTarjetas(g);
  }
  function tarjeta(x, g) {
    const { j, a, fase } = x, r = j.reglas || {}, n = hechos(j.id), nA = a ? hechosAsig(a.id) : 0;
    const titBancos = (j.bancos || []).map(id => (bancos.find(b => b.id === id) || { titulo: id }).titulo).join(', ');
    const lineas = [
      (r.preguntas || '—') + ' preguntas · ' + (r.tiempo_min || '—') + ' min · ' + (PENAL[r.penalizacion || 0] || 'cada fallo resta ' + r.penalizacion),
      'Banco' + ((j.bancos || []).length > 1 ? 's' : '') + ': ' + titBancos
    ];
    if (a) {
      lineas.push((a.desde ? 'Desde ' + P.fmtFecha(a.desde) + ' · ' : '') + (a.hasta ? 'último momento para empezar: ' + P.fmtFecha(a.hasta) : 'sin fecha límite') + ' · ' + a.intentos + (a.intentos === 1 ? ' intento por alumno' : ' intentos por alumno'));
      lineas.push(usosAsig ? (nA ? veces(nA) + ' hechos en esta clase' : 'Nadie lo ha empezado todavía') : '');
    }
    const otras = asignaciones.filter(y => y.juego === j.id && y.grupo !== g).map(y => nombreGrupo(y.grupo));
    if (otras.length) lineas.push('También puesto a ' + otras.join(', '));
    const chipTxt = fase === 'prep' ? (x.sinClase ? 'Sin clase todavía' : 'Sin poner · nadie lo ve')
      : fase === 'marcha' ? ROTULO[ventana(a)] : (a.notas_publicadas ? 'Notas publicadas' : 'Notas ocultas');
    const chipCls = fase === 'prep' ? 'gris' : fase === 'marcha' ? (ventana(a) === 'abierto' ? 'verde' : 'azul') : (a.notas_publicadas ? 'verde' : 'ambar');
    const btn = (attr, val, texto, cls = '', extra = '') => '<button class="btn ' + cls + '" ' + attr + '="' + esc(val) + '"' + extra + '>' + texto + '</button>';
    const editar = btn('data-ex-editar', j.id, icono('lapiz') + ' Editar', '', n ? ' disabled title="Ya hay intentos: no se puede cambiar. Usa Duplicar."' : '');
    const duplicar = btn('data-ex-duplicar', j.id, icono('copiar') + ' Duplicar');
    let acc = '', borrar = '';
    if (fase === 'prep') {
      acc = btn('data-ex-poner', j.id, 'Poner a ' + esc(nombreGrupo(g)), 'pri') + editar + duplicar;
      borrar = !n ? btn('data-ex-borrar', j.id, icono('papelera') + ' Borrar examen', 'peligro')
        : motivo('Ya tiene ' + veces(n) + ' en otra clase: no se borra (son notas).');
    } else {
      acc = btn('data-ex-res', a.id, 'Resultados', 'pri') +
        (fase === 'hecho' ? btn('data-ex-publicar', a.id, a.notas_publicadas ? 'Ocultar notas' : 'Publicar notas') : '') +
        btn('data-ex-enlace', enlaceExamen(j.id), icono('enlace') + ' Enlace') +
        (fase === 'marcha' && ventana(a) === 'abierto' ? btn('data-ex-cerrar', a.id, 'Cerrar ya') : '') +
        editar + duplicar;
      borrar = !nA ? btn('data-ex-quitar', a.id, icono('cerrar') + ' Quitar de ' + esc(nombreGrupo(g)), 'peligro') +
          '<span class="dato-p">Vuelve a «Preparando»; desde allí se puede borrar.</span>'
        : motivo('Tiene ' + veces(nA) + ': no se quita ni se borra (son notas). Para repetirlo, Duplicar.');
    }
    return '<article class="ex-card" data-juego="' + esc(j.id) + '" data-fase="' + fase + '">' +
      '<div class="ex-tit"><b>' + esc(j.titulo) + '</b><span class="chip-estado ' + chipCls + '">' + esc(chipTxt) + '</span></div>' +
      '<div class="ex-meta">' + lineas.filter(Boolean).map(l => '<div>' + esc(l) + '</div>').join('') + '<div class="id-ex">ID: ' + esc(j.id) + '</div></div>' +
      '<div class="ex-acc">' + acc + '</div><div class="ex-borrar">' + borrar + '</div></article>';
  }
  const motivo = t => '<div class="motivo">' + icono('candado') + '<span>' + esc(t) + '</span></div>';
  function enlazarTarjetas(g) {
    const on = (sel, fn) => P.app.querySelectorAll(sel).forEach(b => b.onclick = () => { if (!b.disabled) fn(b); });
    on('[data-ir]', b => P.irA(b.dataset.ir));
    on('[data-ex-res]', b => abrirResultados(+b.dataset.exRes));
    on('[data-ex-enlace]', b => P.copiar(b, b.dataset.exEnlace));
    on('[data-ex-editar]', b => formJuego('editar', juegoDe(b.dataset.exEditar), g));
    on('[data-ex-duplicar]', b => formJuego('duplicar', juegoDe(b.dataset.exDuplicar), g));
    on('[data-ex-poner]', b => formAsignar(juegoDe(b.dataset.exPoner), g));
    on('[data-ex-cerrar]', b => cerrarYa(asignaciones.find(a => a.id === +b.dataset.exCerrar)));
    on('[data-ex-quitar]', b => quitar(asignaciones.find(a => a.id === +b.dataset.exQuitar)));
    on('[data-ex-publicar]', b => publicarAsig(asignaciones.find(a => a.id === +b.dataset.exPublicar)));
    on('[data-ex-borrar]', b => borrarJuego(juegoDe(b.dataset.exBorrar)));
  }
  async function trasCambio(g, texto) { await cargar(); P.cerrarModal(); pintarSeccion(g); aviso($('#msgEx'), texto); }

  /* ---------- crear, editar o duplicar un examen (en una ventana) ---------- */
  const nuevoId = id => { let n = id.replace(/-copia\d*$/, '') + '-copia', k = 1; while (juegos.some(x => x.id === n)) n = id.replace(/-copia\d*$/, '') + '-copia' + (++k); return n.slice(0, 60); };
  function formJuego(modo, j, g) {
    const r = (j && j.reglas) || {}, editando = modo === 'editar';
    const mios = bancos.filter(b => deLaClase(clasesDeBanco(b), g)), otros = bancos.filter(b => !mios.includes(b));
    const check = b => '<label><input type="checkbox" class="jBanco" value="' + esc(b.id) + '"' + (j && (j.bancos || []).includes(b.id) ? ' checked' : '') + '> ' + esc(b.titulo) +
      (nItems ? ' <span class="dato-p">(' + (nItems[b.id] || 0) + ' preg.)</span>' : '') + '</label>';
    const titulo = editando ? 'Editar «' + j.titulo + '»' : modo === 'duplicar' ? 'Copia de «' + j.titulo + '»' : 'Nuevo examen · ' + nombreGrupo(g);
    const html = (!bancos.length ? '<div class="vacio">Primero sube un banco (sección Bancos).</div>' :
      '<form id="fJuego" class="form-ex">' +
      '<div class="msg-ex bien" id="avisoEdicion">' + (editando ? 'Editando «' + esc(j.titulo) + '». Cambia lo que quieras y pulsa «Guardar cambios».'
        : modo === 'duplicar' ? 'Copia de «' + esc(j.titulo) + '»: cambia el ID (y lo que quieras) y pulsa «Crear examen».'
        : 'Se crea en «Preparando»: ningún alumno lo verá hasta que lo pongas a la clase.') + '</div>' +
      '<div class="rejilla-form">' +
        '<div class="campo"><label for="jTitulo">TÍTULO</label><input id="jTitulo" required placeholder="Examen U1 · Python" autocomplete="off"></div>' +
        '<div class="campo"><label for="jId">ID (va en el enlace)</label><input id="jId" required pattern="[a-z0-9][a-z0-9_-]{0,59}" placeholder="' + esc(g.toLowerCase()) + '-u1-python" autocomplete="off"></div>' +
        '<div class="campo campo-ancho"><label>BANCOS</label><div class="checks">' + mios.map(check).join('') +
          (otros.length ? '<details' + (j && (j.bancos || []).some(id => otros.some(b => b.id === id)) ? ' open' : '') + '><summary>Bancos de otras clases o sin clase (' + otros.length + ')</summary>' + otros.map(check).join('') + '</details>' : '') + '</div></div>' +
        '<div class="campo"><label for="jPreg">PREGUNTAS</label><input id="jPreg" type="number" min="1" max="100" value="20"></div>' +
        '<div class="campo"><label for="jMin">MINUTOS</label><input id="jMin" type="number" min="1" max="300" value="30"></div>' +
        '<div class="campo"><label for="jPen">CADA FALLO</label><select id="jPen"><option value="0">No resta</option><option value="0.25">Resta ¼ de acierto</option><option value="0.33">Resta ⅓ de acierto</option><option value="0.5">Resta ½ acierto</option><option value="1">Resta un acierto</option></select></div>' +
        '<div class="campo"><label for="jEq">REPARTO</label><select id="jEq"><option value="tema">Equilibrado por temas</option><option value="ninguno">Al azar</option></select></div>' +
      '</div><div class="msg-ex" id="msgJuego"></div>' +
      '<div class="fila-acc"><button type="button" class="btn" id="bCancelarEdicion">Cancelar</button><button class="btn pri" id="bCrearJuego">' + (editando ? 'Guardar cambios' : 'Crear examen') + '</button></div></form>');
    const cuerpo = P.abrirModal(titulo, html);
    if (!$('#fJuego')) return;
    if (j) {
      $('#jTitulo').value = editando ? j.titulo : j.titulo + ' (copia)';
      $('#jId').value = editando ? j.id : nuevoId(j.id);
      $('#jPreg').value = r.preguntas || 20; $('#jMin').value = r.tiempo_min || 30;
      const opt = [...$('#jPen').options].find(o => Number(o.value) === Number(r.penalizacion || 0)); $('#jPen').value = opt ? opt.value : '0';
      $('#jEq').value = r.equilibrar === 'ninguno' ? 'ninguno' : 'tema';
    } else {
      $('#jId').value = g.toLowerCase().replace(/[^a-z0-9_-]/g, '') + '-';
      if (mios.length === 1) cuerpo.querySelector('.jBanco').checked = true;
    }
    $('#jId').readOnly = editando;
    $('#bCancelarEdicion').onclick = () => P.cerrarModal();
    $('#fJuego').onsubmit = e => { e.preventDefault(); crearJuego(editando, g); };
    (editando ? $('#jTitulo') : modo === 'duplicar' ? $('#jId') : $('#jTitulo')).focus();
  }
  async function crearJuego(editando, g) {
    const msg = $('#msgJuego'), seleccion = [...document.querySelectorAll('#fJuego .jBanco:checked')].map(x => x.value);
    if (!seleccion.length) return aviso(msg, 'Elige al menos un banco.', true);
    const juego = { id: $('#jId').value.trim(), modo: 'examen', titulo: $('#jTitulo').value.trim(), bancos: seleccion,
      reglas: { preguntas: +$('#jPreg').value, tiempo_min: +$('#jMin').value, penalizacion: +$('#jPen').value, equilibrar: $('#jEq').value } };
    try {
      const r = await rpc('profe_crear_juego', { p_juego: juego });
      await trasCambio(g, editando ? 'Examen «' + r.juego + '» guardado: ' + r.reglas.preguntas + ' preguntas, ' + r.reglas.tiempo_min + ' minutos. Si ya estaba puesto a una clase, sigue puesto.'
        : 'Examen «' + r.juego + '» creado: ' + r.reglas.preguntas + ' preguntas, ' + r.reglas.tiempo_min + ' minutos. Está en «Preparando»: pulsa «Poner a ' + nombreGrupo(g) + '» cuando quieras que lo vean.');
    } catch (e) { if (noEs401(e)) aviso(msg, errorLegible(e), true); }
  }

  /* ---------- ponerlo a la clase (en una ventana) ---------- */
  function formAsignar(j, g) {
    const html = '<form id="fAsignar" class="form-ex">' +
      '<p class="dato-p">Los alumnos de ' + esc(nombreGrupo(g)) + ' lo verán al entrar con su código en este enlace:<br><b class="enlace-ex">' + esc(enlaceExamen(j.id)) + '</b></p>' +
      '<div class="rejilla-form">' +
        '<div class="campo"><label for="aInt">INTENTOS POR ALUMNO</label><input id="aInt" type="number" min="1" max="10" value="1"></div>' +
        '<div class="campo"><label>FECHAS</label><div class="checks"><label><input type="checkbox" id="aFechas"> Limitar por fechas (si no, abierto hasta que lo cierres)</label></div></div>' +
        '<div class="campo campo-fecha" hidden><label for="aDesde">SE ABRE</label><input id="aDesde" type="datetime-local"></div>' +
        '<div class="campo campo-fecha" hidden><label for="aHasta">ÚLTIMO MOMENTO PARA EMPEZAR</label><input id="aHasta" type="datetime-local"></div>' +
        '<div class="campo campo-ancho"><label>SOLUCIONES</label><div class="checks"><label><input type="checkbox" id="aSol"> Enseñar la revisión cuando publique las notas</label></div></div>' +
      '</div><div class="msg-ex" id="msgAsignar"></div>' +
      '<div class="fila-acc"><button type="button" class="btn" id="bCancelarAsig">Cancelar</button><button class="btn pri" id="bAsignar">Poner a ' + esc(nombreGrupo(g)) + '</button></div></form>';
    P.abrirModal('Poner «' + j.titulo + '» a ' + nombreGrupo(g), html);
    $('#bCancelarAsig').onclick = () => P.cerrarModal();
    // Las fechas solo existen si se marca la casilla (un campo de fecha vacío se ve «relleno» en Safari y confunde)
    $('#aFechas').onchange = () => {
      const on = $('#aFechas').checked;
      document.querySelectorAll('#fAsignar .campo-fecha').forEach(c => { c.hidden = !on; });
      if (on) {
        const local = d => { const p2 = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes()); };
        const ahora = new Date(); ahora.setSeconds(0, 0);
        if (!$('#aDesde').value) $('#aDesde').value = local(ahora);
        if (!$('#aHasta').value) $('#aHasta').value = local(new Date(ahora.getTime() + 2 * 3600e3));
      }
    };
    $('#fAsignar').onsubmit = async e => {
      e.preventDefault();
      const iso = v => (v ? new Date(v).toISOString() : null);
      const conFechas = $('#aFechas').checked;          // sin marcar = sin límite de fechas (siempre abierto)
      const args = { p_juego: j.id, p_grupo: g, p_desde: conFechas ? iso($('#aDesde').value) : null, p_hasta: conFechas ? iso($('#aHasta').value) : null, p_intentos: +$('#aInt').value, p_mostrar_soluciones: $('#aSol').checked };
      try {
        await rpc('profe_asignar', args);
        await trasCambio(g, 'Hecho: «' + j.titulo + '» ya está en marcha en ' + nombreGrupo(g) + '. Pasa este enlace a los alumnos: ' + enlaceExamen(j.id));
      } catch (err) { if (noEs401(err)) aviso($('#msgAsignar'), errorLegible(err), true); }
    };
    $('#aInt').focus();
  }

  /* ---------- cerrar, quitar, borrar, publicar ---------- */
  async function cerrarYa(a) {
    const j = juegoDe(a.juego);
    if (!await P.confirmar('¿Cerrar «' + j.titulo + '» en ' + nombreGrupo(a.grupo) + '? Nadie más podrá empezarlo; quien ya lo esté haciendo puede terminar. Pasa a «Terminados».', 'Cerrar', false)) return;
    try {
      await rpc('profe_asignar', { p_juego: a.juego, p_grupo: a.grupo, p_desde: a.desde || null, p_hasta: new Date().toISOString(), p_intentos: a.intentos, p_mostrar_soluciones: !!a.mostrar_soluciones });
      await trasCambio(a.grupo, '«' + j.titulo + '» cerrado. Cuando quieras, publica las notas desde «Terminados».');
    } catch (e) { if (noEs401(e)) aviso($('#msgEx'), errorLegible(e), true); }
  }
  async function quitar(a) {
    const j = juegoDe(a.juego);
    if (!await P.confirmar('¿Quitar «' + j.titulo + '» de ' + nombreGrupo(a.grupo) + '? Los alumnos dejarán de verlo. El examen no se borra: vuelve a «Preparando».', 'Quitar')) return;
    try { await rpc('profe_borrar_asignacion', { p_id: a.id }); await trasCambio(a.grupo, '«' + j.titulo + '» ya no está puesto a ' + nombreGrupo(a.grupo) + '.'); }
    catch (e) { if (noEs401(e)) aviso($('#msgEx'), errorLegible(e), true); }
  }
  async function borrarJuego(j) {
    const g = P.grupoActual().id;
    if (!await P.confirmar('¿Borrar el examen «' + j.titulo + '»? Los bancos de preguntas no se borran. No se puede deshacer.', 'Borrar')) return;
    try { await rpc('profe_borrar_juego', { p_id: j.id }); await trasCambio(g, 'Examen «' + j.titulo + '» borrado.'); }
    catch (e) { if (noEs401(e)) aviso($('#msgEx'), errorLegible(e), true); }
  }
  async function publicarAsig(a) {
    const j = juegoDe(a.juego), publicar = !a.notas_publicadas;
    const texto = publicar ? '¿Publicar las notas de «' + j.titulo + '»? Los alumnos de ' + nombreGrupo(a.grupo) + ' podrán ver la suya cuando entren.' : '¿Ocultar otra vez las notas? Dejarán de verlas.';
    if (!await P.confirmar(texto, publicar ? 'Publicar' : 'Ocultar', false)) return;
    try { await rpc('profe_publicar_notas', { p_asignacion: a.id, p_publicar: publicar }); a.notas_publicadas = publicar; pintarSeccion(a.grupo); aviso($('#msgEx'), publicar ? 'Notas publicadas.' : 'Notas ocultas otra vez.'); }
    catch (e) { if (noEs401(e)) aviso($('#msgEx'), errorLegible(e), true); }
  }

  /* ---------- BANCOS de la clase ---------- */
  function pintarBancos(g) {
    const mios = bancos.filter(b => deLaClase(clasesDeBanco(b), g));
    let h = P.cabecera('Bancos de preguntas', 'Las preguntas con sus soluciones, para los exámenes y el directo. Elige el archivo <b>.json</b> en tu ordenador: solo viaja al servidor, nunca al repositorio público. ' +
      'Si subes un banco con el mismo id que uno que ya está, lo reemplaza (nueva versión).',
      '<button class="btn pri" id="bSubirBanco">' + icono('subir') + ' Subir banco (.json)</button><input type="file" id="iBanco" accept=".json,application/json" hidden>');
    h += '<div class="msg-ex" id="msgBanco"></div>';
    h += '<section id="secBancos" class="lista-filas">' + (mios.length ? mios.map(b => {
      const usan = juegos.filter(j => (j.bancos || []).includes(b.id));
      const conIntentos = usan.filter(j => hechos(j.id));
      const sinClase = !clasesDeBanco(b).length;
      const meta = [esc(b.id), 'versión ' + b.version, nItems ? (nItems[b.id] || 0) + ' preguntas' : ''].filter(Boolean).join(' · ');
      const quien = usan.length ? 'Lo usa' + (usan.length > 1 ? 'n' : '') + ': ' + usan.map(j => '«' + esc(j.titulo) + '»').join(', ') : 'No lo usa ningún examen.';
      const derecha = !usan.length ? '<button class="btn peligro" data-borrar-banco="' + esc(b.id) + '">' + icono('papelera') + ' Borrar</button>'
        : motivo(conIntentos.length ? 'Lo usa «' + conIntentos[0].titulo + '», que ya tiene intentos: no se puede borrar.'
          : 'Para borrarlo, borra antes ' + (usan.length > 1 ? 'esos exámenes' : '«' + usan[0].titulo + '»') + ' (en Exámenes).');
      return '<div class="fila-item fila-banco" data-banco="' + esc(b.id) + '"><div class="fi-txt"><b>' + esc(b.titulo) + '</b>' + (sinClase ? ' <span class="chip-estado gris">Sin clase</span>' : '') +
        '<div class="dato-p">' + meta + '</div><div class="dato-p">' + quien + '</div></div><div class="fi-acc">' + derecha + '</div></div>';
    }).join('') : '<div class="vacio">Esta clase todavía no tiene bancos.</div>') + '</section>';
    P.app.innerHTML = h;
    $('#bSubirBanco').onclick = () => $('#iBanco').click();
    $('#iBanco').onchange = () => { const a = $('#iBanco').files[0]; $('#iBanco').value = ''; if (a) subirBanco(a, g); };
    P.app.querySelectorAll('[data-borrar-banco]').forEach(b => b.onclick = () => borrarBanco(b.dataset.borrarBanco, g));
  }
  async function subirBanco(archivo, g) {
    const msg = $('#msgBanco');
    let banco;
    try { banco = JSON.parse((await archivo.text()).replace(/^﻿/, '')); }
    catch (e) { return aviso(msg, 'El archivo no es un JSON válido.', true); }
    banco = aFormato2(banco);
    const problemas = validarBanco(banco);
    if (problemas.length) return aviso(msg, ['El banco tiene problemas, no se ha subido nada:', ...problemas.slice(0, 8), problemas.length > 8 ? '… y ' + (problemas.length - 8) + ' más.' : ''], true);
    if (!banco.materia) banco.materia = nombreGrupo(g);       // sin materia, el banco queda en la clase desde la que se sube
    const porTipo = {}; banco.preguntas.forEach(q => { porTipo[q.tipo] = (porTipo[q.tipo] || 0) + 1; });
    const resumen = Object.entries(porTipo).map(([t, n]) => n + ' ' + (NOMBRES_TIPO[t] || t).toLowerCase()).join(', ');
    const previo = bancos.find(b => b.id === banco.id);
    if (!await P.confirmar((previo ? 'Ya existe el banco «' + banco.id + '»: se REEMPLAZARÁ por esta versión. ' : '') + '¿Subir «' + banco.titulo + '» con ' + banco.preguntas.length + ' preguntas (' + resumen + ')? Quedará en ' + banco.materia + '.', 'Subir', false)) return;
    try {
      const r = await rpc('profe_subir_banco', { p_banco: banco });
      await cargar(); pintarBancos(g);
      aviso($('#msgBanco'), 'Banco «' + r.banco + '» subido: ' + r.items + ' preguntas (versión ' + r.version + ').');
    } catch (e) { if (noEs401(e)) aviso(msg, errorLegible(e), true); }
  }
  async function borrarBanco(id, g) {
    if (!await P.confirmar('¿Borrar el banco «' + id + '» con todas sus preguntas? No se puede deshacer.')) return;
    try { await rpc('profe_borrar_banco', { p_id: id }); await cargar(); pintarBancos(g); aviso($('#msgBanco'), 'Banco «' + id + '» borrado.'); }
    catch (e) { if (noEs401(e)) aviso($('#msgBanco'), errorLegible(e), true); }
  }

  /* ---------- resultados de un examen ---------- */
  async function pintarResultados() {
    const id = P.f.asignacion, a = asignaciones.find(x => x.id === id);
    if (!a) { P.f.vista = null; return P.pintar(); }
    P.app.innerHTML = '<div class="cargando">Cargando los resultados del examen…</div>';
    try { [res, est] = await Promise.all([rpc('profe_resultados', { p_asignacion: id }), rpc('profe_estadisticas_examen', { p_asignacion: id })]); }
    catch (e) { if (String(e) !== 'Error: 401') P.app.innerHTML = '<div class="vacio">No se han podido cargar los resultados (' + esc(e.message) + ').</div>'; return; }
    if (!res.ok) { P.app.innerHTML = '<div class="vacio">Esta asignación ya no existe.</div>'; return; }
    dibujarResultados();
  }
  function filas() {
    const a = res.asignacion;
    const porAl = {}; res.partidas.forEach(p => (porAl[p.alumno] = porAl[p.alumno] || []).push(p));
    return P.alumnos().filter(x => x.grupo === a.grupo && x.activo).map(al => {
      const ps = porAl[al.id] || [], ult = ps[ps.length - 1];
      return { id: al.id, num: P.numDe(al.id), nombre: P.nombreDe(al.id), ps, ult,
        estado: ult ? ult.estado : 'sin_empezar', nota: ult && ult.nota != null ? Number(ult.nota) : null, aciertos: ult ? ult.aciertos : null, total: ult ? ult.total : null,
        seg: ult ? ult.segundos : null, salidas: ult ? ult.eventos.salidas : null, fuera: ult ? ult.eventos.segundos_fuera : null, recargas: ult ? ult.eventos.recargas : null };
    });
  }
  function dibujarResultados() {
    const a = res.asignacion, fs = filas(), j = juegoDe(a.juego);
    const hechos = fs.filter(x => x.estado === 'entregada' || x.estado === 'caducada'), enCurso = fs.filter(x => x.estado === 'en_curso');
    const conSalidas = fs.filter(x => x.salidas > 0).length;
    let h = P.volver('examenes') +
      '<div class="filtros"><div class="campo"><label>EXAMEN</label><div class="valor-ex"><b>' + esc(a.titulo) + '</b> · ' + esc(a.grupo) + ' · ' + esc(ROTULO[ventana(a)]) + '</div></div>' +
      '<span class="espacio"></span><button class="btn" id="bRecargarEx">'+icono("actualizar")+' Actualizar</button><button class="btn pri" id="bExcelEx">'+icono("bajar")+' Descargar para Excel</button></div>';
    h += '<div class="banda-notas ' + (a.notas_publicadas ? 'pub' : '') + '"><span>' + (a.notas_publicadas ? icono('ok') + ' Los alumnos YA ven su nota.' : icono('aviso') + ' Los alumnos todavía NO ven su nota.') + '</span>' +
      '<button class="btn ' + (a.notas_publicadas ? '' : 'pri') + '" id="bPublicar">' + (a.notas_publicadas ? 'Ocultar las notas' : 'Publicar las notas') + '</button></div>';
    h += P.barraNombres(a.grupo);
    h += '<div class="resumen">' +
      '<div class="regla"><span class="g">' + hechos.length + '<small style="font-size:16px;color:var(--mut)">/' + fs.length + '</small></span><p>han entregado</p></div>' +
      '<div class="regla"><span class="g">' + (hechos.length ? P.fmtNotaTxt(P.media(hechos.map(x => x.nota))) : '—') + '</span><p>nota media</p></div>' +
      '<div class="regla"><span class="g">' + enCurso.length + '</span><p>lo están haciendo</p></div>' +
      '<div class="regla"><span class="g" style="color:' + (conSalidas ? 'var(--ambar)' : 'inherit') + '">' + conSalidas + '</span><p>salieron de la pestaña</p></div>' +
      '<div class="regla"><span class="g">' + (j.reglas.tiempo_min || '—') + '<small style="font-size:16px;color:var(--mut)"> min</small></span><p>de tiempo</p></div></div>';
    h += '<div class="tabs"><button data-t="alumnos" class="' + (tab === 'alumnos' ? 'on' : '') + '">ALUMNOS</button><button data-t="preguntas" class="' + (tab === 'preguntas' ? 'on' : '') + '">PREGUNTAS</button></div><div id="vistaEx"></div>';
    P.app.innerHTML = h;
    P.enlazarVolver();
    $('#bRecargarEx').onclick = () => pintarResultados();
    $('#bExcelEx').onclick = () => exportar(fs);
    $('#bPublicar').onclick = publicar;
    P.conectarNombres();
    P.app.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; dibujarResultados(); });
    if (tab === 'preguntas') vistaPreguntas(); else vistaAlumnos(fs);
  }
  async function publicar() {
    const a = res.asignacion, publicar = !a.notas_publicadas;
    const texto = publicar ? '¿Publicar las notas de «' + a.titulo + '»? Los alumnos de ' + a.grupo + ' podrán ver la suya cuando entren.' : '¿Ocultar otra vez las notas? Dejarán de verlas.';
    if (!await P.confirmar(texto, publicar ? 'Publicar' : 'Ocultar', false)) return;
    try {
      await rpc('profe_publicar_notas', { p_asignacion: a.id, p_publicar: publicar });
      const fila = asignaciones.find(x => x.id === a.id); if (fila) fila.notas_publicadas = publicar;
      a.notas_publicadas = publicar; dibujarResultados();
    } catch (e) { if (String(e) !== 'Error: 401') alert('No se ha podido cambiar: ' + errorLegible(e)); }
  }

  const COLS = [['num', 'Nº'], ['nombre', 'Nombre'], ['estado', 'Estado'], ['nota', 'Nota'], ['aciertos', 'Aciertos'], ['seg', 'Tiempo'], ['salidas', 'Salidas'], ['fuera', 'Fuera (s)'], ['recargas', 'Recargas']];
  function vistaAlumnos(fs) {
    const c = orden.col, s = orden.asc ? 1 : -1;
    fs.sort((x, y) => { let p = x[c], q = y[c]; if (p == null || p === '') return 1; if (q == null || q === '') return -1; return (typeof p === 'string' ? p.localeCompare(q, 'es') : p - q) * s; });
    const hayNombres = fs.some(x => x.nombre);
    const nota = x => x.nota == null ? '—' : P.fmtNota(x.nota);
    const estado = x => '<span class="estado-ex e-' + x.estado + '">' + esc(x.estado === 'sin_empezar' ? 'Sin empezar' : ESTADO[x.estado]) + (x.ps.length > 1 ? ' · intento ' + x.ult.intento : '') + '</span>';
    const salidas = x => x.salidas ? '<span class="salidas">' + x.salidas + '</span>' : (x.ult ? '0' : '—');
    let h = '<div class="tabla-wrap"><table class="datos"><thead><tr>' +
      COLS.filter(([k]) => hayNombres || k !== 'nombre').map(([k, t]) => '<th data-c="' + k + '" class="' + (k === c ? 'orden' + (orden.asc ? ' asc' : '') : '') + '">' + t + '</th>').join('') + '</tr></thead><tbody>' +
      fs.map(x => '<tr data-id="' + esc(x.id) + '" class="' + (x.ult ? '' : 'sin') + '"><td class="num">' + esc(x.num) + '</td>' + (hayNombres ? '<td>' + (esc(x.nombre) || '<span style="color:var(--mut)">¿?</span>') + '</td>' : '') +
        '<td>' + estado(x) + '</td><td>' + nota(x) + '</td><td>' + (x.ult && x.total != null ? x.aciertos + '/' + x.total : '—') + '</td><td>' + (x.seg == null ? '—' : P.fmtSeg(x.seg)) + '</td><td>' + salidas(x) + '</td><td>' + (x.fuera ? x.fuera : (x.ult ? '0' : '—')) + '</td><td>' + (x.recargas == null ? '—' : x.recargas) + '</td></tr>').join('') +
      '</tbody></table></div>';
    h += '<div class="lista-movil">' + fs.map(x => '<button class="al-card' + (x.ult ? '' : ' sin') + '" data-id="' + esc(x.id) + '"><span class="num">' + esc(x.num) + '</span><span class="al-nom">' + (esc(x.nombre) || 'Nº ' + esc(x.num)) +
      '<small>' + (x.estado === 'sin_empezar' ? 'sin empezar' : ESTADO[x.estado].toLowerCase()) + (x.salidas ? ' · salió ' + x.salidas + (x.salidas === 1 ? ' vez' : ' veces') : '') + '</small></span>' + (x.nota == null ? '' : P.fmtNota(x.nota)) + '</button>').join('') + '</div>';
    h += '<p class="dato-p">Pulsa un alumno para ver su examen pregunta a pregunta, sus salidas de pestaña, o anular su intento.</p>';
    $('#vistaEx').innerHTML = h;
    $('#vistaEx').querySelectorAll('th').forEach(th => th.onclick = () => { const k = th.dataset.c; orden = { col: k, asc: orden.col === k ? !orden.asc : (k === 'num' || k === 'nombre') }; dibujarResultados(); });
    $('#vistaEx').querySelectorAll('tbody tr, .al-card').forEach(el => el.onclick = () => abrirDetalle(el.dataset.id));
  }

  function abrirDetalle(id) {
    const x = filas().find(r => r.id === id); if (!x) return;
    const enun = Object.fromEntries((est.preguntas || []).map(q => [q.clave, q.enun]));
    const cuerpo = !x.ps.length ? '<div class="vacio">Todavía no ha empezado este examen.</div>' :
      [...x.ps].reverse().map(p => {
        const ev = p.eventos;
        return '<div class="intento" data-partida="' + esc(p.partida) + '"><div class="cab-i">' + (p.nota != null ? P.fmtNota(Number(p.nota)) : '<span class="estado-ex e-en_curso">En curso</span>') +
          '<span class="fecha">Intento ' + p.intento + ' · ' + esc(ESTADO[p.estado]) + ' · ' + esc(P.fmtFecha(p.terminada || p.empezada)) + '</span>' +
          '<span class="dato-p">' + (p.total != null ? p.aciertos + '/' + p.total + ' bien · ' : '') + (p.segundos != null ? P.fmtSeg(p.segundos) : 'sin terminar') + '</span>' +
          '<button class="btn peligro" data-anular="' + esc(p.partida) + '">Anular intento</button></div>' +
          '<div class="eventos-ex ' + (ev.salidas ? 'alerta' : '') + '">' + (ev.salidas || ev.recargas || ev.sin_red
            ? (ev.salidas ? '⚠ Salió de la pestaña ' + ev.salidas + (ev.salidas === 1 ? ' vez' : ' veces') + ' (' + ev.segundos_fuera + ' s fuera). ' : '') + (ev.recargas ? 'Recargó la página ' + ev.recargas + '. ' : '') + (ev.sin_red ? 'Perdió la conexión ' + ev.sin_red + '.' : '')
            : 'Sin salidas de pestaña ni incidencias.') + '</div>' +
          '<div class="cronologia" data-crono="' + esc(p.partida) + '"></div>' +
          '<div class="mapa">' + p.respuestas.map((r, k) => '<button class="' + (!r.respondida ? 'blanco' : r.ok ? 'ok' : 'mal') + '" title="' + esc(enun[r.id] || r.id) + '">' + (k + 1) + '</button>').join('') + '</div>' +
          '<p class="leyenda-mapa">Verde = bien · rojo = mal · gris = en blanco. Pulsa para leer la pregunta.</p><div class="ver-p" hidden></div></div>';
      }).join('');
    const cuerpoEl = P.abrirModal('Nº ' + x.num + (x.nombre ? ' · ' + x.nombre.toUpperCase() : ''), cuerpo);
    cuerpoEl.querySelectorAll('.mapa button').forEach(b => b.onclick = () => {
      const caja = b.closest('.intento'), p = x.ps.find(z => z.partida === caja.dataset.partida), r = p.respuestas[[...caja.querySelectorAll('.mapa button')].indexOf(b)];
      caja.querySelectorAll('.mapa button').forEach(o => o.classList.toggle('on', o === b));
      const ver = caja.querySelector('.ver-p'); ver.hidden = false;
      const cab = '<b>' + esc(enun[r.id] || r.id) + '</b><div class="dato-p">' + (r.respondida ? (r.ok ? 'Acertó' : 'Falló') + (r.ms ? ' · tardó ' + P.fmtSeg(r.ms / 1000) : '') : 'La dejó en blanco') + '</div>';
      ver.innerHTML = cab;
      // Lo que puso el alumno, la respuesta correcta y el porqué: se leen del banco (el profesor tiene permiso)
      datosPregunta(r.id).then(d => {
        if (!d || !ver.isConnected || !b.classList.contains('on')) return;
        ver.innerHTML = cab + '<div class="resp-ex"><div><span class="et">CONTESTÓ</span> ' + (r.respondida ? esc(loQuePuso(d, r.dada)) : '<i>nada</i>') + '</div>' +
          '<div><span class="et">CORRECTA</span> ' + esc(laCorrecta(d)) + '</div>' + (d.sol ? '<div class="dato-p">' + esc(d.sol) + '</div>' : '') + '</div>';
      });
    });
    cuerpoEl.querySelectorAll('[data-anular]').forEach(b => b.onclick = () => anular(b.dataset.anular, x));
    cuerpoEl.querySelectorAll('[data-crono]').forEach(el => cargarCronologia(el));
  }

  /* La pregunta tal como está en el banco (con soluciones), para ver lo que contestó el alumno. Se guarda en memoria para no pedirla dos veces. */
  const cachePreguntas = {};
  async function datosPregunta(clave) {
    if (clave in cachePreguntas) return cachePreguntas[clave];
    const i = String(clave).indexOf('/');
    if (i < 1) return null;
    try {
      const f = await P.api('items?banco=eq.' + encodeURIComponent(clave.slice(0, i)) + '&id=eq.' + encodeURIComponent(clave.slice(i + 1)) + '&select=datos');
      return (cachePreguntas[clave] = f && f[0] ? f[0].datos : null);
    } catch (e) { return null; }
  }
  // dada = lo guardado: para opción múltiple es el índice ORIGINAL de la opción (no la posición en la que se la barajó al alumno)
  const loQuePuso = (d, dada) => d.tipo === 'opcion_multiple' ? String((d.ops || [])[dada] ?? dada)
    : d.tipo === 'verdadero_falso' ? (dada === true ? 'Verdadero' : dada === false ? 'Falso' : String(dada)) : String(dada);
  const laCorrecta = d => d.tipo === 'opcion_multiple' ? String((d.ops || [])[d.ok])
    : d.tipo === 'verdadero_falso' ? (d.ok ? 'Verdadero' : 'Falso')
    : d.tipo === 'numerica' ? String(d.valor).replace('.', ',') + (d.unidad ? ' ' + d.unidad : '') + (d.tolerancia ? ' (± ' + String(d.tolerancia).replace('.', ',') + ')' : '')
    : (d.aceptadas || []).join('  ·  ');

  /* Cronología de incidencias de una partida (salidas, vueltas, recargas, cortes de red), con la hora de cada una. Se lee de la tabla eventos: el profesor tiene permiso. */
  const CRONO = { salida: 'Salió de la pestaña', vuelta: 'Volvió', recarga: 'Recargó o reabrió la página', sin_red: 'Recuperó la conexión', otro: 'Otra incidencia' };
  async function cargarCronologia(el) {
    let filas;
    try { filas = await P.api('eventos?partida=eq.' + encodeURIComponent(el.dataset.crono) + '&select=tipo,momento,detalle&order=momento.asc&limit=500'); }
    catch (e) { return; }                                   // sin cronología no pasa nada: los totales ya están arriba
    if (!filas || !filas.length) return;
    el.innerHTML = '<details><summary>Ver cronología (' + filas.length + ' incidencias)</summary><ol class="linea-eventos">' + filas.map(f => {
      const seg = f.detalle && Number.isFinite(+f.detalle.segundos) ? +f.detalle.segundos : null;
      const hora = fecha(f.momento).toLocaleTimeString('es-ES');
      const foco = f.tipo === 'otro' && f.detalle && f.detalle.foco;     // foco perdido: la ventana seguía visible pero pulsó en otra
      const texto = foco ? (foco === 'perdido' ? 'Pulsó fuera de la ventana del examen' : 'Volvió a la ventana del examen' + (seg != null ? ' (' + seg + ' s fuera de foco)' : ''))
        : (CRONO[f.tipo] || f.tipo) + (seg != null ? (f.tipo === 'vuelta' ? ' (' + seg + ' s fuera)' : f.tipo === 'sin_red' ? ' (' + seg + ' s sin conexión)' : '') : '');
      return '<li class="ev-' + esc(foco ? 'foco' : f.tipo) + '"><time>' + esc(hora) + '</time> ' + esc(texto) + '</li>';
    }).join('') + '</ol></details>';
    const nFoco = filas.filter(f => f.tipo === 'otro' && f.detalle && f.detalle.foco === 'perdido').length;
    if (nFoco) el.insertAdjacentHTML('afterbegin', '<p class="eventos-ex alerta">⚠ Pulsó fuera de la ventana del examen ' + nFoco + (nFoco === 1 ? ' vez' : ' veces') + ' (otra ventana a la vez).</p>');
  }
  async function anular(partida, x) {
    const p = x.ps.find(z => z.partida === partida);
    if (!await P.confirmar('¿Anular el intento ' + p.intento + ' del nº ' + x.num + (x.nombre ? ', ' + x.nombre : '') + '? Se borran sus respuestas y, si la asignación se lo permite, podrá empezar de nuevo. No se puede deshacer.', 'Anular')) return;
    try { await rpc('profe_borrar_partida', { p_id: partida }); P.cerrarModal(); await cargar(); await pintarResultados(); }
    catch (e) { if (String(e) !== 'Error: 401') alert('No se ha podido anular: ' + errorLegible(e)); }
  }

  function vistaPreguntas() {
    const qs = est.preguntas || [];
    let h = !qs.length ? '<div class="vacio">Todavía no hay exámenes entregados: aquí saldrán las preguntas que más se fallan.</div>' : '';
    h += '<div class="preguntas">' + qs.map(q => {
      const pct = Number(q.pct_fallo), rep = q.reparto || [];
      const peor = rep.filter(o => !o.correcta).sort((a, b) => b.veces - a.veces)[0];
      return '<div class="pfila"><div><div class="cab-p"><span class="idp">' + esc(q.clave.split('/').pop().toUpperCase()) + '</span>' + chip(q.tipo) + (q.tema ? '<span class="act">' + esc(q.tema) + '</span>' : '') + '</div>' +
        '<div class="enun-p">' + esc(q.enun) + '</div>' +
        (peor && peor.veces ? '<div class="trampa-mas"><b>LA RESPUESTA EQUIVOCADA MÁS ELEGIDA · ' + peor.veces + ' VECES</b><code>' + esc(peor.texto) + '</code></div>' : '') + '</div>' +
        '<div class="lado"><div class="pct" style="color:' + (pct >= 50 ? 'var(--rojo)' : pct >= 25 ? 'var(--ambar)' : 'var(--verde)') + '">' + Math.round(pct) + '%<small>NO ACERTADA</small></div>' +
        '<div class="barra-fallo"><i style="width:' + pct + '%"></i></div>' +
        '<div class="dato-p">' + q.aciertos + ' bien · ' + q.fallos + ' mal · ' + q.blancos + ' en blanco (de ' + q.n + ')</div>' +
        (q.ms_tipico ? '<div class="dato-p">Tiempo típico: ' + P.fmtSeg(q.ms_tipico / 1000) + '</div>' : '') +
        (rep.length ? '<div class="reparto">' + rep.map((o, i) => '<div class="' + (o.correcta ? 'ok' : '') + '" title="' + esc(o.texto) + '"><span class="l">' + 'ABCDEF'[i] + (o.correcta ? '✓' : '') + '</span><span class="barrita"><i style="width:' + (Math.max(...rep.map(z => z.veces), 1) ? o.veces / Math.max(...rep.map(z => z.veces), 1) * 100 : 0) + '%"></i></span><b>' + o.veces + '</b></div>').join('') + '</div>' : '') + '</div></div>';
    }).join('') + '</div>';
    $('#vistaEx').innerHTML = h;
  }

  function exportar(fs) {
    const a = res.asignacion;
    fs = [...fs].sort((x, y) => x.num.localeCompare(y.num, 'es', { numeric: true }));
    const cab = ['Nº', 'Nombre', 'Estado', 'Intento', 'Nota', 'Aciertos', 'Total', 'Tiempo', 'Salidas de pestaña', 'Segundos fuera', 'Recargas', 'Sin red'];
    const filasCSV = fs.map(x => [x.num, x.nombre, x.estado === 'sin_empezar' ? 'Sin empezar' : ESTADO[x.estado], x.ult ? x.ult.intento : '', P.fmtNotaTxt(x.nota), x.aciertos == null ? '' : x.aciertos, x.total == null ? '' : x.total,
      x.seg == null ? '' : P.fmtSeg(x.seg), x.salidas == null ? '' : x.salidas, x.fuera == null ? '' : x.fuera, x.recargas == null ? '' : x.recargas, x.ult ? x.ult.eventos.sin_red : '']);
    const csv = '﻿' + [cab, ...filasCSV].map(r => r.map(v => { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';')).join('\r\n');
    const el = document.createElement('a');
    el.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    el.download = a.grupo + '_' + a.juego + '_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(el.href), 2000);
  }

  return { cargar, cuantos, pendientes, pintarSeccion, pintarBancos, pintarResultados };
}
