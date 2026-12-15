import { AsyncLocalStorage } from "node:async_hooks";

import { logger } from "../logger";

// Tunelore: "low" is for bulk work (history imports). It runs only when nothing
// else waits, and a 429 is handed back to the caller instead of sleeping the
// shared queue.
// A 429 with a long Retry-After (Spotify's daily quota answers with up to a day)
// blocks the client: every request fails at once until it ends, instead of the
// queue sleeping and every caller hanging.
export type RequestPriority = "low" | "normal" | "high";

/**
 * Tunelore: names the budget the requests made inside `run` count toward, so a
 * job can count only its own requests (the history import has its own hourly
 * budget). The name is read when a request is queued; token refreshes and
 * album/artist lookups made on the way count too.
 */
export const requestBudget = new AsyncLocalStorage<string>();

/**
 * Tunelore: requestBudget name of the history import's Spotify requests. Here
 * rather than with the import, so the Spotify client can recognise bulk work
 * without importing from the Tunelore layer.
 */
export const IMPORT_BUDGET = "import";

/** Tunelore: true while the caller runs under the history import's budget. */
export const isBulkImport = () => requestBudget.getStore() === IMPORT_BUDGET;

interface HttpClientRequestConfig {
  method: string;
  url: string;
  data?: any;
  /** Sent as-is instead of JSON `data` (Tunelore: playlist cover upload). */
  rawBody?: string;
  params?: Record<string, string>;
  headers?: Record<string, string>;
  priority?: RequestPriority;
  retry429MaxAttempts?: number;
  /**
   * Tunelore: send even while a long 429 blocks the client. For the login's
   * GET /me: a refused login costs one request, a blocked one locks people out.
   */
  ignoreBlock?: boolean;
}

interface HttpClientResponse<T> {
  status: number;
  statusText: string;
  data: T;
}

interface QueueItem<T = any> {
  config: HttpClientRequestConfig;
  /** Tunelore: the requestBudget this request was queued under. */
  budget?: string;
  resolve: (value: HttpClientResponse<T>) => void;
  reject: (reason?: unknown) => void;
  retry429AttemptCount: number;
}

interface QueueState {
  highPriorityQueue: QueueItem<any>[];
  normalPriorityQueue: QueueItem<any>[];
  lowPriorityQueue: QueueItem<any>[];
  isProcessingQueue: boolean;
  /** Tunelore: epoch ms until which a long 429 blocks every request. */
  blockedUntil: number;
  /** Tunelore: requests sent in the last 24 hours, oldest first. */
  sentAt: SentRequest[];
  /** Tunelore: the 429 that started the current (or last) block. */
  blockedBy: BlockCause | null;
  /** Tunelore: called when a long 429 starts a block (e.g. to persist it). */
  onBlock?: (cause: BlockCause, until: number) => void;
  /** Tunelore: called for each sent request (e.g. to persist a budget's count). */
  onSent?: (sent: SentRequest) => void;
}

/** Tunelore: one sent request; `budget` names the job that queued it. */
export interface SentRequest {
  at: number;
  budget?: string;
  path: string;
}

/** Tunelore: the request whose long 429 blocked the client. */
export interface BlockCause {
  at: number;
  path: string;
  /** requestBudget of the request: the job that sent it, "other" if none. */
  source: string;
  retryAfterMs: number;
}

/** Tunelore: Spotify ids in paths are replaced, so the same endpoint groups together. */
export function normalizePath(pathname: string): string {
  return pathname.replace(/\/[A-Za-z0-9]{22}(?=\/|$)/g, "/:id");
}

export class HttpError extends Error {
  public readonly status: number;
  public readonly statusText: string;
  public readonly body: string;
  /** Tunelore: the Retry-After of a 429 handed back to a low-priority caller. */
  public readonly retryAfterMs?: number;

  constructor(options: {
    status: number;
    statusText: string;
    body: string;
    retryAfterMs?: number;
  }) {
    super(
      `HTTP error! status: ${options.status}, statusText: ${options.statusText}, body: ${options.body}`,
    );
    this.status = options.status;
    this.statusText = options.statusText;
    this.body = options.body;
    this.retryAfterMs = options.retryAfterMs;
  }
}

const DEFAULT_RETRY_429_MAX_ATTEMPTS = 5;
const DEFAULT_RETRY_AFTER_MS = 1000;
// Tunelore: the queue is shared by every user, so one hung request would
// stall all Spotify calls.
const REQUEST_TIMEOUT_MS = 30_000;
// Tunelore: longer Retry-After values block the client instead of sleeping the queue.
export const MAX_QUEUE_WAIT_MS = 60_000;
const SENT_WINDOW_MS = 24 * 60 * 60 * 1000;

function createQueueState(): QueueState {
  return {
    highPriorityQueue: [],
    normalPriorityQueue: [],
    lowPriorityQueue: [],
    isProcessingQueue: false,
    blockedUntil: 0,
    sentAt: [],
    blockedBy: null,
  };
}

function pruneSent(state: QueueState, now: number) {
  const from = now - SENT_WINDOW_MS;
  let drop = 0;
  while (drop < state.sentAt.length && state.sentAt[drop]!.at <= from) {
    drop += 1;
  }
  if (drop > 0) state.sentAt.splice(0, drop);
}

/**
 * Tunelore: requests sent within the last `windowMs` (at most 24 hours); with
 * `budget`, only those queued under that requestBudget.
 */
function sentWithin(
  state: QueueState,
  windowMs: number,
  budget?: string,
  now = Date.now(),
) {
  pruneSent(state, now);
  const from = now - windowMs;
  return state.sentAt.filter(
    (s) => s.at > from && (budget === undefined || s.budget === budget),
  ).length;
}

export class QueuedHttpClientFactory {
  private readonly queueState: QueueState = createQueueState();

  constructor(
    private readonly options: {
      baseURL: string;
      headers: Record<string, string>;
    },
  ) {}

  createClient(headers: Record<string, string>) {
    const mergedHeaders = { ...this.options.headers, ...headers };
    return new QueuedHttpClient(
      this.options.baseURL,
      mergedHeaders,
      this.queueState,
    );
  }

  /** Tunelore: requests this provider sent within the last `windowMs`. */
  sentWithin(windowMs: number, budget?: string) {
    return sentWithin(this.queueState, windowMs, budget);
  }

  /** Tunelore: ms until a long 429 stops blocking requests; 0 when not blocked. */
  blockedForMs() {
    return Math.max(0, this.queueState.blockedUntil - Date.now());
  }

  /** Tunelore: the 429 that started the current or last block. */
  blockCause(): BlockCause | null {
    return this.queueState.blockedBy;
  }

  /** Tunelore: restores a block saved before a restart. */
  restoreBlock(until: number, cause: BlockCause | null) {
    if (until <= Date.now()) return;
    this.queueState.blockedUntil = Math.max(
      this.queueState.blockedUntil,
      until,
    );
    this.queueState.blockedBy = cause;
  }

  /** Tunelore: called when a long 429 starts a block. */
  onBlock(listener: (cause: BlockCause, until: number) => void) {
    this.queueState.onBlock = listener;
  }

  /** Tunelore: called for each sent request; keep it cheap, it runs on every send. */
  onSent(listener: (sent: SentRequest) => void) {
    this.queueState.onSent = listener;
  }

  /**
   * Tunelore: adds requests sent before a restart, so the sliding-window
   * budgets (sentWithin) count them.
   */
  restoreSent(sent: SentRequest[]) {
    if (sent.length === 0) return;
    this.queueState.sentAt.push(...sent);
    this.queueState.sentAt.sort((a, b) => a.at - b.at);
    pruneSent(this.queueState, Date.now());
  }

  /** Tunelore: requests sent within `windowMs`, counted by `key`. */
  sentBy(windowMs: number, key: (s: SentRequest) => string) {
    pruneSent(this.queueState, Date.now());
    const from = Date.now() - windowMs;
    const counts: Record<string, number> = {};
    for (const sent of this.queueState.sentAt) {
      if (sent.at <= from) continue;
      const k = key(sent);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    return counts;
  }
}

export class QueuedHttpClient {
  constructor(
    private readonly baseURL: string,
    private readonly headers: Record<string, string>,
    private readonly queueState: QueueState = createQueueState(),
  ) {}

  /** Tunelore: requests this client's queue sent within the last `windowMs`. */
  sentWithin(windowMs: number, budget?: string) {
    return sentWithin(this.queueState, windowMs, budget);
  }

  request<T = any>(
    config: HttpClientRequestConfig,
  ): Promise<HttpClientResponse<T>> {
    return new Promise<HttpClientResponse<T>>((resolve, reject) => {
      const queueItem: QueueItem<T> = {
        config: {
          ...config,
          headers: { ...this.headers, ...config.headers },
          url: config.url.startsWith("http")
            ? config.url
            : this.baseURL + config.url,
        },
        budget: requestBudget.getStore(),
        resolve,
        reject,
        retry429AttemptCount: 0,
      };

      this.enqueue(queueItem);

      this.processQueue();
    });
  }

  get<T = any>(url: string, config?: Partial<HttpClientRequestConfig>) {
    return this.request<T>({ ...config, method: "get", url });
  }

  delete<T = any>(url: string, config?: Partial<HttpClientRequestConfig>) {
    return this.request<T>({ ...config, method: "delete", url });
  }

  head<T = any>(url: string, config?: Partial<HttpClientRequestConfig>) {
    return this.request<T>({ ...config, method: "head", url });
  }

  options<T = any>(url: string, config?: Partial<HttpClientRequestConfig>) {
    return this.request<T>({ ...config, method: "options", url });
  }

  post<T = any>(url: string, config?: Partial<HttpClientRequestConfig>) {
    return this.request<T>({ ...config, method: "post", url });
  }

  put<T = any>(url: string, config?: Partial<HttpClientRequestConfig>) {
    return this.request<T>({ ...config, method: "put", url });
  }

  patch<T = any>(url: string, config?: Partial<HttpClientRequestConfig>) {
    return this.request<T>({ ...config, method: "patch", url });
  }

  private processQueue() {
    if (this.queueState.isProcessingQueue) {
      return;
    }

    const next = this.dequeueNext();
    if (!next) {
      return;
    }

    this.queueState.isProcessingQueue = true;

    this.execute(next)
      .catch((error) => {
        next.reject(error);
      })
      .finally(() => {
        this.queueState.isProcessingQueue = false;
        this.processQueue();
      });
  }

  private async execute<T = any>(queueItem: QueueItem<T>) {
    const url = new URL(queueItem.config.url);

    if (queueItem.config.params) {
      Object.entries(queueItem.config.params).forEach(([key, value]) => {
        url.searchParams.append(key, value);
      });
    }

    const payload: RequestInit = {
      method: queueItem.config.method,
      headers: queueItem.config.headers,
      body:
        queueItem.config.rawBody ??
        (queueItem.config.data
          ? JSON.stringify(queueItem.config.data)
          : undefined),
      credentials: "include",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    };

    const blockedMs = this.queueState.blockedUntil - Date.now();
    if (blockedMs > 0 && !queueItem.config.ignoreBlock) {
      throw new HttpError({
        status: 429,
        statusText: "Too Many Requests",
        body: "blocked by an earlier 429",
        retryAfterMs: blockedMs,
      });
    }

    const sent: SentRequest = {
      at: Date.now(),
      budget: queueItem.budget,
      path: normalizePath(url.pathname),
    };
    this.queueState.sentAt.push(sent);
    try {
      this.queueState.onSent?.(sent);
    } catch {
      // Counting the request elsewhere is best effort.
    }
    const response = await fetch(url, payload);

    if (!response.ok) {
      const text = await response.text();

      if (response.status !== 429) {
        throw new HttpError({
          status: response.status,
          statusText: response.statusText,
          body: text,
        });
      }

      const retryAfterMs = this.parseRetryAfterHeader(response);
      const path = new URL(queueItem.config.url).pathname;

      if (retryAfterMs > MAX_QUEUE_WAIT_MS) {
        this.queueState.blockedUntil = Math.max(
          this.queueState.blockedUntil,
          Date.now() + retryAfterMs,
        );
        this.queueState.blockedBy = {
          at: Date.now(),
          path: normalizePath(path),
          source: queueItem.budget ?? "other",
          retryAfterMs,
        };
        try {
          this.queueState.onBlock?.(
            this.queueState.blockedBy,
            this.queueState.blockedUntil,
          );
        } catch {
          // Persisting the block is best effort.
        }
        logger.warn(
          `[spotify] 429 on ${path}, all Spotify calls fail for ${Math.ceil(retryAfterMs / 1000)} s (until ${new Date(this.queueState.blockedUntil).toISOString()})`,
        );
        throw new HttpError({
          status: response.status,
          statusText: response.statusText,
          body: text,
          retryAfterMs,
        });
      }

      if (queueItem.config.priority === "low") {
        throw new HttpError({
          status: response.status,
          statusText: response.statusText,
          body: text,
          retryAfterMs,
        });
      }

      const maxAttempts =
        queueItem.config.retry429MaxAttempts ?? DEFAULT_RETRY_429_MAX_ATTEMPTS;

      if (queueItem.retry429AttemptCount >= maxAttempts) {
        throw new HttpError({
          status: response.status,
          statusText: response.statusText,
          body: text,
        });
      }

      queueItem.retry429AttemptCount += 1;
      this.requeue(queueItem);

      logger.warn(
        `[spotify] 429 on ${path}, all Spotify calls wait ${Math.ceil(retryAfterMs / 1000)} s (attempt ${queueItem.retry429AttemptCount}/${maxAttempts})`,
      );
      await this.sleep(retryAfterMs);
      // Tunelore: the requeued item is resolved by its next attempt. Going on
      // would read the consumed body again and reject the caller.
      return;
    }

    // Tunelore: some writes (e.g. PUT /playlists/{id}) answer with an empty body.
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    queueItem.resolve({
      data,
      status: response.status,
      statusText: response.statusText,
    });
  }

  private queueOf(queueItem: QueueItem<any>) {
    if (queueItem.config.priority === "high") {
      return this.queueState.highPriorityQueue;
    }
    if (queueItem.config.priority === "low") {
      return this.queueState.lowPriorityQueue;
    }
    return this.queueState.normalPriorityQueue;
  }

  private requeue(queueItem: QueueItem<any>) {
    this.queueOf(queueItem).unshift(queueItem);
  }

  private enqueue(queueItem: QueueItem<any>) {
    this.queueOf(queueItem).push(queueItem);
  }

  private dequeueNext() {
    return (
      this.queueState.highPriorityQueue.shift() ??
      this.queueState.normalPriorityQueue.shift() ??
      this.queueState.lowPriorityQueue.shift()
    );
  }

  private parseRetryAfterHeader(response: Response) {
    const retryAfter = response.headers.get("retry-after");
    if (!retryAfter) {
      return DEFAULT_RETRY_AFTER_MS;
    }

    const retryAfterValue = Array.isArray(retryAfter)
      ? retryAfter[0]
      : retryAfter;

    const retryAfterAsNumber = Number(retryAfterValue);
    if (!Number.isNaN(retryAfterAsNumber)) {
      return Math.max(0, retryAfterAsNumber * 1000);
    }

    const retryAtTimestamp = Date.parse(retryAfterValue);
    if (Number.isNaN(retryAtTimestamp)) {
      return DEFAULT_RETRY_AFTER_MS;
    }

    return Math.max(0, retryAtTimestamp - Date.now());
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  }
}
