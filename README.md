# ExamForge

App de Android que muestra una pregunta del examen Google Cloud Professional Machine Learning Engineer antes de abrir las apps que elijas (redes sociales, navegador, juegos). Solo entras a la app al responder bien.

## Cómo funciona

- Un servicio de accesibilidad detecta qué app pasa al frente. Solo lee el nombre del paquete: no lee pantallas ni lo que escribes, y nada sale del teléfono.
- Si la app está en tu lista y no tienes tiempo libre, aparece la pregunta encima.
- Al acertar, entras y tienes unos minutos libres en esa app (configurable).
- Si fallas, ves la explicación, esperas unos segundos y te toca otra pregunta.
- "No abrir la app" o el botón Atrás te llevan al inicio del teléfono.
- Las preguntas falladas vuelven con más frecuencia; las respondidas hace menos de 45 minutos no se repiten.

## Estudio y diagnóstico

Desde la pantalla principal: **Panel de diagnóstico**, **Practicar**, **Simulacro** y **Administración**.

- Cada respuesta se guarda con fecha, pregunta, opción elegida, orden de las opciones, segundos, modo (bloqueo, práctica o simulacro), app que intentabas abrir y si era la primera vez que veías la pregunta. Todo queda en el teléfono (`attempts.jsonl`, `sims.jsonl`).
- El dominio se mide con aciertos **a la primera** y **retención** (repasos separados por 3 o más días). Las repeticiones cercanas se muestran aparte y no cuentan. Las respuestas en menos de 4 s se marcan como posible adivinanza.
- Estados por tema: nunca estudiado, datos insuficientes, débil, en progreso, dominado. Prioridad = peso del tema en el examen × lo que falta dominar.
- Confusiones: cada opción está etiquetada con los conceptos que propone; al fallar se registra "elegiste X cuando era Y".
- Selección de preguntas: primero temario sin ver (según el peso de cada sección), con repasos espaciados (1, 3, 7, 21 y 60 días) y refuerzo de temas débiles. Las opciones se mezclan en cada intento, nunca se repite una pregunta antes de 45 minutos y las duplicadas no salen juntas.
- Simulacros de 10 a 387 preguntas, con tiempo límite de 2,4 min por pregunta (o solo cronómetro), resultado por sección y revisión.
- Administración: umbrales, exportar respuestas y diagnóstico (CSV), respaldo e importación (JSON), estado de cada pregunta, registro de diagnóstico y borrado del progreso.

## Banco de preguntas

387 preguntas (369 del banco extraído + 18 generadas con IA) con explicaciones en español. Las 6 preguntas marcadas como pendientes de validación no se usan.
Fuente: `data/bank.json`. Para regenerar `app/src/main/assets/questions.js` (con etiquetas de conceptos y grupos de duplicadas): `python3 tools/build_bank.py`.

Pruebas: `node tests/core.test.js` (motor) y `node tests/ui.test.js` (pantallas, requiere Playwright).

## Compilar

Cada push a `main` compila el APK con GitHub Actions y lo publica en **Releases → latest → ExamForge.apk**.

## Instalar

1. Descarga `ExamForge.apk` desde Releases en el celular.
2. Ábrelo y permite instalar apps desde esa fuente.
3. En ExamForge: activa el servicio de accesibilidad y el permiso "Mostrar sobre otras apps".
   En Android 13 o superior, si dice "ajuste restringido": Ajustes > Apps > ExamForge > menú ⋮ > Permitir ajustes restringidos.
4. Marca las apps que quieres proteger.

La clave de firma (`app/examforge.keystore`) está en el repositorio para que cada versión nueva se instale encima de la anterior sin perder el progreso. Es solo para uso personal.
