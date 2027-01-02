import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { AppState } from "react-native";
import { watchRelativeTimeClock } from "@utils/relative-time-clock";

/** One clock per focused notification list. */
export function useRelativeTime() {
  const [now, setNow] = useState(Date.now);
  useFocusEffect(
    useCallback(() => watchRelativeTimeClock(AppState, setNow), []),
  );
  return now;
}
