# Design

## Context

`financeFront` usa Next.js 16.4.6. `app/manifest.webmanifest` ya abre en modo independiente y declara los iconos de 192 y 512 px. Falta el service worker. `FinanceEntry` autoriza el HTML/RSC con una lectura de Spring. `AccountScope` y TanStack Query se identifican hoy con una etiqueta derivada de la sesión. `SaveOperations` conserva en memoria funciones de envío, borradores y previsualizaciones que se pierden al recargar.

`lib/finance/services.ts` concentra las mutaciones. El proxy de Next aplica una lista de rutas permitidas, cookie de sesión, comprobación de origen y CSRF. Spring aplica las reglas de cada operación y Flyway gestiona PostgreSQL. Actualmente dos solicitudes de abono iguales pueden generar dos movimientos.

En `financeApi`, `BusinessCalendar` fija la zona de negocio y `RecurringPayment` calcula la secuencia y la fecha efectiva. El estado mensual combina la definición con la ocurrencia, que puede no existir todavía. `RecurringProcessor` genera gastos vencidos y su temporizador sólo corre mientras vive la JVM.

## Goals / Non-Goals

El mismo formulario debe servir para la captura en línea y diferida. Spring conserva la autoridad sobre saldos, plazos, permisos y vencimientos. La política Wi‑Fi se aplica a escrituras financieras. Las lecturas habituales, el acceso a la cuenta, el permiso de notificaciones y la recepción de push pueden utilizar la conexión disponible. Idioma y tema ya se guardan en el dispositivo.

La copia local incluye los recursos consultados y las referencias que necesitan los formularios. Una primera instalación necesita red. Una copia completa del histórico, el acceso a la cuenta por primera vez sin conexión y campañas de notificaciones quedan fuera del alcance de estas tres capacidades.

## Decisions

### 1. Arranque offline con una interfaz pública

Conservar la URL del manifiesto y añadir `id: "/"`, igual a su identidad implícita actual. Registrar un único service worker de alcance raíz sobre HTTPS. Versionar el HTML público de arranque, el código necesario para las seis secciones, la fuente y los iconos. En una navegación a una ruta permitida, intentar la red y usar esa entrada neutra ante un fallo de conexión. La entrada arranca las vistas cliente y lee únicamente la partición local autorizada. Las respuestas privadas HTML/RSC, `/api/auth/*`, `/api/finance/*`, cookies y respuestas con `Set-Cookie` quedan fuera de Cache Storage. Una redirección a login o un rechazo válido se respeta. El prerender privado no sirve como página offline de otro usuario. [Manifiesto de aplicaciones web](https://www.w3.org/TR/appmanifest/)

Conservar en IndexedDB las últimas respuestas de consulta útiles, con su cuenta, fecha, filtros, paginación y mes o corte efectivo. Descargar las referencias básicas al preparar el dispositivo, sin recorrer todo el historial. Hidratar las vistas existentes desde esas copias y superponer las operaciones locales. Una vista que carezca de la página o el mes solicitado indica «sin datos descargados». La caché de consultas en memoria, por sí sola, no permite reabrir la app.

### 2. Propietario estable y acceso compartido al teléfono

Tomar el titular de la identidad **confirmada por Spring** al completar el login. Para sesiones ya existentes, devolver el mismo identificador de cuenta en la primera respuesta financiera autenticada y llevarlo al contexto de Next. El nombre de usuario canónico ya es estable en el modelo actual. Separar la clave de partición duradera de `sessionTag`, que sigue vinculando cada envío a la cookie vigente. Ni un valor suministrado por el cliente ni conocer el nombre del titular otorgan acceso remoto.

La cuenta puede continuar sin red en su sesión abierta. En un inicio en frío, habilitar el acceso local sólo tras elegir «Recordar sesión» con una explicación del acceso desde ese teléfono y hasta el vencimiento recordado (actualmente 30 días). Tras el vencimiento o en dispositivo compartido, pedir autenticación en línea para desbloquear los pendientes. Al cerrar sesión, entrar como invitado, recibir un `401` o cambiar de identidad, invalidar el acceso local en todas las pestañas y el worker, ocultar las copias, detener envíos e ignorar respuestas de la sesión saliente. Conservar las órdenes pendientes bloqueadas para su titular y comunicar su número al salir. Una salida sin red bloquea el dispositivo de inmediato y completa la desvinculación remota al reconectar. La sesión confirmada y CSRF vigentes son obligatorios para enviar. Nunca persistir contraseña, cookie de sesión ni token CSRF en IndexedDB.

### 3. Una cola para toda escritura financiera

En el camino compartido de `useSave` y `SaveOperations`, sustituir el envío directo por una intención serializable. Tras validar el formulario, escribir en una transacción de IndexedDB su UUID, cuenta, orden, tipo, destino, campos, versión base cuando proceda, fecha de captura y dependencias. Cerrar el formulario y proyectar el cambio sólo después del commit local. Usar `lib/api/finance-json.ts` para conservar IDs largos, decimales exactos y fechas civiles. El cliente reconstruye la petición con credenciales actuales a partir de la intención. Guardar callbacks, un editor React o una copia de la petición HTTP con sus cabeceras impediría ese uso desde el worker.

| Operaciones existentes | Regla durante la espera |
| --- | --- |
| Altas, ediciones y bajas de las cinco entidades | Un ID local permite seguir editando, borrar y referenciar un alta. Confirmar el alta y la correspondencia con el ID de Spring de forma atómica antes de liberar dependientes. |
| Categoría creada desde un selector | Presupuesto, transacción o recurrente pueden elegirla de inmediato. Si el alta se rechaza, las referencias quedan revisables. |
| Depósito, retiro y corrección de movimientos vinculados | Conservar el importe, el sentido y el vínculo. Spring valida el saldo actual y aplica movimiento y saldo juntos. |
| Eliminación y restauración de un apartado | Deshacer una baja todavía sin enviar la anula localmente dentro del plazo visible. Si hay un envío iniciado, recuperar primero su resultado. Aplicar el `restoreUntil` original de Spring, incluido el rechazo si venció. |
| Pago de una cuota y ajustes del corte | Guardar serie y mes de la cuota, o frecuencia y día del corte. El pago se concilia con la ocurrencia aunque el proceso automático se haya adelantado. |

La UI permite ver y corregir pendientes y distingue las proyecciones de los saldos confirmados. Reutilizar los selectores optimistas y las invalidaciones existentes. Un ID temporal se resuelve antes de llegar al contrato numérico de la API. Al confirmar, sustituir su proyección por el resultado canónico y actualizar sólo consultas afectadas. Mantener el borrador y bloquear sólo sus dependientes cuando una operación se rechace. La corrección explícita genera una operación nueva. Los cambios sobre el mismo registro conservan su orden y heredan la versión confirmada por su predecesor.

### 4. Red, reinicios e idempotencia

| Señal actual | Acción antes de cada escritura |
| --- | --- |
| Sin conexión o transporte `none` | Guardar y esperar. |
| Transporte explícito `cellular` | Esperar aunque el teléfono tenga internet rápido. |
| `wifi` o `ethernet` | Iniciar o continuar los envíos automáticamente. |
| Tipo ausente, `unknown` o no clasificable, con conectividad | Intentar automáticamente, incluso si consume datos móviles, según la elección del usuario. |

Aplicar la misma decisión desde la página y el worker. Usar los eventos de conexión y cambio de transporte, apertura y vuelta al primer plano, y Background Sync cuando esté disponible. `online` permite reevaluar y `effectiveType` estima el rendimiento. Ninguno acredita Wi‑Fi. Si una página activa informa de una conexión celular, el worker respeta esa señal vigente. Ante una caída, usar reintentos espaciados y conservar la operación en vuelo bajo su misma clave. El navegador decide cuándo despierta un worker cerrado. [Network Information API](https://wicg.github.io/netinfo/) · [Web Background Synchronization](https://wicg.github.io/background-sync/spec/)

La página y el worker reclaman órdenes mediante una transacción local con vencimiento del bloqueo, recuperable tras cierre. Next valida y reenvía un `Idempotency-Key` por escritura y, para editar o borrar a partir de una versión conocida, una precondición `If-Match`. Spring expone una revisión opaca de los campos editables en listas y detalles, incluidos los ajustes de corte, y la actualiza también cuando escribe un cliente anterior. Los importes derivados de otros movimientos no son la revisión de los metadatos de un apartado. Deltas monetarios y pagos usan las reglas atómicas de saldo y de ocurrencia.

En PostgreSQL, una restricción única sobre titular y clave protege dos ejecutores concurrentes. Registrar huella de método, destino, contenido canónico y precondiciones, efecto financiero y recibo en la misma transacción. Buscar primero el recibo, antes de volver a evaluar saldo, versión o plazo. Una repetición exacta recupera el mismo estado, IDs y resultado (incluidos avisos y `restoreUntil`). Otra orden con la misma clave obtiene `409`. Si cambió una revisión, devolver `412`, conservar el borrador y mostrar el valor vigente. Red, timeout, `429` y fallos temporales conservan la clave para reintento. Un rechazo de sesión detiene la cola y un rechazo de validación vuelve a la persona. Conservar prueba de las claves aceptadas mientras exista la cuenta para que un teléfono que vuelve meses después tampoco pueda duplicar el efecto.

Para abonos, retiros y pagos manuales, Spring hoy asigna `calendar.today()` al procesar. Añadir una fecha efectiva opcional a las nuevas operaciones identificadas, calculada al capturar en la zona de negocio publicada por la API. Validar la fecha en Spring y aplicar los límites del dominio. Las transacciones manuales conservan la fecha elegida. Una cuota previamente pagada reconoce el gasto existente, con su fecha canónica. Los clientes anteriores conservan el contrato que usa la fecha del servidor.

### 5. Suscripción Web Push por instalación

Desde Pagos recurrentes, ofrecer un control accesible en español e inglés. Tras un gesto de la persona, solicitar permiso y suscribir el mismo service worker con `userVisibleOnly` y la clave pública VAPID. En iOS/iPadOS 16.4 o posterior, verificar el caso de la app añadida a inicio. Reutilizar el idioma local al activar y actualizarlo si cambia. [Web Push en la pantalla de inicio de iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

Proponer `PUT` y `DELETE /api/push-subscriptions/{installationId}` en Spring, expuestos por rutas explícitas del proxy de Finanzas. Asociar el UUID de instalación, endpoint único y claves de suscripción al principal verificado, con sesión, origen y CSRF. Validar tamaño, formato, HTTPS y destinos permitidos del proveedor antes de conectar, sin aceptar redirecciones a destinos arbitrarios. Usar una biblioteca de Web Push con cifrado estándar. La clave privada VAPID sólo reside en el backend. Omitir endpoints, claves y contenido financiero de los registros.

En desactivación y salida, invalidar el vínculo local y remoto de esa instalación, incluida una baja pendiente si el teléfono estaba sin red. Una instalación que cambie de titular requiere un alta consentida. El worker verifica el destinatario y la vigencia antes de presentar un aviso, concilia renovaciones al abrir y el servidor retira suscripciones caducadas. El mensaje visible es genérico, por ejemplo «Tienes un pago que vence mañana». El clic abre la ruta permitida `/finance/recurring-bills?month=AAAA-MM` con el mes objetivo y el control de cuenta existente. [Push API](https://www.w3.org/TR/push-api/) · [VAPID](https://www.rfc-editor.org/rfc/rfc8292.html)

### 6. Recordatorios basados en el calendario de Spring

Proponer las **09:00** de `finance.business-zone` (por defecto `America/Mexico_City`) como hora objetivo de inicio. En cada ejecución dentro de la ventana, calcular mañana como fecha civil y consultar el mes de **mañana**. Reutilizar las reglas de `sequence`, `dueDate` y estado mensual. Incluir series activas que vencen ese día, aunque aún no tengan ocurrencia materializada. Una ocurrencia `VOID` que el dominio sigue contabilizando como pendiente puede recibir aviso, sin reactivar el registro automático de un gasto. Excluir pagos confirmados, series canceladas, meses fuera de intervalo y cuotas terminadas. Revalidar inmediatamente antes de enviar. Los cambios que sólo están en un dispositivo todavía no son visibles para el programador.

Registrar el trabajo con unicidad por suscripción, serie y fecha efectiva de vencimiento. Reclamar por lotes sin duplicar trabajo entre réplicas. Conservar estado, lease y próximo intento. Reintentar errores temporales hasta el final de la víspera, respetar `Retry-After`, y retirar suscripciones ante `404`/`410`. Entregar con TTL hasta el fin de esa fecha civil, ID y etiqueta de notificación estables y fecha de expiración en el mensaje. El worker descarta avisos vencidos y reentregas ya mostradas. La aceptación del proveedor se registra por separado de la visualización en el dispositivo. [Entrega y caducidad de Web Push](https://www.rfc-editor.org/rfc/rfc8030.html)

Programar un disparador externo autenticado que pueda despertar la API y volver a invocar el despachador durante la ventana para nuevas cuotas, cambios y reintentos. Delimitar el endpoint operativo con una credencial propia, procesar por lotes e informar de la última ejecución correcta, retraso y suscripciones caducadas. El temporizador de contabilización de Spring continúa atendiendo vencimientos. Un temporizador en el teléfono o sólo en la JVM dormida no cubre el caso de la app cerrada.

## Risks / Trade-offs

- Borrado de datos del sitio o presión de almacenamiento → solicitar persistencia cuando esté disponible, identificar pendientes y avisar al fallar una escritura. La limpieza del dispositivo puede eliminar órdenes aún no sincronizadas. [Almacenamiento y expulsión de datos](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- Dispositivo recordado sin red → otra persona con acceso al mismo perfil desbloqueado puede usar la copia local. Explicar esta consecuencia al recordar la sesión, limitar su vigencia y bloquearla al salir. Una revocación remota se descubre al reconectar.
- Suspensión de la PWA o demoras del proveedor push → retomar pendientes al abrir, usar una ventana de despacho y probar en equipos físicos. La hora de visualización la controla el sistema operativo.

## Migration Plan

1. Publicar las migraciones aditivas y contratos compatibles en Spring, seguidos del proxy de Next. Verificar con un cliente anterior y con dos solicitudes concurrentes. Activar la cola sólo después de comprobar que el servidor reconoce claves, revisiones y fecha efectiva.
2. Publicar el arranque neutro, el worker y la cola con migraciones versionadas de IndexedDB. Preparar las copias en la próxima sesión verificada. Una mutación incierta del cliente anterior carece de clave y conserva su recuperación mediante lectura.
3. Configurar las claves VAPID y el disparador en el entorno de prueba. Probar recordatorios en teléfonos reales antes de habilitar suscripciones en producción. Supervisar antigüedad de pendientes, conflictos y ejecución del despachador sin registrar datos personales.
4. Para revertir, pausar nuevos envíos y recordatorios y conservar colas, recibos y suscripciones. Mantener el protocolo de lectura y recuperación mientras existan clientes instalados con órdenes anteriores. Actualizar el worker sin borrar esos datos y reanudar con las mismas claves.
