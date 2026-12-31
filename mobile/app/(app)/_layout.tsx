import { BrowserNotifications } from "@services/browser-notifications";
import { useAuth } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { Drawer } from "expo-router/drawer";
import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { useUnistyles } from "react-native-unistyles";
import { reportError } from "../../src/utils/error-reporter";
import { syncPushTokenAsync, useRegisterDevice } from "../../src/api/devices";
import { DrawerContent } from "../../src/components/DrawerContent";
import {
  addPushReceivedListener,
  addPushResponseListener,
} from "../../src/services/push-service";
import {
  closeSmsListenerSession,
  openSmsListenerSession,
  startSmsListener,
} from "../../src/services/sms-listener";
import { pullSync } from "../../src/services/sync-service";
import { syncAppSettings } from "../../src/services/app-settings-sync-service";

export default function HomeLayout() {
  const { isSignedIn, userId } = useAuth();
  const { mutate: registerDevice } = useRegisterDevice();
  const registered = useRef(false);
  const { theme } = useUnistyles();

  useEffect(() => {
    if (!isSignedIn || registered.current) return;
    registered.current = true;
    registerDevice(undefined, {
      onSuccess: () => {
        // Fire-and-forget the notification permission prompt + push token
        // upload. This runs AFTER the device row exists so it only ever
        // updates the expoPushToken column.
        syncPushTokenAsync().catch((err) => reportError(err));
      },
      onError: (err) => {
        reportError(err);
        // Allow the next run of this effect to retry (e.g. on re-sign-in).
        registered.current = false;
      },
    });
  }, [isSignedIn, registerDevice]);

  useEffect(() => {
    if (!isSignedIn) return;

    if (Platform.OS === "web") return;

    const syncOnPush = () => {
      pullSync().catch((err) => reportError(err));
    };

    const receivedSub = addPushReceivedListener(syncOnPush);
    const responseSub = addPushResponseListener(syncOnPush);

    return () => {
      receivedSub.remove();
      responseSub.remove();
    };
  }, [isSignedIn]);

  useEffect(() => {
    if (!isSignedIn) return;
    openSmsListenerSession().catch(reportError);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void startSmsListener().catch(reportError);
    });
    return () => {
      sub.remove();
      void closeSmsListenerSession().catch(reportError);
    };
  }, [isSignedIn]);

  useEffect(() => {
    if (!isSignedIn) return;
    const sync = () => void syncAppSettings().catch(reportError);
    sync();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") sync();
    });
    return () => sub.remove();
  }, [isSignedIn]);

  if (!isSignedIn) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  const drawer = (
    <Drawer
      drawerContent={(props) => <DrawerContent {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: {
          backgroundColor: theme.colors.background,
        },
        drawerStyle: {
          backgroundColor: theme.colors.background,
        },
        drawerActiveTintColor: theme.colors.accent,
        drawerInactiveTintColor: theme.colors.text,
        drawerActiveBackgroundColor: theme.colors.surface,
        drawerLabelStyle: {
          fontSize: 15,
          fontWeight: "500",
        },
      }}
    >
      <Drawer.Screen
        name="(home)"
        options={{
          drawerLabel: "Home",
          title: "Home",
          drawerIcon: ({ color, size }) => (
            <Ionicons
              name="home-outline"
              size={size}
              color={
                typeof color === "number" ? undefined : (color ?? undefined)
              }
            />
          ),
          swipeEnabled: false,
        }}
      />
      <Drawer.Screen
        name="profile"
        options={{
          drawerLabel: "Profile",
          title: "Profile",
          drawerIcon: ({ color, size }) => (
            <Ionicons
              name="person-circle-outline"
              size={size}
              color={
                typeof color === "number" ? undefined : (color ?? undefined)
              }
            />
          ),
        }}
      />
      <Drawer.Screen
        name="dev"
        options={{
          drawerLabel: "Dev",
          title: "Dev",
          drawerIcon: ({ color, size }) => (
            <Ionicons
              name="construct-outline"
              size={size}
              color={
                typeof color === "number" ? undefined : (color ?? undefined)
              }
            />
          ),
        }}
      />
      <Drawer.Screen
        name="logs"
        options={{
          title: "Logs",
          drawerItemStyle: { display: "none" },
          swipeEnabled: false,
        }}
      />
    </Drawer>
  );

  return (
    <>
      {drawer}
      <BrowserNotifications key={userId} />
    </>
  );
}
