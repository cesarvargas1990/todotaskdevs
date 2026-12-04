const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Texto visible de un fragmento HTML, sin etiquetas ni espacios sobrantes. */
export const detailText = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/\s+/g, ' ').trim();

/** El detalle está vacío si no tiene texto visible ni imágenes incrustadas. */
export const isDetailEmpty = (html: string) => !/<img\b/i.test(html) && detailText(html) === '';

/** Nota automática que referencia los adjuntos cuando el usuario no escribió detalle. */
export const attachmentNote = (names: string[]) => {
  if (!names.length) return '';
  if (names.length === 1) return `<p>Ver archivo adjunto: <strong>${escapeHtml(names[0])}</strong></p>`;
  return `<p>Ver archivos adjuntos:</p><ul>${names.map(name => `<li>${escapeHtml(name)}</li>`).join('')}</ul>`;
};

export const DETAIL_REQUIRED_MESSAGE = 'El detalle es obligatorio: escribe una descripción o carga un adjunto.';
