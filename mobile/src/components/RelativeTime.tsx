import { useFocusEffect } from "expo-router";
import React, {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { AppState, Text, type TextProps } from "react-native";
import { formatRelativeTime } from "@utils/format-time";
import { watchRelativeTimeClock } from "@utils/relative-time-clock";

const ClockContext = createContext<number | undefined>(undefined);

/** Refresh only clock consumers; keep the list and summary data unchanged. */
export function RelativeTimeClock({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(Date.now);
  useFocusEffect(
    useCallback(() => watchRelativeTimeClock(AppState, setNow), []),
  );

  return <ClockContext.Provider value={now}>{children}</ClockContext.Provider>;
}

export function RelativeTimeText({
  timestamp,
  ...props
}: TextProps & { timestamp: number }) {
  const now = useContext(ClockContext);
  return <Text {...props}>{formatRelativeTime(timestamp, now)}</Text>;
}
