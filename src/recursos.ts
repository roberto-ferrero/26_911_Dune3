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
