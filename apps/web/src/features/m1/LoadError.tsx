import { Button } from "antd";
import { describeError } from "./reservation.model";

interface LoadErrorProps {
  /** What failed to load, e.g. "自习室". */
  what: string;
  error: unknown;
  onRetry: () => void;
}

/** A failed load in M1: a plain Chinese reason and a way to try again (REQ-M1-13). */
export function LoadError({ what, error, onRetry }: LoadErrorProps) {
  return (
    <p className="state" data-kind="error" role="alert">
      <span>
        {what}没有加载出来：{describeError(error)}
      </span>
      <Button size="small" onClick={onRetry}>
        重试
      </Button>
    </p>
  );
}
