# Nim de Fósforos (3 · 5 · 7) Multijugador

Juego de ingenio **Nim** en modo *misère* (3 filas con 3, 5 y 7 palitos de fósforo) construido con **Phaser**, **Express** y **Socket.IO**.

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

## Requisitos y ejecución

```bash
npm install
npm start
```

Luego abre `http://localhost:3030` en tu navegador (puedes configurar el puerto con la variable de entorno `PORT`).

## Pruebas

```bash
npm test
```
