// Reads the email that PGP/MIME hides inside an encrypted message.
import PostalMime from 'postal-mime';
import { toBase64 } from './bytes.js';

const MIME_START = /^(Content-Type|MIME-Version|Content-Transfer-Encoding|Content-Disposition|Subject|From|To|Date):/i;

// A decrypted PGP/MIME payload is a MIME entity: it starts with headers.
// Anything else (a photo, a PDF) is just a file.
export function looksLikeMime(bytes, name = '') {
  if (/^encrypted\.asc$/i.test(name)) return true;
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 256));
  return MIME_START.test(head);
}

const format = (a) => (a && a.address ? (a.name ? `${a.name} <${a.address}>` : a.address) : '');

export async function parseMime(bytes) {
  const email = await PostalMime.parse(bytes);
  return {
    subject: email.subject || '',
    from: format(email.from),
    to: (email.to || []).map(format).filter(Boolean),
    cc: (email.cc || []).map(format).filter(Boolean),
    date: email.date || '',
    text: email.text || '',
    html: email.html || '',
    attachments: (email.attachments || []).map((a) => ({
      filename: a.filename || 'attachment',
      mimeType: a.mimeType || 'application/octet-stream',
      data: toBase64(new Uint8Array(a.content)),
    })),
  };
}
