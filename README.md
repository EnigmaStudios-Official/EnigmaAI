# EnigmaAI

Una interfaz de conversación en español, con tema oscuro y acentos rojos, conectada a Groq. Incluye cuentas, conversaciones por usuario y memoria persistente. Está construida con HTML, CSS y JavaScript sin proceso de compilación; las rutas de `api/` se ejecutan como funciones serverless de Vercel.

## Despliegue en Vercel

1. Crea un proyecto en Supabase y ejecuta [`supabase/schema.sql`](supabase/schema.sql) desde **SQL Editor**.
2. En Supabase, habilita el proveedor de correo y contraseña en **Authentication → Providers → Email** y establece la URL de producción de Vercel como **Site URL** en **Authentication → URL Configuration**. Si la confirmación de correo está activa, los usuarios deberán confirmar su dirección antes de iniciar sesión.
3. Importa este proyecto en Vercel. En **Settings → Environment Variables**, añade:
   - `SUPABASE_URL` — **Project URL** de Supabase.
   - `SUPABASE_ANON_KEY` — clave pública heredada `anon`, o `SUPABASE_PUBLISHABLE_KEY` — clave pública publishable actual. No uses `service_role`.
   - `GROQ_API_KEY` — clave de Groq, utilizada solo en el servidor.
   - `GROQ_MODEL` — opcional; modelo predeterminado `openai/gpt-oss-120b`.
4. Añade las variables a cada entorno de Vercel que corresponda y despliega. No pongas prefijos `NEXT_PUBLIC_` a las claves ni las incluyas en el código del navegador.

Los tokens de sesión se guardan en cookies `HttpOnly`; Postgres aplica Row Level Security para que cada cuenta solo pueda acceder a sus conversaciones y memoria. La memoria se edita desde el perfil y se añade al contexto de las consultas enviadas a Groq. Se conservan las últimas 100 intervenciones de cada conversación.

## Desarrollo local

Usa `vercel dev` y configura `SUPABASE_URL`, una de `SUPABASE_ANON_KEY` o `SUPABASE_PUBLISHABLE_KEY`, y `GROQ_API_KEY` en el entorno local de Vercel. No publiques estas claves ni las guardes en el repositorio.

## Pruebas

Requiere Node.js 18 o posterior:

```bash
node --test
```