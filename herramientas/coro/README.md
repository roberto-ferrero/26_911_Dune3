# Coro provisional

`src/musica/coro.mp3` es lo que suena mientras no se elige una grabación. Es una pieza propia, generada por `coro.ts`
con osciladores y una reverberación sintética: no contiene ninguna grabación ni la música de Tallis.

Para rehacerlo, con `npm run dev` en marcha, ejecuta en la consola del navegador
`(await import('/herramientas/coro/coro.ts')).cantar()`, que devuelve un WAV, y conviértelo a MP3 de 96 kbps.
