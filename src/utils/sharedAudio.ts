import {
  acquirePlaybackAudioSession,
  decodeAudioBuffer,
  getAudioContextCtor,
  hasActivePlaybackSession,
  isIOSLikeDevice,
  onPlaybackSessionIdle,
  playSilentUnlockBuffer,
  unlockLegacyIOSMediaChannel,
} from './audioCompat';

export interface EnsureAudioContextOptions {
  fromUserGesture?: boolean;
  recreateIfSuspended?: boolean;
  sessionOwner?: string;
}

type ContextListener = (ctx: AudioContext | null) => void;
type RunningListener = (ctx: AudioContext) => void;

export function isValidAudioResponse(resp: Response): boolean {
  if (!resp.ok) return false;
  const contentType = resp.headers.get('content-type')?.toLowerCase() ?? '';
  return !contentType.includes('text/html');
}

export function disconnectOnEnded(
  node: AudioScheduledSourceNode,
  extraNodes: ReadonlyArray<AudioNode | null | undefined> = [],
): void {
  node.onended = () => {
    try {
      node.disconnect();
    } catch {
      // 忽略已断开节点
    }
    for (const extra of extraNodes) {
      if (!extra || extra === node) continue;
      try {
        extra.disconnect();
      } catch {
        // 忽略已断开节点
      }
    }
  };
}

export function createWhiteNoiseBuffer(ctx: AudioContext, durationSeconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSeconds));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

export function safeStopAndDisconnect(node: AudioNode | null | undefined): void {
  if (!node) return;
  if (typeof (node as Partial<AudioScheduledSourceNode>).stop === 'function') {
    try {
      (node as AudioScheduledSourceNode).stop();
    } catch {
      // 忽略已停止节点
    }
  }
  try {
    node.disconnect();
  } catch {
    // 忽略已断开节点
  }
}

const RESUME_FAILURE_DEDUPE_MS = 1000;
const MAX_RAW_CACHE_BYTES = 16 * 1024 * 1024;
const MAX_RAW_CACHE_ENTRIES = 48;

class SharedAudioManager {
  private ctx: AudioContext | null = null;
  private primedCtx: AudioContext | null = null;
  private contextFrozen = false;
  private consecutiveResumeFailures = 0;
  private lastResumeFailureAt = 0;
  private freezeCheckTimer: number | null = null;
  private stateChangeListener: (() => void) | null = null;
  private visibilityBound = false;
  private contextListeners = new Set<ContextListener>();
  private runningListeners = new Set<RunningListener>();

  private rawCache = new Map<string, ArrayBuffer>();
  private rawCacheBytes = 0;
  private rawPending = new Map<string, Promise<ArrayBuffer | null>>();

  private getFromRawCache(url: string): ArrayBuffer | undefined {
    const cached = this.rawCache.get(url);
    if (!cached) return undefined;
    // 刷新 Map 插入顺序实现轻量 LRU
    this.rawCache.delete(url);
    this.rawCache.set(url, cached);
    return cached;
  }

  private deleteFromRawCache(url: string): void {
    const existing = this.rawCache.get(url);
    if (!existing) return;
    this.rawCache.delete(url);
    this.rawCacheBytes = Math.max(0, this.rawCacheBytes - existing.byteLength);
  }

  private setInRawCache(url: string, buf: ArrayBuffer): void {
    this.deleteFromRawCache(url);
    if (buf.byteLength > MAX_RAW_CACHE_BYTES) return;
    this.rawCache.set(url, buf);
    this.rawCacheBytes += buf.byteLength;
    while (this.rawCacheBytes > MAX_RAW_CACHE_BYTES || this.rawCache.size > MAX_RAW_CACHE_ENTRIES) {
      const oldestKey = this.rawCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.deleteFromRawCache(oldestKey);
    }
  }

  private bindVisibility(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    onPlaybackSessionIdle(() => this.suspendIfIdleInBackground());
  }

  private suspendIfIdleInBackground(): void {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') return;
    const ctx = this.getContext();
    if (ctx && String(ctx.state) === 'running' && !hasActivePlaybackSession()) {
      void ctx.suspend().catch(() => {});
    }
  }

  private clearFreezeCheck(): void {
    if (this.freezeCheckTimer !== null) {
      window.clearTimeout(this.freezeCheckTimer);
      this.freezeCheckTimer = null;
    }
  }

  private scheduleFreezeCheck(ctx: AudioContext): void {
    this.clearFreezeCheck();
    if (ctx.state !== 'running') return;
    const baseline = ctx.currentTime;
    this.freezeCheckTimer = window.setTimeout(() => {
      this.freezeCheckTimer = null;
      if (this.ctx !== ctx || document.visibilityState !== 'visible') return;
      if (ctx.state === 'running' && ctx.currentTime <= baseline) {
        // iOS WebKit 后台返回后 state 仍为 running 但时钟停滞，标记以便下次手势重建
        this.contextFrozen = true;
      }
    }, 320);
  }

  private handleVisibilityChange = () => {
    const ctx = this.ctx;
    if (document.visibilityState !== 'visible') {
      this.clearFreezeCheck();
      this.suspendIfIdleInBackground();
      return;
    }
    if (!ctx) return;

    const state = String(ctx.state);
    if (state === 'suspended' || state === 'interrupted') {
      void this.resume(ctx);
      return;
    }
    if (state === 'running') {
      this.scheduleFreezeCheck(ctx);
    }
  };

  private notifyContextChange(nextCtx: AudioContext | null): void {
    this.contextListeners.forEach((fn) => fn(nextCtx));
  }

  private notifyRunning(ctx: AudioContext): void {
    this.runningListeners.forEach((fn) => fn(ctx));
  }

  private resetResumeFailures(): void {
    this.consecutiveResumeFailures = 0;
    this.lastResumeFailureAt = 0;
  }

  private detachContext(closeExisting: boolean): void {
    this.clearFreezeCheck();
    const prev = this.ctx;
    if (prev && this.stateChangeListener) {
      prev.removeEventListener('statechange', this.stateChangeListener);
    }
    this.stateChangeListener = null;
    this.ctx = null;
    this.primedCtx = null;
    this.contextFrozen = false;
    this.resetResumeFailures();

    if (prev && closeExisting && String(prev.state) !== 'closed') {
      void prev.close().catch(() => {});
    }
  }

  private attachContext(ctx: AudioContext): AudioContext {
    this.bindVisibility();
    this.detachContext(true);
    this.ctx = ctx;
    this.contextFrozen = false;
    this.resetResumeFailures();

    const onStateChange = () => {
      if (this.ctx !== ctx) return;
      if (ctx.state === 'running') {
        this.contextFrozen = false;
        this.resetResumeFailures();
        this.notifyRunning(ctx);
      }
    };
    this.stateChangeListener = onStateChange;
    ctx.addEventListener('statechange', onStateChange);
    this.notifyContextChange(ctx);
    return ctx;
  }

  private createContext(): AudioContext | null {
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return null;
    try {
      return this.attachContext(new AudioCtx());
    } catch {
      return null;
    }
  }

  public getContext(): AudioContext | null {
    if (this.ctx && String(this.ctx.state) === 'closed') {
      this.detachContext(false);
      this.notifyContextChange(null);
      return null;
    }
    return this.ctx;
  }

  public ensureContext(options: EnsureAudioContextOptions = {}): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const { fromUserGesture = false, recreateIfSuspended = false, sessionOwner } = options;

    if (sessionOwner) {
      acquirePlaybackAudioSession(sessionOwner);
    }
    if (fromUserGesture) {
      unlockLegacyIOSMediaChannel();
    }

    let ctx = this.getContext();
    if (ctx) {
      const state = String(ctx.state);
      const shouldRecreateSuspended =
        fromUserGesture && state === 'suspended' && recreateIfSuspended;
      if (
        fromUserGesture &&
        (state === 'interrupted' || this.contextFrozen || shouldRecreateSuspended)
      ) {
        ctx = this.createContext();
      }
    } else if (fromUserGesture) {
      ctx = this.createContext();
    }

    if (!ctx) return null;

    if (ctx.state !== 'running') {
      const targetCtx = ctx;
      void this.resume(targetCtx).then((running) => {
        if (this.ctx !== targetCtx) return;
        if (running || String(targetCtx.state) === 'running') {
          this.resetResumeFailures();
          return;
        }
        // 单次手势（含同一次点击/长按内的 pointerdown/touchend/click）恢复失败可能是临时抢焦点
        // 或事件不被视为有效激活，跨手势连续失败才标记冻结重建，避免安卓/鸿蒙陷入销毁重建死循环
        if (
          fromUserGesture &&
          typeof document !== 'undefined' &&
          document.visibilityState === 'visible'
        ) {
          const now = performance.now();
          if (
            this.consecutiveResumeFailures === 0 ||
            now - this.lastResumeFailureAt > RESUME_FAILURE_DEDUPE_MS
          ) {
            this.consecutiveResumeFailures += 1;
            this.lastResumeFailureAt = now;
          }
          if (this.consecutiveResumeFailures >= 2) {
            this.contextFrozen = true;
          }
        }
      });
      if (fromUserGesture) {
        playSilentUnlockBuffer(ctx);
      }
      return ctx;
    }

    if (fromUserGesture && this.primedCtx !== ctx) {
      playSilentUnlockBuffer(ctx);
      this.primedCtx = ctx;
    }
    return ctx;
  }

  // 非 iOS 环境无手势试探创建上下文以支持站点已激活时的自动播放；若初始受限则立即关闭
  public probeRunningContext(): AudioContext | null {
    const existing = this.getContext();
    if (existing) return existing;
    if (typeof window === 'undefined' || isIOSLikeDevice()) return null;

    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return null;
    try {
      const probe = new AudioCtx();
      if (probe.state === 'running') {
        return this.attachContext(probe);
      }
      void probe.close().catch(() => {});
    } catch {
      // 忽略无手势试探失败
    }
    return null;
  }

  public async resume(targetCtx?: AudioContext | null): Promise<boolean> {
    const ctx = targetCtx ?? this.getContext();
    if (!ctx) return false;
    if (ctx.state === 'running') return true;
    try {
      await ctx.resume();
    } catch {
      return false;
    }
    if (this.ctx !== ctx || String(ctx.state) !== 'running') return false;
    this.contextFrozen = false;
    this.resetResumeFailures();
    if (this.primedCtx !== ctx) {
      playSilentUnlockBuffer(ctx);
      this.primedCtx = ctx;
    }
    this.notifyRunning(ctx);
    return true;
  }

  public onContextChange(listener: ContextListener): () => void {
    this.contextListeners.add(listener);
    return () => {
      this.contextListeners.delete(listener);
    };
  }

  public onRunning(listener: RunningListener): () => void {
    this.runningListeners.add(listener);
    return () => {
      this.runningListeners.delete(listener);
    };
  }

  private async openCache(cacheName?: string): Promise<Cache | null> {
    if (!cacheName || typeof window === 'undefined' || !('caches' in window)) return null;
    try {
      return await window.caches.open(cacheName);
    } catch {
      return null;
    }
  }

  public fetchRawBytes(
    url: string,
    options?: { cacheName?: string; signal?: AbortSignal; storeInMemory?: boolean },
  ): Promise<ArrayBuffer | null> {
    const storeInMemory = options?.storeInMemory ?? true;
    const cached = this.getFromRawCache(url);
    if (cached) return Promise.resolve(cached);
    if (storeInMemory && !options?.signal) {
      const pending = this.rawPending.get(url);
      if (pending) return pending;
    }

    const shouldTrackPending = storeInMemory && !options?.signal;
    const promise = (async () => {
      try {
        const cache = await this.openCache(options?.cacheName);
        const cachedResp = await cache?.match(url);
        if (cachedResp) {
          if (isValidAudioResponse(cachedResp)) {
            const buf = await cachedResp.arrayBuffer();
            if (buf.byteLength > 0) {
              if (storeInMemory) this.setInRawCache(url, buf);
              return buf;
            }
          }
          void cache?.delete(url).catch(() => {});
        }

        const resp = await fetch(url, { signal: options?.signal });
        if (!isValidAudioResponse(resp)) return null;
        if (cache) {
          void cache.put(url, resp.clone()).catch(() => {});
        }
        const buf = await resp.arrayBuffer();
        if (buf.byteLength <= 0) return null;
        if (storeInMemory) this.setInRawCache(url, buf);
        return buf;
      } catch {
        return null;
      }
    })();

    if (shouldTrackPending) {
      this.rawPending.set(url, promise);
      void promise.finally(() => {
        if (this.rawPending.get(url) === promise) {
          this.rawPending.delete(url);
        }
      });
    }
    return promise;
  }

  public evictRawBytes(url: string, cacheName?: string): void {
    this.deleteFromRawCache(url);
    if (cacheName) {
      void this.openCache(cacheName)
        .then((cache) => cache?.delete(url))
        .catch(() => {});
    }
  }

  public getCachedRawBytes(url: string): ArrayBuffer | undefined {
    return this.getFromRawCache(url);
  }

  public async decodeUrl(
    ctx: AudioContext,
    url: string,
    options?: { cacheName?: string; signal?: AbortSignal; keepRawBytes?: boolean },
  ): Promise<AudioBuffer | null> {
    const keepRawBytes = options?.keepRawBytes ?? true;
    const raw = await this.fetchRawBytes(url, {
      cacheName: options?.cacheName,
      signal: options?.signal,
      storeInMemory: keepRawBytes,
    });
    if (!raw || options?.signal?.aborted) return null;
    try {
      const decoded = await decodeAudioBuffer(ctx, raw.slice(0));
      if (!keepRawBytes) {
        this.deleteFromRawCache(url);
      }
      return decoded;
    } catch {
      if (this.ctx === ctx && String(ctx.state) !== 'closed') {
        this.evictRawBytes(url, options?.cacheName);
      }
      return null;
    }
  }
}

export const sharedAudio = new SharedAudioManager();
