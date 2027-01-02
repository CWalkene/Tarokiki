import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { useRadioActions } from '../../context/RadioContext';
import { ARTIST_LINKS } from '../../data/siteData';
import { useAdminSessionVerified } from '../../services/adminSession';
import { hasActiveExclusiveAudio } from '../../audio/audioFocus';
import { useHoliday } from '../../services/holidays';
import { preloadConcertBackdrop } from '../../lib/concertBackdrop';
import { scheduleIdleTask } from '../../lib/idle';
import { isRouteReady, preloadNonLiveRoutes, preloadRoute } from '../../lib/routePreloader';
import {
  applyRouteThemeClass,
  isGameRoute,
  isLiveRoute,
  isPinballRoute,
  isPomodoroRoute,
  resolveRouteTheme,
} from '../../lib/routeTheme';
import { forceScrollToTop } from '../../lib/scroll';
import { useSiteConfig } from '../../services/siteConfig';
import { StarSparkle } from '../ui/EditorialOrnaments';
import { LanguageToggle } from '../ui/LanguageToggle';
import { SantaHat } from './SantaHat';
import { SiteAnnouncementBanner } from './SiteAnnouncementBanner';
import { SnowCap } from './SnowCap';

const NAV_ROUTES = [
  { to: '/', key: 'home' },
  { to: '/music', key: 'music' },
  { to: '/live', key: 'live' },
  { to: '/tools', key: 'tools' },
  { to: '/about', key: 'about' },
] as const;

interface PillMetrics {
  left: number;
  width: number;
  visible: boolean;
}

interface PortalBurst {
  id: number;
  x: number;
  y: number;
  radius: number;
  fallback: boolean;
  theme: 'concert' | 'cream' | 'tools';
}

type PortalDirection = 'to-concert' | 'from-concert' | 'to-tools' | 'from-tools';

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike;
};

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { ensureTrackPlaying } = useRadioActions();
  const { locale, isEn, t } = useLocale();
  const isChristmas = useHoliday('christmas');
  const siteConfig = useSiteConfig();
  const isAdminVerified = useAdminSessionVerified();
  const showAdminLockdownNotice = Boolean(siteConfig.lockdown.enabled && isAdminVerified);

  const navItems = useMemo(
    () => NAV_ROUTES.map((item) => ({ to: item.to, label: t.nav[item.key] })),
    [t],
  );

  const desktopNavRef = useRef<HTMLElement | null>(null);
  const desktopItemRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const mobileNavRef = useRef<HTMLDivElement | null>(null);
  const mobileItemRefs = useRef<(HTMLAnchorElement | null)[]>([]);

  const hasMeasuredDesktopRef = useRef(false);
  const hasMeasuredMobileRef = useRef(false);
  const portalNavigatingRef = useRef(false);
  const portalSeqRef = useRef(0);
  const portalNavTimerRef = useRef<number | null>(null);
  const portalTimerRef = useRef<number | null>(null);

  const routeTheme = resolveRouteTheme(pathname);
  const isLivePage = routeTheme === 'concert';
  const isCountdownPage = routeTheme === 'tools';
  const isAmbientPage = routeTheme === 'ambient';
  const isPomodoroPage = isPomodoroRoute(pathname);
  const isPinballPage = isPinballRoute(pathname);
  const isGamePage = isGameRoute(pathname);
  const isFullScreenToolPage = isCountdownPage || isAmbientPage;
  const isFocusedToolLayout = isFullScreenToolPage || isPomodoroPage || isGamePage;
  const hideFooter = isFullScreenToolPage || isPomodoroPage;

  const activeIndex = NAV_ROUTES.findIndex((item) =>
    item.to === '/' ? pathname === '/' : pathname === item.to || pathname.startsWith(`${item.to}/`),
  );

  const [desktopActivePill, setDesktopActivePill] = useState<PillMetrics>({
    left: 0,
    width: 0,
    visible: false,
  });
  const [animateDesktopPill, setAnimateDesktopPill] = useState(false);

  const [mobileActivePill, setMobileActivePill] = useState<PillMetrics>({
    left: 0,
    width: 0,
    visible: false,
  });
  const [animateMobilePill, setAnimateMobilePill] = useState(false);

  const [hoverPill, setHoverPill] = useState<PillMetrics & { glide: boolean }>({
    left: 0,
    width: 0,
    visible: false,
    glide: false,
  });
  const [portalBurst, setPortalBurst] = useState<PortalBurst | null>(null);

  const syncActivePills = useCallback(
    (enableMotion: boolean) => {
      const desktopEl = activeIndex >= 0 ? desktopItemRefs.current[activeIndex] : null;
      if (desktopEl && desktopEl.offsetWidth > 0) {
        setAnimateDesktopPill(enableMotion && hasMeasuredDesktopRef.current);
        setDesktopActivePill({
          left: desktopEl.offsetLeft,
          width: desktopEl.offsetWidth,
          visible: true,
        });
        hasMeasuredDesktopRef.current = true;
      } else {
        setDesktopActivePill((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }

      const mobileEl = activeIndex >= 0 ? mobileItemRefs.current[activeIndex] : null;
      if (mobileEl && mobileEl.offsetWidth > 0) {
        setAnimateMobilePill(enableMotion && hasMeasuredMobileRef.current);
        setMobileActivePill({
          left: mobileEl.offsetLeft,
          width: mobileEl.offsetWidth,
          visible: true,
        });
        hasMeasuredMobileRef.current = true;
      } else {
        setMobileActivePill((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }
    },
    [activeIndex],
  );

  useLayoutEffect(() => {
    syncActivePills(!portalNavigatingRef.current);
  }, [syncActivePills, locale]);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      syncActivePills(false);
    });
    if (desktopNavRef.current) observer.observe(desktopNavRef.current);
    if (mobileNavRef.current) observer.observe(mobileNavRef.current);
    return () => observer.disconnect();
  }, [syncActivePills]);

  useEffect(() => {
    if (!document.fonts?.ready) return;
    let cancelled = false;
    document.fonts.ready
      .then(() => {
        if (!cancelled) syncActivePills(false);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [syncActivePills]);

  // 在演出页空闲时预热其余栏目分包，保证点击其他页面胶囊扩散时同步渲染无空白帧
  useEffect(() => {
    if (!isLivePage) return;
    return scheduleIdleTask(preloadNonLiveRoutes, { timeout: 1500, fallbackDelayMs: 600 });
  }, [isLivePage]);

  const clearPortalTimers = useCallback(() => {
    portalNavigatingRef.current = false;
    if (portalNavTimerRef.current !== null) {
      window.clearTimeout(portalNavTimerRef.current);
      portalNavTimerRef.current = null;
    }
    if (portalTimerRef.current !== null) {
      window.clearTimeout(portalTimerRef.current);
      portalTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPortalTimers();
    };
  }, [clearPortalTimers]);

  useEffect(() => {
    setHoverPill((prev) => (prev.visible ? { ...prev, visible: false, glide: false } : prev));
    if (portalNavigatingRef.current) {
      portalNavigatingRef.current = false;
      return;
    }
    clearPortalTimers();
    setPortalBurst(null);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  }, [clearPortalTimers, pathname]);

  useEffect(() => {
    const volumeKeys = new Set([
      'AudioVolumeUp',
      'AudioVolumeDown',
      'AudioVolumeMute',
      'VolumeUp',
      'VolumeDown',
      'VolumeMute',
    ]);

    const clearVolumeFocus = (event: KeyboardEvent) => {
      if (!volumeKeys.has(event.key) && !volumeKeys.has(event.code)) return;

      window.getSelection()?.removeAllRanges();
      const activeElement = document.activeElement;
      if (
        activeElement instanceof HTMLElement &&
        activeElement.matches(':focus-visible')
      ) {
        activeElement.blur();
      }
    };

    window.addEventListener('keydown', clearVolumeFocus, true);
    window.addEventListener('keyup', clearVolumeFocus, true);
    return () => {
      window.removeEventListener('keydown', clearVolumeFocus, true);
      window.removeEventListener('keyup', clearVolumeFocus, true);
    };
  }, []);

  const handleNavEnter = (index: number) => {
    const item = navItems[index];
    if (item?.to === '/live') {
      preloadConcertBackdrop();
      void preloadRoute('/live');
      if (!isLivePage) {
        // 演出入口在非演出页拥有独立星海悬停入夜动效，不叠加常规悬停底色
        setHoverPill((prev) => (prev.visible ? { ...prev, visible: false, glide: false } : prev));
        return;
      }
    } else if (isLivePage && item) {
      void preloadRoute(item.to);
    }
    if (index === activeIndex) {
      setHoverPill((prev) => (prev.visible ? { ...prev, visible: false, glide: false } : prev));
      return;
    }
    const el = desktopItemRefs.current[index];
    if (!el || el.offsetWidth === 0) return;
    setHoverPill((prev) => ({
      left: el.offsetLeft,
      width: el.offsetWidth,
      visible: true,
      // 首次移入原地淡入，仅在相邻导航项间移动时滑行跟随
      glide: prev.visible,
    }));
  };

  const handleNavLeave = () => {
    setHoverPill((prev) => (prev.visible ? { ...prev, visible: false, glide: false } : prev));
  };

  const isPlainPrimaryClick = (e: React.MouseEvent<HTMLAnchorElement>) =>
    !e.defaultPrevented &&
    e.button === 0 &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !e.altKey;

  const triggerPortalNavigation = (
    targetTo: string,
    originEl: HTMLElement,
    direction: PortalDirection,
  ) => {
    const rect = originEl.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const startRadius = Math.max(rect.width, rect.height) * 0.42;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    const seq = ++portalSeqRef.current;
    const burstId = Date.now();
    const doc = document as DocumentWithViewTransition;
    const targetTheme = resolveRouteTheme(targetTo);
    const isToConcert = direction === 'to-concert';
    const isToTools = targetTheme === 'tools' || targetTheme === 'ambient';
    const transitionTheme = isToConcert ? 'concert' : isToTools ? 'tools' : 'cream';
    const navOptions = isToConcert
      ? {
          state: {
            fromPortal: true,
            ...(isCountdownPage ? { fromCountdown: true } : {}),
          },
        }
      : undefined;
    clearPortalTimers();

    const runTransition = () => {
      if (portalSeqRef.current !== seq) return;

      if (typeof doc.startViewTransition === 'function' && !document.hidden) {
        portalNavigatingRef.current = true;
        document.documentElement.classList.add('concert-portal-transition');

        let transition: ViewTransitionLike;
        try {
          transition = doc.startViewTransition(() => {
            applyRouteThemeClass(isToConcert ? 'concert' : targetTheme);
            forceScrollToTop();
            flushSync(() => {
              setHoverPill((prev) =>
                prev.visible ? { ...prev, visible: false, glide: false } : prev,
              );
              navigate(targetTo, navOptions);
            });
          });
        } catch {
          portalNavigatingRef.current = false;
          document.documentElement.classList.remove('concert-portal-transition');
          forceScrollToTop();
          navigate(targetTo, navOptions);
          return;
        }

        transition.ready
          .then(() => {
            try {
              document.documentElement.animate(
                {
                  clipPath: [
                    `circle(${startRadius}px at ${x}px ${y}px)`,
                    `circle(${endRadius}px at ${x}px ${y}px)`,
                  ],
                },
                {
                  duration: 780,
                  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  pseudoElement: '::view-transition-new(root)',
                },
              );
            } catch {
              // 忽略不支持伪元素动画的浏览器
            }
          })
          .catch(() => {
            if (portalSeqRef.current === seq) {
              portalNavigatingRef.current = false;
              document.documentElement.classList.remove('concert-portal-transition');
            }
          });

        transition.finished
          .catch(() => {})
          .finally(() => {
            if (portalSeqRef.current === seq) {
              portalNavigatingRef.current = false;
              document.documentElement.classList.remove('concert-portal-transition');
            }
          });
        return;
      }

      // 降级：不支持 View Transition API 时以圆形幕布扩散切换
      portalNavigatingRef.current = true;
      setPortalBurst({
        id: burstId,
        x,
        y,
        radius: endRadius,
        fallback: true,
        theme: transitionTheme,
      });
      portalNavTimerRef.current = window.setTimeout(() => {
        portalNavTimerRef.current = null;
        forceScrollToTop();
        navigate(targetTo, navOptions);
      }, 340);
      portalTimerRef.current = window.setTimeout(() => {
        setPortalBurst((prev) => (prev?.id === burstId ? null : prev));
        portalTimerRef.current = null;
      }, 800);
    };

    if (!isRouteReady(targetTo)) {
      void preloadRoute(targetTo).then(runTransition);
      return;
    }

    runTransition();
  };

  const resolveNavPillElement = (index: number, fallbackEl: HTMLElement): HTMLElement => {
    const candidates = [desktopItemRefs.current[index], mobileItemRefs.current[index]];
    for (const candidate of candidates) {
      if (!candidate) continue;
      const rect = candidate.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return candidate;
    }
    return fallbackEl;
  };

  // 点击已激活的当前栏时平滑回到页面顶部；沉浸页导航从胶囊中心扩散切换
  const handleStandardNavClick = (
    index: number,
    e: React.MouseEvent<HTMLAnchorElement>,
    preferNavPillOrigin = false,
  ) => {
    if (index === activeIndex) {
      if (window.scrollY > 12) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    if (!isPlainPrimaryClick(e) || (!isLivePage && !isFullScreenToolPage)) return;

    const targetItem = navItems[index];
    if (!targetItem) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    e.preventDefault();
    if (e.detail > 0) {
      e.currentTarget.blur();
    }

    const originEl = preferNavPillOrigin
      ? resolveNavPillElement(index, e.currentTarget)
      : e.currentTarget;
    const direction: PortalDirection = isLivePage
      ? 'from-concert'
      : targetItem.to === '/live'
        ? 'to-concert'
        : 'from-tools';
    triggerPortalNavigation(targetItem.to, originEl, direction);
  };

  const handleLiveLinkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (isLivePage) {
      if (window.scrollY > 12) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    if (!isPlainPrimaryClick(e)) {
      return;
    }

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 在用户点击手势内立刻切歌并确保播放 Brand New Sky（当前页面会话仅自动触发一次），避免浏览器自动播放拦截
    if (!isCountdownPage && !hasActiveExclusiveAudio('radio')) {
      ensureTrackPlaying('brand-new-sky', { onceKey: 'live-page-theme' });
    }
    if (prefersReducedMotion) return;

    e.preventDefault();
    // 鼠标/触控点击跳转时主动移出焦点，避免脚本导航后浏览器残留 :focus-visible 外框
    if (e.detail > 0) {
      e.currentTarget.blur();
    }
    preloadConcertBackdrop();
    triggerPortalNavigation('/live', e.currentTarget, 'to-concert');
  };

  const handlePortalLinkClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    ) {
      return;
    }

    const target = e.target as Element | null;
    const link = target?.closest<HTMLAnchorElement>('a[data-portal-to]');
    const targetTo = link?.dataset.portalTo;
    if (!link || !targetTo) return;

    const isTargetLive = isLiveRoute(targetTo);
    if (isTargetLive && !isCountdownPage && !hasActiveExclusiveAudio('radio')) {
      ensureTrackPlaying('brand-new-sky', { onceKey: 'live-page-theme' });
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    e.preventDefault();
    if (e.detail > 0) link.blur();

    if (isTargetLive) {
      preloadConcertBackdrop();
    }

    const direction: PortalDirection = isLivePage
      ? 'from-concert'
      : isTargetLive
        ? 'to-concert'
        : isFullScreenToolPage
          ? 'from-tools'
          : 'to-tools';
    triggerPortalNavigation(targetTo, link, direction);
  };

  return (
    <div
      className={`flex min-h-dvh flex-col ${isCountdownPage ? 'touch-none' : ''}`}
      onClickCapture={handlePortalLinkClickCapture}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[var(--color-ink)] focus:shadow-lg"
      >
        {t.common.skipToContent}
      </a>

      {/* 移动端轻盈刊头（随页面自然滚出，零吸顶高度冗余；弹球页隐藏以腾出首屏球桌高度，语言切换移至页面顶栏） */}
      {!isPinballPage && (
        <div
          data-countdown-hideable="true"
          className="relative z-10 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pb-1.5 pl-[max(1rem,env(safe-area-inset-left,0px))] md:hidden"
        >
          <div className="mx-auto flex max-w-[460px] items-center justify-between px-2">
            <Link
              to="/"
              aria-label={t.common.homeAriaLabel}
              onClick={(e) => handleStandardNavClick(0, e, true)}
              className="group relative flex items-center gap-2"
            >
              <span className="relative inline-flex items-center">
                <StarSparkle size={18} className="twinkle text-[var(--color-rose)]" />
                {isChristmas && (
                  <SantaHat
                    flip
                    className="absolute -top-3.5 -left-2.5 h-5 w-6 -rotate-[18deg]"
                  />
                )}
              </span>
              <span className="font-display text-dream text-xl font-semibold tracking-wide">
                Tarokiki
              </span>
            </Link>
            <LanguageToggle compact />
          </div>
        </div>
      )}

      {/* 移动端常驻吸顶直达胶囊：5 页零折叠直达，C 位以星海蓝字与星芒轻突出「✦ 演出」入口 */}
      <div
        data-countdown-hideable="true"
        className={`sticky z-40 pr-[max(0.75rem,env(safe-area-inset-right,0px))] pb-1 pl-[max(0.75rem,env(safe-area-inset-left,0px))] md:hidden ${
          isPinballPage
            ? 'top-0 pt-[calc(0.375rem+env(safe-area-inset-top,0px))]'
            : 'top-[env(safe-area-inset-top,0px)] pt-1.5'
        }`}
      >
        <nav
          data-primary-nav="true"
          aria-label={t.common.primaryNavAriaLabel}
          className="glass-card relative mx-auto max-w-[460px] rounded-full p-1"
        >
          {isChristmas && <SnowCap variant="mobile-nav" />}
          <div ref={mobileNavRef} className="relative grid grid-cols-5 items-center">
            <span
              aria-hidden="true"
              className={`nav-active-pill ${animateMobilePill ? 'nav-active-pill--animated' : ''}`}
              style={{
                transform: `translate3d(${mobileActivePill.left}px, 0, 0)`,
                width: `${mobileActivePill.width}px`,
                opacity: mobileActivePill.visible ? 1 : 0,
              }}
            />
            {navItems.map((item, index) => {
              const isLiveItem = item.to === '/live';
              return (
                <NavLink
                  key={item.to}
                  ref={(el) => {
                    mobileItemRefs.current[index] = el;
                  }}
                  to={item.to}
                  state={isLiveItem && isCountdownPage ? { fromCountdown: true } : undefined}
                  end={item.to === '/'}
                  onClick={
                    isLiveItem ? handleLiveLinkClick : (e) => handleStandardNavClick(index, e)
                  }
                  className={({ isActive }) => {
                    if (isLiveItem && !isActive) {
                      return 'mobile-pill-link nav-link-live-special font-body text-[12px] font-medium';
                    }
                    return `mobile-pill-link font-body text-[12px] ${
                      isActive ? 'nav-link--active' : 'font-medium text-[var(--color-ink-soft)]'
                    }`;
                  }}
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    {isLiveItem && (
                      <StarSparkle
                        size={10}
                        className="twinkle nav-live-star shrink-0"
                      />
                    )}
                    <span>{item.label}</span>
                  </span>
                </NavLink>
              );
            })}
          </div>
        </nav>
      </div>

      {/* 桌面端浮空圆角胶囊玻璃顶栏 */}
      <header
        data-countdown-hideable="true"
        className="sticky top-0 z-40 hidden w-full pt-[env(safe-area-inset-top,0px)] md:block"
      >
        <div className="relative mx-auto max-w-[1200px] pt-4 pr-[max(2rem,env(safe-area-inset-right,0px))] pl-[max(2rem,env(safe-area-inset-left,0px))]">
          <div className="glass-card relative flex h-[68px] items-center justify-between gap-6 rounded-full px-8">
            {isChristmas && <SnowCap variant="desktop-header" />}
            <Link
              to="/"
              aria-label={t.common.homeAriaLabel}
              onClick={(e) => handleStandardNavClick(0, e, true)}
              className="group relative flex items-center gap-2.5"
            >
              <span className="relative inline-flex items-center">
                <StarSparkle size={20} className="twinkle text-[var(--color-rose)]" />
                {isChristmas && (
                  <SantaHat
                    flip
                    className="absolute -top-3.5 -left-2.5 h-5 w-6 -rotate-[18deg]"
                  />
                )}
              </span>
              <span className="font-display text-dream text-[23px] font-semibold tracking-wide">
                Tarokiki
              </span>
            </Link>

            {/* 桌面端滑动胶囊导航 */}
            <nav
              ref={desktopNavRef}
              data-primary-nav="true"
              aria-label={t.common.primaryNavAriaLabel}
              onMouseLeave={handleNavLeave}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  handleNavLeave();
                }
              }}
              className="relative flex items-center gap-3"
            >
              <span
                aria-hidden="true"
                className={`nav-hover-pill ${hoverPill.glide ? 'nav-hover-pill--glide' : ''}`}
                style={{
                  transform: `translate3d(${hoverPill.left}px, 0, 0)`,
                  width: `${hoverPill.width}px`,
                  opacity: hoverPill.visible ? 1 : 0,
                }}
              />
              <span
                aria-hidden="true"
                className={`nav-active-pill ${animateDesktopPill ? 'nav-active-pill--animated' : ''}`}
                style={{
                  transform: `translate3d(${desktopActivePill.left}px, 0, 0)`,
                  width: `${desktopActivePill.width}px`,
                  opacity: desktopActivePill.visible ? 1 : 0,
                }}
              />
              {navItems.map((item, index) => {
                const isLiveItem = item.to === '/live';
                return (
                  <NavLink
                    key={item.to}
                    ref={(el) => {
                      desktopItemRefs.current[index] = el;
                    }}
                    to={item.to}
                    state={isLiveItem && isCountdownPage ? { fromCountdown: true } : undefined}
                    end={item.to === '/'}
                    onClick={
                      isLiveItem ? handleLiveLinkClick : (e) => handleStandardNavClick(index, e)
                    }
                    onMouseEnter={() => handleNavEnter(index)}
                    onFocus={() => handleNavEnter(index)}
                    className={({ isActive }) => {
                      if (isLiveItem && !isActive) {
                        return 'nav-link nav-link-live-special font-body text-[13px] font-medium';
                      }
                      return `nav-link font-body text-[13px] ${
                        isActive
                          ? 'nav-link--active'
                          : 'font-medium text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
                      }`;
                    }}
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {isLiveItem && (
                        <StarSparkle
                          size={11}
                          className="twinkle nav-live-star"
                        />
                      )}
                      <span>{item.label}</span>
                    </span>
                  </NavLink>
                );
              })}
            </nav>

            <div className="flex items-center">
              <LanguageToggle />
            </div>
          </div>
        </div>
      </header>

      {showAdminLockdownNotice && (
        <div
          data-countdown-hideable="true"
          className="relative z-10 mt-2.5 flex justify-center pr-[max(1rem,env(safe-area-inset-right,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] md:mt-3 md:pr-[max(2rem,env(safe-area-inset-right,0px))] md:pl-[max(2rem,env(safe-area-inset-left,0px))]"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-[#e08b9a]/85 bg-[#fff2f4]/95 px-3.5 py-1.5 text-xs font-medium text-[#a32c42] shadow-[0_10px_28px_-10px_rgba(163,44,66,0.28)] backdrop-blur-md">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.lockdown.adminNotice}</span>
            <Link
              to="/admin"
              className="ml-0.5 rounded-full bg-[#bf354c] px-2 py-0.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
            >
              {t.lockdown.adminConsoleLink}
            </Link>
          </div>
        </div>
      )}

      {!isFullScreenToolPage && <SiteAnnouncementBanner />}

      {/* 页面主体 */}
      <div
        id="main-content"
        tabIndex={-1}
        className={`flex-1 outline-none ${isFocusedToolLayout ? 'flex flex-col' : ''}`}
      >
        <main className={`pr-[max(1rem,env(safe-area-inset-right,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] md:pr-[max(2rem,env(safe-area-inset-right,0px))] md:pl-[max(2rem,env(safe-area-inset-left,0px))] ${isFocusedToolLayout ? 'flex flex-1 flex-col' : ''}`}>
          <div
            className={`mx-auto w-full max-w-[1200px] ${
              isFocusedToolLayout ? 'flex flex-1 flex-col' : ''
            }`}
          >
            {children}
          </div>
        </main>
      </div>

      {/* 刊物风暖玻璃页脚（仅全屏工具与番茄钟隐藏；游戏页保留以便下拉查阅） */}
      {!hideFooter && (
        <footer className="mt-24 pr-[max(1rem,env(safe-area-inset-right,0px))] pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] md:pr-[max(2rem,env(safe-area-inset-right,0px))] md:pb-[max(3rem,env(safe-area-inset-bottom,0px))] md:pl-[max(2rem,env(safe-area-inset-left,0px))]">
        <div className="mx-auto max-w-[1200px]">
          <div className="glass-card-warm relative rounded-[2.5rem] p-7 sm:p-8 md:p-14">
            {isChristmas && <SnowCap variant="footer" />}
            <div className="flex flex-col gap-10 md:flex-row md:items-center md:justify-between md:gap-12">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <StarSparkle size={18} className="text-[var(--color-rose)]" />
                  <p className="font-display text-dream text-2xl font-semibold">Tarokiki</p>
                </div>
                <p
                  className={
                    isEn
                      ? 'font-script mt-4 max-w-2xl text-[clamp(1.22rem,4.6vw,1.9rem)] leading-[1.38] tracking-[0.015em] text-[var(--color-ink)] md:text-[1.9rem] lg:text-[2.2rem]'
                      : 'font-handwriting-cn mt-4 whitespace-nowrap text-[clamp(0.92rem,4.35vw,1.95rem)] leading-relaxed tracking-[0.02em] text-[var(--color-ink)] md:text-[1.95rem] lg:text-[2.6rem]'
                  }
                >
                  {isEn ? (
                    <>
                      <span className="block">
                        {t.motto.part1Prefix}
                        {t.motto.part1Highlight}
                        {t.motto.part1Suffix}
                        {t.motto.separator.trimEnd()}
                      </span>
                      <span className="block">
                        {t.motto.part2Prefix}
                        {t.motto.part2Highlight}
                        {t.motto.part2Suffix}
                      </span>
                    </>
                  ) : (
                    t.motto.fullLine
                  )}
                </p>
              </div>

              <div className="shrink-0">
                <p className="script mb-4 text-lg text-[var(--color-rose)]">
                  {t.footer.listenElsewhere}
                </p>
                <ul className="space-y-2.5">
                  <li>
                    <a
                      href={ARTIST_LINKS.bilibili}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-body link-soft text-sm font-medium text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
                    >
                      {t.footer.bilibiliProfile}
                    </a>
                  </li>
                  <li>
                    <a
                      href={ARTIST_LINKS.qqmusic}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-body link-soft text-sm font-medium text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
                    >
                      {t.footer.qqmusicArtist}
                    </a>
                  </li>
                  <li>
                    <a
                      href={ARTIST_LINKS.netease}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-body link-soft text-sm font-medium text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
                    >
                      {t.footer.neteaseArtist}
                    </a>
                  </li>
                </ul>
              </div>
            </div>

            <p className="font-body mt-10 pb-2 text-xs tracking-wide text-[var(--color-ink-mute)]">
              Supported By @Taro星
            </p>

            <div className="flex flex-col gap-3 border-t border-[var(--color-line)] pt-6 text-xs text-[var(--color-ink-mute)] md:flex-row md:items-center md:justify-between">
              <p className="script text-2xl leading-none text-[var(--color-rose)]">
                By{' '}
                <a
                  href="https://github.com/CWalkene/Tarokiki"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link-soft transition-colors hover:text-[var(--color-rose-deep)]"
                >
                  CWalkene
                </a>
              </p>
              <p className="script text-2xl leading-none text-[var(--color-rose)]">
                For{' '}
                <a
                  href={ARTIST_LINKS.bilibili}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link-soft transition-colors hover:text-[var(--color-rose-deep)]"
                >
                  Tarokiki
                </a>
              </p>
            </div>
          </div>

          <div className="font-body mt-4 select-none space-y-1.5 text-center text-[11px] leading-relaxed tracking-wide text-[var(--color-ink-mute)]/70">
            <p>{t.footer.copyrightNotice}</p>
            <p>
              <a
                href="https://beian.miit.gov.cn/"
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-[var(--color-ink-soft)]"
              >
                粤ICP备2026210615号
              </a>
            </p>
          </div>
        </div>
        </footer>
      )}

      {/* 不支持 View Transition 时的圆形扩散降级幕布 */}
      {portalBurst?.fallback && (
        <div
          key={`fb-${portalBurst.id}`}
          aria-hidden="true"
          className={`concert-portal-fallback ${
            portalBurst.theme === 'cream'
              ? 'concert-portal-fallback--cream'
              : portalBurst.theme === 'tools'
                ? 'concert-portal-fallback--tools'
                : ''
          }`}
          style={
            {
              '--portal-x': `${portalBurst.x}px`,
              '--portal-y': `${portalBurst.y}px`,
              '--portal-r': `${portalBurst.radius}px`,
            } as React.CSSProperties
          }
        />
      )}
    </div>
  );
};
