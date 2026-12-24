import type { AdminRoom, ScreenLink } from "@campus/contracts";
import { useMutation } from "@tanstack/react-query";
import { App as AntApp, Button, Modal, Popconfirm, Typography } from "antd";
import { useState } from "react";
import { describeAdminError, formatMoment } from "./admin.model";
import { issueScreen } from "./admin-api";

interface ScreenDialogProps {
  room: AdminRoom;
  open: boolean;
  timeZone: string;
  onClose: () => void;
  /** A new link was issued; the page refreshes the room's screen date. */
  onIssued: () => void;
}

/**
 * The classroom screen of a room (REQ-M1-05): issue its link, or replace a lost or leaked one.
 * The link carries the screen's key, so it is shown once and never stored in the page.
 */
export function ScreenDialog({ room, open, timeZone, onClose, onIssued }: ScreenDialogProps) {
  const { message } = AntApp.useApp();
  const [link, setLink] = useState<ScreenLink | null>(null);
  const issue = useMutation({
    mutationFn: () => issueScreen(room.id),
    onSuccess: (issued) => {
      setLink(issued);
      onIssued();
    },
    onError: (error) => message.error(describeAdminError(error, "没有生成成功，请稍后再试")),
  });
  const url = link ? `${window.location.origin}${link.path}` : "";
  const close = () => {
    setLink(null);
    onClose();
  };

  return (
    <Modal open={open} title="签到屏幕" onCancel={close} footer={null} destroyOnHidden>
      <div className="screen-dialog" data-testid="screen-dialog">
        {link ? (
          <>
            <p className="item-panel__warn" role="status">
              这个链接只显示这一次，关掉后就看不到了。请直接在教室屏幕的浏览器里打开它。
            </p>
            <Typography.Paragraph
              className="screen-dialog__link"
              copyable={{ text: url, tooltips: ["复制链接", "已复制"] }}
              data-testid="screen-link"
            >
              {url}
            </Typography.Paragraph>
            <a href={url} target="_blank" rel="noopener noreferrer">
              在新窗口打开
            </a>
          </>
        ) : (
          <>
            <p>
              {room.screenIssuedAt
                ? `现在的屏幕链接是 ${formatMoment(room.screenIssuedAt, timeZone)} 生成的。换新链接后旧链接马上失效，教室屏幕要打开新链接。`
                : "这间自习室还没有签到屏幕。没有屏幕时学生签不了到，也不会被记违约。"}
            </p>
            {room.screenIssuedAt ? (
              <Popconfirm
                title="换一个新链接？"
                description="旧链接和它显示的签到码会马上失效。"
                okText="换新链接"
                cancelText="不换"
                onConfirm={() => issue.mutate()}
              >
                <Button loading={issue.isPending}>换一个新链接</Button>
              </Popconfirm>
            ) : (
              <Button type="primary" loading={issue.isPending} onClick={() => issue.mutate()}>
                生成屏幕链接
              </Button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
