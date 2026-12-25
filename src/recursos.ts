/** Lee un archivo de la app, esté en el servidor o incrustado en el HTML de un solo archivo. */
export async function leerRecurso(url: string): Promise<Uint8Array<ArrayBuffer>> {
  if (url.startsWith('data:')) {
    // Algunas páginas no dejan usar fetch con data:
    const texto = atob(url.slice(url.indexOf(',') + 1));
    return Uint8Array.from(texto, (c) => c.charCodeAt(0));
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se ha podido cargar ${url} (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Lo mismo, para un archivo comprimido con gzip. */
export async function leerComprimido(url: string): Promise<ArrayBuffer> {
  const datos = await leerRecurso(url);
  // Algunos servidores lo entregan ya descomprimido
  if (datos[0] !== 0x1f || datos[1] !== 0x8b) return datos.buffer;
  return new Response(new Blob([datos]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
