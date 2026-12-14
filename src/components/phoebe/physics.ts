import type { TextPlatform } from '../../utils/textPlatforms';
import type { ViewportSize } from '../../utils/viewport';
import {
  CEILING_BOUNCE,
  FLOOR_BOUNCE,
  GRAVITY,
  PLATFORM_EDGE_TOLERANCE,
  SCROLL_LAND_SUPPRESS_MS,
  WALL_BOUNCE,
  clamp,
  getBounds,
  getFootInset,
  isInFixedOrStickyContext,
  syncStandingRect,
  type PetPhysicsState,
  type StandingSurface,
} from './constants';

export interface ActivePhysicsStepContext {
  now: number;
  dt: number;
  vp: ViewportSize;
  phys: PetPhysicsState;
  standing: StandingSurface | null;
  platforms: TextPlatform[];
  ignorePlatformsUntilFloor: boolean;
  lastScrollAt: number;
  setStandingSurface: (surface: StandingSurface | null) => void;
  setIgnorePlatformsUntilFloor: (val: boolean) => void;
  refreshPlatforms: (force?: boolean) => void;
  speakRandom: (cooldownMs?: number) => void;
}

export interface ActivePhysicsStepResult {
  needsNextFrame: boolean;
  springsActive: boolean;
  targetAngle: number;
  targetScaleX: number;
  targetScaleY: number;
}

export function stepActivePetPhysics(ctx: ActivePhysicsStepContext): ActivePhysicsStepResult {
  const {
    now,
    dt,
    vp: { vw, vh },
    phys: p,
    platforms,
    lastScrollAt,
    setStandingSurface,
    setIgnorePlatformsUntilFloor,
    refreshPlatforms,
    speakRandom,
  } = ctx;

  let standing = ctx.standing;
  let ignorePlatformsUntilFloor = ctx.ignorePlatformsUntilFloor;
  const bounds = getBounds(vw, vh, p.size, p.safeBottom);
  const footInset = getFootInset(p.size);

  let targetAngle = 0;
  let targetScaleX = 1;
  let targetScaleY = 1;
  let needsNextFrame = false;

  if (p.dragging) {
    const recent = p.samples;
    let instantVx = 0;
    if (recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const spanSec = Math.max(0.012, (last.t - first.t) / 1000);
      instantVx = (last.x - first.x) / spanSec;
    }
    targetAngle = clamp(-instantVx * 0.024, -26, 26);
    targetScaleX = 0.97;
    targetScaleY = 1.035;
    needsNextFrame = true;
  } else {
    if (standing) {
      const valid = syncStandingRect(standing);
      const standY = standing.top - (p.size - footInset);
      const footX = p.x + p.size * 0.5;
      const onSpan =
        footX >= standing.left - PLATFORM_EDGE_TOLERANCE &&
        footX <= standing.right + PLATFORM_EDGE_TOLERANCE;

      if (!valid || !onSpan || standY < bounds.minY - 6 || standY > bounds.maxY + 2) {
        setStandingSurface(null);
        standing = null;
        if (!valid || standY < bounds.minY - 6) {
          ignorePlatformsUntilFloor = true;
          setIgnorePlatformsUntilFloor(true);
        } else {
          refreshPlatforms(true);
        }
        if (p.y > bounds.maxY) {
          p.y = bounds.maxY;
        }
      } else {
        p.y = standY;
      }
    }

    const onFloor = !standing && p.y >= bounds.maxY - 0.5 && Math.abs(p.vy) < 1;
    if (onFloor) {
      ignorePlatformsUntilFloor = false;
      setIgnorePlatformsUntilFloor(false);
    }
    const isGrounded = Boolean(standing) || onFloor;

    if (!isGrounded) {
      const prevFootY = p.y + p.size - footInset;

      p.vy += GRAVITY * dt;
      p.vx *= Math.exp(-0.45 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.x < bounds.minX) {
        p.x = bounds.minX;
        if (p.vx < -40) {
          const impact = clamp(Math.abs(p.vx) / 1700, 0.04, 0.11);
          p.scaleX = Math.min(p.scaleX, 1 - impact);
          p.scaleY = Math.max(p.scaleY, 1 + impact * 0.75);
          p.angleVel += 125;
          if (Math.abs(p.vx) > 580) {
            speakRandom(720);
          }
        }
        p.vx = Math.abs(p.vx) * WALL_BOUNCE;
      } else if (p.x > bounds.maxX) {
        p.x = bounds.maxX;
        if (p.vx > 40) {
          const impact = clamp(Math.abs(p.vx) / 1700, 0.04, 0.11);
          p.scaleX = Math.min(p.scaleX, 1 - impact);
          p.scaleY = Math.max(p.scaleY, 1 + impact * 0.75);
          p.angleVel -= 125;
          if (Math.abs(p.vx) > 580) {
            speakRandom(720);
          }
        }
        p.vx = -Math.abs(p.vx) * WALL_BOUNCE;
      }

      if (p.y < bounds.minY) {
        p.y = bounds.minY;
        if (p.vy < -60) {
          const impact = clamp(Math.abs(p.vy) / 2000, 0.04, 0.1);
          p.scaleX = Math.max(p.scaleX, 1 + impact);
          p.scaleY = Math.min(p.scaleY, 1 - impact * 0.75);
        }
        p.vy = Math.abs(p.vy) * CEILING_BOUNCE;
      }

      const allowPlatformLanding =
        !ignorePlatformsUntilFloor && now - lastScrollAt > SCROLL_LAND_SUPPRESS_MS;
      let landedOnPlatform = false;
      if (p.vy > 0 && allowPlatformLanding) {
        const nextFootY = p.y + p.size - footInset;
        const footX = p.x + p.size * 0.5;

        for (let i = 0; i < platforms.length; i += 1) {
          const plat = platforms[i];
          const platStandY = plat.top - (p.size - footInset);
          if (platStandY < bounds.minY || platStandY > bounds.maxY - 2) continue;

          if (
            footX >= plat.left - PLATFORM_EDGE_TOLERANCE &&
            footX <= plat.right + PLATFORM_EDGE_TOLERANCE &&
            prevFootY <= plat.top + 8 &&
            nextFootY >= plat.top
          ) {
            p.y = platStandY;
            const impact = Math.abs(p.vy);
            if (impact > 90) {
              const squash = clamp(impact / 2900, 0.04, 0.15);
              p.scaleX = 1 + squash;
              p.scaleY = 1 - squash * 0.76;
              p.scaleXVel = 0;
              p.scaleYVel = 0;
              p.angleVel += clamp(p.vx * 0.12, -100, 100);
              if (impact > 620) {
                speakRandom(700);
              }
            }

            if (impact > 210) {
              p.vy = -impact * 0.36;
              p.vx *= 0.88;
            } else {
              p.vy = 0;
              setStandingSurface({
                el: plat.el,
                leftOffset: plat.leftOffset,
                rightOffset: plat.rightOffset,
                topOffset: plat.topOffset,
                left: plat.left,
                right: plat.right,
                top: plat.top,
                useDocAnchor: !isInFixedOrStickyContext(plat.el),
              });
            }
            landedOnPlatform = true;
            break;
          }
        }
      }

      if (!landedOnPlatform && p.y >= bounds.maxY) {
        p.y = bounds.maxY;
        const impact = Math.abs(p.vy);
        if (impact > 90) {
          const squash = clamp(impact / 2900, 0.04, 0.16);
          p.scaleX = 1 + squash;
          p.scaleY = 1 - squash * 0.78;
          p.scaleXVel = 0;
          p.scaleYVel = 0;
          p.angleVel += clamp(p.vx * 0.12, -110, 110);
          if (impact > 620) {
            speakRandom(700);
          }
        }

        if (impact > 140) {
          p.vy = -impact * FLOOR_BOUNCE;
          p.vx *= 0.94;
        } else {
          p.vy = 0;
        }
      }

      const stretch = clamp(Math.abs(p.vy) / 4800, 0, 0.055);
      targetScaleX = 1 - stretch * 0.5;
      targetScaleY = 1 + stretch;
      targetAngle = clamp(p.vx * 0.017, -18, 18);
      needsNextFrame = true;
    } else {
      if (Math.abs(p.vx) > 5) {
        p.x += p.vx * dt;
        p.vx *= Math.exp(-3.4 * dt);
        if (p.x < bounds.minX) {
          p.x = bounds.minX;
          p.vx = Math.abs(p.vx) * WALL_BOUNCE;
        } else if (p.x > bounds.maxX) {
          p.x = bounds.maxX;
          p.vx = -Math.abs(p.vx) * WALL_BOUNCE;
        }

        if (standing) {
          const footX = p.x + p.size * 0.5;
          if (
            footX < standing.left - PLATFORM_EDGE_TOLERANCE ||
            footX > standing.right + PLATFORM_EDGE_TOLERANCE
          ) {
            setStandingSurface(null);
            refreshPlatforms(true);
          }
        }

        targetAngle = clamp(p.vx * 0.014, -9, 9);
        needsNextFrame = true;
      } else if (p.vx !== 0) {
        p.vx = 0;
      } else {
        // 移动端落地静止若恰好压在右下角悬浮电台主控球下方，自动轻滑让位避免被遮挡无法拖拽
        if (vw < 640 && onFloor && p.x + p.size > vw - 76 && bounds.minX < vw - p.size - 76) {
          p.vx = -220;
          needsNextFrame = true;
        } else {
          targetAngle = p.cursorTilt;
        }
      }
    }
  }

  // 二阶阻尼弹簧更新倾斜角与果冻缩放
  const angleStiffness = p.dragging ? 250 : 190;
  const angleDamping = p.dragging ? 15.5 : 14.5;
  p.angleVel += ((targetAngle - p.angle) * angleStiffness - p.angleVel * angleDamping) * dt;
  p.angle += p.angleVel * dt;

  const scaleStiffness = 340;
  const scaleDamping = 20;
  p.scaleXVel += ((targetScaleX - p.scaleX) * scaleStiffness - p.scaleXVel * scaleDamping) * dt;
  p.scaleX += p.scaleXVel * dt;
  p.scaleYVel += ((targetScaleY - p.scaleY) * scaleStiffness - p.scaleYVel * scaleDamping) * dt;
  p.scaleY += p.scaleYVel * dt;

  const springsActive =
    Math.abs(targetAngle - p.angle) > 0.08 ||
    Math.abs(p.angleVel) > 0.25 ||
    Math.abs(targetScaleX - p.scaleX) > 0.002 ||
    Math.abs(p.scaleXVel) > 0.01 ||
    Math.abs(targetScaleY - p.scaleY) > 0.002 ||
    Math.abs(p.scaleYVel) > 0.01;

  return {
    needsNextFrame,
    springsActive,
    targetAngle,
    targetScaleX,
    targetScaleY,
  };
}
