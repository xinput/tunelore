// Import uploads go through the Cloudflare tunnel, which rejects request bodies over 100 MB.
// A full extended history export is bigger than that as JSON, so files are gzipped first
// (about a tenth of the size); the server unpacks them. Browsers without CompressionStream
// send the file as is.
export async function gzipFile(file: File): Promise<File> {
  if (typeof CompressionStream === "undefined") {
    return file;
  }
  const stream = file.stream().pipeThrough(new CompressionStream("gzip"));
  const blob = await new Response(stream).blob();
  return new File([blob], `${file.name}.gz`, { type: "application/gzip" });
}
