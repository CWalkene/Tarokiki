import { clamp } from '../../utils/random';

export class VolumeFader {
  private rafId: number | null = null;
  private intervalId: number | null = null;
  private resolveActive: (() => void) | null = null;
  private target: number | null = null;
  private duration = 0;

  public cancel(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.duration = 0;
    this.target = null;
    if (this.resolveActive) {
      const resolve = this.resolveActive;
      this.resolveActive = null;
      resolve();
    }
  }

  public commitIfShort(audio: HTMLAudioElement, maxDurationMs: number): void {
    if (
      this.target !== null &&
      this.duration <= maxDurationMs &&
      (this.rafId !== null || this.intervalId !== null)
    ) {
      const target = this.target;
      this.cancel();
      audio.volume = target;
    }
  }

  public fade(audio: HTMLAudioElement, from: number, to: number, durationMs: number): Promise<void> {
    this.cancel();
    const safeFrom = clamp(from, 0, 1);
    const safeTo = clamp(to, 0, 1);
    if (durationMs <= 0 || Math.abs(safeFrom - safeTo) < 0.002) {
      audio.volume = safeTo;
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.resolveActive = resolve;
      this.target = safeTo;
      this.duration = durationMs;
      const start = performance.now();
      audio.volume = safeFrom;

      const tick = () => {
        const progress = Math.min(1, (performance.now() - start) / durationMs);
        const eased =
          progress < 0.5
            ? 2 * progress * progress
            : 1 - Math.pow(-2 * progress + 2, 2) / 2;
        audio.volume = clamp(safeFrom + (safeTo - safeFrom) * eased, 0, 1);
        if (progress >= 1) {
          this.cancel();
          return true;
        }
        return false;
      };

      const step = () => {
        if (!tick()) {
          this.rafId = window.requestAnimationFrame(step);
        }
      };

      this.rafId = window.requestAnimationFrame(step);
      // 后台标签页或窗口遮挡时 rAF 会暂停，用定时采样兜底推进同一时间轴
      this.intervalId = window.setInterval(() => {
        tick();
      }, 100);
    });
  }
}
