# Control · Zuma Suite

App para el **control de salida**. El cliente muestra el QR de una venta ya confirmada por la
cajera; el control lo escanea y ve el detalle completo.

- No tiene login.
- **No confirma, no modifica y no cobra nada.**
- Sólo funciona con ventas en estado `confirmada`.
- Si el cliente se fue de la pantalla de “Mostrar a control”, puede volver a abrir el QR desde
  **Zuma → Historial → Mostrar a control**.

## Uso

1. Abrir `control/index.html` (o el ícono instalado).
2. Tocar **Escanear QR** y apuntar al QR del cliente.
3. Verificar cliente, DNI, productos, total, cajera y fecha. Si fue efectivo, también se ve el
   **efectivo recibido** y el **vuelto**.
4. Tocar **Escanear otro** para el siguiente.

También se puede **Ingresar ID** a mano (por ejemplo `Z-1805C228DA`).

## Conexión

Usa la base del súper y la RPC de sólo lectura `zuma_control_sale_get`. Para otro súper, abrir
`control/index.html?super=S001`.
