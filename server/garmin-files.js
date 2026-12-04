// Unpacks the activity file Garmin hands out: a ZIP holding a FIT, or the FIT itself.
import { listZip, entryData } from '../public/apple-health.js';

const MAX_BYTES = 60 * 1024 * 1024;

export async function fitBytes(buffer) {
  if (buffer.subarray(8, 12).toString() === '.FIT') return new Uint8Array(buffer);
  const zip = new Blob([buffer]);
  const entry = (await listZip(zip)).find((e) => /\.fit$/i.test(e.name));
  if (!entry || entry.uncomp > MAX_BYTES) return null;
  const { raw, method } = await entryData(zip, entry);
  const stream = method === 8 ? raw.stream().pipeThrough(new DecompressionStream('deflate-raw')) : raw.stream();
  const chunks = [];
  let size = 0;
  // The size in the archive's index is only a claim, so count what actually comes out.
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}
