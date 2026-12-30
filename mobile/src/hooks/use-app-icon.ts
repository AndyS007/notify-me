import { useState, useEffect } from "react";
import { Platform } from "react-native";
import { sharedIcon } from "@api/app-icons";
import { SMS_PACKAGE_NAME } from "@db/app-settings";
import { loadAppIcon } from "@services/app-list-service";

export function useAppIcon(packageName: string, enabled = false) {
  const [icon, setIcon] = useState<{ pkg: string; uri: string } | null>(null);

  useEffect(() => {
    if (!packageName || packageName === SMS_PACKAGE_NAME) return;
    let cancelled = false;
    async function load() {
      const local = await loadAppIcon(packageName);
      if (cancelled) return;
      if (local) {
        setIcon({ pkg: packageName, uri: local });
        if (enabled && Platform.OS === "android") {
          void sharedIcon(packageName, local);
        }
      } else if (Platform.OS !== "android" || enabled) {
        const uri = await sharedIcon(packageName);
        if (!cancelled && uri) setIcon({ pkg: packageName, uri });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [packageName, enabled]);

  return icon?.pkg === packageName ? icon.uri : null;
}
