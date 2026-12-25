import "./m1.css";
import { useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router";
import { ApiClientError } from "../../lib/api-client";
import { fetchScreen } from "./api";
import { checkInLink, formatCode, screenKeyFromHash, secondsLeft } from "./screen.model";

const REFRESH_MS = 15_000;
const CODE_STEP_SECONDS = 300;

/**
 * The classroom screen (REQ-M1-05, ADR-0021): the rotating check-in code in large type, a
 * countdown to the next one, a QR code that opens the check-in page, and how many seats are
 * free now. It runs without a user session; the room's screen key comes from the link's
 * fragment (#key=…) and goes to the API in a header.
 */
export function ScreenPage() {
  const { roomId = "" } = useParams();
  const key = useMemo(() => screenKeyFromHash(window.location.hash), []);
  const screen = useQuery({
    queryKey: ["m1", "screen", roomId],
    queryFn: () => fetchScreen(roomId, key),
    enabled: key !== "",
    refetchInterval: REFRESH_MS,
    retry: (failures, error) =>
      !(error instanceof ApiClientError && error.status === 404) && failures < 3,
  });

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Fetch the next code the moment the current one expires, not up to 15 s later.
  const { data, refetch } = screen;
  useEffect(() => {
    if (!data) return;
    const due = new Date(data.validUntil).getTime() - Date.now() + 300;
    const timer = window.setTimeout(() => void refetch(), Math.max(due, 1000));
    return () => window.clearTimeout(timer);
  }, [data, refetch]);

  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    let current = true;
    QRCode.toDataURL(checkInLink(window.location.origin, data.roomId, data.code), {
      margin: 1,
      width: 360,
      errorCorrectionLevel: "M",
      color: { dark: "#1f3a33", light: "#ffffff" },
    })
      .then((url) => current && setQr(url))
      .catch(() => current && setQr(null));
    return () => {
      current = false;
    };
  }, [data]);

  if (key === "") {
    return <ScreenMessage text="这个链接缺少屏幕密钥。请向管理员要这间自习室完整的屏幕链接。" />;
  }
  if (screen.isError && !data) {
    const missing = screen.error instanceof ApiClientError && screen.error.status === 404;
    return (
      <ScreenMessage
        text={
          missing
            ? "屏幕链接无效，或者已经被重新生成。请向管理员要新的屏幕链接。"
            : "暂时连不上服务器，正在重试…"
        }
      />
    );
  }
  if (!data) return <ScreenMessage text="正在加载签到码…" />;

  const left = secondsLeft(data.validUntil, now);
  const clock = now.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return (
    <main className="m1 m1-screen" aria-labelledby="screen-title">
      <header className="m1-screen__head">
        <div>
          <p className="m1-screen__eyebrow">{data.roomCode} · 自习座位签到</p>
          <h1 id="screen-title" className="m1-screen__title">
            {data.roomName}
          </h1>
        </div>
        <p className="m1-screen__clock">{clock}</p>
      </header>

      <section className="m1-screen__body">
        <div className="m1-screen__code-card">
          <p className="m1-screen__label">签到码</p>
          <p className="m1-screen__code" data-testid="screen-code" aria-live="polite">
            {formatCode(data.code)}
          </p>
          <div
            className="m1-screen__countdown"
            role="progressbar"
            aria-label="距离换码"
            aria-valuemin={0}
            aria-valuemax={CODE_STEP_SECONDS}
            aria-valuenow={left}
          >
            <span
              className="m1-screen__countdown-fill"
              style={{ width: `${(left / CODE_STEP_SECONDS) * 100}%` }}
            />
          </div>
          <p className="m1-screen__hint">
            {left} 秒后换新的签到码。在「我的预约」里输入签到码，或用手机扫屏幕上的二维码签到。
          </p>
          {screen.isError ? (
            <p className="m1-screen__hint" role="status">
              连接中断，正在重试；显示的签到码可能已经过期。
            </p>
          ) : null}
        </div>
        <figure className="m1-screen__qr">
          {qr ? <img src={qr} alt="扫码签到" width={300} height={300} /> : null}
          <figcaption>手机扫码签到</figcaption>
        </figure>
      </section>

      <footer className="m1-screen__foot">
        现在空座 <b className="m1-screen__free">{data.freeNow}</b> / {data.seatCount} · 预约开始前
        15 分钟到开始后 15 分钟内签到，超时未签到会自动取消并记一次违约
      </footer>
    </main>
  );
}

function ScreenMessage({ text }: { text: string }) {
  return (
    <main className="m1 m1-screen m1-screen--message">
      <p role="status">{text}</p>
    </main>
  );
}
