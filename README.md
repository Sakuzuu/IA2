# StudyFlow IA2

StudyFlow con diagnóstico adaptativo y análisis del procedimiento mediante GPT-5 mini, conectado desde una función de Vercel a AI Gateway. Basado en IA1 de Sakuzuu/Proyecto-1.

## Uso

Después de iniciar sesión, abre **Diagnóstico adaptativo**, escribe tu procedimiento (al menos 10 caracteres) y comprueba la respuesta. Luego pulsa **Analizar mi procedimiento con IA**. El modelo comenta el razonamiento, el primer error identificable, el siguiente paso y un ejercicio nuevo. El análisis se guarda y puede consultarse de nuevo sin otra llamada al modelo. Al terminar, los análisis están disponibles en el informe.

La adaptación y la corrección de opciones siguen reglas verificadas. La IA interpreta el procedimiento y no cambia calificaciones. Cuando falta evidencia, debe pedir aclaración. Las respuestas enviadas se conservan si el proveedor falla.

## Configuración

- Función: `api/diagnostic/evaluate.mjs`; lógica y validación en `server/diagnostic-ai.mjs`.
- En Vercel, configurar `DIAGNOSTIC_SERVER_SECRET` como secreto del servidor. Guardar **solo su SHA-256** en `studyflow_diagnostic.ai_settings.server_secret_hash` mediante un administrador. No guardar el valor real en el repositorio.
- Vercel autentica AI Gateway con el token OIDC de cada solicitud. Fuera de Vercel, usar `AI_GATEWAY_API_KEY` en el servidor. No colocar credenciales en JavaScript público.
- El modelo predeterminado es `openai/gpt-5-mini`; `AI_GATEWAY_MODEL` permite cambiarlo por un ID compatible del catálogo.
- Aplicar las migraciones de Supabase por orden. La migración IA2 ya está instalada en el proyecto conectado. `supabase/ia2.sql` contiene la instalación adicional sobre IA1; no volver a ejecutarla sobre una base que ya la tenga.
- Revisar `.env.example`. La configuración pública de Supabase no es una clave privilegiada.

## Disponibilidad del proveedor

La primera verificación real llegó a AI Gateway pero recibió `customer_verification_required`. El propietario debe completar la verificación de Vercel y disponer de créditos para habilitar respuestas reales. No se simulan análisis cuando el proveedor está bloqueado. No se han comprado créditos ni cambiado la facturación.

## Privacidad y límites

Se envían al modelo únicamente el ejercicio, su solución verificada, la opción elegida, las pistas utilizadas y el procedimiento. No se envían nombre, correo ni otras calificaciones. El envío ocurre al pulsar el botón de análisis.

Cada cuenta puede realizar hasta 10 intentos por 24 horas; el proyecto admite hasta 50 intentos por 24 horas. Estos límites son transaccionales en Supabase y también incluyen intentos fallidos. Las consultas de análisis ya guardados no consumen llamadas al modelo. Dos solicitudes simultáneas no generan dos análisis de la misma respuesta.

RLS aísla resultados entre cuentas. El navegador no puede escribir análisis; la función verifica la sesión real y una credencial limitada de servidor para guardar el resultado. La respuesta del modelo se valida y se representa como texto escapado.

## Pruebas

GitHub Actions levanta un PostgreSQL 17 temporal y ejecuta todas las pruebas, incluyendo permisos, caché, límites, persistencia, entradas inválidas, fallos del proveedor, autenticación y validación de salida. Las 27 preguntas se verifican también mediante diferencias finitas. Para ejecutar localmente: instalar `chess.js@1.4.0` y `jsdom@26.1.0`, y ejecutar `node --test tests/*.mjs`.

`DIAGNOSTIC_TEST_DATABASE_URL` debe apuntar a una base de pruebas vacía, nunca a producción. El test crea roles y un esquema de autenticación simplificado solo en esa base efímera.
