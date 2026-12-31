import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import LightBillFormScreen from "./system/light-bill-form";
import { getAppBootstrap } from "../src/api/saasApi";
import { SystemAccessProvider } from "../src/context/SystemAccessContext";

export default function TenantProfileLightBillScreen() {
  const [source, setSource] = useState(null);
  const [error, setError] = useState("");
  const refreshAccess = useCallback(async () => {
    try {
      setError("");
      const latest = await getAppBootstrap();
      setSource(latest);
      return latest;
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load your property access.");
      throw err;
    }
  }, []);

  useEffect(() => {
    refreshAccess().catch(() => {});
  }, [refreshAccess]);

  // The form checks allowed property types as soon as it loads a bill.
  // Wait for bootstrap so an empty temporary access list cannot reject it.
  if (!source) {
    return <View style={styles.waitScreen}>
      {error ? <>
        <Text style={styles.error}>{error}</Text>
        <Pressable onPress={() => refreshAccess().catch(() => {})} style={styles.retryButton}>
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      </> : <ActivityIndicator size="large" color="#3977EF" />}
    </View>;
  }

  return (
    <SystemAccessProvider source={source} refreshAccess={refreshAccess}>
      <LightBillFormScreen />
    </SystemAccessProvider>
  );
}

const styles = StyleSheet.create({
  waitScreen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#F2F5FF" },
  error: { color: "#B8323C", fontSize: 14, textAlign: "center" },
  retryButton: { marginTop: 16, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10, backgroundColor: "#3977EF" },
  retryText: { color: "#FFFFFF", fontWeight: "800" },
});
