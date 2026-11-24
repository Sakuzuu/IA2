# StudyFlow IA2

StudyFlow con diagnóstico adaptativo y análisis del procedimiento mediante Google Gemini, conectado directamente desde una función de Vercel. Se utiliza únicamente la cuota gratuita, sin tarjeta ni facturación. Basado en IA1 de Sakuzuu/Proyecto-1.

## Uso

La pantalla de acceso muestra **Diagnóstico personalizado con IA** y el botón **Abrir diagnóstico personalizado**. Al iniciar sesión desde esa opción se abre el formulario directamente. También está disponible desde **Configurar mi diagnóstico** en el perfil y desde el botón destacado de la cabecera.

Selecciona los temas y el tiempo, y pulsa **Comenzar mi diagnóstico**. Escribe tu procedimiento (al menos 10 caracteres) y comprueba la respuesta. Confirma que tienes 18 años o más y pulsa **Analizar mi procedimiento con IA**. El modelo comenta el razonamiento, el primer error identificable, el siguiente paso y un ejercicio nuevo. El análisis se guarda y puede consultarse de nuevo sin otra llamada al modelo. Al terminar, los análisis están disponibles en el informe.

La adaptación y la corrección de opciones siguen reglas verificadas. La IA interpreta el procedimiento y no cambia calificaciones. Cuando falta evidencia, debe pedir aclaración. Las respuestas enviadas se conservan si el proveedor falla.

## Configuración

- Función: `api/diagnostic/evaluate.mjs`; lógica y validación en `server/diagnostic-ai.mjs`.
- En Vercel, configurar `DIAGNOSTIC_SERVER_SECRET` como secreto del servidor. Guardar **solo su SHA-256** en `studyflow_diagnostic.ai_settings.server_secret_hash` mediante un administrador. No guardar el valor real en el repositorio.
- Crear una clave de Gemini en un proyecto de Google AI Studio que indique **Free tier** y no tenga facturación vinculada. No activar pruebas de pago, no añadir tarjeta y no pulsar «Configurar facturación». Guardar la clave como `GEMINI_API_KEY` únicamente en el servidor de Vercel.
- El modelo permitido es `gemini-3.5-flash-lite`, con cuota gratuita documentada. No se permite elegir otro modelo ni existe proveedor alternativo de pago. Al agotarse la cuota, se muestra un mensaje para reintentar más tarde.
- El alojamiento actual se conserva; esta conexión no utiliza Vercel AI Gateway ni su verificación con tarjeta.
- Aplicar las migraciones de Supabase por orden. La migración IA2 ya está instalada en el proyecto conectado. `supabase/ia2.sql` contiene la instalación adicional sobre IA1; no volver a ejecutarla sobre una base que ya la tenga.
- Revisar `.env.example`. La configuración pública de Supabase no es una clave privilegiada.

## Estado de activación

La clave existente de Google AI Studio está configurada como `GEMINI_API_KEY` sensible en Vercel para producción y vistas previas. El proyecto de Google indica «Nivel gratuito»; no se añadió tarjeta ni habilitó facturación. La conexión directa con `gemini-3.5-flash-lite` se verificó con una respuesta real HTTP 200: el modelo identificó correctamente la omisión de la derivada interna en un ejercicio de regla de la cadena y devolvió los cinco campos validados. No fue necesario crear otra clave.

Las 88 pruebas automatizadas pasaron, incluyendo PostgreSQL 17. El análisis de IA es una orientación y puede equivocarse; la corrección de opciones y la adaptación del diagnóstico siguen reglas verificadas.

Documentación oficial: [precios y cuota gratuita](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite), [claves](https://aistudio.google.com/docs/api-key) y [compatibilidad REST](https://aistudio.google.com/docs/openai).

## Privacidad y límites

Se envían al modelo únicamente el ejercicio, su solución verificada, la opción elegida, las pistas utilizadas y el procedimiento. No se envían nombre, correo ni otras calificaciones. El envío ocurre al pulsar el botón de análisis. Google puede revisar los textos y utilizarlos para mejorar sus productos cuando se usa la cuota gratuita. La interfaz avisa antes del envío y pide no incluir datos personales o sensibles. El análisis con Gemini requiere confirmar 18 años o más; el diagnóstico con reglas puede utilizarse sin activar esa función.

Cada cuenta puede realizar hasta 10 intentos por 24 horas; el proyecto admite hasta 50 intentos por 24 horas. Estos límites son transaccionales en Supabase y también incluyen intentos fallidos. Las consultas de análisis ya guardados no consumen llamadas al modelo. Dos solicitudes simultáneas no generan dos análisis de la misma respuesta.

RLS aísla resultados entre cuentas. El navegador no puede escribir análisis; la función verifica la sesión real y una credencial limitada de servidor para guardar el resultado. La respuesta del modelo se valida y se representa como texto escapado.

## Pruebas

GitHub Actions levanta un PostgreSQL 17 temporal y ejecuta todas las pruebas, incluyendo permisos, caché, límites, persistencia, entradas inválidas, fallos del proveedor, autenticación y validación de salida. Las 27 preguntas se verifican también mediante diferencias finitas. Para ejecutar localmente: instalar `chess.js@1.4.0` y `jsdom@26.1.0`, y ejecutar `node --test tests/*.mjs`.

`DIAGNOSTIC_TEST_DATABASE_URL` debe apuntar a una base de pruebas vacía, nunca a producción. El test crea roles y un esquema de autenticación simplificado solo en esa base efímera.
