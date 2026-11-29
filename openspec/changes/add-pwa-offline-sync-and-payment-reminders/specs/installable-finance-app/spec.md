# Spec Delta

## Purpose

Permitir que una persona abra Finanzas desde la pantalla de inicio y continúe trabajando con los datos que ya tiene en su dispositivo.

## ADDED Requirements

### Requirement: Instalación y apertura móvil

La aplicación SHALL ofrecer instalación mediante el navegador en plataformas compatibles, conservar su icono de Finanzas y abrirse en una ventana independiente. El acceso web habitual SHALL seguir disponible.

#### Scenario: Instalar o actualizar

- **WHEN** la persona instala desde Android o añade Finanzas a la pantalla de inicio del iPhone y luego actualiza la PWA
- **THEN** el icono abre la misma instalación y la actualización conserva la cola de operaciones pendientes.

### Requirement: Apertura sin conexión de una cuenta preparada

Después de una entrada autenticada en línea, la aplicación SHALL permitir continuar la sesión abierta sin red. En un dispositivo donde la persona eligió recordar la cuenta, SHALL permitir también reabrirla sin red, navegar por las seis secciones y usar los formularios con la información disponible. Los datos parciales SHALL indicar su alcance.

#### Scenario: Volver a abrir en modo avión

- **WHEN** una persona con acceso local recordado vuelve a abrir la PWA en modo avión después de haber consultado categorías y apartados
- **THEN** puede crear una categoría, registrar un retiro en un apartado disponible y consultar sus pendientes tras otra recarga.
- **AND** una página histórica nunca descargada se identifica como no disponible sin conexión y se distingue de una lista vacía confirmada.

#### Scenario: Primer uso o dispositivo compartido

- **WHEN** alguien abre por primera vez sin red, o inicia en frío sin haber elegido recordar la cuenta
- **THEN** ve una pantalla que explica que debe conectarse para acceder. Una sesión nueva requiere autenticación en línea y la pantalla no revela datos anteriores.

### Requirement: Aislamiento del dispositivo y de la sesión

La aplicación SHALL asociar los datos locales y las operaciones a su cuenta de origen. Al salir, entrar como invitado, cambiar de cuenta o detectar una sesión revocada SHALL bloquear el acceso anterior y detener sus envíos. Los pendientes conservados sólo podrán recuperarse al verificar de nuevo a su titular.

#### Scenario: Dos cuentas usan el mismo teléfono

- **WHEN** A tiene pendientes y cierra sesión, entra B o se abre el modo invitado, también en otra pestaña
- **THEN** la interfaz informa a A de los pendientes al salir, B y el invitado no pueden verlos ni enviarlos, y una respuesta tardía de A no modifica sus pantallas.
- **AND** al volver a autenticarse A recupera sus pendientes. El invitado sigue usando ejemplos locales.

#### Scenario: Revocación al reconectar

- **WHEN** la conexión vuelve y el servicio rechaza la sesión anterior
- **THEN** se oculta su información y se bloquea la cola hasta autenticar a su titular. Ninguna operación llega a otra cuenta ni se descarta por el rechazo.
