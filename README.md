# Nim de Fósforos (3 · 5 · 7) Multijugador

Juego de ingenio **Nim** en modo *misère* (3 filas con 3, 5 y 7 palitos de fósforo) construido con **Phaser**, **Express** y **Socket.IO**, compatible con despliegue serverless en **Vercel**.

## Reglas

- Hay 3 filas con **3**, **5** y **7** fósforos.
- En cada turno, el jugador retira **1 o más fósforos de una sola fila**.
- Quien se queda con el último fósforo al final, **pierde**.

## Modos de juego

- **Multijugador en línea**:
  - **Partida Rápida** (emparejamiento automático).
  - **Sala Privada** con código y enlace compartible (`?room=CODIGO`).
  - Vista previa en tiempo real de la selección del rival y botón de revancha.
- **CPU Casual / CPU Experto** (estrategia óptima de Nim *misère*).
- **2 Jugadores Local** en el mismo dispositivo.

## Ejecución local

```bash
npm install
npm start
```

Luego abre `http://localhost:3030` en tu navegador (puedes configurar el puerto con la variable de entorno `PORT`).

## Despliegue en Vercel

1. Importa el repositorio `Hectocor/NIM_MULTI` en [Vercel](https://vercel.com/new) (Framework Preset: **Other**; el proyecto ya incluye `vercel.json` y `api/index.js`).
2. **Recomendado para multijugador en línea multi-instancia**: conecta **Upstash Redis** desde el **Vercel Marketplace** (`Storage` → `Upstash Redis`) al proyecto para que Vercel inyecte automáticamente `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`.
   - Si no conectas Redis, los modos **CPU**, **2 Jugadores Local** y las salas en una misma instancia funcionan con respaldo en memoria.
   - En Vercel, el cliente detecta el modo serverless (`/api/health` → `realtime: "http-polling"`) y usa las rutas REST `/api/*` con sincronización automática sin depender de WebSockets persistentes ni perder archivos estáticos en `public/**`.

## Pruebas

```bash
npm test
```
