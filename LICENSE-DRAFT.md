# BORRADOR NO VINCULANTE — Licencia de uso / EULA comercial de BookingCore

> **AVISO (ES):** Este archivo es un **borrador no vinculante** de la licencia propia/EULA comercial de BookingCore, preparado para revisión de Daljomar y validación jurídica profesional externa. **No constituye una licencia efectiva, no concede derechos de uso o explotación y no constituye asesoramiento jurídico.** No debe publicarse ni invocarse contractualmente hasta su revisión legal y aprobación expresa de Daljomar. BookingCore no es software open source y no se publica bajo MIT salvo decisión expresa del titular.
>
> **NOTICE (EN):** This file is a **non-binding draft** of BookingCore's proprietary license/commercial EULA, prepared for Daljomar's review and external professional legal validation. **It does not constitute an effective license, grants no rights to use or exploit the software, and is not legal advice.** It must not be published or relied upon contractually until legally reviewed and expressly approved by Daljomar. BookingCore is not open-source software and is not released under MIT unless the rights holder expressly decides otherwise.

- **Documento:** `LICENSE-DRAFT.md`
- **Versión del borrador:** 0.1-draft
- **Fecha:** 27 de diciembre de 2026
- **Estado:** borrador para revisión de Daljomar y validación jurídica externa
- **Relación con `LICENSE`/EULA definitivos:** pendiente de creación y aprobación (`BC-LIC-01`). Este borrador no sustituye al `LICENSE` definitivo ni a `THIRD_PARTY_NOTICES.md` (generado como borrador; pendiente de completar textos/avisos y revisión legal/DJ).
- **Idioma:** la versión en español es la versión principal y la versión en inglés es su traducción. La versión que prevalezca en caso de discrepancia (español o la que determine el contrato firmado) queda a decisión de Daljomar y del asesoramiento jurídico.

---

## Advertencia para el lector y para el revisor jurídico

El presente texto es una **propuesta de estructura y contenido** basada en las decisiones comerciales y técnicas aprobadas en `docs/scope-1.0.md`, `docs/adr/ADR-003-plantillas-configuracion-i18n-portabilidad.md`, `docs/adr/ADR-004-infraestructura-outbox-instalacion-recuperacion.md` y `TODO.md` (`BC-LIC-01`). Los valores entre corchetes son marcadores que deben completarse o decidirse antes de emitir la versión definitiva:

- `[TITULAR/LICENCIANTE]`, `[NIF]`, `[DOMICILIO]`, `[PAÍS]`, `[CORREO DE CONTACTO]`
- `[JURISDICCIÓN]`, `[LEY APLICABLE]`, `[TRIBUNALES]`
- `[IMPORTE/LÍMITE DE RESPONSABILIDAD]`, `[PLAZO DE PREAVISO]`, `[PLAZO DE CONSERVACIÓN]`
- `[VERSIÓN DE BOOKINGCORE]`, `[DOMINIO/SEDE/INSTALACIÓN]`, `[RÉGIMEN DE CONSUMO]`
- Decisión sobre prevalencia lingüística (ES/EN), régimen fiscal aplicable y tratamiento de la futura edición licenciada a terceros.

**No debe interpretarse este borrador como certificación de cumplimiento ni como opinión jurídica.** Las cuestiones señaladas en el apartado «Decisiones que debe validar el abogado» requieren revisión profesional.

---

# Versión en español (versión principal propuesta)

## Acuerdo de licencia de uso y condiciones comerciales de BookingCore (BORRADOR)

### 1. Partes

El presente acuerdo de licencia de uso (en adelante, el **«Acuerdo»** o **«EULA»**) se celebra, en su caso, entre:

- **Licenciante:** `[TITULAR/LICENCIANTE]`, con NIF `[NIF]` y domicilio en `[DOMICILIO]` (`[PAÍS]`), correo de contacto `[CORREO DE CONTACTO]` (en adelante, el **«Licenciante»** o **«BookingCore»**).
- **Licenciatario:** la persona física o jurídica que contrata la instalación, personalización y/o mantenimiento y que se identifica en el contrato o pedido correspondiente (en adelante, el **«Licenciatario»** o el **«Negocio»**).

La identificación concreta del Licenciatario, la instalación, el dominio, la sede, el alcance de personalización, el precio y las condiciones particulares se recogen en el contrato, presupuesto aceptado o pedido firmado entre las partes (en adelante, el **«Contrato»**). En caso de contradicción entre el Contrato y este Acuerdo, prevalecerá lo pactado expresamente en el Contrato.

### 2. Objeto y naturaleza del software

2.1. El Licenciante es titular o tiene derechos suficientes sobre el software BookingCore, consistente en un motor de reservas, contratación de servicios, ocupación de recursos y gestión de capacidad, con plantillas sectoriales, panel de administración, infraestructura de instalación y documentación asociada, en la versión y alcance que se determinen en el Contrato (en adelante, el **«Software»**).

2.2. BookingCore es **software propietario de código cerrado**. No se distribuye bajo licencia open source ni bajo MIT, salvo decisión expresa y por escrito del Licenciante. Este Acuerdo no concede al Licenciatario derecho alguno sobre el código fuente salvo el derecho limitado de uso del Software instalado y, en su caso, la personalización contratada.

2.3. El Software puede incorporar componentes, librerías, fuentes, plantillas y otros recursos de terceros (por ejemplo, Dashild y CalendarKit bajo licencia MIT, dependencias bajo MIT/ISC/Apache-2.0 y fuentes bajo OFL), sometidos a sus propias licencias y avisos. Dichos componentes se rigen por sus licencias respectivas y se conservarán en el inventario y en el archivo `THIRD_PARTY_NOTICES.md` (generado como borrador; pendiente de completar textos/avisos y revisión legal/DJ).

2.4. El Software es una herramienta técnica de gestión. El Licenciatario es el único responsable de su uso, de la configuración de su negocio, de la información que introduce y de la relación contractual y legal con sus propios clientes.

### 3. Concesión de licencia

3.1. El Licenciante concede al Licenciatario, condicionada al pago del precio pactado y al cumplimiento de este Acuerdo, una licencia:

- **no exclusiva**, **no transferible** y **no sublicenciable**, salvo autorización escrita del Licenciante;
- limitada al **uso interno** del Negocio titular de la instalación;
- para **una instalación**, **un dominio** y la **sede o sedes** expresamente autorizadas en el Contrato. La ausencia de multitenancy/multisede en la versión 1.0 no autoriza su despliegue para terceros;
- limitada al territorio y plazo que, en su caso, se indiquen en el Contrato.

3.2. La licencia comprende el derecho a instalar, ejecutar y utilizar el Software para la actividad del Negocio, así como a disfrutar de la personalización y de las plantillas incluidas en el Contrato.

3.3. La licencia **no incluye** ni autoriza:

- la redistribución, reventa, alquiler, préstamo, cesión o sublicencia del Software, total o parcial;
- la puesta a disposición de terceros como servicio gestionado, SaaS, agencia o producto derivado, salvo pacto expreso;
- la creación de obras derivadas o la utilización del Software para desarrollar un producto sustancialmente similar destinado a terceros;
- el uso por parte de filiales, franquiciados, sociedades del grupo o terceros no identificados en el Contrato sin autorización escrita.

3.4. **Futura edición licenciada a terceros e instalaciones gestionadas.** Las partes reconocen que el modelo comercial inicial del Licenciante contempla instalaciones gestionadas y una futura edición licenciada para terceros. Cualquier licencia a terceros, distribuidor, integrador o reseller requerirá contrato específico por escrito. Este Acuerdo no otorga al Licenciatario derechos de distribución ni de reventa.

### 4. Restricciones

Sin perjuicio de las limitaciones legalmente imperativas, el Licenciatario no podrá:

4.1. Copiar, modificar, traducir, descompilar, realizar ingeniería inversa, desensamblar o intentar obtener el código fuente del Software, salvo en la medida en que esté expresamente permitido por la ley aplicable o autorizado por escrito por el Licenciante.

4.2. Eludir, desactivar o alterar límites técnicos, controles de acceso, medidas de seguridad, avisos de propiedad intelectual, marcas, avisos de terceros o mecanismos análogos del Software.

4.3. Eliminar o modificar avisos de autoría, copyright, marcas o licencias de terceros incluidos en el Software, salvo que la ley lo permita y se conserve la trazabilidad exigida.

4.4. Utilizar el Software para actividades ilícitas, fraudulentas, lesivas de derechos de terceros o contrarias a la normativa de protección de datos, propiedad intelectual, consumo o publicidad.

4.5. Introducir malware, realizar pruebas de penetración no autorizadas, intentar acceder a datos de otros negocios o comprometer la seguridad de la instalación.

4.6. Realizar desarrollos fuera de alcance, integraciones o extensiones que alteren el núcleo sin autorización escrita, sin perjuicio de las extensiones declarativas o configuraciones expresamente previstas por el Software.

El Licenciante podrá adoptar las medidas razonables para verificar el cumplimiento de estas restricciones, respetando la normativa aplicable y la confidencialidad de la información del Licenciatario.

### 5. Modelo comercial, precio y ausencia de bloqueo técnico

5.1. **Cobro único por instalación y personalización.** El modelo comercial de BookingCore 1.0 es el pago único por la instalación y personalización acordadas, más, en su caso, un **mantenimiento opcional**. No existe una renovación anual obligatoria ni una licencia de pago recurrente forzosa, salvo que las partes pacten otra cosa en el Contrato.

5.2. **Hosting, dominio y servicios de terceros.** El alojamiento (por ejemplo, Netlify o VPS/Docker), el dominio, el correo transaccional, la base de datos gestionada y demás servicios de terceros son conceptos independientes y corren a cargo del Licenciatario, salvo pacto expreso en el Contrato.

5.3. **Sin servidor central de activación ni DRM en 1.0.** El Software 1.0 no incorpora servidor central de activación de licencias ni DRM. La expiración o terminación de la licencia, del mantenimiento o del Contrato **no bloqueará técnicamente** la instalación, el acceso del Negocio a sus datos ni la exportación de los datos del Negocio, sin perjuicio de las obligaciones contractuales de cese de uso que correspondan.

5.4. **Impuestos y facturación.** Los precios se entenderán sin perjuicio de los impuestos aplicables (IVA u otros), que se repercutirán conforme a la normativa vigente y a lo indicado en el Contrato. El régimen fiscal y la facturación deberán validarse antes de comercializar.

5.5. **Falta de pago.** El impago de importes debidos podrá dar lugar a la suspensión de los servicios de mantenimiento o soporte y, en su caso, a la resolución del Contrato conforme a la cláusula 13, sin que ello implique un bloqueo técnico de la instalación ni de la exportación de datos de conformidad con el apartado 5.3.

### 6. Mantenimiento y soporte

6.1. El mantenimiento es **opcional** y se presta únicamente mientras esté vigente el contrato de mantenimiento o el periodo contratado. Su alcance, canales, horarios y niveles de servicio, en su caso, se detallan en el Contrato o en el anexo de soporte.

6.2. Mientras el mantenimiento esté vigente, el Licenciante prestará, en el alcance acordado:

- acceso a actualizaciones, parches y mejoras de la versión del Software que correspondan;
- correcciones de seguridad razonables y actualizaciones compatibles;
- soporte técnico por los canales y plazos pactados;
- asistencia para la aplicación de actualizaciones o migraciones, en la medida pactada.

6.3. **Al no renovar o finalizar el mantenimiento**, la instalación seguirá funcionando y el Licenciatario conservará el acceso y la exportación de sus datos. Cesan las actualizaciones, parches, nuevas versiones y el soporte incluidos en el mantenimiento. El Licenciatario podrá contratar de nuevo mantenimiento o una intervención puntual, sujeta a disponibilidad y presupuesto.

6.4. No están incluidos en el mantenimiento, salvo pacto expreso: hosting, dominio, correo, base de datos gestionada, desarrollos funcionales nuevos, personalizaciones adicionales, integraciones con terceros, soporte a usuarios finales del Negocio, recuperación de datos no respaldados por el Licenciatario, ni causas imputables a terceros o al mal uso.

6.5. El Licenciante no está obligado a mantener compatibilidad con versiones antiguas o entornos no soportados. Las actualizaciones podrán requerir cambios de configuración o migraciones conforme a la documentación técnica.

### 7. Actualizaciones, versiones y propiedad intelectual

7.1. Las actualizaciones, nuevas versiones, plantillas, documentación y mejoras que el Licenciante desarrolle o entregue son propiedad del Licenciante (sin perjuicio de los componentes de terceros) y se licencian bajo los términos de este Acuerdo o del contrato aplicable. La entrega de una actualización no amplía el alcance de la licencia más allá de lo pactado.

7.2. Las personalizaciones contratadas podrán incorporar código o configuraciones propias del Licenciante o del Licenciatario según se determine en el Contrato. Salvo pacto expreso, la titularidad de las configuraciones y datos del Negocio corresponde al Licenciatario, y la del Software, plantillas base, documentación y desarrollos genéricos del Licenciante corresponde al Licenciante.

7.3. El Licenciatario no adquiere derecho de propiedad sobre el Software. Todos los derechos no concedidos expresamente quedan reservados al Licenciante y a sus licenciantes.

### 8. Datos del Negocio, privacidad y seguridad

8.1. **Titularidad de los datos.** Los datos del negocio y de sus clientes, incluidos los datos personales introducidos o generados por el uso del Software, son propiedad del Negocio titular de la instalación y/o de los interesados conforme a la normativa aplicable. BookingCore/Licenciante no adquiere titularidad alguna sobre ellos por el uso del Software ni por la prestación de mantenimiento.

8.2. **Roles de protección de datos.** El Negocio es el responsable del tratamiento de los datos personales de sus clientes y usuarios. Cuando el Licenciante acceda a datos personales para prestar soporte, mantenimiento o alojamiento gestionado, lo hará como encargado del tratamiento u otra figura aplicable, conforme a un contrato de encargo de tratamiento (DPA) que formalizará con el Licenciatario cuando corresponda. El Software puede incorporar funcionalidades de privacidad (exportación, rectificación, supresión/anonimización, consentimientos, retención, auditoría y registro), pero su configuración y cumplimiento efectivo corresponden al Negocio.

8.3. **Cumplimiento normativo.** El Licenciatario se obliga a cumplir la normativa aplicable, en particular el Reglamento (UE) 2016/679 (RGPD), la Ley Orgánica 3/2018 (LOPDGDD) y la normativa de privacidad y comercio electrónico que resulte aplicable, así como a informar a sus clientes y obtener los consentimientos o bases jurídicas necesarios.

8.4. **Confidencialidad.** Las partes mantendrán la confidencialidad de la información no pública a la que accedan, incluidos datos personales, credenciales, configuraciones y secretos, durante la vigencia del Acuerdo y tras su finalización, conforme a la normativa aplicable.

8.5. **Seguridad razonable.** El Licenciante aplicará medidas técnicas y organizativas razonables para proteger el Software y, cuando proceda, los datos a los que acceda. El Licenciatario es responsable de la seguridad de su instalación, credenciales, roles y permisos, copias de seguridad, proveedores de hosting y de la correcta configuración del Software.

8.6. **Exportación y portabilidad.** El Software ofrece funcionalidades de exportación de los datos del Negocio (incluido el paquete portable cuando esté disponible en la versión entregada). El Licenciante no bloqueará técnica ni contractualmente el acceso y la exportación de los datos del Negocio por expiración o finalización de la licencia o del mantenimiento, conforme al apartado 5.3.

8.7. **Copias de seguridad, retención y proveedores.** La política de copias de seguridad, retención, restauración y ubicación de los datos, así como la relación con los proveedores de hosting, base de datos, correo y otros subencargados, corresponden al Licenciatario o al proveedor de hosting gestionado que se contrate, en los términos del contrato y del DPA aplicable. El Licenciante solo responde de las obligaciones que asuma expresamente por escrito.

8.8. **Brechas y solicitudes.** El Licenciatario atenderá las solicitudes de derechos de los interesados y las obligaciones de notificación que le correspondan como responsable. El Licenciante colaborará razonablemente cuando la ley lo exija y en los términos del DPA aplicable.

### 9. Garantías y exclusión de garantías

9.1. El Licenciante garantiza que, a su leal saber y entender, dispone de los derechos necesarios para licenciar el Software y que la entrega del Software no infringe derechos de terceros, sin perjuicio de las licencias de los componentes de terceros y de la validación jurídica pendiente de assets e inventario.

9.2. Salvo pacto expreso o normas imperativas, el Software se suministra **«tal cual»** y según disponibilidad. El Licenciante no garantiza que el Software esté libre de errores, que funcione de forma ininterrumpida o que satisfaga expectativas no recogidas en la documentación o en el Contrato. Esta cláusula no excluye garantías que no puedan excluirse legalmente, en particular frente a consumidores.

9.3. El Licenciante no garantiza la exactitud de los datos introducidos por el Licenciatario, la disponibilidad de servicios de terceros (hosting, base de datos, correo, pasarelas o integraciones), ni la ausencia de vulnerabilidades en entornos no gestionados o mal configurados. Las obligaciones de actualización y seguridad se limitan al alcance del mantenimiento vigente.

### 10. Limitación de responsabilidad

10.1. En la máxima medida permitida por la ley, el Licenciante no responderá de daños indirectos, lucro cesante, pérdida de negocio, pérdida de clientela, pérdida de datos no imputable a incumplimiento doloso o negligencia grave del Licenciante, ni de daños derivados de servicios de terceros, configuraciones del Licenciatario o uso indebido del Software.

10.2. Salvo dolo, negligencia grave, lesiones personales o incumplimiento de normas imperativas, la responsabilidad total del Licenciante por cualquier reclamación derivada del Acuerdo se limitará a `[IMPORTE/LÍMITE DE RESPONSABILIDAD]` (por ejemplo, los importes efectivamente abonados por la licencia o mantenimiento en los últimos doce meses, o el importe que determine el Contrato).

10.3. Nada en este Acuerdo limitará derechos que la ley reconozca de forma imperativa al Licenciatario, en particular cuando tenga la condición de consumidor o cuando se trate de daños causados por dolo o negligencia grave, o de responsabilidad por incumplimiento de protección de datos cuando así lo imponga la norma.

10.4. El Licenciatario responderá de los daños causados al Licenciante o a terceros por el uso del Software contrario a este Acuerdo, a la ley o al Contrato, y mantendrá indemne al Licenciante frente a reclamaciones derivadas de los datos que introduzca, de sus relaciones con sus clientes o de su incumplimiento normativo.

### 11. Indemnidad por propiedad intelectual

11.1. El Licenciante defenderá o, a su elección, resolverá las reclamaciones de terceros que aleguen que el Software, en la versión entregada y usada conforme al Acuerdo, infringe derechos de propiedad intelectual, siempre que el Licenciatario le notifique sin demora, le permita controlar la defensa y colabore razonablemente.

11.2. Esta indemnidad no se aplica a reclamaciones derivadas de modificaciones no autorizadas, combinaciones con productos ajenos, uso fuera del alcance del Acuerdo, componentes de terceros sujetos a sus licencias, o contenidos, marcas, imágenes, fuentes o assets aportados por el Licenciatario o no validados en el inventario de terceros.

11.3. Si el Software infringiera, el Licenciante podrá modificar, sustituir o, si no fuera posible, resolver la licencia con reembolso del importe no consumido que corresponda, sin perjuicio de los límites de responsabilidad aplicables.

### 12. Confidencialidad y fuerza mayor

12.1. Las partes tratarán como confidencial la información técnica, comercial, económica y personal no pública a la que accedan con motivo del Acuerdo, y solo la utilizarán para su ejecución. La obligación no se aplica a información pública, conocida legítimamente o exigida por ley o autoridad competente.

12.2. Ninguna parte será responsable por retrasos o incumplimientos debidos a fuerza mayor o causas fuera de su control razonable, incluidos desastres naturales, guerras, huelgas, cortes de internet o energía, fallos generalizados de proveedores de nube, cambios normativos o actos de autoridad, siempre que la parte afectada informe y adopte medidas razonables de mitigación.

### 13. Plazo y resolución

13.1. El Acuerdo entra en vigor en la fecha indicada en el Contrato y tiene la duración allí pactada o, en su defecto, indefinida mientras se mantenga la licencia.

13.2. Cualquiera de las partes podrá resolver el Contrato por incumplimiento material no subsanado en el plazo de `[PLAZO DE PREAVISO]` desde la notificación por escrito, o por las causas previstas en la ley o en el Contrato. El Licenciante podrá resolver por impago o por uso no autorizado.

13.3. **Efectos de la resolución.** A la finalización o resolución:

- el Licenciatario cesará el uso del Software en los términos del Contrato y dejará de estar autorizado a recibir actualizaciones y soporte;
- el Licenciatario conservará el acceso y la posibilidad de exportar sus datos conforme a la cláusula 8.6 y al DPA aplicable;
- el Licenciante podrá conservar datos personales únicamente durante los plazos exigidos por ley o durante el plazo pactado para la devolución/supresión, conforme al DPA y a la normativa de protección de datos;
- las cláusulas de confidencialidad, propiedad intelectual, limitación de responsabilidad, indemnidad, ley aplicable y las que por su naturaleza deban sobrevivir continuarán vigentes.

### 14. Ley aplicable y jurisdicción

14.1. Este Acuerdo se rige por la legislación de `[LEY APLICABLE]`, sin perjuicio de las normas imperativas de protección de los consumidores que resulten aplicables.

14.2. Las partes se someten a los juzgados y tribunales de `[JURISDICCIÓN]`/`[TRIBUNALES]`, salvo que la normativa de consumo o la ley aplicable establezca otro fuero imperativo.

14.3. Antes de acudir a los tribunales, las partes intentarán resolver de buena fe la controversia. Se recomienda valorar una cláusula de mediación o arbitraje solo si se considera adecuada para el perfil de clientes y la jurisdicción elegida.

### 15. Miscelánea

15.1. **Cesión.** El Licenciatario no podrá ceder ni transmitir el Acuerdo ni la licencia sin consentimiento previo por escrito del Licenciante. El Licenciante podrá cederlo a una entidad del grupo o en caso de transmisión de negocio, notificándolo al Licenciatario.

15.2. **Notificaciones.** Las notificaciones se remitirán a las direcciones de contacto indicadas en el Contrato y se entenderán recibidas conforme a los medios pactados. `[CORREO DE CONTACTO]`.

15.3. **Acuerdo íntegro.** Este Acuerdo, junto con el Contrato, el DPA (si procede), la política de privacidad y los avisos de terceros aplicables, constituye el acuerdo íntegro entre las partes en relación con el Software y sustituye comunicaciones anteriores sobre su objeto.

15.4. **Divisibilidad y no renuncia.** Si una cláusula resultara inválida o inexigible, se interpretará o sustituirá en la medida necesaria, sin afectar al resto. La falta de ejercicio de un derecho no constituye renuncia.

15.5. **Orden de prevalencia.** Contrato firmado > este Acuerdo/EULA > documentación técnica > política de privacidad, en lo que no resulte de normas imperativas. `[DECISIÓN SOBRE PREVALENCIA Y ORDEN]`.

15.6. **Idioma.** Este Acuerdo se firma en español e inglés; la versión en `[IDIOMA PREVALENTE — español o el que determine el Contrato]` prevalecerá en caso de discrepancia, salvo que el Contrato o la ley dispongan otra cosa.

15.7. **Contacto.** `[TITULAR/LICENCIANTE]`, `[CORREO DE CONTACTO]`, `[DOMICILIO]`.

---

# English version (translation — proposed)

## BookingCore End-User License Agreement and Commercial Terms (DRAFT)

> This English text is a **translation** of the Spanish draft. It is not binding and does not grant any rights. The Spanish version is the proposed primary version; the prevailing language in case of discrepancy must be decided by Daljomar and legal counsel.

### 1. Parties

This licence agreement (the **“Agreement”** or **“EULA”**) is entered into, where applicable, between:

- **Licensor:** `[LICENSOR/RIGHTS HOLDER]`, with tax ID `[NIF]` and address at `[DOMICILIO]` (`[PAÍS]`), contact email `[CONTACTO]` (the **“Licensor”** or **“BookingCore”**).
- **Licensee:** the individual or legal entity contracting the installation, customisation and/or maintenance and identified in the applicable contract or order (the **“Licensee”** or the **“Business”**).

The specific identification of the Licensee, installation, domain, premises, customisation scope, price and particular terms are set out in the contract, accepted quotation or signed order between the parties (the **“Contract”**). In case of conflict between the Contract and this Agreement, the express terms of the Contract prevail.

### 2. Subject matter and nature of the software

2.1. The Licensor owns or has sufficient rights in the BookingCore software, consisting of a booking engine for services, resource occupancy and capacity management, with sector templates, administration panel, installation infrastructure and associated documentation, in the version and scope set out in the Contract (the **“Software”**).

2.2. BookingCore is **proprietary, closed-source software**. It is not distributed under an open-source licence or MIT unless the Licensor expressly decides otherwise in writing. This Agreement grants the Licensee no rights in the source code other than the limited right to use the installed Software and, where applicable, the contracted customisation.

2.3. The Software may include third-party components, libraries, fonts, templates and other assets (for example, Dashild and CalendarKit under MIT, dependencies under MIT/ISC/Apache-2.0 and fonts under OFL), governed by their own licences and notices. Those components remain subject to their respective licences and will be preserved in the inventory and in the `THIRD_PARTY_NOTICES.md` file (generated as a draft; pending completion of texts/notices and legal/DJ review).

2.4. The Software is a technical management tool. The Licensee is solely responsible for its use, its business configuration, the information it enters and its contractual and legal relationship with its own customers.

### 3. Licence grant

3.1. Subject to payment of the agreed price and compliance with this Agreement, the Licensor grants the Licensee a licence that is:

- **non-exclusive**, **non-transferable** and **non-sublicensable**, unless authorised in writing by the Licensor;
- limited to the **internal use** of the Business holding the installation;
- granted for **one installation**, **one domain** and the **premises** expressly authorised in the Contract. The absence of multitenancy/multi-site support in version 1.0 does not authorise deployment for third parties;
- limited to the territory and term, if any, stated in the Contract.

3.2. The licence includes the right to install, run and use the Software for the Business's activity and to benefit from the customisation and templates included in the Contract.

3.3. The licence does **not** include or authorise:

- redistribution, resale, rental, lending, assignment or sublicensing of the Software, in whole or in part;
- making the Software available to third parties as a managed service, SaaS, agency or derivative product, unless expressly agreed;
- creating derivative works or using the Software to develop a substantially similar product for third parties;
- use by subsidiaries, franchisees, group companies or third parties not identified in the Contract without written authorisation.

3.4. **Future third-party licensed edition and managed installations.** The parties acknowledge that the Licensor's initial commercial model contemplates managed installations and a future edition licensed to third parties. Any licence to third parties, distributors, integrators or resellers requires a specific written contract. This Agreement grants the Licensee no distribution or resale rights.

### 4. Restrictions

Without prejudice to mandatory legal limitations, the Licensee shall not:

4.1. Copy, modify, translate, decompile, reverse engineer, disassemble or attempt to derive the source code of the Software, except to the extent expressly permitted by applicable law or authorised in writing by the Licensor.

4.2. Circumvent, disable or alter technical limits, access controls, security measures, intellectual property notices, trademarks, third-party notices or similar mechanisms of the Software.

4.3. Remove or alter authorship, copyright, trademark or third-party licence notices included in the Software, unless permitted by law and the required traceability is preserved.

4.4. Use the Software for unlawful or fraudulent activities, infringement of third-party rights or breach of data protection, intellectual property, consumer or advertising law.

4.5. Introduce malware, carry out unauthorised penetration testing, attempt to access other businesses' data or compromise the security of the installation.

4.6. Perform out-of-scope developments, integrations or extensions altering the core without written authorisation, without prejudice to declarative extensions or configurations expressly provided by the Software.

The Licensor may take reasonable measures to verify compliance with these restrictions, respecting applicable law and the confidentiality of the Licensee's information.

### 5. Commercial model, price and no technical lockout

5.1. **One-off fee for installation and customisation.** BookingCore 1.0's commercial model is a one-off payment for the agreed installation and customisation, plus optional **maintenance** where applicable. There is no mandatory annual renewal or forced recurring paid licence, unless the parties agree otherwise in the Contract.

5.2. **Hosting, domain and third-party services.** Hosting (for example, Netlify or VPS/Docker), domain, transactional email, managed database and other third-party services are separate items and are the Licensee's responsibility, unless expressly agreed in the Contract.

5.3. **No central activation server or DRM in 1.0.** Software 1.0 does not include a central licence activation server or DRM. Expiry or termination of the licence, maintenance or Contract **shall not technically block** the installation, the Business's access to its data or the export of the Business's data, without prejudice to contractual obligations to cease use.

5.4. **Taxes and invoicing.** Prices are exclusive of applicable taxes (VAT or others), which will be charged in accordance with applicable law and the Contract. The tax regime and invoicing must be validated before commercial launch.

5.5. **Non-payment.** Non-payment of amounts due may lead to suspension of maintenance or support services and, where applicable, termination of the Contract under clause 13, without causing a technical lockout of the installation or of data export under clause 5.3.

### 6. Maintenance and support

6.1. Maintenance is **optional** and is provided only while the maintenance contract or contracted period is in force. Its scope, channels, hours and service levels, if any, are set out in the Contract or support annex.

6.2. While maintenance is in force, the Licensor will provide, within the agreed scope:

- access to updates, patches and improvements for the applicable Software version;
- reasonable security fixes and compatible updates;
- technical support through the agreed channels and timescales;
- assistance in applying updates or migrations, to the extent agreed.

6.3. **If maintenance is not renewed or ends**, the installation will continue to operate and the Licensee will retain access to and export of its data. Updates, patches, new versions and support included in maintenance cease. The Licensee may contract maintenance again or a one-off intervention, subject to availability and quotation.

6.4. Unless expressly agreed, maintenance does not include: hosting, domain, email, managed database, new functional developments, additional customisations, third-party integrations, support for the Business's end users, recovery of data not backed up by the Licensee, or causes attributable to third parties or misuse.

6.5. The Licensor is not obliged to maintain compatibility with old versions or unsupported environments. Updates may require configuration changes or migrations as described in the technical documentation.

### 7. Updates, versions and intellectual property

7.1. Updates, new versions, templates, documentation and improvements developed or delivered by the Licensor are owned by the Licensor (without prejudice to third-party components) and are licensed under this Agreement or the applicable contract. Delivery of an update does not expand the scope of the licence beyond what was agreed.

7.2. Contracted customisations may incorporate code or configurations owned by the Licensor or the Licensee as determined in the Contract. Unless expressly agreed, ownership of the Business's configurations and data belongs to the Licensee, and ownership of the Software, base templates, documentation and generic developments belongs to the Licensor.

7.3. The Licensee acquires no ownership in the Software. All rights not expressly granted are reserved to the Licensor and its licensors.

### 8. Business data, privacy and security

8.1. **Data ownership.** The business's and its customers' data, including personal data entered or generated through use of the Software, belong to the Business holding the installation and/or the data subjects under applicable law. BookingCore/Licensor acquires no ownership over them through use of the Software or the provision of maintenance.

8.2. **Data protection roles.** The Business is the controller of its customers' and users' personal data. Where the Licensor accesses personal data to provide support, maintenance or managed hosting, it will act as processor or other applicable role under a data processing agreement (DPA) to be entered into with the Licensee where required. The Software may include privacy features (export, rectification, erasure/anonymisation, consents, retention, audit and logs), but their configuration and effective compliance are the Business's responsibility.

8.3. **Regulatory compliance.** The Licensee shall comply with applicable law, in particular Regulation (EU) 2016/679 (GDPR), Spanish Organic Law 3/2018 (LOPDGDD) and applicable privacy and e-commerce law, and shall inform its customers and obtain the necessary consents or legal bases.

8.4. **Confidentiality.** The parties shall keep confidential non-public information accessed in connection with the Agreement, including personal data, credentials, configurations and secrets, during the term and after termination, in accordance with applicable law.

8.5. **Reasonable security.** The Licensor will apply reasonable technical and organisational measures to protect the Software and, where applicable, the data it accesses. The Licensee is responsible for the security of its installation, credentials, roles and permissions, backups, hosting providers and the correct configuration of the Software.

8.6. **Export and portability.** The Software provides functionality to export the Business's data (including the portable package where available in the delivered version). The Licensor will not technically or contractually block access to and export of the Business's data due to expiry or termination of the licence or maintenance, in accordance with clause 5.3.

8.7. **Backups, retention and providers.** Backup, retention, restoration and data location policies, as well as the relationship with hosting, database, email and other sub-processors, are the responsibility of the Licensee or the managed hosting provider engaged, under the contract and applicable DPA. The Licensor is only liable for obligations it expressly assumes in writing.

8.8. **Breaches and requests.** The Licensee will handle data subject rights requests and notification obligations falling on it as controller. The Licensor will reasonably cooperate where required by law and under the applicable DPA.

### 9. Warranties and disclaimer

9.1. The Licensor warrants that, to the best of its knowledge, it has the necessary rights to license the Software and that delivery of the Software does not infringe third-party rights, without prejudice to third-party component licences and the pending legal validation of assets and inventory.

9.2. Unless expressly agreed or required by mandatory law, the Software is provided **“as is”** and as available. The Licensor does not warrant that the Software will be error-free, uninterrupted or meet expectations not set out in the documentation or Contract. This clause does not exclude warranties that cannot legally be excluded, in particular towards consumers.

9.3. The Licensor does not warrant the accuracy of data entered by the Licensee, the availability of third-party services (hosting, database, email, payment gateways or integrations), or the absence of vulnerabilities in unmanaged or misconfigured environments. Update and security obligations are limited to the scope of maintenance in force.

### 10. Limitation of liability

10.1. To the maximum extent permitted by law, the Licensor shall not be liable for indirect damages, loss of profit, loss of business, loss of customers, loss of data not attributable to the Licensor's wilful misconduct or gross negligence, or damages arising from third-party services, Licensee configurations or misuse of the Software.

10.2. Except for wilful misconduct, gross negligence, personal injury or breach of mandatory law, the Licensor's total liability for any claim arising from the Agreement shall be limited to `[AMOUNT/LIABILITY CAP]` (for example, the amounts actually paid for the licence or maintenance in the last twelve months, or the amount set out in the Contract).

10.3. Nothing in this Agreement limits rights granted mandatorily by law to the Licensee, in particular where the Licensee is a consumer, or in cases of damages caused by wilful misconduct or gross negligence, or data protection liability where required by law.

10.4. The Licensee shall be liable for damages caused to the Licensor or third parties by use of the Software contrary to this Agreement, the law or the Contract, and shall indemnify the Licensor against claims arising from the data it enters, its relations with its customers or its regulatory non-compliance.

### 11. Intellectual property indemnity

11.1. The Licensor shall defend or, at its option, settle third-party claims alleging that the Software, in the version delivered and used in accordance with the Agreement, infringes intellectual property rights, provided the Licensee notifies it without delay, allows it to control the defence and reasonably cooperates.

11.2. This indemnity does not apply to claims arising from unauthorised modifications, combinations with third-party products, use outside the scope of the Agreement, third-party components subject to their licences, or content, trademarks, images, fonts or assets provided by the Licensee or not validated in the third-party inventory.

11.3. If the Software infringes, the Licensor may modify or replace it or, if this is not possible, terminate the licence with a refund of the corresponding unused amount, without prejudice to applicable liability limits.

### 12. Confidentiality and force majeure

12.1. The parties shall treat as confidential non-public technical, commercial, financial and personal information accessed in connection with the Agreement and use it only to perform it. The obligation does not apply to public information, information lawfully known or information required by law or a competent authority.

12.2. Neither party shall be liable for delays or non-performance due to force majeure or causes beyond its reasonable control, including natural disasters, war, strikes, internet or power outages, widespread cloud provider failures, regulatory changes or acts of authority, provided the affected party notifies and takes reasonable mitigation measures.

### 13. Term and termination

13.1. The Agreement takes effect on the date stated in the Contract and lasts for the term agreed therein or, failing that, indefinitely while the licence remains in force.

13.2. Either party may terminate the Contract for uncured material breach within `[NOTICE PERIOD]` following written notice, or for the causes provided by law or the Contract. The Licensor may terminate for non-payment or unauthorised use.

13.3. **Effects of termination.** Upon expiry or termination:

- the Licensee shall cease use of the Software as set out in the Contract and shall no longer be authorised to receive updates and support;
- the Licensee shall retain access to and the ability to export its data in accordance with clause 8.6 and the applicable DPA;
- the Licensor may retain personal data only for periods required by law or agreed for return/deletion, in accordance with the DPA and data protection law;
- confidentiality, intellectual property, limitation of liability, indemnity, governing law and other clauses that by their nature should survive shall remain in force.

### 14. Governing law and jurisdiction

14.1. This Agreement is governed by the law of `[LEY APLICABLE]`, without prejudice to mandatory consumer protection rules.

14.2. The parties submit to the courts of `[JURISDICCIÓN]`/`[TRIBUNALES]`, unless mandatory consumer law or applicable law provides for another forum.

14.3. Before going to court, the parties shall attempt to resolve the dispute in good faith. Consideration should be given to a mediation or arbitration clause only if appropriate for the customer profile and chosen jurisdiction.

### 15. Miscellaneous

15.1. **Assignment.** The Licensee may not assign or transfer the Agreement or the licence without the Licensor's prior written consent. The Licensor may assign it to a group entity or in connection with a business transfer, notifying the Licensee.

15.2. **Notices.** Notices shall be sent to the contact details stated in the Contract and deemed received in accordance with the agreed means. `[CONTACTO]`.

15.3. **Entire agreement.** This Agreement, together with the Contract, the DPA (where applicable), the privacy policy and applicable third-party notices, constitutes the entire agreement between the parties regarding the Software and supersedes prior communications on its subject matter.

15.4. **Severability and no waiver.** If a provision is invalid or unenforceable, it shall be interpreted or replaced to the necessary extent without affecting the remainder. Failure to exercise a right is not a waiver.

15.5. **Order of precedence.** Signed Contract > this Agreement/EULA > technical documentation > privacy policy, insofar as mandatory law does not provide otherwise. `[DECISIÓN SOBRE PREVALENCIA Y ORDEN]`.

15.6. **Language.** This Agreement is executed in Spanish and English; the version in `[PREVAILING LANGUAGE — Spanish or as determined by the Contract]` shall prevail in case of discrepancy, unless the Contract or law provides otherwise.

15.7. **Contact.** `[LICENSOR/RIGHTS HOLDER]`, `[CONTACTO]`, `[DOMICILIO]`.

---

## Decisiones que debe validar el abogado (ES)

1. **Entidad, domicilio, NIF, marca y titularidad:** identificar al Licenciante y confirmar titularidad de marcas, dominio, software, plantillas, iconos, fuentes y assets; verificar contratos con desarrolladores y cesiones de derechos.
2. **Ámbito y consumo:** encaje del EULA para clientes B2B y B2C; régimen de consumidores, desistimiento, cláusulas abusivas, fuero y resolución de litigios; prevalencia ES/EN y orden Contract/EULA.
3. **Modelo comercial y fiscal:** cobro único + mantenimiento opcional, facturación, IVA/IGIC u otros impuestos, garantía de actualizaciones, no bloqueo técnico, continuidad y exportación de datos, y relación con futura edición licenciada a terceros.
4. **Límites de responsabilidad e indemnidades:** cuantía, exclusiones, daños indirectos, dolo/negligencia grave, seguridad/protección de datos, indemnidad por propiedad intelectual y por datos del Licenciatario.
5. **Protección de datos:** DPA encargado-responsable, subencargados (Netlify, Neon, Resend, SMTP, proveedor de VPS), transferencias internacionales, retención (inicialmente 30 días de backups a validar) y reaplicación de redacciones; responsabilidad en incidentes; datos de demo con datos ficticios.
6. **Terceros y assets:** `THIRD_PARTY_NOTICES` (MIT/ISC/Apache/OFL), conservación de avisos de Dashild (MIT) y CalendarKit (MIT), inventario del lockfile, sustitución de fotos Unsplash por assets propios/licenciados con procedencia documentada, autoría de iconos y demo, y ausencia de secretos/datos de producción en el repositorio.
7. **Cláusulas operativas:** soporte y niveles de servicio, fuerza mayor, backups/retención, seguridad razonable, resoluciones y conservación de datos, notificaciones y cesión.
8. **Cumplimiento del repositorio:** confirmar que el `LICENSE` definitivo no se publica bajo MIT, que se retira el aviso de borrador al aprobarse y que no se introduce DRM ni servidor de activación en 1.0.

## Decisions requiring legal review (EN)

1. **Entity, registered address, tax ID, trade marks and ownership:** identify the Licensor and confirm ownership of trade marks, domain, software, templates, icons, fonts and assets; verify developer contracts and IP assignments.
2. **Scope and consumer law:** suitability of the EULA for B2B and B2C customers; consumer withdrawal rights, unfair terms, forum and dispute resolution; ES/EN precedence and Contract/EULA order.
3. **Commercial and tax model:** one-off fee plus optional maintenance, invoicing, VAT/IGIC or other taxes, update commitments, no technical lockout, data continuity and export, and relationship with the future third-party licensed edition.
4. **Liability limits and indemnities:** cap amount, exclusions, indirect damages, wilful misconduct/gross negligence, security/data protection, IP indemnity and indemnity for Licensee data.
5. **Data protection:** controller-processor DPA, sub-processors (Netlify, Neon, Resend, SMTP, VPS provider), international transfers, retention (initially 30-day backups to be validated) and re-application of redactions after restore; incident liability; demo data with fictitious data.
6. **Third parties and assets:** `THIRD_PARTY_NOTICES` (MIT/ISC/Apache/OFL), preservation of Dashild (MIT) and CalendarKit (MIT) notices, lockfile inventory, replacement of Unsplash photos with owned/licensed assets with documented provenance, authorship of icons and demo, and absence of secrets/production data in the repository.
7. **Operational clauses:** support and service levels, force majeure, backups/retention, reasonable security, termination and data retention, notices and assignment.
8. **Repository compliance:** confirm that the definitive `LICENSE` is not released under MIT, that the draft notice is removed upon approval, and that no DRM or activation server is introduced in 1.0.
