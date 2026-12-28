# Historial público de electricidad — configuración pendiente

**No publicar esta rama en GitHub Pages antes de habilitar y probar Firebase.** La versión actual en `main` sigue funcionando como antes.

## 1. Configurar Firebase (una sola vez)

Proyecto: [control-de-feriados](https://console.firebase.google.com/project/control-de-feriados/overview).

1. En **Authentication → Sign-in method**, habilitar el proveedor **Anonymous / Anónimo**. La calculadora asigna una cuenta técnica de Firebase al visitante automáticamente, sin pedirle correo ni contraseña. Conservar Google para recuperar las facturas privadas anteriores.
2. En **Realtime Database → Rules**, hacer una copia de las reglas vigentes. Agregar únicamente las ramas nuevas `electricityPublic` y `electricityPublicAdmins` que aparecen en `database.rules.json`. No sustituir otras reglas de este proyecto compartido; en especial, conservar `users` y `electricity`.
3. Si María o Karen deben modificar facturas que otras personas hayan creado, obtener el UID de sus cuentas Google en Authentication → Users y, desde la consola administrativa de Realtime Database, añadir `electricityPublicAdmins/<UID>` con valor booleano `true` para cada cuenta autorizada. No necesitan compartir sus correos ni contraseñas. El navegador no tiene permiso para concederse ese rol.
4. Verificar las reglas y la autenticación anónima con una factura de prueba y dos sesiones de navegador antes de publicar.

## 2. Qué queda público

- Cualquier visitante, incluso sin una cuenta de Google, podrá consultar el historial y crear facturas guardadas en Firebase.
- La lectura pública también es posible directamente desde la base de datos: no publicar información de clientes sin la autorización correspondiente.
- Solo quien creó una factura o un administrador autorizado puede modificarla o eliminarla. No hay borrado masivo desde la interfaz pública.
- Los campos opcionales de contacto de cobros e instrucciones de pago no se suben a la colección pública, para no divulgar posibles datos bancarios o de contacto. Se conservan los originales privados anteriores y las preferencias del navegador. Los cierres de mes anteriores tampoco se publican automáticamente; los administradores pueden gestionar cierres nuevos.
- El acceso anónimo depende del navegador. Si se cambia de cuenta, se borran los datos del navegador o se pierde la sesión, se puede perder el permiso de edición de las facturas anónimas; el historial público seguirá visible. Para editar de forma estable, el personal debería utilizar Google y, si procede, el rol de administrador.
- Una base que admite aportes públicos puede recibir registros no deseados; revisar periódicamente consumo y contenido de la base de datos.

## 3. Recuperar facturas anteriores

Karen y María deben volver a abrir la calculadora en el navegador original. Si utilizaban Google, iniciar sesión con la misma cuenta, en **Historial**. Si no utilizaban Google, las facturas locales existentes se detectan en el dispositivo original.

Después de revisar que los registros se pueden publicar, pulsar **Publicar facturas anteriores**. Se añadirá una copia de cada factura disponible; el sistema no elimina ni reemplaza los registros privados. Si ya existe una copia coincidente, evita volver a crearla. Los registros que ya no estén en Firebase ni en el navegador original no se pueden recuperar con este cambio.

## 4. Pruebas

`node --check electricity-cloud.js`, `node --check electricity-features.js` y `node tests/public-history.test.cjs`.

La prueba usa dos clientes simulados: comprueba sincronización, importación sin eliminar originales, propiedad de facturas, rechazo de operaciones de otros usuarios, reintento de escritura y desactivación del borrado masivo. No sustituye una prueba en el Firebase real o el emulador con las reglas desplegadas.
