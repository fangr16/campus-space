import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router";

interface BoundaryProps {
  children: ReactNode;
}

interface ResettableProps extends BoundaryProps {
  /** A new value clears a crash, so moving to another address recovers. */
  resetKey: string;
}

interface BoundaryState {
  failed: boolean;
}

class Boundary extends Component<ResettableProps, BoundaryState> {
  override state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // No error reporting service exists yet; the browser console keeps the details.
    console.error("page crashed", error, info.componentStack);
  }

  override componentDidUpdate(previous: ResettableProps): void {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  override render(): ReactNode {
    return this.state.failed ? <PageCrashed /> : this.props.children;
  }
}

function PageCrashed() {
  return (
    <main className="crashed" role="alert" aria-labelledby="crashed-title">
      <h1 id="crashed-title" className="crashed__title">
        页面出错了
      </h1>
      <p className="crashed__text">
        这一页没能显示出来。刷新一下通常就好了；一直这样的话，请告诉管理员。
      </p>
      <p className="crashed__actions">
        <button type="button" className="crashed__reload" onClick={() => window.location.reload()}>
          刷新
        </button>
        <a href="/">回到首页</a>
      </p>
    </main>
  );
}

/**
 * Catches a crash while drawing any page (TASK-084, 组长 2026-12-24: 整个网站一起加), so people
 * see what happened and how to go on instead of a blank screen. A change of address, query
 * string included, clears the crash; pages that did not crash are never remounted by it.
 */
export function PageErrorBoundary({ children }: BoundaryProps) {
  const { pathname, search } = useLocation();
  return <Boundary resetKey={`${pathname}${search}`}>{children}</Boundary>;
}
