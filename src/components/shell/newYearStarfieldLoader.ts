import React, { lazy, useRef } from 'react';

type StarfieldModule = { default: React.ComponentType };

let resolved: React.ComponentType | null = null;
let pending: Promise<StarfieldModule> | null = null;

const loadOnce = (): Promise<StarfieldModule> => {
  if (!pending) {
    pending = import('./NewYearStarfield')
      .then((m) => ({ default: m.NewYearStarfield }))
      .then(
        (mod) => {
          resolved = mod.default;
          return mod;
        },
        (err) => {
          pending = null;
          throw err;
        },
      );
  }
  return pending;
};

const LazyNewYearStarfield = lazy(loadOnce);

// 预热完成后直接同步渲染真实组件，避免 View Transition 捕获到 Suspense 空占位帧；
// 单个挂载实例内锁定组件类型，防止冷加载完成后父组件重渲染导致整页卸载重挂。
export const NewYearStarfield: React.FC = () => {
  const targetRef = useRef<React.ComponentType>(resolved ?? LazyNewYearStarfield);
  return React.createElement(targetRef.current);
};

export async function preloadNewYearStarfield(): Promise<void> {
  if (resolved) return;
  await loadOnce();
}

export function isNewYearStarfieldReady(): boolean {
  return resolved !== null;
}
