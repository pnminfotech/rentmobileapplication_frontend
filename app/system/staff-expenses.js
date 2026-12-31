import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as XLSX from "xlsx";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CheckCircle, ChevronDown, ChevronLeft, ChevronRight, Clock3, Download, History, Pencil, Plus, ReceiptText, Search, Trash2, Users } from "lucide-react-native";

import { deleteStaffExpense, getStaffExpenses } from "../../src/api/staffExpenseApi";
import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { systemColors as colors } from "../../src/theme/systemTheme";
import SecurityPinModal from "../../src/components/SecurityPinModal";

const STATUS_FILTERS = [
  { label: "All", value: "all" },
  { label: "Pending", value: "pending" },
  { label: "Paid", value: "paid" },
];
const RANGE_FILTERS = [
  { label: "Till date", value: "tillDate" },
  { label: "Month", value: "month" },
  { label: "Custom", value: "custom" },
];
const staffImage = require("../../assets/images/Friendly staff team with ID badge-4.png");

function money(value) {
  return `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;
}

function monthLabel(date) {
  return date.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function staffTypeLabel(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "employee") return "Employee Salary";
  if (normalized === "cleaning lady" || normalized === "maushi") return "Maushi";
  return value || "Staff";
}

function shiftMonth(date, offset) {
  return new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

function startOfDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
}

function endOfDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  date.setHours(23, 59, 59, 999);
  return date;
}

function shortDate(value) {
  return value ? value.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" }) : "...";
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("en-IN");
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function auditMeta(item) {
  const changedAt = item.updatedAt || item.createdAt;
  if (!changedAt) return "";
  const name = item.updatedByName || item.createdByName || "Admin";
  return `Last change ${formatDate(changedAt)} by ${name}`;
}

export default function StaffExpensesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const initialStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const initialRange = Array.isArray(params.range) ? params.range[0] : params.range;
  const initialMonth = Array.isArray(params.month) ? params.month[0] : params.month;
  const [items, setItems] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(() => /^\d{4}-\d{2}$/.test(String(initialMonth || "")) ? new Date(Number(String(initialMonth).slice(0, 4)), Number(String(initialMonth).slice(5, 7)) - 1, 1) : new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [status, setStatus] = useState(() => STATUS_FILTERS.some((item) => item.value === initialStatus) ? initialStatus : "all");
  const [rangeMode, setRangeMode] = useState(() => RANGE_FILTERS.some((item) => item.value === initialRange) ? initialRange : "month");
  const [showRangeFilter, setShowRangeFilter] = useState(false);
  const [rangeStart, setRangeStart] = useState(toDateValue(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [rangeEnd, setRangeEnd] = useState(toDateValue());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [error, setError] = useState("");

  const loadItems = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const data = await getStaffExpenses();
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load staff expenses.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadItems(); }, [loadItems]));

  const range = useMemo(() => {
    if (rangeMode === "tillDate") return { label: "Till date", start: null, end: endOfDay(new Date()) };
    if (rangeMode === "custom") {
      const start = startOfDay(rangeStart);
      const end = endOfDay(rangeEnd);
      return { label: `${shortDate(start)} to ${shortDate(end)}`, start, end };
    }
    return {
      label: monthLabel(selectedMonth),
      start: startOfDay(new Date(selectedMonth.getFullYear(), selectedMonth.getMonth(), 1)),
      end: endOfDay(new Date(selectedMonth.getFullYear(), selectedMonth.getMonth() + 1, 0)),
    };
  }, [rangeEnd, rangeMode, rangeStart, selectedMonth]);

  const visibleItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      const date = new Date(item.date);
      if (Number.isNaN(date.getTime())) return false;
      if (range.start && date < range.start) return false;
      if (range.end && date > range.end) return false;
      if (status !== "all" && item.status !== status) return false;
      if (!term) return true;
      return [item.name, item.type, item.notes].some((value) => String(value || "").toLowerCase().includes(term));
    });
  }, [items, range, search, status]);

  const totals = useMemo(() => visibleItems.reduce((result, item) => {
    const amount = Math.max(Number(item.amount || 0), 0);
    result.total += amount;
    if (String(item.status || "pending").toLowerCase() === "paid") result.paid += amount;
    else result.pending += amount;
    return result;
  }, { total: 0, paid: 0, pending: 0 }), [visibleItems]);
  const activeFilters = status !== "all" || rangeMode !== "month" || monthKey(selectedMonth) !== monthKey(new Date()) || Boolean(search.trim());

  function resetFilters() {
    setSelectedMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    setRangeMode("month");
    setStatus("all");
    setSearch("");
    setShowRangeFilter(false);
  }

  async function exportStaffExpenses() {
    try {
      const rows = visibleItems.map((item, index) => ({
        "Sr No.": index + 1,
        Type: staffTypeLabel(item.type),
        Name: item.name || "",
        Month: monthLabel(new Date(item.date)),
        Amount: Number(item.amount || 0),
        Status: String(item.status || "pending").toLowerCase() === "paid" ? "Paid" : "Pending",
        Notes: item.notes || "",
        "Created by": item.createdByName || "",
        "Created at": formatDate(item.createdAt),
        "Last changed by": item.updatedByName || "",
        "Last changed at": formatDate(item.updatedAt),
      }));
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "StaffExpenses");
      const suffix = rangeMode === "month" ? monthKey(selectedMonth) : rangeMode === "custom" ? "Custom-Range" : "Till-Date";
      const filename = `Staff-Expenses-${suffix}.xlsx`;
      if (Platform.OS === "web") {
        XLSX.writeFile(workbook, filename);
        return;
      }
      const uri = `${FileSystem.cacheDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(uri, XLSX.write(workbook, { type: "base64", bookType: "xlsx" }), { encoding: FileSystem.EncodingType.Base64 });
      if (!await Sharing.isAvailableAsync()) throw new Error("Sharing is unavailable on this device.");
      await Sharing.shareAsync(uri, { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", dialogTitle: "Export staff expenses" });
    } catch (err) {
      Alert.alert("Unable to export", err.message || "Please try again.");
    }
  }

  function confirmDelete(item) {
    Alert.alert("Delete staff expense?", `${item.name || "This expense"} will be removed.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => setPendingDelete(item),
      },
    ]);
  }
  async function deleteWithPin(pin) { const item = pendingDelete; if (!item) return; try { setDeletingId(String(item._id)); await deleteStaffExpense(item._id, pin); setPendingDelete(null); await loadItems(); } catch (err) { Alert.alert("Unable to delete", err.response?.data?.message || "Please try again."); } finally { setDeletingId(""); } }

  return (
    <View style={styles.screen}>
      <SecurityPinModal visible={Boolean(pendingDelete)} title="Delete staff expense" message="Enter your security PIN to delete this staff expense." loading={Boolean(deletingId)} onClose={() => setPendingDelete(null)} onConfirm={deleteWithPin} />
      <View style={styles.content}>
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: 92 + Math.max(insets.bottom, 10) }]} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Image source={staffImage} resizeMode="contain" style={styles.headerArt} />
            <View style={styles.headerAvatar}><Users size={23} color="#3977EF" /></View>
            <View style={styles.headerText}><Text style={styles.eyebrow}>TEAM COSTS</Text><Text style={styles.title}>Staff Expenses</Text><Text style={styles.subtitle}>Track salaries and staff costs.</Text></View>
          </View>

          <View style={styles.pageActions}>
            <Pressable onPress={() => router.push({ pathname: "/system/staff-expense-form", params: { month: monthKey(selectedMonth) } })} style={styles.headerAddButton} accessibilityRole="button" accessibilityLabel="Add staff expense"><Plus size={16} color="#FFFFFF" /><Text style={styles.headerAddButtonText}>Add Expense</Text></Pressable>
            <Pressable onPress={exportStaffExpenses} style={styles.downloadButton} accessibilityRole="button" accessibilityLabel="Download staff expenses"><Download size={16} color="#3977EF" /><Text style={styles.downloadButtonText}>Download</Text></Pressable>
          </View>

          {rangeMode === "month" ? <View style={styles.monthBar}>
            <Pressable onPress={() => setSelectedMonth((current) => shiftMonth(current, -1))} style={styles.monthButton} accessibilityLabel="Previous month"><ChevronLeft size={20} color={colors.primary} /></Pressable>
            <Text style={styles.monthText}>{monthLabel(selectedMonth)}</Text>
            <Pressable onPress={() => setSelectedMonth((current) => shiftMonth(current, 1))} style={styles.monthButton} accessibilityLabel="Next month"><ChevronRight size={20} color={colors.primary} /></Pressable>
          </View> : null}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.summaryRow}>
            {[
              { key: "total", label: "Total expenses", value: totals.total, icon: ReceiptText, tone: "Blue" },
              { key: "pending", label: "Pending", value: totals.pending, icon: Clock3, tone: "Rose" },
              { key: "paid", label: "Paid", value: totals.paid, icon: CheckCircle, tone: "Green" },
              { key: "entries", label: "Entries", value: visibleItems.length, icon: Users, tone: "Purple" },
            ].map((card) => {
              const Icon = card.icon;
              const iconColor = card.tone === "Rose" ? "#DF4E61" : card.tone === "Green" ? "#16834D" : card.tone === "Purple" ? "#7152D7" : "#1675D1";
              return <View key={card.key} style={[styles.summaryCard, styles[`summaryCard${card.tone}`]]}><View style={styles.summaryIcon}><Icon size={20} color={iconColor} /></View><View style={styles.summaryCopy}><Text style={styles.summaryLabel}>{card.label}</Text><Text style={[styles.summaryValue, card.key === "pending" && styles.pending]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{card.key === "entries" ? card.value : money(card.value)}</Text></View></View>;
            })}
          </ScrollView>

          <View style={styles.filterCard}>
            <View style={styles.filterHeading}>
              <Pressable onPress={() => setShowRangeFilter((value) => !value)} style={styles.filterHeadingToggle} accessibilityRole="button" accessibilityState={{ expanded: showRangeFilter }}>
                <View style={styles.filterHeadingIcon}><Search size={17} color="#3977EF" /></View>
                <View style={styles.filterHeadingCopy}><Text style={styles.filterHeadingTitle}>Filters</Text><Text style={styles.filterHeadingSubtitle}>Month, payment status and search</Text></View>
                <ChevronDown size={18} color="#3977EF" style={showRangeFilter ? { transform: [{ rotate: "180deg" }] } : null} />
              </Pressable>
              {activeFilters ? <Pressable onPress={resetFilters} style={styles.resetButton}><Text style={styles.resetText}>Reset</Text></Pressable> : null}
            </View>
            <View style={styles.statusTabs}>{STATUS_FILTERS.map((item) => <Pressable key={item.value} onPress={() => setStatus(item.value)} style={[styles.statusTab, status === item.value && styles.statusTabActive]}><Text style={[styles.statusText, status === item.value && styles.statusTextActive]}>{item.label}</Text></Pressable>)}</View>
            {showRangeFilter ? <View style={styles.filterPanel}>
              <View style={styles.filterTabs}>{RANGE_FILTERS.map((item) => <Pressable key={item.value} onPress={() => { setRangeMode(item.value); if (item.value !== "custom") setShowRangeFilter(false); }} style={[styles.filterTab, rangeMode === item.value && styles.filterTabActive]}><Text style={[styles.filterTabText, rangeMode === item.value && styles.filterTabTextActive]}>{item.label}</Text></Pressable>)}</View>
              {rangeMode === "custom" ? <View style={styles.dateRow}><View style={styles.dateField}><FormDateField label="Start" value={rangeStart} onChange={setRangeStart} maximumDate={new Date()} /></View><View style={styles.dateField}><FormDateField label="End" value={rangeEnd} onChange={setRangeEnd} maximumDate={new Date()} /></View></View> : null}
            </View> : null}
          </View>

          <View style={styles.searchBox}><Search size={18} color={colors.muted} /><TextInput value={search} onChangeText={setSearch} placeholder="Search staff, type or notes" placeholderTextColor="#63738A" style={styles.searchInput} /></View>

          {loading ? <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!loading && !error && !visibleItems.length ? <View style={styles.empty}><Users size={34} color={colors.subtle} /><Text style={styles.emptyTitle}>No staff expenses</Text><Text style={styles.emptyText}>No records match {range.label}. Add an expense to get started.</Text></View> : null}

          {visibleItems.map((item) => (
            <View key={item._id} style={[styles.row, String(item.status || "pending").toLowerCase() === "paid" ? styles.rowPaid : styles.rowPending]}>
              <View style={styles.rowTop}><View style={styles.rowAvatar}><Text style={styles.rowAvatarText}>{String(item.name || item.type || "S").trim().charAt(0).toUpperCase()}</Text></View><View style={styles.rowMain}><Text style={styles.rowTitle}>{item.name || "Unnamed staff"}</Text><Text style={styles.rowMeta}>{staffTypeLabel(item.type)} · {formatDate(item.date)}</Text>{item.notes ? <Text style={styles.rowMeta}>{item.notes}</Text> : null}{auditMeta(item) ? <Text style={styles.auditMeta}>{auditMeta(item)}</Text> : null}</View><View style={styles.amountBox}><Text style={styles.amount}>{money(item.amount)}</Text><Text style={[styles.status, String(item.status || "pending").toLowerCase() === "paid" && styles.paid]}>{String(item.status || "pending").toLowerCase() === "paid" ? "Paid" : "Pending"}</Text></View></View>
              <View style={styles.actionStack}>
                <Pressable onPress={() => router.push({ pathname: "/system/staff-expense-form", params: { id: item._id } })} style={styles.actionButton}><Pencil size={16} color={colors.primary} /><Text style={styles.actionText}>Edit</Text></Pressable>
                <Pressable onPress={() => router.push({ pathname: "/system/audit-history", params: { entityType: "staffExpense", entityId: item._id, title: item.name, returnTo: "/system/staff-expenses" } })} style={styles.actionButton}><History size={16} color={colors.primary} /><Text style={styles.actionText}>History</Text></Pressable>
                <Pressable disabled={deletingId === String(item._id)} onPress={() => confirmDelete(item)} style={styles.actionButton}>{deletingId === String(item._id) ? <ActivityIndicator size="small" color={colors.danger} /> : <Trash2 size={16} color={colors.danger} />}<Text style={styles.actionDangerText}>Delete</Text></Pressable>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F5F7FF" },
  content: { flex: 1, width: "100%", maxWidth: 760, alignSelf: "center", paddingHorizontal: 10 },
  scrollContent: { gap: 10 },
  header: { position: "relative", minHeight: 132, paddingHorizontal: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", gap: 9, overflow: "hidden", borderBottomLeftRadius: 20, borderBottomRightRadius: 20, backgroundColor: "#EAF1FF" },
  headerArt: { position: "absolute", width: "48%", height: 126, right: -5, bottom: -5, opacity: 0.9 },
  headerAvatar: { width: 50, height: 50, flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: 25, backgroundColor: "#D7E5FF" },
  headerText: { flex: 1, minWidth: 0, paddingRight: 4 },
  eyebrow: { color: "#3977EF", fontSize: 9, fontWeight: "900", letterSpacing: 0.6 },
  title: { marginTop: 3, color: "#132447", fontSize: 22, lineHeight: 26, fontWeight: "900" },
  subtitle: { marginTop: 4, color: "#536783", fontSize: 11, fontWeight: "600" },
  headerAddButton: { minHeight: 40, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 10, backgroundColor: "#3977EF" },
  headerAddButtonText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  pageActions: { flexDirection: "row", justifyContent: "flex-end" },
  downloadButton: { minHeight: 40, marginLeft: 8, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderWidth: 1, borderColor: "#C9D9F7", borderRadius: 10, backgroundColor: "#FFFFFF" },
  downloadButtonText: { color: "#3977EF", fontSize: 11, fontWeight: "900" },
  monthBar: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 13, backgroundColor: "#FFFFFF" },
  monthButton: { width: 44, height: 42, alignItems: "center", justifyContent: "center" },
  monthText: { flex: 1, color: "#14264A", fontSize: 14, fontWeight: "900", textAlign: "center" },
  summaryRow: { paddingVertical: 4, paddingRight: 8, gap: 8 },
  summaryCard: { width: 146, minHeight: 76, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 15, shadowColor: "#365BA4", shadowOpacity: 0.06, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 1 },
  summaryCardBlue: { borderColor: "#D5E3FF", backgroundColor: "#DDEAFF" },
  summaryCardRose: { borderColor: "#FFDCE1", backgroundColor: "#FFE8EC" },
  summaryCardGreen: { borderColor: "#CEEFDC", backgroundColor: "#E8F9EE" },
  summaryCardPurple: { borderColor: "#E4D9FF", backgroundColor: "#F0E9FF" },
  summaryIcon: { width: 38, height: 38, flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "rgba(255,255,255,.65)" },
  summaryCopy: { flex: 1, minWidth: 0 },
  summaryLabel: { color: "#415470", fontSize: 10, fontWeight: "800" },
  summaryValue: { marginTop: 4, color: "#15264A", fontSize: 17, fontWeight: "900" },
  pending: { color: "#BF354B" },
  filterCard: { padding: 9, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 14, backgroundColor: "#FFFFFF" },
  filterHeading: { minHeight: 48, paddingHorizontal: 3, flexDirection: "row", alignItems: "center", gap: 8 },
  filterHeadingToggle: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 },
  filterHeadingIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#EAF1FF" },
  filterHeadingCopy: { flex: 1, minWidth: 0 },
  filterHeadingTitle: { color: "#111B2A", fontSize: 14, fontWeight: "900" },
  filterHeadingSubtitle: { marginTop: 2, color: "#63738A", fontSize: 10, fontWeight: "600" },
  resetButton: { minHeight: 32, paddingHorizontal: 9, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D8FA", borderRadius: 8, backgroundColor: "#F4F7FF" },
  resetText: { color: "#3977EF", fontSize: 10, fontWeight: "800" },
  statusTabs: { minHeight: 39, padding: 3, flexDirection: "row", borderWidth: 1, borderColor: "#DBE3F1", borderRadius: 10, backgroundColor: "#F7F9FF", gap: 3 },
  statusTab: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  statusTabActive: { borderWidth: 1, borderColor: "#3977EF", backgroundColor: "#EAF1FF" },
  statusText: { color: "#63738A", fontSize: 11, fontWeight: "800" },
  statusTextActive: { color: "#245BB9" },
  filterPanel: { marginTop: 8, padding: 9, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 11, backgroundColor: "#F8FAFF" },
  filterTabs: { minHeight: 38, padding: 3, flexDirection: "row", borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 9, backgroundColor: "#FFFFFF" },
  filterTab: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 7 },
  filterTabActive: { backgroundColor: "#3977EF" },
  filterTabText: { color: "#63738A", fontSize: 10, fontWeight: "700", textAlign: "center" },
  filterTabTextActive: { color: "#FFFFFF", fontWeight: "900" },
  dateRow: { flexDirection: "row", gap: 9 },
  dateField: { flex: 1, minWidth: 0 },
  searchBox: { minHeight: 46, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 12, backgroundColor: "#FFFFFF" },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: "#111B2A" },
  loading: { minHeight: 180, alignItems: "center", justifyContent: "center" },
  row: { padding: 12, borderWidth: 1, borderLeftWidth: 5, borderRadius: 15, backgroundColor: "#FFFFFF", shadowColor: "#2D447D", shadowOpacity: 0.07, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  rowPending: { borderColor: "#DCE5FF", borderLeftColor: "#E5A328" },
  rowPaid: { borderColor: "#DCE5FF", borderLeftColor: "#16A34A" },
  rowTop: { flexDirection: "row", alignItems: "flex-start", gap: 9 },
  rowAvatar: { width: 40, height: 40, flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#EAF1FF" },
  rowAvatarText: { color: "#3977EF", fontSize: 16, fontWeight: "900" },
  rowMain: { flex: 1, minWidth: 0 },
  rowTitle: { color: "#14264A", fontSize: 14, fontWeight: "900" },
  rowMeta: { marginTop: 4, color: "#60718A", fontSize: 11, lineHeight: 15 },
  auditMeta: { marginTop: 5, color: "#3977EF", fontSize: 10, fontWeight: "700" },
  amountBox: { minWidth: 82, alignItems: "flex-end", paddingTop: 2 },
  amount: { color: "#15264A", fontSize: 13, fontWeight: "900", textAlign: "right" },
  status: { marginTop: 5, color: "#B77A00", fontSize: 10, fontWeight: "900" },
  paid: { color: "#16834D" },
  actionStack: { marginTop: 10, paddingTop: 8, flexDirection: "row", borderTopWidth: 1, borderTopColor: "#EDF0F8", gap: 7 },
  actionButton: { minHeight: 36, flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderWidth: 1, borderColor: "#D8E3FA", borderRadius: 9, backgroundColor: "#F4F7FF" },
  actionText: { color: "#3977EF", fontSize: 10, fontWeight: "800" },
  actionDangerText: { color: "#D94841", fontSize: 10, fontWeight: "800" },
  empty: { minHeight: 210, alignItems: "center", justifyContent: "center", padding: 24, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 16, backgroundColor: "#FFFFFF" },
  emptyTitle: { marginTop: 9, color: "#111B2A", fontSize: 16, fontWeight: "900" },
  emptyText: { marginTop: 5, color: "#63738A", fontSize: 12, lineHeight: 18, textAlign: "center" },
  error: { paddingVertical: 18, color: colors.danger, textAlign: "center" },
});
