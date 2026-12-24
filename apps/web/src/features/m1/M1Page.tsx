import "./m1.css";
import { ConfigProvider, type ThemeConfig } from "antd";
import type { ReactNode } from "react";

/**
 * Design B「安静自习」(REQ-M1-13) applies to M1 pages only (ADR-0020): the other modules keep
 * tokens.css, and the shared shell only changes its page background while an M1 page is shown.
 * Ant Design controls inside M1 take the same palette through a nested theme; antd needs hex
 * colours, which mirror the oklch tokens in m1.css.
 */
export const M1_THEME: ThemeConfig = {
  token: {
    // White on this green is 4.8:1 (WCAG AA); the lighter design green was 4.0:1.
    colorPrimary: "#2a8068",
    colorLink: "#236b57",
    colorText: "#1f3a33",
    colorTextSecondary: "#5f736d",
    colorBorder: "#d6e2dc",
    borderRadius: 12,
    controlHeight: 36,
  },
  components: {
    Segmented: {
      trackBg: "#e7ebe9",
      itemSelectedBg: "#1f3a33",
      itemSelectedColor: "#ffffff",
      itemColor: "#1f3a33",
      itemHoverColor: "#1f3a33",
      itemHoverBg: "#dbe5e0",
    },
    Table: { headerBg: "#f3f7f5", borderColor: "#e2ebe6" },
  },
};

interface M1PageProps {
  labelledBy: string;
  className?: string;
  children: ReactNode;
}

/** Root of every M1 page: the scoped palette, the sage background and the antd theme. */
export function M1Page({ labelledBy, className, children }: M1PageProps) {
  return (
    <ConfigProvider theme={M1_THEME} button={{ autoInsertSpace: false }}>
      <section aria-labelledby={labelledBy} className={className ? `m1 ${className}` : "m1"}>
        {children}
      </section>
    </ConfigProvider>
  );
}
