import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useRouter } from "expo-router";
import { ArrowLeft, RefreshCw } from "lucide-react-native";
import { getSuperadminGrievances, updateSuperadminGrievance } from "../../src/api/saasApi";
import { colors } from "../../src/theme/colors";

const STATUSES = [{ value: "open", label: "Submitted" }, { value: "in_progress", label: "In progress" }, { value: "resolved", label: "Resolved" }, { value: "closed", label: "Closed" }];
const CATEGORIES = { maintenance: "Maintenance", billing: "Billing", safety: "Safety", facility: "Room or facility", other: "Other" };
function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

export default function SuperadminGrievancesScreen() {
  const router = useRouter();
  const [rows, setRows] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const result = await getSuperadminGrievances();
      setRows(result);
      setDrafts(Object.fromEntries(result.map((item) => [item._id, { status: item.status || "open", adminReply: item.adminReply || "" }])));
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load grievances.");
    } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { setLoading(true); load(); }, [load]));

  async function save(item) {
    setSavingId(item._id); setError("");
    try {
      const updated = await updateSuperadminGrievance(item._id, drafts[item._id] || { status: item.status, adminReply: item.adminReply || "" });
      setRows((current) => current.map((row) => row._id === item._id ? updated : row));
    } catch (err) { setError(err.response?.data?.message || "Unable to save grievance."); }
    finally { setSavingId(""); }
  }

  return <View style={styles.screen}>
    <View style={styles.header}><Pressable onPress={() => router.back()} style={styles.back}><ArrowLeft size={21} color={colors.text} /></Pressable><View style={styles.headerCopy}><Text style={styles.title}>Tenant grievances</Text><Text style={styles.subtitle}>Review and respond to reported issues</Text></View><Pressable onPress={load} style={styles.refresh}><RefreshCw size={19} color={colors.primary} /></Pressable></View>
    {loading ? <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View> : <ScrollView contentContainerStyle={styles.body}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!rows.length ? <View style={styles.empty}><Text style={styles.emptyTitle}>No grievances yet</Text><Text style={styles.muted}>Tenant submissions will appear here.</Text></View> : rows.map((item) => {
        const draft = drafts[item._id] || { status: item.status || "open", adminReply: item.adminReply || "" };
        return <View key={item._id} style={styles.card}>
          <View style={styles.cardTop}><View style={styles.grow}><Text style={styles.subject}>{item.subject}</Text><Text style={styles.meta}>{item.tenantName} · {item.tenantPhone || "No phone"}</Text><Text style={styles.meta}>{item.organizationId?.name || "Organization"} · {dateLabel(item.createdAt)}</Text></View></View>
          <Text style={styles.category}>{CATEGORIES[item.category] || item.category} · {item.propertyType || "bed"}</Text>
          <Text style={styles.description}>{item.description}</Text>
          <Text style={styles.label}>Status</Text><View style={styles.statusRow}>{STATUSES.map((option) => <Pressable key={option.value} onPress={() => setDrafts((current) => ({ ...current, [item._id]: { ...draft, status: option.value } }))} style={[styles.statusButton, draft.status === option.value && styles.statusButtonActive]}><Text style={[styles.statusText, draft.status === option.value && styles.statusTextActive]}>{option.label}</Text></Pressable>)}</View>
          <Text style={styles.label}>Reply to tenant</Text><TextInput multiline value={draft.adminReply} maxLength={3000} onChangeText={(adminReply) => setDrafts((current) => ({ ...current, [item._id]: { ...draft, adminReply } }))} placeholder="Add an update or resolution" placeholderTextColor={colors.muted} style={styles.replyInput} />
          <Pressable disabled={savingId === item._id} onPress={() => save(item)} style={[styles.save, savingId === item._id && styles.disabled]}><Text style={styles.saveText}>{savingId === item._id ? "Saving…" : "Save update"}</Text></Pressable>
        </View>;
      })}
    </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background }, header: { minHeight: 62, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface }, back: { width: 38, height: 42, alignItems: "flex-start", justifyContent: "center" }, headerCopy: { flex: 1 }, title: { color: colors.text, fontSize: 19, fontWeight: "900" }, subtitle: { marginTop: 2, color: colors.muted, fontSize: 11 }, refresh: { width: 38, height: 38, alignItems: "center", justifyContent: "center" }, body: { width: "100%", maxWidth: 850, alignSelf: "center", padding: 14, gap: 12 }, loading: { flex: 1, alignItems: "center", justifyContent: "center" }, error: { color: colors.danger, fontWeight: "700" }, empty: { padding: 28, alignItems: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 9, backgroundColor: colors.surface }, emptyTitle: { color: colors.text, fontWeight: "900", fontSize: 16 }, muted: { marginTop: 5, color: colors.muted, fontSize: 12 }, card: { padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 9, backgroundColor: colors.surface }, cardTop: { flexDirection: "row" }, grow: { flex: 1 }, subject: { color: colors.text, fontSize: 16, fontWeight: "900" }, meta: { marginTop: 4, color: colors.muted, fontSize: 11 }, category: { marginTop: 10, color: colors.primary, fontWeight: "800", fontSize: 12 }, description: { marginTop: 8, marginBottom: 13, color: colors.text, fontSize: 13, lineHeight: 19 }, label: { marginTop: 7, marginBottom: 7, color: colors.text, fontSize: 12, fontWeight: "800" }, statusRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 }, statusButton: { paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.background }, statusButtonActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft }, statusText: { color: colors.muted, fontSize: 10, fontWeight: "700" }, statusTextActive: { color: colors.primary, fontWeight: "900" }, replyInput: { minHeight: 76, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7, color: colors.text, textAlignVertical: "top", fontSize: 13 }, save: { minHeight: 42, marginTop: 10, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: colors.primary }, saveText: { color: "#fff", fontWeight: "900", fontSize: 13 }, disabled: { opacity: 0.6 },
});
