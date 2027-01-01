import { useEffect } from "react";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SYSTEM_SCENE_BACKGROUNDS, SYSTEM_SCENE_LIGHT_STATUS } from "../src/theme/systemSceneBackgrounds";

// Keep native areas outside the React screen (including the Android status
// bar inset) on the same canvas as the system pages.
SystemUI.setBackgroundColorAsync("#F6F8F7").catch(() => {});

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const activeScene = [...segments].reverse().find((segment) => SYSTEM_SCENE_BACKGROUNDS[segment]);
  const isTenantScene = segments.includes("tenant");
  const statusBarBackground = isTenantScene ? "#F1F5FD" : SYSTEM_SCENE_BACKGROUNDS[activeScene] || "#F6F8F7";

  useEffect(() => {
    function handlePaymentUrl(url) {
      if (!String(url || "").includes("payment-result")) return;
      WebBrowser.dismissBrowser().catch(() => {});
      try {
        const parsed = new URL(url);
        router.replace({
          pathname: "/payment-result",
          params: {
            transactionId: parsed.searchParams.get("transactionId") || "",
            payment: parsed.searchParams.get("payment") || "",
          },
        });
      } catch (_err) {
        router.replace("/payment-result");
      }
    }

    Linking.getInitialURL().then(handlePaymentUrl);
    const subscription = Linking.addEventListener("url", ({ url }) => handlePaymentUrl(url));
    return () => subscription.remove();
  }, [router]);

  return (
    <SafeAreaProvider>
      {/* Match the system canvas behind the status icons. This removes the
          visible cream strip without placing page content under the status bar. */}
      <StatusBar
        style={isTenantScene ? "dark" : SYSTEM_SCENE_LIGHT_STATUS.has(activeScene) ? "light" : "dark"}
        backgroundColor={statusBarBackground}
      />




      
      <Stack screenOptions={{ headerShown: false }} />
    </SafeAreaProvider>
  );
}



