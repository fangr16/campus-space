import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App as AntApp, Button, Empty, Tag } from "antd";
import { useSession } from "../../lib/app-context";
import { fetchNotifications, markNotificationRead, notificationQueryKey } from "./api";
import { toNotificationViews, unreadBadgeText } from "./notifications.model";
import "./notifications.css";

/** REQ-D3-02: a signed-in user's own inbox, with mark-as-read actions. */
export function NotificationsPage() {
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const session = useSession();
  const userId = session?.user.sub ?? "";
  const inbox = useQuery({
    queryKey: notificationQueryKey(userId),
    queryFn: fetchNotifications,
    enabled: Boolean(userId),
  });
  const markRead = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: async () => {
      message.success("已标为已读");
      await queryClient.invalidateQueries({ queryKey: notificationQueryKey(userId) });
    },
    onError: (error) => {
      message.error(error instanceof Error ? error.message : "标记失败，请稍后再试");
    },
  });

  if (!session) return null;
  const unreadCount = inbox.data?.unreadCount ?? 0;
  const unreadLabel = unreadBadgeText(unreadCount);
  const views = inbox.data ? toNotificationViews(inbox.data) : [];

  return (
    <section aria-labelledby="notifications-title">
      <header className="page__head">
        <div>
          <p className="page__eyebrow">D · 公共消息</p>
          <h1 id="notifications-title" className="page__title">
            消息中心
          </h1>
          <p className="page__lede">这里只显示发给当前登录账号的消息，可查看内容并标记已读。</p>
        </div>
      </header>

      {inbox.isPending ? (
        <p className="state" role="status">
          正在加载消息…
        </p>
      ) : null}
      {inbox.isError ? (
        <Alert
          type="error"
          showIcon
          role="alert"
          message={`加载消息失败：${inbox.error instanceof Error ? inbox.error.message : "请稍后再试"}`}
          action={
            <Button size="small" onClick={() => void inbox.refetch()}>
              重试
            </Button>
          }
        />
      ) : null}

      {inbox.data ? (
        <>
          <div
            className="notifications-summary"
            data-testid="notification-summary"
            data-unread-count={unreadCount}
            aria-live="polite"
          >
            {unreadLabel ? `未读消息 ${unreadCount} 条` : "没有未读消息"}
          </div>
          {views.length === 0 ? (
            <Empty description="暂时没有消息。" />
          ) : (
            <ul className="notifications-list" aria-label="消息列表">
              {views.map((item) => (
                <li
                  key={item.id}
                  className="notification-card"
                  data-notification-id={item.id}
                  data-unread={item.isUnread ? "true" : "false"}
                >
                  <div className="notification-card__head">
                    <h2 className="notification-card__title">{item.title}</h2>
                    <Tag color={item.isUnread ? "volcano" : "default"}>
                      {item.isUnread ? "未读" : "已读"}
                    </Tag>
                  </div>
                  <p className="notification-card__body">{item.body}</p>
                  <div className="notification-card__meta">
                    <time dateTime={item.createdAt}>{item.createdLabel}</time>
                    {item.isUnread ? (
                      <Button
                        size="small"
                        type="primary"
                        ghost
                        loading={markRead.isPending && markRead.variables === item.id}
                        disabled={markRead.isPending}
                        onClick={() => markRead.mutate(item.id)}
                      >
                        标为已读
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </section>
  );
}
