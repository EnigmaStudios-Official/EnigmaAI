# EnigmaAI

Una interfaz de conversación en español, con tema oscuro y acentos rojos, conectada a Groq. Está construida con HTML, CSS y JavaScript sin proceso de compilación; `/api/chat` se ejecuta como una función serverless de Vercel.

## Despliegue en Vercel

1. Importa este proyecto en Vercel.
2. En **Settings → Environment Variables**, añade `GROQ_API_KEY` con tu clave de Groq. La clave se utiliza únicamente en el servidor y no debe llevar el prefijo `NEXT_PUBLIC_` ni incluirse en el código del navegador.
3. Opcionalmente, configura `GROQ_MODEL` para elegir otro modelo disponible en tu cuenta. El modelo predeterminado es `openai/gpt-oss-120b`.
4. Despliega el proyecto.

## Desarrollo local

Usa `vercel dev` para probar también la función `/api/chat` en local y configura `GROQ_API_KEY` en el entorno local de Vercel. No publiques la clave ni la guardes en el repositorio.

## Pruebas

Requiere Node.js 18 o posterior:

```bash
node --test
```