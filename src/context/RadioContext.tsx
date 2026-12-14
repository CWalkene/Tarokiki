import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import { RadioPlayerController } from './radio/radioController';
import type {
  RadioActionsValue,
  RadioContextValue,
  RadioPlaybackValue,
  RadioProgressValue,
} from './radio/types';

const RadioControllerContext = createContext<RadioPlayerController | null>(null);
const RadioActionsContext = createContext<RadioActionsValue | null>(null);

export const RadioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const controllerRef = useRef<RadioPlayerController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new RadioPlayerController();
  }
  const controller = controllerRef.current;

  useEffect(() => {
    controller.mount();
    return () => {
      controller.dispose();
    };
  }, [controller]);

  return (
    <RadioControllerContext.Provider value={controller}>
      <RadioActionsContext.Provider value={controller.actions}>
        {children}
      </RadioActionsContext.Provider>
    </RadioControllerContext.Provider>
  );
};

function useRadioController(): RadioPlayerController {
  const controller = useContext(RadioControllerContext);
  if (!controller) {
    throw new Error('useRadio must be used within RadioProvider');
  }
  return controller;
}

export function useRadio(): RadioContextValue {
  const controller = useRadioController();
  const state = useSyncExternalStore(controller.subscribeState, controller.getState);
  return useMemo(() => ({ ...state, ...controller.actions }), [state, controller.actions]);
}

export function useRadioPlayback(): RadioPlaybackValue {
  const controller = useRadioController();
  return useSyncExternalStore(controller.subscribePlayback, controller.getPlayback);
}

export function useRadioActions(): RadioActionsValue {
  const actions = useContext(RadioActionsContext);
  if (!actions) {
    throw new Error('useRadioActions must be used within RadioProvider');
  }
  return actions;
}

const noopSubscribe = () => () => {};
const EMPTY_PROGRESS: RadioProgressValue = { currentTime: 0, duration: 0 };
const getEmptyProgress = () => EMPTY_PROGRESS;

export function useRadioProgress(): RadioProgressValue {
  const controller = useContext(RadioControllerContext);
  return useSyncExternalStore(
    controller ? controller.subscribeProgress : noopSubscribe,
    controller ? controller.getProgress : getEmptyProgress,
  );
}
