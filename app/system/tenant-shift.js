import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Check, ChevronDown, X } from "lucide-react-native";

import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { getRooms } from "../../src/api/roomApi";
import { getRentSummary, getTenant, getTenantRentDue, getTenants, shiftTenant } from "../../src/api/tenantApi";
import { ASSIGNMENT_TYPES, filterVacanciesByType, formatTenantUnit, formatVacancyMeta, formatVacancyTitle, groupVacanciesByProperty, propertyTypeFromTenant, unitTypeLabel } from "../../src/utils/unitLabels";
import { systemColors as colors } from "../../src/theme/systemTheme";

function isActive(tenant) {
  if (!tenant.leaveDate) return true;
  const date = new Date(tenant.leaveDate);
  return Number.isNaN(date.getTime()) || date > new Date();
}

function isCurrentAssignment(vacancyUnit, vacancyBed, currentTenant) {
  if (!currentTenant || !vacancyUnit) return false;
  const sameUnit = currentTenant.roomId
    ? String(currentTenant.roomId) === String(vacancyUnit._id)
    : String(currentTenant.category || "") === String(vacancyUnit.category || "") &&
      String(currentTenant.wingName || "") === String(vacancyUnit.wingName || "") &&
      String(currentTenant.roomNo || "") === String(vacancyUnit.roomNo || "");
  if (!sameUnit) return false;
  if (vacancyUnit.propertyType !== "bed") return true;
  return String(currentTenant.bedNo || "") === String(vacancyBed?.bedNo || "");
}

function vacanciesFor(units, tenants, currentTenant) {
  const currentTenantId = currentTenant?._id;
  const active = tenants.filter((tenant) => String(tenant._id) !== String(currentTenantId) && isActive(tenant));
  const occupied = (unit, bed) => active.some((tenant) => {
    const sameUnit = tenant.roomId
      ? String(tenant.roomId) === String(unit._id)
      : String(tenant.category || "") === String(unit.category || "") &&
        String(tenant.wingName || "") === String(unit.wingName || "") &&
        String(tenant.roomNo || "") === String(unit.roomNo || "");
    return sameUnit && (unit.propertyType !== "bed" || String(tenant.bedNo || "") === String(bed.bedNo || ""));
  });
  return units.flatMap((unit) => {
    const beds = Array.isArray(unit.beds) ? unit.beds : [];
    if (unit.propertyType === "bed") {
      return beds
        .filter((bed) => !occupied(unit, bed))
        .filter((bed) => !isCurrentAssignment(unit, bed, currentTenant))
        .map((bed) => ({ unit, bed }));
    }
    return beds[0] && !occupied(unit, beds[0]) && !isCurrentAssignment(unit, beds[0], currentTenant) ? [{ unit, bed: beds[0] }] : [];
  });
}

function formatMonthLabel(value) {
  const match = String(value || "").match(/^([A-Za-z]{3})-(\d{2}|\d{4})$/);
  if (!match) return String(value || "Due month");
  const year = match[2].length === 2 ? `20${match[2]}` : match[2];
  return `${match[1]} ${year}`;
}

function destinationRent(tenant, bed) {
  const assignedRent = tenant?.tenantRentOverride
    ? (tenant?.baseRent ?? tenant?.rentAmount ?? bed?.price ?? 0)
    : (bed?.price || tenant?.baseRent || tenant?.rentAmount || 0);
  return Number(assignedRent);
}

export default function TenantShiftScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, returnTo = "/system/tenants" } = useLocalSearchParams();
  const [tenant, setTenant] = useState(null);
  const [vacancies, setVacancies] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [showOptions, setShowOptions] = useState(false);
  const [effectiveDate, setEffectiveDate] = useState(toDateValue());
  const [due, setDue] = useState(0);
  const [dueMonths, setDueMonths] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [tenantData, units, tenants, dueData] = await Promise.all([getTenant(id), getRooms(), getTenants(), getTenantRentDue(id)]);
      const rawDueMonths = Array.isArray(dueData.dueMonths) ? dueData.dueMonths : [];
      const summarizedDueMonths = await Promise.all(rawDueMonths.map(async (month) => {
        try {
          const summary = await getRentSummary(month.month);
          const tenantRow = (summary?.rows || []).find((row) => String(row.tenantId) === String(id));
          return tenantRow ? { ...month, outstanding: Number(tenantRow.totalBalance ?? month.outstanding) } : month;
        } catch {
          return month;
        }
      }));
      const visibleDueMonths = summarizedDueMonths.filter((month) => Number(month.outstanding || 0) > 0);
      setTenant(tenantData);
      setSelectedIndex(0);
      setVacancies(vacanciesFor(Array.isArray(units) ? units : [], Array.isArray(tenants) ? tenants : [], tenantData));
      setDue(visibleDueMonths.reduce((total, month) => total + Number(month.outstanding || 0), 0));
      setDueMonths(visibleDueMonths);
    } catch (err) { setError(err.response?.data?.message || "Unable to load shift options."); }
    finally { setLoading(false); }
  }, [id]);
  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const tenantType = useMemo(() => propertyTypeFromTenant(tenant || {}), [tenant]);
  const filteredVacancies = useMemo(() => filterVacanciesByType(vacancies, tenantType), [tenantType, vacancies]);
  const groupedVacancies = useMemo(() => groupVacanciesByProperty(filteredVacancies), [filteredVacancies]);
  const selected = filteredVacancies[selectedIndex];
  const typeInfo = ASSIGNMENT_TYPES.find((type) => type.value === tenantType) || ASSIGNMENT_TYPES[0];
  const shiftLabel = tenantType === "room" ? "Shift Room" : tenantType === "shop" ? "Shift Shop" : "Shift Bed";

  function openLightBill() {
    const roomId = tenant?.roomId?._id || tenant?.roomId || "";
    const date = new Date(`${effectiveDate}T00:00:00`);
    const month = `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getMonth()]}-${String(date.getFullYear()).slice(-2)}`;
    router.push({ pathname: "/light-bill-form", params: { unitId: String(roomId), propertyType: tenantType, billingMonth: month, tenantId: String(id), returnTo: "/system/tenant-shift", rentReturnTo: String(returnTo || "/system/tenants") } });
  }

  async function saveShift() {
    if (!selected) return setError("Select a vacant destination.");
    try {
      setSaving(true); setError("");
      await shiftTenant(id, { targetUnitId: selected.unit._id, targetBedNo: selected.bed.bedNo, effectiveDate });
      router.replace(String(returnTo || "/system/tenants"));
    } catch (err) { setError(err.response?.data?.message || "Unable to shift tenant."); }
    finally { setSaving(false); }
  }

  if (loading) return <View style={[styles.loading, { paddingTop: insets.top }]}><ActivityIndicator size="large" color={colors.primary} /></View>;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <View style={styles.headerCopy}><Text style={styles.title}>{shiftLabel} - {tenant?.name || "Tenant"}</Text><Text style={styles.subtitle}>Move to another vacant {typeInfo.label.toLowerCase()}</Text></View>
        <Pressable onPress={() => router.replace(String(returnTo || "/system/tenants"))} style={styles.iconButton} accessibilityLabel="Close shift"><X size={20} color="#FFF" /></Pressable>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.balanceCard}>
          <View style={styles.balanceHeading}><Text style={styles.balanceTitle}>Outstanding balance</Text><Text style={styles.balanceAmount}>Rs. {due.toLocaleString("en-IN")}</Text></View>
          <Text style={styles.balanceHint}>All unpaid charges up to the shift effective date</Text>
        </View>
        <View style={styles.dueCard}>
          <Text style={styles.dueTitle}>Due by month</Text>
          {dueMonths.length ? dueMonths.map((item, index) => <View key={`${item.month}-${index}`} style={styles.dueRow}><View style={styles.dueMonthCopy}><Text style={styles.dueMonth}>{formatMonthLabel(item.month)}</Text><Text style={styles.dueStatus}>{Number(item.paid || 0) > 0 ? "Pending" : "Due"}</Text></View><Text style={styles.dueAmount}>Rs. {Number(item.outstanding || 0).toLocaleString("en-IN")}</Text></View>) : <Text style={styles.emptyDue}>No unpaid charges before this shift date.</Text>}
          <View style={styles.dueTotalRow}><Text style={styles.dueTotalLabel}>Total due</Text><Text style={styles.dueTotal}>{`Rs. ${due.toLocaleString("en-IN")}`}</Text></View>
          <Pressable onPress={openLightBill} style={styles.lightBillButton}><Text style={styles.lightBillButtonText}>+ Add light bill for this tenant</Text></Pressable>
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>{tenantType === "room" ? "Select Vacant Room" : tenantType === "shop" ? "Select Vacant Shop" : "Select Vacant Bed"}</Text>
          <Pressable onPress={() => setShowOptions((value) => !value)} disabled={!filteredVacancies.length} style={[styles.select, !filteredVacancies.length && styles.disabled]}><Text style={styles.selectValue}>{selected ? `${formatVacancyTitle(selected.unit)} · ${formatVacancyMeta(selected.unit, selected.bed)}` : "No vacant destination"}</Text><ChevronDown size={18} color={colors.muted} /></Pressable>
          {showOptions ? <View style={styles.options}>{groupedVacancies.map((group) => <View key={group.propertyName}><Text style={styles.optionGroupTitle}>{group.propertyName}</Text>{group.vacancies.map(({ unit, bed }) => { const index = filteredVacancies.findIndex((vacancy) => String(vacancy.unit._id) === String(unit._id) && String(vacancy.bed?.bedNo || "") === String(bed?.bedNo || "")); return <Pressable key={`${unit._id}-${bed.bedNo}`} onPress={() => { setSelectedIndex(index); setShowOptions(false); }} style={[styles.option, index === selectedIndex && styles.optionSelected]}><View style={styles.optionText}><Text style={styles.optionTitle}>{unitTypeLabel(unit)}</Text><Text style={styles.optionMeta}>{formatVacancyMeta(unit, bed)}</Text></View>{index === selectedIndex ? <Check size={18} color={colors.primary} /> : null}</Pressable>; })}</View>)}</View> : null}
          {!filteredVacancies.length ? <Text style={styles.emptyText}>No vacant {typeInfo.label.toLowerCase()} available right now.</Text> : null}
          {selected ? <View style={styles.newRent}><Text style={styles.currentRentLabel}>Destination monthly rent</Text><Text style={styles.newRentValue}>Rs. {destinationRent(tenant, selected.bed).toLocaleString("en-IN")}</Text></View> : null}
        </View>

        <View style={styles.sectionCard}>
          <FormDateField label="Shift effective date" value={effectiveDate} onChange={setEffectiveDate} minimumDate={tenant?.joiningDate ? new Date(tenant.joiningDate) : undefined} maximumDate={new Date()} />
        </View>
        <View style={styles.currentAssignment}><Text style={styles.currentLabel}>Current: {formatTenantUnit(tenant || {})}</Text><Text style={styles.currentRent}>Monthly rent: Rs. {Number(tenant?.baseRent || tenant?.rentAmount || 0).toLocaleString("en-IN")}</Text></View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <Pressable onPress={() => router.replace(String(returnTo || "/system/tenants"))} disabled={saving} style={styles.cancelButton}><Text style={styles.cancelText}>Cancel</Text></Pressable>
        <Pressable onPress={saveShift} disabled={saving || !selected} style={[styles.saveButton, (saving || !selected) && styles.disabled]}>{saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveText}>Confirm shift</Text>}</Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F3F5FF" }, scroll: { flex: 1 }, content: { width: "100%", maxWidth: 640, alignSelf: "center", padding: 14, paddingBottom: 20, gap: 11 }, loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3F5FF" },
  header: { minHeight: 72, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#536DFE" }, iconButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.55)", borderRadius: 12, backgroundColor: "rgba(255,255,255,.12)" }, headerCopy: { flex: 1, minWidth: 0 }, title: { color: "#FFF", fontSize: 19, fontWeight: "900" }, subtitle: { marginTop: 3, color: "#EAF0FF", fontSize: 12, fontWeight: "600" },
  sectionCard: { padding: 13, gap: 10, borderWidth: 1, borderColor: "#DFE4FF", borderRadius: 15, backgroundColor: "#FFF" }, sectionTitle: { color: "#10265A", fontSize: 14, fontWeight: "900" },
  balanceCard: { padding: 14, borderWidth: 1, borderColor: "#FFD9D1", borderRadius: 13, backgroundColor: "#FFF0EC" }, balanceHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, balanceTitle: { color: "#B53D32", fontSize: 14, fontWeight: "900" }, balanceAmount: { color: "#B53D32", fontSize: 18, fontWeight: "900" }, balanceHint: { marginTop: 4, color: "#826B67", fontSize: 11 },
  dueCard: { padding: 14, borderRadius: 13, backgroundColor: "#EAF6FC" }, dueTitle: { marginBottom: 4, color: "#254968", fontSize: 13, fontWeight: "800" }, dueRow: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderBottomWidth: 1, borderBottomColor: "#C9DDE9" }, dueMonthCopy: { flex: 1 }, dueMonth: { color: "#254968", fontSize: 12, fontWeight: "700" }, dueStatus: { marginTop: 3, color: "#647B8A", fontSize: 10 }, dueAmount: { color: "#254968", fontSize: 13, fontWeight: "900" }, emptyDue: { paddingVertical: 10, color: "#647B8A", fontSize: 11 }, dueTotalRow: { minHeight: 43, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, dueTotalLabel: { color: "#254968", fontSize: 12 }, dueTotal: { color: "#254968", fontSize: 14, fontWeight: "900" }, lightBillButton: { minHeight: 36, alignSelf: "flex-start", paddingHorizontal: 10, justifyContent: "center", borderWidth: 1, borderColor: "#3977EF", borderRadius: 7, backgroundColor: "#FFF" }, lightBillButtonText: { color: "#2865D9", fontSize: 11, fontWeight: "700" },
  currentAssignment: { paddingHorizontal: 3, paddingVertical: 5 }, currentLabel: { color: "#647394", fontSize: 11 },
  label: { marginTop: 2, marginBottom: -4, color: "#10265A", fontSize: 12, fontWeight: "800" }, select: { minHeight: 48, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 10, backgroundColor: "#FFF" }, selectValue: { flex: 1, paddingRight: 8, color: "#10265A", fontSize: 12, fontWeight: "700" },
  lockedType: { minHeight: 52, paddingHorizontal: 12, justifyContent: "center", borderWidth: 1, borderColor: "#D8E0FF", borderRadius: 10, backgroundColor: "#EEF1FF" }, lockedTypeLabel: { color: "#536DFE", fontSize: 13, fontWeight: "900" }, lockedTypeMeta: { marginTop: 3, color: "#647394", fontSize: 10 },
  options: { maxHeight: 280, overflow: "hidden", borderWidth: 1, borderColor: "#D8E0F4", borderRadius: 10, backgroundColor: "#FFF" }, option: { minHeight: 56, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#EDF0F8" }, optionSelected: { backgroundColor: "#EEF1FF" }, optionText: { flex: 1, minWidth: 0 }, optionTitle: { color: "#10265A", fontSize: 12, fontWeight: "800" }, optionMeta: { marginTop: 3, color: "#647394", fontSize: 10 }, optionGroupTitle: { paddingHorizontal: 12, paddingVertical: 8, color: "#536DFE", fontSize: 11, fontWeight: "900", backgroundColor: "#F4F6FF" },
  newRent: { minHeight: 48, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 10, backgroundColor: "#EEF1FF" }, newRentValue: { color: "#536DFE", fontSize: 15, fontWeight: "900" }, emptyText: { color: "#647394", fontSize: 11, lineHeight: 16 },
  error: { color: "#D93025", fontSize: 11, fontWeight: "700" }, footer: { paddingHorizontal: 14, paddingTop: 10, flexDirection: "row", gap: 9, borderTopWidth: 1, borderTopColor: "#DFE4FF", backgroundColor: "#FFF" }, cancelButton: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 11, backgroundColor: "#FFF" }, cancelText: { color: "#536DFE", fontSize: 13, fontWeight: "800" }, saveButton: { flex: 1.4, minHeight: 46, marginTop: 0, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#536DFE" }, saveText: { color: "#FFF", fontSize: 13, fontWeight: "900" }, disabled: { opacity: 0.5 },
});
