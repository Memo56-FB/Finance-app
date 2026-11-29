# Tasks

## 1. Contrato de sincronización en Spring y Next.js

- [x] 1.1 En `financeApi`, añadir la migración Flyway de recibos por titular y clave de operación. Integrar recibo y mutación en una transacción para las cinco entidades, abonos, retiros, restauración, pagos y corte. Verificar en PostgreSQL el doble envío concurrente, la respuesta perdida, el mismo importe con dos claves, la misma clave con otro contenido y el rollback completo ante un fallo.
- [x] 1.2 Exponer revisiones de datos editables y aplicar precondiciones a ediciones y bajas, incluidos los ajustes de corte. Mantener las rutas y clientes anteriores. Probar que una escritura heredada cambia la revisión, un cliente desactualizado recibe conflicto sin sobrescribir y repetir una orden aceptada recupera su recibo incluso tras un cambio posterior.
- [x] 1.3 Exponer la zona financiera para la captura y aceptar fecha contable validada en abonos, retiros y pagos manuales identificados. Probar el cruce de mes, el rechazo de una fecha inválida, el registro de la misma cuota por el procesador automático y la fecha de servidor para clientes anteriores.
- [x] 1.4 Actualizar el proxy financiero, contratos, fixtures y documentación de ambas aplicaciones para transmitir identidad confirmada, capacidad de sincronización, clave, revisiones y resultados. Verificar el flujo navegador → Next → Spring, incluyendo IDs largos, importes decimales, respuesta 204, `401`, CSRF, origen y una sesión cambiada en mitad de la operación.

## 2. Instalación, apertura sin conexión y titular local

- [x] 2.1 Completar el manifiesto actual y registrar el worker con alcance raíz, recursos estáticos versionados y entrada pública offline para las seis secciones. Verificar en una compilación de producción la instalación, la recarga en modo avión y que Cache Storage excluye HTML/RSC privados, API y autenticación.
- [x] 2.2 Separar la identidad duradera de cuenta de `sessionTag`. Vincular el inicio en frío a «Recordar sesión» y mostrar su alcance. Probar primera visita sin red, sesión abierta, sesión recordada vigente/vencida, sesión anterior a la actualización y cero llamadas a `/api/auth/me` por navegación financiera.
- [x] 2.3 Guardar en IndexedDB copias por cuenta, filtros y periodo y conectar la lectura local con las vistas existentes. Probar una sección ya visitada, una página sin descargar y una lista vacía confirmada, además del cambio de mes y la actualización del worker con datos locales existentes.
- [x] 2.4 Integrar el bloqueo local y la cancelación de trabajo con cierre de sesión, invitado, `401` y señales entre pestañas. Verificar A → invitado → B → A, incluida una salida sin red con pendientes, una respuesta tardía y recuperación exclusiva por A.

## 3. Captura y envío de operaciones desde el dispositivo

- [x] 3.1 Implementar comandos serializables, dependencias y correspondencia entre ID local y canónico en IndexedDB. Añadir pruebas de escritura atómica, falta de espacio, reinicio entre confirmación y ejecución del dependiente, y migración de la base local con pendientes.
- [x] 3.2 Conectar los formularios compartidos de altas, ediciones y bajas de movimientos, categorías, presupuestos, apartados y recurrentes a la cola. Verificar con la fixture financiera que una categoría nueva se puede seleccionar para un presupuesto, un gasto y una serie antes de sincronizar, y que queda una sola fila por alta después.
- [x] 3.3 Conectar depósitos, retiros, restauración, marcado de cuota y ajuste de corte. Verificar las cinco acciones y la corrección de movimientos vinculados. Cubrir el Deshacer local antes del primer envío, la baja en vuelo y el `restoreUntil` real tras recarga.
- [x] 3.4 Integrar la cola con las vistas optimistas, el resumen y los mensajes en español e inglés. Probar estados accesibles de pendiente y revisión, cifras confirmadas frente a proyecciones, rechazo por categoría o saldo y corrección o descarte sin afectar otra operación ni sus confirmaciones.
- [x] 3.5 Compartir entre página y worker la política de red, la reclamación de órdenes y los reintentos. Probar celular rápido, Wi‑Fi, cable, red desconocida en línea, ausencia de red, cambio a celular entre dos envíos y ejecución sin Background Sync. Contar escrituras realmente recibidas en cada caso.
- [x] 3.6 Conciliar respuestas usando recibos, versiones y consultas afectadas. Probar dos pestañas más el worker, timeout después del commit, sesión que cambia tras obtener CSRF, conflicto entre dispositivos y refresco fallido tras confirmar. Verificar un solo cambio de saldo y que las operaciones independientes continúan.

## 4. Suscripciones y recepción de notificaciones

- [x] 4.1 En Spring, crear la migración de suscripciones y las rutas de alta idempotente y baja por instalación. Validar destino HTTPS, claves y titular, y configurar VAPID mediante secretos del servidor. Probar dos teléfonos de la misma cuenta, un cambio de titular, una baja ajena y el rechazo de un destino inválido.
- [x] 4.2 Añadir las rutas explícitas al proxy y el control de avisos en Pagos recurrentes. Cubrir con pruebas de interfaz y API alta por gesto, permiso denegado, navegador incompatible, requisito de pantalla de inicio en iPhone, cambio de idioma, baja, salida sin red y renovación del endpoint.
- [x] 4.3 Implementar recepción y clic en el mismo worker, con texto genérico, identidad de aviso, expiración y ruta interna al mes del vencimiento. Inyectar eventos de prueba para verificar una reentrega, un aviso vencido, una sesión expirada y una cuenta distinta.

## 5. Selección de vencimientos y despacho programado

- [x] 5.1 Reutilizar `BusinessCalendar` y las reglas de recurrencia para consultar vencimientos pendientes de mañana sin materializar pagos. Con reloj fijo, probar fin de mes/año, febrero bisiesto, intervalo de suscripción, última cuota, pago anticipado, `VOID`, cancelación y fecha reprogramada.
- [x] 5.2 Persistir y reclamar los envíos únicos por dispositivo, serie y vencimiento. Incorporar la entrega Web Push a través de una biblioteca estándar. Probar con un proveedor simulado dos ejecuciones concurrentes, timeout, `429`, `404`/`410`, expiración y pago registrado entre selección y envío.
- [x] 5.3 Configurar en un entorno de prueba un disparador externo autenticado que despierte Spring y repita el trabajo dentro de la ventana iniciada a las 09:00 de la zona financiera. Documentar la programación, las claves VAPID y las métricas sin exponer secretos. Verificar invocación sin sesión de usuario, rechazo sin credencial y recuperación tras suspender la API.

## 6. Comprobación de extremo a extremo

- [x] 6.1 En Playwright y con Spring/PostgreSQL, registrar desde la PWA varias operaciones relacionadas en datos móviles, cerrar, pasar a Wi‑Fi, reabrir y simular una respuesta perdida. Verificar IDs, fechas, saldos y ausencia de duplicados. Repetir con red desconocida y comprobar envío automático sin pulsar un botón.
- [ ] 6.2 En un Android y un iPhone reales, verificar instalación, apertura sin red, activación y recepción de un aviso con la PWA cerrada, toque desde la pantalla bloqueada y desactivación. Registrar plataforma, zona y resultado. Confirmar que un pago ya sincronizado no vuelve a generar aviso.
- [x] 6.3 Ensayar actualización y reversión con un cliente anterior y una PWA que tenga pendientes. Pausar envíos, actualizar worker/servidor y reanudar. Comprobar que ninguna orden se pierde o se aplica dos veces y que las rutas protegidas y el modo invitado mantienen su comportamiento.
