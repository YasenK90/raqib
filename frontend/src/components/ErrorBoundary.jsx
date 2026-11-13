import React from 'react';

// ERROR BOUNDARY — a render throw in any lazy page currently means a
// permanent white screen with zero telemetry. This boundary catches render
// errors in the whole router subtree, offers a real recovery action, and
// reports to Sentry when configured (Sentry.captureException via the global
// window.Sentry handle set by main.jsx).

export class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error, info) {
        // Sentry (when initialized in main.jsx) hooks window.onerror, but
        // render throws inside boundaries are only visible here.
        if (window.Sentry) {
            window.Sentry.captureException(error, { extra: { componentStack: info?.componentStack } });
        }
        console.error('Render error caught by boundary:', error);
    }

    handleReload() {
        window.location.reload();
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="flex min-h-screen items-center justify-center bg-background px-6">
                    <div className="max-w-md text-center">
                        <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-kicker) text-primary">
                            Sentinel
                        </p>
                        <h1 className="mt-3 font-display text-3xl font-medium text-foreground">
                            {this.props.title || 'Something went wrong'}
                        </h1>
                        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                            {this.props.body || 'An unexpected error occurred. Reloading usually fixes it — if it persists, the team has been notified.'}
                        </p>
                        <button
                            onClick={this.handleReload}
                            className="mt-6 inline-flex items-center rounded-[2px] bg-primary px-5 py-2 font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-button) text-primary-foreground hover:shadow-[0_4px_24px_var(--gold-dim)]"
                        >
                            {this.props.reloadLabel || 'Reload'}
                        </button>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}
