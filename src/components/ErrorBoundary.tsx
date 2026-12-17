import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  compact?: boolean;
  title?: string;
  resetLabel?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'حدث خطأ غير متوقع في التطبيق.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('App ErrorBoundary caught:', error);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      const { compact, title, resetLabel, onReset } = this.props;
      return (
        <div
          dir="rtl"
          className={`${
            compact ? 'flex-1 min-h-[320px] h-full' : 'min-h-screen'
          } bg-[#0b0f19] text-slate-100 flex items-center justify-center p-6`}
        >
          <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-rose-500/40 p-6 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="text-base font-bold text-slate-100">
              {title || 'حدث خطأ غير متوقع أثناء التشغيل'}
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              بيانات مشاريعك ورسوماتك محفوظة بأمان على جهازك. يمكنك إعادة المحاولة للمتابعة.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(compact || onReset) && (
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white transition-colors"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{resetLabel || 'إعادة فتح لوحة الرسم'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl text-sm font-bold transition-colors ${
                  compact || onReset
                    ? 'border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة تحميل التطبيق</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
