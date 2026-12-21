/* Pruebas de supabase/11_borrar_examen.sql (profe_borrar_juego) contra un Postgres REAL y LOCAL. Se ejecuta con: npm run test:sql */
const test = require('node:test');
const assert = require('node:assert/strict');
const { SQL, iniciar, parar, baseNueva, como, comoUsuario } = require('./ayuda-sql');

const PROFE = 'profe@ejemplo.test', OTRO = 'otro@ejemplo.test';
const it = (id, extra) => ({ id, enun: 'Enunciado ' + id, sol: 'SOL-' + id, trampa: 'TR-' + id, ...extra });
const BANCO = { formato: 2, id: 'b', titulo: 'Banco', preguntas: [
  it('p1', { tipo: 'opcion_multiple', ops: ['uno', 'dos', 'tres', 'cuatro'], ok: 1 }),
  it('p2', { tipo: 'verdadero_falso', ok: true }) ] };

let c;
test.before(async () => { await iniciar(); c = await baseNueva('borrar_examen', ['01_esquema.sql', '03_profesor_alumnos.sql', '04_latido.sql', '06_contenido.sql', '07_examen.sql', '11_borrar_examen.sql']); });
test.after(parar);

const profe = (sql, p) => comoUsuario(c, PROFE, sql, p);
const anon = (sql, p) => como(c, 'anon', sql, p);
const juego = id => profe('select public.profe_crear_juego($1::jsonb)', [JSON.stringify({ id, modo: 'examen', titulo: 'Examen ' + id, bancos: ['b'], reglas: { preguntas: 2, tiempo_min: 10 } })]);
const asignar = async (j, g = 'TDA2') => (await profe('select public.profe_asignar($1, $2, null, null, 1, false) as r', [j, g])).rows[0].r.asignacion;
const borrar = async id => (await profe('select public.profe_borrar_juego($1) as r', [id])).rows[0].r;
const cuenta = async (tabla, donde, p) => Number((await c.query('select count(*) from ' + tabla + ' where ' + donde, p)).rows[0].count);

test.beforeEach(async () => {
  await c.query('truncate eventos, respuestas, partidas, asignaciones, juegos, items, bancos, alumnos, grupos, profesores, accesos_fallidos cascade');
  await c.query('insert into profesores(email) values ($1)', [PROFE]);
  await c.query("insert into grupos(id, nombre) values ('TDA2', 'TDA II'), ('TDA1', 'TDA I')");
  await c.query("insert into alumnos(id, grupo, codigo_hash) values ('TDA2-01', 'TDA2', public._hash_codigo('AAA222'))");
  await profe('select public.profe_subir_banco($1::jsonb)', [JSON.stringify(BANCO)]);
});

test('11 se puede ejecutar dos veces seguidas y su comprobación sale true', async () => {
  await c.query(SQL('11_borrar_examen.sql'));
  const r = await c.query(SQL('11_borrar_examen.sql'));
  const ultima = Array.isArray(r) ? r[r.length - 1] : r;
  assert.deepEqual(ultima.rows[0], { funcion_ok: true, anon_no_puede: true });
});

test('anon: permiso denegado; una sesión que no es profesor: no_autorizado', async () => {
  await assert.rejects(anon("select public.profe_borrar_juego('x')"), /permission denied/);
  await assert.rejects(comoUsuario(c, OTRO, "select public.profe_borrar_juego('x')"), /no_autorizado/);
});

test('un examen sin poner a ningún grupo se borra; el banco se queda', async () => {
  await juego('ex');
  assert.deepEqual(await borrar('ex'), { ok: true, asignaciones: 0 });
  assert.equal(await cuenta('juegos', "id = 'ex'"), 0);
  assert.equal(await cuenta('bancos', "id = 'b'"), 1);
  assert.equal(await cuenta('items', "banco = 'b'"), 2);
});

test('un examen puesto a dos grupos que nadie ha empezado: se borra con sus asignaciones (y otro examen no se toca)', async () => {
  await juego('ex'); await juego('otro');
  await asignar('ex', 'TDA2'); await asignar('ex', 'TDA1'); await asignar('otro', 'TDA2');
  assert.deepEqual(await borrar('ex'), { ok: true, asignaciones: 2 });
  assert.equal(await cuenta('asignaciones', "juego = 'ex'"), 0);
  assert.equal(await cuenta('asignaciones', "juego = 'otro'"), 1);
  assert.equal(await cuenta('juegos', "id = 'otro'"), 1);
});

test('si algún alumno lo ha empezado: juego_en_uso y no se borra nada', async () => {
  await juego('ex');
  const a = await asignar('ex');
  await anon('select public.empezar_partida($1, $2::bigint)', ['AAA222', a]);
  await assert.rejects(borrar('ex'), /juego_en_uso/);
  assert.equal(await cuenta('juegos', "id = 'ex'"), 1);
  assert.equal(await cuenta('asignaciones', "juego = 'ex'"), 1);
  assert.equal(await cuenta('partidas', 'asignacion = $1', [a]), 1);
});

test('un examen que no existe: ok false', async () => {
  assert.deepEqual(await borrar('no-existe'), { ok: false, asignaciones: 0 });
});
