import "./src/theme/unistyles";
import { AppRegistry, Platform } from "react-native";
import "expo-router/entry";

if (Platform.OS === "android") {
  AppRegistry.registerHeadlessTask(
    "NotifyMeNotificationListener",
    () => require("./src/services/headless-task").default,
  );
}
