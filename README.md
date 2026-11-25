# StudyFlow IA2

Diagnóstico personal de cálculo con Gemini y lectura de fotos de procedimientos. Se utiliza el proyecto gratuito de Google AI Studio sin tarjeta ni facturación. Basado en IA1 de Sakuzuu/Proyecto-1.

## Uso

Al entrar, se abre tu resumen. Pulsa **Empezar mi diagnóstico** o **Diagnóstico IA** en la navegación (en móvil, **IA**). En la pantalla de acceso también está **Abrir diagnóstico personalizado**. El enlace directo `/#diagnosticSection` sigue disponible.

1. Elige temas y tiempo. Confirma 18 años o más y el análisis con Gemini, o elige la práctica sin IA.
2. Responde y muestra cómo lo resolviste: escribe los pasos o usa **Tomar o subir una foto de tus pasos**. Una foto permite responder sin transcribir. Puedes usar hasta 10 fotos, una por ejercicio; se ajustan de tamaño en el navegador.
3. Pulsa **Finalizar y recibir mi diagnóstico**. La IA analiza la sesión completa y muestra fortalezas, errores concretos respaldados por tus pasos, cómo corregirlos, práctica dirigida y un plan con criterios observables de mejora.
4. Si la foto no se entiende, se muestra un error para reemplazarla. El informe incluye la lectura de cada imagen para que puedas comprobarla.

Los informes se guardan en tu cuenta. Las fotos solo se mantienen en memoria en la pestaña y se envían al solicitar el informe; no se guardan en la base de datos. Al recargar o cambiar de sesión debes adjuntarlas de nuevo. El texto de la lectura sí se guarda con el informe.

También puedes abrir una sesión anterior, adjuntar una foto correspondiente a sus ejercicios o describir cómo los resolviste, y generar el diagnóstico sin repetir el examen. Un informe completado se recupera desde la caché sin otra llamada a Gemini.

## Interfaz IA2.4

Cinco destinos muestran una tarea a la vez: Resumen, Diagnóstico IA, Materias y notas, Calendario y Comunidad. Amigos y ajedrez comparten esta última sección. Los enlaces conservan el destino al recargar y funcionan con atrás y adelante del navegador.

Los formularios de materias, notas y meta se abren en diálogos nativos con foco contenido, Escape y retorno al control de origen. Registrar la primera nota guía primero a crear una materia. Los errores de validación o conexión mantienen el formulario y sus datos. Las acciones de eliminar y la tienda de fondos quedan detrás de controles secundarios.

Cuenta, privacidad y modo claro/oscuro se reúnen en el menú del usuario. Entrar ya no exige pasar por una pantalla intermedia de perfil. Consultar la cuenta o cambiar de sección conserva el diagnóstico y sus fotos en memoria. El diseño usa lavanda, superficies translúcidas, navegación inferior en móvil y movimiento reducido según la preferencia del dispositivo.

## Integración

- Proveedor: `gemini-3.5-flash-lite`, conectado directamente a Google; no utiliza Vercel AI Gateway.
- Informe completo: `api/diagnostic/report.mjs`, `server/diagnostic-report.mjs`, `server/diagnostic-photos.mjs`.
- Análisis anterior por ejercicio: `api/diagnostic/evaluate.mjs`, conservado para compatibilidad.
- Interfaz y fotos: `diagnostic.js`, `diagnostic-report.js`, `diagnostic-photos.js`.
- Secretos de Vercel: `GEMINI_API_KEY` y `DIAGNOSTIC_SERVER_SECRET`. Solo el SHA-256 del segundo está en `studyflow_diagnostic.ai_settings`. No se incluyen valores reales en el repositorio.
- Aplicar las migraciones por orden. `supabase/ia3.sql` agrega los informes a una instalación IA2; no ejecutarla de nuevo si ya está aplicada.

La adaptación de dificultad y la corrección de opciones siguen reglas verificadas. La IA evalúa el proceso, no cambia las calificaciones ni inventa un porcentaje de dominio. Las prioridades deben referirse a preguntas respondidas; las citas del procedimiento deben corresponder al texto escrito o a la transcripción de su foto. Con pocas respuestas, el informe reconoce evidencia limitada.

## Privacidad y límites

Se envían a Gemini los ejercicios respondidos, sus soluciones verificadas, las respuestas, las pistas, los pasos, las fotos elegidas y una reflexión opcional. No se añaden datos del perfil, correo ni notas de otras materias. Evita incluir datos personales en los textos y fotos: Google puede revisar el contenido de la cuota gratuita y usarlo para mejorar sus productos.

La base aplica un límite compartido de 10 intentos por cuenta y 50 por proyecto cada 24 horas; los fallos también cuentan. Un informe analiza toda la sesión en una llamada. RLS aísla informes entre cuentas. El navegador no puede escribirlos ni enviar soluciones inventadas como contexto. Los archivos se limitan a JPG, PNG y WEBP con comprobación de firma, cantidad y tamaño. No se aceptan direcciones remotas ni SVG. Todo el texto generado se muestra escapado.

## Verificación

GitHub Actions ejecuta pruebas de interfaz, API y PostgreSQL 17, incluyendo propiedad, permisos, caché, cuotas, fotos, evidencia citada, reintento y cierre de sesión. El recorrido con foto sin transcribir y la recuperación del informe se prueban expresamente.

La conexión real de Gemini se verificó con una imagen de un procedimiento de cadena: leyó el cálculo, detectó la omisión de 6x y generó pasos de mejora y práctica. Ese informe real se guardó y volvió a leer en una transacción de prueba en Supabase, deshecha al finalizar sin dejar datos de prueba.

Para pruebas locales, instalar `chess.js@1.4.0` y `jsdom@26.1.0` y ejecutar `node --test tests/*.mjs`. `DIAGNOSTIC_TEST_DATABASE_URL` debe apuntar a una base vacía de pruebas, nunca a producción.
