# Cuentas por Pagar · Grupo BSE

Aplicación web para las cuentas por pagar de Santa Eduviges, La Hilda, Nosavar y Loma Bonita.

- La **base de datos es una hoja de Google Sheets**, que se puede abrir y consultar en cualquier momento.
- **Funciona sin internet.** Cada computadora guarda una copia y los cambios se envían a la hoja cuando vuelve la conexión.
- **Sincroniza entre las tres personas.** Cada 20 segundos, y en cada cambio, la aplicación trae lo que hicieron los demás.

## Versiones

La versión publicada se ve al pie de cada pantalla. Si no coincide con la última, falta subir los archivos a GitHub o recargar con Ctrl + F5.

| Versión | Cambios |
|---|---|
| 1.42.3 | Marcar casillas en «Recibidas» y cambiar de pantalla es mucho más rápido: la búsqueda del proveedor por nombre se hace una vez y se recuerda mientras los proveedores no cambien (antes se repetía completa en cada clic y en cada sincronización). Sin cambios en Apps Script. |
| 1.42.2 (solo Apps Script) | `Rapido.gs`: todo lo que abre la hoja vuelve a hacer fila (también la lista de Recibidas y la revisión de la sesión) y ya no se anota la hora de último uso. La consulta sin novedades y los PDF siguen fuera de la fila. La página sigue en 1.42.1. |
| 1.42.1 | Si Google deja pegada una consulta, la aplicación la suelta a los 15 segundos (45 si estaba guardando) y vuelve a intentar sola; el aviso «No se pudo sincronizar» sale solo después de 3 intentos seguidos sin respuesta. Repetir un guardado no lo duplica (opId). Sin cambios en Apps Script. |
| 1.42.0 | Sincronización más rápida. Apps Script: archivo nuevo `Rapido.gs` (y una línea en `doPost`): si no hay novedades contesta sin abrir la hoja, los PDF van fuera de la fila, se leen solo las pestañas que cambiaron y lo reciente de la bitácora. Página: lo que se guarda sale primero, sin esperar la consulta automática. Funciona también con el servicio anterior mientras se instala. |
| 1.41.0 | «Por aplicar»: filtro por sociedad y moneda; casillas para marcar un proveedor completo o facturas sueltas, aunque sean de fechas programadas distintas (solo misma sociedad y moneda), y generar un .txt con la fecha de hoy (se puede cambiar) solo para lo marcado; lo demás sigue esperando. Los grupos con fecha pasada muestran «hace N días» y su archivo sale con la fecha de hoy. Los intereses y la descripción de lo enviado al banco ya se ven igual en todas las computadoras. |
| 1.40.1 | Celular: el cuadro «Total por aplicar · Ver por sociedad» ya no se corta (nombres cortos de las sociedades, letra y espacios menores). Probado en anchos de 360 a 430. En computadora no cambia. |
| 1.40.0 | Las facturas abren más rápido: al abrir el detalle de una factura, su PDF empieza a traerse de una vez (al tocar «Ver factura» ya viene en camino o listo). En computadora, «Por aplicar» además adelanta en segundo plano hasta 10 PDF de las facturas por aplicar, de uno en uno y esperando si hay cambios guardándose. |
| 1.39.4 | Las ventanas (por ejemplo «Pasar a crédito») ya no se cierran solas al seleccionar el texto de una casilla arrastrando el mouse y soltarlo fuera del recuadro. Siguen cerrándose con un clic normal fuera, con × o con Cancelar. |
| 1.39.3 | Se quita de Configuración la «Carpeta para archivos contables» (en la computadora de Jonathan Chrome cancelaba la elección). Los archivos contables se descargan como antes; para que caigan en OneDrive se configura la carpeta de descargas de Chrome. |
| 1.39.2 | Carpeta para archivos contables: la carpeta se elige sin pedir edición en la misma ventana (en algunas computadoras Chrome la cancelaba); el permiso para guardar se da aparte con el botón «Dar permiso para guardar» en Configuración, o al guardar por primera vez. |
| 1.39.1 | Carpeta para archivos contables: si Chrome no entrega la carpeta, ahora se muestra el motivo (antes no pasaba nada); el permiso de edición se pide apenas se elige la carpeta. |
| 1.39.0 | Carpeta para archivos contables (solo Jonathan, Chrome/Edge de computadora): en Configuración se elige una carpeta una vez; al pasar facturas a cuentas por pagar los .csv se guardan solos ahí (con la hora en el nombre y, si se quiere, en subcarpetas por sociedad y mes), sin tapar archivos que ya existan. Desde «Ya en cuentas por pagar» se pueden volver a guardar con un botón. Los demás y el celular siguen descargando como antes. |
| 1.38.1 | Apps Script: nuevo archivo «Respaldo.gs» con respaldo automático de la hoja todos los viernes a las 5 p.m. en la carpeta de Drive «Respaldos CxP» (copia de la hoja + Excel, guarda los últimos 12). La aplicación no cambia. |
| 1.38.0 | Aplicados recientemente: ordenados del más nuevo al más viejo (por fecha del pago) y control «En contabilidad»: cada pago muestra «Falta en contabilidad» con «✓ Ya lo registré» (queda en verde con fecha y quién, se puede deshacer). Aviso con cuántos faltan y su total; filtros Faltan en contabilidad · Ya registrados · Todos («Ver más» de 15 en 15). Lo aplicado antes del 27/11/2026 cuenta como ya registrado. No cambia el Apps Script. |
| 1.37.2 | Imprimir reporte: ya no sale la primera hoja en blanco. Un proveedor con muchas facturas (más de 14) puede seguir en la hoja siguiente, repitiendo el encabezado de la tabla; los cortos siguen sin partirse y el total del proveedor no se repite. |
| 1.37.1 | Corrige el parpadeo de la barra de arriba en el iPhone al bajar: la barra va fija y un espacio guarda su alto, así el contenido no salta cuando se achica. |
| 1.37.0 | La barra de arriba queda fija al bajar (se había desactivado sin querer en 1.25.1) y se achica a una sola línea: logo, menú y Salir en computadora; en el celular, el menú en una fila que se desliza. Al volver arriba se ve completa. |
| 1.36.0 | Total de lo programado pendiente de aplicar, en colones y en dólares (con facturas y proveedores), y «Ver por sociedad» con el Total Grupo BSE. Sale arriba de «Programar pagos» (Norman) y de «Por aplicar» (los demás). Incluye lo enviado al banco esperando comprobante y lo pedido a revisión. El resto de la pantalla de Norman no cambia. |
| 1.35.0 | Por aplicar en dos renglones por proveedor (opción B): arriba proveedor, facturas, total y Banco/Manual; abajo IBAN, intereses y descripción (y concepto si es BCT), o en Manual: intereses, comprobante, fecha, PDF y Aplicar. Ya no hace falta la barra para desplazar a los lados. Solo cambia cómo se ve; los datos y los archivos del banco son los mismos. |
| 1.34.0 | Recibidas → «Ya en cuentas por pagar» agrupado por bloque: cada vez que se pasan facturas queda un bloque con fecha, hora, quién, cantidad y total, con «Marcar el bloque» y «Descargar archivo contable» (vuelve a bajar los archivos de esa tanda). Filtro «Pasadas a CxP»: Hoy, Ayer, Esta semana, Este mes, una fecha o Todas. Usa la fecha que la hoja ya guardaba (no cambia el Apps Script). |
| 1.33.5 | PDF del reporte: las hojas se llenan sin espacios grandes en blanco. Un proveedor que no cabe empieza en la misma hoja y sigue en la siguiente con «NOMBRE (continuación)» (nunca un pedazo de menos de 3 facturas); solo pasa entero a la hoja siguiente si queda poco espacio. Los totales finales quedan en la misma hoja que las últimas facturas. |
| 1.33.4 | PDF del reporte: el último proveedor de cada sociedad va en la misma hoja que el total de la sociedad (y que el total general), para que los totales nunca queden solos en una hoja. |
| 1.33.3 | Reportes → nueva pestaña «Resumen por sociedad»: lo que debe cada sociedad en colones y en dólares, con total del grupo; filtros de vencimiento (Vencidas a hoy, Todo, etc.); PDF, Excel e Imprimir. En el PDF del reporte, el «Total todas las sociedades» ya no queda solo en una hoja. |
| 1.33.2 | Reportes: un proveedor ya no queda partido entre dos hojas del PDF (si no cabe, empieza en la hoja siguiente; si es más largo que una hoja, se repite su nombre con «(continuación)»). Orden de sociedades: Santa Eduviges, Nosavar, Loma Bonita, La Hilda. La moneda del encabezado (Colones/Dólares) más grande y en negrita. |
| 1.33.1 | Hoja ocupada («tiempo de espera para la solicitud de bloqueo»): la aplicación muestra «El servicio está ocupado, reintentando…» y reintenta sola (a los 5 y 20 s); si sigue ocupada, avisa sin texto técnico y vuelve a sincronizar en un minuto. Lector 1.33.1: pausa de 1,5 s entre correos y un reintento si la hoja está ocupada (cambiar en el Lector; la hoja no cambia). |
| 1.33.0 | «Pagar seleccionadas» con varios proveedores (misma sociedad y moneda): un solo archivo de banco (BCR o BCT) con una línea por proveedor, cada uno con su descripción (y concepto BCT). Manual sigue siendo de un proveedor a la vez. |
| 1.32.0 | Banco BCT (solo Santa Eduviges): en Por aplicar, «Pagar ahora» y «Pagar seleccionadas» se elige BCR (igual que antes) o BCT; el .txt del BCT lleva solo los que se pagan, con concepto editable por pago. Ficha del proveedor con «Datos para el banco BCT» (cédula, tipo, correos y conceptos). Configuración → «Cargar datos BCT» lee los .txt de la plantilla del BCT y llena los datos (y los IBAN que falten). Sin cambios en Apps Script. |
| 1.31.0 | Comprobantes más rápidos: cada dispositivo guarda una copia de los PDF que abre o sube (el original sigue en Google Drive); la segunda vez salen al instante. El que sube el comprobante lo tiene listo de una vez, y «Aplicados recientemente» precarga en segundo plano los comprobantes de los últimos pagos. Las copias se borran solas a los 30 días sin usarse. |
| 1.30.0 | «Anular factura» (solo Jonathan): en el detalle de una factura sin pagos, notas de crédito ni programación; pide motivo y deja de contar en saldos, Tablero, Programar pagos y reportes en todos los dispositivos. Configuración → «Facturas anuladas» (solo Jonathan) con motivo, quién y cuándo, y «Restaurar». Sin cambios en Apps Script (usa las anotaciones doc:). |
| 1.29.1 | Cierre automático: si nadie usa la aplicación durante 1 hora, se sale sola (envía lo pendiente) y al volver pide usuario y PIN, con el aviso de por qué se cerró. |
| 1.29.0 | Seguridad: cada vez que se abre la aplicación (ventana o pestaña nueva, ícono del celular) hay que elegir usuario y escribir el PIN. Botón rojo «Salir» arriba: envía lo pendiente a Google y vuelve a la pantalla de usuarios con el aviso «Ya puede cerrar la ventana». Los cambios pendientes siguen enviándose aunque nadie esté dentro. |
| 1.28.0 | Arrastrar y soltar: cualquier botón para adjuntar o subir archivos (PDF de facturas, pagos y notas de crédito, Subir XML, Comparar con GTI, importar) acepta archivos arrastrados desde una carpeta; tocar el botón para buscarlos sigue igual. Avisa si el archivo no corresponde. |
| 1.27.0 | Traslado: la aplicación usa el servicio de la cuenta cxp.grupobse@gmail.com (dirección nueva). Los dispositivos que tenían guardada la dirección anterior se pasan solos a la nueva, con la misma contraseña del servicio. |
| 1.26.2 | Celular y tablet: los PDF (aviso de pago con su comprobante, facturas, comprobantes) muestran todas las hojas, una debajo de otra; antes Safari solo mostraba la primera. Usa PDF.js (incluido en la aplicación). |
| 1.26.1 | Un código repetido que ya se unió a otro y quedó sin facturas (p. ej. el 376 unido al 366) se puede volver a usar para un proveedor nuevo, en «Proveedores nuevos» y en «+ Nuevo proveedor». |
| 1.26.0 | Proveedores con el código del sistema contable: «Proveedores nuevos» (Recibidas) pregunta «Ya existe» o «Es nuevo» y pide el código contable (no deja uno repetido); «+ Nuevo proveedor» trae el código vacío, dice si está libre y avisa si el nombre se parece a otro. Reconoce nombres que contienen todas las palabras de otro («RODOLFO JESUS RAMIREZ RODRIGUEZ» = «RAMIREZ RODRIGUEZ RODOLFO»). |
| 1.25.3 | Los cambios que quedaron pendientes en un dispositivo (por ejemplo, hechos sin señal) se envían a Google apenas hay internet, aunque esa persona no haya vuelto a entrar y aunque el dispositivo esté en la pantalla de usuarios o con otra persona. Quedan a nombre de quien los hizo. |
| 1.25.2 | Corrige «Hay cambios de otra persona que aún no llegan a Google» que no dejaba entrar: los cambios pendientes de una persona esperan en el dispositivo y se envían cuando esa persona entra; ya no bloquean la entrada de nadie. |
| 1.25.1 | PIN en el celular: al tocar el nombre queda solo esa persona, las casillas y el teclado, todo en una pantalla; los botones ya no hacen zoom al tocarlos seguido. |
| 1.25.0 | PIN de entrada fijo por persona (Jonathan 001, Fernando 002, Daniel 003, Norman 004): se pide al tocar el nombre en la pantalla de inicio; entra al escribir el tercer número; teclado de números en pantalla. Configuración muestra los PIN solo al administrador. |
| 1.24.0 | PDF: la nota de crédito guarda su PDF (al aplicarla desde Recibidas queda enlazado; a mano, se adjunta en el formulario) y se ve con «📄 Ver PDF». Canceladas tiene la columna «Documentos» (Factura · Pago · Nota de crédito). Se puede subir a mano el PDF que no vino con el XML (en Recibidas «📎 subir PDF», en el detalle de la factura «Adjuntar PDF de la factura») y adjuntar el PDF a un pago o NC ya registrado. Sin cambios en Apps Script. |
| 1.23.0 | Facturas: casillas para marcar varias facturas del mismo proveedor, sociedad y moneda y «Pagar seleccionadas» (saldo completo de cada una). Banco (.txt): una sola transferencia por el total, queda en «Por aplicar» como un solo envío. Manual: un comprobante, una fecha y un PDF para todas. Norman no ve las casillas. |
| 1.22.1 | Programar pagos y Facturas: el filtro de proveedor es tipo filtro de Excel: se abre, se escribe parte del nombre y muestra solo los que coinciden (Enter elige si queda uno). |
| 1.22.0 | Programar pagos y Facturas: ordenadas de la más vencida a la menos vencida; filtro de antigüedad (Por vencer · 1–30 · 31–60 · 61–90 · Más de 90, con cantidades), filtro por proveedor y «Ordenar» (más vencidas, proveedor A–Z, monto; en Facturas también «más recientes»). La etiqueta «vencida X d» toma color según la antigüedad. |
| 1.21.6 | Pagos manuales (Por aplicar → Manual y «Pagar ahora» → Manual): al lado del N° de comprobante hay que escribir la «Fecha del comprobante» (dd/mm/aaaa, no futura). Esa es la fecha del pago en Canceladas, estado de cuenta y reportes. |
| 1.21.5 | La factura que llegó por correo con su PDF muestra «📄 Ver factura (PDF)» en su detalle (Facturas, Canceladas, Por aplicar), también para Norman. Las que ya se pasaron antes (o estaban desde GTI) se enlazan solas al abrir «Recibidas». |
| 1.21.4 | Recibidas: buscador por proveedor, cédula o número de factura (filtra todas las pestañas). «Subir XML» avisa cuántas facturas quedaron sin PDF; al volver a subir el XML con su PDF, el PDF se agrega. |
| 1.21.3 | Recibidas: el proveedor se reconoce aunque el nombre venga en otro orden («NATALIA VARGAS ESPINOZA» = «VARGAS ESPINOZA NATALIA»). En «Proveedores nuevos» queda ya elegido el proveedor parecido (mismos apellidos). Lo elegido se recuerda por cédula. |
| 1.21.2 | «Subir XML», «Comparar con GTI», importar y adjuntar comprobantes: el archivo elegido ya no se pierde si la pantalla se actualiza mientras está abierta la ventana para elegirlo (antes a veces había que subirlo dos veces). |
| 1.21.1 | Recibidas: las facturas a nombre de empresas que no son del grupo (los proveedores usan el mismo correo) van a la pestaña «Otras empresas»; «Crédito» y la burbuja del menú solo cuentan las cuatro sociedades. |
| 1.21.0 | **Facturas recibidas por correo.** Pantalla «Recibidas»: las facturas de facturacion@bse.cr llegan solas (reenvío de Thunderbird a cxp.grupobse@gmail.com + lector en Apps Script cada hora), separadas en crédito / contado / notas de crédito, con PDF, sociedad y proveedor reconocidos por cédula, sin duplicados (clave de Hacienda) y con las rechazadas por Hacienda marcadas. «Es de crédito» para las de contado, «Pasar a cuentas por pagar» con creación de proveedores nuevos, archivo para el sistema contable igual al de GTI (uno por sociedad y moneda), notas de crédito aplicadas a su factura, «Subir XML» y «Comparar con GTI». Fecha de inicio 26/10/2026. **Requiere el archivo Recibidas.gs y dos líneas en Apps Script, y el lector en cxp.grupobse.** |
| 1.20.4 | **Corrige el cambio de usuario solo:** si se cambiaba de usuario mientras la aplicación sincronizaba, la respuesta del usuario anterior se mezclaba con el nuevo y dejaba trocadas las sesiones guardadas (se tocaba Norman y entraba Jonathan). Ahora cada respuesta solo vale para la sesión que la pidió, y las sesiones trocadas se descartan (al tocar el nombre se entra de nuevo, sin PIN). |
| 1.20.3 | Inicio: los cuatro usuarios en una sola fila (dos por fila en el celular), solo con el nombre. En computadora, el resumen de Facturas, Canceladas y Programar pagos también va en el recuadro con los saldos grandes en azul. |
| 1.20.2 | Cada pestaña o ventana recuerda su propio usuario (antes, al recargarse, tomaba el último usuario que entró en otra pestaña); los cambios pendientes se envían con el usuario que los hizo. Fechas de Reportes y Estado de cuenta: se escriben dd/mm/aaaa (las barras se ponen solas), se aplican al estar completas y válidas, con botón de calendario y «×» para borrar. |
| 1.20.1 | Unificación acordada de proveedores con código repetido, con un solo botón en Proveedores (solo Jonathan): Cámara de Productores de Caña → 1, El Colono → 89, Keylamax → 266, Fama de Alajuela → 8, Vedova & Obando → 190, Minorica → 268. Requiere el bloque de Apps Script 1.20. |
| 1.20.0 | Proveedores ordenados por código. Filtro «Código repetido» para el mismo proveedor con varios códigos (venían así del Excel): en su ficha, «Dejar todo en el código N» pasa sus facturas a ese código y oculta los demás, sin borrar nada. **Requiere el bloque de Apps Script 1.20.** |
| 1.19.5 | Programar pagos en el celular: al marcar una factura ya no se abre el teclado (queda marcada por el total; el teclado sale solo si se toca el monto para cambiarlo). En computadora el cursor sigue saltando al monto. |
| 1.19.4 | En el celular, el resumen de Facturas, Canceladas y Programar pagos va en un recuadro con los saldos más grandes y en azul. En computadora no cambia. |
| 1.19.3 | El aviso «Hay una versión nueva» sale una sola vez (en el celular salía repetido al volver a la aplicación). |
| 1.19.2 | Reportes en el celular: «Compartir PDF» grande y azul (abre el menú de compartir del teléfono: WhatsApp, correo…) y debajo, en una fila con íconos, PDF, Excel, Lista e Imprimir. En computadora no cambia. |
| 1.19.1 | Reportes y estado de cuenta: el bloque de cifras mide lo que la cifra más larga del reporte, así queda centrado bajo «Saldo» (en pantalla, celular y PDF); los totales comparten el borde derecho. |
| 1.19.0 | **Cuentas IBAN de proveedores.** «Agregar IBAN» en Por aplicar abre una ventana ahí mismo (la cuenta de la moneda del pago primero, alias y vista de la descripción); al guardar ya se puede generar el archivo. Al importar de GTI, los proveedores nuevos pueden traer su IBAN (opcional). Aviso en el Tablero y en Proveedores de los que tienen facturas por pagar sin la cuenta de esa moneda, filtro «Falta IBAN» con la marca «falta», y marca «sin IBAN» para Norman en Programar pagos. Indica «Banco de Costa Rica» en cuentas del BCR. |
| 1.18.3 | Al guardar una sociedad (o la cédula del empleado), los campos muestran lo guardado con su formato, aunque el valor no haya cambiado. |
| 1.18.2 | Lo que se escribe y aún no se guarda (por ejemplo en Configuración → Sociedades) ya no se borra cuando la aplicación sincroniza; cada campo se reconoce por su propio formulario (antes se confundían los de distintas sociedades). |
| 1.18.1 | **Archivo del BCR igual al de la plantilla de Excel** (comparado letra por letra con archivos reales de las cuatro sociedades): códigos 014/012 en colones y 024/022 en dólares; «Cédula jurídica» de la plantilla por sociedad (6847, 6133, 37251, 3101032890); cédula del empleado que sube el archivo; **consecutivo del archivo** por sociedad, compartido entre dispositivos, sugerido y editable antes de descargar, con botón «El banco rechazó el consecutivo: generar con otro». Bloque de Apps Script actualizado (permite guardar los datos del BCR). |
| 1.18.0 | **Banco o Manual.** En «Por aplicar» cada proveedor se paga por Banco (.txt) o Manual. Al descargar el .txt el pago queda «Enviado al banco · esperando comprobante» (quién y cuándo, visible en todos los dispositivos), con aviso si se intenta descargar de nuevo y botón «Volver a pendiente». El comprobante general del débito lo escribe Jonathan, Fernando o Daniel. «Pagar ahora» (antes «Autorizado por Norman») con Banco o Manual. Comprobantes en PDF o foto guardados en Google Drive (carpeta «CxP Comprobantes») y visibles desde cualquier dispositivo sin guardarse en él. En «Aplicados recientemente»: comprobante general (solo uso interno), N° de documento y comprobante individual por proveedor, y **Aviso de pago** en PDF para compartir por WhatsApp. **Requiere el bloque `apps-script/Adjuntos.gs` en Apps Script.** |
| 1.17.2 | Pestaña «Reportes» (antes «Cuentas por pagar»). «Limpiar filtros» del estado de cuenta también quita el proveedor. Totales con el signo de la moneda (₡ / $) en reportes y estado de cuenta: pantalla, Excel (formato de moneda) y PDF (¢ / $, porque la letra del PDF no trae ₡). |
| 1.17.1 | Estado de cuenta: cada abono, pago o nota de crédito debajo de su factura con «↳» y a qué factura se aplicó («Nota de crédito N° NC-56 · aplicada a la factura 2752»); línea entre facturas; columna «Monto» (antes «Cargos»); títulos centrados. En el Excel, columna «Factura» para filtrar. Reportes: títulos y cifras centrados bajo su columna (Días y Saldo incluidos) y alineados por los decimales, también en el PDF. |
| 1.17.0 | Reportes con dos pestañas: «Cuentas por pagar» y «Estado de cuenta». Estado de cuenta por proveedor (sociedad, moneda, con saldo o todas, fechas): cada factura con su monto y sus abonos, pagos y notas de crédito, saldo después de cada movimiento y totales; en pantalla, PDF (compartir/descargar), Excel e impresión. Cuentas por pagar: dos Excel a elegir, «Excel reporte» (agrupado) y «Excel lista» (una fila por factura con filtros). Nombres de archivo «Reporte CxP - PROVEEDOR - COLONES» y «Estado de cuenta - PROVEEDOR - COLONES». Al tocar un monto se selecciona completo de inmediato (antes, al escribir muy rápido, el número se pegaba al anterior). |
| 1.16.1 | Número de página («Página 1 de 3») al pie de cada hoja, en el PDF generado y al imprimir. |
| 1.16.0 | Reportes en PDF generados por la aplicación (jsPDF, sin fecha, título ni dirección del navegador): «Compartir PDF» en el celular (WhatsApp, correo…) y «Descargar PDF». Nombre del archivo con el proveedor, la sociedad, la moneda y la fecha («Reporte CxP - DON CORLEONE S.A. - Todas - Colones - 2026-10-30»), igual en el Excel. «Imprimir» sin encabezados del navegador. |
| 1.15.7 | Reportes: botón «Limpiar filtros» (sociedad, proveedor y fechas). Proveedor como filtro tipo Excel: lista desplegable con casilla para escribir y la lista se reduce al escribir. En el reporte por proveedor solo va el total de cada sociedad (sin repetir «Total Cliente»). |
| 1.15.6 | PDF: al imprimir siempre se usa el diseño de escritorio (la fecha de emisión pequeña a la derecha, también desde el celular). Reporte por proveedor: las sociedades siguen en la misma hoja, con el encabezado completo solo al inicio. Proveedor con buscador: se escribe parte del nombre y se elige de la lista. |
| 1.15.5 | Reporte: «Total Cliente · N facturas» junto al saldo de cada proveedor; total de la sociedad y general también junto al saldo; totales un poco más grandes. Igual en el Excel. |
| 1.15.4 | Reporte solo con Saldo (sin Monto), porque ya descuenta abonos y notas de crédito; también en PDF y Excel. Columna Moneda centrada. |
| 1.15.3 | Reportes: filtro por proveedor (en una sociedad o en todas); encabezados centrados, fechas en dos líneas y columnas más compactas para hoja carta; Excel con formato de miles y céntimos, días con signo y total de todas las sociedades. |
| 1.15.2 | Reporte bien alineado: todas las tablas de proveedores usan los mismos anchos de columna, y el total de la sociedad (y el general) va como fila alineada bajo Monto y Saldo. |
| 1.15.1 | Reportes: columna «Días» respecto a hoy, en rojo y negativo si está vencida y en verde y positivo si falta para vencer («Hoy» si vence hoy), con leyenda; también en el Excel como número. En el celular la tabla cabe sin deslizar (fecha corta; en pantallas muy angostas se oculta Monto y queda Saldo). |
| 1.15.0 | Menú «Reportes»: cuentas por pagar con saldo por sociedad (o todas) y por moneda, filtradas por fecha de vencimiento (desde–hasta y atajos), agrupadas por proveedor con subtotales; encabezado con la sociedad, «Reporte de Cuentas por Pagar», rango y fecha de emisión; imprimir o guardar PDF (una hoja por sociedad) y Excel. En «Registrar abono o nota de crédito» se ve en vivo cuánto saldo queda. Los montos se seleccionan completos al tocarlos y completan los céntimos al salir. |
| 1.14.0 | Notas de crédito como movimiento propio de la factura (no pasan por Lotes ni Programaciones); requiere agregar una línea en Apps Script (ver abajo). «Programar pagos» solo para Norman. Revisión: Norman pide revisar con el monto y la fecha; el pago queda retenido en «Por aplicar» hasta que Jonathan, Fernando o Daniel lo marquen «Revisado» (pasa al lote para pagar) o lo devuelvan a Norman con el motivo. |
| 1.13.3 | Puntos de miles mientras se escribe en todos los montos (Autorizado por Norman, Programar pagos, abono o nota de crédito en la factura, Nueva factura e intereses en Por aplicar); la coma es para céntimos y un punto tecleado se toma como coma. Corrección: «Registrar abono o nota de crédito» en la factura no se guardaba (el script rechazaba la operación); ahora se registra como un pago aplicado de esa factura, sin cambiar Apps Script, y el comprobante es obligatorio. |
| 1.13.2 | En «Autorizado por Norman», debajo del monto se ve en vivo si es pago total o abono y cuánto saldo queda. El campo de fecha ya no se sale del ancho en iPhone. |
| 1.13.1 | En el celular se ve la hora de sincronización («● Sincronizado 20:52») debajo del usuario. «GRUPO BSE» siempre en una línea; encabezado ajustado para teléfonos angostos. |
| 1.13.0 | Pago «Autorizado por Norman»: desde la ventana de la factura se paga o abona de inmediato lo que Norman indica de palabra, con `.txt` solo para ese pago (o transferencia manual) y comprobante. Por dentro es un pago programado y aplicado a la vez, con nota «Autorizado por Norman». El Tablero muestra los de los últimos 30 días y los movimientos llevan la etiqueta. Si la factura ya estaba programada, avisa y manda a «Por aplicar». |
| 1.12.2 | Escritura más ágil en el celular: al buscar solo se actualiza la lista y el campo de búsqueda no se vuelve a dibujar (el teclado no se reinicia); búsqueda sin autocorrección; la tecla «Buscar» muestra los resultados y cierra el teclado. |
| 1.12.1 | «Grupo BSE» en grande en el encabezado, con «Cuentas por Pagar» debajo. |
| 1.12.0 | Importación del reporte de GTI (CSV sin encabezado con punto y coma, o el Excel tal como se descarga): número de factura tomado del consecutivo, sociedad por cédula, proveedor por cédula o nombre con confirmación, notas de crédito fuera, y doble control de repetidas. La cédula queda en las observaciones para reconocer al proveedor la próxima vez. |
| 1.11.0 | Logo de Santa Eduviges en el encabezado, en la pantalla de usuarios y como ícono de la aplicación (iPhone, Android y pestaña del navegador). |
| 1.10.0 | Tablero con colores por sociedad y por tramo, con barras; tocar una sociedad abre sus facturas. Encabezado del celular ordenado (menú en cuadrícula, usuario con color). Importar facturas desde CSV o Excel en Facturas, con reconocimiento de columnas, vista previa, detección de repetidas y creación de proveedores nuevos. |
| 1.9.0 | Diseño para celular (iPhone y Android): las tablas se ven como tarjetas, sin deslizar de lado; encabezado compacto con zona segura; campos sin zoom en iPhone; ícono para instalar en la pantalla de inicio. |
| 1.8.1 | Versión de prueba del aviso de actualización (sin cambios visibles). |
| 1.8.0 | Aviso «Hay una versión nueva · Actualizar» (lee `version.json`). Norman pide revisión desde Programar pagos; Jonathan, Fernando y Daniel la ven y la marcan como revisada en Por aplicar. Menú «Canceladas» con búsqueda. Se quita la casilla «En revisión» de la ventana de la factura. |
| 1.7.0 | Sin PIN: se entra tocando el nombre (la contraseña del servicio protege cada dispositivo). Tocar el nombre arriba vuelve a la pantalla de usuarios. Fernando con rol *aplica*. Funciona con el script 1.4: en la pestaña Usuarios, la columna *contrasenaTemporal* de cada persona debe decir `acceso` la primera vez. |
| 1.6.1 | Funciona con el script de Google ya publicado (1.4), sin cambiarlo: PIN de 4 números, modo de pruebas en la aplicación (`MODO_PRUEBAS` en `js/config.js`: tras la primera vez se entra tocando el nombre) y botón «Cambiar de usuario». |
| 1.6.0 | PIN de 4 números con bloqueo tras 5 intentos; modo de pruebas sin PIN (`MODO_PRUEBAS` en Apps Script); la aplicación abre en el Tablero; pantalla de carga en lugar de "cargar Excel"; administración de usuarios desde Configuración; usuario Fernando (administrador). |
| 1.5.1 | Dirección del servicio incluida en la aplicación: en un dispositivo nuevo solo se pide la contraseña del servicio. |
| 1.5.0 | Pantalla de inicio con las tarjetas de los usuarios. La conexión con Google se ve en Configuración, protegida con la contraseña del servicio; en la entrada solo se pide la primera vez en cada dispositivo. |
| 1.4.0 | Contraseña del servicio escrita en el código de Apps Script. La dirección del servicio sale de la pantalla de entrada y se configura una vez por computadora. Número de versión visible. |
| 1.3.0 | Hoja de Google lista para subir con todos los datos (`tools/crear-hoja.mjs`). |
| 1.2.0 | Usuario y contraseña propios para cada persona; contraseñas cifradas; sesiones. |
| 1.1.0 | Google Sheets como base de datos, sincronización y trabajo sin internet. |
| 1.0.0 | Primera versión: programar pagos, aplicar y archivo para el banco. |

> Al publicar una versión, `VERSION` en `js/config.js` y `version.json` deben decir lo mismo: así las computadoras con la versión anterior ven el aviso para actualizar.

## Cambio en Apps Script para la versión 1.14

Para guardar las notas de crédito como movimiento propio, en el script de Google busque la línea

    movimiento: function (d, op, ctx, marcar) {

y agregue justo debajo:

    op = Object.assign({}, op, { tipo: op.tipoMov || op.tipo }); // tipo del movimiento: abono, pago o nc (1.14)

Guarde e implemente una versión nueva (**Implementar → Gestionar implementaciones → lápiz → Versión: Nueva versión**). La URL no cambia.

## Flujo de trabajo

1. **Norman** entra a *Programar pagos*. Marca las facturas, escribe cuánto pagar de cada una y elige la fecha. Si el monto es menor que el saldo, queda como abono.
2. **Jonathan o Daniel** entran a *Por aplicar* y descargan el `.txt` para el banco, uno por sociedad, moneda y fecha.
3. Después de subir el archivo al banco, escriben el número de comprobante y aplican el pago.

Si dos personas aplican el mismo pago, por ejemplo una de ellas sin internet, la hoja acepta solo el primero y al segundo le avisa. La pestaña **Bitacora** registra quién hizo cada cambio y cuándo.

## Instalación (una sola vez)

### 1. Crear la hoja con los datos y el script

La hoja se crea a partir del archivo **CXP Grupo BSE.xlsx**, que ya trae todas las pestañas llenas con las facturas, movimientos, proveedores, sociedades, configuración y usuarios con contraseña temporal. Se genera con `node tools/crear-hoja.mjs <excel> <salida.xlsx>`.

1. Entre a <https://drive.google.com>, elija **Nuevo → Subir archivo** y seleccione **CXP Grupo BSE.xlsx**.
2. Haga doble clic en el archivo subido. Arriba, entre a **Archivo → Guardar como hoja de cálculo de Google**. Se crea la versión de Google Sheets; trabaje siempre en esa versión, la que tiene el ícono verde.
3. En esa hoja, entre a **Extensiones → Apps Script**.
4. En el archivo `Código.gs`, borre todo y pegue el contenido de `apps-script/Codigo.gs`.
5. Haga clic en **+** junto a "Archivos", elija **Secuencia de comandos** y llámela `Logica`. Pegue ahí el contenido de `apps-script/Logica.gs`.
6. Guarde con el ícono del disquete.
7. Arriba, elija la función **configurarInicio** y haga clic en **Ejecutar**. No borra nada: solo revisa que estén todas las pestañas.
8. Google pide permisos. Haga clic en *Revisar permisos* y elija su cuenta. Si aparece "Google no verificó esta app", entre a *Configuración avanzada → Ir a … (no seguro)* y después a *Permitir*.
9. La **contraseña del servicio** se escribe en el propio código, en la línea `var CLAVE_SERVICIO = '...'` al inicio de `Codigo.gs`. Es una sola para todas las computadoras y se pide junto con el enlace `/exec` al conectar cada una. (En GitHub el código solo tiene el texto de ejemplo; la contraseña real vive únicamente en su Apps Script).
10. En la pestaña **Usuarios** está el usuario (`jonathan`, `norman`, `daniel`) y la **contraseña temporal** de cada persona. Entréguesela a cada uno en privado. La primera vez que entren, la aplicación les pide crear su propia contraseña.

> Si se empieza con una hoja vacía en lugar del archivo, `configurarInicio` crea las pestañas y los usuarios, y Jonathan carga el Excel desde la aplicación.

### 2. Publicar el servicio

1. En Apps Script, entre a **Implementar → Nueva implementación**.
2. En el engranaje de "Seleccionar tipo", elija **Aplicación web**.
3. En *Ejecutar como*, elija **Yo**. En *Quién tiene acceso*, elija **Cualquier usuario**. Esta opción solo permite llamar al servicio: para leer o escribir datos hay que iniciar sesión con usuario y contraseña.
4. Haga clic en **Implementar** y copie la **URL de la aplicación web**. Termina en `/exec`.

> Para cambiar la contraseña del servicio: edite `CLAVE_SERVICIO` en el código, guarde e implemente una nueva versión. Después hay que volver a conectar cada computadora.

> Si más adelante cambia el script, entre a **Implementar → Gestionar implementaciones → editar (lápiz) → Versión: Nueva versión**. Así se conserva la misma URL.

### 3. Primer ingreso

1. Abra la aplicación: <https://jcerros1492.github.io/cxp-grupo-bse/>.
2. La primera vez en cada computadora aparece **Configurar esta computadora**: pegue la URL del servicio y la contraseña del servicio. Quedan guardadas solo en esa computadora (no en GitHub). Sin la contraseña del servicio, el enlace no sirve para nada.
3. Entre con su usuario y la contraseña temporal. La aplicación le pide crear su contraseña.
4. Revise en *Configuración* el código de cliente del banco y el IBAN de cada sociedad. En *Proveedores*, complete el IBAN de los proveedores que falten.

## La hoja de Google

| Pestaña | Contenido |
|---|---|
| Facturas | Una fila por factura, con monto, pagado, saldo y estado actualizados |
| Movimientos | Pagos, abonos, notas de crédito e intereses de cada factura |
| Programaciones | Lo que Norman marcó para pagar y en qué quedó: programado, aplicado o devuelto |
| Proveedores / Sociedades | Catálogos con cuentas IBAN |
| Lotes | Cada pago aplicado al banco, con su comprobante |
| Bitacora | Quién hizo cada cambio y cuándo, incluidos los rechazados |
| Usuarios | Usuario, nombre, rol (`admin`, `aplica` o `aprueba`) y activo. La contraseña se guarda cifrada (columnas *hash* y *sal*); nunca se ve la real. |
| Sesiones | Computadoras con sesión abierta. Borrar una fila cierra esa sesión. |

**Administrar usuarios:** desde la aplicación, en *Configuración → Usuarios* (administradores): crear usuarios, generar un PIN temporal nuevo y activar o desactivar. También se puede desde la hoja:

- **Agregar a alguien:** escriba una fila nueva en *Usuarios* con usuario, nombre, rol, `TRUE` y una contraseña temporal en *contrasenaTemporal*.
- **Si alguien olvida su contraseña:** escriba una contraseña temporal nueva en su fila. Al entrar con ella, la aplicación le pide crear otra.
- **Quitar el acceso:** ponga `FALSE` en *activo*. Sus sesiones dejan de funcionar en la siguiente sincronización.

**No edite a mano** las pestañas de datos: los cambios deben hacerse desde la aplicación para que se validen. Leerlas, filtrarlas o copiarlas sí se puede.

## Archivo para el banco

Cada línea mide 214 caracteres y termina en CRLF. El formato reproduce byte por byte el archivo real.

| Línea | Posiciones | Contenido |
|---|---|---|
| Encabezado | 1–15 | «Cédula jurídica» de la plantilla del BCR, con ceros a la izquierda |
| | 16–18 | Consecutivo del archivo (no se puede repetir) |
| | 19–26 | Fecha en formato DDMMAAAA |
| | 27–38 | Cédula del empleado que sube el archivo |
| | 51–56 | `000000` |
| Detalle | 4–25 | IBAN |
| | 26–28 | Colones: `014` débito / `012` crédito · Dólares: `024` / `022` |
| | 33–52 | Monto en centavos |
| | 65–84 | «Cédula jurídica» de la plantilla (solo en el débito) |
| | 85+ | Descripción |

## Desarrollo

| Archivo | Contenido |
|---|---|
| `js/logica.js` | Reglas de negocio. **Se copia tal cual a `apps-script/Logica.gs`**; hay una prueba que verifica que sean iguales. |
| `apps-script/Codigo.gs` | Servicio en Google: valida con bloqueo, guarda en la hoja y devuelve los cambios. |
| `js/sync.js` | Copia local (IndexedDB), cola de cambios sin internet y sincronización. |
| `js/store.js`, `js/app.js` | Consultas y pantallas. |
| `js/importer.js` | Lectura del Excel. |
| `js/banco.js` | Archivo `.txt` del banco. |
| `sw.js` | Guarda la aplicación para que abra sin internet. |

- **Pruebas:** `node --test`.
- **Probar sin Google:** `node tests/hoja-simulada.mjs` levanta una hoja simulada en `http://localhost:8766` que ejecuta el mismo `Codigo.gs`. Los usuarios y contraseñas temporales se consultan en `/claves`.
- **No suba** Excel, `.txt` del banco ni respaldos al repositorio, porque contienen datos reales.
