import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocale } from '../../context/LocaleContext';
import { formatPomodoroClock, pomodoroTimer } from '../../services/pomodoroTimer';

/**
 * 全局同步激活中的番茄钟到浏览器标签页标题，确保切到站点任意页面仍可见倒计时或响铃提示。
 */
export const PomodoroTabSync: React.FC = () => {
  const { t } = useLocale();
  const { phase, remainingSeconds } = useSyncExternalStore(
    pomodoroTimer.subscribe,
    pomodoroTimer.getState,
  );
  const baseTitleRef = useRef<string | null>(null);

  useEffect(() => {
    if (phase === 'idle') {
      if (baseTitleRef.current !== null) {
        document.title = baseTitleRef.current;
        baseTitleRef.current = null;
      }
      return;
    }

    if (baseTitleRef.current === null) {
      baseTitleRef.current = document.title;
    }

    document.title =
      phase === 'ringing'
        ? t.pomodoro.tabTitleRinging
        : t.pomodoro.tabTitleRunning(formatPomodoroClock(remainingSeconds));
  }, [phase, remainingSeconds, t]);

  useEffect(() => {
    return () => {
      if (baseTitleRef.current !== null) {
        document.title = baseTitleRef.current;
        baseTitleRef.current = null;
      }
    };
  }, []);

  return null;
};
