import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error?.message || 'Неизвестная ошибка приложения';
    try {
      const parsed = JSON.parse(message) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        message = parsed.error.includes('Quota exceeded')
          ? 'Превышен дневной лимит бесплатной базы данных Firebase. Квота обновится завтра.'
          : `Ошибка облачной синхронизации (${parsed.operationType ?? 'firestore'}): ${parsed.error}`;
      }
    } catch {
      // plain error string
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Minecraft ErrorBoundary:', error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14171d] p-4 text-white">
          <div className="mc-panel-dark w-full max-w-[460px] p-5 flex flex-col gap-4">
            <h1 className="font-pixel text-base text-[#f87171] mc-text-shadow">
              Произошла ошибка
            </h1>
            <p className="text-xs text-[#e2e8f0] leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mc-btn-primary w-full py-2.5 font-pixel text-xs cursor-pointer"
            >
              Перезагрузить игру
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
