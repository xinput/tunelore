import { readFile } from "fs/promises";
import { promisify } from "util";
import { gunzip } from "zlib";

const gunzipAsync = promisify(gunzip);

/**
 * The most one unpacked import file may hold. Uploads are capped at 20 MB
 * packed; without a cap on the unpacked size a gzip bomb fills the memory.
 */
export const MAX_IMPORT_FILE_BYTES = 512 * 1024 * 1024;

// The client gzips import files before upload (a full extended history export is over the
// 100 MB request limit of the Cloudflare tunnel otherwise). Plain JSON files still work.
export async function readImportFile(
  path: string,
  maxBytes = MAX_IMPORT_FILE_BYTES,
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
