# Proposal

## Why

Hoy, guardar en Finanzas exige que el servicio responda y la operación pendiente vive en la pestaña. La persona quiere poder registrar su actividad en el celular, subirla cuando cambie de red y recibir un aviso el día anterior a un vencimiento aunque la aplicación esté cerrada.

## What Changes

- Completar la PWA instalable de Android y iPhone con el manifiesto y los iconos actuales. Una cuenta preparada en el dispositivo podrá abrir las seis secciones y trabajar con los datos disponibles sin conexión.
- Guardar primero en el dispositivo todas las escrituras financieras de la cuenta. Incluye crear, editar y eliminar movimientos, categorías, presupuestos, apartados y definiciones recurrentes, abonar o retirar, deshacer la eliminación de un apartado, marcar una cuota como pagada y cambiar el corte del resumen.
- Posponer los envíos con datos móviles identificados o sin conexión. Sincronizar de forma automática en Wi‑Fi o por cable. Si el navegador desconoce el tipo de red, intentar el envío con cualquier conexión disponible, según la preferencia indicada.
- Mostrar los pendientes después de recargar o cerrar la app. Conservar las dependencias entre operaciones y permitir corregir conflictos. Los reintentos con la misma identidad de operación deben producir un único efecto financiero en el servidor.
- Ofrecer recordatorios Web Push por cuenta y dispositivo. Spring seleccionará las cuotas y suscripciones pendientes que vencen mañana según el calendario financiero. El aviso podrá recibirse con la PWA cerrada y abrirá Pagos recurrentes.

## Capabilities

### New Capabilities

- `installable-finance-app` cubre instalación, apertura sin conexión y acceso local de la cuenta en este dispositivo.
- `offline-finance-sync` cubre captura duradera, selección de red, orden, reintentos y conciliación de todas las escrituras financieras.
- `recurring-payment-reminders` cubre alta y baja de avisos por dispositivo, selección de vencimientos y entrega Web Push.

### Modified Capabilities

## Impact

El plan coordina `financeFront` (Next.js, service worker, IndexedDB, formularios y proxy) y `financeApi` (Spring, PostgreSQL/Flyway, contratos de escritura y envío Web Push). Operación necesitará claves VAPID y una ejecución programada que funcione incluso si la API entra en reposo.

Las propuestas previas de `financial-background-saves` describen guardados en memoria y recuperación mediante lecturas tras una respuesta incierta. Este cambio introduce la excepción para operaciones duraderas con deduplicación en Spring. Conserva la protección de las rutas, el aislamiento del invitado y la navegación sin consultas de identidad por página.
