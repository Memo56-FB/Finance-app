# Spec Delta

## Purpose

Avisar en el celular de un pago recurrente que vence al día siguiente, aunque la aplicación esté cerrada, con control sobre quién recibe el aviso.

## ADDED Requirements

### Requirement: Consentimiento por cuenta y dispositivo

Una persona autenticada SHALL poder activar y desactivar los recordatorios en cada instalación. El permiso del sistema SHALL solicitarse desde una acción explícita. Una negativa, la falta de soporte o la ausencia de una suscripción válida SHALL tener un estado visible y permitir seguir usando Finanzas.

#### Scenario: Activar avisos en el celular

- **WHEN** la persona pulsa Activar recordatorios en Android compatible o en la PWA añadida a la pantalla de inicio de un iPhone compatible y concede el permiso
- **THEN** queda registrada esa instalación para su cuenta y la interfaz confirma la activación después del alta en el servicio.
- **AND** si iOS requiere añadir la app a inicio, se explica ese paso. Si se deniega el permiso, no se vuelve a solicitar al navegar.

#### Scenario: Desactivar, cambiar de cuenta o perder la suscripción

- **WHEN** se desactivan los avisos, se cierra la sesión en ese teléfono o el servicio push indica que la suscripción caducó
- **THEN** esa instalación deja de recibir recordatorios nuevos de la cuenta anterior y sus otros dispositivos siguen suscritos. Otra cuenta requiere su propia activación.

### Requirement: Selección del día anterior

El servicio SHALL programar un aviso por pago recurrente activo, vencimiento y dispositivo suscrito el día calendario anterior en la zona financiera. Usará la fecha efectiva y el estado de pago confirmados de cuotas y suscripciones, incluso cuando aún no exista una fila para esa ocurrencia.

#### Scenario: Mes corto y cambio de año

- **WHEN** una mensualidad anclada al 31 vence el 28 de febrero de 2027 y otra suscripción vence el 1 de enero de 2028
- **THEN** sus fechas de aviso son el 27 de febrero y el 31 de diciembre, respectivamente, en la zona financiera.

#### Scenario: Pago anticipado, cancelado o reprogramado

- **WHEN** antes de enviar se confirma el pago, se cancela la serie, se alcanza la última cuota o se cambia el vencimiento
- **THEN** el servicio omite el aviso que dejó de corresponder y evalúa el calendario vigente. Un vencimiento movido a otro día sólo es elegible la víspera de la nueva fecha.

#### Scenario: El pago existe sólo en el teléfono

- **WHEN** una cuenta marcó pagada una cuota con datos móviles y esa operación aún no llegó al servidor
- **THEN** el servicio puede avisar según su último estado confirmado. Tras sincronizar el pago, las siguientes ejecuciones lo reconocen como pagado.

### Requirement: Entrega con la aplicación cerrada y apertura protegida

El servicio SHALL iniciar la entrega sin depender de una pestaña abierta ni del Wi‑Fi del teléfono. El aviso SHALL tener texto genérico en el idioma de la instalación, caducar al terminar la víspera y llevar a Pagos recurrentes del mes correspondiente mediante el acceso habitual de la cuenta.

#### Scenario: Abrir el aviso desde la pantalla bloqueada

- **WHEN** llega un recordatorio con la PWA cerrada y la persona lo toca
- **THEN** el texto indica que hay un pago mañana sin exponer nombre, importe ni cuenta. Al abrirlo se muestra el mes del vencimiento tras verificar el acceso correspondiente.
- **AND** si otra cuenta está activa, no se le muestra el pago de la cuenta destinataria.

#### Scenario: Reinicio del servicio, ejecución repetida o teléfono sin conexión

- **WHEN** el proceso programado se ejecuta dos veces, despierta tras un periodo de reposo o el proveedor reentrega el mismo aviso
- **THEN** se conserva una sola identidad de recordatorio por dispositivo y vencimiento, y una reentrega reconocida no genera un segundo aviso visible.
- **AND** los fallos temporales se reintentan durante la víspera y un teléfono que recupera conexión el día del vencimiento no recibe un aviso de «mañana» caducado.
