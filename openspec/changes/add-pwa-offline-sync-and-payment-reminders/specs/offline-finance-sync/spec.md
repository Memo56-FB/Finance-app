# Spec Delta

## Purpose

Permitir registrar las operaciones financieras en el dispositivo y enviarlas al servicio en la red elegida, manteniendo su orden, titular y efecto contable.

## ADDED Requirements

### Requirement: Captura duradera de todas las escrituras financieras

Finanzas SHALL guardar localmente cada operación válida antes de indicar que está guardada. Cubrirá altas, ediciones y bajas de transacciones, categorías, presupuestos, apartados y recurrentes, depósitos, retiros, restauración de apartados, pago de cuotas y ajustes de corte. La persona SHALL poder consultar qué está pendiente, confirmado o requiere revisión.

#### Scenario: Registrar actividad con datos móviles

- **WHEN** se registra un gasto, se cambia un presupuesto y se ajusta el corte con datos móviles identificados
- **THEN** las tres acciones quedan guardadas en el dispositivo, se puede seguir navegando y después de cerrar y reabrir se conservan sus datos y estado.
- **AND** las vistas distinguen el saldo o gasto confirmado de cualquier estimación local. Las advertencias por presupuesto proceden de una confirmación.

#### Scenario: Espacio insuficiente o formulario inválido

- **WHEN** falla el almacenamiento local o algún campo es inválido
- **THEN** la interfaz conserva los campos, explica el problema y permite reintentar. No cierra el formulario como guardado ni emite la escritura.

### Requirement: Envío automático según la conexión disponible

La aplicación SHALL aplazar las escrituras en una red celular identificada o sin conexión. SHALL enviarlas automáticamente en Wi‑Fi o por cable. Si el navegador desconoce el transporte, SHALL intentarlo con cualquier conexión disponible. La app SHALL evaluar la red antes de cada envío, también en segundo plano, y reanudar los pendientes al volver al primer plano.

#### Scenario: Datos móviles con buen rendimiento

- **WHEN** la red indica celular, aunque el teléfono tenga internet rápido o el navegador despierte una tarea en segundo plano
- **THEN** no se inicia ninguna escritura financiera. Al pasar a Wi‑Fi se inicia el envío sin pulsar un botón.

#### Scenario: Tipo de red desconocido

- **WHEN** el teléfono recupera conexión y el navegador sólo informa que está en línea o muestra una velocidad estimada como «4g»
- **THEN** se intenta sincronizar automáticamente incluso si se están usando datos móviles. La política es visible para la persona.

#### Scenario: La red cambia a mitad de la cola

- **WHEN** durante el envío se identifica red celular, se corta la conexión o el sistema suspende la PWA
- **THEN** se conserva el resultado pendiente de toda operación en vuelo y se aplazan los nuevos envíos. Al volver a una conexión permitida se retoma al recibir una oportunidad de ejecución o al reabrir la app.

### Requirement: Dependencias y orden entre operaciones

Las operaciones SHALL poder referirse a altas locales y respetar el orden de cambios sobre el mismo registro. Una operación bloqueada por una dependencia SHALL conservar su borrador y permitir que los trabajos independientes avancen.

#### Scenario: Crear una categoría y usarla antes de tener Wi‑Fi

- **WHEN** se crea una categoría sin conexión y se usa inmediatamente en un presupuesto y en un gasto
- **THEN** la categoría se crea una sola vez en el servidor y el presupuesto y el gasto se guardan con su ID definitivo, aunque se cierre la aplicación entre envíos.
- **AND** si la categoría es rechazada, ambos dependientes quedan revisables y un depósito independiente puede confirmarse.

#### Scenario: Varias ediciones del mismo registro

- **WHEN** se crea un apartado, se edita y se le abonan 125.50 antes de sincronizar
- **THEN** se conserva el orden de las tres acciones y todas se aplican al mismo apartado, con un solo abono por 125.50.

### Requirement: Reintentos con un solo efecto financiero

El servicio SHALL identificar cada operación de su titular y, aunque el mismo envío se repita, devolver su resultado original sin repetir el efecto financiero. Reutilizar la identidad de una operación para una orden diferente SHALL producir un conflicto. Una edición basada en datos que ya cambiaron SHALL permitir revisión sin sobrescribir la versión vigente.

#### Scenario: Se pierde la respuesta de un abono

- **WHEN** el servidor registra un depósito y se pierde la respuesta, o una pestaña y el proceso en segundo plano reenvían la misma orden
- **THEN** la cuenta recibe un solo movimiento y un único aumento del saldo. El dispositivo recupera la confirmación original.
- **AND** un segundo abono intencional por el mismo importe tiene su propia identidad y se registra por separado.

#### Scenario: Otro dispositivo modificó el presupuesto

- **WHEN** A y B parten de un límite de 500, B lo cambia a 600 y A intenta sincronizar su edición a 550
- **THEN** A puede comparar y corregir o descartar su borrador, el límite de 600 sigue vigente y las demás operaciones independientes continúan.

### Requirement: Fechas, vencimientos y límites del dominio

La aplicación SHALL preservar la fecha contable de captura y el mes objetivo de una cuota a través del envío diferido. El servidor SHALL validar importes, categorías, saldo, estado de la cuota y plazos con las mismas reglas financieras que en línea.

#### Scenario: Sincronizar después de un cambio de mes

- **WHEN** se registra un retiro o un pago manual el 31 de enero y se sube el 1 de febrero
- **THEN** el movimiento conserva la fecha de captura del 31 de enero en la zona financiera y el pago se concilia con el mes solicitado.
- **AND** si el procesador ya registró esa cuota, se reconoce el pago existente y su fecha canónica sin generar ni reescribir otro gasto.

#### Scenario: Deshacer la eliminación de un apartado

- **WHEN** se pulsa Deshacer dentro del plazo visible y la eliminación aún no se ha enviado
- **THEN** se cancela la eliminación local y el apartado sigue disponible sin emitir una baja.
- **AND** si la baja ya llegó al servidor, la restauración respeta el vencimiento original de diez segundos. Un plazo vencido se informa aunque el dispositivo haya estado sin red.

#### Scenario: Cambió el saldo disponible

- **WHEN** se envía un retiro guardado en el dispositivo y el saldo actual es insuficiente
- **THEN** el servidor conserva su saldo, el retiro queda disponible para corrección y la aplicación retira únicamente su efecto local y los efectos que dependían de él.
