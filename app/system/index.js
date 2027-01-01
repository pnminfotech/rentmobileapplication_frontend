import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import {
  AlertTriangle, ArrowLeftRight, BarChart3, Bell, BellRing, Building2, CalendarDays, ChevronRight,
  CalendarRange, ChevronLeft, CirclePlus, CreditCard, DatabaseBackup, DoorOpen, FileText,
  Layers3, Lightbulb, LogOut, Mail, MessageCircle, ReceiptText, Share2,
  UserCircle, Users, Utensils, Wrench, WalletCards, X,
} from "lucide-react-native";
import Svg, { Circle } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import { getSystemDashboard } from "../../src/api/saasApi";
import { getExpenses } from "../../src/api/expenseApi";
import { getCanteenSettings } from "../../src/api/canteenApi";
import { getLightBills } from "../../src/api/lightBillApi";
import { getRooms } from "../../src/api/roomApi";
import { getRentSummary, getTenants } from "../../src/api/tenantApi";
import { getAdminActionNotificationCount } from "../../src/api/notificationApi";
import { clearAuthSession } from "../../src/storage/authStorage";
import { colors } from "../../src/theme/colors";
import { normalizePropertyType, propertyTypeFromTenant } from "../../src/utils/unitLabels";
import { allowedUnitTypes, isTypeAllowed } from "../../src/utils/subscriptionAccess";
import { hasCanteenFeature, needsCanteenAttendance } from "../../src/utils/featureAccess";
import { useResponsive } from "../../src/utils/responsive";
import AssistantChat from "../../src/components/AssistantChat";

const UI = {
  screen: "#F1F5FD", card: "#FFFFFF", primary: "#1768CE",
  primaryDark: "#092B69", text: "#102B5C", muted: "#627491",
  border: "#DCE5F2", mint: "#E5F0FF", red: "#FFE8E6",
  danger: "#EF574F", warning: "#DC9800",
};

function unwrapList(data, keys = []) {
  if (Array.isArray(data)) return data;
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  return [];
}

const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;

const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;

function monthKey(date) {
  return `${date.toLocaleString("en-US", { month: "short" })}-${String(date.getFullYear()).slice(-2)}`;
}

function monthRange(date) {
  return {
    start: new Date(date.getFullYear(), date.getMonth(), 1),
    end: new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999),
  };
}

function shiftMonth(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function tenantIncludedInMonth(tenant, month) {
  const { start, end } = monthRange(month);
  const joined = tenant?.joiningDate ? new Date(tenant.joiningDate) : null;
  const left = tenant?.leaveDate ? new Date(tenant.leaveDate) : null;
  return (!joined || Number.isNaN(joined.getTime()) || joined <= end)
    && (!left || Number.isNaN(left.getTime()) || left >= start);
}

function billIsInMonth(bill, month, key) {
  if (bill?.billingMonth) return bill.billingMonth === key;
  const { start, end } = monthRange(month);
  return inRange(bill?.date, start, end);
}

function unitSlots(unit) {
  const type = normalizePropertyType(unit?.propertyType);
  if (type !== "bed") return 1;
  return Array.isArray(unit?.beds) ? unit.beds.length : Number(unit?.bedCount || 0);
}

function inRange(value, start, end) {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date >= start && date <= end;
}

function initials(name) {
  return String(name || "T").trim().split(/\s+/).slice(0, 2)
    .map((word) => word[0]).join("").toUpperCase();
}

function tenantName(row) {
  return row?.name || row?.tenantName || row?.tenant?.name || "Tenant";
}

function unitMeta(row) {
  const room = row?.tenant?.roomNo || row?.roomNo;
  const bed = row?.tenant?.bedNo || row?.bedNo;
  const type = row?.tenant?.propertyType || row?.propertyType;
  if (type === "shop") return room ? `Shop ${room}` : "Commercial shop";
  if (room && bed) return `Room ${room} · Bed ${bed}`;
  return room ? `Room ${room}` : row?.month || "Rent payment";
}

function FilterTabs({ active, onChange, access }) {
  const tabs = [
    { key: "all", label: "All" }, { key: "bed", label: "Hostel" },
    { key: "room", label: "Rooms" }, { key: "shop", label: "Shops" },
  ].filter((tab) => tab.key === "all" || isTypeAllowed(tab.key, access));
  return (
    <View style={styles.filters}>
      {tabs.map((tab) => (
        <Pressable
          key={tab.key} onPress={() => onChange(tab.key)}
          style={[styles.filterButton, active === tab.key && styles.filterButtonActive]}
        >
          <Text style={[styles.filterText, active === tab.key && styles.filterTextActive]}>
            {tab.label}
          </Text>
          {active === tab.key ? <View style={styles.filterIndicator} /> : null}
        </Pressable>
      ))}
    </View>
  );
}

function DashboardTile({ Icon, label, value, tone, onPress, compact = false }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.dashboardTile, styles[`tile_${tone}`], compact && styles.dashboardTileCompact, pressed && styles.pressed]}>
      <View style={[styles.dashboardTileIcon, styles[`tileIcon_${tone}`]]}><Icon size={21} color={styles[`tileColor_${tone}`].color} strokeWidth={2.2} /></View>
      <View style={styles.dashboardTileCopy}>
        <Text style={styles.dashboardTileLabel} numberOfLines={2}>{label}</Text>
        <Text style={styles.dashboardTileValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      </View>
    </Pressable>
  );
}

function StatusRingCard({ title, Icon, total, firstLabel, firstValue, secondLabel, secondValue, percent, color, secondColor = "#155DC6" }) {
  const safe = Math.max(0, Math.min(100, Number(percent || 0)));
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  return (
    <View style={styles.statusRingCard}>
      <View style={styles.statusRingHeading}><Icon size={15} color={UI.primary} /><Text style={styles.statusRingTitle} numberOfLines={1}>{title}</Text></View>
      <View style={styles.statusRingBody}>
        <View style={styles.smallRingWrap}>
          <Svg width={62} height={62} viewBox="0 0 62 62">
            <Circle cx="31" cy="31" r={radius} stroke={secondColor} strokeWidth="7" fill="none" />
            <Circle cx="31" cy="31" r={radius} stroke={color} strokeWidth="7" fill="none" strokeLinecap="round" strokeDasharray={`${circumference * safe / 100} ${circumference}`} transform="rotate(-90 31 31)" />
          </Svg>
          <View style={styles.smallRingText}><Text style={styles.smallRingTotal} numberOfLines={1} adjustsFontSizeToFit>{total}</Text><Text style={styles.smallRingLabel}>Total</Text></View>
        </View>
        <View style={styles.statusRingLegend}>
          <Text style={styles.statusLegendRow}><Text style={{ color }}>● </Text>{firstLabel}: <Text style={styles.statusLegendValue}>{firstValue}</Text></Text>
          <Text style={styles.statusLegendRow}><Text style={{ color: secondColor }}>● </Text>{secondLabel}: <Text style={styles.statusLegendValue}>{secondValue}</Text></Text>
        </View>
      </View>
    </View>
  );
}

function PaymentStatusChart({ data }) {
  const gridLevels = [100, 75, 50, 25, 0];
  return (
    <View style={styles.chartCard}>
      <View style={styles.chartHeader}>
        <View style={styles.chartTitleWrap}><BarChart3 size={17} color={UI.primary} /><Text style={styles.chartTitle}>Overall Payment Status (%)</Text></View>
        <View style={styles.chartLegend}><Text style={styles.chartLegendItem}><Text style={styles.chartDotPaid}>● </Text>Paid</Text><Text style={styles.chartLegendItem}><Text style={styles.chartDotPending}>● </Text>Pending</Text></View>
      </View>
      <View style={styles.chartBody}>
        <View style={styles.chartYAxis}>{gridLevels.map((level) => <Text key={level} style={styles.chartYLabel}>{level}%</Text>)}</View>
        <View style={styles.chartPlot}>
          {gridLevels.map((level) => <View key={level} style={[styles.chartGridLine, { top: `${100 - level}%` }]} />)}
          <View style={styles.chartGroups}>
            {data.map((item) => {
              const total = item.paid + item.pending;
              const paidPct = total ? (item.paid / total) * 100 : 0;
              const pendingPct = total ? (item.pending / total) * 100 : 0;
              return <View style={styles.chartGroup} key={item.label}>
                <View style={styles.chartBarPair}><View style={[styles.chartBar, styles.chartBarPaid, { height: `${Math.max(paidPct, item.paid > 0 ? 4 : 0)}%` }]} /><View style={[styles.chartBar, styles.chartBarPending, { height: `${Math.max(pendingPct, item.pending > 0 ? 4 : 0)}%` }]} /></View>
                <Text style={styles.chartGroupLabel} numberOfLines={1}>{item.label}</Text>
              </View>;
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

function FeatureTile({ Icon, label, onPress }) {
  return <Pressable onPress={onPress} style={({ pressed }) => [styles.featureTile, pressed && styles.pressed]}><Icon size={19} color="#2672D8" strokeWidth={2} /><Text style={styles.featureLabel} numberOfLines={2}>{label}</Text></Pressable>;
}

function AttentionRow({ Icon, label, onPress, color = "#EA8A12" }) {
  return <Pressable onPress={onPress} style={({ pressed }) => [styles.attentionRow, pressed && styles.pressed]}><Icon size={17} color={color} /><Text style={styles.attentionLabel} numberOfLines={1}>{label}</Text><ChevronRight size={17} color={UI.muted} /></Pressable>;
}

function QuickAction({ Icon, title, subtitle, primary, tint = UI.mint, iconColor = UI.primary, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.quickCard, primary && styles.quickCardPrimary, pressed && styles.pressed]}
    >
      <View style={[styles.quickIcon, { backgroundColor: tint }, primary && styles.quickIconPrimary]}>
        <Icon size={22} color={iconColor} />
      </View>
      <View style={styles.quickCopy}>
        <Text style={[styles.quickTitle, primary && styles.onPrimary]} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={[styles.quickSubtitle, primary && styles.onPrimaryMuted]} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
    </Pressable>
  );
}

function TodayRow({ Icon, bg, color, title, subtitle, onPress, last }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.todayRow, !last && styles.rowBorder, pressed && styles.pressed]}>
      <View style={[styles.todayIcon, { backgroundColor: bg }]}><Icon size={21} color={color} /></View>
      <View style={styles.todayCopy}>
        <Text style={styles.todayTitle}>{title}</Text>
        <Text style={styles.todaySubtitle}>{subtitle}</Text>
      </View>
      <ChevronRight size={21} color="#667085" />
    </Pressable>
  );
}

function TransactionRow({ row, onPress, last }) {
  const expected = Number(row?.expected || 0);
  const paid = Number(row?.paid || 0);
  const balance = Math.max(expected - paid, 0);
  const isPaid = expected > 0 && paid >= expected;
  const amount = isPaid ? paid : balance || paid || expected;
  const name = tenantName(row);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.transactionRow, !last && styles.rowBorder, pressed && styles.pressed]}>
      <View style={[styles.avatar, { backgroundColor: isPaid ? "#E2EEF7" : "#FFF0D7" }]}>
        <Text style={[styles.avatarText, { color: isPaid ? UI.primary : "#6E5218" }]}>{initials(name)}</Text>
      </View>
      <View style={styles.transactionCopy}>
        <Text style={styles.transactionName} numberOfLines={1}>{name}</Text>
        <Text style={styles.transactionMeta} numberOfLines={1}>{unitMeta(row)}</Text>
      </View>
      <View style={styles.transactionRight}>
        <Text style={[styles.transactionAmount, !isPaid && styles.amountDue]} numberOfLines={1}>
          {isPaid ? `+${money(amount)}` : `${money(amount)} due`}
        </Text>
        <View style={[styles.statusPill, isPaid ? styles.statusPaid : styles.statusPending]}>
          <Text style={[styles.statusText, isPaid ? styles.statusPaidText : styles.statusPendingText]}>
            {isPaid ? "Paid" : "Pending"}
          </Text>
        </View>
      </View>
      <ChevronRight size={18} color="#667085" />
    </Pressable>
  );
}

function DrawerItem({ Icon, title, subtitle, onPress, last = false, tone = "blue" }) {
  const toneStyle = tone === "amber"
    ? { backgroundColor: "#FFF1D8", color: "#B26B00" }
    : tone === "indigo"
      ? { backgroundColor: "#ECECFF", color: "#4653A3" }
      : tone === "slate"
        ? { backgroundColor: "#EEF2F6", color: "#53627A" }
        : tone === "red"
          ? { backgroundColor: "#FFE8E6", color: UI.danger }
        : { backgroundColor: UI.mint, color: UI.primaryDark };

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.drawerItem, !last && styles.drawerItemBorder, pressed && styles.pressed]}>
      <View style={[styles.drawerItemIcon, { backgroundColor: toneStyle.backgroundColor }]}>
        <Icon size={19} color={toneStyle.color} strokeWidth={2} />
      </View>
      <View style={styles.drawerItemCopy}>
        <Text style={styles.drawerItemTitle}>{title}</Text>
        <Text style={styles.drawerItemSubtitle} numberOfLines={1}>{subtitle}</Text>
      </View>
      <ChevronRight size={18} color={UI.muted} />
    </Pressable>
  );
}

export default function SystemAdminScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const responsive = useResponsive();
  const [dashboard, setDashboard] = useState(null);
  const [canteenSettings, setCanteenSettings] = useState(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [rentRows, setRentRows] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [units, setUnits] = useState([]);
  const [monthLightBills, setMonthLightBills] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [showMonthFilter, setShowMonthFilter] = useState(false);
  const [showTypeFilter, setShowTypeFilter] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [vacancyPickerOpen, setVacancyPickerOpen] = useState(false);
  const [totalSummaryOpen, setTotalSummaryOpen] = useState(false);
  const [futureLeaveOpen, setFutureLeaveOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState("all");
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [reportLoading, setReportLoading] = useState(false);
  const [assistantOpenRequest, setAssistantOpenRequest] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      setRefreshing(true);
      setError("");
      const month = monthKey(selectedMonth);
      const [dashboardData, rentData, tenantData, lightData, unitData, canteenSettingsData, expenseData] = await Promise.all([
        getSystemDashboard(), getRentSummary(month), getTenants(), getLightBills(), getRooms(), getCanteenSettings().catch(() => null), getExpenses().catch(() => []),
      ]);
      const loadedTenants = unwrapList(tenantData, ["tenants", "forms", "rows", "data"]);
      const tenantMap = new Map(loadedTenants.map((tenant) => [String(tenant._id), tenant]));
      const loadedRentRows = (Array.isArray(rentData?.rows) ? rentData.rows : []).map((row) => {
        const tenant = tenantMap.get(String(row.tenantId));
        const outstanding = Math.max(Number(row.expected || 0) - Number(row.paid || 0), 0);
        return {
          ...row, tenant, name: tenant?.name || row.name, roomNo: tenant?.roomNo,
          bedNo: tenant?.bedNo, propertyType: tenant?.propertyType, month,
          overdue: outstanding, dueMonths: [],
        };
      });
      const lights = unwrapList(lightData, ["bills", "lightBills", "rows", "data"]).filter(
        (item) => (item.type || "meter") === "meter" && billIsInMonth(item, selectedMonth, month)
      );
      setDashboard(dashboardData);
      setRentRows(loadedRentRows);
      setTenants(loadedTenants);
      setUnits(unwrapList(unitData, ["rooms", "units", "rows", "data"]));
      setMonthLightBills(lights);
      setExpenses(unwrapList(expenseData, ["expenses", "rows", "data"]));
      setCanteenSettings(canteenSettingsData);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load dashboard.");
    } finally {
      setRefreshing(false);
    }
  }, [selectedMonth]);

  const loadNotifications = useCallback(async () => {
    try {
      const data = await getAdminActionNotificationCount();
      setUnreadNotifications(Number(data?.count || 0));
    } catch (_err) {
      setUnreadNotifications(0);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    loadDashboard();
    loadNotifications();
  }, [loadDashboard, loadNotifications]));

  const unitAccess = dashboard?.units || dashboard?.unitAllocation || dashboard?.organization?.unitAllocation || dashboard;
  const availableTypes = useMemo(() => {
    const configured = allowedUnitTypes(unitAccess);
    if (configured.length) return configured;
    const found = new Set([
      ...units.map((unit) => normalizePropertyType(unit?.propertyType)),
      ...tenants.map((tenant) => propertyTypeFromTenant(tenant)),
    ]);
    return [
      { value: "bed", label: "Hostel Beds" },
      { value: "room", label: "Residential Rooms" },
      { value: "shop", label: "Commercial Shop" },
    ].filter((type) => found.has(type.value));
  }, [unitAccess, units, tenants]);
  const visibleTypes = useMemo(
    () => activeFilter === "all" ? availableTypes.map((item) => item.value) : [activeFilter],
    [activeFilter, availableTypes]
  );
  const visibleRentRows = useMemo(
    () => rentRows.filter((row) => visibleTypes.includes(propertyTypeFromTenant(row.tenant || row))),
    [rentRows, visibleTypes]
  );
  const visibleLightBills = useMemo(
    () => monthLightBills.filter((bill) => visibleTypes.includes(normalizePropertyType(bill.propertyType))),
    [monthLightBills, visibleTypes]
  );
  const accounting = useMemo(() => {
    const rent = visibleRentRows.reduce((sum, row) => ({
      expected: sum.expected + Number(row.expected || 0),
      collected: sum.collected + Number(row.paid || 0),
    }), { expected: 0, collected: 0 });
    const pendingRows = visibleRentRows.filter(
      (row) => Number(row.expected || 0) > Number(row.paid || 0)
    );
    const pendingLights = visibleLightBills.filter((item) => item.status !== "paid");
    return {
      monthLabel: selectedMonth.toLocaleString("en-IN", { month: "long", year: "numeric" }),
      rentExpected: rent.expected,
      rentCollected: rent.collected,
      rentPending: Math.max(rent.expected - rent.collected, 0),
      dueTenantCount: pendingRows.length,
      currentPaidCount: visibleRentRows.filter(
        (row) => Number(row.expected || 0) > 0 && Number(row.paid || 0) >= Number(row.expected || 0)
      ).length,
      lightPendingCount: pendingLights.length,
      lightPending: pendingLights.reduce(
        (sum, item) => sum + Number(item.amount ?? item.mainAmount ?? 0), 0
      ),
    };
  }, [selectedMonth, visibleLightBills, visibleRentRows]);
  const recentRows = useMemo(
    () => visibleRentRows
      .filter((row) => Number(row.expected || 0) || Number(row.paid || 0) || Number(row.overdue || 0))
      .sort((a, b) => Number(b.paid || b.overdue || 0) - Number(a.paid || a.overdue || 0))
      .slice(0, 2),
    [visibleRentRows]
  );
  const rate = accounting?.rentExpected > 0
    ? Math.round((accounting.rentCollected / accounting.rentExpected) * 100) : 0;
  const visibleUnits = units.filter((unit) => visibleTypes.includes(normalizePropertyType(unit.propertyType)));
  const listedUnitTotal = visibleUnits.reduce((sum, unit) => sum + unitSlots(unit), 0);
  const totalUnits = listedUnitTotal || (activeFilter === "all"
    ? Number(dashboard?.totals?.beds || 0) + Number(dashboard?.totals?.rentalRooms || 0) + Number(dashboard?.totals?.shops || 0)
    : Number(dashboard?.totals?.[{ bed: "beds", room: "rentalRooms", shop: "shops" }[activeFilter]] || 0));
  const listedActiveTenants = tenants.filter(
    (tenant) => tenant.intakeStatus !== "pending_tenant"
      && visibleTypes.includes(propertyTypeFromTenant(tenant))
      && tenantIncludedInMonth(tenant, selectedMonth)
  ).length;
  const activeTenants = listedActiveTenants || (activeFilter === "all" ? Number(dashboard?.totals?.activeTenants || 0) : 0);
  const vacant = Math.max(totalUnits - activeTenants, 0);
  const dueCount = Number(accounting?.dueTenantCount || 0);
  const futureLeaveTenants = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return tenants.filter((tenant) => {
      if (!tenant.leaveDate || !visibleTypes.includes(propertyTypeFromTenant(tenant))) return false;
      const leaveDate = new Date(tenant.leaveDate);
      leaveDate.setHours(0, 0, 0, 0);
      return leaveDate > today;
    }).sort((a, b) => new Date(a.leaveDate) - new Date(b.leaveDate));
  }, [tenants, visibleTypes]);
  const visibleExpenses = useMemo(() => expenses.filter((item) => {
    const type = item.propertyType || item.scopeType;
    return !type || visibleTypes.includes(normalizePropertyType(type));
  }), [expenses, visibleTypes]);
  const lightPaidAmount = visibleLightBills.filter((item) => String(item.status || "").toLowerCase() === "paid")
    .reduce((sum, item) => sum + Number(item.amount ?? item.mainAmount ?? 0), 0);
  const maintenancePaidAmount = visibleExpenses.filter((item) => String(item.status || "").toLowerCase() === "paid")
    .reduce((sum, item) => sum + Number(item.mainAmount ?? item.amount ?? 0), 0);
  const maintenancePendingAmount = visibleExpenses.filter((item) => String(item.status || "").toLowerCase() !== "paid")
    .reduce((sum, item) => sum + Number(item.mainAmount ?? item.amount ?? 0), 0);
  const unitCounts = useMemo(() => visibleUnits.reduce((counts, unit) => {
    const type = normalizePropertyType(unit.propertyType);
    counts[type] += unitSlots(unit);
    return counts;
  }, { bed: 0, room: 0, shop: 0 }), [visibleUnits]);
  const organization = dashboard?.organization?.name || "Property Dashboard";
  const canteenEnabled = hasCanteenFeature(dashboard);
  const showCanteenAttendance = canteenEnabled && needsCanteenAttendance(canteenSettings);
  const selectedTypeParams = activeFilter === "all" ? {} : { type: activeFilter };
  const dayName = currentTime.toLocaleDateString("en-IN", { weekday: "long" });
  const dateLabel = currentTime.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });
  const timeLabel = currentTime.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  const openDrawerRoute = (pathname, params) => {
    setDrawerOpen(false);
    requestAnimationFrame(() => router.push(params ? { pathname, params } : pathname));
  };
  const logout = async () => {
    setDrawerOpen(false);
    await clearAuthSession();
    router.replace("/login");
  };
  const openVacancies = () => {
    if (activeFilter !== "all") {
      router.push({ pathname: "/system/tenants", params: { type: activeFilter, view: "vacant" } });
      return;
    }
    setVacancyPickerOpen(true);
  };
  const exportCategoryReport = async () => {
    if (reportLoading) return;
    try {
      setReportLoading(true);
      const reportRows = [
        ["Property type", "Tenant", "Unit", "Month", "Expected rent", "Paid", "Outstanding", "Status"],
        ...visibleRentRows.map((row) => {
          const expected = Number(row.expected || 0);
          const paid = Number(row.paid || 0);
          const type = propertyTypeFromTenant(row.tenant || row);
          return [type === "bed" ? "Hostel" : type === "room" ? "Residential Room" : "Commercial Shop", tenantName(row), unitMeta(row), accounting.monthLabel, expected, paid, Math.max(expected - paid, 0), paid >= expected ? "Paid" : paid > 0 ? "Partial" : "Pending"];
        }),
      ];
      const csv = reportRows.map((row) => row.map(csvCell).join(",")).join("\n");
      const stamp = `${selectedMonth.getFullYear()}-${String(selectedMonth.getMonth() + 1).padStart(2, "0")}`;
      const filename = `category-report-${stamp}.csv`;
      if (Platform.OS === "web") {
        const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
        const anchor = globalThis.document.createElement("a");
        anchor.href = URL.createObjectURL(blob);
        anchor.download = filename;
        anchor.click();
        URL.revokeObjectURL(anchor.href);
      } else {
        const uri = `${FileSystem.documentDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(uri, `\uFEFF${csv}`, { encoding: FileSystem.EncodingType.UTF8 });
        if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is unavailable on this device.");
        await Sharing.shareAsync(uri, { mimeType: "text/csv", dialogTitle: `Category report · ${accounting.monthLabel}`, UTI: "public.comma-separated-values-text" });
      }
    } catch (err) {
      setError(err.message || "Unable to create the category report.");
    } finally {
      setReportLoading(false);
    }
  };

  const lightPaidCount = visibleLightBills.filter((item) => String(item.status || "").toLowerCase() === "paid").length;
  const lightPendingCount = visibleLightBills.filter((item) => String(item.status || "").toLowerCase() !== "paid").length;
  const maintenancePaidCount = visibleExpenses.filter((item) => String(item.status || "").toLowerCase() === "paid").length;
  const maintenancePendingCount = visibleExpenses.length - maintenancePaidCount;
  const dashboardTiles = [
    { Icon: Building2, label: "Total", value: totalUnits, tone: "blue", onPress: () => setTotalSummaryOpen(true) },
    { Icon: DoorOpen, label: "Total vacant", value: vacant, tone: "gold", onPress: openVacancies },
    { Icon: CreditCard, label: "Pending rents", value: dueCount, tone: "pink", onPress: () => router.push({ pathname: "/system/payments", params: { filter: "Pending", ...selectedTypeParams } }) },
    { Icon: CalendarDays, label: "Upcoming leaves", value: futureLeaveTenants.length, tone: "purple", onPress: () => setFutureLeaveOpen(true) },
    { Icon: Lightbulb, label: "Light bill paid", value: money(lightPaidAmount), tone: "green", onPress: () => router.push("/system/light-bills") },
    { Icon: Lightbulb, label: "Light bill pending", value: money(accounting.lightPending), tone: "orange", onPress: () => router.push("/system/light-bills") },
    { Icon: Wrench, label: "Maintenance pending", value: money(maintenancePendingAmount), tone: "rose", onPress: () => router.push("/system/expenses") },
    { Icon: FileText, label: "Category report", value: reportLoading ? "Preparing…" : selectedMonth.toLocaleDateString("en-US", { month: "short", year: "numeric" }), tone: "lavender", onPress: exportCategoryReport },
  ];
  const systemFeatures = [
    { Icon: Users, label: "Tenant records", onPress: () => router.push("/system/tenants") },
    { Icon: FileText, label: "Documents", onPress: () => router.push("/system/tenants") },
    { Icon: Share2, label: "Share link", onPress: () => router.push("/system/tenant-invite") },
    { Icon: BellRing, label: "Automated reminders", onPress: () => router.push("/system/notifications") },
    { Icon: BarChart3, label: "Reports", onPress: () => router.push("/system/reports") },
    { Icon: Lightbulb, label: "Light bill", onPress: () => router.push("/system/light-bills") },
    { Icon: Wrench, label: "Maintenance record", onPress: () => router.push("/system/expenses") },
    { Icon: WalletCards, label: "Staff payment", onPress: () => router.push("/system/staff-expenses") },
    ...(canteenEnabled ? [{ Icon: Utensils, label: "Canteen", onPress: () => router.push("/system/canteen-settings") }] : []),
    { Icon: MessageCircle, label: "Chatbot", onPress: () => setAssistantOpenRequest((count) => count + 1) },
    { Icon: Mail, label: "Payment messages", onPress: () => router.push("/system/notifications") },
    { Icon: ArrowLeftRight, label: "Shift bed", onPress: () => router.push("/system/tenants") },
  ];

  if (!dashboard && !error) {
    return <View style={styles.loading}><ActivityIndicator size="large" color={UI.primary} /></View>;
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" backgroundColor="#082A68" />
      <View style={[styles.header, { marginHorizontal: -responsive.pagePadding, paddingHorizontal: responsive.pagePadding, paddingTop: insets.top, minHeight: 70 + insets.top }]}>
        <Pressable onPress={() => setDrawerOpen(true)} style={styles.logoButton} accessibilityRole="button" accessibilityLabel="Open navigation menu">
          <Image source={require("../../assets/images/pnmlogo.png")} style={styles.dashboardLogo} resizeMode="contain" accessibilityLabel="Property management logo" />
        </Pressable>
        <Pressable
          onPress={() => setShowMonthFilter((visible) => !visible)}
          style={[styles.headerIcon, showMonthFilter && styles.headerIconActive]}
          accessibilityLabel="Filter dashboard by month"
        >
          <CalendarRange size={22} color="#FFFFFF" />
        </Pressable>
        <Pressable onPress={() => setShowTypeFilter((visible) => !visible)} style={[styles.headerIcon, showTypeFilter && styles.headerIconActive]} accessibilityLabel="Filter dashboard by property type">
          <Layers3 size={21} color="#FFFFFF" />
        </Pressable>
        <Pressable onPress={() => router.push("/system/notifications")} style={styles.headerIcon}>
          <Bell size={22} color="#FFFFFF" />
          {unreadNotifications > 0 && (
            <View style={styles.badge}><Text style={styles.badgeText}>{unreadNotifications > 99 ? "99+" : unreadNotifications}</Text></View>
          )}
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingHorizontal: responsive.pagePadding, paddingTop: 4 }]}
        showsVerticalScrollIndicator={false}
        refreshing={refreshing}
        onRefresh={loadDashboard}
      >
      {showTypeFilter ? <FilterTabs active={activeFilter} access={unitAccess} onChange={setActiveFilter} /> : null}
      {showMonthFilter ? (
        <View style={styles.monthPicker}>
          <Pressable
            onPress={() => setSelectedMonth((month) => shiftMonth(month, -1))}
            style={styles.monthButton}
            accessibilityLabel="Previous month"
          >
            <ChevronLeft size={20} color={UI.primary} />
          </Pressable>
          <View style={styles.monthCopy}>
            <Text style={styles.monthLabel}>Dashboard month</Text>
            <Text style={styles.monthValue}>{accounting.monthLabel}</Text>
          </View>
          <Pressable
            onPress={() => setSelectedMonth((month) => shiftMonth(month, 1))}
            style={styles.monthButton}
            accessibilityLabel="Next month"
          >
            <ChevronRight size={20} color={UI.primary} />
          </Pressable>
        </View>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {dashboard && (
        <>
          <View style={styles.welcomeCard}>
            <View style={styles.welcomeCopy}>
              <Text style={styles.welcomeTitle}>{currentTime.getHours() < 12 ? "Good morning" : currentTime.getHours() < 17 ? "Good afternoon" : "Good evening"}, Admin <Text style={styles.wave}>👋</Text></Text>
              <Text style={styles.welcomeDate}>{dayName}, {dateLabel} · {timeLabel}</Text>
              <Text style={styles.welcomeSubtitle}>One dashboard. Complete control of your rental business.</Text>
            </View>
            <Image source={require("../../assets/images/property-buildings.png")} style={styles.welcomeImage} resizeMode="contain" />
          </View>
          <View style={styles.dashboardTileGrid}>
            {dashboardTiles.map((item) => <DashboardTile key={item.label} {...item} />)}
          </View>

          <View style={styles.quickPanel}>
            <View style={styles.quickPanelHeading}><Lightbulb size={18} color="#F59E0B" /><Text style={styles.quickPanelTitle}>Quick Actions</Text></View>
            <View style={styles.quickActionsRow}>
              <QuickAction Icon={CirclePlus} title="Add Tenant" tint="#DDF0FF" iconColor="#1874D1" onPress={() => router.push("/system/tenant-admission")} />
              <QuickAction Icon={CreditCard} title="Record Payment" tint="#DDF8E9" iconColor="#1A9A5A" onPress={() => router.push("/system/payments")} />
              <QuickAction Icon={FileText} title="Add Expense" tint="#FFF0D5" iconColor="#E58C00" onPress={() => router.push("/system/expense-form")} />
              <QuickAction Icon={ArrowLeftRight} title="Shift Bed" tint="#F0E7FF" iconColor="#7546D8" onPress={() => router.push("/system/tenants")} />
              <QuickAction Icon={Lightbulb} title="Add Light Bill" tint="#DDF4FF" iconColor="#1496C7" onPress={() => router.push("/light-bill-form")} />
            </View>
          </View>

          <PaymentStatusChart data={[
            { label: "Light Bill", paid: lightPaidAmount, pending: Number(accounting.lightPending || 0) },
            { label: "Maintenance", paid: maintenancePaidAmount, pending: maintenancePendingAmount },
            { label: "Rent", paid: Number(accounting.rentCollected || 0), pending: Number(accounting.rentPending || 0) },
          ]} />

          <View style={styles.statusRingGrid}>
            <StatusRingCard title="Rent Status" Icon={CalendarDays} total={accounting.currentPaidCount + dueCount} firstLabel="Paid" firstValue={accounting.currentPaidCount} secondLabel="Pending" secondValue={dueCount} percent={accounting.currentPaidCount + dueCount ? accounting.currentPaidCount * 100 / (accounting.currentPaidCount + dueCount) : 0} color="#F2B800" />
            <StatusRingCard title="Light Bill Status" Icon={Lightbulb} total={lightPaidCount + lightPendingCount} firstLabel="Paid" firstValue={lightPaidCount} secondLabel="Pending" secondValue={lightPendingCount} percent={lightPaidCount + lightPendingCount ? lightPaidCount * 100 / (lightPaidCount + lightPendingCount) : 0} color="#F2B800" />
            <StatusRingCard title="Maintenance Status" Icon={Wrench} total={maintenancePaidCount + maintenancePendingCount} firstLabel="Pending" firstValue={maintenancePendingCount} secondLabel="Completed" secondValue={maintenancePaidCount} percent={maintenancePaidCount + maintenancePendingCount ? maintenancePendingCount * 100 / (maintenancePaidCount + maintenancePendingCount) : 0} color="#1872D3" secondColor="#F2B800" />
            <StatusRingCard title="Bed Occupancy" Icon={Building2} total={totalUnits} firstLabel="Occupied" firstValue={activeTenants} secondLabel="Vacant" secondValue={vacant} percent={totalUnits ? activeTenants * 100 / totalUnits : 0} color="#1872D3" secondColor="#F2B800" />
          </View>

          <View style={styles.attentionCard}>
            <View style={styles.attentionHeading}><AlertTriangle size={18} color="#F05A61" /><Text style={styles.attentionTitle}>Needs Attention</Text></View>
            <AttentionRow Icon={CreditCard} color="#E78A13" label={`${dueCount} pending rent payments`} onPress={() => router.push({ pathname: "/system/payments", params: { filter: "Pending", ...selectedTypeParams } })} />
            <AttentionRow Icon={CalendarDays} color="#E78A13" label={`${futureLeaveTenants.length} upcoming leave request${futureLeaveTenants.length === 1 ? "" : "s"}`} onPress={() => setFutureLeaveOpen(true)} />
            <AttentionRow Icon={Lightbulb} color="#E78A13" label={`${lightPendingCount} light bill pending`} onPress={() => router.push("/system/light-bills")} />
          </View>

          <View style={styles.featuresCard}>
            <View style={styles.featuresHeading}><Layers3 size={18} color={UI.primary} /><Text style={styles.featuresTitle}>System Features</Text></View>
            <View style={styles.featuresGrid}>{systemFeatures.map((item) => <FeatureTile key={item.label} {...item} />)}</View>
          </View>
          <Text style={styles.sectionTitle}>Today</Text>
          <View style={styles.panel}>
            <TodayRow Icon={WalletCards} bg={UI.primary} color="#FFF" title={`${accounting?.currentPaidCount || 0} rents received · ${money(accounting?.rentCollected)}`} subtitle="This month's recorded payments" onPress={() => router.push({ pathname: "/system/payments", params: { filter: "Paid" } })} />
            <TodayRow Icon={AlertTriangle} bg={UI.danger} color="#FFF" title={`${dueCount} payments overdue`} subtitle={`Across ${dueCount} tenant${dueCount === 1 ? "" : "s"}`} onPress={() => router.push({ pathname: "/system/payments", params: { filter: "Overdue" } })} />
            <TodayRow Icon={Lightbulb} bg={UI.warning} color="#FFF" title={`${accounting?.lightPendingCount || 0} light bills due`} subtitle={accounting?.lightPending ? `${money(accounting.lightPending)} pending` : "No pending amount"} onPress={() => router.push("/system/light-bills")} last />
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitleNoMargin}>Recent activity</Text>
            <Pressable onPress={() => router.push("/system/payments")}><Text style={styles.seeAllText}>See all</Text></Pressable>
          </View>
          <View style={styles.panel}>
            {recentRows.length ? recentRows.map((row, index) => (
              <TransactionRow
                key={`${row?._id || row?.tenantId || row?.name || "row"}-${index}`}
                row={row} last={index === recentRows.length - 1}
                onPress={() => {
                  const id = row?.tenant?._id || row?.tenantId;
                  if (id) router.push({ pathname: "/system/tenant-details", params: { id, returnTo: "/system" } });
                }}
              />
            )) : (
              <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>No transactions yet</Text>
                {/* <Text style={styles.emptyText}>Payments recorded this month will appear here.</Text> */}
              </View>
            )}
          </View>

          {showCanteenAttendance && (
            <Pressable onPress={() => router.push({ pathname: "/system/canteen-attendance", params: { returnTo: "/system" } })} style={styles.canteenLink}>
              <Text style={styles.canteenText}>Open canteen attendance</Text><ChevronRight size={18} color={UI.primary} />
            </Pressable>
          )}
          <Text style={styles.accessNote}>Available: {availableTypes.map((type) => type.label).join(", ")}</Text>
        </>
      )}

      <Modal visible={totalSummaryOpen} transparent animationType="fade" onRequestClose={() => setTotalSummaryOpen(false)}>
        <View style={styles.vacancyOverlay}>
          <View style={styles.vacancyPicker}>
            <View style={styles.vacancyHeader}><View><Text style={styles.vacancyTitle}>Property totals</Text><Text style={styles.vacancyHint}>{totalUnits} total units in the selected view</Text></View><Pressable onPress={() => setTotalSummaryOpen(false)} style={styles.vacancyClose} accessibilityLabel="Close property totals"><X size={20} color={UI.text} /></Pressable></View>
            {availableTypes.map((item) => {
              const count = unitCounts[item.value];
              return <Pressable key={item.value} onPress={() => { setTotalSummaryOpen(false); router.push({ pathname: "/system/units", params: { type: item.value } }); }} style={styles.vacancyOption}><Text style={styles.vacancyOptionText}>{item.label}</Text><Text style={styles.totalCount}>{count}</Text></Pressable>;
            })}
            <Pressable onPress={() => { setTotalSummaryOpen(false); router.push({ pathname: "/system/units", params: selectedTypeParams }); }} style={styles.vacancyCloseButton}><Text style={styles.vacancyCloseButtonText}>View units</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={futureLeaveOpen} transparent animationType="fade" onRequestClose={() => setFutureLeaveOpen(false)}>
        <View style={styles.vacancyOverlay}>
          <View style={styles.vacancyPicker}>
            <View style={styles.vacancyHeader}><View><Text style={styles.vacancyTitle}>Upcoming leaves</Text><Text style={styles.vacancyHint}>{futureLeaveTenants.length} tenant{futureLeaveTenants.length === 1 ? "" : "s"} scheduled to leave</Text></View><Pressable onPress={() => setFutureLeaveOpen(false)} style={styles.vacancyClose} accessibilityLabel="Close upcoming leaves"><X size={20} color={UI.text} /></Pressable></View>
            <ScrollView style={styles.modalList}>
              {futureLeaveTenants.length ? futureLeaveTenants.map((tenant) => (
                <Pressable key={tenant._id} onPress={() => { setFutureLeaveOpen(false); router.push({ pathname: "/system/tenant-details", params: { id: String(tenant._id), returnTo: "/system" } }); }} style={styles.leaveRow}>
                  <View style={styles.leaveAvatar}><Text style={styles.leaveAvatarText}>{initials(tenant.name)}</Text></View>
                  <View style={styles.leaveCopy}><Text style={styles.leaveName} numberOfLines={1}>{tenant.name || "Tenant"}</Text><Text style={styles.leaveMeta} numberOfLines={1}>{unitMeta(tenant)}</Text></View>
                  <View style={styles.leaveDate}><Text style={styles.leaveDateLabel}>LEAVES</Text><Text style={styles.leaveDateValue}>{new Date(tenant.leaveDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</Text></View>
                </Pressable>
              )) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>No upcoming leaves</Text><Text style={styles.emptyText}>Tenants with a scheduled move-out date will appear here.</Text></View>}
            </ScrollView>
            <Pressable onPress={() => setFutureLeaveOpen(false)} style={styles.vacancyCloseButton}><Text style={styles.vacancyCloseButtonText}>Close</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={vacancyPickerOpen} transparent animationType="fade" onRequestClose={() => setVacancyPickerOpen(false)}>
        <View style={styles.vacancyOverlay}>
          <View style={styles.vacancyPicker}>
            <View style={styles.vacancyHeader}><View><Text style={styles.vacancyTitle}>View vacant units</Text><Text style={styles.vacancyHint}>Select a property type.</Text></View><Pressable onPress={() => setVacancyPickerOpen(false)} style={styles.vacancyClose} accessibilityLabel="Close vacant units"><X size={20} color={UI.text} /></Pressable></View>
            {availableTypes.map((item) => <Pressable key={item.value} onPress={() => { setVacancyPickerOpen(false); router.push({ pathname: "/system/tenants", params: { type: item.value, view: "vacant" } }); }} style={styles.vacancyOption}><Text style={styles.vacancyOptionText}>{item.label}</Text><ChevronRight size={18} color={UI.primary} /></Pressable>)}
            <Pressable onPress={() => setVacancyPickerOpen(false)} style={styles.vacancyCloseButton}><Text style={styles.vacancyCloseButtonText}>Close</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={drawerOpen} transparent animationType="fade" onRequestClose={() => setDrawerOpen(false)}>
        <View style={styles.drawerOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setDrawerOpen(false)}
            accessibilityLabel="Close account menu"
          />
          <View style={[styles.drawerPanel, { paddingTop: Math.max(insets.top, 16), paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.drawerHeader}>
              <View style={styles.drawerAvatar}><Text style={styles.drawerAvatarText}>{initials(organization)}</Text></View>
              <View style={styles.drawerHeaderCopy}>
                <Text style={styles.drawerEyebrow}>SYSTEM CONTROL CENTER</Text>
                <Text style={styles.drawerOrganization} numberOfLines={1}>{organization}</Text>
              </View>
              <Pressable onPress={() => setDrawerOpen(false)} style={styles.drawerClose} accessibilityLabel="Close account menu">
                <X size={21} color={UI.text} />
              </Pressable>
            </View>

            <ScrollView style={styles.drawerScroll} contentContainerStyle={styles.drawerContent} showsVerticalScrollIndicator={false}>
              <Text style={styles.drawerSectionTitle}>Account</Text>
              <View style={styles.drawerSectionCard}>
                <DrawerItem Icon={UserCircle} title="Profile Settings" subtitle="Account and subscription" onPress={() => openDrawerRoute("/system/profile")} />
                <DrawerItem Icon={WalletCards} title="Wallet" subtitle="Coins and rewards" tone="amber" last onPress={() => openDrawerRoute("/system/wallet")} />
              </View>

              <Text style={styles.drawerSectionTitle}>Reports & Data</Text>
              <View style={styles.drawerSectionCard}>
                <DrawerItem Icon={BarChart3} title="Monthly reports" subtitle="Rent, dues and occupancy" onPress={() => openDrawerRoute("/system/reports")} />
                <DrawerItem Icon={CalendarRange} title="Custom date report" subtitle="Choose start and end date" tone="slate" onPress={() => openDrawerRoute("/system/custom-reports")} />
                <DrawerItem Icon={DatabaseBackup} title="Backup / export data" subtitle="Tenants, rent, bills and expenses" tone="indigo" last onPress={() => openDrawerRoute("/system/backup-export")} />
              </View>

              {canteenEnabled ? (
                <>
                  <Text style={styles.drawerSectionTitle}>Canteen</Text>
                  <View style={styles.drawerSectionCard}>
                    <DrawerItem Icon={Utensils} title="Canteen settings" subtitle="Plans and meal prices" tone="amber" last={!showCanteenAttendance} onPress={() => openDrawerRoute("/system/canteen-settings", { returnTo: "/system" })} />
                    {showCanteenAttendance ? (
                      <DrawerItem Icon={Users} title="Canteen attendance" subtitle="Mark hostel meals" tone="indigo" last onPress={() => openDrawerRoute("/system/canteen-attendance", { returnTo: "/system" })} />
                    ) : null}
                  </View>
                </>
              ) : null}

              <Text style={styles.drawerSectionTitle}>Billing & Expenses</Text>
              <View style={styles.drawerSectionCard}>
                <DrawerItem Icon={Lightbulb} title="Light bill settings" subtitle="Electricity billing scenario" tone="amber" onPress={() => openDrawerRoute("/light-bill-settings")} />
                <DrawerItem Icon={WalletCards} title="Payments" subtitle="Rent collection status" onPress={() => openDrawerRoute("/system/payments")} />
                <DrawerItem Icon={Users} title="Staff expenses" subtitle="Salary and staff payments" tone="indigo" onPress={() => openDrawerRoute("/system/staff-expenses")} />
                <DrawerItem Icon={ReceiptText} title="Other expenses" subtitle="Repairs, supplies and general" tone="amber" last onPress={() => openDrawerRoute("/system/expenses")} />
              </View>

              <View style={styles.drawerFooter}>
                <DrawerItem Icon={LogOut} title="Logout" subtitle="Sign out of this account" tone="red" last onPress={logout} />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
      </ScrollView>
      <AssistantChat openRequest={assistantOpenRequest} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UI.screen },
  content: { paddingTop: 0, paddingBottom: 105 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: UI.screen },
  welcomeCard: { minHeight: 116, marginBottom: 10, paddingHorizontal: 13, paddingVertical: 11, flexDirection: "row", alignItems: "center", overflow: "hidden", borderRadius: 13, borderWidth: 1, borderColor: "#E0E8F5", backgroundColor: "#FFFFFF" },
  welcomeCopy: { flex: 1, minWidth: 0, paddingRight: 5 },
  welcomeTitle: { color: UI.primaryDark, fontSize: 16, fontWeight: "900" },
  wave: { fontSize: 17 },
  welcomeDate: { marginTop: 5, color: UI.muted, fontSize: 10, fontWeight: "700" },
  welcomeSubtitle: { marginTop: 6, color: UI.muted, fontSize: 10, lineHeight: 14 },
  welcomeImage: { width: 112, height: 92 },
  header: { minHeight: 70, flexDirection: "row", alignItems: "center", marginBottom: 9, backgroundColor: "#082A68" },
  headerBrandIcon: { width: 34, height: 38, alignItems: "center", justifyContent: "center" },
  profileAvatar: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: "#DFEBF4" },
  profileInitials: { color: UI.primaryDark, fontSize: 13, fontWeight: "800" },
  logoButton: { width: 130, height: 56, marginRight: "auto", alignItems: "flex-start", justifyContent: "center" },
  dashboardLogo: { width: 130, height: 52 },
  headerCopy: { flex: 1, minWidth: 0, marginLeft: 5 },
  headerTitle: { color: "#FFFFFF", fontSize: 15, lineHeight: 17, fontWeight: "900" },
  headerSubtitle: { marginTop: 0, color: "#FFFFFF", fontSize: 15, lineHeight: 17, fontWeight: "900" },
  headerIcon: { width: 34, height: 38, marginLeft: 1, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  headerIconActive: { backgroundColor: "rgba(255,255,255,0.18)" },
  badge: { position: "absolute", top: 0, right: -1, minWidth: 16, height: 16, paddingHorizontal: 3, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#082A68", borderRadius: 9, backgroundColor: "#EF4444" },
  badgeText: { color: "#FFF", fontSize: 10, fontWeight: "900" },
  filters: { height: 34, padding: 2, flexDirection: "row", borderRadius: 8, backgroundColor: "#E8EBE9", marginBottom: 9 },
  filterButton: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 7 },
  filterButtonActive: { borderWidth: 1, borderColor: UI.primaryDark, backgroundColor: UI.card },
  filterText: { color: UI.muted, fontSize: 11, fontWeight: "700" },
  filterTextActive: { color: UI.text },
  filterIndicator: { position: "absolute", bottom: -2, width: 28, height: 2, borderRadius: 1, backgroundColor: UI.primary },
  monthPicker: { height: 50, marginBottom: 9, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", borderRadius: 8, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  monthButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  monthCopy: { flex: 1, alignItems: "center", justifyContent: "center" },
  monthLabel: { color: UI.muted, fontSize: 8, fontWeight: "700", textTransform: "uppercase" },
  monthValue: { marginTop: 2, color: UI.text, fontSize: 13, fontWeight: "900" },
  collectionCard: { overflow: "hidden", height: 160, paddingHorizontal: 13, paddingTop: 9, borderRadius: 10, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  moreButton: { position: "absolute", top: 3, right: 5, zIndex: 2, width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  collectionTop: { height: 116, flexDirection: "row", alignItems: "center" },
  ringColumn: { width: 116, alignItems: "center" },
  ringWrap: { width: 88, height: 88, alignItems: "center", justifyContent: "center" },
  ringValue: { position: "absolute", color: UI.text, fontSize: 20, fontWeight: "900" },
  ringLabel: { marginTop: 2, color: UI.muted, fontSize: 11, fontWeight: "700" },
  collectionDivider: { width: 1, height: 86, marginHorizontal: 10, backgroundColor: UI.border },
  collectionCopy: { flex: 1, minWidth: 0, paddingRight: 4 },
  collectionAmount: { color: UI.text, fontSize: 27, fontWeight: "900" },
  collectionExpected: { marginTop: 5, color: UI.muted, fontSize: 12, fontWeight: "600" },
  collectionFooter: { height: 35, flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: UI.border },
  collectionStat: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  collectionStatText: { color: UI.text, fontSize: 12, fontWeight: "800" },
  dot: { width: 9, height: 9, borderRadius: 5 },
  footerDivider: { width: 1, height: 21, backgroundColor: UI.border },
  metricsScroll: { paddingVertical: 10, gap: 8 },
  dashboardTileGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8, marginBottom: 9 },
  dashboardTile: { width: "49%", minHeight: 70, paddingHorizontal: 9, paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 11 },
  dashboardTileCompact: { minHeight: 62 },
  tile_blue: { backgroundColor: "#BBD8FA" },
  tile_gold: { backgroundColor: "#FFE3AA" },
  tile_pink: { backgroundColor: "#FFD6DC" },
  tile_purple: { backgroundColor: "#DDCFFF" },
  tile_green: { backgroundColor: "#C9F2D8" },
  tile_orange: { backgroundColor: "#FFE2B8" },
  tile_rose: { backgroundColor: "#FFD1D6" },
  tile_lavender: { backgroundColor: "#DDD2FF" },
  dashboardTileIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.72)" },
  tileIcon_blue: { backgroundColor: "#E8F2FF" }, tileColor_blue: { color: "#1768CE" },
  tileIcon_gold: { backgroundColor: "#FFF5DD" }, tileColor_gold: { color: "#D58A00" },
  tileIcon_pink: { backgroundColor: "#FFF0F1" }, tileColor_pink: { color: "#E34D5B" },
  tileIcon_purple: { backgroundColor: "#F2ECFF" }, tileColor_purple: { color: "#7148D5" },
  tileIcon_green: { backgroundColor: "#E8FFF0" }, tileColor_green: { color: "#169A60" },
  tileIcon_orange: { backgroundColor: "#FFF3DF" }, tileColor_orange: { color: "#E28B0B" },
  tileIcon_rose: { backgroundColor: "#FFF0F2" }, tileColor_rose: { color: "#E44E5D" },
  tileIcon_lavender: { backgroundColor: "#F0EBFF" }, tileColor_lavender: { color: "#6845CF" },
  dashboardTileCopy: { flex: 1, minWidth: 0 },
  dashboardTileLabel: { color: "#152F62", fontSize: 8, lineHeight: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: 0.2 },
  dashboardTileValue: { marginTop: 3, color: "#0C2A61", fontSize: 17, lineHeight: 19, fontWeight: "900" },
  metricCard: { width: 118, height: 60, overflow: "hidden", paddingHorizontal: 10, paddingTop: 6, flexDirection: "row", alignItems: "center", borderRadius: 8, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  metricAccent: { position: "absolute", top: 0, left: 0, right: 0, height: 4 },
  metricCopy: { marginLeft: 8 },
  metricValue: { color: UI.text, fontSize: 16, fontWeight: "900" },
  metricLabel: { marginTop: 1, color: UI.muted, fontSize: 10, fontWeight: "600" },
  sectionTitle: { marginTop: 4, marginBottom: 7, color: UI.text, fontSize: 16, fontWeight: "900" },
  sectionTitleNoMargin: { color: UI.text, fontSize: 16, fontWeight: "900" },
  quickPanel: { marginBottom: 11, padding: 10, borderWidth: 1, borderColor: "#DFE8F5", borderRadius: 13, backgroundColor: "#FFFFFF" },
  quickPanelHeading: { marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 6 },
  quickPanelTitle: { color: UI.primaryDark, fontSize: 15, fontWeight: "900" },
  quickActionsRow: { flexDirection: "row", justifyContent: "space-between", gap: 4 },
  quickCard: { flex: 1, minWidth: 0, minHeight: 83, paddingHorizontal: 2, paddingVertical: 4, flexDirection: "column", alignItems: "center", justifyContent: "flex-start", borderRadius: 9, backgroundColor: "#FFFFFF" },
  quickCardPrimary: { borderColor: UI.border, backgroundColor: UI.card },
  quickIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: UI.mint },
  quickIconPrimary: { backgroundColor: UI.mint },
  quickCopy: { width: "100%", minWidth: 0, marginTop: 4, alignItems: "center" },
  quickTitle: { color: UI.primaryDark, fontSize: 8, lineHeight: 10, fontWeight: "800", textAlign: "center" },
  quickSubtitle: { marginTop: 2, color: UI.muted, fontSize: 8, fontWeight: "600", textAlign: "center" },
  chartCard: { marginBottom: 9, padding: 11, borderWidth: 1, borderColor: "#DFE7F3", borderRadius: 13, backgroundColor: "#FFFFFF" },
  chartHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  chartTitleWrap: { flexDirection: "row", alignItems: "center", gap: 6 },
  chartTitle: { color: UI.primaryDark, fontSize: 12, fontWeight: "900" },
  chartLegend: { flexDirection: "row", alignItems: "center", gap: 7 },
  chartLegendItem: { color: UI.muted, fontSize: 8, fontWeight: "700" },
  chartDotPaid: { color: "#38B8AE" },
  chartDotPending: { color: "#133A78" },
  chartBody: { height: 143, marginTop: 8, flexDirection: "row" },
  chartYAxis: { width: 34, height: 113, justifyContent: "space-between", alignItems: "flex-end", paddingRight: 5 },
  chartYLabel: { color: "#6B7890", fontSize: 7 },
  chartPlot: { flex: 1, height: 113, borderBottomWidth: 1, borderBottomColor: "#9CAAC0" },
  chartGridLine: { position: "absolute", left: 0, right: 0, borderTopWidth: 1, borderTopColor: "#DCE4F0", borderStyle: "dashed" },
  chartGroups: { height: "100%", flexDirection: "row", justifyContent: "space-around" },
  chartGroup: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  chartBarPair: { width: "62%", flex: 1, flexDirection: "row", alignItems: "flex-end", justifyContent: "center", gap: 5 },
  chartBar: { width: 12, minHeight: 0, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  chartBarPaid: { backgroundColor: "#38B8AE" },
  chartBarPending: { backgroundColor: "#153E82" },
  chartGroupLabel: { position: "absolute", top: 116, width: "100%", color: "#52617A", fontSize: 8, textAlign: "center" },
  statusRingGrid: { marginBottom: 9, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8 },
  statusRingCard: { width: "49%", minHeight: 112, padding: 8, borderWidth: 1, borderColor: "#DDE6F3", borderRadius: 12, backgroundColor: "#FFFFFF" },
  statusRingHeading: { flexDirection: "row", alignItems: "center", gap: 5 },
  statusRingTitle: { flex: 1, color: UI.primaryDark, fontSize: 9, fontWeight: "900" },
  statusRingBody: { marginTop: 4, flexDirection: "row", alignItems: "center", gap: 5 },
  smallRingWrap: { width: 62, height: 62, alignItems: "center", justifyContent: "center" },
  smallRingText: { position: "absolute", alignItems: "center", justifyContent: "center" },
  smallRingTotal: { maxWidth: 42, color: UI.text, fontSize: 12, fontWeight: "900" },
  smallRingLabel: { color: UI.muted, fontSize: 7, fontWeight: "700" },
  statusRingLegend: { flex: 1, minWidth: 0 },
  statusLegendRow: { color: UI.muted, fontSize: 7, lineHeight: 14 },
  statusLegendValue: { color: UI.text, fontWeight: "900" },
  attentionCard: { marginBottom: 9, padding: 9, borderWidth: 1, borderColor: "#DDE6F3", borderRadius: 12, backgroundColor: "#FFFFFF" },
  attentionHeading: { marginBottom: 5, flexDirection: "row", alignItems: "center", gap: 6 },
  attentionTitle: { color: UI.primaryDark, fontSize: 13, fontWeight: "900" },
  attentionRow: { minHeight: 38, marginTop: 4, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#E3EAF4", borderRadius: 8, backgroundColor: "#FFFFFF" },
  attentionLabel: { flex: 1, color: UI.text, fontSize: 9, fontWeight: "800" },
  featuresCard: { marginBottom: 11, padding: 9, borderWidth: 1, borderColor: "#DDE6F3", borderRadius: 12, backgroundColor: "#FFFFFF" },
  featuresHeading: { marginBottom: 7, flexDirection: "row", alignItems: "center", gap: 6 },
  featuresTitle: { color: UI.primaryDark, fontSize: 13, fontWeight: "900" },
  featuresGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 5 },
  featureTile: { width: "24%", minHeight: 58, paddingVertical: 6, paddingHorizontal: 2, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#E1E8F2", borderRadius: 8, backgroundColor: "#FFFFFF" },
  featureLabel: { marginTop: 4, color: "#283D62", fontSize: 7, lineHeight: 9, fontWeight: "700", textAlign: "center" },
  billMonth: { color: UI.muted, fontSize: 10, fontWeight: "700" },
  billGrid: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  billCard: { flex: 1, minWidth: 0, minHeight: 113, padding: 10, borderWidth: 1, borderColor: UI.border, borderRadius: 9, backgroundColor: UI.card },
  billIcon: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  billTitle: { marginTop: 7, color: UI.muted, fontSize: 10, fontWeight: "800" },
  billAmount: { marginTop: 2, color: UI.text, fontSize: 17, fontWeight: "900" },
  billMeta: { marginTop: 4, color: UI.muted, fontSize: 8, fontWeight: "700" },
  billPaid: { color: UI.primaryDark },
  reportCard: { minHeight: 64, marginTop: 13, padding: 10, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: UI.border, borderRadius: 9, backgroundColor: UI.card },
  reportIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#ECECFF" },
  reportCopy: { flex: 1, minWidth: 0, marginHorizontal: 9 },
  reportTitle: { color: UI.text, fontSize: 12, fontWeight: "900" },
  reportSubtitle: { marginTop: 3, color: UI.muted, fontSize: 9, fontWeight: "600" },
  reportButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#6044D2" },
  insightsGrid: { marginTop: 13, gap: 9 },
  insightCard: { padding: 12, borderWidth: 1, borderColor: UI.border, borderRadius: 9, backgroundColor: UI.card },
  insightHeading: { flexDirection: "row", alignItems: "center", gap: 7 },
  insightTitle: { color: UI.text, fontSize: 12, fontWeight: "900" },
  insightHint: { marginTop: 3, color: UI.muted, fontSize: 9 },
  trendBars: { height: 86, marginTop: 6, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-around", gap: 10 },
  trendItem: { flex: 1, height: "100%", alignItems: "center", justifyContent: "flex-end" },
  trendTrack: { width: "70%", flex: 1, alignItems: "center", justifyContent: "flex-end", overflow: "hidden", borderRadius: 5, backgroundColor: "#EEF2F5" },
  trendBar: { width: "100%", minHeight: 3, borderTopLeftRadius: 5, borderTopRightRadius: 5, backgroundColor: UI.primary },
  trendLabel: { marginTop: 4, color: UI.muted, fontSize: 9, fontWeight: "700" },
  healthRow: { marginTop: 11 },
  healthRowTop: { flexDirection: "row", alignItems: "center" },
  healthDot: { width: 7, height: 7, marginRight: 6, borderRadius: 4 },
  healthLabel: { flex: 1, color: UI.muted, fontSize: 10, fontWeight: "700" },
  healthValue: { color: UI.text, fontSize: 10, fontWeight: "900" },
  healthTrack: { height: 5, marginTop: 5, overflow: "hidden", borderRadius: 3, backgroundColor: "#E9EDF0" },
  healthFill: { height: "100%", borderRadius: 3 },
  onPrimary: { color: UI.text },
  onPrimaryMuted: { color: UI.muted },
  panel: { overflow: "hidden", borderRadius: 9, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  todayRow: { height: 49, paddingHorizontal: 11, flexDirection: "row", alignItems: "center" },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: UI.border },
  todayIcon: { width: 31, height: 31, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  todayCopy: { flex: 1, minWidth: 0, marginLeft: 10 },
  todayTitle: { color: UI.text, fontSize: 11, fontWeight: "900" },
  todaySubtitle: { marginTop: 2, color: UI.muted, fontSize: 9, fontWeight: "600" },
  sectionHeader: { marginTop: 13, marginBottom: 7, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  seeAllText: { color: UI.primary, fontSize: 11, fontWeight: "900", paddingVertical: 5 },
  transactionRow: { height: 54, paddingHorizontal: 11, flexDirection: "row", alignItems: "center" },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 11, fontWeight: "900" },
  transactionCopy: { flex: 1, minWidth: 0, marginLeft: 9 },
  transactionName: { color: UI.text, fontSize: 11, fontWeight: "900" },
  transactionMeta: { marginTop: 2, color: UI.muted, fontSize: 9, fontWeight: "600" },
  transactionRight: { alignItems: "flex-end", marginHorizontal: 7 },
  transactionAmount: { color: UI.primary, fontSize: 10, fontWeight: "900" },
  amountDue: { color: UI.danger },
  statusPill: { marginTop: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  statusPaid: { backgroundColor: "#E4F0F8" },
  statusPending: { backgroundColor: UI.red },
  statusText: { fontSize: 8, fontWeight: "900" },
  statusPaidText: { color: UI.primary },
  statusPendingText: { color: UI.danger },
  emptyState: { minHeight: 120, alignItems: "center", justifyContent: "center", padding: 20 },
  emptyTitle: { color: UI.text, fontSize: 14, fontWeight: "900" },
  emptyText: { marginTop: 5, color: UI.muted, fontSize: 11, textAlign: "center" },
  canteenLink: { marginTop: 14, minHeight: 50, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 15, backgroundColor: UI.mint },
  canteenText: { color: UI.primary, fontSize: 13, fontWeight: "800" },
  accessNote: { marginTop: 14, color: UI.muted, fontSize: 10, textAlign: "center" },
  error: { marginBottom: 12, padding: 12, borderRadius: 12, color: colors.danger, backgroundColor: colors.dangerSoft, fontSize: 13, fontWeight: "800" },
  vacancyOverlay: { flex: 1, padding: 24, justifyContent: "center", backgroundColor: "rgba(17, 27, 42, 0.48)" },
  vacancyPicker: { overflow: "hidden", borderRadius: 14, backgroundColor: UI.card },
  vacancyHeader: { padding: 18, flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, borderBottomWidth: 1, borderBottomColor: UI.border },
  vacancyTitle: { color: UI.text, fontSize: 20, fontWeight: "900" },
  vacancyHint: { marginTop: 4, color: UI.muted, fontSize: 13 },
  vacancyClose: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: UI.mint },
  vacancyOption: { minHeight: 52, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: UI.border },
  vacancyOptionText: { color: UI.primaryDark, fontSize: 14, fontWeight: "900" },
  totalCount: { minWidth: 36, paddingHorizontal: 9, paddingVertical: 5, overflow: "hidden", borderRadius: 12, color: UI.primaryDark, backgroundColor: UI.mint, textAlign: "center", fontSize: 12, fontWeight: "900" },
  modalList: { maxHeight: 380 },
  leaveRow: { minHeight: 62, paddingHorizontal: 15, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: UI.border },
  leaveAvatar: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17, backgroundColor: UI.mint },
  leaveAvatarText: { color: UI.primaryDark, fontSize: 11, fontWeight: "900" },
  leaveCopy: { flex: 1, minWidth: 0, marginLeft: 9 },
  leaveName: { color: UI.text, fontSize: 11, fontWeight: "900" },
  leaveMeta: { marginTop: 3, color: UI.muted, fontSize: 9 },
  leaveDate: { alignItems: "flex-end", marginLeft: 7 },
  leaveDateLabel: { color: UI.muted, fontSize: 7, fontWeight: "900" },
  leaveDateValue: { marginTop: 2, color: UI.danger, fontSize: 10, fontWeight: "900" },
  vacancyCloseButton: { minHeight: 46, margin: 14, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: UI.primary },
  vacancyCloseButtonText: { color: "#FFF", fontWeight: "900" },
  drawerOverlay: { flex: 1, alignItems: "flex-end", backgroundColor: "rgba(17, 27, 42, 0.48)" },
  drawerPanel: { width: "86%", maxWidth: 360, height: "100%", paddingHorizontal: 14, backgroundColor: UI.screen, elevation: 18, shadowColor: "#111827", shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: -5, height: 0 } },
  drawerHeader: { minHeight: 62, flexDirection: "row", alignItems: "center", paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: UI.border },
  drawerAvatar: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 21, backgroundColor: UI.mint },
  drawerAvatarText: { color: UI.primaryDark, fontSize: 14, fontWeight: "900" },
  drawerHeaderCopy: { flex: 1, minWidth: 0, marginLeft: 10 },
  drawerEyebrow: { color: UI.muted, fontSize: 8, fontWeight: "900" },
  drawerOrganization: { marginTop: 3, color: UI.text, fontSize: 16, fontWeight: "900" },
  drawerClose: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  drawerScroll: { flex: 1 },
  drawerContent: { paddingBottom: 10 },
  drawerSectionTitle: { marginTop: 15, marginBottom: 6, paddingHorizontal: 2, color: UI.text, fontSize: 13, fontWeight: "900" },
  drawerSectionCard: { overflow: "hidden", borderWidth: 1, borderColor: UI.border, borderRadius: 8, backgroundColor: UI.card },
  drawerFooter: { marginTop: 18, paddingTop: 14, borderTopWidth: 1, borderTopColor: UI.border },
  drawerItem: { minHeight: 58, marginHorizontal: 10, paddingVertical: 7, flexDirection: "row", alignItems: "center" },
  drawerItemBorder: { borderBottomWidth: 1, borderBottomColor: UI.border },
  drawerItemIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  drawerItemCopy: { flex: 1, minWidth: 0, marginLeft: 10, paddingRight: 6 },
  drawerItemTitle: { color: UI.text, fontSize: 12, fontWeight: "900" },
  drawerItemSubtitle: { marginTop: 2, color: UI.muted, fontSize: 9, fontWeight: "600" },
  pressed: { opacity: 0.82, transform: [{ scale: 0.985 }] },
});
