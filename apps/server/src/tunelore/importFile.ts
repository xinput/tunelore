import { readFile } from "fs/promises";
import { promisify } from "util";
import { gunzip } from "zlib";

const gunzipAsync = promisify(gunzip);

/**
 * The most the unpacked files of one import may hold together. Uploads are
 * capped at 20 MB each packed; without a cap on the unpacked size a few gzip
 * bombs fill the memory.
 */
export const MAX_IMPORT_BYTES = 512 * 1024 * 1024;

// The client gzips import files before upload (a full extended history export is over the
// 100 MB request limit of the Cloudflare tunnel otherwise). Plain JSON files still work.
export async function readImportFile(
  path: string,
  maxBytes = MAX_IMPORT_BYTES,
) {
  const content = await readFile(path);
  if (content[0] === 0x1f && content[1] === 0x8b) {
    try {
      return (
        await gunzipAsync(content, { maxOutputLength: maxBytes })
      ).toString();
    } catch (e) {
      if ((e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") {
        throw new Error(
          `Import file ${path} unpacks to more than ${maxBytes} bytes`,
        );
      }
      throw e;
    }
  }
  return content.toString();
}

/**
 * The entries of all files of an import. One file at a time, so only one
 * unpacked text is in memory, and together they stay below `maxBytes`.
 */
export async function readImportEntries(
  paths: string[],
  maxBytes = MAX_IMPORT_BYTES,
): Promise<unknown[]> {
  const entries: unknown[] = [];
  let left = maxBytes;
  for (const path of paths) {
    const text = await readImportFile(path, Math.max(1, left));
    left -= Buffer.byteLength(text);
    if (left < 0) {
      throw new Error(`Import files unpack to more than ${maxBytes} bytes`);
    }
    const content: unknown = JSON.parse(text);
    if (!Array.isArray(content)) {
      throw new Error(`Import file ${path} is not a list`);
    }
    for (const entry of content) entries.push(entry);
  }
  return entries;
}
