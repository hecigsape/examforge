# ExamForge

App de Android que muestra una pregunta del examen Google Cloud Professional Machine Learning Engineer antes de abrir las apps que elijas (redes sociales, navegador, juegos). Solo entras a la app al responder bien.

## Cómo funciona

- Un servicio de accesibilidad detecta qué app pasa al frente. Solo lee el nombre del paquete: no lee pantallas ni lo que escribes, y nada sale del teléfono.
- Si la app está en tu lista y no tienes tiempo libre, aparece la pregunta encima.
- Al acertar, entras y tienes unos minutos libres en esa app (configurable).
- Si fallas, ves la explicación, esperas unos segundos y te toca otra pregunta.
- "No abrir la app" o el botón Atrás te llevan al inicio del teléfono.
- Las preguntas falladas vuelven con más frecuencia; las respondidas hace menos de 45 minutos no se repiten.

## Banco de preguntas

387 preguntas (369 del banco extraído + 18 generadas con IA) con explicaciones en español. Las 6 preguntas marcadas como pendientes de validación no se usan.
Archivo: `app/src/main/assets/questions.js`.

## Compilar

Cada push a `main` compila el APK con GitHub Actions y lo publica en **Releases → latest → ExamForge.apk**.

## Instalar

1. Descarga `ExamForge.apk` desde Releases en el celular.
2. Ábrelo y permite instalar apps desde esa fuente.
3. En ExamForge: activa el servicio de accesibilidad y el permiso "Mostrar sobre otras apps".
   En Android 13 o superior, si dice "ajuste restringido": Ajustes > Apps > ExamForge > menú ⋮ > Permitir ajustes restringidos.
4. Marca las apps que quieres proteger.

La clave de firma (`app/examforge.keystore`) está en el repositorio para que cada versión nueva se instale encima de la anterior sin perder el progreso. Es solo para uso personal.
