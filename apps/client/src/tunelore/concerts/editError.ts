import { isAxiosError } from "axios";

export const NOT_OWNER = "Only the person who added this concert can edit it.";

/** Message for a failed change to a concert; 403 means someone else added it. */
export function editErrorMessage(e: unknown, fallback: string): string {
  const status = isAxiosError(e) ? e.response?.status : undefined;
  return status === 403 ? NOT_OWNER : fallback;
}
