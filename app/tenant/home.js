import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Building2, LogOut, RefreshCw, UserRound } from "lucide-react-native";
import { getTenantMe, getTenantRents } from "../../src/api/tenantAuthApi";
import { clearTenantAuthToken } from "../../src/storage/tenantAuthStorage";

const colors = { background: "#F3F6FF", card: "#FFFFFF", ink: "#102F61", muted: "#61718A", blue: "#376BE0", border: "#E1E7F1", error: "#B42318" };
const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;

export default function TenantHomeScreen() {
  const router = useRouter();
  const [tenant, setTenant] = useState(null);
  const [rentData, setRentData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const [profileResult, rentResult] = await Promise.allSettled([getTenantMe(), getTenantRents()]);
    if (profileResult.status === "fulfilled") setTenant(profileResult.value);
    if (rentResult.status === "fulfilled") setRentData(rentResult.value);
    const failures = [profileResult, rentResult].filter((result) => result.status === "rejected").map((result) => result.reason);
    const authFailure = failures.find((failure) => [401, 403].includes(failure?.response?.status));
    if (authFailure) {
      await clearTenantAuthToken();
      router.replace("/login");
    } else if (profileResult.status === "rejected") {
      setError(profileResult.reason?.response?.data?.message || "Unable to load your tenant account.");
    }
    setLoading(false);
  }, [router]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function signOut() {
    await clearTenantAuthToken();
    router.replace("/login");
  }

  const rentItems = Array.isArray(rentData?.rents) ? [...rentData.rents].sort((a, b) => new Date(b.date || b.createdAt || 0) - new Date(a.date || a.createdAt || 0)).slice(0, 4) : [];

  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
    <View style={styles.header}>
      <View><Text style={styles.eyebrow}>TENANT PORTAL</Text><Text style={styles.title}>Welcome{tenant?.name ? `, ${tenant.name.split(" ")[0]}` : ""}</Text></View>
      <Pressable onPress={signOut} style={styles.iconButton} accessibilityLabel="Sign out"><LogOut size={19} color={colors.ink} /></Pressable>
    </View>

    {loading ? <View style={styles.loading}><ActivityIndicator size="large" color={colors.blue} /></View> : <>
      {error ? <View style={styles.errorCard}><Text style={styles.errorText}>{error}</Text><Pressable onPress={load} style={styles.retry}><RefreshCw size={15} color={colors.blue} /><Text style={styles.retryText}>Try again</Text></Pressable></View> : null}
      <View style={styles.profileCard}>
        <View style={styles.profileIcon}><UserRound size={22} color={colors.blue} /></View>
        <View style={styles.profileCopy}><Text style={styles.profileName}>{tenant?.name || "Tenant account"}</Text><Text style={styles.profileMeta}>{tenant?.phoneNo ? String(tenant.phoneNo) : "Tenant"}</Text></View>
      </View>
      <View style={styles.rentCard}>
        <Text style={styles.cardLabel}>CURRENT RENT DUE</Text>
        <Text style={styles.dueAmount}>{money(rentData?.totalDue)}</Text>
        <Text style={styles.cardNote}>Your rent summary from the property manager</Text>
      </View>
      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Property details</Text></View>
      <View style={styles.detailCard}>
        <Building2 size={19} color={colors.blue} />
        <View style={styles.detailCopy}><Text style={styles.detailLabel}>Unit</Text><Text style={styles.detailValue}>{tenant?.roomNo || tenant?.bedNo || tenant?.shopNo || tenant?.unitName || "Contact your property manager"}</Text></View>
      </View>
      <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>Recent rent activity</Text></View>
      {rentItems.length ? rentItems.map((item, index) => <View key={item._id || item.month || index} style={styles.rentRow}>
        <View><Text style={styles.rentMonth}>{item.month || new Date(item.date || item.createdAt).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}</Text><Text style={styles.rentStatus}>{item.status || "Recorded"}</Text></View>
        <Text style={styles.rentValue}>{money(item.totalAmount ?? item.rentAmount ?? item.amount)}</Text>
      </View>) : <View style={styles.emptyCard}><Text style={styles.emptyText}>No rent activity to show yet.</Text></View>}
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 18, paddingBottom: 36 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22 },
  eyebrow: { color: colors.blue, fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  title: { marginTop: 5, color: colors.ink, fontSize: 25, fontWeight: "800" },
  iconButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 13, backgroundColor: colors.card },
  loading: { minHeight: 260, alignItems: "center", justifyContent: "center" },
  profileCard: { flexDirection: "row", alignItems: "center", gap: 13, padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 17, backgroundColor: colors.card },
  profileIcon: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "#EAF0FF" },
  profileCopy: { flex: 1 },
  profileName: { color: colors.ink, fontSize: 16, fontWeight: "800" },
  profileMeta: { marginTop: 3, color: colors.muted, fontSize: 13 },
  rentCard: { marginTop: 15, padding: 19, borderRadius: 17, backgroundColor: colors.blue },
  cardLabel: { color: "#DDE7FF", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  dueAmount: { marginTop: 9, color: "#FFFFFF", fontSize: 32, fontWeight: "800" },
  cardNote: { marginTop: 5, color: "#E7EEFF", fontSize: 12 },
  sectionHeading: { marginTop: 23, marginBottom: 10 },
  sectionTitle: { color: colors.ink, fontSize: 16, fontWeight: "800" },
  detailCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 15, borderWidth: 1, borderColor: colors.border, borderRadius: 15, backgroundColor: colors.card },
  detailCopy: { flex: 1 },
  detailLabel: { color: colors.muted, fontSize: 12 },
  detailValue: { marginTop: 3, color: colors.ink, fontSize: 14, fontWeight: "700" },
  rentRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 15, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card },
  rentMonth: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  rentStatus: { marginTop: 4, color: colors.muted, fontSize: 12 },
  rentValue: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  emptyCard: { padding: 17, borderWidth: 1, borderColor: colors.border, borderRadius: 13, backgroundColor: colors.card },
  emptyText: { color: colors.muted, fontSize: 13 },
  errorCard: { marginBottom: 15, padding: 15, borderRadius: 13, backgroundColor: "#FFF1F0" },
  errorText: { color: colors.error, fontSize: 13 },
  retry: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 },
  retryText: { color: colors.blue, fontSize: 13, fontWeight: "700" },
});
