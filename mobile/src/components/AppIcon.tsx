import { Ionicons } from "@expo/vector-icons";
import { SMS_PACKAGE_NAME } from "@db/app-settings";
import React, { useState } from "react";
import { Image, View, Text, StyleSheet } from "react-native";

type Props = {
  packageName: string;
  iconUri?: string | null;
  appName: string;
  size?: number;
};

export function AppIcon(props: Props) {
  if (props.packageName === SMS_PACKAGE_NAME) {
    return <SmsIcon size={props.size ?? 44} />;
  }
  return <IconContent key={props.iconUri} {...props} />;
}

// Bundled Ionicons glyph: no app installation, cache, or network required.
function SmsIcon({ size }: { size: number }) {
  return (
    <View
      style={[
        styles.container,
        styles.smsIcon,
        { width: size, height: size, borderRadius: size / 5 },
      ]}
    >
      <Ionicons name="chatbubble-ellipses" size={size * 0.6} color="#fff" />
    </View>
  );
}

function IconContent({ iconUri, appName, size = 44 }: Props) {
  const [loaded, setLoaded] = useState(false);
  const initial = (appName[0] ?? "?").toUpperCase();

  return (
    <View
      style={[
        styles.container,
        { width: size, height: size, borderRadius: size / 5 },
        !loaded && { backgroundColor: stringToColor(appName) },
      ]}
    >
      {!loaded && (
        <Text style={[styles.initial, { fontSize: size * 0.42 }]}>
          {initial}
        </Text>
      )}
      {iconUri && (
        <Image
          source={{ uri: iconUri }}
          style={[StyleSheet.absoluteFill, { width: size, height: size }]}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(false)}
        />
      )}
    </View>
  );
}

function stringToColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const h = Math.abs(hash) % 360;
  return `hsl(${h}, 45%, 38%)`;
}

const styles = StyleSheet.create({
  container: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  smsIcon: {
    backgroundColor: "#16834C",
  },
  initial: {
    color: "#fff",
    fontWeight: "700",
  },
});
