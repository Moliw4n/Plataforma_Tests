/* Los EXÁMENES y los BANCOS en el panel del profesor (panel.html), a 1280 y a 390 px, con el Supabase falso del panel. Datos inventados.
   Cada clase tiene su sección Exámenes en tres columnas (Preparando → En marcha → Terminados) y su sección Bancos. */
const { test, expect } = require('./fixtures');
const { crearServidorPanel, intentosDePrueba, datosExamen, EMAIL, CLAVE } = require('./servidor-panel-falso');
const { bancoDePrueba } = require('./servidor-examen-falso');
const fs = require('fs');

const sinDesborde = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
const visible = (page, sel) => page.locator(sel + ':visible').first();

async function abrir(page, servidor, { examen = true, extra = {} } = {}) {
  servidor.panel = await crearServidorPanel({ intentos: intentosDePrueba(), ...(examen ? datosExamen() : {}), ...extra });
  await page.goto('panel.html');
  await page.fill('#iEmail', EMAIL); await page.fill('#iPass', CLAVE); await page.click('#bLogin');
  await expect(page.locator('.inicio-cab .tit-sec')).toBeVisible();
  return servidor.panel;
}
const aSeccion = async (page, sec) => { await page.click('.lateral [data-sec="' + sec + '"]'); await expect(page.locator('.lateral [data-sec="' + sec + '"]')).toHaveClass(/on/); };
const aExamenes = page => aSeccion(page, 'examenes');
const aBancos = page => aSeccion(page, 'bancos');
const aClase = (page, id) => page.click('.clase-pill[data-clase="' + id + '"]');
const tarjeta = (page, id) => page.locator('.ex-card[data-juego="' + id + '"]');
const columna = (page, fase) => page.locator('.col-ex[data-fase="' + fase + '"]');
const aResultados = async page => { await aExamenes(page); await tarjeta(page, 'ex1').locator('[data-ex-res]').click(); await expect(page.locator('.banda-notas')).toBeVisible(); };
const archivo = (obj, nombre = 'banco.json') => ({ name: nombre, mimeType: 'application/json', buffer: Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8') });
const rpcs = (S, fn) => S.llamadas.filter(l => l.fn === fn);
// «ex1» ya lo han empezado dos alumnos de TDA2; «ex2» está creado y sin poner a ninguna clase (su banco es de TDA II)
const ex2 = { id: 'ex2', modo: 'examen', titulo: 'Examen sin usar', bancos: ['u1'], reglas: { preguntas: 12, tiempo_min: 40, penalizacion: 0.25, equilibrar: 'ninguno' } };
const conEx2 = (page, servidor) => abrir(page, servidor, { extra: { juegos: [...datosExamen().juegos, ex2] } });

test.describe('si todavía no se han ejecutado los SQL de exámenes', () => {
  test('el panel funciona sin las secciones Exámenes y Bancos, y sin errores', async ({ page, servidor }) => {
    const S = await crearServidorPanel({ intentos: intentosDePrueba() }); S.sinExamenes = true; servidor.panel = S;
    const errores = []; page.on('pageerror', e => errores.push(e.message));
    await page.goto('panel.html'); await page.fill('#iEmail', EMAIL); await page.fill('#iPass', CLAVE); await page.click('#bLogin');
    await expect(page.locator('.inicio-cab .tit-sec')).toBeVisible();
    await expect(page.locator('.lateral [data-sec="examenes"]')).toBeHidden();
    await expect(page.locator('.lateral [data-sec="bancos"]')).toBeHidden();
    await page.click('.lateral [data-sec="repaso"]');
    await expect(page.locator('.tc-datos')).toContainText('2/3');           // los tests de siempre, intactos
    expect(errores).toEqual([]);
  });
});

test.describe('las tres columnas de una clase', () => {
  test('un examen puesto y abierto va a «En marcha» con su estado, preguntas, minutos e intentos; otra clase no lo ve', async ({ page, servidor }) => {
    await abrir(page, servidor); await aExamenes(page);
    const c = tarjeta(page, 'ex1');
    await expect(columna(page, 'marcha').locator('.ex-card')).toHaveCount(1);
    await expect(c).toContainText('Examen U1 · Python');
    await expect(c.locator('.chip-estado')).toHaveText('Abierto');
    await expect(c).toContainText('20 preguntas · 30 min');
    await expect(c).toContainText('2 intentos hechos en esta clase');
    expect(await c.locator('[data-ex-enlace]').getAttribute('data-ex-enlace')).toMatch(/\/jugar\.html\?j=ex1$/);
    await expect(columna(page, 'prep').locator('.ex-card')).toHaveCount(0);
    await expect(columna(page, 'hecho').locator('.ex-card')).toHaveCount(0);
    await sinDesborde(page);
    await aClase(page, 'TDA1');
    await expect(page.locator('.ex-card')).toHaveCount(0);
  });
  test('aún no abierto: sigue en «En marcha» y lo dice; cerrado: pasa a «Terminados» con las notas ocultas', async ({ page, servidor }) => {
    const d = datosExamen(); d.asignaciones[0].desde = new Date(Date.now() + 3600e3).toISOString();
    await abrir(page, servidor, { examen: false, extra: d }); await aExamenes(page);
    await expect(columna(page, 'marcha').locator('.chip-estado')).toHaveText('Aún no abierto');
    d.asignaciones[0].desde = null; d.asignaciones[0].hasta = new Date(Date.now() - 3600e3).toISOString();
    await page.click('#bRecargar'); await aExamenes(page);
    await expect(columna(page, 'hecho').locator('.ex-card')).toHaveCount(1);
    await expect(columna(page, 'hecho').locator('.chip-estado')).toHaveText('Notas ocultas');
  });
  test('un examen sin poner va a «Preparando» en la clase de su banco; uno sin clase sale en todas, marcado', async ({ page, servidor }) => {
    const suelto = { id: 'suelto', modo: 'examen', titulo: 'Sin clase', bancos: ['b-sin'], reglas: { preguntas: 5, tiempo_min: 10 } };
    await abrir(page, servidor, { extra: { juegos: [...datosExamen().juegos, ex2, suelto], bancos: [...datosExamen().bancos, { id: 'b-sin', titulo: 'Banco sin materia', version: 1 }] } });
    await aExamenes(page);
    await expect(columna(page, 'prep').locator('.ex-card')).toHaveCount(2);
    await expect(tarjeta(page, 'ex2').locator('.chip-estado')).toHaveText('Sin poner · nadie lo ve');
    await expect(tarjeta(page, 'suelto').locator('.chip-estado')).toHaveText('Sin clase todavía');
    await aClase(page, 'TDA1');
    await expect(page.locator('.ex-card')).toHaveCount(1);
    await expect(tarjeta(page, 'suelto')).toBeVisible();
  });
  test('qué se puede borrar está a la vista: lo que tiene intentos lleva un candado con el motivo', async ({ page, servidor }) => {
    await conEx2(page, servidor); await aExamenes(page);
    await expect(tarjeta(page, 'ex1').locator('[data-ex-borrar], [data-ex-quitar]')).toHaveCount(0);
    await expect(tarjeta(page, 'ex1').locator('.motivo')).toContainText('Tiene 2 intentos: no se quita ni se borra (son notas). Para repetirlo, Duplicar.');
    await expect(tarjeta(page, 'ex1').locator('[data-ex-editar]')).toBeDisabled();
    await expect(tarjeta(page, 'ex1').locator('[data-ex-duplicar]')).toBeEnabled();
    await expect(tarjeta(page, 'ex2').locator('[data-ex-borrar]')).toBeVisible();
    await expect(tarjeta(page, 'ex2').locator('[data-ex-editar]')).toBeEnabled();
    await sinDesborde(page);
  });
  test('el Resumen avisa de lo pendiente y lleva a ello', async ({ page, servidor }) => {
    await conEx2(page, servidor);
    const p = page.locator('.pendientes');
    await expect(p).toContainText('«Examen U1 · Python» está abierto ahora (2 intentos)');
    await expect(p).toContainText('«Examen sin usar» está preparado pero no está puesto a la clase');
    await p.locator('.pendiente', { hasText: 'Examen sin usar' }).locator('button').click();
    await expect(page.locator('#fAsignar')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.click('.lateral [data-sec="resumen"]');
    await p.locator('.pendiente', { hasText: 'abierto ahora' }).locator('button').click();
    await expect(page.locator('.banda-notas')).toBeVisible();
  });
});

test.describe('el enlace del examen', () => {
  test('en el entorno de pruebas el enlace lleva &entorno=pruebas (y en producción, no)', async ({ page, servidor }) => {
    await abrir(page, servidor); await aExamenes(page);
    const enlace = () => tarjeta(page, 'ex1').locator('[data-ex-enlace]').getAttribute('data-ex-enlace');
    expect(await enlace()).toMatch(/\/jugar\.html\?j=ex1$/);
    await page.evaluate(() => { window.ENTORNO = 'pruebas'; });
    await page.click('#bRecargar'); await aExamenes(page);
    await expect(tarjeta(page, 'ex1').locator('[data-ex-enlace]')).toHaveAttribute('data-ex-enlace', /\/jugar\.html\?j=ex1&entorno=pruebas$/);
  });
});

test.describe('bancos de la clase', () => {
  test('cada banco dice qué examen lo usa; el que no usa nadie se borra, el que sí, explica por qué no', async ({ page, servidor }) => {
    const S = await abrir(page, servidor, { extra: { bancos: [...datosExamen().bancos, { id: 'libre', titulo: 'Banco libre', materia: 'TDA II', version: 1 }] } });
    await aBancos(page);
    const u1 = page.locator('.fila-banco[data-banco="u1"]'), libre = page.locator('.fila-banco[data-banco="libre"]');
    await expect(u1).toContainText('Lo usa: «Examen U1 · Python»');
    await expect(u1).toContainText('4 preguntas');
    await expect(u1.locator('[data-borrar-banco]')).toHaveCount(0);
    await expect(u1.locator('.motivo')).toContainText('ya tiene intentos: no se puede borrar');
    await expect(libre).toContainText('No lo usa ningún examen');
    await libre.locator('[data-borrar-banco]').click();
    await expect(page.locator('#dlgTexto')).toContainText('«libre»');
    await page.click('#dlgSi');
    await expect(page.locator('#msgBanco')).toContainText('Banco «libre» borrado');
    expect(S.bancos.map(b => b.id)).toEqual(['u1']);
    await sinDesborde(page);
    await aClase(page, 'TDA1');
    await expect(page.locator('#secBancos')).toContainText('Esta clase todavía no tiene bancos');
  });
  test('si el servidor dice que un banco está en uso al borrarlo, lo explica', async ({ page, servidor }) => {
    const S = await abrir(page, servidor, { extra: { bancos: [...datosExamen().bancos, { id: 'libre', titulo: 'Banco libre', materia: 'TDA II', version: 1 }] } });
    await aBancos(page);
    S.juegos.push({ id: 'otro', modo: 'examen', titulo: 'Otro', bancos: ['libre'], reglas: {} });      // alguien lo usa justo ahora
    await page.locator('[data-borrar-banco="libre"]').click(); await page.click('#dlgSi');
    await expect(page.locator('#msgBanco')).toContainText('ya lo usa algún examen');
  });
  test('subir un banco válido: confirmación con el resumen y la clase; va al servidor con sus soluciones', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aBancos(page);
    await page.setInputFiles('#iBanco', archivo(bancoDePrueba()));
    await expect(page.locator('#dialogo')).toBeVisible();
    await expect(page.locator('#dlgTexto')).toContainText('«Banco grande» con 12 preguntas');
    await expect(page.locator('#dlgTexto')).toContainText('Quedará en TDA I');                 // el banco dice su materia
    await expect(page.locator('#dlgSi')).toHaveText('Subir');
    await page.click('#dlgSi');
    await expect(page.locator('#msgBanco')).toContainText('Banco «grande» subido: 12 preguntas (versión 1)');
    const [llamada] = rpcs(S, 'profe_subir_banco');
    expect(llamada.args.p_banco.formato).toBe(2);
    expect(llamada.args.p_banco.preguntas).toHaveLength(12);
    expect(JSON.stringify(llamada.args)).toContain('SOLUCION-t1mc');                       // las soluciones SÍ van al servidor…
    const guardado = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
    expect(guardado).not.toContain('SOLUCION-');                                           // …y no se quedan en el navegador
    await aClase(page, 'TDA1');
    await expect(page.locator('#secBancos')).toContainText('Banco grande');
  });
  test('un banco sin materia queda en la clase desde la que se sube', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aBancos(page);
    const b = bancoDePrueba(); delete b.materia;
    await page.setInputFiles('#iBanco', archivo(b));
    await expect(page.locator('#dlgTexto')).toContainText('Quedará en TDA II');
    await page.click('#dlgSi');
    await expect(page.locator('#msgBanco')).toContainText('subido');
    expect(rpcs(S, 'profe_subir_banco')[0].args.p_banco.materia).toBe('TDA II');
  });
  test('cancelar no sube nada', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aBancos(page);
    await page.setInputFiles('#iBanco', archivo(bancoDePrueba()));
    await page.click('#dlgNo');
    expect(rpcs(S, 'profe_subir_banco')).toHaveLength(0);
  });
  test('un archivo que no es JSON, o un banco con problemas: lo dice y no sube nada', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aBancos(page);
    await page.setInputFiles('#iBanco', archivo('esto no es json', 'raro.json'));
    await expect(page.locator('#msgBanco')).toContainText('no es un JSON válido');
    const roto = bancoDePrueba(); delete roto.preguntas[0].sol; roto.preguntas[1].ok = 'x'; roto.preguntas[2].tipo = 'adivinanza';
    await page.setInputFiles('#iBanco', archivo(roto));
    await expect(page.locator('#msgBanco')).toContainText('no se ha subido nada');
    await expect(page.locator('#msgBanco')).toContainText('falta «sol»');
    await expect(page.locator('#msgBanco')).toContainText('desconocido');
    await expect(page.locator('#dialogo')).toBeHidden();
    expect(rpcs(S, 'profe_subir_banco')).toHaveLength(0);
  });
  test('un banco en el formato antiguo se convierte solo al subirlo', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aBancos(page);
    const viejo = { id: 'viejo', titulo: 'Banco viejo', preguntas: [{ id: 'a', tipo: 'imprime', act: 'A1', enun: 'e', ops: ['1', '2', '3', '4'], ok: 0, sol: 's', trampa: 't' }] };
    await page.setInputFiles('#iBanco', archivo(viejo));
    await page.click('#dlgSi');
    await expect(page.locator('#msgBanco')).toContainText('subido');
    const p = rpcs(S, 'profe_subir_banco')[0].args.p_banco;
    expect(p.formato).toBe(2); expect(p.preguntas[0]).toMatchObject({ tipo: 'opcion_multiple', categoria: 'imprime' });
  });
  test('si el banco ya existe, avisa de que se reemplaza; si el servidor dice «en uso», lo explica', async ({ page, servidor }) => {
    const d = datosExamen(); const S = await abrir(page, servidor, { examen: false, extra: { ...d, bancos: [{ id: 'grande', titulo: 'Banco grande', version: 1 }] } });
    await aBancos(page);
    await expect(page.locator('.fila-banco[data-banco="grande"]')).toContainText('Sin clase');
    S.bancoEnUso = 'grande';
    await page.setInputFiles('#iBanco', archivo(bancoDePrueba()));
    await expect(page.locator('#dlgTexto')).toContainText('se REEMPLAZARÁ');
    await page.click('#dlgSi');
    await expect(page.locator('#msgBanco')).toContainText('ya lo usa algún examen');
    await expect(page.locator('#msgBanco')).toContainText('otro id');
  });
});

test.describe('crear, editar y duplicar (en una ventana)', () => {
  test('Nuevo examen: el ID empieza por la clase, el único banco de la clase va marcado, y se crea en «Preparando»', async ({ page, servidor }) => {
    const S = await abrir(page, servidor, { examen: false, extra: { bancos: datosExamen().bancos } }); await aExamenes(page);
    await page.click('#bNuevoExamen');
    await expect(page.locator('#jId')).toHaveValue('tda2-');
    await expect(page.locator('.jBanco').first()).toBeChecked();
    await page.fill('#jId', 'nuevo-examen'); await page.fill('#jTitulo', 'Mi examen');
    await page.fill('#jPreg', '12'); await page.fill('#jMin', '45'); await page.selectOption('#jPen', '0.25'); await page.selectOption('#jEq', 'ninguno');
    await page.click('#bCrearJuego');
    await expect(page.locator('#msgEx')).toContainText('«nuevo-examen» creado');
    await expect(page.locator('#capaDetalle')).not.toHaveClass(/on/);
    expect(rpcs(S, 'profe_crear_juego')[0].args.p_juego).toEqual({ id: 'nuevo-examen', modo: 'examen', titulo: 'Mi examen', bancos: ['u1'], reglas: { preguntas: 12, tiempo_min: 45, penalizacion: 0.25, equilibrar: 'ninguno' } });
    await expect(columna(page, 'prep')).toContainText('Mi examen');
    await sinDesborde(page);
  });
  test('sin elegir banco no se manda nada', async ({ page, servidor }) => {
    const S = await abrir(page, servidor, { examen: false, extra: { bancos: datosExamen().bancos } }); await aExamenes(page);
    await page.click('#bNuevoExamen');
    await page.uncheck('.jBanco'); await page.fill('#jId', 'x'); await page.fill('#jTitulo', 'X');
    await page.click('#bCrearJuego');
    await expect(page.locator('#msgJuego')).toContainText('Elige al menos un banco');
    expect(rpcs(S, 'profe_crear_juego')).toHaveLength(0);
  });
  test('sin bancos, la sección lo dice y lleva a Bancos', async ({ page, servidor }) => {
    await abrir(page, servidor, { examen: false }); await aExamenes(page);
    await page.click('[data-ir="bancos"]');
    await expect(page.locator('.lateral [data-sec="bancos"]')).toHaveClass(/on/);
  });
  test('Editar rellena la ventana con el examen, deja el ID fijo y «Guardar cambios» lo sobrescribe', async ({ page, servidor }) => {
    const S = await conEx2(page, servidor); await aExamenes(page);
    await tarjeta(page, 'ex2').locator('[data-ex-editar]').click();
    await expect(page.locator('#jId')).toHaveValue('ex2');
    await expect(page.locator('#jId')).toHaveJSProperty('readOnly', true);
    await expect(page.locator('#jTitulo')).toHaveValue('Examen sin usar');
    await expect(page.locator('#jPreg')).toHaveValue('12'); await expect(page.locator('#jMin')).toHaveValue('40');
    await expect(page.locator('#jPen')).toHaveValue('0.25'); await expect(page.locator('#jEq')).toHaveValue('ninguno');
    await expect(page.locator('.jBanco').first()).toBeChecked();
    await expect(page.locator('#bCrearJuego')).toHaveText('Guardar cambios');
    await expect(page.locator('#avisoEdicion')).toContainText('Editando «Examen sin usar»');
    await page.fill('#jMin', '55');
    await page.click('#bCrearJuego');
    await expect(page.locator('#msgEx')).toContainText('guardado');
    expect(rpcs(S, 'profe_crear_juego').map(l => l.args.p_juego)).toEqual([
      { id: 'ex2', modo: 'examen', titulo: 'Examen sin usar', bancos: ['u1'], reglas: { preguntas: 12, tiempo_min: 55, penalizacion: 0.25, equilibrar: 'ninguno' } }]);
    expect(S.juegos.filter(j => j.id === 'ex2')).toHaveLength(1);                  // se sobrescribe: no se crea otro
    await expect(tarjeta(page, 'ex2')).toContainText('55 min');
  });
  test('Cancelar cierra la ventana sin mandar nada', async ({ page, servidor }) => {
    const S = await conEx2(page, servidor); await aExamenes(page);
    await tarjeta(page, 'ex2').locator('[data-ex-editar]').click();
    await page.click('#bCancelarEdicion');
    await expect(page.locator('#capaDetalle')).not.toHaveClass(/on/);
    expect(rpcs(S, 'profe_crear_juego')).toHaveLength(0);
  });
  test('Duplicar rellena con un ID nuevo (editable) y crea otro examen sin tocar el original', async ({ page, servidor }) => {
    const S = await conEx2(page, servidor); await aExamenes(page);
    await tarjeta(page, 'ex1').locator('[data-ex-duplicar]').click();       // ex1 ya tiene intentos, y aun así se puede duplicar
    await expect(page.locator('#jId')).toHaveValue('ex1-copia');
    await expect(page.locator('#jId')).toHaveJSProperty('readOnly', false);
    await expect(page.locator('#jTitulo')).toHaveValue('Examen U1 · Python (copia)');
    await expect(page.locator('#bCrearJuego')).toHaveText('Crear examen');
    await page.fill('#jMin', '45');
    await page.click('#bCrearJuego');
    await expect(page.locator('#msgEx')).toContainText('creado');
    expect(S.juegos.map(j => j.id)).toEqual(['ex1', 'ex2', 'ex1-copia']);
    expect(S.juegos.find(j => j.id === 'ex1').reglas.tiempo_min).toBe(30);        // el original sigue igual
    await expect(columna(page, 'prep')).toContainText('Examen U1 · Python (copia)');
    await tarjeta(page, 'ex1-copia').locator('[data-ex-duplicar]').click();      // y duplicar la copia no repite el ID
    await expect(page.locator('#jId')).toHaveValue('ex1-copia2');
  });
  test('si el servidor dice que el examen ya está en uso, lo explica con claridad', async ({ page, servidor }) => {
    const S = await conEx2(page, servidor); await aExamenes(page);
    await tarjeta(page, 'ex2').locator('[data-ex-editar]').click();
    S.asignaciones.push({ id: 2, juego: 'ex2', grupo: 'TDA1', desde: null, hasta: null, intentos: 1, mostrar_soluciones: false, notas_publicadas: false });
    S.partidas.push({ asignacion: 2 });                                            // alguien lo empieza justo ahora (el panel aún no lo sabe)
    await page.click('#bCrearJuego');
    await expect(page.locator('#msgJuego')).toContainText('Ya hay alumnos que han hecho este examen');
  });
  test('si no se pueden leer los intentos, no se bloquea nada (decide el servidor)', async ({ page, servidor }) => {
    const S = await crearServidorPanel({ intentos: intentosDePrueba(), ...datosExamen(), juegos: [...datosExamen().juegos, ex2] });
    servidor.panel = S;
    const origen = S.atender; S.atender = a => (a.url.pathname === '/rest/v1/partidas' ? { status: 404, body: { code: 'X', message: 'no' } } : origen(a));
    await page.goto('panel.html');
    await page.fill('#iEmail', EMAIL); await page.fill('#iPass', CLAVE); await page.click('#bLogin');
    await aExamenes(page);
    await expect(tarjeta(page, 'ex1').locator('[data-ex-editar]')).toBeEnabled();
    await expect(tarjeta(page, 'ex1')).not.toContainText('intentos hechos');
  });
});

test.describe('poner, cerrar, quitar y borrar', () => {
  test('Poner a la clase: manda la clase, intentos y soluciones, da el enlace y el examen pasa a «En marcha»', async ({ page, servidor }) => {
    const S = await conEx2(page, servidor); await aExamenes(page);
    await tarjeta(page, 'ex2').locator('[data-ex-poner]').click();
    await expect(page.locator('#fAsignar')).toContainText('/jugar.html?j=ex2');
    await page.fill('#aInt', '2'); await page.check('#aSol');
    await page.click('#bAsignar');
    await expect(page.locator('#msgEx')).toContainText('/jugar.html?j=ex2');
    expect(rpcs(S, 'profe_asignar')[0].args).toEqual({ p_juego: 'ex2', p_grupo: 'TDA2', p_desde: null, p_hasta: null, p_intentos: 2, p_mostrar_soluciones: true });
    await expect(columna(page, 'marcha').locator('.ex-card[data-juego="ex2"]')).toBeVisible();
    await sinDesborde(page);
  });
  test('con fechas: van en ISO; al desmarcar la casilla se ignoran aunque estén rellenas', async ({ page, servidor }) => {
    const S = await conEx2(page, servidor); await aExamenes(page);
    await tarjeta(page, 'ex2').locator('[data-ex-poner]').click();
    await expect(page.locator('#aDesde')).toBeHidden();
    await page.check('#aFechas');
    const [desde, hasta] = [await page.inputValue('#aDesde'), await page.inputValue('#aHasta')];
    expect(desde).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
    expect(new Date(hasta) - new Date(desde)).toBe(2 * 3600e3);
    await page.fill('#aDesde', '2026-11-25T09:00'); await page.fill('#aHasta', '2026-11-25T10:30');
    await page.click('#bAsignar');
    await expect.poll(() => rpcs(S, 'profe_asignar').length).toBe(1);
    const a = rpcs(S, 'profe_asignar')[0].args;
    expect(new Date(a.p_desde).getTime()).toBe(new Date('2026-11-25T09:00').getTime());
    expect(new Date(a.p_hasta).getTime()).toBe(new Date('2026-11-25T10:30').getTime());
    await tarjeta(page, 'ex2').locator('[data-ex-quitar]').click(); await page.click('#dlgSi');     // (ya cerrado por fechas: está en Terminados y sin intentos)
    await tarjeta(page, 'ex2').locator('[data-ex-poner]').click();
    await page.check('#aFechas'); await page.uncheck('#aFechas');
    await page.click('#bAsignar');
    await expect.poll(() => rpcs(S, 'profe_asignar').length).toBe(2);
    expect(rpcs(S, 'profe_asignar')[1].args).toMatchObject({ p_desde: null, p_hasta: null });
  });
  test('Cerrar ya: deja de admitir alumnos (hasta = ahora, el resto igual) y pasa a «Terminados»', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aExamenes(page);
    await tarjeta(page, 'ex1').locator('[data-ex-cerrar]').click();
    await expect(page.locator('#dlgTexto')).toContainText('Nadie más podrá empezarlo');
    await page.click('#dlgSi');
    await expect(page.locator('#msgEx')).toContainText('cerrado');
    const a = rpcs(S, 'profe_asignar')[0].args;
    expect(a).toMatchObject({ p_juego: 'ex1', p_grupo: 'TDA2', p_desde: null, p_intentos: 1, p_mostrar_soluciones: false });
    expect(Math.abs(new Date(a.p_hasta) - Date.now())).toBeLessThan(60e3);
    await expect(columna(page, 'hecho').locator('.ex-card[data-juego="ex1"]')).toBeVisible();
  });
  test('Quitar de la clase (sin intentos): vuelve a «Preparando»; desde allí, Borrar lo borra de verdad', async ({ page, servidor }) => {
    const d = datosExamen();
    const S = await abrir(page, servidor, { extra: { juegos: [...d.juegos, ex2], asignaciones: [...d.asignaciones, { id: 2, juego: 'ex2', grupo: 'TDA2', desde: null, hasta: null, intentos: 1, mostrar_soluciones: false, notas_publicadas: false }] } });
    await aExamenes(page);
    await expect(columna(page, 'marcha').locator('.ex-card')).toHaveCount(2);
    await tarjeta(page, 'ex2').locator('[data-ex-quitar]').click();
    await expect(page.locator('#dlgTexto')).toContainText('vuelve a «Preparando»');
    await page.click('#dlgSi');
    await expect(columna(page, 'prep').locator('.ex-card[data-juego="ex2"]')).toBeVisible();
    expect(rpcs(S, 'profe_borrar_asignacion')[0].args).toEqual({ p_id: 2 });
    await tarjeta(page, 'ex2').locator('[data-ex-borrar]').click();
    await page.click('#dlgNo');
    expect(rpcs(S, 'profe_borrar_juego')).toHaveLength(0);
    await tarjeta(page, 'ex2').locator('[data-ex-borrar]').click(); await page.click('#dlgSi');
    await expect(page.locator('#msgEx')).toContainText('Examen «Examen sin usar» borrado');
    await expect(tarjeta(page, 'ex2')).toHaveCount(0);
    expect(S.juegos.map(j => j.id)).toEqual(['ex1']);
  });
  test('si el servidor no deja borrar (alguien lo empezó justo ahora, o falta el SQL 11), lo explica', async ({ page, servidor }) => {
    const S = await conEx2(page, servidor); await aExamenes(page);
    S.sinBorrarJuego = true;
    await tarjeta(page, 'ex2').locator('[data-ex-borrar]').click(); await page.click('#dlgSi');
    await expect(page.locator('#msgEx')).toContainText('falta instalar en Supabase el archivo 11_borrar_examen.sql');
    S.sinBorrarJuego = false;
    S.asignaciones.push({ id: 2, juego: 'ex2', grupo: 'TDA1', desde: null, hasta: null, intentos: 1, mostrar_soluciones: false, notas_publicadas: false }); S.partidas.push({ asignacion: 2 });
    await tarjeta(page, 'ex2').locator('[data-ex-borrar]').click(); await page.click('#dlgSi');
    await expect(page.locator('#msgEx')).toContainText('Ya hay alumnos que han hecho este examen');
  });
  test('en «Terminados» se publican y ocultan las notas desde la tarjeta', async ({ page, servidor }) => {
    const d = datosExamen(); d.asignaciones[0].hasta = new Date(Date.now() - 3600e3).toISOString();
    const S = await abrir(page, servidor, { examen: false, extra: d }); await aExamenes(page);
    await tarjeta(page, 'ex1').locator('[data-ex-publicar]').click();
    await expect(page.locator('#dlgTexto')).toContainText('podrán ver la suya');
    await page.click('#dlgSi');
    await expect(tarjeta(page, 'ex1').locator('.chip-estado')).toHaveText('Notas publicadas');
    expect(rpcs(S, 'profe_publicar_notas')[0].args).toEqual({ p_asignacion: 1, p_publicar: true });
    await page.click('.lateral [data-sec="resumen"]');
    await expect(page.locator('.pendientes')).not.toContainText('notas siguen ocultas');
  });
  test('el Resumen avisa de unas notas sin publicar de un examen terminado', async ({ page, servidor }) => {
    const d = datosExamen(); d.asignaciones[0].hasta = new Date(Date.now() - 3600e3).toISOString();
    await abrir(page, servidor, { examen: false, extra: d });
    await expect(page.locator('.pendientes')).toContainText('«Examen U1 · Python»: 2 intentos y las notas siguen ocultas');
  });
});

test.describe('resultados de un examen', () => {
  test('resumen, aviso de notas ocultas y alumnos con su estado, nota y salidas de pestaña', async ({ page, servidor }) => {
    await abrir(page, servidor); await aResultados(page);
    await expect(page.locator('.banda-notas')).toContainText('todavía NO ven su nota');
    await expect(page.locator('.resumen .regla').first()).toContainText('1/3');
    await expect(page.locator('.resumen')).toContainText('7,5');
    const e1 = visible(page, '[data-id="TDA2-01"]');
    await expect(e1).toContainText('entregado', { ignoreCase: true }); await expect(e1).toContainText('7,5');      // en móvil el estado sale en minúsculas
    await expect(visible(page, '[data-id="TDA2-02"]')).toContainText('en curso', { ignoreCase: true });
    await expect(visible(page, '[data-id="TDA2-03"]')).toContainText('sin empezar', { ignoreCase: true });
    if (test.info().project.name !== 'movil') {
      await expect(e1.locator('.salidas')).toHaveText('2');
      await expect(e1).toContainText('42');
    }
    await sinDesborde(page);
  });
  test('pulsar un alumno: sus salidas de pestaña, el mapa de preguntas (bien, mal, en blanco) y la pregunta al pulsar', async ({ page, servidor }) => {
    await abrir(page, servidor); await aResultados(page);
    await visible(page, '[data-id="TDA2-01"]').click();
    await expect(page.locator('#capaDetalle')).toHaveClass(/on/);
    await expect(page.locator('#tituloDetalle')).toContainText('Nº 01');
    await expect(page.locator('.eventos-ex')).toContainText('Salió de la pestaña 2 veces (42 s fuera)');
    await expect(page.locator('.mapa button')).toHaveCount(4);
    await expect(page.locator('.mapa button.ok')).toHaveCount(3); await expect(page.locator('.mapa button.mal')).toHaveCount(1);
    await page.locator('.mapa button').nth(2).click();
    await expect(page.locator('.ver-p')).toContainText('Falló');
    await expect(page.locator('.ver-p')).toContainText('CONTESTÓ');
    await expect(page.locator('.ver-p')).toContainText('bucle for');            // lo que puso el alumno (respuesta corta)
    await expect(page.locator('.ver-p')).toContainText('CORRECTA');
    await expect(page.locator('.ver-p')).toContainText('Se llama for.');
    await page.locator('.mapa button').nth(0).click();                        // opción múltiple: dada = índice original → su texto
    await expect(page.locator('.ver-p')).toContainText('uno');
    await page.locator('.mapa button').nth(3).click();                        // numérica con unidad y tolerancia
    await expect(page.locator('.ver-p')).toContainText('3,5 m (± 0,1)');
    await sinDesborde(page);
  });
  test('la cronología enseña cada incidencia con su hora, en orden, y los segundos fuera', async ({ page, servidor }) => {
    await abrir(page, servidor); await aResultados(page);
    await visible(page, '[data-id="TDA2-01"]').click();
    await expect(page.locator('.cronologia summary')).toContainText('Ver cronología (4 incidencias)');
    await page.locator('.cronologia summary').click();
    const lineas = page.locator('.linea-eventos li');
    await expect(lineas).toHaveCount(4);
    await expect(lineas.nth(0)).toContainText('Salió de la pestaña');
    await expect(lineas.nth(1)).toContainText('Volvió (12 s fuera)');
    await expect(lineas.nth(3)).toContainText('Volvió (30 s fuera)');
    expect(await lineas.nth(0).locator('time').textContent()).toMatch(/^\d{1,2}:\d\d:\d\d/);       // la hora, con segundos
    await sinDesborde(page);
  });
  test('un alumno sin incidencias no enseña cronología; con una sola, la muestra', async ({ page, servidor }) => {
    await abrir(page, servidor); await aResultados(page);
    await visible(page, '[data-id="TDA2-02"]').click();
    await expect(page.locator('.cronologia summary')).toContainText('1 incidencias');
    await page.locator('.cronologia summary').click();
    await expect(page.locator('.linea-eventos li')).toHaveText(/Recargó o reabrió la página/);
  });
  test('la cronología distingue el foco perdido (otra ventana a la vez) y lo cuenta aparte', async ({ page, servidor }) => {
    const base = datosExamen();
    const id = 'aaaaaaaa-0000-4000-8000-000000000002';
    await abrir(page, servidor, { extra: { eventos: [...base.eventos,
      { partida: id, tipo: 'otro', momento: '2026-11-25T09:20:00+00:00', detalle: { foco: 'perdido' } },
      { partida: id, tipo: 'otro', momento: '2026-11-25T09:20:40+00:00', detalle: { foco: 'vuelto', segundos: 40 } }] } });
    await aResultados(page);
    await visible(page, '[data-id="TDA2-02"]').click();
    await expect(page.locator('.cronologia')).toContainText('Pulsó fuera de la ventana del examen 1 vez');
    await page.locator('.cronologia summary').click();
    const lineas = page.locator('.linea-eventos li');
    await expect(lineas).toHaveCount(3);
    await expect(lineas.nth(1)).toContainText('Pulsó fuera de la ventana del examen');
    await expect(lineas.nth(2)).toContainText('Volvió a la ventana del examen (40 s fuera de foco)');
    await sinDesborde(page);
  });
  test('un alumno con partida en curso y preguntas en blanco', async ({ page, servidor }) => {
    await abrir(page, servidor); await aResultados(page);
    await visible(page, '[data-id="TDA2-02"]').click();
    await expect(page.locator('.mapa button.blanco')).toHaveCount(3);
    await expect(page.locator('.eventos-ex')).toContainText('Recargó la página 1');
    await expect(page.locator('#cuerpoDetalle')).toContainText('sin terminar');
  });
  test('un alumno que no ha empezado: lo dice', async ({ page, servidor }) => {
    await abrir(page, servidor); await aResultados(page);
    await visible(page, '[data-id="TDA2-03"]').click();
    await expect(page.locator('#cuerpoDetalle')).toContainText('Todavía no ha empezado');
  });
  test('anular una partida pide confirmación, la anula en el servidor y deja al alumno sin empezar', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aResultados(page);
    await visible(page, '[data-id="TDA2-01"]').click();
    await page.click('[data-anular]');
    await expect(page.locator('#dlgTexto')).toContainText('Se borran sus respuestas');
    await page.click('#dlgNo');
    expect(rpcs(S, 'profe_borrar_partida')).toHaveLength(0);
    await page.click('[data-anular]'); await page.click('#dlgSi');
    await expect.poll(() => rpcs(S, 'profe_borrar_partida').length).toBe(1);
    expect(rpcs(S, 'profe_borrar_partida')[0].args.p_id).toBe('aaaaaaaa-0000-4000-8000-000000000001');
    await expect(visible(page, '[data-id="TDA2-01"]')).toContainText('sin empezar', { ignoreCase: true });
    await expect(page.locator('#capaDetalle')).not.toHaveClass(/on/);
  });
  test('publicar y ocultar las notas (con confirmación)', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aResultados(page);
    await page.click('#bPublicar');
    await expect(page.locator('#dlgTexto')).toContainText('podrán ver la suya');
    await page.click('#dlgNo');
    expect(rpcs(S, 'profe_publicar_notas')).toHaveLength(0);
    await page.click('#bPublicar'); await page.click('#dlgSi');
    await expect(page.locator('.banda-notas')).toContainText('YA ven su nota');
    expect(rpcs(S, 'profe_publicar_notas')[0].args).toEqual({ p_asignacion: 1, p_publicar: true });
    await page.click('#bPublicar'); await page.click('#dlgSi');
    await expect(page.locator('.banda-notas')).toContainText('todavía NO ven');
    expect(rpcs(S, 'profe_publicar_notas')[1].args).toEqual({ p_asignacion: 1, p_publicar: false });
    await page.click('#bVolver');                                                           // y la sección lo refleja: sigue «En marcha»
    await expect(columna(page, 'marcha').locator('.ex-card[data-juego="ex1"]')).toBeVisible();
  });
  test('pestaña de preguntas: la más fallada primero, con su reparto y la respuesta equivocada más elegida', async ({ page, servidor }) => {
    await abrir(page, servidor); await aResultados(page);
    await page.click('.tabs button[data-t="preguntas"]');
    await expect(page.locator('.pfila')).toHaveCount(3);
    const primera = page.locator('.pfila').first();
    await expect(primera).toContainText('La pregunta más fallada');
    await expect(primera.locator('.pct')).toContainText('100%');
    await expect(primera).toContainText('0 bien · 1 mal · 0 en blanco (de 1)');
    await expect(primera.locator('.trampa-mas')).toContainText('la trampa');
    await expect(primera.locator('.reparto > div')).toHaveCount(4);
    await expect(primera.locator('.reparto .ok')).toHaveCount(1);
    await expect(page.locator('.pfila').last().locator('.pct')).toContainText('0%');
    await sinDesborde(page);
  });
  test('exportar para Excel: CSV con BOM, una fila por alumno y las salidas de pestaña', async ({ page, servidor }) => {
    await abrir(page, servidor); await aResultados(page);
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#bExcelEx')]);
    expect(d.suggestedFilename()).toMatch(/^TDA2_ex1_\d{4}-\d\d-\d\d\.csv$/);
    const t = fs.readFileSync(await d.path(), 'utf8');
    expect(t.charCodeAt(0)).toBe(0xFEFF);
    const l = t.slice(1).split('\r\n');
    expect(l[0]).toBe('Nº;Nombre;Estado;Intento;Nota;Aciertos;Total;Tiempo;Salidas de pestaña;Segundos fuera;Recargas;Sin red');
    expect(l).toHaveLength(4);
    expect(l[1]).toBe('01;;Entregado;1;7,5;3;4;25:00;2;42;0;0');
    expect(l[2].startsWith('02;;En curso;1;')).toBe(true);
    expect(l[3]).toBe('03;;Sin empezar;;;;;;;;;');
  });
  test('los nombres cargados desde tu archivo salen también en los exámenes', async ({ page, servidor }) => {
    await abrir(page, servidor);
    await aSeccion(page, 'alumnos');
    await page.setInputFiles('#iCSV', { name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('TDA2-01;Alumno Inventado Uno;AAA222\r\n', 'utf8') });
    await aResultados(page);
    await expect(visible(page, '[data-id="TDA2-01"]')).toContainText('Alumno Inventado Uno');
  });
  test('los nombres se pueden cargar desde el propio examen (un grupo puede no tener tests), y vale un número con «_»', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aResultados(page);
    await expect(page.locator('.aviso-nombres')).toBeVisible();
    const csv = 'numero;nombre;codigo\r\nTDA2-01;Alumno Inventado Uno;AAA222\r\n4ESO_DIGI_I-05;Alumna Inventada Cinco;CCC444\r\n';
    await page.setInputFiles('#iCSV', { name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await expect(page.locator('.banda-notas')).toBeVisible();
    await expect(visible(page, '[data-id="TDA2-01"]')).toContainText('Alumno Inventado Uno');
    await expect(page.locator('.nombres-ok')).toBeVisible();
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('pt_nombres')))['4ESO_DIGI_I-05']).toBe('Alumna Inventada Cinco');
    for (const dato of ['Alumno Inventado', 'Alumna Inventada', 'AAA222', 'CCC444']) expect(JSON.stringify(S.peticiones)).not.toContain(dato);
  });
  test('actualizar vuelve a pedir los resultados al servidor', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aResultados(page);
    const antes = rpcs(S, 'profe_resultados').length;
    await page.click('#bRecargarEx');
    await expect.poll(() => rpcs(S, 'profe_resultados').length).toBe(antes + 1);
  });
  test('si la sesión caduca y no se puede renovar, pide entrar otra vez', async ({ page, servidor }) => {
    const S = await abrir(page, servidor); await aResultados(page);
    S.sesionCaducada(); S.refrescoFalla = true;
    await page.click('#bRecargarEx');
    await expect(page.locator('#msgLogin')).toContainText('Tu sesión ha caducado');
  });
  test('sin errores de JavaScript en una sesión completa de exámenes', async ({ page, servidor }) => {
    const errores = []; page.on('pageerror', e => errores.push(e.message)); page.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
    await conEx2(page, servidor); await aExamenes(page);
    await tarjeta(page, 'ex2').locator('[data-ex-editar]').click(); await page.keyboard.press('Escape');
    await aBancos(page); await aResultados(page);
    await visible(page, '[data-id="TDA2-01"]').click(); await page.keyboard.press('Escape');
    await page.click('.tabs button[data-t="preguntas"]'); await page.click('.tabs button[data-t="alumnos"]');
    await page.click('#bVolver'); await aClase(page, 'TDA1');
    expect(errores).toEqual([]);
  });
});
