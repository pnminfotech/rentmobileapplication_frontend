import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Check } from "lucide-react-native";

import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { getLeavePreview, getTenant, markTenantLeave } from "../../src/api/tenantApi";
import { formatTenantUnit } from "../../src/utils/unitLabels";
import { systemColors as colors } from "../../src/theme/systemTheme";

function money(value) {
  return `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;
}

function shortDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

export default function TenantLeaveScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, returnTo = "/system/tenants" } = useLocalSearchParams();
  const [tenant, setTenant] = useState(null);
  const [leaveDate, setLeaveDate] = useState(toDateValue());
  const [preview, setPreview] = useState(null);
  const [deductFromDeposit, setDeductFromDeposit] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadTenant = useCallback(async () => {
    try { setTenant(await getTenant(id)); }
    catch (err) { setError(err.response?.data?.message || "Unable to load tenant."); }
    finally { setLoading(false); }
  }, [id]);
  useFocusEffect(useCallback(() => { loadTenant(); }, [loadTenant]));

  useEffect(() => {
    let active = true;
    getLeavePreview(id, leaveDate)
      .then((data) => { if (active) { setPreview(data); setError(""); } })
      .catch((err) => { if (active) setError(err.response?.data?.message || "Unable to calculate settlement."); });
    return () => { active = false; };
  }, [id, leaveDate]);

  const grossDeposit = Number(preview?.grossDeposit || 0);
  const totalDue = Number(preview?.totalDue || 0);
  const refundable = deductFromDeposit ? Math.max(grossDeposit - totalDue, 0) : grossDeposit;
  const amountDue = deductFromDeposit ? Math.max(totalDue - grossDeposit, 0) : totalDue;

  async function confirmLeave() {
    if (!preview) return setError("Wait for settlement calculation.");
    try {
      setSaving(true); setError("");
      await markTenantLeave({
        tenantId: id,
        leaveDate,
        leaveSettlement: {
          deductFromDeposit,
          selectedMonths: deductFromDeposit ? preview.dueMonths.map((month) => month.month) : [],
          deductions: deductFromDeposit ? preview.dueMonths.map((month) => ({ month: month.month, amount: month.outstanding })) : [],
          grossDeposit,
          totalDeduction: deductFromDeposit ? totalDue : 0,
          refundableDeposit: refundable,
          amountDueFromTenant: amountDue,
        },
      });
      router.replace(String(returnTo || "/system/tenants"));
    } catch (err) { setError(err.response?.data?.message || "Unable to mark tenant leaving."); }
    finally { setSaving(false); }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator size="large" color="#536DFE" /></View>;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pageScrollContent} keyboardShouldPersistTaps="handled">
      <View style={[styles.header, { paddingTop: 10 + insets.top }]}>
        <Pressable onPress={() => router.replace(String(returnTo || "/system/tenants"))} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Back to tenants"><ArrowLeft size={21} color="#FFF" /></Pressable>
        <View style={styles.headerText}><Text style={styles.title}>Tenant leaving</Text><Text style={styles.subtitle}>{tenant?.name} | {formatTenantUnit(tenant || {})}</Text></View>
      </View>
      <View style={styles.content}>
      <FormDateField label="Leave date" value={leaveDate} onChange={setLeaveDate} minimumDate={new Date()} labelStyle={styles.label} buttonStyle={styles.dateButton} textStyle={styles.dateText} />

      <Text style={styles.sectionTitle}>Pending rent at leave date</Text>
      <View style={styles.dueList}>
        {!preview?.dueMonths?.length ? <Text style={styles.clearText}>No completed rent cycle is pending.</Text> : null}
        {preview?.dueMonths?.map((month) => (
          <View key={month.month} style={styles.dueRow}>
            <View style={styles.dueInfo}>
              <Text style={styles.dueMonth}>{month.month}{month.partial ? " partial" : ""}</Text>
              <Text style={styles.dueMeta}>{money(month.paid)} paid of {money(month.expected)}</Text>
              {month.partial ? (
                <Text style={styles.dueMeta}>
                  Charged {month.chargedDays || 0} of {month.totalDays || 0} days
                  {month.cycleStart && month.chargedUntil ? ` (${shortDate(month.cycleStart)} - ${shortDate(new Date(new Date(month.chargedUntil).getTime() - 86400000))})` : ""}
                </Text>
              ) : null}
            </View>
            <Text style={styles.dueAmount}>{money(month.outstanding)}</Text>
          </View>
        ))}
      </View>

      <Pressable onPress={() => setDeductFromDeposit((value) => !value)} style={styles.checkboxRow}>
        <View style={[styles.checkbox, deductFromDeposit && styles.checkboxChecked]}>{deductFromDeposit ? <Check size={16} color={colors.surface} /> : null}</View>
        <View><Text style={styles.checkboxTitle}>Deduct pending rent from deposit</Text><Text style={styles.checkboxHint}>Turn off to refund the full deposit and collect dues separately.</Text></View>
      </Pressable>

      <View style={styles.settlement}>
        <View style={styles.settlementRow}><Text style={styles.settlementLabel}>Deposit held</Text><Text style={styles.settlementValue}>{money(grossDeposit)}</Text></View>
        <View style={styles.settlementRow}><Text style={styles.settlementLabel}>Rent due</Text><Text style={[styles.settlementValue, styles.danger]}>{money(totalDue)}</Text></View>
        <View style={styles.divider} />
        <View style={styles.settlementRow}><Text style={styles.resultLabel}>Refund to tenant</Text><Text style={styles.refund}>{money(refundable)}</Text></View>
        {amountDue > 0 ? <View style={styles.settlementRow}><Text style={styles.resultLabel}>Collect additionally</Text><Text style={styles.danger}>{money(amountDue)}</Text></View> : null}
      </View>

      <Text style={styles.info}>The tenant remains active until the selected leave date. Their unit becomes available after leaving.</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable onPress={confirmLeave} disabled={saving || !preview} style={[styles.saveButton, (saving || !preview) && styles.disabled]}>{saving ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.saveText}>Confirm leave and settlement</Text>}</Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F3F6FF" }, pageScrollContent: { flexGrow: 1, paddingBottom: 12 }, content: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 112 }, loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3F6FF" },
  header: { minHeight: 78, paddingHorizontal: 15, paddingBottom: 10, flexDirection: "row", alignItems: "center", backgroundColor: "#536DFE" }, iconButton: { width: 42, height: 42, marginRight: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.45)", borderRadius: 12, backgroundColor: "rgba(255,255,255,.12)" }, headerText: { flex: 1, minWidth: 0 }, title: { color: "#FFF", fontSize: 21, fontWeight: "900" }, subtitle: { marginTop: 3, color: "#EAF0FF", fontSize: 11, fontWeight: "600" },
  sectionTitle: { marginTop: 17, marginBottom: 2, paddingBottom: 8, color: "#536DFE", fontSize: 16, fontWeight: "900", borderBottomWidth: 1, borderBottomColor: "#DCE5FF" }, dueList: { gap: 8 }, clearText: { padding: 16, overflow: "hidden", borderWidth: 1, borderColor: "#BDEBD8", borderRadius: 14, color: "#168654", backgroundColor: "#E8FBF2", textAlign: "left", fontWeight: "700" }, dueRow: { minHeight: 70, paddingHorizontal: 13, paddingVertical: 11, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#DCE3F8", borderRadius: 13, backgroundColor: "#FFF" }, dueInfo: { flex: 1, paddingRight: 10 }, dueMonth: { color: "#16254A", fontSize: 13, fontWeight: "900" }, dueMeta: { marginTop: 4, color: "#647394", fontSize: 11 }, dueAmount: { color: "#C43E32", fontSize: 14, fontWeight: "900" },
  checkboxRow: { marginTop: 2, padding: 13, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#DCE3F8", borderRadius: 14, backgroundColor: "#FFF" }, checkbox: { width: 25, height: 25, marginRight: 11, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#AEB9D4", borderRadius: 7 }, checkboxChecked: { borderColor: "#536DFE", backgroundColor: "#536DFE" }, checkboxTitle: { color: "#16254A", fontSize: 13, fontWeight: "900" }, checkboxHint: { marginTop: 3, color: "#647394", fontSize: 10, lineHeight: 15 },
  settlement: { marginTop: 2, padding: 14, borderRadius: 14, backgroundColor: "#FFF", borderWidth: 1, borderColor: "#DCE3F8", elevation: 2 }, settlementRow: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, settlementLabel: { color: "#647394", fontSize: 13 }, settlementValue: { color: "#16254A", fontSize: 14, fontWeight: "900" }, divider: { height: 1, marginVertical: 7, backgroundColor: "#E8ECFA" }, resultLabel: { color: "#16254A", fontSize: 14, fontWeight: "900" }, refund: { color: "#536DFE", fontSize: 18, fontWeight: "900" }, danger: { color: "#C43E32", fontWeight: "900" },
  label: { marginTop: 8, marginBottom: 5, color: "#16254A", fontSize: 12, fontWeight: "800" }, dateButton: { minHeight: 48, height: 48, paddingHorizontal: 12, borderColor: "#D8E0F4", borderRadius: 11 }, dateText: { color: "#16254A", fontSize: 14, fontWeight: "500" }, info: { marginTop: 1, color: "#647394", fontSize: 11, lineHeight: 16 }, error: { marginTop: 2, padding: 11, borderWidth: 1, borderColor: "#F2C5CC", borderRadius: 11, color: "#A62F43", backgroundColor: "#FFF0F4", fontSize: 12, fontWeight: "700" }, saveButton: { minHeight: 48, marginTop: 2, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#536DFE", elevation: 2 }, saveText: { color: "#FFF", fontWeight: "900", fontSize: 13 }, disabled: { opacity: 0.5 },
});
