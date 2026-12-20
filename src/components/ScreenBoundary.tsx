import React from 'react';

interface Props {
  lang: 'en' | 'tc';
  /** Takes the user somewhere safe (e.g. back to the Plan form or the route list). */
  onRecover: () => void;
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Catches a render crash in one screen so the app never drops to a blank page:
 * shows what happened and a clear way back instead.
 */
export class ScreenBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ScreenBoundary]', error, info.componentStack);
  }

  private recover = () => {
    this.setState({ error: null });
    this.props.onRecover();
  };

  render() {
    if (!this.state.error) return this.props.children;
    const tc = this.props.lang === 'tc';
    return (
      <div
        data-screen-error="true"
        style={{ padding: '48px 24px', display: 'flex', flexDirection: 'column', gap: 14, color: 'var(--gq-ink)' }}
      >
        <div style={{ fontSize: 22, fontWeight: 400 }}>{tc ? '此頁面暫時無法顯示' : "This screen couldn't load"}</div>
        <div style={{ fontSize: 14, color: 'var(--gq-secondary)', lineHeight: 1.5 }}>
          {tc
            ? '你的資料沒有遺失。返回上一頁再試，或重新載入程式。'
            : 'Nothing you saved is lost. Go back and try again, or reload the app.'}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          <button type="button" data-screen-error-back className="gq-pill-primary" onClick={this.recover} style={{ height: 40, padding: '0 18px' }}>
            {tc ? '返回' : 'Go back'}
          </button>
          <button
            type="button"
            className="gq-chip gq-chip--outlined"
            onClick={() => window.location.reload()}
            style={{ height: 40, padding: '0 18px' }}
          >
            {tc ? '重新載入' : 'Reload'}
          </button>
        </div>
      </div>
    );
  }
}
