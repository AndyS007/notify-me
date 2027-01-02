import type { ReactNode } from "react";

// Native devices use Expo push.
export function BrowserNotifications({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
export async function disableBrowserPush() {}
export function BrowserPushControl() {
  return null;
}
