# openGym como guía — qué tomar, qué no, y las decisiones cerradas

Última revisión: 2026-12-14. Referencia de **producto e ingeniería**, no de código.

Este documento existe para no volver a discutir estas decisiones. Si algo acá cambia, se
reescribe la sección y se anota por qué.

## 1. Por qué hay un límite, y cuál es

**openGym** (`DuarteSantos8/openGym`) es un rastreador de gimnasio self-hosted, en producción:
App Store, Apple Watch, Wear OS, 5.632 ejercicios con animaciones, releases cada una o dos
semanas. Técnicamente es el proyecto mejor hecho del rubro y es la mejor referencia que tenemos.

- **Código:** AGPL-3.0.
- **Excepción de tiendas (sección 7, en `NOTICE.md`):** solo cubre builds publicados por el autor
  original. *"does not extend to forks, modified versions or builds published by anyone else"*.
- **Animaciones y stills de ejercicio:** © Aliaksandr Makatserchyk / Gym visual, licenciados
  **solo** para openGym. No están bajo la AGPL y no se pueden reutilizar, extraer ni integrar.
- **Geometría del body map:** MIT, derivada de [MuscleMap](https://github.com/melihcolpan/MuscleMap).
  Esta parte sí es libre, con atribución.
- **`alexpcosta/opengym`:** es un **fork congelado** del mismo proyecto (último push 2026-08-07;
  el upstream está en v1.4.6 de diciembre de 2026). Su aporte propio son ~14 commits sobre el AI
  Coach (Agent SDK de Claude, un provider real de Codex, sacar providers retirados) — ya superado
  por el upstream. Vale solo como lectura del patrón de *adapters* de proveedores.

**La regla:** de openGym se leen ideas y patrones y se implementan propios. No se copian archivos,
ni media, ni código. No es una restricción de estilo, es la diferencia entre una app propia y una
app que no se puede publicar.

## 2. Decisión cerrada: el almacén es SQLite, el sobre de sync es JSON

Son dos capas distintas y mezclarlas es el error clásico:

- **Almacén** — dónde vive el dato en el teléfono. **SQLite + Drizzle, con migraciones.** No se
  toca.
- **Sobre de sync** — cómo viaja y cómo se mergea entre dispositivos. **JSON con revisión y stamp
  por cambio.**

### Por qué JSON le funciona a openGym

1. Es self-hosted: un servidor Node, un archivo por usuario, un escritor casi siempre.
2. Su sync *es* el documento: revisión + cambios con stamp por campo.
3. No consultan entre usuarios ni agregan a través de cuentas.
4. No tienen migraciones porque no tienen esquema: los campos nuevos aparecen con default en código.
5. Aceptan leer y reescribir el archivo entero en cada guardado, y aun así necesitan `db.json.bak`
   porque un archivo entero se corrompe entero.

### Por qué a Forja no le sirve como almacén

1. **Consultamos, y mucho.** Un historial de tres años son decenas de miles de series.
   Estadísticas, mapa muscular, 1RM y progresión son agregaciones sobre eso. En SQLite eso es un
   índice; en JSON es cargar todo y recorrer en JS.
2. **Necesitamos integridad referencial.** Ya nos mordió: `PRAGMA foreign_keys` deshabilitado,
   cascades inertes, series huérfanas. En JSON no hay constraints, ni transacciones, ni rollback:
   el defecto existiría y sería *invisible*.
3. **Supabase es Postgres.** Con SQLite el mapeo es tabla a tabla. Con JSON habría tres
   representaciones y dos traducciones que testear.
4. **Las migraciones son la feature.** Drizzle da un archivo por cambio y un journal. openGym no
   tiene migraciones porque no tiene esquema; la corrección vive dispersa en código defensivo.
5. **`drizzle-orm` 0.45 da JSON donde conviene:** `text('params', { mode: 'json' })`. No es SQLite
   *o* JSON, es SQLite *con* JSON adentro en los campos que lo piden.

### Cómo funciona el sobre, sobre SQLite

Igual que openGym pero sin cambiar el almacén: una tabla **outbox** con un renglón por cambio
(`tabla`, `fila`, `campo`, `valor`, `stamp`, `device_id`, `counter`), un motor que manda el lote con
la revisión que vio, y un merge campo por campo cuando Postgres contesta `409`.

Detalles que no se pueden dejar librados a la suerte:

- **El desempate tiene que ser determinista.** `(stamp, device_id, counter)` y una regla fija de
  orden, o dos dispositivos se pisan en bucle.
- **Un borrado es un cambio, no una ausencia.** Viaja como cambio y queda como lápida.
- **Nada se descarta por desconexión ni por cerrar sesión.** El outbox sobrevive; se vacía cuando
  puede.
- **El outbox se escribe en la misma transacción que el dato.** Si el dato entra y el cambio no,
  el sync pierde una edición en silencio.

## 3. Decisión cerrada: las progresiones son configuración, no esquema libre

Una regla de progresión (`lineal`, `Greyskull`, `doble`, `triple`, `por tiempo`) es
**configuración**, no dato de entrenamiento. Forma recomendada:

- **Columnas tipadas** para lo que se filtra, ordena o valida: `id`, `exercise_id`, `routine_id`,
  `rule_type`, `enabled`, `created_at`.
- **Una columna JSON para los parámetros propios de cada tipo**: incremento, rango de reps,
  umbral de estancamiento, deload, etc.

Así se consulta por tipo sin cargar todo, y cada tipo nuevo no obliga a una migración. Lo que **no**
se hace es guardar la regla entera como texto libre: se pierde la validación y el `rule_type` deja
de ser consultable.

La lógica que evalúa una regla va en **funciones puras con tests al lado**, nunca dentro de una
pantalla. Es el patrón de openGym en `frontend/src/lib/` y es lo que permite corregir una regla sin
tocar la UI.

## 4. La lección de T7: el dato local no se bloquea con auth

openGym lo dice en su README: la app funciona sola en el teléfono, sin servidor y sin cuenta, y el
sync es opcional. Además: *"Nothing that hasn't reached the server is discarded on disconnect or
sign-out, and the app shows a banner whenever it's working offline."*

**El defecto de Forja es el inverso:** la autenticación está delante del dato local. Sin red no hay
login, y sin login no hay datos, aunque los datos estén en el teléfono.

La regla, entonces:

> La app abre, lee y escribe siempre. La cuenta solo sirve para subir y bajar. Sin red, se muestra
> un cartel y se sigue entrenando.

Esto no cambia el proveedor de auth. Google Sign-In está bien. Lo que cambia es **dónde está
parado**.

Consecuencias prácticas, en orden de costo:

1. **Export / import a un archivo JSON.** Un botón que vuelca toda la base y otro que la restaura.
   No es durabilidad (si el teléfono se hunde, el archivo se hunde con él), pero devuelve el
   control hoy y siempre, y deja el sobre de sync a medio hacer.
2. **Sync con Supabase.** Es la durabilidad real.

## 5. La prioridad no es paridad, son tres preguntas

Un rastreador de gimnasio no se siente completo por cantidad de features. Se siente completo cuando
responde lo que un tipo se pregunta en el gym:

1. **¿Cuánto levanto hoy?** → motor de progresión con una regla explícita.
2. **¿Traigo mi historial?** → importadores.
3. **¿Cuánto peso pongo en la barra?** → plate math.

Forja hoy no responde ninguna. Responde muy bien otras cosas más difíciles (supersets, dropsets,
RIR, sesiones guiadas, 347 tests). Ese es el hueco real: es de producto, no de código heredado.

Y no se persigue paridad con openGym: ellos tienen 5.632 animaciones licenciadas que no podemos
tener y año y medio de iteración con usuarios. La meta es que cada cosa que hagamos esté tan bien
hecha como las suyas, no que haya la misma cantidad.

## 6. Prácticas de ingeniería a tomar

Casi gratis, alto retorno, sin nada de su licencia:

1. **Lógica de dominio en funciones puras con tests al lado.** Progresión, 1RM, lectura de una
   sesión: afuera de las pantallas.
2. **Cadencia de release, no de promesa.** Una release cada una o dos semanas, y cada una lleva lo
   que pasó el testing. Su roadmap incluso dice *"later: dates are guesses"*.
3. **Changelog público por release.** Convierte commits en producto.
4. **Módulos on/off que ocultan sin borrar datos.** Es la respuesta estructural al problema del
   cajón de sastre.
5. **`docs/README.md` como índice por intención** ("quiero hacer X → leé Y").
6. **Dependabot + CI de tests obligatorio.** `expo-doctor` viene reportando 21 paquetes
   desactualizados; manual y por lo tanto inexistente.

## 7. Matriz de capacidades

| Capacidad | openGym | Forja hoy | Prioridad |
|---|---|---|---|
| Motor de progresión (lineal, Greyskull, doble, triple, por tiempo) con deload | Completo, explica cada objetivo | No existe | alta |
| Importar de Strong / Hevy / FitNotes | Sí (+ Anneal, Apple Health) | No existe | alta |
| Plate math por gimnasio (discos, barras, stacks) | Sí, multi-gym | No existe | alta |
| Ejercicio de reemplazo cuando la máquina está ocupada | 1 tap, conserva series y reps | No existe | media |
| Módulos on/off sin borrar datos | Sí | No existe | media |
| Export CSV/JSON y plan como PDF | Sí | No existe | media |
| 1RM estimado con curva propia | Sí | No existe | media |
| Mapa muscular: volumen, recuperación, sin entrenar | 3 modos | No existe (verificar) | media |
| Peso corporal vs objetivo, fotos con slider | Sí | No existe | media |
| Structural Balance (Poliquin, Thibadeau, ATG) | Sí | No existe | baja |
| Warm-up sets, deload planificado, ejercicios por tiempo | Sí | Parcial | baja |
| Apple Watch / Wear OS / widgets / Live Activities | Sí, en producción | No, y no conviene ahora | n/a |
| Passkeys propios, Docker, self-hosting, MCP server | Sí, es su modelo | No aplica: local-first | n/a |
| Idiomas | 27 con RTL | 2 (ES/EN), 440+ keys | n/a |

## 8. Qué no copiar

- **Passkeys propios, Docker, self-hosting.** Es su modelo de producto (una persona con servidor).
  El de Forja es móvil local-first con Supabase. Adoptarlo sería tener dos productos.
- **App de reloj, widgets, Live Activities, MCP server, 27 idiomas.** Todo eso vale una vez que lo
  básico responda las tres preguntas de la sección 5.
- **Sus archivos de gobernanza** (`SECURITY.md`, `CONTRIBUTING.md`, `CLA.md`, plantillas de issues,
  el espejo GitHub/GitLab). Existen porque tienen contribuyentes externos. Forja no.
- **Su `CLAUDE.md`.** Acá el equivalente es `odd/`, y ya está.

## 9. Referencias de lectura

Se leen como **referencia**, nunca como fuente de código.

| Idea | Dónde mirar |
|---|---|
| Sync por revisión con merge de campo | `README.md` → "How sync works" y `docs/ARCHITECTURE.md` |
| Lógica de entrenamiento pura y testeada | `frontend/src/lib/` (tests al lado) |
| Formatos de importación | `docs/DATA_IMPORTS.md` |
| Reglas de progresión y sus razones | `README.md` → "Progress" |
| Módulos on/off | `docs/MODULES.md` |
| Patrón de adapters de proveedor | `alexpcosta/opengym`, `api/coach/core/adapters/` |
| Contrato del backend | `api/openapi.yaml` |
| Esquema de la API propia | `docs/SELF_HOSTING.md` |

## 10. Orden de ataque vigente

Uno solo a la vez. Los demás documentos de `odd/tasks/` quedan como backlog congelado: no se
borran, se dejan de mirar.

**Corregido el 2026-12-14.** La primera versión de esta sección ponía `db-integrity-foreign-keys`
como paso 2, leyendo el handoff del 22/09. Ya está cerrado: `PRAGMA foreign_keys = ON` vive en
`lib/db/index.ts:33` con la limpieza de huérfanos como migración de una sola vez, `async (tx)` da
`0` en `lib/db/queries.ts`, y las ocho unidades son ancestros de `main` (merge `92264cb`).
**El historial ya está limpio.** La lección: se lee el repo, no el memo.

1. **Cerrar `feat/sentry-observability`.** 41 commits adelante de `main`, sin PR. Lo único abierto
   es S7: instalar v1.0.14 (code 22), provocar el crash y leer el dashboard. Trabajo sin PR se
   pudre.
2. **Motor de progresión**, con las reglas en funciones puras y tests al lado (sección 3).
3. **Importadores** (Strong / Hevy / FitNotes).
4. **Plate math.**
5. **Export/import JSON y la regla de T7** (sección 4): el dato local nunca se bloquea por auth.
6. **Sync con Supabase**, sobre el outbox de la sección 2.
7. Ahí sí: módulos, 1RM, mapa muscular.

Pendiente de decisión aparte: dos ramas sin mergear, `fix/modal-scroll-and-actions` y
`fix/release-v1.0.8` — decidir si se absorbieron en otro lado o siguen vivas.
