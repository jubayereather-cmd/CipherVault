import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let displayMessage = 'An unexpected error occurred while loading your vault.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; path?: string };
      if (parsed?.error) {
        displayMessage = `Cloud sync error: ${parsed.error}`;
      }
    } catch {
      if (error.message && error.message.length < 220) {
        displayMessage = error.message;
      }
    }
    return { hasError: true, message: displayMessage };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled app error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#f5f4f0] dark:bg-[#0a0d0c] text-[#141917] dark:text-[#f4f2ec] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#111614] border border-[#dedcd3] dark:border-[#222d28] rounded-2xl p-6 text-center space-y-4">
            <div className="w-11 h-11 rounded-xl bg-[#c94a4a]/15 text-[#c94a4a] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h1 className="text-base font-semibold">Something went wrong</h1>
              <p className="text-xs text-[#515a55] dark:text-[#a4aca7] leading-relaxed">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-10 px-4 rounded-lg bg-[#c88a2e] hover:bg-[#b57b24] text-[#0a0d0c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
