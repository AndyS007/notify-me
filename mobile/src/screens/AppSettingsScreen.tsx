import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  SectionList,
  Pressable,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "@components/Screen";
import { StyleSheet, useUnistyles } from "react-native-unistyles";
import { useAppSettings } from "@hooks/use-app-settings";
import { useAppIcon } from "@hooks/use-app-icon";
import { AppIcon } from "@components/AppIcon";
import { ScreenHeader } from "@components/ScreenHeader";
import { SMS_PACKAGE_NAME, type AppSettingRow } from "@db/app-settings";
import { Alert } from "@components/Alert";
import { reportError } from "@utils/error-reporter";
import {
  buildAppSettingsSections,
  type AppSettingsSection,
} from "./app-settings-sections";

function AppSettingsRow({
  item,
  onToggle,
}: {
  item: AppSettingRow;
  onToggle: (pkg: string, appName: string, value: boolean) => Promise<void>;
}) {
  const { theme } = useUnistyles();
  const icon = useAppIcon(item.packageName, item.enabled);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const handleToggle = async (value: boolean) => {
    if (!item.canToggle || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await onToggle(item.packageName, item.appName, value);
    } catch (err) {
      reportError(err);
      Alert.alert("Could not save setting", "Please try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <View style={styles.row}>
      <AppIcon
        packageName={item.packageName}
        iconUri={icon}
        appName={item.appName}
        size={40}
      />
      <View style={styles.info}>
        <Text style={styles.appName} numberOfLines={1}>
          {item.appName}
        </Text>
        <Text style={styles.packageName} numberOfLines={1}>
          {item.packageName === SMS_PACKAGE_NAME
            ? "Incoming text messages"
            : item.packageName}
        </Text>
      </View>
      <Switch
        value={item.enabled}
        disabled={!item.canToggle || saving}
        onValueChange={handleToggle}
        trackColor={{
          false: theme.colors.border,
          true: theme.colors.accent,
        }}
        thumbColor="#ffffff"
      />
    </View>
  );
}

export default function AppSettingsScreen() {
  const [showSystem, setShowSystem] = useState(false);
  const { settings, installedPackages, loading, loadError, refresh, toggle } =
    useAppSettings();
  const { theme } = useUnistyles();
  const [search, setSearch] = useState("");

  const sections = useMemo(
    () =>
      loading || loadError
        ? []
        : buildAppSettingsSections(
            settings,
            installedPackages,
            showSystem,
            search,
          ),
    [settings, installedPackages, showSystem, search, loading, loadError],
  );

  const renderItem = useCallback(
    ({ item }: { item: AppSettingRow }) => (
      <AppSettingsRow item={item} onToggle={toggle} />
    ),
    [toggle],
  );

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <ScreenHeader title="App Settings" />

      <Text style={styles.intro}>
        New apps are off by default. Turn on only the apps whose notifications
        you want to save.
      </Text>

      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search apps..."
          placeholderTextColor={theme.colors.placeholder}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      <Pressable
        style={styles.systemToggleBtn}
        onPress={() => setShowSystem((v) => !v)}
      >
        <Text style={styles.systemToggleText}>
          {showSystem ? "Hide system apps" : "Show system apps"}
        </Text>
      </Pressable>

      <SectionList<AppSettingRow, AppSettingsSection>
        sections={sections}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            {section.title === "Recommended" && (
              <Text style={styles.sectionSubtitle}>
                Popular messaging apps on this device
              </Text>
            )}
          </View>
        )}
        keyExtractor={(item) => item.packageName}
        renderItem={renderItem}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                {loadError
                  ? "Could not load app settings"
                  : search
                    ? "No matching apps"
                    : "No apps found"}
              </Text>
            </View>
          ) : undefined
        }
        refreshing={loading}
        onRefresh={refresh}
        ListFooterComponent={<View style={styles.listFooter} />}
        contentContainerStyle={
          sections.length === 0 ? styles.emptyContent : styles.listContent
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  intro: {
    marginHorizontal: 16,
    marginBottom: 14,
    color: theme.colors.textTertiary,
    fontSize: 14,
    lineHeight: 20,
  },
  sectionHeader: {
    backgroundColor: theme.colors.background,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 8,
  },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: 17,
    fontWeight: "600",
  },
  sectionSubtitle: {
    color: theme.colors.textTertiary,
    fontSize: 12,
    marginTop: 4,
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  searchInput: {
    backgroundColor: theme.colors.surface,
    color: theme.colors.text,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  systemToggleBtn: {
    marginHorizontal: 16,
    marginBottom: 8,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: "center",
  },
  systemToggleText: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "500",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: 0.5,
    borderBottomColor: theme.colors.divider,
  },
  info: {
    flex: 1,
    gap: 2,
  },
  appName: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "500",
  },
  packageName: {
    color: theme.colors.textTertiary,
    fontSize: 12,
  },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: {
    color: theme.colors.textTertiary,
    fontSize: 16,
  },
  listContent: {
    paddingBottom: 40,
  },
  emptyContent: {
    flex: 1,
  },
  listFooter: {
    height: 40,
  },
}));
