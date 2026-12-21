-- =====================================================================
-- Kiron · 11_borrar_examen.sql   (panel nuevo, dic 2026)
-- Borrar un EXAMEN (un juego) desde el panel, solo si NADIE lo ha empezado.
--   · Si alguna de sus asignaciones tiene intentos (partidas): 'juego_en_uso' y no se toca nada (son notas).
--   · Si no: se borran sus asignaciones (sin intentos) y el examen. Los bancos se quedan.
-- Necesita 06_contenido.sql. Se puede ejecutar varias veces.
-- Cómo: Supabase → SQL Editor → New query → pega TODO este archivo → Run. Al final sale una fila: funcion_ok = true · anon_no_puede = true
-- =====================================================================

create or replace function public.profe_borrar_juego(p_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.es_profesor() then raise exception 'no_autorizado'; end if;
  if exists (select 1 from public.partidas pa join public.asignaciones a on a.id = pa.asignacion where a.juego = p_id) then
    raise exception 'juego_en_uso';
  end if;
  delete from public.asignaciones where juego = p_id;
  get diagnostics n = row_count;
  delete from public.juegos where id = p_id;
  return jsonb_build_object('ok', found, 'asignaciones', n);
end $$;

revoke all on function public.profe_borrar_juego(text) from public, anon;
grant execute on function public.profe_borrar_juego(text) to authenticated;

-- Comprobación: las dos deben salir true
select
  (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'profe_borrar_juego')                     as funcion_ok,
  not has_function_privilege('anon', 'public.profe_borrar_juego(text)', 'execute')     as anon_no_puede;
