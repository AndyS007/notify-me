import { Alert } from "@components/Alert";
import {
  isCapturePaused,
  setCapturePaused,
} from "@services/app-settings-service";
import { reportError } from "@utils/error-reporter";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

/** Device-local capture state and its persisted toggle. */
export function useNotificationCapture() {
  const [paused, setPaused] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    void isCapturePaused().then(setPaused).catch(reportError);
  }, []);

  const onToggle = useCallback(async () => {
    if (paused === null || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const nextPaused = !paused;
    try {
      await setCapturePaused(nextPaused);
      setPaused(nextPaused);
      Alert.alert(
        nextPaused ? "Capture paused" : "Capture resumed",
        nextPaused
          ? "New notifications will not be recorded or forwarded until you resume."
          : "New notifications from enabled apps will be recorded again.",
      );
    } catch (err) {
      reportError(err);
      Alert.alert("Could not change capture setting", "Please try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [paused]);

  return { paused, saving, onToggle };
}
