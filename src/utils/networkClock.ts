import { resolveAsset } from './assets';

const MIN_VALID_EPOCH_MS = 1_700_000_000_000;
const DEFAULT_INITIAL_TIMEOUT_MS = 4_000;
const DEFAULT_FOLLOWUP_TIMEOUT_MS = 800;
const DEFAULT_MAX_PROBES = 4;
const DEFAULT_PROBE_GAP_MS = 180;
const DATE_FALLBACK_TOTAL_BUDGET_MS = 3_600;
const DATE_FALLBACK_PER_REQUEST_MAX_MS = 1_500;

export interface NetworkClockSample {
  offsetMs: number;
  rttMs: number;
  syncedAt: number;
  source: 'api' | 'date';
}

export interface ClockBurstPlan {
  remainingProbes?: number;
  probeGapMs?: number;
  followUpTimeoutMs?: number;
}

export interface ClockBurstOptions {
  maxProbes?: number;
  probeGapMs?: number;
  initialTimeoutMs?: number;
  followUpTimeoutMs?: number;
  onFirstSample?: (sample: NetworkClockSample) => ClockBurstPlan | void;
  onBetterSample?: (sample: NetworkClockSample) => void;
}

function createAbortError(): DOMException {
  return new DOMException('校时请求已取消', 'AbortError');
}

function createTimedSignal(parentSignal: AbortSignal, timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();

  if (parentSignal.aborted) {
    controller.abort();
  } else {
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timerId = window.setTimeout(() => controller.abort(), timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timerId);
      parentSignal.removeEventListener('abort', onParentAbort);
    },
  };
}

function waitAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal.aborted) return Promise.reject(createAbortError());

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timerId);
      reject(createAbortError());
    };
    const timerId = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchSingleApiSample(
  parentSignal: AbortSignal,
  timeoutMs: number,
): Promise<NetworkClockSample | null> {
  if (parentSignal.aborted) throw createAbortError();

  const { signal, cleanup } = createTimedSignal(parentSignal, timeoutMs);
  const t0 = performance.now();
  try {
    const response = await fetch(resolveAsset('api/time'), {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    });
    const t1 = performance.now();
    if (!response.ok) return null;

    const rttMs = Math.max(0, t1 - t0);
    const headerRaw = response.headers.get('X-Server-Time-Ms');
    const headerMs = headerRaw ? Number(headerRaw) : Number.NaN;
    if (Number.isFinite(headerMs) && headerMs >= MIN_VALID_EPOCH_MS) {
      void response.body?.cancel();
      return {
        offsetMs: headerMs - (t0 + t1) / 2,
        rttMs,
        syncedAt: t1,
        source: 'api',
      };
    }

    const contentType = response.headers.get('Content-Type') ?? '';
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as { now?: unknown };
      const bodyMs = typeof payload?.now === 'number' ? payload.now : Number.NaN;
      if (Number.isFinite(bodyMs) && bodyMs >= MIN_VALID_EPOCH_MS) {
        return {
          offsetMs: bodyMs - (t0 + t1) / 2,
          rttMs,
          syncedAt: t1,
          source: 'api',
        };
      }
    }

    return null;
  } catch {
    if (parentSignal.aborted) throw createAbortError();
    return null;
  } finally {
    cleanup();
  }
}

async function fetchDateHeaderSample(
  parentSignal: AbortSignal,
  timeoutMs: number,
): Promise<NetworkClockSample | null> {
  const deadline = performance.now() + Math.min(timeoutMs, DATE_FALLBACK_TOTAL_BUDGET_MS);

  for (const url of [resolveAsset('favicon.png'), resolveAsset('404.html')]) {
    for (const method of ['HEAD', 'GET'] as const) {
      if (parentSignal.aborted) throw createAbortError();

      const remainingBudgetMs = Math.floor(deadline - performance.now());
      if (remainingBudgetMs < 200) return null;

      const reqTimeoutMs = Math.min(remainingBudgetMs, DATE_FALLBACK_PER_REQUEST_MAX_MS);
      const { signal, cleanup } = createTimedSignal(parentSignal, reqTimeoutMs);
      const t0 = performance.now();
      let shouldSkipGetForUrl = false;
      try {
        const response = await fetch(url, { method, cache: 'no-store', signal });
        const t1 = performance.now();
        const dateHeader = response.headers.get('Date');
        const ageRaw = response.headers.get('Age');
        void response.body?.cancel();

        const serverDateMs = dateHeader ? Date.parse(dateHeader) : Number.NaN;
        const parsedAgeSec = ageRaw !== null && ageRaw.trim() !== '' ? Number(ageRaw) : 0;
        const ageMs =
          Number.isFinite(parsedAgeSec) && parsedAgeSec > 0 ? parsedAgeSec * 1000 : 0;
        const adjustedServerMs = serverDateMs + ageMs;

        if (Number.isFinite(adjustedServerMs) && adjustedServerMs >= MIN_VALID_EPOCH_MS) {
          // HTTP Date 分辨率为 1 秒，结合 Age 补偿边缘缓存耗时并取秒区间中点
          return {
            offsetMs: adjustedServerMs + 500 - (t0 + t1) / 2,
            rttMs: Math.max(0, t1 - t0),
            syncedAt: t1,
            source: 'date',
          };
        }

        // HEAD 已正常响应但未暴露有效 Date 头时，跳过同资源 GET 避免无效等待
        if (method === 'HEAD' && response.status !== 405 && response.status !== 501) {
          shouldSkipGetForUrl = true;
        }
      } catch {
        if (parentSignal.aborted) throw createAbortError();
      } finally {
        cleanup();
      }

      if (shouldSkipGetForUrl) break;
    }
  }

  return null;
}

/**
 * 复用热连接执行多探针校时并选取最小 RTT 样本，消除首包 TCP/TLS 握手带来的非对称延迟偏差。
 * 降级到静态资源 HTTP Date 头时（精度 1 秒）单次直接返回。
 */
export async function fetchBestNetworkClockSample(
  signal: AbortSignal,
  options: ClockBurstOptions = {},
): Promise<NetworkClockSample> {
  const initialTimeoutMs = options.initialTimeoutMs ?? DEFAULT_INITIAL_TIMEOUT_MS;
  const maxProbes = Math.max(1, options.maxProbes ?? DEFAULT_MAX_PROBES);

  let first = await fetchSingleApiSample(signal, initialTimeoutMs);
  if (!first) {
    first = await fetchDateHeaderSample(signal, initialTimeoutMs);
  }
  if (!first) {
    throw new Error('网络时间响应无效');
  }

  if (first.source === 'date') {
    return first;
  }

  const plan = options.onFirstSample?.(first);
  const remainingProbes = Math.max(0, plan?.remainingProbes ?? maxProbes - 1);
  const probeGapMs = plan?.probeGapMs ?? options.probeGapMs ?? DEFAULT_PROBE_GAP_MS;
  const followUpTimeoutMs =
    plan?.followUpTimeoutMs ?? options.followUpTimeoutMs ?? DEFAULT_FOLLOWUP_TIMEOUT_MS;

  let best = first;

  for (let i = 0; i < remainingProbes; i += 1) {
    await waitAbortable(probeGapMs, signal);
    const next = await fetchSingleApiSample(signal, followUpTimeoutMs);
    if (!next) {
      // 后续热连接探针失败或超时说明网络拥塞，立即保留当前最优样本并结束本轮
      break;
    }
    if (next.rttMs <= best.rttMs) {
      best = next;
      options.onBetterSample?.(best);
    }
  }

  return best;
}

/**
 * 判断是否应采纳新校时样本：优先保留低 RTT 高质量基准，同时允许修正老化漂移与系统休眠跳变。
 */
export function shouldAdoptClockSample(
  current: NetworkClockSample | null,
  candidate: NetworkClockSample,
  force = false,
): boolean {
  if (!current || force) return true;
  if (current.source === 'date' && candidate.source === 'api') return true;
  if (current.source === 'api' && candidate.source === 'date') {
    return Math.abs(candidate.offsetMs - current.offsetMs) > 1_500;
  }

  const deltaMs = Math.abs(candidate.offsetMs - current.offsetMs);
  // 偏差显著超出双方 RTT 误差包络时，说明本地单调时钟可能发生过休眠暂停或明显漂移
  if (deltaMs > Math.max(150, (current.rttMs + candidate.rttMs) / 2 + 80)) {
    return true;
  }

  // 按保守 100ppm 估算旧基准随时间增长的晶振漂移余量
  const ageMs = Math.max(0, candidate.syncedAt - current.syncedAt);
  const driftAllowanceMs = Math.min(200, (ageMs / 1000) * 0.1);
  const currentBound = current.rttMs / 2 + driftAllowanceMs;
  const candidateBound = candidate.rttMs / 2;

  return candidateBound <= currentBound + 8;
}
