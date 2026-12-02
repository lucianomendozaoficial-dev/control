/* ================================================================
   CONTROL DE SALIDA · sólo lectura
   ================================================================ */
(function () {
  const $ = (id) => document.getElementById(id);
  const state = { tenant: null, scanner: null, scanning: false, busy: false };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function money(v) {
    const n = Number(v) || 0;
    return '$' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtFecha(v) {
    if (!v) return '—';
    try { return new Date(v).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }); }
    catch (e) { return '—'; }
  }
  function setStatus(html, bad) {
    const el = $('ctrlNet');
    if (!el) return;
    el.classList.toggle('is-offline', !!bad);
    el.classList.toggle('is-online', !bad);
    el.innerHTML = '<span class="dot"></span> ' + html;
  }
  function setNotice(text, bad) {
    const el = $('ctrlNotice');
    if (!el) return;
    el.style.background = bad ? 'var(--bad-bg)' : 'var(--brand-50)';
    el.style.borderColor = bad ? 'var(--bad-bg)' : 'var(--brand-light)';
    el.style.color = bad ? '#991B1B' : '#1E3A8A';
    el.innerHTML = '<i class="fa-solid ' + (bad ? 'fa-circle-exclamation' : 'fa-circle-info') + '"></i><span>' + escapeHtml(text) + '</span>';
  }

  function parseCode(raw) {
    let text = String(raw || '').trim();
    if (!text) return '';
    try { text = decodeURIComponent(text); } catch (e) {}
    if (text.charAt(0) === '{') {
      try {
        const o = JSON.parse(text);
        text = o.id || o.numero || o.venta || text;
      } catch (e) {}
    }
    if (text.includes('|')) {
      const parts = text.split('|').map(p => p.trim());
      const idPart = parts.find(p => /^Z-[A-Z0-9]{6,}$/i.test(p)) || parts[1] || '';
      if (idPart) text = idPart;
    }
    const m = text.match(/Z-[A-Z0-9]{6,}/i);
    if (m) return m[0].toUpperCase();
    return text.replace(/\s+/g, '').toUpperCase();
  }

  async function init() {
    try {
      const params = new URLSearchParams(location.search);
      const id = params.get('super') || 'S001';
      state.tenant = await ZumaTenant.connect(id);
      $('ctrlSuper').textContent = (state.tenant.nombre || state.tenant.id) +
        (state.tenant.ciudad ? ' · ' + state.tenant.ciudad : '');
      $('ctrlVersion').textContent = 'Control · ' + (state.tenant.nombre || 'Zuma Suite');
      setStatus('En línea');
      if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      }
    } catch (e) {
      setStatus('Sin conexión', true);
      setNotice('No se pudo conectar con el súper: ' + e.message, true);
      $('ctrlSuper').textContent = 'Sin conexión';
    }
  }

  function resetView(keepCamera) {
    if (!keepCamera) stopScanner();
    $('result').hidden = true;
    $('result').innerHTML = '';
    $('emptyState').hidden = false;
    $('saleInput').value = '';
    setNotice('El control no confirma ni modifica la venta. Sólo muestra el detalle.');
    $('scanBtn').innerHTML = '<i class="fa-solid fa-qrcode"></i> Escanear QR';
  }

  function renderError(code, extra) {
    stopScanner();
    setNotice('No se pudo validar la salida. Revisá el código.', true);
    $('emptyState').hidden = true;
    $('result').hidden = false;
    const map = {
      NO_ENCONTRADA: ['QR no encontrado', 'No existe una venta con ese ID. Revisá el código o pedí el comprobante.'],
      NO_CONFIRMADA: ['Venta sin confirmar', 'La cajera todavía no confirmó esta venta. No se puede validar la salida.'],
      NO_AUTORIZADO: ['Sin permiso', 'No se pudo validar la consulta.'],
    };
    const item = map[code] || ['No se pudo verificar', 'Revisá el código e intentá de nuevo.'];
    $('result').innerHTML =
      '<div class="result-badge result-badge--bad"><i class="fa-solid fa-circle-xmark"></i><div><b>' + item[0] + '</b><span>' + item[1] + '</span></div></div>' +
      '<div class="result-card" style="text-align:center;">' +
        (extra ? '<div style="font-size:11px;color:#64748B;font-weight:700;">Estado: ' + escapeHtml(extra) + '</div>' : '') +
        '<div class="result-actions" style="margin-top:14px;"><button class="btn btn--primary" type="button" id="retryBtn"><i class="fa-solid fa-qrcode"></i> Escanear otro</button></div>' +
      '</div>';
    const r = $('retryBtn'); if (r) r.onclick = () => resetView(false);
  }

  function renderSale(sale) {
    stopScanner();
    setNotice('Venta confirmada y verificada para la salida.');
    $('emptyState').hidden = true;
    $('result').hidden = false;
    const c = sale.cliente || {};
    const items = (sale.items || []).map(it =>
      '<div class="result-item">' +
        '<span class="result-item__q">x' + escapeHtml(it.cantidad) + '</span>' +
        '<span class="result-item__n">' + escapeHtml(it.nombre) + '</span>' +
        '<span class="result-item__s">' + money(it.subtotal) + '</span>' +
      '</div>').join('');
    const unidades = (sale.items || []).reduce((a, i) => a + (Number(i.cantidad) || 0), 0);
    $('result').innerHTML =
      '<div class="result-badge"><i class="fa-solid fa-circle-check"></i><div><b>Salida verificada</b>' +
        '<span>Venta confirmada por ' + escapeHtml(sale.cajera || 'la caja') + '</span></div></div>' +
      '<div class="result-card">' +
        '<div class="result-meta">' +
          '<div><span>Venta</span><b>' + escapeHtml(sale.id) + '</b></div>' +
          '<div><span>Cliente</span><b>' + escapeHtml([c.nombre, c.apellido].filter(Boolean).join(' ') || 'Consumidor final') + '</b></div>' +
          '<div><span>DNI</span><b>' + escapeHtml(c.dni || '—') + '</b></div>' +
          '<div><span>Pago</span><b>' + escapeHtml(sale.metodoPago || '—') + '</b></div>' +
          '<div><span>Confirmada</span><b>' + fmtFecha(sale.confirmadaEn || sale.fecha) + '</b></div>' +
          (sale.recibido !== null && sale.recibido !== undefined
            ? '<div><span>Efectivo recibido</span><b>' + money(sale.recibido) + '</b></div>' +
              '<div><span>Vuelto</span><b>' + money(sale.vuelto || 0) + '</b></div>'
            : '') +
        '</div>' +
        '<div class="result-items">' + items + '</div>' +
        '<div class="result-total"><span>' + unidades + ' unidades</span><b>' + money(sale.total) + '</b></div>' +
        '<div class="result-actions" style="margin-top:12px;">' +
          '<button class="btn btn--primary" type="button" id="scanAnotherBtn"><i class="fa-solid fa-qrcode"></i> Escanear otro</button>' +
        '</div>' +
      '</div>';
    const again = $('scanAnotherBtn');
    if (again) again.onclick = () => resetView(false);
    try { if (navigator.vibrate) navigator.vibrate([20, 35, 20]); } catch (e) {}
  }

  async function lookup(raw) {
    if (state.busy) return;
    const id = parseCode(raw);
    if (!id) { setNotice('Escaneá un QR o ingresá el ID de la venta.', true); return; }
    state.busy = true;
    setNotice('Buscando la venta ' + id + '…');
    try {
      const res = await ZumaTenant.rpc('zuma_control_sale_get', { p_id: id });
      if (!res || !res.ok) {
        renderError(res && res.error, res && res.estado);
        return;
      }
      renderSale(res.sale || {});
    } catch (e) {
      setNotice('No se pudo consultar: ' + e.message, true);
    } finally {
      state.busy = false;
    }
  }

  function stopScanner() {
    if (state.scanner && state.scanning) {
      try { state.scanner.stop().catch(() => {}); } catch (e) {}
    }
    state.scanning = false;
    $('scanBtn').innerHTML = '<i class="fa-solid fa-qrcode"></i> Escanear QR';
    $('cameraHint').innerHTML = '<i class="fa-solid fa-video"></i> La cámara se activa al tocar Escanear';
  }

  async function startScanner() {
    if (state.scanning) { stopScanner(); return; }
    if (typeof Html5Qrcode === 'undefined') {
      setNotice('No se pudo abrir la cámara. Ingresá el ID a mano.', true);
      $('manualRow').hidden = false;
      return;
    }
    const attempts = [{ facingMode: 'environment' }, { facingMode: 'user' }, true];
    let lastErr = null;
    for (const attempt of attempts) {
      try {
        state.scanner = new Html5Qrcode('reader');
        state.scanning = true;
        $('scanBtn').innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Detener cámara';
        $('cameraHint').innerHTML = '<i class="fa-solid fa-video"></i> Apuntá al QR del cliente';
        await state.scanner.start(
          attempt,
          { fps: 12, qrbox: (w, h) => { const m = Math.floor(Math.min(w, h) * 0.68); return { width: m, height: m }; } },
          (text) => { if (text) { stopScanner(); lookup(text); } },
          () => {}
        );
        return;
      } catch (e) {
        lastErr = e;
        state.scanning = false;
        try { await state.scanner.clear(); } catch (e2) {}
        state.scanner = null;
      }
    }
    $('scanBtn').innerHTML = '<i class="fa-solid fa-qrcode"></i> Escanear QR';
    $('cameraHint').innerHTML = '<i class="fa-solid fa-video"></i> No se pudo abrir la cámara';
    setNotice('No pudimos abrir la cámara. Revisá el permiso o ingresá el ID a mano.', true);
    $('manualRow').hidden = false;
  }

  function bind() {
    $('scanBtn').addEventListener('click', startScanner);
    $('manualBtn').addEventListener('click', () => {
      stopScanner();
      $('manualRow').hidden = !$('manualRow').hidden;
      if (!$('manualRow').hidden) setTimeout(() => $('saleInput').focus(), 80);
    });
    $('lookupBtn').addEventListener('click', () => lookup($('saleInput').value));
    $('saleInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup($('saleInput').value); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopScanner(); });
  }

  bind();
  init();
})();
