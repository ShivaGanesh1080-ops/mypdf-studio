// Word, Excel and PowerPoint need the FastAPI converter in /backend.
// Locally it is reached through the dev proxy. For a hosted one, set VITE_API_URL at build time
// and add its address to connect-src in vercel.json.
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const host = new URL(API || '.', document.baseURI);
export const converterHost = host.host;
export const converterIsRemote = !!API && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host.hostname);

const fail = (message) => Object.assign(new Error(message), { friendly: true });
let healthy;
async function ready() {
  if (healthy) return;
  try {
    const r = await fetch(`${API}/api/health`, { signal: AbortSignal.timeout(6000) });
    healthy = r.ok && (r.headers.get('content-type') || '').includes('json');
  } catch {
    healthy = false;
  }
  if (!healthy)
    throw fail(
      "Word, Excel and PowerPoint need the MyPDF converter, which isn't running. Save the document as PDF, then drop it here.",
    );
}
async function convert(route, file) {
  await ready();
  const form = new FormData();
  form.append('file', file);
  const r = await fetch(`${API}/api/convert/${route}`, { method: 'POST', body: form });
  if (!r.ok) throw fail(`${file.name} could not be converted. Save it as PDF and try that.`);
  return r.blob();
}
export async function officeToPdf(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  const route = ext.startsWith('doc') ? 'docx' : ext.startsWith('ppt') ? 'pptx' : 'excel';
  return new Uint8Array(await (await convert(`${route}-to-pdf`, file)).arrayBuffer());
}
export const pdfToWord = (file) => convert('pdf-to-docx', file);
