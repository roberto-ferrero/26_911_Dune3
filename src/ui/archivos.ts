declare global {
  interface Window {
    claude?: { use(n: 'downloads'): Promise<{ save(f: { filename: string; data: Blob }): Promise<unknown> } | null> };
  }
}

/** Descarga un archivo y avisa en `estado` si no se puede. */
export async function descargar(data: Blob, filename: string, estado: HTMLElement) {
  try {
    if (window.claude) {
      // Publicada como artefacto, la página no puede iniciar descargas por su cuenta.
      const descargas = await window.claude.use('downloads');
      if (!descargas) { estado.textContent = 'Esta vista no permite descargar archivos.'; return; }
      await descargas.save({ filename, data });
      return;
    }
    const url = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch {
    estado.textContent = 'No se ha guardado el archivo.';
  }
}

export const descargarJson = (datos: unknown, nombre: string, estado: HTMLElement) =>
  descargar(new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' }), nombre, estado);

export function pedirArchivo(tipo: string, leer: (f: File) => void) {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = tipo;
  i.addEventListener('change', () => { if (i.files?.[0]) leer(i.files[0]); });
  i.click();
}
