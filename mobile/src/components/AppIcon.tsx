import React, { useState } from "react";
import { Image, View, Text, StyleSheet } from "react-native";

type Props = {
  iconUri?: string | null;
  appName: string;
  size?: number;
};

export function AppIcon(props: Props) {
  return <IconContent key={props.iconUri} {...props} />;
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
  initial: {
    color: "#fff",
    fontWeight: "700",
  },
});
