# Monte Carlo — administración de electricidad

## Activación (historial público)
1. En Firebase Console, proyecto **Control de Feriados**, abrir **Realtime Database → Reglas**. Guardar una copia del texto actual antes de modificarlo. El archivo `database.rules.json` conserva las reglas conocidas de `users`, `electricity` y `electricityPublicAdmins`. Si el proyecto contiene otras reglas no incluidas, conservarlas al incorporar las nuevas reglas de electricidad.
2. Copiar el archivo completo `database.rules.json` de este repositorio y publicar las reglas. No se borra ni se migra ningún dato. No cambiar la sección Datos.
3. Mantener `electricitySettings/privateHistory` inexistente o en `false` (valor predeterminado). La calculadora y su historial siguen públicos. Recargar la web. El apartado **Control administrativo** indicará que los abonos y respaldos están habilitados.

El modo nuevo solo se activa cuando Firebase permite leer `electricitySettings`. Con las reglas anteriores, el sistema conserva el flujo previo de estado de pago y evita enviar campos que Firebase rechazaría.

## Operación
- Seleccionar colaborador en Historial → Control administrativo. Los nombres son seleccionados por el usuario; el identificador de Firebase del último autor se guarda con la revisión. Sin cuentas verificadas no es una auditoría de identidad certificada.
- **Registrar abono / pago** registra un importe ya recibido en USD, fecha, método y referencia opcional. No efectúa una transacción bancaria. No ingresar información de tarjetas, cuentas o referencias que no se puedan publicar.
- Los abonos se suman en centavos, no pueden superar el saldo en la interfaz, y un cobro con pagos registrados no se recalcula ni elimina desde la aplicación. Para errores de registro, el administrador deberá revisar la versión respaldada y corregir con cuidado.
- El comprobante conserva dos líneas de IVA, el identificador completo y el código corto, muestra abonos, saldos y fecha de tipo de cambio; imprime en Carta vertical con ajuste automático a una hoja.
- Los datos de contacto e instrucciones de pago se configuran en Resumen → Diseño y datos de la factura PDF. En modo público quedan en el navegador, no se añaden a Firebase; el logotipo oficial pendiente debe suministrarse como archivo autorizado.

## Respaldos
Al crear, modificar o eliminar un cobro con las reglas nuevas, la aplicación escribe el registro y su copia de recuperación en una actualización atómica. Las versiones se conservan en `electricityBackups/{id}/{cambio}`, con antes/después (cuando exista), fecha e identificador del autor. No se permite lectura pública ni reemplazo/borrado de versiones por el cliente. Los registros previamente existentes se respaldan al modificarse; **Descargar respaldo** permite guardar una copia JSON del historial actual. Los administradores que ya estén autorizados en `electricityPublicAdmins` pueden descargar las versiones automáticas. No es un servicio programado de copias completas de todo el proyecto ni reemplaza un respaldo externo; operaciones directas en consola u otras aplicaciones no pasan por esta función.
En caso de conflicto con otro equipo, se conserva la modificación en la cola sin reemplazar datos remotos. Revisar el estado y exportar el respaldo antes de resolver una discrepancia. No volver a registrar un pago sin verificar primero si ya fue guardado.

## Privacidad futura (no activar todavía)
El historial público contiene datos de huéspedes: cualquier visitante puede leerlos. La restricción se dejó preparada, pero para no bloquear al personal, debe activarse solo cuando Beatriz, Karen y Cristian tengan cuentas Google autorizadas.
1. Cada colaborador ingresa con Google y comparte únicamente el UID mostrado en Control administrativo.
2. En Firebase Console → Datos, crear `electricityStaff/{UID}` como booleano `true` para cada colaborador autorizado. Asegurar antes que los usuarios autorizados realmente pueden iniciar sesión y que existe un administrador en `electricityPublicAdmins/{UID}`.
3. Como propietaria del proyecto, cambiar `electricitySettings/privateHistory` a booleano `true`. Recargar la app en todos los equipos. Las reglas restringen lectura a Google + autorización, y permiten que personal autorizado actualice los cobros; la calculadora queda pública para estimaciones sin guardar. Revisar en una ventana sin sesión que no se vea ningún historial. Las copias antiguas ya descargadas por terceros no pueden revocarse.

Ver las reglas de Firebase y guardar siempre una copia del estado anterior antes de cualquier cambio.
