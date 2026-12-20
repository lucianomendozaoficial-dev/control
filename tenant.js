/* ================================================================
   ZUMA SUITE · SÚPER ÚNICO
   ----------------------------------------------------------------
   El proyecto trabaja con un solo súper: Todo Chango.
   No depende de Central Zuma ni de un registro de varios locales.
   El registro global se conserva solo para las cuentas de clientes.
   ================================================================ */
(function () {
  const SINGLE = {
    id: 'S001',
    nombre: 'Todo Chango',
    ciudad: 'General Rodriguez',
    direccion: '',
    telefono: '',
    supabaseUrl: 'https://jnewregdsxppdzfdvsqb.supabase.co',
    supabaseAnonKey: 'sb_publishable_9d8K0f5M894ijPc49OznyQ_OeubQgYQ',
    estado: 'activo',
    dashboardUser: 'fernando',
  };
  const LS = {
    registry: 'zuma_global_registry_v2',
    registryAt: 'zuma_global_registry_at_v2',
    tenant: 'zuma_tenant_id',
  };
  let client = null;
  let current = null;

  async function loadRegistry() { return { version: 2, supers: [SINGLE] }; }
  function cachedRegistry() { return { version: 2, supers: [SINGLE] }; }
  function getById(reg, id) {
    const list = (reg && Array.isArray(reg.supers)) ? reg.supers : [SINGLE];
    return list.find(s => String(s.id).toUpperCase() === String(id || SINGLE.id).toUpperCase()) || SINGLE;
  }
  async function resolve() { return SINGLE; }
  function setTenantId() { try { localStorage.setItem(LS.tenant, SINGLE.id); } catch (e) {} }
  function storedTenantId() { return SINGLE.id; }
  function tenantIdFromUrl() { return ''; }
  function defaultTenantId() { return SINGLE.id; }
  function initClient(tenant) {
    if (client) return client;
    if (!window.supabase || !window.supabase.createClient) {
      throw new Error('No cargó el cliente de Supabase. Revisá la conexión.');
    }
    client = window.supabase.createClient(tenant.supabaseUrl, tenant.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    current = tenant;
    return client;
  }
  async function connect() {
    const tenant = SINGLE;
    setTenantId();
    initClient(tenant);
    return tenant;
  }
  async function rpc(name, params) {
    if (!client) throw new Error('El súper no está conectado.');
    const { data, error } = await client.rpc(name, params || {});
    if (error) {
      const err = new Error(error.message || error.details || 'Error de Supabase');
      err.code = error.code;
      err.details = error.details;
      throw err;
    }
    return data;
  }
  async function docGet(key, token) { return rpc('zuma_doc_get', { p_key: key, p_token: token || null }); }
  async function docSet(key, data, token) { return rpc('zuma_doc_set', { p_key: key, p_data: data, p_token: token }); }
  async function docAppend(key, item, token) { return rpc('zuma_doc_append', { p_key: key, p_item: item, p_token: token }); }

  window.ZumaTenant = {
    LS, DEFAULT_SUPER_ID: SINGLE.id, SINGLE,
    loadRegistry, cachedRegistry, getById, resolve, connect, initClient,
    rpc, docGet, docSet, docAppend, setTenantId, storedTenantId,
    tenantIdFromUrl, defaultTenantId,
    current: () => current, client: () => client,
  };
})();
