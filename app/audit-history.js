import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import AuditHistoryScreen from "./system/audit-history";
import { systemColors as colors } from "../src/theme/systemTheme";

// Present audit history above the tabs while respecting the device status bar.
export default function AuditHistoryRoute() {
  const insets = useSafeAreaInsets();
  return <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: colors.background }}><AuditHistoryScreen /></View>;
}
