import { Alert } from "@components/Alert";
import { db } from "@db";
import {
  deleteAppNotifications,
  queryNotificationIds,
} from "@db/notifications";
import { pushSync } from "@services/sync-service";
import { reportError } from "@utils/error-reporter";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";

export function useNotificationSelection(
  packageName: string,
  displayName: string,
  refresh: () => Promise<void>,
) {
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [allSelected, setAllSelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const cancelSelection = useCallback(() => {
    setSelecting(false);
    setSelectedIds(new Set());
    setAllSelected(false);
  }, []);
  useEffect(() => cancelSelection(), [packageName, cancelSelection]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!selecting) return false;
        if (!busyRef.current) cancelSelection();
        return true;
      });
      return () => sub.remove();
    }, [selecting, cancelSelection]),
  );

  const beginSelection = useCallback((id?: number) => {
    setSelecting(true);
    setSelectedIds(new Set(id === undefined ? [] : [id]));
    setAllSelected(false);
  }, []);

  const toggle = useCallback((id: number) => {
    if (busyRef.current) return;
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAllSelected(false);
  }, []);

  const selectAll = useCallback(async () => {
    if (busyRef.current) return;
    if (allSelected) {
      setSelectedIds(new Set());
      setAllSelected(false);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      // Read only IDs, not all message contents, including unloaded pages.
      const ids = await queryNotificationIds(db, packageName);
      setSelectedIds(new Set(ids));
      setAllSelected(true);
    } catch (err) {
      reportError(err);
      Alert.alert("Could not select messages", "Please try again.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [allSelected, packageName]);

  const remove = useCallback(
    async (ids?: number[]) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        await deleteAppNotifications(db, packageName, ids);
        cancelSelection();
      } catch (err) {
        reportError(err);
        Alert.alert("Could not finish deleting messages", "Please try again.");
      } finally {
        // Even if one batch fails, show and sync any deletions already saved.
        await refresh().catch(reportError);
        pushSync().catch(reportError);
        busyRef.current = false;
        setBusy(false);
      }
    },
    [packageName, refresh, cancelSelection],
  );

  const confirmDelete = useCallback(
    (ids?: number[]) => {
      if (busyRef.current || !packageName || ids?.length === 0) return;
      const all = ids === undefined;
      Alert.alert(
        all
          ? "Clear all messages?"
          : `Delete ${ids.length} selected message${ids.length === 1 ? "" : "s"}?`,
        all
          ? `Delete all saved notifications from ${displayName}, including messages not currently loaded? Deletions will sync to your other devices.`
          : "Deleted notifications will be removed from your other devices on their next sync.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: all ? "Clear all" : "Delete",
            style: "destructive",
            onPress: () => remove(ids),
          },
        ],
      );
    },
    [packageName, displayName, remove],
  );

  return {
    selecting,
    selectedIds,
    allSelected,
    busy,
    beginSelection,
    cancelSelection,
    toggle,
    selectAll,
    deleteSelected: () => confirmDelete([...selectedIds]),
    clearAll: () => confirmDelete(),
  };
}
