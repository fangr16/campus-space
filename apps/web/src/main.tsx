import "./styles/global.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App as AntApp, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./app";
import { authStore } from "./lib/app-context";
import { clearCacheOnSignOut } from "./lib/session-cache";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false } },
});
// One person's answers never outlive their session on a shared computer.
clearCacheOnSignOut(authStore, queryClient);

/** Ant Design theme mapped to the tokens in styles/tokens.css. */
const theme = {
  token: {
    colorPrimary: "#b23a2f",
    colorText: "#2b2f3a",
    colorBorder: "#e3e0d9",
    borderRadius: 6,
    fontFamily: "var(--font-sans)",
  },
};

const root = document.getElementById("root");
if (!root) throw new Error("#root element is missing from index.html");

createRoot(root).render(
  <StrictMode>
    <ConfigProvider locale={zhCN} theme={theme}>
      <AntApp>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
);
