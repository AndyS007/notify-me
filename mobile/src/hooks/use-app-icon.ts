import { useState, useEffect } from "react";
import { Platform } from "react-native";
import { sharedIcon } from "@api/app-icons";
import { SMS_PACKAGE_NAME } from "@db/app-settings";
import { loadAppIcon } from "@services/app-list-service";

export function useAppIcon(packageName: string, enabled = false) {
  const [icon, setIcon] = useState<{ pkg: string; data: string } | null>(null);

  useEffect(() => {
    if (!packageName || packageName === SMS_PACKAGE_NAME) return;
    let cancelled = false;
    async function load() {
      const local = await loadAppIcon(packageName);
      if (cancelled) return;
      if (local) {
        setIcon({ pkg: packageName, data: local });
        if (enabled && Platform.OS === "android") {
          void sharedIcon(packageName, local);
        }
      } else if (Platform.OS !== "android" || enabled) {
        const data = await sharedIcon(packageName);
        if (!cancelled && data) setIcon({ pkg: packageName, data });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [packageName, enabled]);

  return icon?.pkg === packageName ? icon.data : null;
}
