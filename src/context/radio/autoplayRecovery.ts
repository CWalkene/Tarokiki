const IGNORED_RECOVERY_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Escape',
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'AudioVolumeUp',
  'AudioVolumeDown',
  'AudioVolumeMute',
  'VolumeUp',
  'VolumeDown',
  'VolumeMute',
  'Dead',
  'Unidentified',
]);

const RECOVERY_EVENTS = ['click', 'touchend', 'keydown'] as const;

export class AutoplayRecoveryController {
  private pending = false;
  private cleanup: (() => void) | null = null;

  public arm(onRecover: () => void): void {
    this.clear();
    this.pending = true;

    const handleGesture = (event: Event) => {
      if (!this.pending) return;
      if (event instanceof KeyboardEvent) {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.repeat ||
          IGNORED_RECOVERY_KEYS.has(event.key) ||
          IGNORED_RECOVERY_KEYS.has(event.code)
        ) {
          return;
        }
      }
      const target = event.target;
      if (target instanceof Element && target.closest('[data-radio-dock="true"]')) {
        this.clear();
        return;
      }
      this.clear();
      onRecover();
    };

    RECOVERY_EVENTS.forEach((ev) => window.addEventListener(ev, handleGesture, { capture: true }));
    this.cleanup = () => {
      RECOVERY_EVENTS.forEach((ev) => window.removeEventListener(ev, handleGesture, true));
    };
  }

  public clear(): void {
    this.pending = false;
    this.cleanup?.();
    this.cleanup = null;
  }
}
