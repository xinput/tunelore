const DUPLICATE_KEY = 11000;

type WriteErrorLike = { code?: number; err?: { code?: number } };

/**
 * Whether an unordered insertMany failed only on documents that exist already.
 * Matches by name rather than instanceof: mongoose may bundle its own copy of
 * the mongodb driver, so the class identity is not reliable.
 */
export function isOnlyDuplicateKeys(e: unknown): boolean {
  if (!(e instanceof Error) || e.name !== "MongoBulkWriteError") {
    return false;
  }
  const raw = (e as { writeErrors?: WriteErrorLike | WriteErrorLike[] })
    .writeErrors;
  const errors = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return (
    errors.length > 0 &&
    errors.every((w) => (w.code ?? w.err?.code) === DUPLICATE_KEY)
  );
}
