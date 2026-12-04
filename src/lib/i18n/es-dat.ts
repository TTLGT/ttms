/*
 * The Spanish for Post to DAT (2026-12-04) — the card on the load, the
 * Approvals block and the "On DAT" tag. See src/types/datPost.ts.
 *
 * The same rules as es.ts: keyed by the English exactly as shown, written by
 * hand, `tú` throughout, buttons as infinitives. Words the dictionary already
 * had (Change, Copy, Origin, Commodity…) are not repeated here. DAT's own
 * terms (RGN, Rate/Trip, Reference ID) stay in English inside the Spanish,
 * because that is what DAT's form says.
 */

export const ES_DAT: Record<string, string> = {
  // ── The card ─────────────────────────────────────────────────────────────
  'Post to DAT': 'Publicar en DAT',
  'Post it again': 'Publicarla de nuevo',
  'TTMS fills in the template from this load. Check it, pick the truck types, and dispatch gets the request':
    'TTMS llena la plantilla con los datos de esta carga. Revísala, elige los tipos de camión y despacho recibe la solicitud.',
  'Take it down': 'Bajarla',
  'Copy for WhatsApp': 'Copiar para WhatsApp',
  'Ask to take it down': 'Pedir que la bajen',
  'Answer by changing the request': 'Responder cambiando la solicitud',
  'Change the dates': 'Cambiar las fechas',
  'Yes, still needed': 'Sí, todavía se necesita',
  'This load has a carrier now (or it ended), and the post is still on DAT':
    'Esta carga ya tiene transportista (o terminó), y la publicación sigue en DAT.',
  'Dispatch needs more information:': 'Despacho necesita más información:',
  'Note to dispatch (optional)': 'Nota para despacho (opcional)',

  // ── Statuses and the tag ─────────────────────────────────────────────────
  'Waiting for dispatch': 'Esperando a despacho',
  'On DAT': 'En DAT',
  'Update asked': 'Cambio pedido',
  'Dispatch needs info': 'Despacho necesita información',
  'Take-down asked': 'Pidieron bajarla',
  'Off DAT': 'Fuera de DAT',
  'Covered, take it down': 'Cubierta, bájala',
  'On DAT · take it down': 'En DAT · bájala',

  // ── Dispatch's side ──────────────────────────────────────────────────────
  'Updated on DAT': 'Actualizada en DAT',
  'Already posted, all of them': 'Ya publicadas, todas',
  'Need info': 'Falta información',
  'Taken down from DAT': 'Bajada de DAT',
  'Copy and next': 'Copiar y seguir',
  'Show every line': 'Mostrar todas las líneas',
  'Only what changed': 'Solo lo que cambió',
  'Lines that changed': 'Líneas que cambiaron',
  'For DAT, in its order': 'Para DAT, en su orden',
  'What do you need to know? e.g. which trailer, exact width':
    '¿Qué necesitas saber? p. ej. qué tráiler, el ancho exacto',

  // ── The form ─────────────────────────────────────────────────────────────
  'Start from one of your earlier posts': 'Empezar con una de tus publicaciones anteriores',
  '— No, use this load —': '— No, usar esta carga —',
  'from the load': 'de la carga',
  'Pickup earliest': 'Recogida más temprana',
  'Pickup latest (empty = same day)': 'Recogida más tarde (vacío = el mismo día)',
  'Truck types — one post each': 'Tipos de camión: una publicación por cada uno',
  'Full or partial': 'Completa o parcial',
  'Full': 'Completa',
  'Reference ID': 'Reference ID',
  'EXT': 'EXT',
  'Comments (TWIC, sizes, anything the truck must know)': 'Comentarios (TWIC, medidas, lo que el camión deba saber)',
  'Rate/Trip — what we offer the truck': 'Rate/Trip: lo que le ofrecemos al camión',
  'What changed': 'Qué cambió',
  'Dispatch will see only this': 'Despacho verá solo esto',
  'I already put this on DAT myself': 'Ya la publiqué yo en DAT',
  'Ask for an update': 'Pedir el cambio',
  'Your name or initials': 'Tu nombre o iniciales',
  'From the quote’s carrier pay. Change it if you need to': 'Del pago al transportista de la cotización. Cámbialo si lo necesitas.',
  'Comments always start with your extension. Ask HR to add it to your profile and it will fill in by itself next time':
    'Los comentarios siempre empiezan con tu extensión. Pide a RR. HH. que la agregue a tu perfil y la próxima vez se llenará sola.',
  'Save as posted': 'Guardar como publicada',
  'e.g. please increase the rate': 'p. ej. por favor sube la tarifa',
  'e.g. please one post for RGN and one for SD': 'p. ej. por favor una publicación para RGN y otra para SD',

  // ── Approvals ────────────────────────────────────────────────────────────
  'Your DAT posts': 'Tus publicaciones en DAT',
  'Loads brokers asked to post on DAT, changes to posts already up, and covered loads still on DAT. Open one to copy its lines into DAT':
    'Cargas que los brókers pidieron publicar en DAT, cambios a publicaciones ya hechas y cargas cubiertas que siguen en DAT. Abre una para copiar sus líneas a DAT.',
  'Where each load you asked to post on DAT stands': 'En qué va cada carga que pediste publicar en DAT.',
  'New post': 'Publicación nueva',
  'Pickup date passed': 'Ya pasó la fecha de recogida',
  'Hide the ones off DAT': 'Ocultar las que están fuera de DAT',
};
