import { logger } from "../../tools/logger";

/**
 * Run work after the response without awaiting it. The server has no
 * unhandledRejection handler, so a failure must never escape.
 */
export function inBackground(label: string, job: () => Promise<unknown>): void {
  Promise.resolve()
    .then(job)
    .catch((e) => logger.error(`[tunelore] Background job ${label} failed`, e));
}
