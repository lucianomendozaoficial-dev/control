-- ================================================================
--  ZUMA · esquema de un súper (una base Supabase por súper)
-- ----------------------------------------------------------------
--  Este archivo BORRA las tablas de Zuma de este proyecto y las
--  vuelve a crear. No toca auth, storage ni otros esquemas.
--
--  Ejecutar en Supabase → SQL Editor.
--  Después correr el seed del súper (productos, cajeras, admin).
-- ================================================================

begin;

create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------
--  LIMPIEZA (sólo objetos de Zuma)
-- ----------------------------------------------------------------
drop function if exists public.zuma_doc_get(text, text);
drop function if exists public.zuma_doc_set(text, jsonb, text);
drop function if exists public.zuma_doc_append(text, jsonb, text);
drop function if exists public.zuma_customer_register(text, text, text, date, text, text);
drop function if exists public.zuma_customer_login(text, text);
drop function if exists public.zuma_customer_profile(text);
drop function if exists public.zuma_customer_update(text, jsonb);
drop function if exists public.zuma_customer_password(text, text, text);
drop function if exists public.zuma_staff_login(text, text);
drop function if exists public.zuma_staff_profile(text);
drop function if exists public.zuma_staff_logout(text);
drop function if exists public.zuma_staff_password(text, text, text);
drop function if exists public.zuma_sale_create(text, jsonb, text);
drop function if exists public.zuma_sale_status(text);
drop function if exists public.zuma_sale_cancel(text, text);
drop function if exists public.zuma_staff_sale_get(text, text);
drop function if exists public.zuma_staff_sale_confirm(text, text, text);
drop function if exists public.zuma_staff_sale_confirm(text, text, text, numeric, numeric);
drop function if exists public.zuma_control_sale_get(text);
drop function if exists public.zuma_staff_sale_cancel(text, text);
drop function if exists public.zuma_staff_pending(text);
drop function if exists public.zuma_pos_sale(text, jsonb);
drop function if exists public.zuma_admin_list_staff(text);
drop function if exists public.zuma_admin_upsert_staff(text, jsonb);
drop function if exists public.zuma_admin_delete_staff(text, text);
drop function if exists public.zuma_admin_stats(text);
drop function if exists public.zuma_central_set_admin(text, text, text, text);
drop function if exists public.zuma_central_upsert_staff(text, jsonb);
drop function if exists public.zuma_central_delete_staff(text, text);
drop function if exists public.zuma_central_list_staff(text);
drop function if exists public.zuma_central_reset_super(text, text);
drop function if exists public.zuma_staff_public_list();
drop function if exists public.zuma_staff_enter(text);

drop table if exists public.central_config cascade;

drop table if exists public.audit_log cascade;
drop table if exists public.live_sales cascade;
drop table if exists public.sessions cascade;
drop table if exists public.staff_auth cascade;
drop table if exists public.customer_auth cascade;
drop table if exists public.docs cascade;

-- ----------------------------------------------------------------
--  TABLAS
-- ----------------------------------------------------------------
create table public.docs (
  key text primary key,
  data jsonb not null default 'null'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.customer_auth (
  dni text primary key,
  password_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.staff_auth (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password_hash text not null,
  nombre text not null,
  role text not null check (role in ('admin','cajera','pos')),
  activo boolean not null default true,
  pin text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.central_config (
  id integer primary key default 1 check (id = 1),
  provision_key text not null,
  updated_at timestamptz not null default now()
);
alter table public.central_config enable row level security;
revoke all on table public.central_config from anon, authenticated;

create table public.sessions (
  token text primary key,
  kind text not null check (kind in ('customer','staff')),
  ref text not null,
  role text,
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now()
);

create table public.live_sales (
  id text primary key,
  fecha timestamptz not null default now(),
  dni text,
  cliente jsonb not null default '{}'::jsonb,
  items jsonb not null default '[]'::jsonb,
  total numeric(14,2) not null default 0,
  metodo_pago text not null default 'efectivo',
  recibido numeric(14,2),
  vuelto numeric(14,2),
  estado text not null default 'pendiente' check (estado in ('pendiente','confirmada','cancelada')),
  cajera text,
  caja text,
  confirmada_en timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.live_sales add column if not exists recibido numeric(14,2);
alter table public.live_sales add column if not exists vuelto numeric(14,2);

create table public.audit_log (
  id bigserial primary key,
  actor text,
  accion text,
  detalle jsonb,
  created_at timestamptz not null default now()
);

create index if not exists sessions_ref_idx on public.sessions (kind, ref);
create index if not exists sessions_exp_idx on public.sessions (expires_at);
create index if not exists live_sales_estado_idx on public.live_sales (estado, fecha desc);
create index if not exists live_sales_dni_idx on public.live_sales (dni);

-- Nadie entra directo a las tablas: todo pasa por las funciones de abajo.
alter table public.docs enable row level security;
alter table public.customer_auth enable row level security;
alter table public.staff_auth enable row level security;
alter table public.sessions enable row level security;
alter table public.live_sales enable row level security;
alter table public.audit_log enable row level security;

revoke all on public.docs from anon, authenticated;
revoke all on public.customer_auth from anon, authenticated;
revoke all on public.staff_auth from anon, authenticated;
revoke all on public.sessions from anon, authenticated;
revoke all on public.live_sales from anon, authenticated;
revoke all on public.audit_log from anon, authenticated;
revoke all on sequence public.audit_log_id_seq from anon, authenticated;

-- ----------------------------------------------------------------
--  HELPERS INTERNOS
-- ----------------------------------------------------------------
create or replace function public.zuma_session_create(p_kind text, p_ref text, p_role text default null)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_token text;
begin
  delete from public.sessions where expires_at < now();
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.sessions (token, kind, ref, role)
  values (v_token, p_kind, p_ref, p_role);
  return v_token;
end $$;

create or replace function public.zuma_customer_require(p_token text)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text;
begin
  select ref into v_dni
  from public.sessions
  where token = p_token and kind = 'customer' and expires_at > now();
  if v_dni is null then
    raise exception 'SESION_INVALIDA';
  end if;
  return v_dni;
end $$;

create or replace function public.zuma_staff_require(p_token text, p_roles text[] default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id uuid;
  v_staff public.staff_auth%rowtype;
begin
  select ref::uuid into v_id
  from public.sessions
  where token = p_token and kind = 'staff' and expires_at > now();
  if v_id is null then
    raise exception 'SESION_INVALIDA';
  end if;
  select * into v_staff from public.staff_auth where id = v_id and activo = true;
  if not found then
    raise exception 'SESION_INVALIDA';
  end if;
  if p_roles is not null and not (v_staff.role = any(p_roles)) then
    raise exception 'SIN_PERMISO';
  end if;
  return jsonb_build_object(
    'id', v_staff.id, 'username', v_staff.username, 'nombre', v_staff.nombre,
    'role', v_staff.role, 'pin', v_staff.pin
  );
end $$;

create or replace function public.zuma_customer_get(p_dni text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_doc jsonb;
  v_profile jsonb;
begin
  select data into v_doc from public.docs where key = 'usuarios.json';
  if v_doc is null or jsonb_typeof(v_doc) <> 'array' then
    return '{}'::jsonb;
  end if;
  select value into v_profile
  from jsonb_array_elements(v_doc)
  where value->>'dni' = p_dni
  limit 1;
  return coalesce(v_profile, '{}'::jsonb);
end $$;

create or replace function public.zuma_customer_put(p_dni text, p_profile jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_doc jsonb;
  v_new jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_found boolean := false;
begin
  select data into v_doc from public.docs where key = 'usuarios.json' for update;
  if v_doc is null or jsonb_typeof(v_doc) <> 'array' then
    v_doc := '[]'::jsonb;
  end if;
  for v_elem in select value from jsonb_array_elements(v_doc) loop
    if v_elem->>'dni' = p_dni then
      v_new := v_new || jsonb_build_array(p_profile);
      v_found := true;
    else
      v_new := v_new || jsonb_build_array(v_elem);
    end if;
  end loop;
  if not v_found then
    v_new := v_new || jsonb_build_array(p_profile);
  end if;
  insert into public.docs (key, data) values ('usuarios.json', v_new)
  on conflict (key) do update set data = excluded.data, updated_at = now();
  return p_profile;
end $$;

create or replace function public.zuma_json_append(p_key text, p_item jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_doc jsonb;
begin
  select data into v_doc from public.docs where key = p_key for update;
  if v_doc is null or jsonb_typeof(v_doc) <> 'array' then
    v_doc := jsonb_build_array(p_item);
    insert into public.docs (key, data) values (p_key, v_doc)
    on conflict (key) do update set data = excluded.data, updated_at = now();
  else
    v_doc := v_doc || jsonb_build_array(p_item);
    update public.docs set data = v_doc, updated_at = now() where key = p_key;
  end if;
  return v_doc;
end $$;

create or replace function public.zuma_new_sale_id()
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id text;
begin
  loop
    v_id := 'Z-' || upper(substr(encode(extensions.gen_random_bytes(5), 'hex'), 1, 10));
    exit when not exists (select 1 from public.live_sales where id = v_id);
  end loop;
  return v_id;
end $$;

-- ----------------------------------------------------------------
--  DOCUMENTOS (compatibilidad con los JSON actuales)
-- ----------------------------------------------------------------
create or replace function public.zuma_doc_get(p_key text, p_token text default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_data jsonb;
begin
  if p_key in ('productos.json', 'config.json') then
    select data into v_data from public.docs where key = p_key;
    return coalesce(v_data, 'null'::jsonb);
  end if;
  perform public.zuma_staff_require(p_token, null);
  select data into v_data from public.docs where key = p_key;
  return coalesce(v_data, 'null'::jsonb);
end $$;

create or replace function public.zuma_doc_set(p_key text, p_data jsonb, p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_staff jsonb;
begin
  v_staff := public.zuma_staff_require(p_token, null);
  if p_key <> 'ventas.json'
     and p_key not like 'cobros-caja/%'
     and (v_staff->>'role') <> 'admin' then
    raise exception 'SIN_PERMISO';
  end if;
  insert into public.docs (key, data) values (p_key, coalesce(p_data, 'null'::jsonb))
  on conflict (key) do update set data = excluded.data, updated_at = now();
  return p_data;
end $$;

create or replace function public.zuma_doc_append(p_key text, p_item jsonb, p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.zuma_staff_require(p_token, array['admin','cajera','pos']);
  if p_key <> 'ventas.json' and p_key not like 'cobros-caja/%' then
    raise exception 'SIN_PERMISO';
  end if;
  return public.zuma_json_append(p_key, p_item);
end $$;

-- ----------------------------------------------------------------
--  CLIENTES
-- ----------------------------------------------------------------
create or replace function public.zuma_customer_register(
  p_nombre text, p_apellido text, p_dni text, p_nacimiento date,
  p_celular text, p_password text
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text := regexp_replace(coalesce(p_dni, ''), '[^0-9]', '', 'g');
  v_existing jsonb;
  v_profile jsonb;
  v_token text;
begin
  if length(trim(coalesce(p_nombre, ''))) < 1
     or length(trim(coalesce(p_apellido, ''))) < 1
     or length(v_dni) < 6
     or p_nacimiento is null
     or length(regexp_replace(coalesce(p_celular, ''), '[^0-9]', '', 'g')) < 6
     or length(coalesce(p_password, '')) < 6 then
    return jsonb_build_object('ok', false, 'error', 'DATOS_INCOMPLETOS');
  end if;
  if exists (select 1 from public.customer_auth where dni = v_dni) then
    return jsonb_build_object('ok', false, 'error', 'DNI_YA_REGISTRADO');
  end if;

  v_existing := public.zuma_customer_get(v_dni);
  v_profile := coalesce(nullif(v_existing, '{}'::jsonb), '{}'::jsonb) || jsonb_build_object(
    'dni', v_dni,
    'nombre', trim(p_nombre),
    'apellido', trim(p_apellido),
    'nacimiento', to_char(p_nacimiento, 'YYYY-MM-DD'),
    'celular', trim(p_celular),
    'fechaRegistro', coalesce(v_existing->>'fechaRegistro', now()::text),
    'compras', coalesce((v_existing->>'compras')::numeric, 0),
    'totalGastado', coalesce((v_existing->>'totalGastado')::numeric, 0),
    'historial', coalesce(v_existing->'historial', '[]'::jsonb),
    'ultimoAcceso', now()::text
  );
  insert into public.customer_auth (dni, password_hash)
  values (v_dni, extensions.crypt(p_password, extensions.gen_salt('bf', 10)));
  perform public.zuma_customer_put(v_dni, v_profile);
  v_token := public.zuma_session_create('customer', v_dni, null);
  return jsonb_build_object('ok', true, 'token', v_token, 'profile', v_profile);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'DNI_YA_REGISTRADO');
end $$;

create or replace function public.zuma_customer_login(p_dni text, p_password text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text := regexp_replace(coalesce(p_dni, ''), '[^0-9]', '', 'g');
  v_hash text;
  v_profile jsonb;
  v_token text;
begin
  select password_hash into v_hash from public.customer_auth where dni = v_dni;
  if v_hash is null or extensions.crypt(coalesce(p_password, ''), v_hash) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'DNI_O_PASSWORD');
  end if;
  v_profile := public.zuma_customer_get(v_dni);
  if v_profile = '{}'::jsonb then
    v_profile := jsonb_build_object('dni', v_dni, 'nombre', 'Cliente', 'apellido', '');
  end if;
  v_profile := v_profile || jsonb_build_object('ultimoAcceso', now()::text);
  perform public.zuma_customer_put(v_dni, v_profile);
  v_token := public.zuma_session_create('customer', v_dni, null);
  return jsonb_build_object('ok', true, 'token', v_token, 'profile', v_profile);
end $$;

create or replace function public.zuma_customer_profile(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text;
  v_profile jsonb;
begin
  v_dni := public.zuma_customer_require(p_token);
  v_profile := public.zuma_customer_get(v_dni);
  return coalesce(v_profile, '{}'::jsonb);
end $$;

create or replace function public.zuma_customer_update(p_token text, p_fields jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text;
  v_profile jsonb;
  v_key text;
  v_allowed text[] := array['nombre','apellido','celular','email','foto','localidad','estado_civil','profesion','notas','nacimiento'];
begin
  v_dni := public.zuma_customer_require(p_token);
  v_profile := public.zuma_customer_get(v_dni);
  for v_key in select jsonb_object_keys(coalesce(p_fields, '{}'::jsonb)) loop
    if v_key = any(v_allowed) then
      if v_key = 'foto' and length(coalesce(p_fields->>v_key, '')) > 400000 then
        return jsonb_build_object('ok', false, 'error', 'FOTO_GRANDE');
      end if;
      v_profile := jsonb_set(v_profile, array[v_key], p_fields->v_key, true);
    end if;
  end loop;
  v_profile := v_profile || jsonb_build_object('updatedAt', now()::text);
  perform public.zuma_customer_put(v_dni, v_profile);
  return jsonb_build_object('ok', true, 'profile', v_profile);
end $$;

create or replace function public.zuma_customer_password(p_token text, p_old text, p_new text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text;
  v_hash text;
begin
  v_dni := public.zuma_customer_require(p_token);
  if length(coalesce(p_new, '')) < 6 then
    return jsonb_build_object('ok', false, 'error', 'PASSWORD_CORTA');
  end if;
  select password_hash into v_hash from public.customer_auth where dni = v_dni for update;
  if v_hash is null or extensions.crypt(coalesce(p_old, ''), v_hash) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'PASSWORD_INCORRECTA');
  end if;
  update public.customer_auth
  set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), updated_at = now()
  where dni = v_dni;
  return jsonb_build_object('ok', true);
end $$;

-- ----------------------------------------------------------------
--  CAJERAS / POS / ADMIN
-- ----------------------------------------------------------------
create or replace function public.zuma_staff_login(p_username text, p_password text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_staff public.staff_auth%rowtype;
  v_token text;
begin
  select * into v_staff
  from public.staff_auth
  where lower(username) = lower(trim(coalesce(p_username, ''))) and activo = true;
  if not found or extensions.crypt(coalesce(p_password, ''), v_staff.password_hash) <> v_staff.password_hash then
    return jsonb_build_object('ok', false, 'error', 'USUARIO_O_PASSWORD');
  end if;
  v_token := public.zuma_session_create('staff', v_staff.id::text, v_staff.role);
  return jsonb_build_object(
    'ok', true, 'token', v_token,
    'staff', jsonb_build_object(
      'id', v_staff.id, 'username', v_staff.username, 'nombre', v_staff.nombre,
      'role', v_staff.role, 'pin', v_staff.pin
    )
  );
end $$;

create or replace function public.zuma_staff_profile(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  return public.zuma_staff_require(p_token, null);
end $$;

create or replace function public.zuma_staff_logout(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from public.sessions where token = p_token;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zuma_staff_password(p_token text, p_old text, p_new text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_staff jsonb;
  v_hash text;
begin
  v_staff := public.zuma_staff_require(p_token, null);
  if length(coalesce(p_new, '')) < 6 then
    return jsonb_build_object('ok', false, 'error', 'PASSWORD_CORTA');
  end if;
  select password_hash into v_hash from public.staff_auth where id = (v_staff->>'id')::uuid for update;
  if v_hash is null or extensions.crypt(coalesce(p_old, ''), v_hash) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'PASSWORD_INCORRECTA');
  end if;
  update public.staff_auth
  set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = (v_staff->>'id')::uuid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zuma_admin_list_staff(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_list jsonb;
begin
  perform public.zuma_staff_require(p_token, array['admin']);
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'username', username, 'nombre', nombre, 'role', role,
    'activo', activo, 'pin', pin, 'created_at', created_at
  ) order by nombre), '[]'::jsonb) into v_list
  from public.staff_auth;
  return v_list;
end $$;

create or replace function public.zuma_admin_upsert_staff(p_token text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin jsonb;
  v_id uuid := nullif(p_data->>'id', '')::uuid;
  v_username text := lower(trim(coalesce(p_data->>'username', '')));
  v_nombre text := trim(coalesce(p_data->>'nombre', ''));
  v_role text := coalesce(nullif(p_data->>'role', ''), 'cajera');
  v_pin text := nullif(trim(coalesce(p_data->>'pin', '')), '');
  v_password text := coalesce(p_data->>'password', '');
  v_activo boolean := coalesce((p_data->>'activo')::boolean, true);
  v_staff public.staff_auth%rowtype;
begin
  v_admin := public.zuma_staff_require(p_token, array['admin']);
  if v_nombre = '' or length(v_username) < 3 then
    return jsonb_build_object('ok', false, 'error', 'DATOS_INCOMPLETOS');
  end if;
  if v_role not in ('admin','cajera','pos') then
    return jsonb_build_object('ok', false, 'error', 'ROL_INVALIDO');
  end if;

  if v_id is not null then
    select * into v_staff from public.staff_auth where id = v_id for update;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
    end if;
    update public.staff_auth
    set username = v_username, nombre = v_nombre, role = v_role,
        pin = v_pin, activo = v_activo, updated_at = now(),
        password_hash = case when length(v_password) >= 6
          then extensions.crypt(v_password, extensions.gen_salt('bf', 10))
          else password_hash end
    where id = v_id
    returning * into v_staff;
  else
    if length(v_password) < 6 then
      return jsonb_build_object('ok', false, 'error', 'PASSWORD_CORTA');
    end if;
    insert into public.staff_auth (username, password_hash, nombre, role, activo, pin)
    values (v_username, extensions.crypt(v_password, extensions.gen_salt('bf', 10)), v_nombre, v_role, v_activo, v_pin)
    returning * into v_staff;
  end if;

  return jsonb_build_object(
    'ok', true,
    'staff', jsonb_build_object(
      'id', v_staff.id, 'username', v_staff.username, 'nombre', v_staff.nombre,
      'role', v_staff.role, 'activo', v_staff.activo, 'pin', v_staff.pin
    )
  );
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'USUARIO_YA_EXISTE');
end $$;

create or replace function public.zuma_admin_delete_staff(p_token text, p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_admin jsonb;
  v_id uuid;
  v_role text;
  v_admins int;
begin
  v_admin := public.zuma_staff_require(p_token, array['admin']);
  v_id := p_id::uuid;
  if v_id = (v_admin->>'id')::uuid then
    return jsonb_build_object('ok', false, 'error', 'NO_TE_PODES_BORRAR');
  end if;
  select role into v_role from public.staff_auth where id = v_id;
  if v_role = 'admin' then
    select count(*) into v_admins from public.staff_auth where role = 'admin' and activo = true;
    if v_admins <= 1 then
      return jsonb_build_object('ok', false, 'error', 'ULTIMO_ADMIN');
    end if;
  end if;
  delete from public.sessions where kind = 'staff' and ref = v_id::text;
  delete from public.staff_auth where id = v_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zuma_central_check(p_key text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.central_config
    where id = 1 and provision_key = coalesce(p_key, '')
  );
$$;

create or replace function public.zuma_central_set_admin(
  p_key text, p_username text, p_password text, p_nombre text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_username text := lower(trim(coalesce(p_username, '')));
  v_nombre text := nullif(trim(coalesce(p_nombre, '')), '');
  v_staff public.staff_auth%rowtype;
begin
  if not public.zuma_central_check(p_key) then
    return jsonb_build_object('ok', false, 'error', 'NO_AUTORIZADO');
  end if;
  if length(v_username) < 3 or length(coalesce(p_password, '')) < 6 then
    return jsonb_build_object('ok', false, 'error', 'DATOS_INCOMPLETOS');
  end if;
  insert into public.staff_auth (username, password_hash, nombre, role, activo)
  values (v_username, extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
          coalesce(v_nombre, initcap(v_username) || ' Admin'), 'admin', true)
  on conflict (username) do update set
    password_hash = excluded.password_hash,
    nombre = coalesce(v_nombre, staff_auth.nombre),
    role = 'admin', activo = true, updated_at = now()
  returning * into v_staff;
  return jsonb_build_object('ok', true, 'staff', jsonb_build_object(
    'id', v_staff.id, 'username', v_staff.username, 'nombre', v_staff.nombre,
    'role', v_staff.role, 'activo', v_staff.activo
  ));
end $$;

create or replace function public.zuma_central_upsert_staff(p_key text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id uuid := nullif(p_data->>'id', '')::uuid;
  v_username text := lower(trim(coalesce(p_data->>'username', '')));
  v_nombre text := trim(coalesce(p_data->>'nombre', ''));
  v_role text := coalesce(nullif(p_data->>'role', ''), 'cajera');
  v_password text := coalesce(p_data->>'password', '');
  v_activo boolean := coalesce((p_data->>'activo')::boolean, true);
  v_staff public.staff_auth%rowtype;
begin
  if not public.zuma_central_check(p_key) then
    return jsonb_build_object('ok', false, 'error', 'NO_AUTORIZADO');
  end if;
  if v_nombre = '' or length(v_username) < 3 then
    return jsonb_build_object('ok', false, 'error', 'DATOS_INCOMPLETOS');
  end if;
  if v_role not in ('cajera','pos','admin') then
    return jsonb_build_object('ok', false, 'error', 'ROL_INVALIDO');
  end if;

  if v_id is not null then
    select * into v_staff from public.staff_auth where id = v_id for update;
    if not found then return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA'); end if;
    update public.staff_auth set
      username = v_username, nombre = v_nombre, role = v_role, activo = v_activo,
      updated_at = now(),
      password_hash = case when length(v_password) >= 6
        then extensions.crypt(v_password, extensions.gen_salt('bf', 10))
        else password_hash end
    where id = v_id
    returning * into v_staff;
  else
    if length(v_password) < 6 then
      return jsonb_build_object('ok', false, 'error', 'PASSWORD_CORTA');
    end if;
    insert into public.staff_auth (username, password_hash, nombre, role, activo)
    values (v_username, extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
            v_nombre, v_role, v_activo)
    returning * into v_staff;
  end if;

  return jsonb_build_object('ok', true, 'staff', jsonb_build_object(
    'id', v_staff.id, 'username', v_staff.username, 'nombre', v_staff.nombre,
    'role', v_staff.role, 'activo', v_staff.activo
  ));
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'USUARIO_YA_EXISTE');
end $$;

create or replace function public.zuma_central_delete_staff(p_key text, p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id uuid := p_id::uuid;
  v_role text;
  v_admins int;
begin
  if not public.zuma_central_check(p_key) then
    return jsonb_build_object('ok', false, 'error', 'NO_AUTORIZADO');
  end if;
  select role into v_role from public.staff_auth where id = v_id;
  if v_role = 'admin' then
    select count(*) into v_admins from public.staff_auth where role = 'admin' and activo = true;
    if v_admins <= 1 then return jsonb_build_object('ok', false, 'error', 'ULTIMO_ADMIN'); end if;
  end if;
  delete from public.sessions where kind = 'staff' and ref = v_id::text;
  delete from public.staff_auth where id = v_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zuma_central_list_staff(p_key text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_list jsonb;
begin
  if not public.zuma_central_check(p_key) then
    return jsonb_build_object('ok', false, 'error', 'NO_AUTORIZADO');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'username', username, 'nombre', nombre, 'role', role,
    'activo', activo, 'created_at', created_at
  ) order by nombre), '[]'::jsonb) into v_list
  from public.staff_auth;
  return v_list;
end $$;

create or replace function public.zuma_central_reset_super(p_key text, p_confirm text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_docs int;
  v_staff int;
  v_sales int;
begin
  if not public.zuma_central_check(p_key) then
    return jsonb_build_object('ok', false, 'error', 'NO_AUTORIZADO');
  end if;
  if upper(trim(coalesce(p_confirm, ''))) <> 'BORRAR' then
    return jsonb_build_object('ok', false, 'error', 'CONFIRMACION_INVALIDA');
  end if;
  delete from public.live_sales; get diagnostics v_sales = row_count;
  delete from public.sessions;
  delete from public.audit_log;
  delete from public.customer_auth;
  delete from public.staff_auth; get diagnostics v_staff = row_count;
  delete from public.docs; get diagnostics v_docs = row_count;
  return jsonb_build_object('ok', true, 'docs', v_docs, 'staff', v_staff, 'ventas', v_sales);
end $$;

create or replace function public.zuma_staff_public_list()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'nombre', nombre, 'role', role
  ) order by nombre), '[]'::jsonb)
  from public.staff_auth
  where activo = true and role in ('cajera','pos');
$$;

create or replace function public.zuma_staff_enter(p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_staff public.staff_auth%rowtype;
  v_token text;
begin
  select * into v_staff from public.staff_auth
  where id = p_id::uuid and activo = true and role in ('cajera','pos');
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
  end if;
  v_token := public.zuma_session_create('staff', v_staff.id::text, v_staff.role);
  return jsonb_build_object('ok', true, 'token', v_token, 'staff', jsonb_build_object(
    'id', v_staff.id, 'username', v_staff.username, 'nombre', v_staff.nombre,
    'role', v_staff.role
  ));
end $$;

-- ----------------------------------------------------------------
--  VENTAS EN TIEMPO REAL
-- ----------------------------------------------------------------
create or replace function public.zuma_sale_create(p_token text, p_items jsonb, p_metodo text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text;
  v_profile jsonb;
  v_total numeric := 0;
  v_id text;
  v_item jsonb;
begin
  v_dni := public.zuma_customer_require(p_token);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'CARRITO_VACIO');
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_total := v_total + coalesce((v_item->>'subtotal')::numeric, 0);
  end loop;
  if v_total <= 0 then
    return jsonb_build_object('ok', false, 'error', 'TOTAL_INVALIDO');
  end if;
  v_profile := public.zuma_customer_get(v_dni);
  v_id := public.zuma_new_sale_id();
  insert into public.live_sales (id, dni, cliente, items, total, metodo_pago, estado)
  values (
    v_id, v_dni, jsonb_build_object(
      'nombre', v_profile->>'nombre', 'apellido', v_profile->>'apellido',
      'dni', v_dni, 'celular', v_profile->>'celular'
    ),
    p_items, v_total, coalesce(nullif(p_metodo, ''), 'efectivo'), 'pendiente'
  );
  return jsonb_build_object(
    'ok', true, 'id', v_id, 'total', v_total,
    'estado', 'pendiente', 'fecha', now()
  );
end $$;

create or replace function public.zuma_sale_create_global(
  p_dni text, p_cliente jsonb, p_items jsonb, p_metodo text
)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text := regexp_replace(coalesce(p_dni, ''), '[^0-9]', '', 'g');
  v_cliente jsonb := coalesce(p_cliente, '{}'::jsonb);
  v_total numeric := 0;
  v_id text;
  v_item jsonb;
begin
  if length(v_dni) < 6 then
    return jsonb_build_object('ok', false, 'error', 'DNI_INVALIDO');
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'CARRITO_VACIO');
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_total := v_total + coalesce((v_item->>'subtotal')::numeric, 0);
  end loop;
  if v_total <= 0 then
    return jsonb_build_object('ok', false, 'error', 'TOTAL_INVALIDO');
  end if;
  v_id := public.zuma_new_sale_id();
  insert into public.live_sales (id, dni, cliente, items, total, metodo_pago, estado)
  values (
    v_id, v_dni,
    jsonb_build_object(
      'nombre', coalesce(v_cliente->>'nombre', 'Cliente'),
      'apellido', coalesce(v_cliente->>'apellido', ''),
      'dni', v_dni,
      'celular', coalesce(v_cliente->>'celular', '')
    ),
    p_items, v_total, coalesce(nullif(p_metodo, ''), 'efectivo'), 'pendiente'
  );
  return jsonb_build_object(
    'ok', true, 'id', v_id, 'total', v_total,
    'estado', 'pendiente', 'fecha', now()
  );
end $$;

create or replace function public.zuma_sale_status(p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_sale public.live_sales%rowtype;
begin
  select * into v_sale from public.live_sales where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
  end if;
  return jsonb_build_object(
    'ok', true, 'id', v_sale.id, 'estado', v_sale.estado,
    'total', v_sale.total, 'cajera', v_sale.cajera,
    'confirmadaEn', v_sale.confirmada_en, 'fecha', v_sale.fecha
  );
end $$;

-- Control de salida: sólo lectura de una venta confirmada.
create or replace function public.zuma_control_sale_get(p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_sale public.live_sales%rowtype;
begin
  select * into v_sale from public.live_sales
  where id = upper(trim(coalesce(p_id, '')));
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
  end if;
  if v_sale.estado <> 'confirmada' then
    return jsonb_build_object('ok', false, 'error', 'NO_CONFIRMADA', 'estado', v_sale.estado);
  end if;
  return jsonb_build_object(
    'ok', true,
    'sale', jsonb_build_object(
      'id', v_sale.id,
      'fecha', v_sale.fecha,
      'cliente', v_sale.cliente,
      'items', v_sale.items,
      'total', v_sale.total,
      'metodoPago', v_sale.metodo_pago,
      'recibido', v_sale.recibido,
      'vuelto', v_sale.vuelto,
      'cajera', v_sale.cajera,
      'caja', v_sale.caja,
      'confirmadaEn', v_sale.confirmada_en,
      'estado', v_sale.estado
    )
  );
end $$;

create or replace function public.zuma_sale_cancel(p_token text, p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text;
  v_sale public.live_sales%rowtype;
begin
  v_dni := public.zuma_customer_require(p_token);
  select * into v_sale from public.live_sales where id = p_id and dni = v_dni for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
  end if;
  if v_sale.estado = 'confirmada' then
    return jsonb_build_object('ok', false, 'error', 'YA_CONFIRMADA');
  end if;
  update public.live_sales set estado = 'cancelada', updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zuma_sale_cancel_global(p_dni text, p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_dni text := regexp_replace(coalesce(p_dni, ''), '[^0-9]', '', 'g');
  v_sale public.live_sales%rowtype;
begin
  select * into v_sale from public.live_sales
  where id = upper(trim(p_id)) and dni = v_dni and estado = 'pendiente'
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
  end if;
  update public.live_sales set estado = 'cancelada', updated_at = now() where id = v_sale.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zuma_staff_sale_get(p_token text, p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_staff jsonb;
  v_sale public.live_sales%rowtype;
  v_profile jsonb;
begin
  v_staff := public.zuma_staff_require(p_token, array['admin','cajera','pos']);
  select * into v_sale from public.live_sales where id = upper(trim(p_id));
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
  end if;
  v_profile := case when v_sale.dni is null then '{}'::jsonb
                    else public.zuma_customer_get(v_sale.dni) end;
  return jsonb_build_object(
    'ok', true, 'sale', jsonb_build_object(
      'id', v_sale.id, 'fecha', v_sale.fecha, 'dni', v_sale.dni,
      'cliente', v_sale.cliente, 'perfil', v_profile,
      'items', v_sale.items, 'total', v_sale.total,
      'metodoPago', v_sale.metodo_pago, 'estado', v_sale.estado,
      'recibido', v_sale.recibido, 'vuelto', v_sale.vuelto,
      'cajera', v_sale.cajera, 'caja', v_sale.caja,
      'confirmadaEn', v_sale.confirmada_en
    )
  );
end $$;

create or replace function public.zuma_staff_sale_confirm(
  p_token text, p_id text, p_caja text default null,
  p_recibido numeric default null, p_vuelto numeric default null
)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_staff jsonb;
  v_sale public.live_sales%rowtype;
  v_profile jsonb;
  v_entry jsonb;
  v_legacy jsonb;
  v_metodo text;
  v_recibido numeric;
  v_vuelto numeric;
begin
  v_staff := public.zuma_staff_require(p_token, array['admin','cajera','pos']);
  select * into v_sale from public.live_sales where id = upper(trim(p_id)) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
  end if;
  if v_sale.estado = 'cancelada' then
    return jsonb_build_object('ok', false, 'error', 'CANCELADA');
  end if;
  if v_sale.estado = 'confirmada' then
    return jsonb_build_object('ok', true, 'yaEstaba', true, 'id', v_sale.id,
      'sale', jsonb_build_object(
        'id', v_sale.id, 'total', v_sale.total, 'metodoPago', v_sale.metodo_pago,
        'recibido', v_sale.recibido, 'vuelto', v_sale.vuelto,
        'cajera', v_sale.cajera, 'caja', v_sale.caja,
        'cliente', v_sale.cliente, 'items', v_sale.items,
        'fecha', v_sale.fecha, 'confirmadaEn', v_sale.confirmada_en
      ));
  end if;

  v_metodo := lower(coalesce(v_sale.metodo_pago, 'efectivo'));
  v_recibido := null;
  v_vuelto := null;
  if v_metodo = 'efectivo' then
    if p_recibido is null then
      return jsonb_build_object('ok', false, 'error', 'FALTA_RECIBIDO');
    end if;
    if p_recibido < v_sale.total then
      return jsonb_build_object('ok', false, 'error', 'RECIBIDO_INSUFICIENTE',
        'total', v_sale.total, 'recibido', p_recibido);
    end if;
    v_recibido := round(p_recibido, 2);
    v_vuelto := round(p_recibido - v_sale.total, 2);
  end if;

  update public.live_sales
  set estado = 'confirmada', cajera = v_staff->>'nombre',
      caja = nullif(trim(coalesce(p_caja, '')), ''),
      recibido = v_recibido, vuelto = v_vuelto,
      confirmada_en = now(), updated_at = now()
  where id = v_sale.id
  returning * into v_sale;

  v_legacy := jsonb_build_object(
    'id', v_sale.id, 'numero', v_sale.id, 'fecha', v_sale.fecha,
    'cliente', v_sale.cliente, 'cajera', v_staff->>'nombre',
    'caja', coalesce(v_sale.caja, ''), 'metodoPago', v_sale.metodo_pago,
    'pago', jsonb_build_object('metodo', v_sale.metodo_pago,
      'recibido', v_sale.recibido, 'vuelto', v_sale.vuelto),
    'recibido', v_sale.recibido, 'vuelto', v_sale.vuelto,
    'total', v_sale.total, 'items', v_sale.items,
    'estado', 'confirmada', 'confirmadaEn', v_sale.confirmada_en
  );
  perform public.zuma_json_append('ventas.json', v_legacy);

  if v_sale.dni is not null then
    v_profile := public.zuma_customer_get(v_sale.dni);
    if v_profile = '{}'::jsonb then
      v_profile := jsonb_build_object(
        'dni', v_sale.dni,
        'nombre', coalesce(v_sale.cliente->>'nombre', 'Cliente'),
        'apellido', coalesce(v_sale.cliente->>'apellido', ''),
        'celular', coalesce(v_sale.cliente->>'celular', ''),
        'fechaRegistro', v_sale.fecha,
        'compras', 0,
        'totalGastado', 0,
        'historial', '[]'::jsonb
      );
    end if;
    v_entry := jsonb_build_object(
      'numero', v_sale.id, 'fecha', v_sale.fecha, 'total', v_sale.total,
      'cajera', v_staff->>'nombre', 'metodoPago', v_sale.metodo_pago,
      'recibido', v_sale.recibido, 'vuelto', v_sale.vuelto,
      'items', v_sale.items
    );
    v_profile := v_profile || jsonb_build_object(
      'nombre', coalesce(nullif(v_sale.cliente->>'nombre', ''), v_profile->>'nombre', 'Cliente'),
      'apellido', coalesce(v_sale.cliente->>'apellido', v_profile->>'apellido', ''),
      'celular', coalesce(nullif(v_sale.cliente->>'celular', ''), v_profile->>'celular', ''),
      'compras', coalesce((v_profile->>'compras')::numeric, 0) + 1,
      'totalGastado', coalesce((v_profile->>'totalGastado')::numeric, 0) + v_sale.total,
      'ultimaCompra', v_sale.fecha,
      'historial', jsonb_build_array(v_entry) || coalesce(v_profile->'historial', '[]'::jsonb)
    );
    perform public.zuma_customer_put(v_sale.dni, v_profile);
  end if;

  insert into public.audit_log (actor, accion, detalle)
  values (v_staff->>'nombre', 'venta_confirmada', v_legacy);

  return jsonb_build_object('ok', true, 'sale', v_legacy, 'perfil', coalesce(v_profile, '{}'::jsonb));
end $$;

create or replace function public.zuma_staff_sale_cancel(p_token text, p_id text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_staff jsonb;
begin
  v_staff := public.zuma_staff_require(p_token, array['admin','cajera','pos']);
  update public.live_sales
  set estado = 'cancelada', updated_at = now()
  where id = upper(trim(p_id)) and estado = 'pendiente';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'NO_ENCONTRADA');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.zuma_staff_pending(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_list jsonb;
begin
  perform public.zuma_staff_require(p_token, array['admin','cajera','pos']);
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'fecha', fecha, 'cliente', cliente, 'total', total,
    'metodoPago', metodo_pago, 'items', items
  ) order by fecha desc), '[]'::jsonb) into v_list
  from (
    select * from public.live_sales
    where estado = 'pendiente' and fecha > now() - interval '2 hours'
    order by fecha desc limit 50
  ) t;
  return v_list;
end $$;

create or replace function public.zuma_pos_sale(p_token text, p_sale jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_staff jsonb;
  v_id text := nullif(trim(coalesce(p_sale->>'id', '')), '');
  v_items jsonb := coalesce(p_sale->'items', '[]'::jsonb);
  v_total numeric := 0;
  v_item jsonb;
  v_dni text := nullif(regexp_replace(coalesce(p_sale->>'dni', ''), '[^0-9]', '', 'g'), '');
  v_cliente jsonb := coalesce(p_sale->'cliente', '{}'::jsonb);
  v_metodo text := coalesce(nullif(p_sale->>'metodoPago', ''), 'efectivo');
  v_fecha timestamptz := coalesce((p_sale->>'fecha')::timestamptz, now());
  v_legacy jsonb;
  v_profile jsonb;
  v_entry jsonb;
begin
  v_staff := public.zuma_staff_require(p_token, array['admin','cajera','pos']);
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'CARRITO_VACIO');
  end if;
  v_total := coalesce(nullif(p_sale->>'total', '')::numeric, 0);
  if v_total <= 0 then
    for v_item in select value from jsonb_array_elements(v_items) loop
      v_total := v_total + coalesce((v_item->>'subtotal')::numeric, 0);
    end loop;
  end if;
  if v_total <= 0 then
    return jsonb_build_object('ok', false, 'error', 'TOTAL_INVALIDO');
  end if;
  if v_id is null then
    v_id := public.zuma_new_sale_id();
  end if;

  insert into public.live_sales (
    id, fecha, dni, cliente, items, total, metodo_pago, estado, cajera, caja, confirmada_en
  ) values (
    v_id, v_fecha, v_dni, v_cliente, v_items, v_total, v_metodo, 'confirmada',
    v_staff->>'nombre', nullif(trim(coalesce(p_sale->>'caja', '')), ''), now()
  ) on conflict (id) do nothing;

  v_legacy := jsonb_build_object(
    'id', v_id, 'numero', v_id, 'fecha', v_fecha, 'cliente', v_cliente,
    'cajera', v_staff->>'nombre', 'caja', coalesce(p_sale->>'caja', ''),
    'metodoPago', v_metodo, 'pago', jsonb_build_object('metodo', v_metodo),
    'total', v_total, 'items', v_items, 'estado', 'confirmada', 'confirmadaEn', now()
  );
  perform public.zuma_json_append('ventas.json', v_legacy);

  if v_dni is not null then
    v_profile := public.zuma_customer_get(v_dni);
    if v_profile <> '{}'::jsonb then
      v_entry := jsonb_build_object(
        'numero', v_id, 'fecha', v_fecha, 'total', v_total,
        'cajera', v_staff->>'nombre', 'metodoPago', v_metodo, 'items', v_items
      );
      v_profile := v_profile || jsonb_build_object(
        'compras', coalesce((v_profile->>'compras')::numeric, 0) + 1,
        'totalGastado', coalesce((v_profile->>'totalGastado')::numeric, 0) + v_total,
        'ultimaCompra', v_fecha,
        'historial', jsonb_build_array(v_entry) || coalesce(v_profile->'historial', '[]'::jsonb)
      );
      perform public.zuma_customer_put(v_dni, v_profile);
    end if;
  end if;

  insert into public.audit_log (actor, accion, detalle)
  values (v_staff->>'nombre', 'pos_venta', v_legacy);
  return jsonb_build_object('ok', true, 'sale', v_legacy);
end $$;

create or replace function public.zuma_admin_stats(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_result jsonb;
begin
  perform public.zuma_staff_require(p_token, array['admin']);
  select jsonb_build_object(
    'ventas', (select count(*) from public.live_sales where estado = 'confirmada'),
    'pendientes', (select count(*) from public.live_sales where estado = 'pendiente'),
    'staff', (select count(*) from public.staff_auth where activo = true),
    'clientes', (select count(*) from public.customer_auth)
  ) into v_result;
  return v_result;
end $$;

-- ----------------------------------------------------------------
--  PERMISOS DE EJECUCIÓN
-- ----------------------------------------------------------------
grant execute on function public.zuma_doc_get(text, text) to anon, authenticated;
grant execute on function public.zuma_doc_set(text, jsonb, text) to anon, authenticated;
grant execute on function public.zuma_doc_append(text, jsonb, text) to anon, authenticated;
grant execute on function public.zuma_customer_register(text, text, text, date, text, text) to anon, authenticated;
grant execute on function public.zuma_customer_login(text, text) to anon, authenticated;
grant execute on function public.zuma_customer_profile(text) to anon, authenticated;
grant execute on function public.zuma_customer_update(text, jsonb) to anon, authenticated;
grant execute on function public.zuma_customer_password(text, text, text) to anon, authenticated;
grant execute on function public.zuma_staff_login(text, text) to anon, authenticated;
grant execute on function public.zuma_staff_profile(text) to anon, authenticated;
grant execute on function public.zuma_staff_logout(text) to anon, authenticated;
grant execute on function public.zuma_staff_password(text, text, text) to anon, authenticated;
grant execute on function public.zuma_sale_create(text, jsonb, text) to anon, authenticated;
grant execute on function public.zuma_sale_create_global(text, jsonb, jsonb, text) to anon, authenticated;
grant execute on function public.zuma_sale_status(text) to anon, authenticated;
grant execute on function public.zuma_control_sale_get(text) to anon, authenticated;
grant execute on function public.zuma_sale_cancel(text, text) to anon, authenticated;
grant execute on function public.zuma_sale_cancel_global(text, text) to anon, authenticated;
grant execute on function public.zuma_staff_sale_get(text, text) to anon, authenticated;
grant execute on function public.zuma_staff_sale_confirm(text, text, text, numeric, numeric) to anon, authenticated;
grant execute on function public.zuma_staff_sale_cancel(text, text) to anon, authenticated;
grant execute on function public.zuma_staff_pending(text) to anon, authenticated;
grant execute on function public.zuma_pos_sale(text, jsonb) to anon, authenticated;
grant execute on function public.zuma_admin_list_staff(text) to anon, authenticated;
grant execute on function public.zuma_admin_upsert_staff(text, jsonb) to anon, authenticated;
grant execute on function public.zuma_admin_delete_staff(text, text) to anon, authenticated;
grant execute on function public.zuma_central_set_admin(text, text, text, text) to anon, authenticated;
grant execute on function public.zuma_central_upsert_staff(text, jsonb) to anon, authenticated;
grant execute on function public.zuma_central_delete_staff(text, text) to anon, authenticated;
grant execute on function public.zuma_central_list_staff(text) to anon, authenticated;
grant execute on function public.zuma_central_reset_super(text, text) to anon, authenticated;
grant execute on function public.zuma_staff_public_list() to anon, authenticated;
grant execute on function public.zuma_staff_enter(text) to anon, authenticated;
grant execute on function public.zuma_admin_stats(text) to anon, authenticated;

commit;
