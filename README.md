# Central Zuma

Panel **privado del dueño del proyecto**. No lo usa el jefe del súper ni los clientes.
**No tiene inicio de sesión**: se protege manteniendo la URL privada.

El registro de súpers vive en la tabla `supers` del proyecto Supabase global **Zuma**.
**No usa GitHub.**

## Qué hace

- Lista los súpers dados de alta.
- **Nuevo súper**: pide nombre, ID, ciudad, URL de Supabase, clave publishable/anon y la cuenta
  del Dashboard. Al guardar genera el **SQL de instalación** para pegar en el SQL Editor del
  Supabase de ese súper.
- **Editar**: cambia los datos del súper.
- **Cajeras**: desde cada súper podés crear, editar y eliminar las cuentas que aparecen en Caja y
  Punto. La cajera sólo elige su nombre; no escribe contraseña.
- **Clave del Dashboard**: se guarda en el registro y se puede **ver/ocultar** desde la tarjeta.
  Si cambiás usuario o clave, Central lo aplica directamente en la base del súper con la clave de
  provisión. Si no puede, muestra el SQL para ejecutarlo en Supabase.
- **Clientes**: lista de todas las cuentas registradas en la app del cliente, con nombre, DNI,
  celular, compras y total. Es sólo lectura.
- **Control de salida**: abre la app Control para ese súper.
- **Limpiar base**: borra productos, ventas, clientes, historial, configuración y cuentas de caja
  del súper, y limpia su historial global. Conserva la clave de control y recrea el acceso del
  Dashboard para que puedas empezar de cero sin quedarte afuera.
- **Recordatorio de pago**: fecha de vencimiento, monto y nota. **No suspende ni corta el
  servicio**; es sólo para acordarte cuándo te tienen que pagar y cuánto.
- **Suspender / Reactivar**: Zuma bloquea el súper suspendido al abrir.
- **Clave**: genera un SQL para resetear la contraseña del Dashboard.
- **Abrir Caja / Punto / Dashboard**: links directos con `?super=ID`.
- **Backup**: descarga el registro actual.
- **Probar base**: verifica que el Supabase del súper tenga el esquema de Zuma.

## Archivos

| Archivo | Para qué |
|---|---|
| `index.html` | Pantalla del panel |
| `central.css` | Estilos |
| `central.js` | Registro de súpers contra la base global Zuma y generación de SQL |
| `schema.sql` | Esquema que se pega al crear un súper |
| `global.js` | URL y clave publishable del proyecto global |
| `manifest.json` / `sw.js` | PWA |
| `_icons.py` | Regenera los íconos |

## Registro global

En el proyecto **Zuma**:

```sql
select * from public.supers;
```

Campos principales: `id`, `nombre`, `supabase_url`, `supabase_anon_key`, `estado`,
`dashboard_user`, `billing_due_date`, `billing_amount`, `billing_note`, `notas`.

La clave que se guarda es la **publishable/anon**: es pública. La `service_role` o la database
password no se guardan acá ni se envían al navegador.

## Instalar un súper nuevo

1. Crear el proyecto en Supabase.
2. En Central Zuma → **Nuevo súper**, cargar nombre, URL y clave publishable/anon.
3. Copiar el **SQL de instalación** que muestra Central.
4. Pegarlo en **Supabase → SQL Editor → Run**.
5. Probar la conexión y abrir el Dashboard con el usuario y la clave definidos.

El esquema que se pega está en `schema.sql` dentro de esta carpeta (y también en
`supabase/schema.sql`). Central lo lee desde `schema.sql`, sin GitHub.
