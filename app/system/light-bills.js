import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BedDouble, Building2, Check, CheckCircle, ChevronDown, ChevronLeft, ChevronRight, Clock3, Eye, Pencil, Plus, ReceiptText, Search, Settings, Trash2, Users, Zap, X } from "lucide-react-native";

import { deleteLightBill, deleteLightBillPayment, getLightBillSettings, getLightBills, updateLightBill } from "../../src/api/lightBillApi";
import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { useSystemAccess } from "../../src/context/SystemAccessContext";
import { stackedPropertyLabel } from "../../src/utils/unitLabels";
import { systemColors as colors } from "../../src/theme/systemTheme";
import SecurityPinModal from "../../src/components/SecurityPinModal";
import LightBillMonthLedger, { groupLightBills } from "../../src/components/LightBillMonthLedger";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PROPERTY_FILTERS = [
  { label: "All", value: "all" },
  { label: "Hostel Beds", value: "bed" },
  { label: "Residential Rooms", value: "room" },
  { label: "Commercial Shop", value: "shop" },
];

function money(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("en-IN");
}

function billMonthLabel(bill) {
  const date = billingMonthDate(bill.billingMonth) || (bill.date ? new Date(bill.date) : null);
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "Month unknown";
}

function billingMonthDate(value) {
  const isoMatch = /^(\d{4})-(\d{2})$/.exec(String(value || ""));
  if (isoMatch && Number(isoMatch[2]) >= 1 && Number(isoMatch[2]) <= 12) return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, 1);
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const month = MONTH_NAMES.indexOf(match[1]);
  return new Date(2000 + Number(match[2]), month, 1);
}


function billAmount(bill) {
  return Number(bill.amount ?? bill.salary ?? 0);
}
function billPaidAmount(bill) {
  const total = billAmount(bill);
  const legacyPaid = String(bill.status || "").toLowerCase() === "paid" ? total : 0;
  return Math.min(Math.max(Number(bill.paidAmount ?? legacyPaid) || 0, 0), Math.max(total, 0));
}
function billBalance(bill) { return Math.max(billAmount(bill) - billPaidAmount(bill), 0); }
function paymentStatus(bill) { return billBalance(bill) <= 0 && billAmount(bill) > 0 ? "paid" : billPaidAmount(bill) > 0 ? "partial" : "pending"; }

function isRecoverableBill(bill) {
  return !["owner_only", "fixed_monthly", "fixed_per_tenant"].includes(bill.billingMode)
    && !(bill.billPayer === "owner" && bill.billingMode !== "common_meter_split");
}

function includedUnitsForBill(bill, settings) {
  if (Number.isFinite(Number(bill.includedUnits))) return Number(bill.includedUnits);
  return Number(settings?.[propertyType(bill.propertyType)]?.includedUnits || 0);
}

function isWithinIncludedLimit(bill, settings) {
  if (!["room_meter_split", "room_meter_rate", "room_meter_actual_bill"].includes(bill.billingMode)) return false;
  const consumed = Number(bill.consumedUnits);
  const included = includedUnitsForBill(bill, settings);
  return Number.isFinite(consumed) && included > 0 && consumed <= included;
}

function meterUsageLabel(bill, settings) {
  const consumed = Number(bill.consumedUnits);
  if (!Number.isFinite(consumed)) return "";
  const included = includedUnitsForBill(bill, settings);
  if (!["room_meter_split", "room_meter_rate", "room_meter_actual_bill"].includes(bill.billingMode) || included <= 0) return `${consumed} units used`;
  return `${consumed} used | ${Math.max(consumed - included, 0)} extra`;
}

function propertyType(value) {
  if (value === "room" || value === "shop") return value;
  return "bed";
}

function propertySectionLabel(value) {
  if (value === "room") return "Residential Rooms";
  if (value === "shop") return "Commercial Shop";
  return "Hostel Beds";
}

function compactPropertyFilterLabel(value) {
  if (value === "bed") return "Hostel";
  if (value === "room") return "Residential";
  if (value === "shop") return "Commercial";
  return "All types";
}

function unitLabel(bill) {
  if (bill.isUnitLinked === false) {
    return bill.name || bill.customLabel || "Owner paid bill";
  }
  const roomNo = bill.roomNo || "-";
  const type = propertyType(bill.propertyType);
  const base = type === "room" ? `Room ${roomNo}` : type === "shop" ? `Shop ${roomNo}` : `Hostel room ${roomNo}`;
  const location = [bill.category, bill.wingName ? `Wing ${bill.wingName}` : ""].filter(Boolean).join(" | ");
  return location ? `${base} (${location})` : base;
}

function billTitle(bill) {
  if (bill.isUnitLinked === false) return bill.name || bill.customLabel || "Owner bill";
  return unitLabel(bill);
}

function compactBillTitle(bill) {
  if (bill.isUnitLinked === false) return billTitle(bill);
  const type = propertyType(bill.propertyType);
  const unit = type === "shop" ? `Shop ${bill.roomNo || "-"}` : `Room ${bill.roomNo || "-"}`;
  const wing = String(bill.wingName || "").trim();
  return [bill.category || propertySectionLabel(type), wing ? `Wing ${wing}` : "", unit].filter(Boolean).join(" \u00B7 ");
}

function rentChargeLabel(bill, settings) {
  if (isWithinIncludedLimit(bill, settings)) return "No rent charge";
  return isRecoverableBill(bill) ? "Added to rent" : "Not added to rent";
}

function providerStatusLabel(bill) {
  const status = paymentStatus(bill);
  return status === "partial" ? "Partially paid" : status === "paid" ? "Paid" : "Pending";
}

function billModeLabel(mode) {
  const labels = {
    owner_only: "Owner pays the bill",
    fixed_per_tenant: "Fixed amount per tenant",
    fixed_monthly: "Fixed amount every month",
    tenant_unit_manual: "Enter amount manually",
    tenant_unit_meter: "Use meter reading",
    room_meter_rate: "Meter rate",
    room_meter_split: "Meter rate",
    room_meter_actual_bill: "Actual bill split",
    common_owner_bill: "Common bill · owner pays",
    common_meter_split: "Common bill · split among tenants",
  };
  return labels[mode] || "Not configured";
}

function billingSettingDetail(type, rule) {
  if (!rule?.enabled) return "Choose a billing scenario in Settings.";
  const mode = rule.mode;
  if (mode === "owner_only" || mode === "common_owner_bill") return "Owner pays; this bill is not added to tenant rent.";
  if (mode === "common_meter_split") return "One common bill is split among active hostel tenants.";
  if (mode === "fixed_per_tenant") return `${money(rule.fixedAmount)} per tenant each month, added with rent.`;
  if (mode === "fixed_monthly") return `${money(rule.fixedAmount)} per ${type === "shop" ? "shop" : "room"} each month, added with rent.`;
  if (mode === "room_meter_rate") return `${money(rule.ratePerUnit)} per unit${Number(rule.includedUnits) > 0 ? ` after ${rule.includedUnits} included units` : ""}.`;
  if (mode === "room_meter_actual_bill") return `Actual bill split${Number(rule.includedUnits) > 0 ? ` after ${rule.includedUnits} included units` : ""}.`;
  if (mode === "tenant_unit_meter") return Number(rule.ratePerUnit) > 0 ? `Meter reading at ${money(rule.ratePerUnit)} per unit.` : "Amount calculated from meter readings.";
  if (mode === "tenant_unit_manual") return "Enter each unit's bill amount manually.";
  return "This rule applies to every unit in this property type.";
}

function tenantCollectionLabel(bill) {
  const collection = bill.tenantCollection;
  if (!collection?.applicable) return "No tenant collection";
  return `Tenant collection: ${money(collection.collected)} of ${money(collection.expected)}`;
}

export default function LightBillsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const { unitTypes, isUnitTypeAllowed } = useSystemAccess();
  const propertyFilters = useMemo(() => {
    const allowed = PROPERTY_FILTERS.filter((item) => item.value !== "all" && isUnitTypeAllowed(item.value));
    return [PROPERTY_FILTERS[0], ...allowed];
  }, [isUnitTypeAllowed]);
  const initialStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const [allBills, setAllBills] = useState([]);
  const [settings, setSettings] = useState(null);
  const [statusFilter, setStatusFilter] = useState(() => ["pending", "partial", "paid"].includes(initialStatus) ? initialStatus : "all");
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [showPropertyFilter, setShowPropertyFilter] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [showCategoryFilter, setShowCategoryFilter] = useState(false);
  const [wingFilter, setWingFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [showWingFilter, setShowWingFilter] = useState(false);
  const [floorFilter, setFloorFilter] = useState("all");
  const [showFloorFilter, setShowFloorFilter] = useState(false);
  const [showStatusFilter, setShowStatusFilter] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [error, setError] = useState("");
  const [paymentBill, setPaymentBill] = useState(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(toDateValue());
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [pendingPaymentDelete, setPendingPaymentDelete] = useState(null);
  const [paymentError, setPaymentError] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [showPageSize, setShowPageSize] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const loadBills = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const [allData, settingsData] = await Promise.all([
        getLightBills(),
        getLightBillSettings(),
      ]);
      setAllBills(Array.isArray(allData) ? allData : []);
      setSettings(settingsData || null);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load light bills.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadBills(); }, [loadBills]));

  useEffect(() => {
    if (propertyFilter !== "all" && !isUnitTypeAllowed(propertyFilter)) {
      setPropertyFilter("all");
      setCategoryFilter("all");
      setWingFilter("all");
    }
  }, [isUnitTypeAllowed, propertyFilter]);

  const visibleBills = useMemo(() => {
    return allBills.filter((bill) => {
      const billType = propertyType(bill.propertyType);
      if (!isUnitTypeAllowed(billType)) return false;
      if (propertyFilter !== "all" && billType !== propertyFilter) return false;
      if (categoryFilter !== "all" && String(bill.category || "").trim() !== categoryFilter) return false;
      if (wingFilter !== "all" && String(bill.wingName || "").trim() !== wingFilter) return false;
      if (floorFilter !== "all" && String(bill.floorNo ?? bill.floor ?? "").trim() !== floorFilter) return false;
      const query = searchText.trim().toLowerCase();
      if (query) {
        const searchable = [bill.category, bill.wingName, bill.roomNo, bill.bedNo, bill.unitNo, bill.unitName, bill.name, bill.propertyType]
          .filter(Boolean).join(" ").toLowerCase();
        if (!searchable.includes(query)) return false;
      }
      if (statusFilter !== "all" && paymentStatus(bill) !== statusFilter) return false;
      return true;
    });
  }, [allBills, categoryFilter, floorFilter, isUnitTypeAllowed, propertyFilter, searchText, statusFilter, wingFilter]);
  const categoryOptions = useMemo(() => {
    const names = [...new Set(
      allBills
        .filter((bill) => isUnitTypeAllowed(propertyType(bill.propertyType)))
        .filter((bill) => propertyFilter === "all" || propertyType(bill.propertyType) === propertyFilter)
        .map((bill) => String(bill.category || "").trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    return [{ label: "All buildings", value: "all" }, ...names.map((name) => ({ label: name, value: name }))];
  }, [allBills, isUnitTypeAllowed, propertyFilter]);
  const wingOptions = useMemo(() => {
    const names = [...new Set(
      allBills
        .filter((bill) => isUnitTypeAllowed(propertyType(bill.propertyType)))
        .filter((bill) => propertyFilter === "all" || propertyType(bill.propertyType) === propertyFilter)
        .filter((bill) => categoryFilter === "all" || String(bill.category || "").trim() === categoryFilter)
        .map((bill) => String(bill.wingName || "").trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    return [{ label: "All wings", value: "all" }, ...names.map((name) => ({ label: `Wing ${name}`, value: name }))];
  }, [allBills, categoryFilter, isUnitTypeAllowed, propertyFilter]);
  const floorOptions = useMemo(() => {
    const names = [...new Set(
      allBills
        .filter((bill) => isUnitTypeAllowed(propertyType(bill.propertyType)))
        .filter((bill) => propertyFilter === "all" || propertyType(bill.propertyType) === propertyFilter)
        .filter((bill) => categoryFilter === "all" || String(bill.category || "").trim() === categoryFilter)
        .filter((bill) => wingFilter === "all" || String(bill.wingName || "").trim() === wingFilter)
        .map((bill) => String(bill.floorNo ?? bill.floor ?? "").trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
    return [{ label: "All floors", value: "all" }, ...names.map((name) => ({ label: `Floor ${name}`, value: name }))];
  }, [allBills, categoryFilter, isUnitTypeAllowed, propertyFilter, wingFilter]);
  const total = useMemo(() => visibleBills.reduce((sum, bill) => sum + billAmount(bill), 0), [visibleBills]);
  const pending = useMemo(() => visibleBills.reduce((sum, bill) => sum + billBalance(bill), 0), [visibleBills]);
  const collected = Math.max(total - pending, 0);
  const visibleSettings = useMemo(
    () => unitTypes.filter((item) => propertyFilter === "all" || item.value === propertyFilter),
    [propertyFilter, unitTypes]
  );
  const addablePropertyTypes = useMemo(() => unitTypes
    .map((item) => item.value)
    .filter((type) => settings?.[type]?.enabled && !["fixed_monthly", "fixed_per_tenant"].includes(settings[type].mode)), [settings, unitTypes]);
  const sortedVisibleBills = useMemo(
    () => [...visibleBills].sort((a, b) => {
      const monthA = billingMonthDate(a.billingMonth)?.getTime() ?? new Date(a.date || 0).getTime();
      const monthB = billingMonthDate(b.billingMonth)?.getTime() ?? new Date(b.date || 0).getTime();
      return monthB - monthA || new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime();
    }),
    [visibleBills]
  );
  const unitGroups = useMemo(() => groupLightBills(sortedVisibleBills), [sortedVisibleBills]);
  const pageCount = Math.max(1, Math.ceil(unitGroups.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageGroups = unitGroups.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const paymentHistoryTotal = (paymentBill?.paymentHistory || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const paymentBalance = paymentBill ? Math.max(billAmount(paymentBill) - paymentHistoryTotal, 0) : 0;
  const activeFilterCount = [propertyFilter, categoryFilter, wingFilter, floorFilter, statusFilter].filter((value) => value !== "all").length;

  useEffect(() => { setPage(1); }, [categoryFilter, floorFilter, propertyFilter, searchText, statusFilter, wingFilter, pageSize]);

  function resetFilters() {
    setPropertyFilter("all");
    setShowPropertyFilter(false);
    setCategoryFilter("all");
    setShowCategoryFilter(false);
    setWingFilter("all");
    setShowWingFilter(false);
    setFloorFilter("all");
    setShowFloorFilter(false);
    setStatusFilter("all");
    setShowStatusFilter(false);
    setSearchText("");
  }

  function openPayments(bill) {
    const history = Array.isArray(bill.paymentHistory) && bill.paymentHistory.length
      ? bill.paymentHistory
      : billPaidAmount(bill) > 0
        ? [{ amount: billPaidAmount(bill), date: bill.date || "", note: "Previously recorded" }]
        : [];
    setPaymentBill({ ...bill, paymentHistory: history });
    setPaymentAmount("");
    setPaymentDate(toDateValue());
    setPaymentError("");
  }

  async function savePayment() {
    const amount = Number(paymentAmount);
    const history = paymentBill?.paymentHistory || [];
    const paid = history.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const balance = Math.max(billAmount(paymentBill || {}) - paid, 0);
    if (!Number.isFinite(amount) || amount <= 0 || amount > balance) {
      setPaymentError(`Enter a payment greater than zero and no more than ${money(balance)}.`);
      return;
    }
    const paymentDay = new Date(paymentDate);
    if (!paymentDate || Number.isNaN(paymentDay.getTime())) {
      setPaymentError("Choose a valid payment date.");
      return;
    }
    const paymentHistory = [...history, { amount, date: paymentDate, note: "" }];
    const paidAmount = paid + amount;
    try {
      setPaymentSaving(true);
      setPaymentError("");
      await updateLightBill(paymentBill._id, {
        paymentHistory,
        paidAmount,
        status: paidAmount >= billAmount(paymentBill) ? "paid" : "partial",
      });
      setPaymentBill(null);
      await loadBills();
    } catch (err) {
      setPaymentError(err.response?.data?.message || "Unable to record this payment.");
    } finally {
      setPaymentSaving(false);
    }
  }

  async function deletePaymentWithPin(pin) {
    if (!pendingPaymentDelete) return;
    try {
      setPaymentSaving(true);
      await deleteLightBillPayment(pendingPaymentDelete.bill._id, pendingPaymentDelete.index, pin);
      setPendingPaymentDelete(null);
      setPaymentBill(null);
      await loadBills();
    } catch (err) {
      Alert.alert("Unable to remove payment", err.response?.data?.message || "Please try again.");
    } finally {
      setPaymentSaving(false);
    }
  }

  function confirmDelete(bill) {
    Alert.alert("Delete light bill?", `${bill.name || "This entry"} will be removed.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => setPendingDelete(bill),
      },
    ]);
  }
  async function deleteWithPin(pin) { const bill = pendingDelete; if (!bill) return; try { setDeletingId(String(bill._id)); await deleteLightBill(bill._id, pin); setPendingDelete(null); await loadBills(); } catch (err) { Alert.alert("Unable to delete", err.response?.data?.message || "Please try again."); } finally { setDeletingId(""); } }

  function addLightBill(prefill = {}) {
    const today = new Date();
    const unitId = prefill.unitId?._id || prefill.unitId || "";
    router.push({
      pathname: "/light-bill-form",
      params: {
        propertyType: prefill.propertyType || (propertyFilter === "all" ? (addablePropertyTypes[0] || "bed") : propertyFilter),
        billingMonth: prefill.billingMonth || `${MONTH_NAMES[today.getMonth()]}-${String(today.getFullYear()).slice(-2)}`,
        ...(unitId ? { unitId: String(unitId) } : {}),
        ...(prefill.roomNo ? { roomNo: prefill.roomNo, category: prefill.category || "", wingName: prefill.wingName || "", floorNo: prefill.floorNo || "" } : {}),
      },
    });
  }

  return (
    <View style={styles.screen}>
      <SecurityPinModal visible={Boolean(pendingDelete)} title="Delete light bill" message="Enter your security PIN to delete this light bill." loading={Boolean(deletingId)} onClose={() => setPendingDelete(null)} onConfirm={deleteWithPin} />
      <View style={styles.content}>
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: 88 + Math.max(insets.bottom, 4) }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Image source={require("../../assets/images/Miniature Electric Meter and Bill.png")} resizeMode="contain" style={styles.headerArt} />
            <View style={styles.headerAvatar}><Zap size={24} color="#3977EF" fill="#3977EF" /></View>
            <View style={styles.headerText}>
              {/* <Text style={styles.eyebrow}>ELECTRICITY MANAGEMENT</Text> */}
              <Text style={styles.title}>Light Bills</Text>
              <Text style={styles.subtitle}>Track monthly electricity charges.</Text>
            </View>
          </View>
          <View style={styles.pageActions}>
            <Pressable onPress={() => router.push("/light-bill-settings")} style={styles.pageAction} accessibilityRole="button" accessibilityLabel="Light bill settings">
              <Settings size={18} color="#3977EF" />
              <Text style={styles.pageActionText}>Settings</Text>
            </Pressable>
            {addablePropertyTypes.length ? <Pressable onPress={() => addLightBill()} style={[styles.pageAction, styles.pageAddAction]} accessibilityRole="button" accessibilityLabel="Add light bill">
              <Plus size={19} color="#FFFFFF" />
              <Text style={[styles.pageActionText, styles.pageAddActionText]}>Add Light Bill</Text>
            </Pressable> : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.summaryRow}>
            <View style={[styles.summaryCard, styles.summaryCardBlue]}>
              <View style={[styles.summaryIcon, styles.summaryIconBlue]}><Zap size={20} color="#1675D1" fill="#1675D1" /></View>
              <View style={styles.summaryCopy}><Text style={styles.summaryLabel}>Total bills</Text><Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{money(total)}</Text></View>
            </View>
            <View style={[styles.summaryCard, styles.summaryCardRose]}>
              <View style={[styles.summaryIcon, styles.summaryIconRose]}><Clock3 size={20} color="#DF4E61" /></View>
              <View style={styles.summaryCopy}><Text style={styles.summaryLabel}>Pending collection</Text><Text style={[styles.summaryValue, pending > 0 && styles.pending]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{money(pending)}</Text></View>
            </View>
            <View style={[styles.summaryCard, styles.summaryCardGreen]}>
              <View style={[styles.summaryIcon, styles.summaryIconGreen]}><CheckCircle size={20} color="#16834D" /></View>
              <View style={styles.summaryCopy}><Text style={styles.summaryLabel}>Collected amount</Text><Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{money(collected)}</Text></View>
            </View>
            <View style={[styles.summaryCard, styles.summaryCardPurple]}>
              <View style={[styles.summaryIcon, styles.summaryIconPurple]}><Building2 size={20} color="#7152D7" /></View>
              <View style={styles.summaryCopy}><Text style={styles.summaryLabel}>Entries</Text><Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{visibleBills.length}</Text></View>
            </View>
          </ScrollView>

          <View style={styles.propertyTabs}>
            {propertyFilters.map((item) => (
              <Pressable key={item.value} onPress={() => { setPropertyFilter(item.value); setCategoryFilter("all"); setWingFilter("all"); setFloorFilter("all"); }} style={[styles.propertyTab, propertyFilter === item.value && styles.propertyTabActive]}>
                <Text style={[styles.propertyTabText, propertyFilter === item.value && styles.propertyTabTextActive]}>{item.value === "all" ? "All" : item.value === "bed" ? "Hostel" : item.value === "room" ? "Residential" : "Commercial"}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.searchBox}>
            <Search size={19} color={stylesVars.muted} />
            <TextInput value={searchText} onChangeText={setSearchText} placeholder="Search wing, building, room or unit" placeholderTextColor={stylesVars.muted} style={styles.searchInput} />
          </View>

          <View style={styles.filterHeading}>
            <Pressable onPress={() => setShowFilters((value) => !value)} style={styles.filterHeadingToggle} accessibilityRole="button" accessibilityState={{ expanded: showFilters }}>
              <View style={styles.filterHeadingIcon}><Search size={17} color="#3977EF" /></View>
              <View style={styles.filterHeadingCopy}><Text style={styles.filterHeadingTitle}>Filters</Text><Text style={styles.filterHeadingSubtitle}>Building, wing, floor and status</Text></View>
              {activeFilterCount ? <Text style={styles.filterCount}>{activeFilterCount}</Text> : null}
              <ChevronDown size={18} color="#3977EF" style={showFilters ? { transform: [{ rotate: "180deg" }] } : null} />
            </Pressable>
          </View>
          {showFilters ? <View style={styles.filterBody}>
          <View style={styles.selectorRow}>
          <View style={[styles.propertyFilterWrap, styles.selectorFlex, showPropertyFilter && styles.selectorOpen]}>
            <Pressable onPress={() => { setShowPropertyFilter((value) => !value); setShowCategoryFilter(false); setShowWingFilter(false); setShowFloorFilter(false); setShowStatusFilter(false); }} style={styles.propertySelect}>
              <Building2 size={12} color={stylesVars.muted} />
              <Text style={styles.propertySelectValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{compactPropertyFilterLabel(propertyFilter)}</Text>
              <ChevronDown size={12} color={stylesVars.muted} />
            </Pressable>
            {showPropertyFilter ? (
              <View style={styles.propertyOptions}>
                {propertyFilters.map((item) => (
                  <Pressable key={item.value} onPress={() => { setPropertyFilter(item.value); setCategoryFilter("all"); setWingFilter("all"); setFloorFilter("all"); setShowPropertyFilter(false); }} style={[styles.propertyOption, propertyFilter === item.value && styles.propertyOptionActive]}>
                    <Text style={[styles.propertyOptionText, propertyFilter === item.value && styles.propertyOptionTextActive]}>{item.value === "all" ? item.label : stackedPropertyLabel(item.label)}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>

          <View style={[styles.propertyFilterWrap, styles.selectorWide, showCategoryFilter && styles.selectorOpen]}>
            <Pressable onPress={() => { setShowCategoryFilter((value) => !value); setShowPropertyFilter(false); setShowWingFilter(false); setShowFloorFilter(false); setShowStatusFilter(false); }} style={styles.propertySelect}>
              <Building2 size={12} color={stylesVars.muted} />
              <Text style={styles.propertySelectValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{categoryOptions.find((item) => item.value === categoryFilter)?.label || "All buildings"}</Text>
              <ChevronDown size={12} color={stylesVars.muted} />
            </Pressable>
            {showCategoryFilter ? (
              <View style={styles.propertyOptions}>
                {categoryOptions.map((item) => (
                  <Pressable key={item.value} onPress={() => { setCategoryFilter(item.value); setWingFilter("all"); setFloorFilter("all"); setShowCategoryFilter(false); }} style={[styles.propertyOption, categoryFilter === item.value && styles.propertyOptionActive]}>
                    <Text style={[styles.propertyOptionText, categoryFilter === item.value && styles.propertyOptionTextActive]}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>

          <View style={[styles.propertyFilterWrap, styles.selectorFlex, showWingFilter && styles.selectorOpen]}>
            <Pressable onPress={() => { setShowWingFilter((value) => !value); setShowPropertyFilter(false); setShowCategoryFilter(false); setShowFloorFilter(false); setShowStatusFilter(false); }} style={styles.propertySelect}>
              <Users size={12} color={stylesVars.muted} />
              <Text style={styles.propertySelectValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{wingOptions.find((item) => item.value === wingFilter)?.label || "All wings"}</Text>
              <ChevronDown size={12} color={stylesVars.muted} />
            </Pressable>
            {showWingFilter ? (
              <View style={styles.propertyOptions}>
                {wingOptions.map((item) => (
                  <Pressable key={item.value} onPress={() => { setWingFilter(item.value); setFloorFilter("all"); setShowWingFilter(false); }} style={[styles.propertyOption, wingFilter === item.value && styles.propertyOptionActive]}>
                    <Text style={[styles.propertyOptionText, wingFilter === item.value && styles.propertyOptionTextActive]}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
          </View>

          <View style={styles.selectorRow}>
            <View style={[styles.propertyFilterWrap, styles.selectorFlex, showFloorFilter && styles.selectorOpen]}>
              <Pressable onPress={() => { setShowFloorFilter((value) => !value); setShowPropertyFilter(false); setShowCategoryFilter(false); setShowWingFilter(false); setShowStatusFilter(false); }} style={styles.propertySelect}>
                <Building2 size={12} color={stylesVars.muted} /><Text style={styles.propertySelectValue} numberOfLines={1}>{floorOptions.find((item) => item.value === floorFilter)?.label || "All floors"}</Text><ChevronDown size={12} color={stylesVars.muted} />
              </Pressable>
              {showFloorFilter ? <View style={styles.propertyOptions}>{floorOptions.map((item) => <Pressable key={item.value} onPress={() => { setFloorFilter(item.value); setShowFloorFilter(false); }} style={[styles.propertyOption, floorFilter === item.value && styles.propertyOptionActive]}><Text style={[styles.propertyOptionText, floorFilter === item.value && styles.propertyOptionTextActive]}>{item.label}</Text>{floorFilter === item.value ? <Check size={15} color={colors.primary} /> : null}</Pressable>)}</View> : null}
            </View>
            <View style={[styles.propertyFilterWrap, styles.selectorFlex, showStatusFilter && styles.selectorOpen]}>
              <Pressable onPress={() => { setShowStatusFilter((value) => !value); setShowPropertyFilter(false); setShowCategoryFilter(false); setShowWingFilter(false); setShowFloorFilter(false); }} style={styles.propertySelect}>
                <CheckCircle size={12} color={stylesVars.muted} /><Text style={styles.propertySelectValue} numberOfLines={1}>{statusFilter === "all" ? "All statuses" : statusFilter === "partial" ? "Partially paid" : statusFilter[0].toUpperCase() + statusFilter.slice(1)}</Text><ChevronDown size={12} color={stylesVars.muted} />
              </Pressable>
              {showStatusFilter ? <View style={styles.propertyOptions}>{[{ label: "All statuses", value: "all" }, { label: "Pending", value: "pending" }, { label: "Partially paid", value: "partial" }, { label: "Paid", value: "paid" }].map((item) => <Pressable key={item.value} onPress={() => { setStatusFilter(item.value); setShowStatusFilter(false); }} style={[styles.propertyOption, statusFilter === item.value && styles.propertyOptionActive]}><Text style={[styles.propertyOptionText, statusFilter === item.value && styles.propertyOptionTextActive]}>{item.label}</Text>{statusFilter === item.value ? <Check size={15} color={colors.primary} /> : null}</Pressable>)}</View> : null}
            </View>
          </View>
          <Pressable onPress={resetFilters} style={styles.resetFiltersButton}><Text style={styles.resetFiltersText}>Reset filters</Text></Pressable>
          </View> : null}

          {loading ? <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!loading && !error && settings ? <View style={styles.settingOverview}>
            <View style={styles.settingHeading}>
              <View style={styles.settingHeadingIcon}><Settings size={18} color="#3977EF" /></View>
              <View style={styles.settingHeadingCopy}>
                <Text style={styles.settingHeadingTitle}>Current billing settings</Text>
                <Text style={styles.settingHeadingSubtitle}>One rule applies to all units of each type</Text>
              </View>
            </View>
            {visibleSettings.map((item) => {
              const rule = settings[item.value];
              return <View key={item.value} style={styles.settingRow}>
                <Text style={styles.settingType}>{propertySectionLabel(item.value)}</Text>
                <Text style={[styles.settingMode, !rule?.enabled && styles.settingModeInactive]}>{rule?.enabled ? billModeLabel(rule.mode) : "Not configured"}</Text>
                <Text style={styles.settingDetail}>{billingSettingDetail(item.value, rule)}</Text>
              </View>;
            })}
          </View> : null}

          {!loading && !error && !visibleBills.length ? (
            <View style={styles.empty}>
              <Zap size={34} color={colors.subtle} />
              <Text style={styles.emptyTitle}>No bills found</Text>
            </View>
          ) : null}

          {sortedVisibleBills.length ? (
            <View style={[styles.section, styles.billSection]}>
              <View style={styles.sectionHeader}>
                <View style={styles.billSectionHeading}><ReceiptText size={20} color="#3977EF" /><Text style={styles.sectionTitle}>All light bills</Text></View>
                <Text style={styles.sectionCount}>Showing {(currentPage - 1) * pageSize + 1}-{Math.min(currentPage * pageSize, unitGroups.length)} of {unitGroups.length} units</Text>
              </View>
              <View style={styles.pagingRow}>
                <View style={styles.pageSizeWrap}>
                  <Text style={styles.pagingText}>Rows:</Text>
                  <Pressable onPress={() => setShowPageSize((value) => !value)} style={styles.pageSizeButton}><Text style={styles.pagingText}>{pageSize}</Text><ChevronDown size={14} color="#18345F" /></Pressable>
                  {showPageSize ? <View style={styles.pageSizeOptions}>{[10, 25, 50, 100].map((size) => <Pressable key={size} onPress={() => { setPageSize(size); setShowPageSize(false); }} style={styles.pageSizeOption}><Text style={styles.pagingText}>{size}</Text></Pressable>)}</View> : null}
                </View>
                <Pressable disabled={currentPage <= 1} onPress={() => setPage((value) => value - 1)} style={[styles.pagingArrow, currentPage <= 1 && styles.disabled]}><ChevronLeft size={18} color="#3977EF" /></Pressable>
                <Text style={styles.pagingText}>Page {currentPage} of {pageCount}</Text>
                <Pressable disabled={currentPage >= pageCount} onPress={() => setPage((value) => value + 1)} style={[styles.pagingArrow, currentPage >= pageCount && styles.disabled]}><ChevronRight size={18} color="#3977EF" /></Pressable>
              </View>
              <LightBillMonthLedger
                key={[propertyFilter, categoryFilter, wingFilter, floorFilter, statusFilter, searchText].join("-")}
                visibleBills={sortedVisibleBills}
                pageGroups={pageGroups}
                onPayments={openPayments}
                onEdit={(bill) => router.push({ pathname: "/light-bill-form", params: { id: bill._id } })}
                onHistory={(bill) => router.push({ pathname: "/audit-history", params: { entityType: "lightBill", entityId: bill._id, title: billTitle(bill), returnTo: "/system/light-bills" } })}
                onDelete={confirmDelete}
                onAdd={addLightBill}
                canAddForType={(type) => addablePropertyTypes.includes(propertyType(type))}
              />
            </View>
          ) : null}
        </ScrollView>
      </View>
      <Modal visible={Boolean(paymentBill)} transparent animationType="fade" onRequestClose={() => setPaymentBill(null)}>
        <View style={styles.paymentOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => !paymentSaving && setPaymentBill(null)} />
          <View style={styles.paymentModal}>
            <View style={styles.paymentHeader}>
              <View style={styles.paymentHeaderIcon}><ReceiptText size={20} color="#FFFFFF" /></View>
              <View style={styles.paymentHeaderCopy}><Text style={styles.paymentTitle}>Bill payments</Text><Text style={styles.paymentSubtitle} numberOfLines={1}>{paymentBill ? paymentBill.isUnitLinked === false ? "Common / owner bill" : billTitle(paymentBill) : ""}</Text></View>
              <Pressable onPress={() => { const bill = paymentBill; setPaymentBill(null); setTimeout(() => confirmDelete(bill), 350); }} style={styles.paymentClose} accessibilityLabel="Delete bill"><Trash2 size={19} color="#FFFFFF" /></Pressable>
              <Pressable onPress={() => setPaymentBill(null)} style={styles.paymentClose}><X size={20} color="#FFFFFF" /></Pressable>
            </View>
            {paymentBill ? <ScrollView contentContainerStyle={styles.paymentBody} keyboardShouldPersistTaps="handled">
              <View style={styles.paymentSummary}>
                <View style={[styles.paymentSummaryItem, styles.paymentSummaryMain]}><Text style={styles.paymentSummaryLabel}>MAIN AMOUNT</Text><Text style={styles.paymentSummaryValue}>{money(billAmount(paymentBill))}</Text></View>
                <View style={[styles.paymentSummaryItem, styles.paymentSummaryPaid]}><Text style={styles.paymentSummaryLabel}>PAID</Text><Text style={styles.paymentSummaryValue}>{money(paymentHistoryTotal)}</Text></View>
                <View style={[styles.paymentSummaryItem, styles.paymentSummaryPending]}><Text style={styles.paymentSummaryLabel}>PENDING</Text><Text style={styles.paymentSummaryValue}>{money(paymentBalance)}</Text></View>
              </View>
              <Text style={styles.paymentLabel}>Amount paid</Text>
              <TextInput value={paymentAmount} onChangeText={(value) => { setPaymentAmount(value.replace(/[^\d.]/g, "")); setPaymentError(""); }} keyboardType="decimal-pad" placeholder={paymentBalance > 0 ? "Enter amount" : "Bill fully paid"} style={styles.paymentInput} />
              <FormDateField label="Payment date" value={paymentDate} onChange={setPaymentDate} maximumDate={new Date()} labelStyle={styles.paymentLabel} buttonStyle={styles.paymentDateButton} textStyle={styles.paymentDateText} />
              {paymentError ? <Text style={styles.paymentError}>{paymentError}</Text> : null}
              <Pressable onPress={savePayment} disabled={paymentSaving || paymentBalance <= 0} style={[styles.paymentSave, (paymentSaving || paymentBalance <= 0) && styles.disabled]}>{paymentSaving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.paymentSaveText}>Add payment</Text>}</Pressable>
              <View style={styles.paymentHistoryHeader}><View style={styles.paymentHistoryHeading}><ReceiptText size={20} color="#17345E" /><Text style={styles.paymentSectionTitle}>All payments</Text></View></View>
              {paymentBill.paymentHistory.length ? paymentBill.paymentHistory.map((item, index) => <View key={`${item.date}-${index}`} style={styles.paymentHistoryRow}>
                <View style={styles.paymentHistoryIcon}><ReceiptText size={18} color="#3977EF" /></View>
                <View style={styles.paymentHistoryCopy}><Text style={styles.paymentHistoryAmount}>{money(item.amount)}</Text><Text style={styles.paymentHistoryDate}>{item.note === "Previously recorded" ? "Date not recorded" : formatDate(item.date)}</Text></View>
                <View style={styles.paymentHistoryActions}><Text style={styles.previousBadge}>{item.note === "Previously recorded" ? "Previously recorded" : "Recorded"}</Text><Pressable disabled={paymentSaving} onPress={() => Alert.alert("Remove payment?", "This amount will be restored to the bill balance.", [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => setPendingPaymentDelete({ bill: paymentBill, index }) }])} style={styles.paymentDelete}><Trash2 size={16} color="#D94841" /><Text style={styles.paymentDeleteText}>Delete</Text></Pressable></View>
              </View>) : <Text style={styles.paymentEmpty}>No payments recorded for this bill yet.</Text>}
            </ScrollView> : null}
          </View>
        </View>
      </Modal>
      <SecurityPinModal visible={Boolean(pendingPaymentDelete)} title="Remove payment record" message="Enter your security PIN to remove this payment. Its amount will return to the pending balance." loading={paymentSaving} onClose={() => setPendingPaymentDelete(null)} onConfirm={deletePaymentWithPin} />
    </View>
  );
}

const stylesVars = {
  background: "#F5F7FF",
  surface: "#FFFFFF",
  text: "#111B2A",
  muted: "#63738A",
  border: "#D9E1E7",
  primary: "#3977EF",
  primarySoft: "#EAF1FF",
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: stylesVars.background },
  content: { flex: 1, width: "100%", maxWidth: 760, alignSelf: "center", paddingHorizontal: 10 },
  header: { position: "relative", minHeight: 132, paddingHorizontal: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", gap: 10, overflow: "hidden", borderBottomLeftRadius: 20, borderBottomRightRadius: 20, backgroundColor: "#EAF1FF" },
  headerArt: { position: "absolute", width: "55%", height: 125, right: -13, bottom: -7, opacity: 0.88 },
  headerAvatar: { width: 56, height: 56, alignItems: "center", justifyContent: "center", borderRadius: 28, backgroundColor: "#D7E5FF" },
  headerAvatarText: { color: stylesVars.primary, fontSize: 17, fontWeight: "900" },
  headerText: { flex: 1, minWidth: 0, paddingRight: 75 },
  eyebrow: { color: "#3977EF", fontSize: 10, fontWeight: "900", letterSpacing: 0.7 },
  title: { marginTop: 3, color: "#132447", fontSize: 24, lineHeight: 28, fontWeight: "900" },
  subtitle: { marginTop: 5, color: "#536783", fontSize: 11, fontWeight: "600" },
  iconButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.55)", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.12)" },
  headerAddButton: { height: 40, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 10, backgroundColor: "#FFFFFF"},
  headerAddButtonText: { color: "#3977EF", fontSize: 11, fontWeight: "900" },
  fab: { position: "absolute", right: 18, bottom: 18, minWidth: 112, height: 44, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 22, backgroundColor: stylesVars.primary, shadowColor: stylesVars.text, shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  fabText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  scrollContent: { gap: 10 },
  summaryRow: { paddingVertical: 5, paddingRight: 8, gap: 8 },
  summaryCard: { width: 140, minHeight: 76, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 16, shadowColor: "#365BA4", shadowOpacity: 0.06, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 1 },
  summaryCardBlue: { borderColor: "#D5E3FF", backgroundColor: "#DDEAFF" },
  summaryCardRose: { borderColor: "#FFDCE1", backgroundColor: "#FFE8EC" },
  summaryCardGreen: { borderColor: "#CEEFDC", backgroundColor: "#E8F9EE" },
  summaryCardPurple: { borderColor: "#E4D9FF", backgroundColor: "#F0E9FF" },
  summaryIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 20 },
  summaryIconBlue: { backgroundColor: "rgba(255,255,255,0.6)" },
  summaryIconRose: { backgroundColor: "rgba(255,255,255,0.65)" },
  summaryIconGreen: { backgroundColor: "rgba(255,255,255,0.65)" },
  summaryIconPurple: { backgroundColor: "rgba(255,255,255,0.65)" },
  summaryIconAmber: { backgroundColor: "#FFF2DC" },
  summaryCopy: { flex: 1, minWidth: 0 },
  summaryLabel: { color: "#415470", fontSize: 10, fontWeight: "800" },
  summaryValue: { marginTop: 4, color: "#15264A", fontSize: 19, fontWeight: "900" },
  pending: { color: "#BF354B" },
  filterPanel: { borderWidth: 1, borderColor: "#DFE7F7", borderRadius: 13, backgroundColor: "#FFFFFF", overflow: "hidden" },
  filterTabs: { height: 40, flexDirection: "row" },
  filterTab: { flex: 1, alignItems: "center", justifyContent: "center", borderRightWidth: 1, borderRightColor: stylesVars.border },
  filterTabActive: { margin: 2, borderRadius: 9, borderRightWidth: 0, backgroundColor: stylesVars.primary },
  filterTabText: { color: stylesVars.muted, fontSize: 12, fontWeight: "700" },
  filterTabTextActive: { color: "#FFFFFF", fontWeight: "900" },
  dateRow: { padding: 10, flexDirection: "row", gap: 10, backgroundColor: "#FFFFFF" },
  dateField: { flex: 1, minWidth: 0 },
  filterHeading: { marginTop: 2, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 14, backgroundColor: "#FFFFFF" },
  filterHeadingToggle: { minHeight: 62, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 9 },
  filterHeadingIcon: { width: 35, height: 35, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#EAF1FF" },
  filterHeadingCopy: { flex: 1, minWidth: 0 },
  filterCount: { minWidth: 22, height: 22, overflow: "hidden", borderRadius: 11, backgroundColor: "#3977EF", color: "#FFFFFF", fontSize: 11, fontWeight: "900", textAlign: "center", textAlignVertical: "center" },
  filterBody: { padding: 10, gap: 8, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 14, backgroundColor: "#FFFFFF" },
  filterHeadingTitle: { color: stylesVars.text, fontSize: 15, fontWeight: "900" },
  filterHeadingSubtitle: { marginTop: 2, color: stylesVars.muted, fontSize: 10, fontWeight: "600" },
  resetFiltersButton: { minHeight: 38, paddingHorizontal: 11, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D8FA", borderRadius: 9, backgroundColor: "#F4F7FF" },
  resetFiltersText: { color: "#3977EF", fontSize: 11, fontWeight: "800" },
  selectorRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 8 },
  propertyTabs: { flexDirection: "row", marginTop: 2, padding: 3, borderWidth: 1, borderColor: "#DBE3F1", borderRadius: 11, backgroundColor: "#FFFFFF", gap: 3 },
  propertyTab: { flex: 1, minHeight: 39, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderRadius: 8 },
  propertyTabActive: { backgroundColor: "#EAF1FF", borderWidth: 1, borderColor: "#3977EF" },
  propertyTabText: { color: stylesVars.muted, fontSize: 12, fontWeight: "800", textAlign: "center" },
  propertyTabTextActive: { color: "#245BB9" },
  searchBox: { minHeight: 48, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 14, backgroundColor: colors.surface },
  searchInput: { flex: 1, color: stylesVars.text, fontSize: 14 },
  selectorFlex: { flexGrow: 1, flexBasis: "47%", minWidth: 132 },
  selectorWide: { flexGrow: 1.2, flexBasis: "47%", minWidth: 150 },
  selectorOpen: { borderRadius: 10, backgroundColor: "#F4F7FF" },
  propertyFilterWrap: { minWidth: 0 },
  propertySelect: { minHeight: 42, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: "#D5DFF1", borderRadius: 10, backgroundColor: stylesVars.surface },
  propertySelectValue: { flex: 1, color: stylesVars.text, fontSize: 14, fontWeight: "800" },
  propertyOptions: { marginTop: 4, overflow: "hidden", borderWidth: 1, borderColor: "#D5DFF1", borderRadius: 10, backgroundColor: "#FFFFFF" },
  propertyOption: { minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: "#EEF1F3" },
  propertyOptionActive: { backgroundColor: stylesVars.primarySoft },
  propertyOptionText: { color: "#657184", fontSize: 13, fontWeight: "700" },
  propertyOptionTextActive: { color: stylesVars.primary, fontWeight: "900" },
  selectorFilterButton: { width: 52, height: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: stylesVars.border, borderRadius: 8, backgroundColor: stylesVars.surface },
  filterBadge: { position: "absolute", top: -6, right: -5, minWidth: 22, height: 22, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#F05252" },
  filterBadgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  activeFilterNote: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8, backgroundColor: stylesVars.primarySoft },
  activeFilterText: { color: stylesVars.muted, fontSize: 11, fontWeight: "700" },
  loading: { minHeight: 240, alignItems: "center", justifyContent: "center" },
  settingOverview: { padding: 12, gap: 9, borderWidth: 1, borderColor: "#DCE5FF", borderRadius: 16, backgroundColor: "#FFFFFF", shadowColor: "#365BA4", shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  settingHeading: { flexDirection: "row", alignItems: "center", gap: 9, paddingBottom: 3 },
  settingHeadingIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: "#EAF1FF", alignItems: "center", justifyContent: "center" },
  settingHeadingCopy: { flex: 1, minWidth: 0 },
  settingHeadingTitle: { color: "#15264A", fontSize: 15, fontWeight: "900" },
  settingHeadingSubtitle: { marginTop: 2, color: "#60718A", fontSize: 10 },
  settingRow: { padding: 10, borderWidth: 1, borderColor: "#E1E9F8", borderRadius: 11, backgroundColor: "#F8FAFF" },
  settingType: { color: "#526B96", fontSize: 10, fontWeight: "900" },
  settingMode: { marginTop: 4, color: "#15264A", fontSize: 14, fontWeight: "900" },
  settingModeInactive: { color: "#77859B" },
  settingDetail: { marginTop: 4, color: "#60718A", fontSize: 11, lineHeight: 16 },
  section: { gap: 8 },
  billSection: { padding: 10, overflow: "visible", borderWidth: 1, borderColor: "#DCE5FF", borderRadius: 18, backgroundColor: "#FFFFFF", shadowColor: "#365BA4", shadowOpacity: 0.08, shadowRadius: 15, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  sectionHeader: { minHeight: 45, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#EDF1FB" },
  billSectionHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: { color: "#15264A", fontSize: 16, fontWeight: "900" },
  sectionCount: { paddingHorizontal: 9, paddingVertical: 5, overflow: "hidden", borderRadius: 12, backgroundColor: "#E8F0FF", color: "#3479F6", fontSize: 10, fontWeight: "800" },
  unitGroup: { gap: 9 },
  autoChargeCard: { minHeight: 72, flexDirection: "row", alignItems: "center", paddingRight: 9, borderWidth: 1, borderColor: stylesVars.border, borderRadius: 8, backgroundColor: stylesVars.surface },
  autoChargeIcon: { width: 42, height: 42, marginLeft: 10, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: stylesVars.primarySoft },
  row: { minHeight: 132, position: "relative", flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#E1E6EA", borderRadius: 18, backgroundColor: "#FFFFFF", overflow: "visible" },
  rowMain: { flex: 1, minWidth: 0, padding: 10 },
  rowTitle: { color: stylesVars.text, fontSize: 14, fontWeight: "900" },
  rowMeta: { marginTop: 3, color: stylesVars.muted, fontSize: 12, fontWeight: "600" },
  payerMeta: { marginTop: 6, fontSize: 10, fontWeight: "900" },
  collectionMeta: { marginTop: 4, fontSize: 10, fontWeight: "800" },
  collectionDue: { color: "#E34F46" },
  collectionComplete: { color: "#315F82" },
  recoverMeta: { color: "#315F82" },
  ownerMeta: { color: "#2878C8" },
  amountBox: { width: 86, alignItems: "flex-end", paddingVertical: 10, paddingRight: 11 },
  amount: { color: stylesVars.text, fontSize: 16, fontWeight: "900" },
  status: { marginTop: 7, paddingHorizontal: 9, paddingVertical: 5, overflow: "hidden", borderRadius: 999, backgroundColor: "#FFE4E7" },
  statusText: { color: "#C93649", fontSize: 10, fontWeight: "900" },
  statusPaid: { backgroundColor: "#D8F5E5" },
  statusTextPaid: { color: "#16834D" },
  statusPartial: { backgroundColor: "#FFF0CA" },
  statusTextPartial: { color: "#946000" },
  autoStatus: { overflow: "hidden", paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: "#E7F8EF", color: "#16834D", fontSize: 10, fontWeight: "900", textTransform: "capitalize" },
  billCard: { position: "relative", borderWidth: 1, borderLeftWidth: 5, borderColor: "#DCE5FF", borderRadius: 16, backgroundColor: stylesVars.surface, overflow: "visible", shadowColor: "#2D447D", shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  billCardPaid: { borderLeftColor: "#16A34A" },
  billCardPartial: { borderLeftColor: "#F59E0B" },
  billCardPending: { borderLeftColor: "#DC2626" },
  billTopRow: { minHeight: 78, padding: 12, paddingRight: 40, flexDirection: "row", alignItems: "center", gap: 9, borderBottomWidth: 1, borderBottomColor: "#EDF0F8", borderTopLeftRadius: 12, borderTopRightRadius: 12, backgroundColor: "#FAF9FF" },
  billIcon: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#EEEAFE" },
  billNumber: { color: "#747D94", fontSize: 11, fontWeight: "700" },
  billTitle: { color: "#10182D", fontSize: 15, lineHeight: 18, fontWeight: "900" },
  billMonth: { paddingHorizontal: 9, paddingVertical: 7, overflow: "hidden", borderRadius: 16, backgroundColor: "#EEE9FF", color: "#3913A8", fontSize: 11, fontWeight: "900" },
  billIconGreen: { backgroundColor: "#EDF4F9" },
  billIconAmber: { backgroundColor: "#FFF1DB" },
  billDetails: { flex: 1, minWidth: 0 },
  billDivider: { height: 1, marginHorizontal: 12, backgroundColor: "#E6EBEF" },
  billBottomRow: { minHeight: 48, paddingHorizontal: 10, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 9 },
  collectionBox: { flex: 1, minWidth: 0, alignItems: "flex-end" },
  moreButton: { position: "absolute", top: 8, right: 4, width: 30, height: 32, alignItems: "center", justifyContent: "center", zIndex: 11 },
  actionMenu: { position: "absolute", top: 38, right: 8, zIndex: 12, width: 116, overflow: "hidden", borderWidth: 1, borderColor: stylesVars.border, borderRadius: 10, backgroundColor: stylesVars.surface, elevation: 10 },
  actionButton: { minHeight: 40, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: "#EEF1F3" },
  actionText: { color: stylesVars.text, fontSize: 11, fontWeight: "700" },
  actionDanger: { color: "#D94841" },
  pagingRow: { minHeight: 49, marginBottom: 5, paddingHorizontal: 3, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 5, backgroundColor: "#FFFFFF" },
  pageSizeWrap: { position: "relative", flexDirection: "row", alignItems: "center", gap: 5, zIndex: 20 },
  pagingText: { color: "#415475", fontSize: 11, fontWeight: "800" },
  pageSizeButton: { minWidth: 54, minHeight: 34, paddingHorizontal: 7, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, borderWidth: 1, borderColor: "#CAD6E9", borderRadius: 8 },
  pageSizeOptions: { position: "absolute", top: 37, left: 37, width: 56, borderWidth: 1, borderColor: "#CAD6E9", borderRadius: 8, backgroundColor: "#FFFFFF", elevation: 8 },
  pageSizeOption: { minHeight: 35, alignItems: "center", justifyContent: "center" },
  pagingArrow: { width: 32, height: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D8E2F0", borderRadius: 8 },
  billInfoRow: { minHeight: 62, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#EDF0F8" },
  billInfoCell: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  billInfoLabel: { color: "#758197", fontSize: 10, fontWeight: "800" },
  billInfoValue: { marginTop: 4, color: "#20304F", fontSize: 12, fontWeight: "800", textAlign: "center" },
  billPaymentRow: { minHeight: 75, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: "#EDF0F8" },
  billStatusPill: { minWidth: 98, minHeight: 37, paddingHorizontal: 8, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  billStatusPaid: { backgroundColor: "#1B945B" },
  billStatusPartial: { backgroundColor: "#FFBB1B" },
  billStatusPending: { backgroundColor: "#FFBF16" },
  billStatusText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  billStatusPendingText: { color: "#1B2538" },
  billMoney: { minWidth: 0, alignItems: "center" },
  billPaidTotal: { color: "#1C2941", fontSize: 14, fontWeight: "900" },
  billTotalDue: { marginTop: 4, color: "#1678CA", fontSize: 12, fontWeight: "900" },
  billDue: { color: "#CA3E4B" },
  billActions: { minHeight: 58, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 10 },
  billActionButton: { minHeight: 37, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 9, shadowColor: "#2D447D", shadowOpacity: 0.12, shadowRadius: 7, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  billEditButton: { backgroundColor: "#3977EF" },
  billPaymentsButton: { backgroundColor: "#FFAE00" },
  billActionText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  pageActions: { flexDirection: "row", gap: 9 },
  pageAction: { flex: 1, minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: 1, borderColor: "#C8D9FA", borderRadius: 11, backgroundColor: "#FFFFFF" },
  pageAddAction: { borderColor: "#3977EF", backgroundColor: "#3977EF" },
  pageActionText: { color: "#2768E8", fontSize: 13, fontWeight: "800" },
  pageAddActionText: { color: "#FFFFFF" },
  empty: { minHeight: 240, alignItems: "center", justifyContent: "center", padding: 24 },
  emptyTitle: { marginTop: 10, color: stylesVars.text, fontSize: 17, fontWeight: "800" },
  emptyText: { marginTop: 5, color: stylesVars.muted, textAlign: "center" },
  error: { paddingVertical: 18, color: "#D94841", textAlign: "center" },
  paymentOverlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 10, backgroundColor: "rgba(12, 29, 66, 0.58)" },
  paymentModal: { width: "100%", maxWidth: 540, maxHeight: "88%", overflow: "hidden", borderWidth: 1, borderColor: "#D6E2FB", borderRadius: 19, backgroundColor: "#FFFFFF", shadowColor: "#092052", shadowOpacity: 0.28, shadowRadius: 27, shadowOffset: { width: 0, height: 14 }, elevation: 15 },
  paymentHeader: { minHeight: 82, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#3977EF" },
  paymentHeaderIcon: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.36)", borderRadius: 12, backgroundColor: "rgba(255,255,255,0.17)" },
  paymentHeaderCopy: { flex: 1, minWidth: 0 },
  paymentTitle: { color: "#FFFFFF", fontSize: 19, fontWeight: "900" },
  paymentSubtitle: { marginTop: 3, color: "rgba(255,255,255,0.87)", fontSize: 12, fontWeight: "600" },
  paymentClose: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.65)", borderRadius: 10, backgroundColor: "rgba(255,255,255,0.1)" },
  paymentBody: { padding: 14, paddingBottom: 22, gap: 11 },
  paymentSummary: { flexDirection: "row", gap: 6 },
  paymentSummaryItem: { flex: 1, minWidth: 0, minHeight: 76, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 13 },
  paymentSummaryMain: { borderColor: "#DCE5F7", backgroundColor: "#F3F7FF" },
  paymentSummaryPaid: { borderColor: "#C9F1D8", backgroundColor: "#E8F8EE" },
  paymentSummaryPending: { borderColor: "#FFDFC4", backgroundColor: "#FFF3E8" },
  paymentSummaryLabel: { color: "#5C6C86", fontSize: 9, fontWeight: "800", textAlign: "center" },
  paymentSummaryValue: { marginTop: 5, color: "#172C54", fontSize: 14, fontWeight: "900", textAlign: "center" },
  paymentGreen: { color: "#16834D" },
  paymentRed: { color: "#D94841" },
  paymentSectionTitle: { color: stylesVars.text, fontSize: 15, fontWeight: "900" },
  paymentLabel: { marginTop: 8, marginBottom: 2, color: "#182B50", fontSize: 13, fontWeight: "800" },
  paymentInput: { height: 48, paddingHorizontal: 12, borderWidth: 1, borderColor: "#CBD8EF", borderRadius: 11, backgroundColor: "#FFFFFF", color: "#162C54", fontSize: 16, fontWeight: "700" },
  paymentDateButton: { height: 48, borderColor: "#CBD8EF", borderRadius: 11 },
  paymentDateText: { color: "#162C54", fontSize: 16, fontWeight: "700" },
  paymentError: { color: "#C7463D", fontSize: 12, fontWeight: "700" },
  paymentSave: { minHeight: 45, marginTop: 5, paddingHorizontal: 18, alignSelf: "flex-end", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 11, backgroundColor: "#3977EF", shadowColor: "#1C5BDE", shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  paymentSaveText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
  paymentHistoryHeader: { marginTop: 8, paddingTop: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#DCE5F0" },
  paymentHistoryHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  paymentHistoryCount: { color: stylesVars.muted, fontSize: 11, fontWeight: "700" },
  paymentHistoryRow: { minHeight: 70, padding: 10, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#E0E7F4", borderRadius: 11, backgroundColor: "#F8FAFF" },
  paymentHistoryIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#E7EFFF" },
  paymentHistoryCopy: { flex: 1 },
  paymentHistoryAmount: { color: "#172C54", fontSize: 15, fontWeight: "900" },
  paymentHistoryDate: { marginTop: 2, color: "#607493", fontSize: 11, fontWeight: "600" },
  paymentHistoryActions: { alignItems: "flex-end", gap: 5 },
  previousBadge: { paddingHorizontal: 6, paddingVertical: 3, overflow: "hidden", borderRadius: 10, backgroundColor: "#EDF1F8", color: "#60718A", fontSize: 9, fontWeight: "800" },
  paymentDelete: { minHeight: 30, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 8, backgroundColor: "#FFF0F1" },
  paymentDeleteText: { color: "#D94841", fontSize: 10, fontWeight: "800" },
  paymentEmpty: { padding: 14, color: stylesVars.muted, textAlign: "center", borderWidth: 1, borderColor: "#E0E7F4", borderRadius: 11, backgroundColor: "#FFFFFF" },
  disabled: { opacity: 0.65 },
});
