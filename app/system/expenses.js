import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as XLSX from "xlsx";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Building2, CalendarDays, CheckCircle, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Clock3, Download, History, Pencil, Plus, ReceiptText, Search, Trash2, Wrench } from "lucide-react-native";

import { deleteExpense, getExpenses } from "../../src/api/expenseApi";
import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { useSystemAccess } from "../../src/context/SystemAccessContext";
import { systemColors as colors } from "../../src/theme/systemTheme";
import SecurityPinModal from "../../src/components/SecurityPinModal";
import ExpensePaymentsModal from "../../src/components/ExpensePaymentsModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const expenseImage = require("../../assets/images/expence.png");

const STATUS_FILTERS = [
  { label: "All", value: "all" },
  { label: "Pending", value: "pending" },
  { label: "Partial", value: "partial" },
  { label: "Paid", value: "paid" },
];
const RANGE_FILTERS = [
  { label: "All dates", value: "all" },
  { label: "Till date", value: "tillDate" },
  { label: "Month", value: "month" },
  { label: "Custom", value: "custom" },
];
const PROPERTY_FILTERS = [
  { label: "All properties", value: "all" },
  { label: "Hostel", value: "bed" },
  { label: "Residential rooms", value: "room" },
  { label: "Commercial shops", value: "shop" },
];

function money(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}

function paidAmount(item) {
  const total = Number(item.mainAmount || 0);
  const legacyPaid = String(item.status || "").toLowerCase() === "paid" ? total : 0;
  return Math.min(Math.max(Number(item.paidAmount ?? legacyPaid) || 0, 0), Math.max(total, 0));
}
function balanceAmount(item) { return Math.max(Number(item.mainAmount || 0) - paidAmount(item), 0); }
function paymentStatus(item) { return balanceAmount(item) <= 0 && Number(item.mainAmount || 0) > 0 ? "paid" : paidAmount(item) > 0 ? "partial" : "pending"; }

function monthLabel(date) {
  return date.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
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

function expenseParts(item) {
  return Array.isArray(item.expenses) ? item.expenses.filter(Boolean) : [];
}

function expensePropertyType(item) {
  const type = item?.propertyType || item?.scopeType;
  if (type === "room" || type === "shop") return type;
  return "bed";
}

function auditMeta(item) {
  const changedAt = item.updatedAt || item.createdAt;
  if (!changedAt) return "";
  const name = item.updatedByName || item.createdByName || "Admin";
  return `Last change ${formatDate(changedAt)} by ${name}`;
}

export default function ExpensesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isUnitTypeAllowed } = useSystemAccess();
  const params = useLocalSearchParams();
  const initialStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const initialRange = Array.isArray(params.range) ? params.range[0] : params.range;
  const [items, setItems] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [status, setStatus] = useState(() => STATUS_FILTERS.some((item) => item.value === initialStatus) ? initialStatus : "all");
  const [category, setCategory] = useState("all");
  const [rangeMode, setRangeMode] = useState(() => RANGE_FILTERS.some((item) => item.value === initialRange) ? initialRange : "all");
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [buildingFilter, setBuildingFilter] = useState("all");
  const [selectedYear, setSelectedYear] = useState("all");
  const [showRangeFilter, setShowRangeFilter] = useState(false);
  const [rangeStart, setRangeStart] = useState(toDateValue(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [rangeEnd, setRangeEnd] = useState(toDateValue());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [error, setError] = useState("");
  const [paymentExpense, setPaymentExpense] = useState(null);
  const openedPaymentRef = useRef("");

  const loadItems = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const data = await getExpenses();
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load expenses.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadItems(); }, [loadItems]));

  useEffect(() => {
    const paymentId = Array.isArray(params.paymentId) ? params.paymentId[0] : params.paymentId;
    if (!paymentId || openedPaymentRef.current === String(paymentId)) return;
    const item = items.find((entry) => String(entry._id) === String(paymentId));
    if (item) { openedPaymentRef.current = String(paymentId); setPaymentExpense(item); }
  }, [items, params.paymentId]);

  const range = useMemo(() => {
    if (rangeMode === "all") return { label: "All dates", start: null, end: null };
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

  const rangeItems = useMemo(() => items.filter((item) => {
    if (!isUnitTypeAllowed(expensePropertyType(item))) return false;
    if (propertyFilter !== "all" && expensePropertyType(item) !== propertyFilter) return false;
    if (buildingFilter !== "all" && String(item.scopeName || item.buildingName || "").toLowerCase() !== buildingFilter.toLowerCase()) return false;
    if (selectedYear !== "all" && new Date(item.date).getFullYear() !== Number(selectedYear)) return false;
    const date = new Date(item.date);
    if (Number.isNaN(date.getTime())) return false;
    if (range.start && date < range.start) return false;
    if (range.end && date > range.end) return false;
    return true;
  }), [buildingFilter, isUnitTypeAllowed, items, propertyFilter, range, selectedYear]);

  const yearOptions = useMemo(() => [...new Set(items.map((item) => new Date(item.date).getFullYear()).filter(Number.isFinite))].sort((a, b) => b - a), [items]);
  const buildingOptions = useMemo(() => [...new Set(items.filter((item) => isUnitTypeAllowed(expensePropertyType(item)) && (propertyFilter === "all" || expensePropertyType(item) === propertyFilter)).map((item) => String(item.scopeName || item.buildingName || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [isUnitTypeAllowed, items, propertyFilter]);
  const availablePropertyFilters = useMemo(
    () => PROPERTY_FILTERS.filter((item) => item.value === "all" || isUnitTypeAllowed(item.value)),
    [isUnitTypeAllowed]
  );
  const categories = useMemo(() => ["all", ...new Set(rangeItems.map((item) => expenseParts(item)[0]).filter(Boolean))], [rangeItems]);
  const visibleItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rangeItems.filter((item) => {
      const parts = expenseParts(item);
      if (status !== "all" && paymentStatus(item) !== status) return false;
      if (category !== "all" && parts[0] !== category) return false;
      if (!term) return true;
      return [...parts, item.roomNo, item.propertyType, item.scopeType, item.scopeName, item.buildingName].some((value) => String(value || "").toLowerCase().includes(term));
    });
  }, [category, rangeItems, search, status]);

  const expenseTotals = useMemo(() => visibleItems.reduce((totals, item) => {
    const total = Math.max(Number(item.mainAmount || 0), 0);
    const pending = balanceAmount(item);
    totals.total += total;
    totals.pending += pending;
    totals.collected += Math.max(total - pending, 0);
    return totals;
  }, { total: 0, pending: 0, collected: 0 }), [visibleItems]);

  const summaryCards = [
    { key: "total", label: "Total expenses", value: expenseTotals.total, tone: "Blue", icon: Wrench },
    { key: "pending", label: "Pending collection", value: expenseTotals.pending, tone: "Rose", icon: Clock3, pending: true },
    { key: "collected", label: "Collected amount", value: expenseTotals.collected, tone: "Green", icon: CheckCircle },
    { key: "entries", label: "Entries", value: visibleItems.length, tone: "Purple", icon: Building2 },
  ];

  const activeFilterCount = [
    propertyFilter,
    buildingFilter,
    selectedYear,
    status,
    category,
    rangeMode,
    search.trim(),
  ].filter((value) => value !== "all" && value !== "").length;

  function resetFilters() {
    setRangeMode("all"); setSelectedYear("all"); setPropertyFilter("all"); setBuildingFilter("all"); setCategory("all"); setStatus("all"); setSearch(""); setShowRangeFilter(false);
  }

  function paymentSaved(updated) {
    setItems((current) => current.map((item) => String(item._id) === String(updated._id) ? updated : item));
    setPaymentExpense(updated);
  }

  function openHistory(item) {
    router.push({
      pathname: "/system/audit-history",
      params: {
        entityType: "otherExpense",
        entityId: item._id,
        title: expenseParts(item)[0] || "Expense",
        returnTo: "/system/expenses",
      },
    });
  }

  async function exportExpenses() {
    try {
      const rows = visibleItems.map((item, index) => ({
        "Sr No.": index + 1,
        "Property Type": expensePropertyType(item) === "bed" ? "Hostel" : expensePropertyType(item) === "room" ? "Residential Room" : "Commercial Shop",
        "Property / Building": item.scopeName || item.buildingName || "",
        Unit: item.roomNo || "Whole property",
        "Main Amount": Number(item.mainAmount || 0),
        "Paid Amount": paidAmount(item),
        "Remaining Balance": balanceAmount(item),
        Expenses: expenseParts(item).join(", "),
        Date: formatDate(item.date),
        Status: paymentStatus(item),
      }));
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "OtherExpenses");
      const filename = `OtherExpense-${selectedYear === "all" ? "All-Years" : selectedYear}.xlsx`;
      if (Platform.OS === "web") { XLSX.writeFile(workbook, filename); return; }
      const uri = `${FileSystem.cacheDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(uri, XLSX.write(workbook, { type: "base64", bookType: "xlsx" }), { encoding: FileSystem.EncodingType.Base64 });
      if (!await Sharing.isAvailableAsync()) throw new Error("Sharing is unavailable on this device.");
      await Sharing.shareAsync(uri, { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", dialogTitle: "Export other expenses" });
    } catch (err) { Alert.alert("Unable to export", err.message || "Please try again."); }
  }

  function confirmDelete(item) {
    Alert.alert("Delete expense?", `${expenseParts(item)[0] || "This expense"} will be removed.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => setPendingDelete(item),
      },
    ]);
  }
  async function deleteWithPin(pin) {
    const item = pendingDelete;
    if (!item) return;
    try {
      setDeletingId(String(item._id));
      await deleteExpense(item._id, pin);
      setPendingDelete(null);
      await loadItems();
    } catch (err) {
      Alert.alert("Unable to delete", err.response?.data?.message || "Please try again.");
    } finally { setDeletingId(""); }
  }

  return (
    <View style={styles.screen}>
      <SecurityPinModal visible={Boolean(pendingDelete)} title="Delete expense" message="Enter your security PIN to delete this expense." loading={Boolean(deletingId)} onClose={() => setPendingDelete(null)} onConfirm={deleteWithPin} />
      <ExpensePaymentsModal expense={paymentExpense} onClose={() => setPaymentExpense(null)} onSaved={paymentSaved} />
      <View style={styles.content}>
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: 88 + Math.max(insets.bottom, 4) }]} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Image source={expenseImage} resizeMode="contain" style={styles.headerArt} />
            <View style={styles.headerAvatar}><ClipboardList size={23} color="#3977EF" /></View>
            <View style={styles.headerText}>
              <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>Other Expenses</Text>
              <Text style={styles.subtitle}>Track property maintenance and other costs.</Text>
            </View>
          </View>

          <View style={styles.pageActions}>
            <Pressable onPress={() => router.push("/system/expense-form")} style={[styles.pageAction, styles.pageAddAction]} accessibilityRole="button" accessibilityLabel="Add other expense">
              <Plus size={18} color="#FFFFFF" />
              <Text style={[styles.pageActionText, styles.pageAddActionText]}>Add Expense</Text>
            </Pressable>
            <Pressable onPress={exportExpenses} style={styles.pageAction} accessibilityRole="button" accessibilityLabel="Download other expenses">
              <Download size={18} color="#3977EF" />
              <Text style={styles.pageActionText}>Download</Text>
            </Pressable>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.summaryRow}>
            {summaryCards.map((item) => {
              const iconColor = item.tone === "Rose" ? "#DF4E61" : item.tone === "Green" ? "#16834D" : item.tone === "Purple" ? "#7152D7" : "#1675D1";
              const SummaryIcon = item.icon;
              return <View key={item.key} style={[styles.summaryCard, styles[`summaryCard${item.tone}`]]}>
                <View style={[styles.summaryIcon, styles[`summaryIcon${item.tone}`]]}>
                  <SummaryIcon size={20} color={iconColor} />
                </View>
                <View style={styles.summaryCopy}>
                  <Text style={styles.summaryLabel} numberOfLines={2}>{item.label}</Text>
                  <Text style={[styles.summaryValue, item.pending && styles.summaryValuePending]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{item.key === "entries" ? Number(item.value || 0).toLocaleString("en-IN") : money(item.value)}</Text>
                </View>
              </View>;
            })}
          </ScrollView>

          <View style={styles.propertyTabs}>
            {availablePropertyFilters.map((item) => {
              const label = item.value === "all" ? "All" : item.value === "bed" ? "Hostel" : item.value === "room" ? "Residential" : "Commercial";
              return <Pressable key={item.value} onPress={() => { setPropertyFilter(item.value); setBuildingFilter("all"); }} style={[styles.propertyTab, propertyFilter === item.value && styles.propertyTabActive]}>
                <Text style={[styles.propertyTabText, propertyFilter === item.value && styles.propertyTabTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{label}</Text>
              </Pressable>;
            })}
          </View>
          <View style={styles.searchBox}>
            <Search size={19} color="#63738A" />
            <TextInput value={search} onChangeText={setSearch} placeholder="Search category, notes or unit" placeholderTextColor="#63738A" style={styles.searchInput} />
          </View>
          <View style={styles.filterHeading}>
            <Pressable onPress={() => setShowRangeFilter((value) => !value)} style={styles.filterHeadingToggle} accessibilityRole="button" accessibilityState={{ expanded: showRangeFilter }}>
              <View style={styles.filterHeadingIcon}><Search size={17} color="#3977EF" /></View>
              <View style={styles.filterHeadingCopy}>
                <Text style={styles.filterHeadingTitle}>Filters</Text>
                <Text style={styles.filterHeadingSubtitle}>Date, building, payment status and category</Text>
              </View>
              {activeFilterCount ? <Text style={styles.filterCount}>{activeFilterCount}</Text> : null}
              <ChevronDown size={18} color="#3977EF" style={showRangeFilter ? { transform: [{ rotate: "180deg" }] } : null} />
            </Pressable>
          </View>

          {showRangeFilter ? (
            <View style={styles.filterBody}>
              <View style={styles.filterTabs}>
                {RANGE_FILTERS.map((item) => <Pressable key={item.value} onPress={() => { setRangeMode(item.value); if (item.value !== "custom") setShowRangeFilter(false); }} style={[styles.filterTab, rangeMode === item.value && styles.filterTabActive]}><Text style={[styles.filterTabText, rangeMode === item.value && styles.filterTabTextActive]}>{item.label}</Text></Pressable>)}
              </View>
              {rangeMode === "month" ? (
                <View style={styles.monthPicker}>
                  <Pressable onPress={() => setSelectedMonth((current) => shiftMonth(current, -1))} style={styles.monthButton} accessibilityRole="button" accessibilityLabel="Show previous month"><ChevronLeft size={19} color={colors.primary} /></Pressable>
                  <Text style={styles.monthText}>{monthLabel(selectedMonth)}</Text>
                  <Pressable onPress={() => setSelectedMonth((current) => shiftMonth(current, 1))} style={styles.monthButton} accessibilityRole="button" accessibilityLabel="Show next month"><ChevronRight size={19} color={colors.primary} /></Pressable>
                </View>
              ) : null}
              {rangeMode === "custom" ? <View style={styles.dateRow}><View style={styles.dateField}><FormDateField label="Start" value={rangeStart} onChange={setRangeStart} maximumDate={new Date()} /></View><View style={styles.dateField}><FormDateField label="End" value={rangeEnd} onChange={setRangeEnd} maximumDate={new Date()} /></View></View> : null}
              <View style={styles.filterGroup}>
                <Text style={styles.filterGroupLabel}>Property type</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterOptionRow}>
                  {availablePropertyFilters.map((item) => <Pressable key={item.value} onPress={() => { setPropertyFilter(item.value); setBuildingFilter("all"); }} style={[styles.filterOption, propertyFilter === item.value && styles.filterOptionActive]}><Text style={[styles.filterOptionText, propertyFilter === item.value && styles.filterOptionTextActive]}>{item.label}</Text></Pressable>)}
                </ScrollView>
              </View>
              <View style={styles.filterGroup}>
                <Text style={styles.filterGroupLabel}>Property / building</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterOptionRow}>
                  {[{ label: "All properties", value: "all" }, ...buildingOptions.map((name) => ({ label: name, value: name }))].map((item) => <Pressable key={item.value} onPress={() => setBuildingFilter(item.value)} style={[styles.filterOption, buildingFilter === item.value && styles.filterOptionActive]}><Text style={[styles.filterOptionText, buildingFilter === item.value && styles.filterOptionTextActive]}>{item.label}</Text></Pressable>)}
                </ScrollView>
              </View>
              <View style={styles.filterGroup}>
                <Text style={styles.filterGroupLabel}>Year</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterOptionRow}>
                  {[{ label: "All years", value: "all" }, ...yearOptions.map((year) => ({ label: String(year), value: String(year) }))].map((item) => <Pressable key={item.value} onPress={() => setSelectedYear(item.value)} style={[styles.filterOption, selectedYear === item.value && styles.filterOptionActive]}><Text style={[styles.filterOptionText, selectedYear === item.value && styles.filterOptionTextActive]}>{item.label}</Text></Pressable>)}
                </ScrollView>
              </View>
              <View style={styles.filterGroup}>
                <Text style={styles.filterGroupLabel}>Payment status</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterOptionRow}>
                  {STATUS_FILTERS.map((item) => <Pressable key={item.value} onPress={() => setStatus(item.value)} style={[styles.filterOption, status === item.value && styles.filterOptionActive]}><Text style={[styles.filterOptionText, status === item.value && styles.filterOptionTextActive]}>{item.label}</Text></Pressable>)}
                </ScrollView>
              </View>
              <View style={styles.filterGroup}>
                <Text style={styles.filterGroupLabel}>Category</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterOptionRow}>
                  {categories.map((item) => <Pressable key={item} onPress={() => setCategory(item)} style={[styles.filterOption, category === item && styles.filterOptionActive]}><Text style={[styles.filterOptionText, category === item && styles.filterOptionTextActive]}>{item === "all" ? "All categories" : item}</Text></Pressable>)}
                </ScrollView>
              </View>
              <Pressable onPress={resetFilters} style={styles.resetFiltersButton}><Text style={styles.resetFiltersText}>Reset filters</Text></Pressable>
            </View>
          ) : null}

          {loading ? <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!loading && !error && !visibleItems.length ? <View style={styles.empty}><ReceiptText size={34} color={colors.subtle} /><Text style={styles.emptyTitle}>No expenses</Text><Text style={styles.emptyText}>Try adjusting your filters or add a new expense.</Text></View> : null}

          {visibleItems.map((item) => {
            const parts = expenseParts(item);
            const itemStatus = paymentStatus(item);
            return (
              <View key={item._id} style={[styles.row, itemStatus === "paid" ? styles.rowPaid : itemStatus === "partial" ? styles.rowPartial : styles.rowPending]}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{parts[0] || "Expense"}</Text>
                  <View style={styles.detailRow}><Building2 size={16} color={colors.muted} /><Text style={styles.rowMeta}>Property / Building: {item.scopeName || item.buildingName || "Unassigned"}</Text></View>
                  {item.roomNo ? <View style={styles.detailRow}><Building2 size={16} color={colors.muted} /><Text style={styles.rowMeta}>{expensePropertyType(item) === "shop" ? "Shop" : expensePropertyType(item) === "room" ? "Room" : "Bed"}: {item.roomNo}</Text></View> : null}
                  <View style={styles.detailRow}><ClipboardList size={16} color={colors.muted} /><Text style={styles.rowMeta}>{parts.join(", ") || "General"}</Text></View>
                  <View style={styles.detailRow}><CalendarDays size={16} color={colors.muted} /><Text style={styles.rowMeta}>Date: <Text style={styles.dateHighlight}>{formatDate(item.date)}</Text></Text></View>
                  {auditMeta(item) ? (
                    <View style={styles.auditMetaRow}>
                      <Text style={styles.auditMeta}>{auditMeta(item)}</Text>
                      <Pressable onPress={() => openHistory(item)} style={styles.historyLink} accessibilityRole="button" accessibilityLabel="View expense history"><History size={14} color={colors.primary} /></Pressable>
                    </View>
                  ) : null}
                </View>
                <View style={styles.paymentSummary}>
                  <Pressable onPress={() => setPaymentExpense(item)} accessibilityRole="button" accessibilityLabel={`Manage payments for ${parts[0] || "expense"}`} style={[styles.paymentAction, itemStatus === "paid" ? styles.paymentActionPaid : itemStatus === "partial" ? styles.paymentActionPartial : styles.paymentActionPending]}>
                    <Text style={[styles.status, itemStatus === "paid" && styles.paid]}>{itemStatus === "partial" ? "Partial" : itemStatus === "paid" ? "Paid" : "Pending"}</Text>
                  </Pressable>
                  <Text style={styles.amountSummary}>{money(paidAmount(item))} / {money(item.mainAmount)}</Text>
                  <Text style={[styles.dueSummary, itemStatus === "paid" && styles.paid]}>{itemStatus === "paid" ? `Total: ${money(item.mainAmount)}` : `Due: ${money(balanceAmount(item))}`}</Text>
                </View>
                <View style={styles.actionStack}>
                  <Pressable onPress={() => router.push({ pathname: "/system/expense-form", params: { id: item._id } })} style={styles.actionButton}><Pencil size={16} color={colors.primary} /><Text style={styles.actionText}>Edit</Text></Pressable>
                  <Pressable disabled={deletingId === String(item._id)} onPress={() => confirmDelete(item)} style={styles.actionButton}>{deletingId === String(item._id) ? <ActivityIndicator size="small" color={colors.danger} /> : <Trash2 size={16} color={colors.danger} />}<Text style={styles.actionDangerText}>Delete</Text></Pressable>
                </View>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F5F7FF" },
  content: { flex: 1, width: "100%", maxWidth: 760, alignSelf: "center", paddingHorizontal: 10 },
  scrollContent: { paddingBottom: 190, gap: 10 },
  header: { position: "relative", minHeight: 132, paddingHorizontal: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", gap: 8, overflow: "hidden", borderBottomLeftRadius: 20, borderBottomRightRadius: 20, backgroundColor: "#EAF1FF" },
  headerArt: { position: "absolute", width: "55%", height: 125, right: -13, bottom: -7, opacity: 0.88 },
  headerAvatar: { width: 50, height: 50, alignItems: "center", justifyContent: "center", borderRadius: 25, backgroundColor: "#D7E5FF" },
  headerText: { flex: 1, minWidth: 0, paddingRight: 45 },
  title: { marginTop: 3, color: "#132447", fontSize: 24, lineHeight: 28, fontWeight: "900" },
  subtitle: { marginTop: 5, color: "#536783", fontSize: 11, fontWeight: "600" },
  pageActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  pageAction: { minHeight: 40, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderColor: "#C9D9F7", borderRadius: 10, backgroundColor: "#FFFFFF" },
  pageActionText: { color: "#3977EF", fontSize: 11, fontWeight: "900" },
  pageAddAction: { borderColor: "#3977EF", backgroundColor: "#3977EF" },
  pageAddActionText: { color: "#FFFFFF" },
  summaryRow: { paddingVertical: 5, paddingRight: 8, gap: 8 },
  summaryCard: { width: 140, minHeight: 76, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 16, shadowColor: "#365BA4", shadowOpacity: 0.06, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 1 },
  summaryCardBlue: { borderColor: "#D5E3FF", backgroundColor: "#DDEAFF" },
  summaryCardRose: { borderColor: "#FFDCE1", backgroundColor: "#FFE8EC" },
  summaryCardGreen: { borderColor: "#CEEFDC", backgroundColor: "#E8F9EE" },
  summaryCardPurple: { borderColor: "#E4D9FF", backgroundColor: "#F0E9FF" },
  summaryIcon: { width: 40, height: 40, flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: 20 },
  summaryIconBlue: { backgroundColor: "rgba(255,255,255,0.6)" },
  summaryIconRose: { backgroundColor: "rgba(255,255,255,0.65)" },
  summaryIconGreen: { backgroundColor: "rgba(255,255,255,0.65)" },
  summaryIconPurple: { backgroundColor: "rgba(255,255,255,0.65)" },
  summaryCopy: { flex: 1, minWidth: 0 },
  summaryLabel: { color: "#415470", fontSize: 10, fontWeight: "800" },
  summaryValue: { marginTop: 4, color: "#15264A", fontSize: 19, fontWeight: "900" },
  summaryValuePending: { color: "#BF354B" },
  propertyTabs: { flexDirection: "row", marginTop: 2, padding: 3, borderWidth: 1, borderColor: "#DBE3F1", borderRadius: 11, backgroundColor: "#FFFFFF", gap: 3 },
  propertyTab: { flex: 1, minHeight: 39, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderRadius: 8 },
  propertyTabActive: { backgroundColor: "#EAF1FF", borderWidth: 1, borderColor: "#3977EF" },
  propertyTabText: { color: "#63738A", fontSize: 12, fontWeight: "800", textAlign: "center" },
  propertyTabTextActive: { color: "#245BB9" },
  searchBox: { minHeight: 48, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 14, backgroundColor: "#FFFFFF" },
  searchInput: { flex: 1, minWidth: 0, color: "#111B2A", fontSize: 14 },
  filterHeading: { marginTop: 2, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 14, backgroundColor: "#FFFFFF" },
  filterHeadingToggle: { minHeight: 62, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 9 },
  filterHeadingIcon: { width: 35, height: 35, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#EAF1FF" },
  filterHeadingCopy: { flex: 1, minWidth: 0 },
  filterHeadingTitle: { color: "#111B2A", fontSize: 15, fontWeight: "900" },
  filterHeadingSubtitle: { marginTop: 2, color: "#63738A", fontSize: 10, fontWeight: "600" },
  filterCount: { minWidth: 22, height: 22, overflow: "hidden", borderRadius: 11, backgroundColor: "#3977EF", color: "#FFFFFF", fontSize: 11, fontWeight: "900", textAlign: "center", textAlignVertical: "center" },
  filterBody: { padding: 10, gap: 8, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 14, backgroundColor: "#FFFFFF" },
  filterTabs: { height: 40, flexDirection: "row", borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 11, backgroundColor: "#FFFFFF" },
  filterTab: { flex: 1, alignItems: "center", justifyContent: "center", borderRightWidth: 1, borderRightColor: "#D9E1E7" },
  filterTabActive: { margin: 2, borderRadius: 9, borderRightWidth: 0, backgroundColor: "#3977EF" },
  filterTabText: { color: "#63738A", fontSize: 11, fontWeight: "700", textAlign: "center" },
  filterTabTextActive: { color: "#FFFFFF", fontWeight: "900" },
  monthPicker: { minHeight: 42, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#D5DFF1", borderRadius: 10, backgroundColor: "#FFFFFF" },
  monthButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  monthText: { flex: 1, color: "#111B2A", fontSize: 14, fontWeight: "800", textAlign: "center" },
  filterGroup: { marginTop: 4 },
  filterGroupLabel: { marginBottom: 6, color: "#63738A", fontSize: 11, fontWeight: "800" },
  filterOptionRow: { gap: 7, paddingBottom: 2 },
  filterOption: { minHeight: 40, paddingHorizontal: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D5DFF1", borderRadius: 10, backgroundColor: "#FFFFFF" },
  filterOptionActive: { borderColor: "#3977EF", backgroundColor: "#EAF1FF" },
  filterOptionText: { color: "#63738A", fontSize: 11, fontWeight: "700" },
  filterOptionTextActive: { color: "#245BB9", fontWeight: "900" },
  resetFiltersButton: { minHeight: 38, paddingHorizontal: 11, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D8FA", borderRadius: 9, backgroundColor: "#F4F7FF" },
  resetFiltersText: { color: "#3977EF", fontSize: 11, fontWeight: "800" },
  dateRow: { flexDirection: "row", gap: 10 },
  dateField: { flex: 1, minWidth: 0 },
  loading: { minHeight: 180, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "column", alignItems: "stretch", gap: 10, padding: 12, borderWidth: 1, borderLeftWidth: 5, borderColor: "#DCE5FF", borderRadius: 16, backgroundColor: "#FFFFFF", shadowColor: "#2D447D", shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  rowPending: { borderLeftColor: "#DC2626" },
  rowPartial: { borderLeftColor: "#F59E0B" },
  rowPaid: { borderLeftColor: "#16A34A" },
  rowMain: { minWidth: 0 },
  rowTitle: { marginBottom: 7, color: "#14264A", fontSize: 16, fontWeight: "900" },
  detailRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginTop: 6 },
  rowMeta: { flex: 1, minWidth: 0, color: "#60718A", fontSize: 11, lineHeight: 16, fontWeight: "600" },
  dateHighlight: { color: "#3977EF", fontWeight: "800" },
  auditMetaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 5, marginTop: 7 },
  auditMeta: { flex: 1, minWidth: 0, color: "#3977EF", fontSize: 10, fontWeight: "700" },
  historyLink: { width: 30, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#EAF1FF" },
  paymentSummary: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 7, paddingTop: 7, borderTopWidth: 1, borderTopColor: "#EDF0F8" },
  paymentAction: { minWidth: 75, minHeight: 32, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, borderWidth: 1, borderRadius: 999 },
  paymentActionPending: { borderColor: "#FFDCE1", backgroundColor: "#FFE8EC" },
  paymentActionPartial: { borderColor: "#F3D28B", backgroundColor: "#FFF2DC" },
  paymentActionPaid: { borderColor: "#CEEFDC", backgroundColor: "#E8F9EE" },
  status: { color: "#BF354B", fontSize: 11, fontWeight: "900" },
  paid: { color: "#16834D" },
  amountSummary: { color: "#15264A", fontSize: 13, fontWeight: "900" },
  dueSummary: { color: "#52627D", fontSize: 11, fontWeight: "800" },
  actionStack: { flexDirection: "row", gap: 8, marginTop: 2 },
  actionButton: { minHeight: 40, flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: 1, borderColor: "#C9D9F7", borderRadius: 9, backgroundColor: "#F4F7FF" },
  actionText: { color: "#3977EF", fontSize: 12, fontWeight: "800" },
  actionDangerText: { color: "#D94841", fontSize: 12, fontWeight: "800" },
  empty: { minHeight: 220, alignItems: "center", justifyContent: "center", padding: 24, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 18, backgroundColor: "#FFFFFF" },
  emptyTitle: { marginTop: 10, color: "#111B2A", fontSize: 17, fontWeight: "800" },
  emptyText: { marginTop: 5, color: "#63738A", fontSize: 12, lineHeight: 18, textAlign: "center" },
  error: { paddingVertical: 18, color: colors.danger, textAlign: "center" },
  quickActions: { position: "absolute", left: 0, right: 0, height: 94, flexDirection: "row", alignItems: "center", justifyContent: "space-evenly", paddingTop: 10, paddingBottom: 8, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: "#FFFFFF", shadowColor: "#283B68", shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
  quickAction: { minWidth: 90, alignItems: "center", justifyContent: "center", gap: 4 },
  quickActionIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#3977EF" },
  quickActionText: { color: "#132447", fontSize: 12, fontWeight: "800" },
});
