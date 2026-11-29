/* ================================================================
   CENTRAL ZUMA · panel del dueño (sin login)
   - Registro de súpers en la base global Supabase "Zuma"
   - Alta / edición / suspensión / baja
   - Vencimiento y monto de pago (recordatorio, NO corta el servicio)
   - SQL de instalación por súper y prueba de conexión
   ================================================================ */
(function () {
  const OWNER_NAME = 'Luciano';
  const LS_CACHE = 'central_registry_cache_v2';
  const state = {
    registry: null,
    editingId: null,
    newCentralKey: '',
    setupTenant: null,
    search: '',
    filter: 'todos',
    loading: true,
    error: null,
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg, type) {
    const wrap = $('#toastWrap');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' toast--' + type : '');
    el.innerHTML = '<i class="fa-solid ' + (type === 'error' ? 'fa-circle-xmark' : 'fa-circle-check') + '"></i><span>' + esc(msg) + '</span>';
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }
  function openModal(id) { const m = $('#' + id); if (m) m.classList.add('active'); }
  function closeModal(id) { const m = $('#' + id); if (m) m.classList.remove('active'); }
  function closeAll() { $$('.modal.active').forEach(m => m.classList.remove('active')); }
  function fmtDate(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
    catch (e) { return '—'; }
  }
  function hostOf(url) {
    try { return new URL(url).host; } catch (e) { return url || '—'; }
  }

  /* ---------------- REGISTRO GLOBAL (SUPABASE) ---------------- */
  async function loadRegistry() {
    state.loading = true;
    state.error = null;
    render();
    try {
      const list = await ZumaGlobal.centralList();
      state.registry = { version: 1, updatedAt: new Date().toISOString(), supers: Array.isArray(list) ? list : [] };
      state.loading = false;
      try { localStorage.setItem(LS_CACHE, JSON.stringify(state.registry)); } catch (e) {}
      $('#lastSync').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      state.loading = false;
      let cache = null;
      try { cache = JSON.parse(localStorage.getItem(LS_CACHE) || 'null'); } catch (err) { cache = null; }
      if (cache && Array.isArray(cache.supers)) {
        state.registry = cache;
        state.error = null;
        toast('Sin conexión con Supabase: mostrando la última copia.', 'error');
      } else {
        state.error = e.message || 'No se pudo leer el registro de súpers';
        if (!state.registry) state.registry = { version: 1, supers: [] };
      }
    }
    render();
  }

  function nextId() {
    const nums = (state.registry && state.registry.supers ? state.registry.supers : []).map(s => {
      const m = /^S(\d+)$/i.exec(String(s.id || ''));
      return m ? Number(m[1]) : 0;
    });
    return 'S' + String((Math.max(0, ...nums) || 0) + 1).padStart(3, '0');
  }
  function getTenant(id) {
    return ((state.registry && state.registry.supers) || []).find(s => String(s.id).toUpperCase() === String(id).toUpperCase()) || null;
  }
  function isActive(s) { return String((s && s.estado) || 'activo').toLowerCase() === 'activo'; }

  /* ---------------- RENDER ---------------- */
  function estadoPill(s) {
    const on = isActive(s);
    return '<span class="pill ' + (on ? 'pill--ok' : 'pill--off') + '"><i class="fa-solid ' +
      (on ? 'fa-circle-check' : 'fa-circle-pause') + '"></i> ' + (on ? 'Activo' : 'Suspendido') + '</span>';
  }

  function menuHTML(s) {
    const id = encodeURIComponent(s.id);
    return '<details class="super__menu">' +
      '<summary title="Más opciones" aria-label="Más opciones"><i class="fa-solid fa-ellipsis"></i></summary>' +
      '<div>' +
        '<a href="../caja/index.html?super=' + id + '" target="_blank" rel="noopener"><i class="fa-solid fa-qrcode"></i> Abrir Caja</a>' +
        '<a href="../punto/index.html?super=' + id + '" target="_blank" rel="noopener"><i class="fa-solid fa-cash-register"></i> Abrir Punto</a>' +
        '<button type="button" data-action="staff" data-id="' + esc(s.id) + '"><i class="fa-solid fa-users"></i> Cajeras</button>' +
        '<button type="button" data-action="control" data-id="' + esc(s.id) + '"><i class="fa-solid fa-shield-halved"></i> Control de salida</button>' +
        '<button type="button" data-action="reset" data-id="' + esc(s.id) + '" style="color:#DC2626;"><i class="fa-solid fa-broom"></i> Limpiar base</button>' +
        '<button type="button" data-action="passedit" data-id="' + esc(s.id) + '"><i class="fa-solid fa-key"></i> Cambiar clave</button>' +
        '<button type="button" data-action="sql" data-id="' + esc(s.id) + '"><i class="fa-solid fa-key"></i> Clave del Dashboard</button>' +
        '<button type="button" data-action="test" data-id="' + esc(s.id) + '"><i class="fa-solid fa-plug-circle-check"></i> Probar base</button>' +
        '<button type="button" class="is-danger" data-action="delete" data-id="' + esc(s.id) + '"><i class="fa-solid fa-trash"></i> Quitar del registro</button>' +
      '</div>' +
    '</details>';
  }

  function fmtMoney(v) {
    const n = Number(v);
    if (!isFinite(n)) return '—';
    return '$' + n.toLocaleString('es-AR', { maximumFractionDigits: 0 });
  }
  function billingLabel(s) {
    if (!s.billingDueDate && s.billingAmount == null) return '';
    const parts = [];
    if (s.billingDueDate) {
      const d = new Date(String(s.billingDueDate).slice(0, 10) + 'T12:00:00');
      const hoy = new Date(); hoy.setHours(12, 0, 0, 0);
      const dias = Math.round((d - hoy) / 86400000);
      let txt = 'Vence ' + fmtDate(s.billingDueDate);
      if (dias === 0) txt = 'Vence hoy';
      else if (dias === 1) txt = 'Vence mañana';
      else if (dias > 1) txt = 'Vence en ' + dias + ' días';
      else if (dias === -1) txt = 'Venció ayer';
      else if (dias < -1) txt = 'Venció hace ' + Math.abs(dias) + ' días';
      parts.push(txt);
    }
    if (s.billingAmount != null) parts.push(fmtMoney(s.billingAmount));
    if (s.billingNote) parts.push(s.billingNote);
    return parts.join(' · ');
  }
  function billingClass(s) {
    if (!s.billingDueDate) return '';
    const d = new Date(String(s.billingDueDate).slice(0, 10) + 'T12:00:00');
    const hoy = new Date(); hoy.setHours(12, 0, 0, 0);
    if (d < hoy) return ' is-overdue';
    if ((d - hoy) / 86400000 <= 7) return ' is-soon';
    return '';
  }

  function render() {
    if (!state.registry) return;
    const all = state.registry.supers || [];
    const q = state.search.toLowerCase().trim();
    let filtered = all.slice();
    if (state.filter === 'activo') filtered = filtered.filter(isActive);
    if (state.filter === 'suspendido') filtered = filtered.filter(s => !isActive(s));
    if (q) filtered = filtered.filter(s =>
      [s.nombre, s.id, s.ciudad, s.direccion, s.dashboardUser, s.supabaseUrl].some(v => String(v || '').toLowerCase().includes(q))
    );

    const activos = all.filter(isActive).length;
    const conBase = all.filter(s => s.supabaseUrl && s.supabaseAnonKey).length;
    $('#statTotal').textContent = all.length;
    $('#statActivos').textContent = activos;
    $('#statSuspendidos').textContent = all.length - activos;
    $('#statBases').textContent = conBase;
    $('#listSub').textContent = all.length
      ? all.length + (all.length === 1 ? ' súper registrado' : ' súpers registrados') + (q ? ' · ' + filtered.length + ' coinciden' : '')
      : 'Todavía no hay ninguno';

    const grid = $('#supersGrid');
    if (state.loading) {
      grid.innerHTML = '<div class="loading-card"><i class="fa-solid fa-circle-notch fa-spin"></i> Cargando súpers…</div>';
      $('#emptyState').hidden = true;
      return;
    }
    if (state.error) {
      grid.innerHTML = '<div class="empty" style="grid-column:1/-1">' +
        '<div class="empty__ico" style="color:#FCA5A5;background:rgba(220,38,38,.12)"><i class="fa-solid fa-triangle-exclamation"></i></div>' +
        '<h3>No se pudo cargar el registro</h3><p>' + esc(state.error) + '</p>' +
        '<button class="btn btn--primary" type="button" onclick="Central.reload()"><i class="fa-solid fa-rotate"></i> Reintentar</button></div>';
      $('#emptyState').hidden = true;
      return;
    }
    if (!filtered.length) {
      grid.innerHTML = '';
      $('#emptyState').hidden = all.length > 0;
      if (all.length) {
        grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="empty__ico"><i class="fa-solid fa-magnifying-glass"></i></div>' +
          '<h3>Sin resultados</h3><p>Probá con otro nombre, ID, ciudad o cambiá el filtro.</p></div>';
      }
      return;
    }
    $('#emptyState').hidden = true;
    grid.innerHTML = filtered.map(s => {
      const off = !isActive(s);
      const dash = '../dashboard/index.html?super=' + encodeURIComponent(s.id);
      return '<article class="super' + (off ? ' is-off' : '') + '">' +
        '<div class="super__head">' +
          '<div class="super__logo">' + esc(String(s.nombre || '?').trim().charAt(0).toUpperCase() || 'S') + '</div>' +
          '<div style="min-width:0;flex:1;">' +
            '<div class="super__name">' + esc(s.nombre || 'Sin nombre') + '</div>' +
            '<div class="super__meta"><span class="super__id">' + esc(s.id) + '</span>' + estadoPill(s) + '</div>' +
          '</div>' +
          menuHTML(s) +
        '</div>' +
        '<div class="super__rows">' +
          '<div class="super__row"><i class="fa-solid fa-database"></i><span>Base: <b>' + esc(hostOf(s.supabaseUrl)) + '</b></span></div>' +
          '<div class="super__row"><i class="fa-solid fa-location-dot"></i><span>' + esc(s.ciudad || 'Sin ciudad') + (s.direccion ? ' · ' + esc(s.direccion) : '') + '</span></div>' +
          '<div class="super__row"><i class="fa-solid fa-user-shield"></i><span>Dashboard: <b>' + esc(s.dashboardUser || '—') + '</b></span></div>' +
          '<div class="super__row"><i class="fa-solid fa-key"></i><span>Clave: ' +
            (s.dashboardPassword
              ? '<code class="pass-inline" id="pass-' + esc(s.id) + '">••••••</code> <button class="pass-toggle" type="button" data-action="pass" data-id="' + esc(s.id) + '"><i class="fa-solid fa-eye"></i> Ver</button>'
              : '<em class="pass-missing">sin guardar</em>') +
          '</span></div>' +
          (billingLabel(s) ? '<div class="super__row super__row--billing' + billingClass(s) + '"><i class="fa-solid fa-file-invoice-dollar"></i><span>' + esc(billingLabel(s)) + '</span></div>' : '') +
          '<div class="super__row"><i class="fa-regular fa-calendar"></i><span>Alta: ' + esc(fmtDate(s.creado)) + '</span></div>' +
        '</div>' +
        '<div class="super__actions">' +
          '<a class="btn btn--sm btn--primary" href="' + dash + '" target="_blank" rel="noopener"><i class="fa-solid fa-gauge-high"></i> Dashboard</a>' +
          '<button class="btn btn--sm btn--ghost" type="button" data-action="staff" data-id="' + esc(s.id) + '"><i class="fa-solid fa-users"></i> Cajeras</button>' +
          '<button class="btn btn--sm btn--ghost" type="button" data-action="reset" data-id="' + esc(s.id) + '" style="color:#DC2626;border-color:#FECACA;"><i class="fa-solid fa-broom"></i> Limpiar</button>' +
          '<button class="btn btn--sm btn--ghost" type="button" data-action="edit" data-id="' + esc(s.id) + '"><i class="fa-solid fa-pen"></i> Editar</button>' +
          '<button class="btn btn--sm ' + (off ? 'btn--secondary' : 'btn--ghost') + '" type="button" data-action="toggle" data-id="' + esc(s.id) + '">' +
            '<i class="fa-solid ' + (off ? 'fa-circle-play' : 'fa-circle-pause') + '"></i> ' + (off ? 'Reactivar' : 'Suspender') +
          '</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  /* ---------------- ALTA / EDICIÓN ---------------- */
  function openNew() {
    state.editingId = null;
    state.newCentralKey = 'ck_' + Array.from(crypto.getRandomValues(new Uint8Array(24))).map(b => b.toString(16).padStart(2, '0')).join('');
    $('#superModalTitle').textContent = 'Nuevo súper';
    $('#superModalSub').textContent = 'Cargá los datos y la base Supabase del súper.';
    $('#superForm').reset();
    $('#fId').value = nextId();
    $('#fEstado').value = 'activo';
    $('#fDashPass').placeholder = 'Mínimo 6 caracteres';
    $('#fDashPass').required = true;
    $('#superFormError').textContent = '';
    openModal('modalSuper');
    setTimeout(() => $('#fNombre').focus(), 120);
  }

  function openEdit(id) {
    const s = getTenant(id);
    if (!s) return;
    state.editingId = id;
    $('#superModalTitle').textContent = 'Editar ' + s.nombre;
    $('#superModalSub').textContent = 'Cambiá los datos del súper. La contraseña del Dashboard se resetea con SQL.';
    $('#fNombre').value = s.nombre || '';
    $('#fId').value = s.id || '';
    $('#fCiudad').value = s.ciudad || '';
    $('#fTelefono').value = s.telefono || '';
    $('#fDireccion').value = s.direccion || '';
    $('#fSupabaseUrl').value = s.supabaseUrl || '';
    $('#fSupabaseKey').value = s.supabaseAnonKey || '';
    $('#fDashUser').value = s.dashboardUser || '';
    $('#fDashPass').value = '';
    $('#fDashPass').placeholder = 'Dejar vacío para no cambiarla';
    $('#fDashPass').required = false;
    $('#fEstado').value = s.estado || 'activo';
    $('#fNotas').value = s.notas || '';
    $('#fBillingDue').value = s.billingDueDate ? String(s.billingDueDate).slice(0, 10) : '';
    $('#fBillingAmount').value = s.billingAmount != null ? s.billingAmount : '';
    $('#fBillingNote').value = s.billingNote || '';
    $('#superFormError').textContent = '';
    openModal('modalSuper');
  }

  function formData() {
    return {
      nombre: $('#fNombre').value.trim(),
      id: state.editingId || $('#fId').value.trim(),
      ciudad: $('#fCiudad').value.trim(),
      telefono: $('#fTelefono').value.trim(),
      direccion: $('#fDireccion').value.trim(),
      supabaseUrl: $('#fSupabaseUrl').value.trim().replace(/\/+$/, ''),
      supabaseAnonKey: $('#fSupabaseKey').value.trim(),
      dashboardUser: $('#fDashUser').value.trim(),
      dashboardPassword: $('#fDashPass').value.trim(),
      centralKey: state.editingId ? ((getTenant(state.editingId) || {}).centralKey || '') : state.newCentralKey,
      estado: $('#fEstado').value,
      notas: $('#fNotas').value.trim(),
      billingDueDate: $('#fBillingDue').value || null,
      billingAmount: $('#fBillingAmount').value === '' ? null : Number($('#fBillingAmount').value),
      billingNote: $('#fBillingNote').value.trim(),
    };
  }

  function validateForm(data, pass, isEdit) {
    if (!data.nombre) return 'Poné el nombre del súper.';
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(data.supabaseUrl)) return 'La URL tiene que ser https://xxxx.supabase.co';
    if (!data.supabaseAnonKey || data.supabaseAnonKey.length < 20) return 'Falta la clave publishable/anon.';
    if (!data.dashboardUser || data.dashboardUser.length < 3) return 'El usuario del Dashboard necesita 3 caracteres o más.';
    if (!isEdit && pass.length < 6) return 'La contraseña del Dashboard necesita 6 caracteres o más.';
    if (pass && pass.length < 6) return 'La contraseña nueva necesita 6 caracteres o más.';
    return '';
  }

  async function saveSuper(ev) {
    ev.preventDefault();
    const btn = $('#saveSuperBtn');
    const err = $('#superFormError');
    err.textContent = '';
    const data = formData();
    const pass = $('#fDashPass').value.trim();
    const isEdit = !!state.editingId;
    if (isEdit && !data.dashboardPassword) {
      const prev = getTenant(state.editingId);
      data.dashboardPassword = (prev && prev.dashboardPassword) || '';
    }
    if (!isEdit) data.dashboardPassword = pass;
    const problem = validateForm(data, pass, isEdit);
    if (problem) { err.textContent = problem; return; }

    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Guardando…';
    try {
      if (!state.registry) await loadRegistry();
      const prev = isEdit ? getTenant(state.editingId) : null;
      const credsChanged = !!(prev && (prev.dashboardUser !== data.dashboardUser || prev.dashboardPassword !== data.dashboardPassword));
      let applied = false;
      if (credsChanged) {
        const attempt = await applyCredentials(prev, data);
        applied = attempt.ok;
        if (!applied) console.warn('[Central] No se pudo aplicar la clave:', attempt.reason);
      }
      if (isEdit) {
        const idx = state.registry.supers.findIndex(s => String(s.id) === String(state.editingId));
        if (idx < 0) throw new Error('No encontramos el súper.');
        const res = await ZumaGlobal.centralUpsert(data);
        if (!res || !res.ok) throw new Error(res && res.error ? res.error : 'No se pudo actualizar.');
        closeModal('modalSuper');
        toast(applied ? 'Súper y credenciales actualizados' : 'Súper actualizado', 'ok');
        if (pass && !applied) {
          state.setupTenant = Object.assign({}, state.registry.supers[idx], data);
          showResetSQL(state.setupTenant, pass);
        } else if (!pass && credsChanged && !applied) {
          state.setupTenant = Object.assign({}, state.registry.supers[idx], data);
          showResetSQL(state.setupTenant, data.dashboardPassword || '');
        }
      } else {
        if (getTenant(data.id)) throw new Error('Ese ID ya existe.');
        const res = await ZumaGlobal.centralUpsert(data);
        if (!res || !res.ok) throw new Error(res && res.error ? res.error : 'No se pudo crear.');
        closeModal('modalSuper');
        toast('Súper creado. Ahora instalá su base.', 'ok');
        state.setupTenant = res.super || data;
        await showSetupSQL(state.setupTenant, pass);
      }
      await loadRegistry();
    } catch (e) {
      err.textContent = e.message || 'No se pudo guardar.';
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Guardar súper';
      $('#fDashPass').value = '';
    }
  }

  /* ---------------- SQL ---------------- */
  function sqlEsc(s) { return String(s == null ? '' : s).replace(/'/g, "''"); }
  async function schemaText() {
    let res = await fetch('schema.sql?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) res = await fetch('../supabase/schema.sql?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('No encontré schema.sql en Central.');
    const text = await res.text();
    if (!text || text.length < 1000) throw new Error('El esquema de Supabase está vacío.');
    return text;
  }
  function adminInsertSQL(tenant, password) {
    return '\n-- Cuenta del Dashboard\n' +
      "insert into public.staff_auth (username, password_hash, nombre, role, activo)\n" +
      "values ('" + sqlEsc(tenant.dashboardUser) + "', extensions.crypt('" + sqlEsc(password) + "', extensions.gen_salt('bf', 10)), " +
      "'" + sqlEsc(tenant.nombre) + " Admin', 'admin', true)\n" +
      "on conflict (username) do update set\n" +
      "  password_hash = excluded.password_hash, nombre = excluded.nombre, role = 'admin', activo = true;\n";
  }
  function configSeedSQL(tenant) {
    const config = {
      nombre: tenant.nombre || '',
      ciudad: tenant.ciudad || '',
      direccion: tenant.direccion || '',
      telefono: tenant.telefono || '',
      cajaName: 'Caja 1',
      moneda: 'ARS',
    };
    return '\n-- Configuración inicial\n' +
      "insert into public.central_config (id, provision_key) values (1, '" + sqlEsc(tenant.centralKey || '') + "')\n" +
      "on conflict (id) do update set provision_key = excluded.provision_key, updated_at = now();\n" +
      "insert into public.docs (key, data) values ('config.json', $cfg$" + JSON.stringify(config) + "$cfg$::jsonb)\n" +
      "on conflict (key) do update set data = excluded.data;\n" +
      "insert into public.docs (key, data) values ('productos.json', '[]'::jsonb) on conflict (key) do nothing;\n" +
      "insert into public.docs (key, data) values ('usuarios.json', '[]'::jsonb) on conflict (key) do nothing;\n" +
      "insert into public.docs (key, data) values ('ventas.json', '[]'::jsonb) on conflict (key) do nothing;\n" +
      "insert into public.docs (key, data) values ('historial.json', '{\"version\":1,\"months\":[]}'::jsonb) on conflict (key) do nothing;\n" +
      "insert into public.docs (key, data) values ('ofertas.json', '[]'::jsonb) on conflict (key) do nothing;\n" +
      "insert into public.docs (key, data) values ('cobros-caja/cierres.json', '[]'::jsonb) on conflict (key) do nothing;\n";
  }

  async function showSetupSQL(tenant, password) {
    try {
      const schema = await schemaText();
      const sql = schema + '\n\nbegin;\n' + adminInsertSQL(tenant, password) + configSeedSQL(tenant) + 'commit;\n';
      $('#setupSql').value = sql;
      $('#modalSetup').querySelector('h3').textContent = 'Instalar la base de ' + tenant.nombre;
      const desc = $('#setupDesc');
      if (desc) desc.innerHTML = 'Pegá este SQL en <b>Supabase → SQL Editor</b> del proyecto del súper. Crea las tablas, las funciones y la cuenta del Dashboard.';
      openModal('modalSetup');
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  function showResetSQL(tenant, password) {
    const sql = '-- Reset de la cuenta del Dashboard\n' + adminInsertSQL(tenant, password);
    $('#setupSql').value = sql;
    $('#modalSetup').querySelector('h3').textContent = 'Resetear la clave de ' + tenant.nombre;
    const desc = $('#setupDesc');
    if (desc) desc.innerHTML = 'Pegá este SQL en <b>Supabase → SQL Editor</b> del proyecto del súper. Actualiza la cuenta del Dashboard con la nueva contraseña.';
    openModal('modalSetup');
  }
  async function openPasswordSQL(id) {
    const s = getTenant(id);
    if (!s) return;
    const pass = prompt('Nueva contraseña del Dashboard de ' + s.nombre + ' (mínimo 6 caracteres).\n\nSe genera un SQL para ejecutar en Supabase.');
    if (pass === null) return;
    if (String(pass).length < 6) { toast('La contraseña necesita 6 caracteres o más.', 'error'); return; }
    state.setupTenant = s;
    showResetSQL(s, pass);
  }

  async function copySql() {
    const text = $('#setupSql').value;
    try {
      await navigator.clipboard.writeText(text);
      toast('SQL copiado', 'ok');
    } catch (e) {
      $('#setupSql').select();
      document.execCommand('copy');
      toast('SQL copiado', 'ok');
    }
  }

  async function localRpc(tenant, name, params) {
    if (!tenant || !tenant.supabaseUrl || !tenant.supabaseAnonKey) throw new Error('Falta la base del súper.');
    const res = await fetch(tenant.supabaseUrl + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: {
        apikey: tenant.supabaseAnonKey,
        Authorization: 'Bearer ' + tenant.supabaseAnonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || ('La base respondió ' + res.status));
    return data;
  }

  /** Intenta aplicar el usuario/clave al staff local usando la clave de provisión. */
  async function applyCredentials(prev, data) {
    if (!prev || !prev.centralKey) return { ok: false, reason: 'SIN_CLAVE_PROVISION' };
    try {
      const up = await localRpc(prev, 'zuma_central_set_admin', {
        p_key: prev.centralKey,
        p_username: data.dashboardUser,
        p_password: data.dashboardPassword,
        p_nombre: (data.nombre || 'Súper') + ' Admin',
      });
      if (!up || !up.ok) return { ok: false, reason: up && up.error ? up.error : 'UPSERT' };
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e.message };
    }
  }

  async function testTenant(tenant, silent) {    if (!tenant || !tenant.supabaseUrl || !tenant.supabaseAnonKey) {
      if (!silent) toast('Falta la URL o la clave de Supabase.', 'error');
      return false;
    }
    try {
      const res = await fetch(tenant.supabaseUrl + '/rest/v1/rpc/zuma_doc_get', {
        method: 'POST',
        headers: {
          apikey: tenant.supabaseAnonKey,
          Authorization: 'Bearer ' + tenant.supabaseAnonKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_key: 'config.json' }),
      });
      const ok = res.ok;
      if (!silent) {
        if (ok) toast('Base conectada y con el esquema de Zuma ✓', 'ok');
        else if (res.status === 404) toast('La base responde pero falta correr el SQL.', 'error');
        else toast('La base respondió ' + res.status + '. Revisá la URL y la clave.', 'error');
      }
      return ok;
    } catch (e) {
      if (!silent) toast('No se pudo conectar: ' + e.message, 'error');
      return false;
    }
  }

  async function testCurrentForm() {
    const data = formData();
    if (!data.supabaseUrl || !data.supabaseAnonKey) { $('#superFormError').textContent = 'Completá URL y clave de Supabase.'; return; }
    const btn = $('#testFormBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Probando…';
    await testTenant(data, false);
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-plug-circle-check"></i> Probar base';
  }

  async function testFromModal() {
    if (!state.setupTenant) return;
    const btn = $('#testConnectionBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Probando…';
    await testTenant(state.setupTenant, false);
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-plug-circle-check"></i> Probar conexión';
  }

  /* ---------------- CLIENTES GLOBALES ---------------- */
  let clientsCache = [];
  async function openClients() {
    openModal('modalClients');
    $('#clientsSearch').value = '';
    $('#clientsList').innerHTML = '<div class="empty" style="padding:18px;text-align:center;"><p>Cargando clientes…</p></div>';
    const key = (state.registry && state.registry.supers && state.registry.supers[0] && state.registry.supers[0].centralKey) || '';
    if (!key) {
      $('#clientsList').innerHTML = '<div class="empty" style="padding:18px;text-align:center;"><p>Falta la clave de un súper para consultar.</p></div>';
      return;
    }
    try {
      const list = await ZumaGlobal.rpc('zuma_central_customers', { p_key: key });
      clientsCache = Array.isArray(list) ? list : [];
      renderClients();
    } catch (e) {
      $('#clientsList').innerHTML = '<div class="empty" style="padding:18px;text-align:center;"><p>' + esc(e.message) + '</p></div>';
    }
  }
  function renderClients() {
    const q = String($('#clientsSearch').value || '').toLowerCase().trim();
    const list = clientsCache.filter(c =>
      [c.nombre, c.apellido, c.dni, c.celular].some(v => String(v || '').toLowerCase().includes(q))
    );
    $('#clientsCount').textContent = String(clientsCache.length);
    if (!list.length) {
      $('#clientsList').innerHTML = '<div class="empty" style="padding:18px;text-align:center;"><p>No hay clientes con esa búsqueda.</p></div>';
      return;
    }
    $('#clientsList').innerHTML = list.map(c => {
      const nombre = [c.nombre, c.apellido].filter(Boolean).join(' ') || 'Cliente';
      const inicial = (c.nombre || c.apellido || '?').trim().charAt(0).toUpperCase();
      const total = Number(c.total) || 0;
      return '<div class="client-row">' +
        '<div class="client-row__av">' + esc(inicial) + '</div>' +
        '<div class="client-row__txt"><b>' + esc(nombre) + '</b><span>DNI ' + esc(c.dni) +
          (c.celular ? ' · ' + esc(c.celular) : '') + '</span></div>' +
        '<div class="client-row__meta"><b>' + (Number(c.compras) || 0) + ' compras</b><span>$' +
          total.toLocaleString('es-AR', { maximumFractionDigits: 0 }) + '</span></div>' +
      '</div>';
    }).join('');
  }

  /* ---------------- LIMPIAR BASE ---------------- */
  let resetTenant = null;
  function openReset(id) {
    const s = getTenant(id);
    if (!s) return;
    if (!s.centralKey) { toast('Falta la clave de provisión. Guardá el súper primero.', 'error'); return; }
    resetTenant = s;
    $('#resetTitle').textContent = 'Limpiar base de ' + (s.nombre || s.id);
    $('#resetExpected').textContent = s.id;
    $('#resetConfirm').value = '';
    $('#resetError').textContent = '';
    openModal('modalReset');
    setTimeout(() => { try { $('#resetConfirm').focus(); } catch (e) {} }, 200);
  }

  async function doReset() {
    if (!resetTenant) return;
    const s = resetTenant;
    const typed = ($('#resetConfirm').value || '').trim();
    if (typed !== s.id) {
      $('#resetError').textContent = 'Escribí exactamente ' + s.id + ' para confirmar.';
      return;
    }
    if (!confirm('¿Seguro que querés borrar TODA la base de ' + (s.nombre || s.id) + '? No se puede deshacer.')) return;
    const btn = $('#resetBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Limpiando…';
    try {
      const local = await localRpc(s, 'zuma_central_reset_super', { p_key: s.centralKey, p_confirm: 'BORRAR' });
      if (!local || !local.ok) throw new Error(local && local.error ? local.error : 'No se pudo limpiar.');
      try {
        await ZumaGlobal.rpc('zuma_global_purge_super_purchases', { p_super_id: s.id, p_key: s.centralKey });
      } catch (e) { console.warn('[Central] Historial global:', e.message); }

      // La base queda vacía, pero dejamos un admin para que el Dashboard siga entrando.
      if (s.dashboardUser && s.dashboardPassword) {
        try {
          await localRpc(s, 'zuma_central_set_admin', {
            p_key: s.centralKey,
            p_username: s.dashboardUser,
            p_password: s.dashboardPassword,
            p_nombre: (s.nombre || 'Súper') + ' Admin',
          });
        } catch (e) { console.warn('[Central] Admin:', e.message); }
      }
      closeModal('modalReset');
      resetTenant = null;
      await loadRegistry();
      toast('Base limpiada. El súper quedó como nuevo.', 'ok');
    } catch (e) {
      $('#resetError').textContent = e.message || 'No se pudo limpiar la base.';
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-trash-can"></i> Borrar todo';
    }
  }

  /* ---------------- CAJERAS ---------------- */
  let staffTenant = null;

  async function openStaff(id) {
    const s = getTenant(id);
    if (!s) return;
    staffTenant = s;
    $('#staffModalTitle').textContent = 'Cajeras de ' + (s.nombre || s.id);
    $('#staffList').innerHTML = '<div class="loading-card" style="padding:18px;"><i class="fa-solid fa-circle-notch fa-spin"></i> Cargando cuentas…</div>';
    $('#staffForm').hidden = true;
    openModal('modalStaff');
    await loadStaff();
  }

  async function loadStaff() {
    if (!staffTenant) return;
    if (!staffTenant.centralKey) {
      $('#staffList').innerHTML = '<div class="empty" style="padding:18px;text-align:center;"><p>Falta la clave de provisión. Volvé a guardar el súper o ejecutá el SQL de instalación.</p></div>';
      return;
    }
    try {
      const list = await localRpc(staffTenant, 'zuma_central_list_staff', { p_key: staffTenant.centralKey });
      if (!Array.isArray(list)) throw new Error(list && list.error ? list.error : 'No se pudieron cargar.');
      renderStaff(list);
    } catch (e) {
      $('#staffList').innerHTML = '<div class="empty" style="padding:18px;text-align:center;"><p>' + esc(e.message) + '</p></div>';
    }
  }

  function renderStaff(list) {
    const box = $('#staffList');
    if (!list.length) {
      box.innerHTML = '<div class="empty" style="padding:16px;text-align:center;"><p>No hay cuentas todavía.</p></div>';
      return;
    }
    box.innerHTML = list.map(s => {
      const role = s.role === 'admin' ? 'Admin' : s.role === 'pos' ? 'Punto / POS' : 'Cajera';
      return '<div class="staff-row">' +
        '<div class="staff-row__avatar">' + esc(String(s.nombre || '?').trim().charAt(0).toUpperCase()) + '</div>' +
        '<div class="staff-row__txt"><b>' + esc(s.nombre) + '</b><span>@' + esc(s.username) + ' · ' + role + (s.activo ? '' : ' · Inactiva') + '</span></div>' +
        '<button class="row-action" type="button" data-staff-edit="' + esc(s.id) + '" title="Editar"><i class="fa-solid fa-pen"></i></button>' +
        '<button class="row-action row-action--danger" type="button" data-staff-del="' + esc(s.id) + '" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>' +
      '</div>';
    }).join('');
    box.querySelectorAll('[data-staff-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = list.find(x => String(x.id) === btn.getAttribute('data-staff-edit'));
        if (s) openStaffForm(s);
      });
    });
    box.querySelectorAll('[data-staff-del]').forEach(btn => {
      btn.addEventListener('click', () => deleteStaff(btn.getAttribute('data-staff-del'), list));
    });
  }

  function openStaffForm(s) {
    $('#staffForm').hidden = false;
    $('#sfId').value = s ? s.id : '';
    $('#sfNombre').value = s ? s.nombre : '';
    $('#sfUsuario').value = s ? s.username : '';
    $('#sfPassword').value = '';
    $('#sfPassword').placeholder = s ? 'Dejar vacío para no cambiarla' : 'Mínimo 6 caracteres';
    $('#sfRole').value = s ? s.role : 'cajera';
    $('#sfActivo').value = s && s.activo === false ? 'false' : 'true';
    $('#sfError').textContent = '';
    $('#sfNombre').focus();
  }

  async function saveStaff(ev) {
    ev.preventDefault();
    if (!staffTenant) return;
    const id = $('#sfId').value;
    const nombre = $('#sfNombre').value.trim();
    const username = $('#sfUsuario').value.trim().toLowerCase();
    const password = $('#sfPassword').value;
    const role = $('#sfRole').value;
    const activo = $('#sfActivo').value === 'true';
    if (!nombre || !username) { $('#sfError').textContent = 'Completá nombre y usuario.'; return; }
    if (!id && password.length < 6) { $('#sfError').textContent = 'La contraseña necesita 6 caracteres o más.'; return; }
    if (password && password.length < 6) { $('#sfError').textContent = 'La contraseña necesita 6 caracteres o más.'; return; }
    try {
      const res = await localRpc(staffTenant, 'zuma_central_upsert_staff', {
        p_key: staffTenant.centralKey,
        p_data: { id: id || null, nombre: nombre, username: username, password: password, role: role, activo: activo },
      });
      if (!res || !res.ok) throw new Error(res && res.error ? res.error : 'No se pudo guardar.');
      $('#staffForm').hidden = true;
      await loadStaff();
      toast(id ? 'Cuenta actualizada' : 'Cajera creada', 'ok');
    } catch (e) {
      $('#sfError').textContent = e.message;
    }
  }

  async function deleteStaff(id, list) {
    const s = list.find(x => String(x.id) === String(id));
    if (!s) return;
    if (staffTenant && String(s.username).toLowerCase() === String(staffTenant.dashboardUser || '').toLowerCase()) {
      toast('Esa es la cuenta del Dashboard; cambiá primero el usuario del súper.', 'error');
      return;
    }
    if (!confirm('¿Eliminar la cuenta de ' + s.nombre + '?')) return;
    try {
      const res = await localRpc(staffTenant, 'zuma_central_delete_staff', { p_key: staffTenant.centralKey, p_id: id });
      if (!res || !res.ok) throw new Error(res && res.error ? res.error : 'No se pudo eliminar.');
      await loadStaff();
      toast('Cuenta eliminada', 'ok');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  /* ---------------- ACCIONES ---------------- */
  function togglePass(id) {
    const s = getTenant(id);
    if (!s) return;
    const el = document.getElementById('pass-' + s.id);
    const btn = document.querySelector('[data-action="pass"][data-id="' + s.id + '"]');
    if (!el) return;
    if (el.textContent === '••••••') {
      el.textContent = s.dashboardPassword || '—';
      if (btn) btn.innerHTML = '<i class="fa-solid fa-eye-slash"></i> Ocultar';
    } else {
      el.textContent = '••••••';
      if (btn) btn.innerHTML = '<i class="fa-solid fa-eye"></i> Ver';
    }
  }

  async function toggleSuper(id) {
    const s = getTenant(id);
    if (!s) return;
    const off = !isActive(s);
    const nuevo = off ? 'activo' : 'suspendido';
    try {
      const res = await ZumaGlobal.centralSetEstado(s.id, nuevo);
      if (!res || !res.ok) throw new Error(res && res.error ? res.error : 'No se pudo cambiar el estado.');
      await loadRegistry();
      toast((off ? 'Reactivado: ' : 'Suspendido: ') + s.nombre, 'ok');
    } catch (e) {
      toast(e.message, 'error');
      loadRegistry();
    }
  }

  async function deleteSuper(id) {
    const s = getTenant(id);
    if (!s) return;
    if (!confirm('¿Quitar "' + s.nombre + '" de Central Zuma?\n\nLa base Supabase y sus datos NO se borran: sólo se quita del registro global.')) return;
    try {
      const res = await ZumaGlobal.centralDelete(s.id);
      if (!res || !res.ok) throw new Error(res && res.error ? res.error : 'No se pudo quitar.');
      await loadRegistry();
      toast('Súper quitado del registro', 'ok');
    } catch (e) {
      toast(e.message, 'error');
      loadRegistry();
    }
  }

  function backup() {
    if (!state.registry) return;
    const blob = new Blob([JSON.stringify(state.registry, null, 2) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'supers-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Backup descargado', 'ok');
  }

  async function copyRegistry() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(state.registry, null, 2));
      toast('JSON copiado', 'ok');
    } catch (e) {
      toast('No se pudo copiar', 'error');
    }
  }

  /* ---------------- EVENTOS ---------------- */
  function bind() {
    $('#refreshBtn').addEventListener('click', () => loadRegistry().then(() => toast('Actualizado', 'ok')));
    $('#backupBtn').addEventListener('click', backup);
    $('#clientsBtn').addEventListener('click', openClients);
    $('#clientsSearch').addEventListener('input', renderClients);
    $('#refreshBtnTop')?.addEventListener('click', () => loadRegistry().then(() => toast('Actualizado', 'ok')));
    $('#backupBtnTop')?.addEventListener('click', backup);
    $('#clientsBtnTop')?.addEventListener('click', openClients);
    $('#copyRegistryBtn').addEventListener('click', copyRegistry);
    $('#addSuperBtn').addEventListener('click', openNew);
    $('#searchInput').addEventListener('input', (e) => { state.search = e.target.value; render(); });
    $('#superForm').addEventListener('submit', saveSuper);
    $('#testFormBtn').addEventListener('click', testCurrentForm);
    $('#copySqlBtn').addEventListener('click', copySql);
    $('#testConnectionBtn').addEventListener('click', testFromModal);
    $('#addStaffBtn').addEventListener('click', () => openStaffForm(null));
    $('#cancelStaffBtn').addEventListener('click', () => { $('#staffForm').hidden = true; });
    $('#staffForm').addEventListener('submit', saveStaff);
    $('#resetBtn').addEventListener('click', doReset);

    $$('.filter[data-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-filter');
        $$('.filter[data-filter]').forEach(b => b.classList.toggle('is-on', b === btn));
        render();
      });
    });

    document.addEventListener('click', (e) => {
      /* cerrar menús abiertos */
      $$('.super__menu[open]').forEach(d => { if (!d.contains(e.target)) d.removeAttribute('open'); });
      const close = e.target.closest('[data-close]');
      if (close) { closeModal(close.getAttribute('data-close')); return; }
      const action = e.target.closest('[data-action]');
      if (!action) return;
      const id = action.getAttribute('data-id');
      const act = action.getAttribute('data-action');
      if (act === 'edit') openEdit(id);
      else if (act === 'staff') openStaff(id);
      else if (act === 'control') window.open('../control/index.html?super=' + encodeURIComponent(id), '_blank', 'noopener');
      else if (act === 'passedit') { openEdit(id); setTimeout(() => { try { $('#fDashPass').focus(); } catch (e) {} }, 180); }
      else if (act === 'reset') openReset(id);
      else if (act === 'pass') togglePass(id);
      else if (act === 'toggle') toggleSuper(id);
      else if (act === 'delete') deleteSuper(id);
      else if (act === 'sql') openPasswordSQL(id);
      else if (act === 'test') testTenant(getTenant(id), false);
      const menu = action.closest('.super__menu');
      if (menu) menu.removeAttribute('open');
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAll();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        $('#searchInput').focus();
      }
    });
    $$('.modal').forEach(m => m.addEventListener('click', (e) => { if (e.target === m) closeAll(); }));
  }

  function boot() {
    bind();
    try {
      if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      }
    } catch (e) {}
    $('#ownerName').textContent = OWNER_NAME;
    loadRegistry();
  }

  window.Central = {
    openNew, openEdit, toggleSuper, deleteSuper,
    reload: loadRegistry,
  };
  boot();
})();
