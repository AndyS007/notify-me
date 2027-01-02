import React from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "@components/Screen";
import { StyleSheet, useUnistyles } from "react-native-unistyles";
import {
  useDeleteDevice,
  useDevices,
  useUpdateDevicePushEnabled,
  type DeviceResponse,
} from "@api/devices";
import { ScreenHeader } from "@components/ScreenHeader";
import { BrowserPushControl } from "@services/browser-notifications";

function DeviceCard({ device }: { device: DeviceResponse }) {
  const { theme } = useUnistyles();
  const { mutate: updatePushEnabled, isPending } = useUpdateDevicePushEnabled();

  const { mutate: deleteDevice, isPending: isDeleting } = useDeleteDevice();
  const name =
    device.platform === "web"
      ? `Web browser · ${device.deviceId?.slice(0, 8)}`
      : (device.deviceName ?? device.model ?? "Unknown Device");
  const busy = isPending || isDeleting || !device.id;

  const confirmDelete = () => {
    const { id } = device;
    if (!id || busy) return;
    Alert.alert(
      "Delete device?",
      `Remove “${name}” from your devices and stop push notifications to it? Past notifications will be kept. Opening the app on that device may restore it.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            deleteDevice(id, {
              onError: () =>
                Alert.alert("Couldn’t delete device", "Please try again."),
            }),
        },
      ],
    );
  };

  const updatedAt = device.updatedAt ? new Date(device.updatedAt) : null;
  const lastSeen = updatedAt
    ? updatedAt.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  const pushEnabled = device.pushEnabled ?? true;
  const isWeb = device.platform === "web";
  const hasToken = !!device.expoPushToken;

  const onTogglePush = (next: boolean) => {
    if (!device.id) return;
    updatePushEnabled({ id: device.id, pushEnabled: next });
  };

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.deviceName} numberOfLines={1}>
          {name}
        </Text>
        {lastSeen && <Text style={styles.lastSeen}>Last seen {lastSeen}</Text>}
      </View>

      <View style={styles.pushRow}>
        <View style={styles.pushTextCol}>
          <Text style={styles.pushLabel}>Push notifications</Text>
          <Text style={styles.pushHint}>
            {isWeb
              ? "Controls browser system notifications. Alerts also need browser permission."
              : hasToken
                ? "Receive notifications from other devices on this one"
                : "No push token — open the app on this device to register"}
          </Text>
        </View>
        <Switch
          value={pushEnabled}
          onValueChange={onTogglePush}
          disabled={(!isWeb && !hasToken) || busy}
          trackColor={{ false: theme.colors.border, true: theme.colors.accent }}
        />
      </View>

      <View style={styles.metaRow}>
        <Text style={styles.metaLabel}>Brand</Text>
        <Text style={styles.metaValue}>{device.brand ?? "—"}</Text>
      </View>
      <View style={styles.metaRow}>
        <Text style={styles.metaLabel}>Model</Text>
        <Text style={styles.metaValue}>{device.model ?? "—"}</Text>
      </View>
      <View style={styles.metaRow}>
        <Text style={styles.metaLabel}>OS</Text>
        <Text style={styles.metaValue}>
          {device.osName && device.osVersion
            ? `${device.osName} ${device.osVersion}`
            : (device.osName ?? "—")}
        </Text>
      </View>
      <View style={styles.metaRow}>
        <Text style={styles.metaLabel}>App version</Text>
        <Text style={styles.metaValue}>{device.appVersion ?? "—"}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Delete ${name}`}
        disabled={busy}
        onPress={confirmDelete}
        style={styles.deleteButton}
      >
        <Text style={[styles.deleteText, busy && styles.disabled]}>
          {isDeleting ? "Deleting…" : "Delete device"}
        </Text>
      </Pressable>
    </View>
  );
}

export default function DevicesScreen() {
  const { data: devices, isLoading, refetch, isRefetching } = useDevices();
  const { theme } = useUnistyles();

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScreenHeader
        title="Devices"
        rightContent={
          devices && devices.length > 0 ? (
            <Text style={styles.subtitle}>{devices.length} registered</Text>
          ) : null
        }
      />

      {isLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.colors.textSecondary} />
        </View>
      ) : (
        <FlatList
          data={devices ?? []}
          keyExtractor={(d) => d.id ?? d.deviceId ?? Math.random().toString()}
          renderItem={({ item }) => <DeviceCard device={item} />}
          ListHeaderComponent={BrowserPushControl}
          ListEmptyComponent={
            <View style={styles.centered}>
              <Text style={styles.emptyText}>No devices registered</Text>
            </View>
          }
          style={styles.list}
          contentContainerStyle={
            (devices?.length ?? 0) === 0
              ? styles.emptyContent
              : styles.listContent
          }
          onRefresh={refetch}
          refreshing={isRefetching}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  subtitle: {
    color: theme.colors.textTertiary,
    fontSize: 14,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: {
    color: theme.colors.textTertiary,
    fontSize: 16,
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  list: {
    flex: 1,
  },
  emptyContent: {
    flex: 1,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 12,
    padding: 16,
    gap: 8,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 4,
  },
  deviceName: {
    color: theme.colors.text,
    fontSize: 16,
    fontWeight: "600",
    flex: 1,
    marginRight: 8,
  },
  lastSeen: {
    color: theme.colors.textTertiary,
    fontSize: 12,
  },
  pushRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    marginVertical: 4,
    gap: 12,
  },
  pushTextCol: {
    flex: 1,
    gap: 2,
  },
  pushLabel: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "600",
  },
  pushHint: {
    color: theme.colors.textTertiary,
    fontSize: 12,
  },
  deleteButton: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    marginTop: 4,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  deleteText: {
    color: theme.colors.badge,
    fontSize: 15,
    fontWeight: "600",
  },
  disabled: {
    opacity: 0.5,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  metaLabel: {
    color: theme.colors.textSecondary,
    fontSize: 13,
  },
  metaValue: {
    color: theme.colors.textSecondary,
    fontSize: 13,
  },
}));
