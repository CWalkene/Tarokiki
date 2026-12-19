import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { FireworkSoundEngine } from '../utils/fireworkAudio';
import {
  createFireworksEngine,
  type FireworksEngineController,
} from './fireworks/engine';
import type {
  FireworkAuthor,
  FireworksCanvasHandle,
  FireworksCanvasProps,
} from './fireworks/types';

export type { FireworksCanvasHandle };

export const FireworksCanvas = React.forwardRef<FireworksCanvasHandle, FireworksCanvasProps>(
  (
    {
      active,
      paused = false,
      soundEnabled = false,
      clickToLaunch = true,
      enableMessages = true,
      messageClockRef,
      getElapsedSec,
      onMessagesFinished,
    },
    ref,
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const safeAreaRef = useRef<HTMLDivElement | null>(null);
    const activeRef = useRef(active);
    const pausedRef = useRef(paused);
    const clickToLaunchRef = useRef(clickToLaunch);
    const enableMessagesRef = useRef(enableMessages);
    const getElapsedSecRef = useRef(getElapsedSec);
    const onMessagesFinishedRef = useRef(onMessagesFinished);
    const soundEngineRef = useRef<FireworkSoundEngine | null>(null);
    const engineRef = useRef<FireworksEngineController | null>(null);
    const [author, setAuthor] = useState<FireworkAuthor | null>(null);

    activeRef.current = active;
    pausedRef.current = paused;
    clickToLaunchRef.current = clickToLaunch;
    enableMessagesRef.current = enableMessages;
    getElapsedSecRef.current = getElapsedSec;
    onMessagesFinishedRef.current = onMessagesFinished;

    useEffect(() => {
      if (active) {
        engineRef.current?.wakeLoop();
      }
    }, [active]);

    useEffect(() => {
      if (!soundEngineRef.current) {
        soundEngineRef.current = new FireworkSoundEngine();
      }
      soundEngineRef.current.setEnabled(soundEnabled);
    }, [soundEnabled]);

    useEffect(() => {
      return () => {
        soundEngineRef.current?.dispose();
        soundEngineRef.current = null;
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        launchSalvo: () => engineRef.current?.launchSalvo(),
        launchPhoebe: () => engineRef.current?.launchPhoebe(),
        playMessages: () => engineRef.current?.playMessages(),
        launchAt: (x: number, y: number) => engineRef.current?.launchAt(x, y),
        unlockAudio: (force = true) =>
          soundEngineRef.current?.unlockFromUserGesture({ force, recreateIfSuspended: true }),
      }),
      [],
    );

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) return;

      const engine = createFireworksEngine({
        canvas,
        ctx,
        activeRef,
        pausedRef,
        clickToLaunchRef,
        enableMessagesRef,
        getMessageBounds: () => {
          const safeArea = safeAreaRef.current?.getBoundingClientRect();
          if (!safeArea) return null;

          const { left, top } = canvas.getBoundingClientRect();
          const clockTop = messageClockRef.current?.getBoundingClientRect().top;
          return {
            left: safeArea.left - left,
            right: safeArea.right - left,
            top: safeArea.top - top,
            bottom: Math.min(safeArea.bottom, clockTop ?? safeArea.bottom) - top,
          };
        },
        getElapsedSecRef,
        onMessagesFinishedRef,
        soundEngineRef,
        setAuthor,
      });
      engineRef.current = engine;

      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    }, [messageClockRef]);

    return (
      <>
        <div ref={safeAreaRef} className="ny-firework-message-safe-area" aria-hidden="true" />
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[5] h-full w-full"
        />
        {active && author && (
          <span
            key={author.id}
            className="ny-firework-author pointer-events-none fixed z-[6] -translate-x-full text-right text-[#c9c9cf]"
            style={{
              left: `min(${author.x}px, 97vw)`,
              top: author.y,
              fontSize: `${author.fontSize}px`,
              animationDuration: `${author.holdSec}s`,
            }}
            onAnimationEnd={() => setAuthor((current) => (current?.id === author.id ? null : current))}
          >
            ——{author.name}
          </span>
        )}
      </>
    );
  },
);

FireworksCanvas.displayName = 'FireworksCanvas';
