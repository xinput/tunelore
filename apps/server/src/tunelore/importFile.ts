import { readFile } from "fs/promises";
import { promisify } from "util";
import { gunzip } from "zlib";

const gunzipAsync = promisify(gunzip);

// The client gzips import files before upload (a full extended history export is over the
// 100 MB request limit of the Cloudflare tunnel otherwise). Plain JSON files still work.
export async function readImportFile(path: string) {
  const content = await readFile(path);
  if (content[0] === 0x1f && content[1] === 0x8b) {
    return (await gunzipAsync(content)).toString();
  }
  return content.toString();
}
