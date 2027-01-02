import React from 'react';
import { RefreshCw } from 'lucide-react';
import { getLocale } from '../../i18n/locale';
import { TRANSLATIONS } from '../../i18n/translations';
import { StarSparkle } from '../ui/EditorialOrnaments';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  public componentDidCatch(error: Error): void {
    console.error('页面渲染发生异常:', error);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const copy = TRANSLATIONS[getLocale()].errorBoundary;

    return (
      <div className="flex min-h-[60dvh] items-center justify-center py-16">
        <div className="glass-card max-w-md rounded-[2rem] px-8 py-10 text-center">
          <StarSparkle size={22} className="mx-auto text-[var(--color-rose)]" />
          <h2 className="font-display mt-4 text-2xl font-medium text-[var(--color-ink)]">
            {copy.title}
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-[var(--color-ink-soft)]">
            {copy.description}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-6 inline-flex cursor-pointer items-center gap-2 rounded-full bg-gradient-to-r from-[var(--color-rose)] to-[var(--color-violet)] px-6 py-2.5 text-xs font-semibold text-white shadow-sm transition-transform hover:scale-[1.03] active:scale-95 sm:text-sm"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{copy.reloadCta}</span>
          </button>
        </div>
      </div>
    );
  }
}
