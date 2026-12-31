import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Image } from "expo-image";
import { File } from "expo-file-system";
import FormDateField from "../../src/components/FormDateField";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Archive, ArrowRight, BarChart3, Building2, CalendarDays, Check, CheckCircle2, ChevronDown, Download, Eye, FileDown, FileSpreadsheet, Funnel, Info, Phone, Plus, Receipt, Search, Share2, Upload, UserRound, Utensils, Users, Zap } from "lucide-react-native";
import * as XLSX from "xlsx";

import { getSystemDashboard } from "../../src/api/saasApi";
import { getRooms } from "../../src/api/roomApi";
import { addTenantRent, allocateTenantRent, createQuickTenant, createTenantInviteForForm, getRentDues, getRentSummary, getTenantRentQuote, getTenants, importTenantsFromSheet, updateTenantProfile } from "../../src/api/tenantApi";
import { filterVacanciesByType, formatTenantUnit, formatVacancyMeta, groupVacanciesByProperty, propertyTypeFromTenant, stackedPropertyLabel, unitTypeLabel } from "../../src/utils/unitLabels";
import { allowedUnitTypes, firstAllowedType, UNIT_TYPES } from "../../src/utils/subscriptionAccess";
import { documentStatusForTenant } from "../../src/utils/tenantDocuments";
import { useResponsive } from "../../src/utils/responsive";
import { hasCanteenFeature } from "../../src/utils/featureAccess";
import { colors } from "../../src/theme/colors";
import { systemColors, systemShadow } from "../../src/theme/systemTheme";

const S = systemColors;
const RENT_ACCENT = "#536DFE";
const RENT_TEAL = "#12B8A6";
const RENT_AMBER = "#F4A62A";

const FILTERS = ["All", "Needs payment", "Paid"];
const INITIAL_TENANT_RENDER_COUNT = 40;
const INITIAL_VACANCY_RENDER_COUNT = 60;

function monthKey(date) {
  return `${date.toLocaleString("en-US", { month: "short" })}-${String(date.getFullYear()).slice(-2)}`;
}

function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function cycleStartForMonth(tenant, date) {
  const joined = new Date(tenant.joiningDate || tenant.createdAt || date);
  if (Number.isNaN(joined.getTime())) return new Date(date.getFullYear(), date.getMonth(), 1);
  const savedFirstRent = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(tenant?.firstRentMonth || ""));
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const firstBillMonth = savedFirstRent
    ? (2000 + Number(savedFirstRent[2])) * 12 + monthNames.indexOf(savedFirstRent[1])
    : joined.getFullYear() * 12 + joined.getMonth() + (String(tenant?.firstRentStatus || "").trim() === "ADVANCE_PAID" ? 0 : 1);
  const currentCellMonth = date.getFullYear() * 12 + date.getMonth();
  const cycleIndex = currentCellMonth - firstBillMonth;
  if (cycleIndex < 0) {
    const day = Math.min(joined.getDate(), daysInMonth(date.getFullYear(), date.getMonth()));
    return new Date(date.getFullYear(), date.getMonth(), day);
  }
  const cycleStart = new Date(joined);
  cycleStart.setHours(0, 0, 0, 0);
  cycleStart.setMonth(cycleStart.getMonth() + cycleIndex);
  return cycleStart;
}

function isMonthBeforeJoining(tenant, date) {
  const joined = new Date(tenant.joiningDate || tenant.createdAt || date);
  if (Number.isNaN(joined.getTime())) return false;
  const monthEnd = new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
  return monthEnd < joined;
}

function isMonthBeforeFirstRent(tenant, date) {
  const joined = new Date(tenant?.joiningDate || tenant?.createdAt || date);
  if (Number.isNaN(joined.getTime())) return false;
  const savedFirstRent = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(tenant?.firstRentMonth || ""));
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const firstBillMonth = savedFirstRent
    ? (2000 + Number(savedFirstRent[2])) * 12 + monthNames.indexOf(savedFirstRent[1])
    : joined.getFullYear() * 12 + joined.getMonth() + (String(tenant?.firstRentStatus || "").trim() === "ADVANCE_PAID" ? 0 : 1);
  return date.getFullYear() * 12 + date.getMonth() < firstBillMonth;
}

function formatDayMonth(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  return `${date.getDate()} ${date.toLocaleString("en-US", { month: "short" })}`;
}

function formatMonthYear(date) {
  return `${date.toLocaleString("en-US", { month: "short" })} ${date.getFullYear()}`;
}

function rentPaymentRecords(rentEntry) {
  if (Array.isArray(rentEntry?.payments) && rentEntry.payments.length) return rentEntry.payments;
  const amount = Number(rentEntry?.rentAmount ?? rentEntry?.totalAmount ?? 0);
  return amount > 0 ? [{
    amount,
    date: rentEntry?.date || rentEntry?.createdAt,
    paymentMode: rentEntry?.paymentMode,
    receiptUrl: rentEntry?.receiptUrl,
    note: rentEntry?.note,
    utr: rentEntry?.utr,
  }] : [];
}

function rentDueMonthDate(item) {
  const cycleStart = item?.cycleStart ? new Date(item.cycleStart) : null;
  if (cycleStart && !Number.isNaN(cycleStart.getTime())) return cycleStart;
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(item?.month || ""));
  if (!match) return new Date(9999, 0, 1);
  return new Date(2000 + Number(match[2]), ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(match[1]), 1);
}

function rentDueMonthLabel(item) {
  const date = rentDueMonthDate(item);
  return item?.label || (date.getFullYear() < 9999 ? date.toLocaleString("en-IN", { month: "long", year: "numeric" }) : String(item?.month || "Rent month"));
}

function previewRentAllocation(months, amount) {
  let remaining = Math.max(0, Number(amount) || 0);
  return [...months].sort((a, b) => rentDueMonthDate(a) - rentDueMonthDate(b)).flatMap((month) => {
    if (remaining <= 0) return [];
    const outstanding = Math.max(0, Number(month.outstanding ?? month.balance ?? 0));
    const allocated = Math.min(remaining, outstanding);
    remaining -= allocated;
    return allocated > 0 ? [{ ...month, allocated }] : [];
  });
}

function currentRentCycleDates(tenant, now = new Date()) {
  const joined = new Date(tenant?.joiningDate || tenant?.createdAt || now);
  if (Number.isNaN(joined.getTime())) return null;
  const firstRent = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(tenant?.firstRentMonth || ""));
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const firstBillYM = firstRent
    ? (2000 + Number(firstRent[2])) * 12 + monthNames.indexOf(firstRent[1])
    : joined.getFullYear() * 12 + joined.getMonth() + (String(tenant?.firstRentStatus || "").trim() === "ADVANCE_PAID" ? 0 : 1);
  const nowYM = now.getFullYear() * 12 + now.getMonth();
  for (let ym = firstBillYM; ym <= nowYM + 1; ym += 1) {
    const year = Math.floor(ym / 12);
    const monthIndex = ym % 12;
    const start = cycleStartForMonth(tenant, new Date(year, monthIndex, 1));
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    if (start <= now && now < end) {
      return { current: new Date(year, monthIndex, 1), next: new Date(year, monthIndex + 1, 1) };
    }
  }
  return null;
}

function allocationCycleOption(tenant, date, summary, label) {
  if (!date) return null;
  const key = monthKey(date);
  const rent = (tenant?.rents || []).find((entry) => String(entry?.month || "") === key);
  const expected = Number(summary?.expected ?? tenant?.baseRent ?? tenant?.rentAmount ?? 0);
  const paid = Number(summary?.paid ?? rent?.rentAmount ?? rent?.totalAmount ?? 0);
  const outstanding = Math.max(Number(summary?.balance ?? expected - paid), 0);
  if (!outstanding) return null;
  const start = cycleStartForMonth(tenant, date);
  return {
    month: key,
    cycleStart: start,
    label: formatMonthYear(date),
    outstanding,
    isCurrentCycle: label === "current",
    isNextCycle: label === "next",
  };
}

function rentAllocationMonthsForAmount(dueMonths, currentCycle, nextCycle, amount) {
  const base = currentCycle ? [...dueMonths, currentCycle] : [...dueMonths];
  const uniqueBase = [...new Map(base.map((month) => [month.month || month.key, month])).values()];
  const baseTotal = uniqueBase.reduce((sum, month) => sum + Number(month.outstanding ?? month.balance ?? 0), 0);
  const months = Number(amount || 0) > baseTotal && nextCycle ? [...uniqueBase, nextCycle] : uniqueBase;
  return [...new Map(months.map((month) => [month.month || month.key, month])).values()]
    .sort((left, right) => rentDueMonthDate(left) - rentDueMonthDate(right));
}

function todayInputDate() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function money(value) {
  return `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;
}

function compactMoney(value) {
  return `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;
}

function monthStatusLabel(item) {
  if (item.status === "-") return "-";
  if (item.status === "Pending") return `Pending ${compactMoney(item.balance)}`;
  return `${item.status} ${item.statusDate}`;
}

function latestPaymentDate(rentEntry) {
  const payments = Array.isArray(rentEntry?.payments) ? rentEntry.payments : [];
  const dates = [
    ...payments.map((payment) => payment.date || payment.createdAt),
    rentEntry?.date,
    rentEntry?.createdAt,
  ].filter(Boolean).map((value) => new Date(value)).filter((date) => !Number.isNaN(date.getTime()));
  if (!dates.length) return null;
  return dates.sort((a, b) => b.getTime() - a.getTime())[0];
}

function tenantPhotoDocument(tenant) {
  const documents = Array.isArray(tenant?.documents) ? tenant.documents : [];
  let index = documents.findIndex((document) => {
    const label = `${document?.relation || ""} ${document?.fileName || ""} ${document?.storedName || ""}`.toLowerCase();
    return document?.url && (label.includes("photo") || label.includes("selfie") || label.includes("photograph"));
  });
  if (index < 0) index = documents.findIndex((document) => document?.url && String(document?.contentType || "").toLowerCase().startsWith("image/"));
  return index < 0 ? null : { document: documents[index], index };
}

function tenantPhotoUrl(tenant) {
  return tenantPhotoDocument(tenant)?.document?.url || "";
}

function normalizedPhotoTransform(value) {
  const transform = value?.photoTransform || value?.transform || value || {};
  const rotate = Number(transform?.rotate) || 0;
  return { rotate: ((rotate % 360) + 360) % 360, flipX: Boolean(transform?.flipX), flipY: Boolean(transform?.flipY) };
}

function photoTransformStyle(value) {
  const transform = normalizedPhotoTransform(value);
  return { transform: [{ rotate: `${transform.rotate}deg` }, { scaleX: transform.flipX ? -1 : 1 }, { scaleY: transform.flipY ? -1 : 1 }] };
}

function paymentCycleLabel(tenant) {
  return tenant.firstRentStatus === "ADVANCE_PAID" ? "Advance paid" : "Normal cycle";
}

function tenantUnitBadgeLabel(tenant) {
  const type = propertyTypeFromTenant(tenant);
  const unitNo = tenant?.roomNo || "-";
  if (type === "shop") return `Shop ${unitNo}`;
  if (type === "room") return `Rental room ${unitNo}`;
  return `Room ${unitNo}${tenant?.bedNo ? ` | Bed ${tenant.bedNo}` : ""}`;
}

function toDisplayName(value) {
  return String(value || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function rentMonthStatus(summary, tenant, month) {
  const rentEntry = (tenant.rents || []).find((rent) => rent.month === month.key);
  const beforeJoining = isMonthBeforeJoining(tenant, month.date) || isMonthBeforeFirstRent(tenant, month.date);
  const rentExpected = Number(summary?.expected ?? tenant.baseRent ?? 0);
  const totalExpected = Number(summary?.totalExpected ?? rentExpected);
  const paid = Number(summary?.totalPaid ?? summary?.paid ?? rentEntry?.totalAmount ?? rentEntry?.rentAmount ?? 0);
  const balance = Math.max(totalExpected - paid, 0);
  const startDate = cycleStartForMonth(tenant, month.date);
  const endDate = new Date(startDate);
  endDate.setMonth(endDate.getMonth() + 1);
  const paymentDate = latestPaymentDate(rentEntry);
  const now = new Date();
  const cycleStarted = startDate <= now;

  // For normal cycles, rent is only due after the cycle completes (endDate passes)
  const isAdvancePaid = String(tenant.firstRentStatus || "").trim() === "ADVANCE_PAID";
  const cycleCompleted = endDate <= now;
  
  const status = beforeJoining
    ? "-"
    : totalExpected <= 0 && paid <= 0
    ? "Upcoming"
    : paid >= totalExpected && totalExpected > 0
      ? "Paid"
      : paid > 0
        ? "Pending"
        : month.offset > 0 || !cycleStarted
          ? "Upcoming"
          : !isAdvancePaid && !cycleCompleted
            ? "Upcoming"
            : "Due";
  const statusDate = status === "-" ? "" : status === "Paid" && paymentDate ? formatDayMonth(paymentDate) : formatDayMonth(startDate);
  return {
    expected: rentExpected,
    totalExpected,
    paid,
    balance,
    status,
    statusDate,
    monthLabel: formatMonthYear(month.date),
    rangeText: status === "-" ? "-" : `${formatDayMonth(startDate)} - ${formatDayMonth(endDate)}`,
  };
}

function isActiveTenant(tenant) {
  if (!tenant.leaveDate) return true;
  const leaveDate = new Date(tenant.leaveDate);
  if (Number.isNaN(leaveDate.getTime())) return true;
  leaveDate.setHours(23, 59, 59, 999);
  return leaveDate > new Date();
}

function scheduledLeaveLabel(tenant) {
  if (!tenant?.leaveDate) return "";
  const leaveDate = new Date(tenant.leaveDate);
  if (Number.isNaN(leaveDate.getTime())) return "";
  const endOfLeaveDate = new Date(leaveDate);
  endOfLeaveDate.setHours(23, 59, 59, 999);
  if (endOfLeaveDate <= new Date()) return "";
  return `Leave on ${leaveDate.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`;
}

function isTenantInYear(tenant, year) {
  const start = new Date(year, 0, 1);
  const end = new Date(year, 11, 31, 23, 59, 59, 999);
  const joiningDate = tenant?.joiningDate ? new Date(tenant.joiningDate) : tenant?.createdAt ? new Date(tenant.createdAt) : null;
  const leaveDate = tenant?.leaveDate ? new Date(tenant.leaveDate) : null;

  if (joiningDate && !Number.isNaN(joiningDate.getTime()) && joiningDate > end) return false;
  if (leaveDate && !Number.isNaN(leaveDate.getTime()) && leaveDate < start) return false;
  return true;
}

function buildVacancies(units, tenants) {
  const activeTenants = tenants.filter(isActiveTenant);
  const isOccupied = (unit, bed) => activeTenants.some((tenant) => {
    const sameUnit = tenant.roomId
      ? String(tenant.roomId) === String(unit._id)
      : String(tenant.category || "") === String(unit.category || "") &&
        String(tenant.wingName || "") === String(unit.wingName || "") &&
        String(tenant.roomNo || "") === String(unit.roomNo || "");
    if (!sameUnit) return false;
    return unit.propertyType === "bed" ? String(tenant.bedNo || "") === String(bed.bedNo || "") : true;
  });

  return units.flatMap((unit) => {
    const beds = Array.isArray(unit.beds) ? unit.beds : [];
    if (unit.propertyType === "bed") {
      return beds.filter((bed) => !isOccupied(unit, bed)).map((bed) => ({ unit, bed }));
    }
    const primaryBed = beds[0];
    return primaryBed && !isOccupied(unit, primaryBed) ? [{ unit, bed: primaryBed }] : [];
  });
}

function importColumnRows(type) {
  const row = {
    name: type === "shop" ? "Tenant name" : "Full Name",
    phoneNo: "10 digit mobile",
    joiningDate: "YYYY-MM-DD",
    depositAmount: "Number",
    firstRentStatus: "Advance paid / Normal cycle",
    category: "Property/Building name",
    wingName: "Optional wing/block",
    floorNo: "Floor",
    [type === "shop" ? "shopNumber" : "roomNo"]: type === "shop" ? "Shop number" : "Room number",
    baseRent: "Leave blank to use current unit rent",
    address: "Optional",
    pincode: "Optional",
    city: "Optional",
    state: "Optional",
    nearbyPlace: "Optional",
    relative1Name: "Optional",
    relative1Phone: "Optional",
    relative2Name: "Optional",
    relative2Phone: "Optional",
  };

  if (type === "bed") {
    row.bedNo = "Bed number";
    row.hasCanteen = "Yes/No";
  } else if (type === "room") {
    row.flatType = "Required if your residential room uses a flat type";
    row.familyMembers = "Optional";
  } else {
    row.shopName = "Shop name";
    row.shopBusiness = "Shop business";
    row.companyAddress = "Company / business address";
  }

  return [row];
}

function importSampleRows(type) {
  if (type === "room") {
    return [{
      name: "Amit Patil",
      phoneNo: "9876543210",
      joiningDate: "2026-08-25",
      depositAmount: 15000,
      firstRentStatus: "Normal cycle",
      category: "Sai Residency",
      wingName: "A",
      floorNo: "1",
      flatType: "1 BHK",
      roomNo: "101",
      baseRent: 9500,
      address: "Nigdi, Pune",
      pincode: "411044",
      city: "Pune",
      state: "Maharashtra",
      nearbyPlace: "Nigdi",
      familyMembers: 3,
      relative1Name: "Priya Patil",
      relative1Phone: "9988776655",
    }];
  }

  if (type === "shop") {
    return [{
      name: "Neha Traders",
      phoneNo: "9123456780",
      joiningDate: "2026-08-25",
      depositAmount: 30000,
      firstRentStatus: "Advance paid",
      category: "Market Plaza",
      wingName: "A",
      floorNo: "Ground",
      shopNumber: "S-12",
      baseRent: 18000,
      address: "Chakan, Pune",
      pincode: "410501",
      city: "Pune",
      state: "Maharashtra",
      nearbyPlace: "Chakan",
      shopName: "Neha Traders",
      shopBusiness: "Grocery",
      companyAddress: "Market Plaza, Chakan",
    }];
  }

  return [{
    name: "Rahul Sharma",
    phoneNo: "9876543210",
    joiningDate: "2026-08-25",
    depositAmount: 10000,
    firstRentStatus: "Normal cycle",
    category: "Boys Hostel A",
    wingName: "A",
    floorNo: "2",
    roomNo: "205",
    bedNo: "B2",
    baseRent: 5500,
    address: "Pimpri, Pune",
    pincode: "411018",
    city: "Pune",
    state: "Maharashtra",
    nearbyPlace: "Pimpri",
    hasCanteen: "Yes",
    relative1Name: "Suresh Sharma",
    relative1Phone: "9988776655",
  }];
}

  function importInstructions(type) {
    const lines = [
      { step: "1", instruction: `Use this sheet only for ${type === "bed" ? "hostel beds" : type === "room" ? "residential rooms" : "commercial shops"}.` },
      { step: "2", instruction: "Do not change the column names in the first row." },
      { step: "3", instruction: "Phone number should be exactly 10 digits." },
      { step: "4", instruction: "Joining date format should be YYYY-MM-DD." },
      { step: "5", instruction: "Payment cycle should be Advance paid or Normal cycle." },
      { step: "6", instruction: "If you use wings or blocks, fill the same wing name from the saved unit." },
    ];
    if (type === "room") {
      lines.push({ step: "7", instruction: "For residential rooms, keep the same flat type as the saved unit." });
      lines.push({ step: "8", instruction: "The room/bed/shop must already exist in your system before import." });
      return lines;
    }
    lines.push({ step: "7", instruction: "The room/bed/shop must already exist in your system before import." });
    return lines;
  }

function importFileName(type) {
  if (type === "room") return "tenant-import-template-residential-rooms.xlsx";
  if (type === "shop") return "tenant-import-template-commercial-shops.xlsx";
  return "tenant-import-template-hostel-beds.xlsx";
}

function typeDisplayName(type) {
  if (type === "room") return "Residential rooms";
  if (type === "shop") return "Commercial shops";
  return "Hostel beds";
}

function availableYearOptions(currentYear, selectedYear, tenants = []) {
  const joinedYears = tenants
    .map((tenant) => new Date(tenant.joiningDate || tenant.createdAt || "").getFullYear())
    .filter((year) => Number.isFinite(year) && year >= 1900 && year <= currentYear);
  const firstYear = Math.min(currentYear - 10, selectedYear, ...(joinedYears.length ? joinedYears : [currentYear - 10]));
  return Array.from({ length: currentYear + 20 - firstYear + 1 }, (_, index) => firstYear + index);
}

export default function TenantsScreen() {
  const router = useRouter();
  const openTrackerRoute = useCallback((pathname, params) => {
    requestAnimationFrame(() => {
      router.push(params ? { pathname, params } : pathname);
    });
  }, [router]);
  const responsive = useResponsive();
  const { width: windowWidth } = useWindowDimensions();
  const params = useLocalSearchParams();
  const initialType = Array.isArray(params.type) ? params.type[0] : params.type;
  const initialTab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const [tenants, setTenants] = useState([]);
  const [unitRecords, setUnitRecords] = useState([]);
  const [vacancies, setVacancies] = useState([]);
  const [dues, setDues] = useState({ totalDue: 0, tenants: [] });
  const [unitAccess, setUnitAccess] = useState(null);
  const [canteenEnabled, setCanteenEnabled] = useState(false);
  const [activeType, setActiveType] = useState(["bed", "room", "shop"].includes(initialType) ? initialType : "bed");
  const [activeTab, setActiveTab] = useState(["vacant", "quick"].includes(initialTab) ? initialTab : "tenants");
  const [showTrackerActions, setShowTrackerActions] = useState(false);
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [showLocationFilters, setShowLocationFilters] = useState(false);
  const [summaryModal, setSummaryModal] = useState("");
  const [rentModal, setRentModal] = useState(null);
  const [rentModalQuote, setRentModalQuote] = useState(null);
  const [rentModalQuoteLoading, setRentModalQuoteLoading] = useState(false);
  const [rentModalAmount, setRentModalAmount] = useState("");
  const rentModalAmountEdited = useRef(false);
  const [rentModalCanteenAmount, setRentModalCanteenAmount] = useState("");
  const [rentModalDate, setRentModalDate] = useState(todayInputDate());
  const [rentModalMonth, setRentModalMonth] = useState("");
  const [rentModalMode, setRentModalMode] = useState("Cash");
  const [rentModalUpdateMode, setRentModalUpdateMode] = useState("add");
  const [rentModalDiscount, setRentModalDiscount] = useState("0");
  const [rentModalUtr, setRentModalUtr] = useState("");
  const [rentModalNote, setRentModalNote] = useState("");
  const [rentModalReceiptUrl, setRentModalReceiptUrl] = useState("");
  const [rentModalError, setRentModalError] = useState("");
  const [rentModalSaving, setRentModalSaving] = useState(false);
  const [allocationTenant, setAllocationTenant] = useState(null);
  const [allocationDueMonths, setAllocationDueMonths] = useState([]);
  const [allocationTotalDue, setAllocationTotalDue] = useState(0);
  const [allocationCurrentCycle, setAllocationCurrentCycle] = useState(null);
  const [allocationNextCycle, setAllocationNextCycle] = useState(null);
  const [allocationCyclesLoading, setAllocationCyclesLoading] = useState(false);
  const allocationCyclesRequest = useRef(0);
  const [allocationAmount, setAllocationAmount] = useState("");
  const [allocationDate, setAllocationDate] = useState(todayInputDate());
  const [allocationPaymentMode, setAllocationPaymentMode] = useState("Cash");
  const [allocationUtr, setAllocationUtr] = useState("");
  const [allocationError, setAllocationError] = useState("");
  const [allocationSaving, setAllocationSaving] = useState(false);
  const [allocationAllowAdvance, setAllocationAllowAdvance] = useState(false);
  const [photoEditorTenant, setPhotoEditorTenant] = useState(null);
  const [photoEditorTransform, setPhotoEditorTransform] = useState({ rotate: 0, flipX: false, flipY: false });
  const [photoEditorSaving, setPhotoEditorSaving] = useState(false);
  const [photoEditorError, setPhotoEditorError] = useState("");
  const [selectedBuilding, setSelectedBuilding] = useState("");
  const [selectedWing, setSelectedWing] = useState("");
  const [selectedFloor, setSelectedFloor] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sharingTenantId, setSharingTenantId] = useState("");
  const [templateType, setTemplateType] = useState("");
  const [importingType, setImportingType] = useState("");
  const [importModalVisible, setImportModalVisible] = useState(false);
  const [importModalStep, setImportModalStep] = useState(1);
  const [importType, setImportType] = useState("bed");
  const [showImportSample, setShowImportSample] = useState(false);
  const [importSelectedFile, setImportSelectedFile] = useState(null);
  const [importRows, setImportRows] = useState([]);
  const [importError, setImportError] = useState("");
  const [importFileLoading, setImportFileLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [quickModalVisible, setQuickModalVisible] = useState(false);
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState("");
  const [quickEditing, setQuickEditing] = useState(null);
  const [quickTypeDropdownOpen, setQuickTypeDropdownOpen] = useState(false);
  const [assigningQuickTenant, setAssigningQuickTenant] = useState(null);
  const [quickDraft, setQuickDraft] = useState({ name: "", phoneNo: "", joiningDate: todayInputDate(), depositAmount: "", rentAmount: "", firstRentStatus: "NOT_PAID", pincode: "", nearbyPlace: "", city: "", state: "", address: "" });
  const [quickPinLookupStatus, setQuickPinLookupStatus] = useState("idle");
  const [visibleTenantCount, setVisibleTenantCount] = useState(INITIAL_TENANT_RENDER_COUNT);
  const [visibleVacancyCount, setVisibleVacancyCount] = useState(INITIAL_VACANCY_RENDER_COUNT);
  const [rentSummary, setRentSummary] = useState(new Map());
  const [rentSummaryByMonth, setRentSummaryByMonth] = useState(new Map());
  const [yearDropdownAnchor, setYearDropdownAnchor] = useState("");
  const yearDropdownFilterRef = useRef(null);
  const yearDropdownNavigatorRef = useRef(null);
  const todayMonth = useMemo(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1), []);
  const currentYear = todayMonth.getFullYear();
  const currentMonthIndex = todayMonth.getMonth();
  const currentCalendarMonthKey = monthKey(todayMonth);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const rentMonths = useMemo(
    () =>
      // Keep January of the following year in the same horizontal strip so
      // tenants can continue scrolling past December without changing filters.
      Array.from({ length: 13 }, (_, index) => {
        const date = new Date(selectedYear, index, 1);
        return {
          label: selectedYear === currentYear && index === currentMonthIndex ? "Current" : "",
          key: monthKey(date),
          date,
          offset: (date.getFullYear() - currentYear) * 12 + date.getMonth() - currentMonthIndex,
        };
      }),
    [currentMonthIndex, currentYear, selectedYear]
  );
  const key = monthKey(new Date(selectedYear, currentMonthIndex, 1));
  const monthCardWidth = useMemo(() => {
    const horizontalPadding = 32;
    const availableWidth = Math.min(windowWidth - horizontalPadding, 760 - horizontalPadding);
    return Math.max(Math.floor(availableWidth / 3), 96);
  }, [windowWidth]);
  const monthScrollOffset = selectedYear === currentYear ? monthCardWidth * Math.max(currentMonthIndex - 1, 0) : 0;
  const yearOptions = useMemo(() => availableYearOptions(currentYear, selectedYear, tenants), [currentYear, selectedYear, tenants]);

  function openYearFilter(anchor) {
    setYearDropdownAnchor((current) => current === anchor ? "" : anchor);
  }

  function selectRentYear(year) {
    setSelectedYear(year);
    setYearDropdownAnchor("");
  }

  function chooseLocationFilter(label, value, options, onSelect) {
    Alert.alert(`Filter by ${label.toLowerCase()}`, `Choose a ${label.toLowerCase()} or show all.`, [
      { text: `All ${label.toLowerCase()}s`, onPress: () => onSelect("") },
      ...options.map((option) => ({ text: option === value ? `${option} (Selected)` : option, onPress: () => onSelect(option) })),
      { text: "Cancel", style: "cancel" },
    ]);
  }

  const loadTenants = useCallback(async () => {
    try {
      setError("");
      const summaryMonthKeys = [...new Set([...rentMonths.map((month) => month.key), currentCalendarMonthKey])];
      const [data, units, dueData, summaryResponses, dashboardData] = await Promise.all([
        getTenants(),
        getRooms(),
        getRentDues(),
        Promise.all(summaryMonthKeys.map((month) => getRentSummary(month).then((summary) => [month, summary]))),
        getSystemDashboard(),
      ]);
      const tenantList = Array.isArray(data) ? data : [];
      const unitList = Array.isArray(units) ? units : [];
      setTenants(tenantList);
      setUnitRecords(unitList);
      setVacancies(buildVacancies(unitList, tenantList));
      setDues(dueData);
      const summaryByMonth = new Map(summaryResponses.map(([month, summary]) => [month, new Map((summary.rows || []).map((row) => [String(row.tenantId), row]))]));
      setRentSummaryByMonth(summaryByMonth);
      setRentSummary(summaryByMonth.get(key) || new Map());
      setUnitAccess(dashboardData?.units || dashboardData);
      setCanteenEnabled(hasCanteenFeature(dashboardData));
      setActiveType((current) => {
        const requested = ["bed", "room", "shop"].includes(initialType) ? initialType : current;
        return allowedUnitTypes(dashboardData?.units || dashboardData).some((type) => type.value === requested) ? requested : firstAllowedType(dashboardData?.units || dashboardData);
      });
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load tenants.");
    } finally {
      setLoading(false);
    }
  }, [currentCalendarMonthKey, initialType, key, rentMonths]);

  useFocusEffect(useCallback(() => {
    if (initialTab === "vacant") setActiveTab("vacant");
    if (initialTab === "quick") setActiveTab("quick");
    if (initialTab === "tenants") setActiveTab("tenants");
    loadTenants();
  }, [initialTab, loadTenants]));

  useEffect(() => {
    let active = true;
    const pincode = String(quickDraft.pincode || "").trim();
    if (!quickModalVisible || !/^\d{6}$/.test(pincode)) {
      setQuickPinLookupStatus("idle");
      return () => { active = false; };
    }
    setQuickPinLookupStatus("loading");
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`https://api.postalpincode.in/pincode/${pincode}`);
        if (!response.ok) throw new Error("PIN lookup failed");
        const payload = await response.json();
        const result = Array.isArray(payload) ? payload[0] : null;
        const offices = Array.isArray(result?.PostOffice) ? result.PostOffice : [];
        const office = offices.find((item) => item?.DeliveryStatus === "Delivery") || offices[0];
        if (!office || String(result?.Status || "").toLowerCase() !== "success") throw new Error("PIN code details not found");
        if (!active) return;
        setQuickDraft((current) => String(current.pincode || "").trim() !== pincode ? current : ({
          ...current,
          nearbyPlace: office.Name || current.nearbyPlace,
          city: office.District || office.Name || current.city,
          state: office.State || current.state,
        }));
        setQuickPinLookupStatus("success");
      } catch (_error) {
        if (active) setQuickPinLookupStatus("error");
      }
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [quickDraft.pincode, quickModalVisible]);

  const unassignedTenants = useMemo(() => tenants
    .filter((tenant) => tenant.intakeStatus === "pending_tenant" && (activeType === "all" || propertyTypeFromTenant(tenant) === activeType))
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""))), [activeType, tenants]);

  function openQuickAdd(tenant = null) {
    setQuickError("");
    setQuickEditing(tenant);
    setQuickTypeDropdownOpen(false);
    setQuickDraft(tenant ? {
      propertyType: propertyTypeFromTenant(tenant),
      name: tenant.name || "",
      phoneNo: String(tenant.phoneNo || "").replace(/\D/g, "").slice(0, 10),
      joiningDate: tenant.joiningDate ? new Date(tenant.joiningDate).toISOString().slice(0, 10) : "",
      depositAmount: String(tenant.depositAmount ?? ""),
      rentAmount: String(tenant.baseRent ?? tenant.rentAmount ?? ""),
      firstRentStatus: ["ADVANCE_PAID", "NOT_PAID"].includes(tenant.firstRentStatus) ? tenant.firstRentStatus : "NOT_PAID",
      pincode: tenant.pincode || "",
      nearbyPlace: tenant.nearbyPlace || "",
      city: tenant.city || "",
      state: tenant.state || "",
      address: tenant.address || "",
    } : { propertyType: activeType === "all" ? firstAllowedType(unitAccess) : activeType, name: "", phoneNo: "", joiningDate: todayInputDate(), depositAmount: "", rentAmount: "", firstRentStatus: "NOT_PAID", pincode: "", nearbyPlace: "", city: "", state: "", address: "" });
    setQuickPinLookupStatus("idle");
    setQuickModalVisible(true);
  }

  async function saveQuickTenant() {
    const selectedType = UNIT_TYPES.some((type) => type.value === quickDraft.propertyType) ? quickDraft.propertyType : activeType === "all" ? firstAllowedType(unitAccess) : activeType;
    const phoneNo = String(quickDraft.phoneNo || "").replace(/\D/g, "");
    const depositAmount = Number(quickDraft.depositAmount);
    const rentAmount = Number(quickDraft.rentAmount);
    if (!String(quickDraft.name || "").trim()) return setQuickError("Enter the tenant name.");
    if (!/^\d{10}$/.test(phoneNo)) return setQuickError("Enter a valid 10-digit mobile number.");
    if (!quickDraft.joiningDate) return setQuickError("Select the joining date.");
    if (quickDraft.depositAmount === "" || !Number.isFinite(depositAmount) || depositAmount < 0) return setQuickError("Enter a valid deposit amount (0 or more).");
    if (quickDraft.rentAmount === "" || !Number.isFinite(rentAmount) || rentAmount <= 0) return setQuickError("Enter a monthly rent greater than zero.");
    if (quickDraft.pincode && !/^\d{6}$/.test(quickDraft.pincode)) return setQuickError("Enter a valid 6-digit PIN code.");

    setQuickSaving(true);
    setQuickError("");
    try {
      const payload = {
        ...quickDraft,
        name: String(quickDraft.name).trim(),
        phoneNo,
        depositAmount,
        baseRent: rentAmount,
        rentAmount,
        propertyType: selectedType,
        intakeStatus: "pending_tenant",
      };
      if (quickEditing?._id) await updateTenantProfile(quickEditing._id, payload);
      else await createQuickTenant(payload);
      setQuickModalVisible(false);
      setQuickEditing(null);
      setQuickTypeDropdownOpen(false);
      setActiveType(selectedType);
      setActiveTab("quick");
      await loadTenants();
    } catch (err) {
      setQuickError(err.response?.data?.message || "Could not save tenant details. Please try again.");
    } finally {
      setQuickSaving(false);
    }
  }

  async function assignQuickTenantToVacancy(vacancy) {
    if (!assigningQuickTenant || !vacancy?.unit) return;
    const destinationType = propertyTypeFromTenant(vacancy.unit);
    const savedRent = Number(assigningQuickTenant.baseRent ?? assigningQuickTenant.rentAmount ?? 0);
    const rent = Number.isFinite(savedRent) && savedRent > 0 ? savedRent : Number(vacancy.bed?.price || 0);
    try {
      setQuickSaving(true);
      await updateTenantProfile(assigningQuickTenant._id, {
        propertyType: destinationType,
        roomId: vacancy.unit._id,
        category: vacancy.unit.category || "",
        wingName: vacancy.unit.wingName || "",
        floorNo: vacancy.unit.floorNo || "",
        roomNo: vacancy.unit.roomNo || "",
        bedNo: destinationType === "bed" ? vacancy.bed?.bedNo || "" : destinationType === "shop" ? "SHOP-1" : "ROOM-1",
        baseRent: rent,
        rentAmount: rent,
        tenantRentOverride: true,
        intakeStatus: "submitted",
      });
      setAssigningQuickTenant(null);
      setActiveTab("quick");
      await loadTenants();
    } catch (err) {
      Alert.alert("Unable to assign unit", err.response?.data?.message || "Please refresh the vacancy list and try again.");
    } finally {
      setQuickSaving(false);
    }
  }

  async function exportTenants() {
    try {
      setExporting(true);
      const headers = ["SrNo", "Name", "Phone", "JoiningDate", "Category", "WingName", "FlatType", "RoomNo", "FloorNo", "BedNo", "DepositAmount", "Address", "RelativeAddress1", "RelativeAddress2", "CompanyAddress", "DateOfJoiningCollege", "DOB"];
      const rows = tenants.filter((tenant) => isActiveTenant(tenant) && tenant.intakeStatus !== "pending_tenant" && (activeType === "all" || propertyTypeFromTenant(tenant) === activeType)).map((tenant) => [tenant.srNo ?? "", tenant.name ?? "", tenant.phoneNo ?? "", tenant.joiningDate ?? "", tenant.category ?? "", tenant.wingName ?? "", tenant.flatType ?? "", tenant.roomNo ?? "", tenant.floorNo ?? "", tenant.bedNo ?? "", tenant.depositAmount ?? "", tenant.address ?? "", tenant.relativeAddress1 ?? "", tenant.relativeAddress2 ?? "", tenant.companyAddress ?? "", tenant.dateOfJoiningCollege ?? "", tenant.dob ?? ""]);
      const sheet = XLSX.utils.aoa_to_sheet([["Tenant Summary Report"], [`Generated on ${new Date().toLocaleString("en-IN")}`], [], headers, ...rows]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, "Tenants");
      const fileName = `tenant_data_${activeType === "all" ? "all" : activeType}.xlsx`;
      if (Platform.OS === "web") {
        const blob = new Blob([XLSX.write(workbook, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        const url = URL.createObjectURL(blob);
        const anchor = globalThis.document.createElement("a");
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
        URL.revokeObjectURL(url);
      } else {
        const base64 = XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
        const uri = `${FileSystem.cacheDirectory}${fileName}`;
        await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
        await Sharing.shareAsync(uri, { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", dialogTitle: "Export tenant list", UTI: "org.openxmlformats.spreadsheetml.sheet" });
      }
    } catch (err) {
      Alert.alert("Unable to export tenants", err.message || "Please try again.");
    } finally {
      setExporting(false);
    }
  }

  const tenantRows = useMemo(() => {
    const dueMap = new Map((dues.tenants || []).map((item) => [String(item.tenantId), item]));
    return tenants.filter((tenant) => isActiveTenant(tenant) && tenant.intakeStatus !== "pending_tenant").map((tenant) => {
      const awaitingForm = false;
      const monthSummary = rentSummary.get(String(tenant._id));
      const rentEntry = (tenant.rents || []).find((rent) => rent.month === key);
      const expected = awaitingForm ? 0 : Number(monthSummary?.totalExpected ?? monthSummary?.expected ?? tenant.baseRent ?? 0);
      const paid = Number(monthSummary?.totalPaid ?? monthSummary?.paid ?? rentEntry?.totalAmount ?? rentEntry?.rentAmount ?? 0);
      const balance = Math.max(expected - paid, 0);
      const dueInfo = dueMap.get(String(tenant._id));
      const overdue = Number(dueInfo?.totalDue || 0);

      // The due endpoint only includes rent cycles that are due under the
      // tenant's payment-cycle rules. Do not add an unfinished current cycle.
      const totalDue = overdue;

      const dueMonths = Array.isArray(dueInfo?.dueMonths) ? dueInfo.dueMonths : [];
      const docStatus = documentStatusForTenant(tenant);
      return {
        tenant,
        expected,
        paid,
        balance,
        overdue,
        totalDue,
        dueMonths,
        awaitingForm,
        docStatus,
        needsPayment: !awaitingForm && totalDue > 0,
      };
    });
  }, [dues.tenants, key, rentSummary, tenants]);

  const tenantTypes = useMemo(() => allowedUnitTypes(unitAccess).map((type) => ({
    ...type,
  })), [unitAccess]);
  const typeRows = useMemo(() => activeType === "all" ? tenantRows : tenantRows.filter(({ tenant }) => propertyTypeFromTenant(tenant) === activeType), [activeType, tenantRows]);
  const vacantRows = useMemo(() => filterVacanciesByType(vacancies, activeType), [activeType, vacancies]);
  const buildingOptions = useMemo(() => [...new Set(typeRows.map(({ tenant }) => String(tenant.category || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [typeRows]);
  const wingOptions = useMemo(() => [...new Set(typeRows.filter(({ tenant }) => !selectedBuilding || tenant.category === selectedBuilding).map(({ tenant }) => String(tenant.wingName || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [selectedBuilding, typeRows]);
  const floorOptions = useMemo(() => [...new Set(typeRows.filter(({ tenant }) => (!selectedBuilding || tenant.category === selectedBuilding) && (!selectedWing || tenant.wingName === selectedWing)).map(({ tenant }) => String(tenant.floorNo || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [selectedBuilding, selectedWing, typeRows]);

  useEffect(() => {
    setVisibleTenantCount(INITIAL_TENANT_RENDER_COUNT);
  }, [activeType, filter, query, selectedBuilding, selectedFloor, selectedWing]);

  useEffect(() => {
    setVisibleVacancyCount(INITIAL_VACANCY_RENDER_COUNT);
  }, [activeType]);

  const visibleTenants = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return typeRows
      .filter(({ tenant }) => isTenantInYear(tenant, selectedYear))
      .filter(({ tenant }) => !selectedBuilding || tenant.category === selectedBuilding)
      .filter(({ tenant }) => !selectedWing || tenant.wingName === selectedWing)
      .filter(({ tenant }) => !selectedFloor || tenant.floorNo === selectedFloor)
      .filter((row) => filter === "All" || (filter === "Needs payment" ? row.needsPayment : !row.needsPayment))
      .filter(({ tenant }) => {
        if (!needle) return true;
        const haystack = [
          tenant.name,
          tenant.phoneNo,
          tenant.roomNo,
          tenant.bedNo,
          tenant.category,
          tenant.floorNo,
          tenant.address,
          tenant.city,
          tenant.state,
          tenant.nearbyPlace,
          tenant.shopName,
          tenant.shopBusiness,
          tenant.companyAddress,
          tenant.relative1Name,
          tenant.relative1Phone,
          tenant.relative2Name,
          tenant.relative2Phone,
          formatTenantUnit(tenant),
        ]
          .map((value) => String(value || "").toLowerCase())
          .join(" ");
        return haystack.includes(needle);
      })
      .sort((a, b) => {
        const leftSrNo = Number(a?.tenant?.srNo || 0);
        const rightSrNo = Number(b?.tenant?.srNo || 0);
        if (leftSrNo !== rightSrNo) return leftSrNo - rightSrNo;
        return String(a?.tenant?.name || "").localeCompare(String(b?.tenant?.name || ""), undefined, { numeric: true });
      });
  }, [filter, query, selectedBuilding, selectedFloor, selectedWing, selectedYear, typeRows]);
  const pagedVisibleTenants = useMemo(() => visibleTenants.slice(0, visibleTenantCount), [visibleTenantCount, visibleTenants]);
  const groupedVisibleTenants = useMemo(() => {
    const groups = new Map();
    pagedVisibleTenants.forEach((row) => {
      const groupName = String(row?.tenant?.category || "Unassigned property").trim() || "Unassigned property";
      if (!groups.has(groupName)) groups.set(groupName, []);
      groups.get(groupName).push(row);
    });
    return Array.from(groups.entries())
      .sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true }))
      .map(([title, rows]) => {
        const wingGroups = new Map();
        rows.forEach((row) => {
          const wingName = String(row?.tenant?.wingName || "").trim();
          const key = wingName || "__no_wing__";
          if (!wingGroups.has(key)) wingGroups.set(key, []);
          wingGroups.get(key).push(row);
        });
        return {
          title,
          wingGroups: Array.from(wingGroups.entries()).map(([wingKey, wingRows]) => ({
            wingKey,
            wingLabel: wingKey === "__no_wing__" ? "" : `Wing ${wingKey}`,
            rows: wingRows.sort((left, right) => String(left.tenant.roomNo || "").localeCompare(String(right.tenant.roomNo || ""), undefined, { numeric: true }) || String(left.tenant.bedNo || "").localeCompare(String(right.tenant.bedNo || ""), undefined, { numeric: true })),
          })),
        };
      });
  }, [pagedVisibleTenants]);
  const pagedVacantRows = useMemo(() => vacantRows.slice(0, visibleVacancyCount), [vacantRows, visibleVacancyCount]);
  const groupedPagedVacantRows = useMemo(() => groupVacanciesByProperty(pagedVacantRows), [pagedVacantRows]);

  const typeDepositTotal = typeRows.reduce((sum, row) => sum + Number(row.tenant.depositAmount || 0), 0);
  const unitKey = (item, type = propertyTypeFromTenant(item)) => {
    const category = String(item?.category || item?.propertyLabel || "").trim().toLowerCase();
    const wing = String(item?.wingName || "").trim().toLowerCase();
    const room = String(item?.roomNo || "").trim().toLowerCase();
    if (!category && !room) return "";
    return [type, category, wing, room, ...(type === "bed" ? [String(item?.bedNo || "").trim().toLowerCase()] : [])].join("|");
  };
  const countDistinctUnits = (items, getItem) => new Set(items.map(getItem).map((item) => unitKey(item)).filter(Boolean)).size;
  const selectedTypeUnits = unitRecords.filter((unit) => activeType === "all" || propertyTypeFromTenant(unit) === activeType);
  const countSlotsOrUnits = (items) => items.reduce((sum, unit) => sum + (propertyTypeFromTenant(unit) === "bed" ? (Array.isArray(unit.beds) ? unit.beds.length : 0) : 0), 0)
    + countDistinctUnits(items.filter((unit) => propertyTypeFromTenant(unit) !== "bed"), (unit) => unit);
  const occupiedUnitCount = activeType === "bed"
    ? typeRows.length
    : activeType === "all"
      ? typeRows.reduce((sum, row) => sum + (propertyTypeFromTenant(row.tenant) === "bed" ? 1 : 0), 0) + countDistinctUnits(typeRows.filter(({ tenant }) => propertyTypeFromTenant(tenant) !== "bed"), ({ tenant }) => tenant)
      : countDistinctUnits(typeRows, ({ tenant }) => tenant);
  const vacantUnitCount = activeType === "bed"
    ? vacantRows.length
    : activeType === "all"
      ? vacantRows.reduce((sum, row) => sum + (propertyTypeFromTenant(row.unit) === "bed" ? 1 : 0), 0) + countDistinctUnits(vacantRows.filter(({ unit }) => propertyTypeFromTenant(unit) !== "bed"), ({ unit }) => unit)
      : countDistinctUnits(vacantRows, ({ unit }) => unit);
  const totalUnitCount = countSlotsOrUnits(selectedTypeUnits);
  const currentMonthSummary = rentSummaryByMonth.get(currentCalendarMonthKey) || new Map();
  const currentCalendarMonth = { key: currentCalendarMonthKey, date: todayMonth, offset: 0 };
  const pendingSummaryRows = useMemo(() => typeRows.filter(({ tenant, overdue }) => {
    const status = rentMonthStatus(currentMonthSummary.get(String(tenant._id)), tenant, currentCalendarMonth).status;
    return Number(overdue || 0) > 0 || status === "Due" || status === "Pending";
  }), [currentMonthSummary, currentCalendarMonthKey, typeRows]);
  const upcomingSummaryRows = useMemo(() => typeRows
    .filter(({ tenant }) => rentMonthStatus(currentMonthSummary.get(String(tenant._id)), tenant, currentCalendarMonth).status === "Upcoming")
    .map((row) => ({ ...row, month: currentCalendarMonth })), [currentMonthSummary, currentCalendarMonthKey, typeRows]);
  const canteenTenantRows = useMemo(() => activeType === "bed" && canteenEnabled
    ? typeRows.filter(({ tenant }) => tenant.hasCanteen === true || String(tenant.hasCanteen || "").trim().toLowerCase() === "yes" || String(tenant.canteen || "").trim().toLowerCase() === "yes")
    : [], [activeType, canteenEnabled, typeRows]);
  const canteenDueRows = useMemo(() => canteenTenantRows.flatMap(({ tenant }) =>
    (Array.isArray(tenant.canteenHistory) ? tenant.canteenHistory : [])
      .filter((entry) => Number(entry?.amount || 0) > 0 && String(entry?.status || "").trim().toLowerCase() === "due")
      .map((entry, index) => ({
        tenant,
        key: `${tenant._id}-${entry.month || index}`,
        month: entry.month || "-",
        amount: Number(entry.amount || 0),
        mealCount: Number(entry.mealCount || 0),
        status: entry.status || "Due",
      }))
  ), [canteenTenantRows]);
  const latestCanteenEntry = (tenant) => (Array.isArray(tenant.canteenHistory) ? tenant.canteenHistory : [])
    .slice()
    .sort((left, right) => String(right.month || "").localeCompare(String(left.month || "")))[0];
  const activeTypeLabel = activeType === "all" ? "All property types" : tenantTypes.find((item) => item.value === activeType)?.label || "Tenants";
  const trackerTitle = activeType === "all" ? "Rent & deposit tracker" : activeType === "bed" ? "Hostel tracker" : activeType === "room" ? "Residential room tracker" : "Commercial shop tracker";
  const navigatorMonthStart = selectedYear === currentYear ? Math.max(0, Math.min(currentMonthIndex - 1, 9)) : 0;
  const navigatorMonths = rentMonths.slice(navigatorMonthStart, navigatorMonthStart + 3);

  function openAdmissionForVacancy(vacancy) {
    openTrackerRoute("/tenant-admission", {
      type: propertyTypeFromTenant(vacancy?.unit),
      roomId: String(vacancy?.unit?._id || ""),
      roomNo: String(vacancy?.unit?.roomNo || ""),
      bedNo: String(vacancy?.bed?.bedNo || ""),
      returnTo: "/system/tenants",
    });
  }

  function openRentModal(tenant, month, rentSummaryItem = null) {
    const outstanding = Number(rentSummaryItem?.totalBalance ?? rentSummaryItem?.balance ?? 0);
    const expected = Number(rentSummaryItem?.totalExpected ?? rentSummaryItem?.expected ?? tenant?.baseRent ?? tenant?.rentAmount ?? 0);
    const monthMatch = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(month || ""));
    const monthIndex = monthMatch ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(monthMatch[1]) + 1 : new Date().getMonth() + 1;
    const year = monthMatch ? 2000 + Number(monthMatch[2]) : new Date().getFullYear();
    const existingRent = (tenant?.rents || []).find((rent) => String(rent?.month || "") === String(month || ""));
    setRentModal({ tenant, month, outstanding, expected, paid: Number(rentSummaryItem?.totalPaid ?? rentSummaryItem?.paid ?? existingRent?.totalAmount ?? existingRent?.rentAmount ?? 0) });
    setRentModalQuote(null);
    setRentModalCanteenAmount("");
    setRentModalAmount(String(outstanding || expected || ""));
    rentModalAmountEdited.current = false;
    setRentModalDate(todayInputDate());
    setRentModalMonth(`${year}-${String(monthIndex).padStart(2, "0")}`);
    setRentModalMode("Cash");
    setRentModalUpdateMode("add");
    setRentModalDiscount(String(Number(existingRent?.discountAmount || 0)));
    setRentModalUtr("");
    setRentModalNote("");
    setRentModalReceiptUrl("");
    setRentModalError("");
  }

  async function openRentAllocationModal(tenant, dueMonths = [], totalDue = 0) {
    if (!tenant?._id) return;
    const requestId = ++allocationCyclesRequest.current;
    const cycleDates = currentRentCycleDates(tenant);
    setAllocationTenant(tenant);
    setAllocationDueMonths([...dueMonths].filter((month) => Number(month?.outstanding ?? month?.balance ?? 0) > 0).sort((a, b) => rentDueMonthDate(a) - rentDueMonthDate(b)));
    setAllocationTotalDue(Math.max(0, Number(totalDue) || 0));
    setAllocationCurrentCycle(null);
    setAllocationNextCycle(null);
    setAllocationCyclesLoading(Boolean(cycleDates));
    setAllocationAmount("");
    setAllocationDate(todayInputDate());
    setAllocationPaymentMode("Cash");
    setAllocationUtr("");
    setAllocationError("");
    setAllocationAllowAdvance(false);
    if (!cycleDates) return;
    const cycleKeys = [cycleDates.current, cycleDates.next].map(monthKey);
    try {
      const summaries = await Promise.all(cycleKeys.map(async (month) => {
        try { return await getRentSummary(month); } catch { return null; }
      }));
      if (allocationCyclesRequest.current !== requestId) return;
      const getTenantSummary = (summary) => (summary?.rows || []).find((row) => String(row.tenantId) === String(tenant._id)) || null;
      setAllocationCurrentCycle(allocationCycleOption(tenant, cycleDates.current, getTenantSummary(summaries[0]), "current"));
      setAllocationNextCycle(allocationCycleOption(tenant, cycleDates.next, getTenantSummary(summaries[1]), "next"));
    } finally {
      if (allocationCyclesRequest.current === requestId) setAllocationCyclesLoading(false);
    }
  }

  async function saveRentAllocation() {
    if (!allocationTenant?._id || allocationSaving) return;
    const amount = Number(allocationAmount);
    if (!Number.isFinite(amount) || amount <= 0) return setAllocationError("Enter a payment amount greater than zero.");
    if (allocationCyclesLoading) return setAllocationError("Wait for rent cycle balances to finish loading.");
    if (amount > allocationAvailableTotal) return setAllocationError(`The amount exceeds the available balance across the due and following rent cycles. Maximum payment: ₹${allocationAvailableTotal.toLocaleString("en-IN")}.`);
    if (allocationNeedsAdvanceConfirmation && !allocationAllowAdvance) return setAllocationError("Confirm the advance rent amount before saving.");
    if (allocationPaymentMode === "Online" && !allocationUtr.trim()) return setAllocationError("Enter the online payment reference number.");
    setAllocationError("");
    setAllocationSaving(true);
    try {
      const result = await allocateTenantRent(String(allocationTenant._id), {
        amount,
        paymentDate: allocationDate,
        paymentMode: allocationPaymentMode,
        utr: allocationPaymentMode === "Online" ? allocationUtr.trim() : "",
        allocationMode: "oldest_due_first",
        allowNextCycleAdvance: allocationNeedsAdvanceConfirmation && allocationAllowAdvance,
      });
      const allocations = Array.isArray(result?.allocations) ? result.allocations : [];
      setAllocationTenant(null);
      await loadTenants();
      const allocationSummary = allocations.map((item) => `${item.month}: ${money(item.amount)}`).join("\n");
      Alert.alert("Rent payment recorded", allocationSummary || "Payment saved successfully.");
    } catch (error) {
      if (error.response?.status === 409 && error.response?.data?.requiresAdvanceConfirmation) {
        setAllocationAllowAdvance(false);
        setAllocationError("This amount is more than the due balance. Confirm to apply the remainder as advance rent.");
      } else {
        setAllocationError(error.response?.data?.message || "Unable to record this rent payment.");
      }
    } finally {
      setAllocationSaving(false);
    }
  }

  useEffect(() => {
    const tenantId = rentModal?.tenant?._id;
    const month = rentModal?.month;
    if (!tenantId || !month) {
      setRentModalQuote(null);
      setRentModalQuoteLoading(false);
      return undefined;
    }
    let active = true;
    setRentModalQuoteLoading(true);
    getTenantRentQuote(String(tenantId), String(month))
      .then((quote) => {
        if (!active) return;
        setRentModalQuote(quote);
        setRentModalAmount((current) => {
          if (rentModalAmountEdited.current) return current;
          const rentBalance = Number(quote?.balance ?? quote?.expected ?? 0);
          return String(rentBalance || "");
        });
      })
      .catch(() => { if (active) setRentModalQuote(null); })
      .finally(() => { if (active) setRentModalQuoteLoading(false); });
    return () => { active = false; };
  }, [rentModal?.tenant?._id, rentModal?.month]);

  function openLightBillFromRentModal() {
    const tenant = rentModal?.tenant;
    if (!tenant?._id || !tenant?.roomId) {
      setRentModalError("This tenant is not linked to a unit yet.");
      return;
    }
    const [year, monthNumber] = String(rentModalMonth || "").split("-").map(Number);
    const billingMonth = Number.isInteger(year) && Number.isInteger(monthNumber)
      ? `${new Date(year, monthNumber - 1, 1).toLocaleString("en-US", { month: "short" })}-${String(year).slice(-2)}`
      : rentModal.month;
    setRentModal(null);
    router.push({
      pathname: "/tenant-profile-light-bill",
      params: {
        billingMonth,
        unitId: String(tenant.roomId?._id || tenant.roomId),
        propertyType: propertyTypeFromTenant(tenant),
        returnTo: "/tenant-profile-payment",
        tenantId: String(tenant._id),
        rentReturnTo: `/system/tenants?type=${activeType}&tab=tenants`,
      },
    });
  }

  function openRentModalForMonth(tenant, monthKeyValue) {
    const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(monthKeyValue || ""));
    if (!match) return Alert.alert("Unable to open rent", "The selected rent month is invalid.");
    const monthIndex = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(match[1]);
    const date = new Date(2000 + Number(match[2]), monthIndex, 1);
    const month = { key: String(monthKeyValue), date, offset: (date.getFullYear() - currentYear) * 12 + date.getMonth() - currentMonthIndex };
    const summary = rentSummaryByMonth.get(month.key)?.get(String(tenant._id));
    openRentModal(tenant, month.key, rentMonthStatus(summary, tenant, month));
  }

  function updateRentModalMonth(value) {
    setRentModalMonth(value);
    const match = /^(\d{4})-(\d{2})$/.exec(String(value || ""));
    if (!match || !rentModal?.tenant) return;
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    if (monthIndex < 0 || monthIndex > 11) return;
    const date = new Date(year, monthIndex, 1);
    const keyValue = monthKey(date);
    const summary = rentSummaryByMonth.get(keyValue)?.get(String(rentModal.tenant._id));
    const status = rentMonthStatus(summary, rentModal.tenant, { key: keyValue, date, offset: (year - currentYear) * 12 + monthIndex - currentMonthIndex });
    setRentModal((current) => current ? { ...current, month: keyValue, expected: status.totalExpected, paid: status.paid, outstanding: status.balance } : current);
    setRentModalAmount(String(status.balance || status.totalExpected || ""));
    rentModalAmountEdited.current = false;
    setRentModalCanteenAmount("");
  }

  async function saveRentFromModal() {
    if (!rentModal?.tenant?._id) return;
    const amount = Number(rentModalAmount);
    if (!Number.isFinite(amount) || amount < 0) return setRentModalError("Enter a valid rent payment amount.");
    const paymentDate = new Date(`${rentModalDate}T00:00:00`);
    if (Number.isNaN(paymentDate.getTime())) return setRentModalError("Enter a valid payment date.");
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (paymentDate > today) return setRentModalError("Payment date cannot be in the future.");
    const [monthYear, monthNumber] = String(rentModalMonth || "").split("-").map(Number);
    if (!Number.isInteger(monthYear) || !Number.isInteger(monthNumber) || monthNumber < 1 || monthNumber > 12) return setRentModalError("Choose a valid rent month in YYYY-MM format.");
    const monthKeyValue = `${new Date(monthYear, monthNumber - 1, 1).toLocaleString("en-US", { month: "short" })}-${String(monthYear).slice(-2)}`;
    const discount = Math.max(0, Number(rentModalDiscount) || 0);
    const canteenAmount = Math.max(0, Number(rentModalCanteenAmount) || 0);
    if (amount + canteenAmount <= 0) return setRentModalError("Enter a payment amount greater than zero.");
    if (canteenAmount > 0 && rentModalUpdateMode === "replace") {
      return setRentModalError("Use Add to existing when collecting a canteen amount.");
    }
    try {
      setRentModalSaving(true);
      setRentModalError("");
      if (canteenAmount > 0) {
        const quote = rentModalQuote || await getTenantRentQuote(String(rentModal.tenant._id), monthKeyValue);
        const remainingRent = Math.max(Number(quote.expected || 0) + Number(quote.discount || 0) - discount - Number(quote.paid || 0), 0);
        const remainingCanteen = Math.max(Number(quote.canteen?.balance || 0), 0);
        if (amount < remainingRent) {
          setRentModalError("Pay the remaining rent first. Payments are applied to rent before canteen dues.");
          return;
        }
        if (canteenAmount > remainingCanteen) {
          setRentModalError("Canteen amount cannot exceed the canteen due for this month.");
          return;
        }
      }
      await addTenantRent(String(rentModal.tenant._id), {
        rentAmount: amount + canteenAmount,
        month: monthKeyValue,
        date: rentModalDate,
        paymentMode: rentModalMode,
        paymentDate: rentModalDate,
        rentUpdateMode: rentModalUpdateMode,
        canteenApplied: rentModal.tenant.hasCanteen === true || String(rentModal.tenant.hasCanteen || rentModal.tenant.canteen || "").toLowerCase() === "yes" ? "yes" : "no",
        discountAmount: discount,
        expectedRent: Math.max(Number(rentModalQuote?.expected ?? rentModal.expected) + Number(rentModalQuote?.discount || 0) - discount, 0) + (rentModalUpdateMode === "add" ? Number(rentModalQuote?.paid ?? rentModal.paid) : 0),
        utr: rentModalMode === "Online" ? rentModalUtr.trim() : "",
        note: rentModalNote.trim(),
        receiptUrl: rentModalReceiptUrl.trim(),
      });
      const name = toDisplayName(rentModal.tenant.name);
      setRentModal(null);
      await loadTenants();
      Alert.alert("Payment recorded", `Rent payment for ${name} was recorded.`);
    } catch (err) {
      setRentModalError(err.response?.data?.message || "Unable to record this rent payment.");
    } finally {
      setRentModalSaving(false);
    }
  }

  function openTenantPhotoEditor(tenant) {
    const photo = tenantPhotoDocument(tenant);
    if (!photo) return Alert.alert("Photo unavailable", "This tenant does not have a photo to reposition.");
    setPhotoEditorTenant(tenant);
    setPhotoEditorTransform(normalizedPhotoTransform(photo.document));
    setPhotoEditorError("");
  }

  async function saveTenantPhotoTransform() {
    if (!photoEditorTenant?._id || photoEditorSaving) return;
    const photo = tenantPhotoDocument(photoEditorTenant);
    if (!photo) return setPhotoEditorError("Tenant photo could not be found.");
    const transform = normalizedPhotoTransform(photoEditorTransform);
    const documents = (Array.isArray(photoEditorTenant.documents) ? photoEditorTenant.documents : []).map((document, index) => index === photo.index
      ? { ...document, transform, photoTransform: transform }
      : document);
    try {
      setPhotoEditorSaving(true);
      setPhotoEditorError("");
      await updateTenantProfile(String(photoEditorTenant._id), { documents });
      setTenants((current) => current.map((tenant) => String(tenant._id) === String(photoEditorTenant._id) ? { ...tenant, documents } : tenant));
      setPhotoEditorTenant(null);
    } catch (err) {
      setPhotoEditorError(err.response?.data?.message || "Unable to save photo positioning.");
    } finally {
      setPhotoEditorSaving(false);
    }
  }

  function openTenantProfile(tenant) {
    if (!tenant?._id) return Alert.alert("Unable to open profile", "This tenant record is missing its ID.");
    router.push({
      pathname: "/tenant-profile",
      params: { id: String(tenant._id), returnTo: `/system/tenants?type=${activeType}&tab=tenants` },
    });
  }

  async function reshareTenantForm(tenant) {
    try {
      setSharingTenantId(String(tenant._id));
      const result = await createTenantInviteForForm(tenant._id);
      if (!result?.url) throw new Error("Server did not return a share link.");
      await Share.share({
        title: "Tenant registration form",
        message: `Please update your tenant registration form using this secure link:\n${result.url}`,
        url: result.url,
      }, {
        dialogTitle: "Share tenant registration link",
      });
    } catch (err) {
      Alert.alert("Unable to share form", err.response?.data?.message || err.message || "Please try again.");
    } finally {
      setSharingTenantId("");
    }
  }

  async function downloadImportTemplate(type) {
    try {
      setTemplateType(type);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(importSampleRows(type)), "Tenants");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(importColumnRows(type)), "Columns");
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(importInstructions(type)), "Instructions");

      const fileName = importFileName(type);
      if (Platform.OS === "web") {
        const output = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
        const blob = new Blob([output], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        const url = URL.createObjectURL(blob);
        const anchor = globalThis.document.createElement("a");
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
        URL.revokeObjectURL(url);
      } else {
        const base64 = XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
        const uri = `${FileSystem.cacheDirectory}${fileName}`;
        await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
        await Sharing.shareAsync(uri, {
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          dialogTitle: `${typeDisplayName(type)} import template`,
          UTI: "org.openxmlformats.spreadsheetml.sheet",
        });
      }
    } catch (err) {
      Alert.alert("Unable to create template", err.message || "Please try again.");
    } finally {
      setTemplateType("");
    }
  }

  async function readImportedSheet(asset) {
    if (Platform.OS === "web") {
      if (asset.file?.arrayBuffer) {
        const workbook = XLSX.read(await asset.file.arrayBuffer(), { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        return {
          rows: XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false }),
          workbook,
        };
      }

      const response = await fetch(asset.uri);
      const workbook = XLSX.read(await response.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      return {
        rows: XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false }),
        workbook,
      };
    }

    const cacheUri = `${FileSystem.cacheDirectory}tenant-import-${Date.now()}.xlsx`;
    let base64;
    try {
      await FileSystem.copyAsync({ from: asset.uri, to: cacheUri });
      base64 = await new File(cacheUri).base64();
    } catch {
      try {
        base64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      } catch {
        throw new Error("Could not access this file. Choose it from Downloads or save a local copy on the device, then select it again.");
      }
    }
    const workbook = XLSX.read(base64, { type: "base64" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return {
      rows: XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false }),
      workbook,
    };
  }

  function detectImportedSheetType(rows = []) {
    const firstRow = Array.isArray(rows) ? rows.find((row) => row && typeof row === "object") : null;
    if (!firstRow) return "";

    const normalizedHeaders = Object.keys(firstRow).map((key) =>
      String(key || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "")
    );

    const hasAny = (aliases = []) =>
      aliases.some((alias) =>
        normalizedHeaders.includes(String(alias || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, ""))
      );

    if (hasAny(["bedNo", "bed_no", "bed", "bed number", "hasCanteen", "has_canteen", "canteen"])) {
      return "bed";
    }
    if (hasAny(["shopName", "shop_name", "shop name", "shopBusiness", "shop_business", "shop business", "shopNumber", "shop_number", "shop number", "companyAddress", "company_address", "company address"])) {
      return "shop";
    }
    if (hasAny(["flatType", "flat_type", "flat type", "roomType", "room_type", "room type", "familyMembers", "family_members", "family members"])) {
      return "room";
    }
    return "";
  }

  function importTypeLabel(type) {
    if (type === "room") return "residential room";
    if (type === "shop") return "commercial shop";
    return "hostel bed";
  }

  function buildImportSummary(result, type) {
    const lines = [`${result.createdCount || 0} ${typeDisplayName(type).toLowerCase()} tenants imported.`];
    if (result.duplicateCount) lines.push(`${result.duplicateCount} duplicate row(s) skipped.`);
    if (result.invalidCount) lines.push(`${result.invalidCount} invalid row(s) skipped.`);

    const details = [
      ...(result.duplicates || []).map((item) => `Row ${item.rowNumber}: ${item.reason}`),
      ...(result.invalidRows || []).map((item) => `Row ${item.rowNumber}: ${item.reason}`),
    ];
    if (details.length) lines.push("", "Why some rows were skipped:", details.join("\n"));
    return lines.join("\n");
  }

  function openTenantImportModal() {
    setImportModalStep(1);
    setImportType(["bed", "room", "shop"].includes(activeType) ? activeType : firstAllowedType(unitAccess));
    setShowImportSample(false);
    setImportSelectedFile(null);
    setImportRows([]);
    setImportError("");
    setImportModalVisible(true);
  }

  function closeTenantImportModal() {
    if (importingType || importFileLoading) return;
    setImportModalVisible(false);
    setImportSelectedFile(null);
    setImportRows([]);
    setImportError("");
    setShowImportSample(false);
  }

  async function selectTenantImportFile(type) {
    try {
      setImportFileLoading(true);
      setImportError("");
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.ms-excel",
          "text/csv",
        ],
        // Keep the Android SAF URI so we can copy it directly into our cache.
        // The picker cache copy can return a temporary file URI that is unreadable in Expo Go.
        copyToCacheDirectory: false,
        multiple: false,
      });

      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset) return;

      const { rows } = await readImportedSheet(asset);
      if (!rows.length) {
        setImportError("This file does not contain any tenant rows.");
        return;
      }

      const detectedSheetType = detectImportedSheetType(rows);
      if (detectedSheetType && detectedSheetType !== type) {
        setImportError(`This looks like a ${importTypeLabel(detectedSheetType)} sheet. Choose the matching ${importTypeLabel(type)} template for this section.`);
        return;
      }

      setImportSelectedFile(asset);
      setImportRows(rows);
      setImportModalStep(3);
    } catch (err) {
      setImportError(err.message || "We could not read this file. Choose an Excel or CSV file and try again.");
    } finally {
      setImportFileLoading(false);
    }
  }

  async function confirmTenantImport(type) {
    if (!importRows.length || importingType) return;
    try {
      setImportingType(type);
      setImportError("");
      const response = await importTenantsFromSheet(type, importRows);
      await loadTenants();
      Alert.alert("Import finished", buildImportSummary(response, type));
      setImportModalVisible(false);
      setImportSelectedFile(null);
      setImportRows([]);
      setImportModalStep(1);
    } catch (err) {
      const backendMessage = err.response?.data?.message || "";
      const backendError = err.response?.data?.error || "";
      const combined = [backendMessage, backendError].filter(Boolean).join("\n");
      setImportError(combined || err.message || "Unable to import this file. Please review the rows and try again.");
    } finally {
      setImportingType("");
    }
  }

  const allocationDueTotal = allocationDueMonths.reduce((sum, month) => sum + Number(month.outstanding ?? month.balance ?? 0), 0);
  const allocationMonths = rentAllocationMonthsForAmount(allocationDueMonths, allocationCurrentCycle, allocationNextCycle, allocationAmount);
  const allocationPreview = previewRentAllocation(allocationMonths, allocationAmount);
  const allocationAvailableTotal = allocationMonths.reduce((sum, month) => sum + Number(month.outstanding ?? month.balance ?? 0), 0);
  const allocationNeedsAdvanceConfirmation = Number(allocationAmount || 0) > allocationDueTotal;
  const allocationLimitExceeded = !allocationCyclesLoading && Number(allocationAmount || 0) > allocationAvailableTotal;

  return (
    <View style={styles.screen} >
      <View style={[styles.content, { padding: responsive.pagePadding }]}>
        {responsive.isTablet ? <View style={styles.header}>
          <Text style={styles.eyebrow}>RENT AND DEPOSIT</Text>
          <Text style={styles.title}>{trackerTitle}</Text>
          <Text style={styles.subtitle}>{typeRows.length} active {activeTypeLabel.toLowerCase()} tenants</Text>
        </View> : <View style={styles.mobilePageHeading}>
          <View style={styles.mobilePageIcon}><Users size={25} color="#1673F8" /></View>
          <View style={styles.mobilePageHeadingCopy}>
            <Text style={styles.mobilePageTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>{trackerTitle}</Text>
            <Text style={styles.mobilePageSubtitle} numberOfLines={1}>Manage tenants</Text>
            <Text style={styles.mobilePageMeta} numberOfLines={1}>{typeRows.length} active tenants</Text>
          </View>
          <Image source={require("../../assets/images/property-buildings.png")} contentFit="contain" style={styles.mobilePageArt} />
        </View>}

        <ScrollView
          style={styles.scroller}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.typeTabs}>
            {[{ value: "all", label: "All" }, ...tenantTypes.map((item) => ({ ...item, label: item.value === "bed" ? "Hostel" : item.value === "room" ? "Residential" : "Commercial" }))].map((item) => {
              const active = item.value === activeType;
              return (
                <Pressable key={item.value} onPress={() => { setActiveType(item.value); setFilter("All"); setSelectedBuilding(""); setSelectedWing(""); setSelectedFloor(""); }} style={[styles.typeTab, active && styles.typeTabActive]}>
                  <Text style={[styles.typeTabText, active && styles.typeTabTextActive]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.72}>{stackedPropertyLabel(item.label)}</Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable onPress={() => setShowTrackerActions((current) => !current)} style={styles.actionsToggle}>
            <View style={styles.actionsToggleIcon}><Plus size={19} color={RENT_ACCENT} /></View>
            <View style={styles.actionsToggleCopy}><Text style={styles.actionsToggleTitle}>All tracker actions</Text><Text style={styles.actionsToggleHint}>Tenant records, imports, archives, bills and reports</Text></View>
            <Text style={styles.actionsToggleArrow}>{showTrackerActions ? "−" : "›"}</Text>
          </Pressable>
          {showTrackerActions ? <View style={styles.actionGrid}>
            {[
              ["Manage Rooms", () => openTrackerRoute("/system/units"), Building2],
              ["Add tenant", () => openTrackerRoute("/tenant-admission", { type: activeType === "all" ? firstAllowedType(unitAccess) : activeType, returnTo: "/system/tenants" }), Plus],
              ["Quick Tenant Add", () => openQuickAdd(), UserRound],
              ["Import Excel", openTenantImportModal, Upload],
              ["Export Excel", exportTenants, FileDown],
              ["History", () => router.push({ pathname: "/former-tenants", params: { returnTo: "/system/tenants" } }), CalendarDays],
            ].map(([label, onPress, Icon]) => <Pressable key={label} onPress={onPress} style={styles.actionTile}><View style={styles.actionTileIcon}><Icon size={18} color={RENT_ACCENT} /></View><Text style={styles.actionTileText}>{label}</Text></Pressable>)}
          </View> : null}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.metricStrip}>
            {[
              [activeType === "all" ? "Total Units" : activeType === "bed" ? "Total Beds" : activeType === "room" ? "Total Rooms" : "Total Shops", totalUnitCount, "blue", Building2, null],
              ["Occupied", occupiedUnitCount, "green", UserRound, null],
              [activeType === "all" ? "Vacant Units" : activeType === "bed" ? "Vacant Beds" : activeType === "room" ? "Vacant Rooms" : "Vacant Shops", vacantUnitCount, "orange", Plus, () => setSummaryModal("vacant")],
              ["Total Deposit", money(typeDepositTotal), "purple", Archive, null],
              ["Pending Rents", pendingSummaryRows.length, "rose", Funnel, () => setSummaryModal("pending")],
              ["Upcoming Rents", upcomingSummaryRows.length, "purple", CalendarDays, () => setSummaryModal("upcoming")],
              ...(activeType === "bed" ? [
                ["Canteen Dues", canteenDueRows.length, "rose", Receipt, () => setSummaryModal("canteenDues")],
                ["Canteen Tenants", canteenTenantRows.length, "green", Utensils, () => setSummaryModal("canteenTenants")],
              ] : []),
            ].map(([label, value, tone, MetricIcon, onPress]) => <Pressable key={label} disabled={!onPress || loading} onPress={onPress || undefined} accessibilityRole={onPress ? "button" : undefined} style={[styles.metricCard, styles[`metric${tone}`], loading && styles.metricLoading]}><View style={[styles.metricIcon, styles[`metricIcon${tone}`]]}><MetricIcon size={18} color={tone === "green" ? RENT_TEAL : tone === "orange" ? RENT_AMBER : RENT_ACCENT} /></View><View style={styles.metricText}><Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit>{loading ? "—" : value}</Text><Text style={styles.metricLabel} numberOfLines={1}>{label}</Text></View></Pressable>)}
          </ScrollView>

          <View style={styles.launchRow}>
            <Pressable onPress={() => router.push({ pathname: "/former-tenants", params: { returnTo: "/system/tenants" } })} style={[styles.launchButton, styles.launchFormer]}><Archive size={16} color="#FFF" /><Text style={styles.launchButtonText}>Leaved tenants</Text></Pressable>
            <Pressable onPress={() => { setAssigningQuickTenant(null); setActiveTab((current) => current === "vacant" ? "tenants" : "vacant"); }} style={[styles.launchButton, styles.launchVacant]}><Text style={styles.launchBedGlyph}>+</Text><Text style={styles.launchButtonText}>{activeTab === "vacant" ? "Back to tenants" : `Vacant ${activeType === "all" ? "units" : activeType === "bed" ? "beds" : activeType === "room" ? "rooms" : "shops"}`}</Text></Pressable>
            <Pressable onPress={() => { setAssigningQuickTenant(null); setActiveTab((current) => current === "quick" ? "tenants" : "quick"); }} style={[styles.launchButton, styles.launchQuick]}><Plus size={16} color="#FFF" /><Text style={styles.launchButtonText}>{activeTab === "quick" ? "Tenants" : "Quick add"}</Text></Pressable>
          </View>

          {activeTab === "tenants" ? <>
            <Pressable onPress={() => setShowLocationFilters((current) => !current)} style={styles.locationFilterToggle}>
              <View style={styles.locationFilterCopy}><Funnel size={16} color={S.text} /><View><Text style={styles.locationFilterTitle}>Filter</Text><Text style={styles.locationFilterHint}>Find tenants and rent records</Text></View></View>
              <View style={styles.filterToggleRight}><Text style={styles.locationFilterCount}>{showLocationFilters ? "HIDE" : "SEARCH"}</Text><ChevronDown size={15} color={RENT_ACCENT} /></View>
            </Pressable>
            {showLocationFilters ? <View style={styles.locationFilterPanel}>
              <View style={styles.searchBox}><Search size={17} color={S.muted} /><TextInput value={query} onChangeText={setQuery} placeholder="Name, room, bed or mobile" style={styles.searchInput} /></View>
              <Pressable onPress={() => openYearFilter("filter")} style={styles.locationFilterSelect}><Text style={styles.locationFilterLabel}>Rent year</Text><View style={styles.locationYearValue}><Text style={styles.locationFilterValue}>{selectedYear}</Text><ChevronDown size={14} color={RENT_ACCENT} /></View></Pressable>
              {yearDropdownAnchor === "filter" ? <ScrollView style={styles.yearDropdown} contentContainerStyle={styles.yearDropdownList} showsVerticalScrollIndicator onLayout={() => {
                const index = yearOptions.indexOf(selectedYear);
                requestAnimationFrame(() => yearDropdownFilterRef.current?.scrollTo({ y: Math.max(0, index * 42 - 84), animated: false }));
              }} ref={yearDropdownFilterRef}>{yearOptions.map((year) => <Pressable key={year} onPress={() => selectRentYear(year)} style={[styles.yearDropdownOption, year === selectedYear && styles.yearDropdownOptionSelected]}><Text style={[styles.yearDropdownOptionText, year === selectedYear && styles.yearDropdownOptionTextSelected]}>{year}</Text>{year === selectedYear ? <Check size={16} color={RENT_ACCENT} /> : null}</Pressable>)}</ScrollView> : null}
              <Pressable onPress={() => chooseLocationFilter("Floor", selectedFloor, floorOptions, setSelectedFloor)} style={styles.locationFilterSelect}><Text style={styles.locationFilterLabel}>Floor</Text><Text style={styles.locationFilterValue} numberOfLines={1}>{selectedFloor || "All floors"}</Text></Pressable>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>{FILTERS.map((value) => { const count = value === "All" ? typeRows.length : value === "Needs payment" ? typeRows.filter((row) => row.needsPayment).length : typeRows.filter((row) => !row.needsPayment).length; return <Pressable key={value} onPress={() => setFilter(value)} style={[styles.filter, filter === value && styles.filterActive]}><Text style={[styles.filterText, filter === value && styles.filterTextActive]}>{value} ({count})</Text></Pressable>; })}</ScrollView>
              <Pressable onPress={() => { setSelectedBuilding(""); setSelectedWing(""); setSelectedFloor(""); setSelectedYear(currentYear); setQuery(""); setFilter("All"); }} style={styles.locationFilterReset}><Text style={styles.locationFilterResetText}>Clear filters</Text></Pressable>
            </View> : null}

            <View style={styles.monthNavigator}>
              <View style={styles.monthNavigatorHead}><View><Text style={styles.monthNavigatorTitle}>Rent months</Text><Text style={styles.monthNavigatorRange}>{navigatorMonths[0]?.date.toLocaleString("en-IN", { month: "short", year: "numeric" })} - {navigatorMonths[navigatorMonths.length - 1]?.date.toLocaleString("en-IN", { month: "short", year: "numeric" })}</Text></View><Pressable onPress={() => openYearFilter("navigator")} style={styles.monthYearButton}><Text style={styles.monthYearButtonText}>{selectedYear}</Text><ChevronDown size={13} color={RENT_ACCENT} /></Pressable></View>
              {yearDropdownAnchor === "navigator" ? <ScrollView ref={yearDropdownNavigatorRef} style={styles.yearDropdown} contentContainerStyle={styles.yearDropdownList} showsVerticalScrollIndicator onLayout={() => {
                const index = yearOptions.indexOf(selectedYear);
                requestAnimationFrame(() => yearDropdownNavigatorRef.current?.scrollTo({ y: Math.max(0, index * 42 - 84), animated: false }));
              }}>{yearOptions.map((year) => <Pressable key={year} onPress={() => selectRentYear(year)} style={[styles.yearDropdownOption, year === selectedYear && styles.yearDropdownOptionSelected]}><Text style={[styles.yearDropdownOptionText, year === selectedYear && styles.yearDropdownOptionTextSelected]}>{year}</Text>{year === selectedYear ? <Check size={16} color={RENT_ACCENT} /> : null}</Pressable>)}</ScrollView> : null}
              <View style={styles.monthNavigatorChips}>{navigatorMonths.map((month) => <View key={month.key} style={[styles.monthNavigatorChip, month.offset === 0 && selectedYear === currentYear && styles.monthNavigatorChipCurrent]}><Text style={[styles.monthNavigatorChipText, month.offset === 0 && selectedYear === currentYear && styles.monthNavigatorChipTextCurrent]}>{month.date.toLocaleString("en-IN", { month: "short", year: "numeric" })}</Text></View>)}</View>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.propertyTabs}>
              <Pressable onPress={() => { setSelectedBuilding(""); setSelectedWing(""); setSelectedFloor(""); }} style={[styles.propertyTab, !selectedBuilding && styles.propertyTabActive]}><View style={[styles.propertyTabIcon, !selectedBuilding && styles.propertyTabIconActive]}><Text style={styles.propertyTabGlyph}>P</Text></View><View style={styles.propertyTabCopy}><Text style={[styles.propertyTabName, !selectedBuilding && styles.propertyTabNameActive]}>All properties</Text><Text style={styles.propertyTabHint}>View every building</Text></View></Pressable>
              {buildingOptions.map((building) => <Pressable key={building} onPress={() => { setSelectedBuilding(building); setSelectedWing(""); setSelectedFloor(""); }} style={[styles.propertyTab, selectedBuilding === building && styles.propertyTabActive]}><View style={[styles.propertyTabIcon, selectedBuilding === building && styles.propertyTabIconActive]}><Building2 size={17} color={selectedBuilding === building ? "#FFF" : RENT_ACCENT} /></View><View style={styles.propertyTabCopy}><Text style={[styles.propertyTabName, selectedBuilding === building && styles.propertyTabNameActive]} numberOfLines={1}>{building}</Text><Text style={styles.propertyTabHint}>Property building</Text></View></Pressable>)}
            </ScrollView>
            {wingOptions.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.wingTabs}><Pressable onPress={() => { setSelectedWing(""); setSelectedFloor(""); }} style={[styles.wingTab, !selectedWing && styles.wingTabActive]}><Text style={[styles.wingTabText, !selectedWing && styles.wingTabTextActive]}>All wings</Text></Pressable>{wingOptions.map((wing) => <Pressable key={wing} onPress={() => { setSelectedWing(wing); setSelectedFloor(""); }} style={[styles.wingTab, selectedWing === wing && styles.wingTabActive]}><Text style={[styles.wingTabText, selectedWing === wing && styles.wingTabTextActive]}>Wing {wing}</Text></Pressable>)}</ScrollView> : null}
            <View style={styles.tenantListHeading}><View><Text style={styles.tenantListTitle}>{selectedBuilding || "All tenants"}{selectedWing ? ` / Wing ${selectedWing}` : ""}</Text><Text style={styles.tenantListHint}>Tap a rent month to record or review payment</Text></View><Text style={styles.tenantCount}>{visibleTenants.length} tenants</Text></View>
          </> : null}

          {loading ? (
            <View style={styles.loading}><ActivityIndicator size="large" color={RENT_ACCENT} /></View>
          ) : error ? (
            <View style={styles.empty}>
              <Text style={styles.error}>{error}</Text>
              <Pressable onPress={loadTenants}><Text style={styles.retry}>Try again</Text></Pressable>
            </View>
          ) : activeTab === "vacant" ? (
            <View style={styles.list}>
              {assigningQuickTenant ? <View style={styles.assignBanner}><Text style={styles.assignBannerText}>Choose a vacant {activeType === "all" ? "unit" : activeType === "bed" ? "bed" : activeType === "shop" ? "shop" : "room"} for {assigningQuickTenant.name}.</Text><Pressable onPress={() => { setAssigningQuickTenant(null); setActiveTab("quick"); }}><Text style={styles.assignBannerCancel}>Cancel</Text></Pressable></View> : null}
              {!groupedPagedVacantRows.length ? (
                <View style={styles.empty}>
                  <UserRound size={34} color={colors.subtle} />
                  <Text style={styles.emptyTitle}>No vacant {activeTypeLabel.toLowerCase()} right now</Text>
                  <Text style={styles.emptyText}>Vacant units will appear here with a direct add-tenant button.</Text>
                </View>
              ) : null}
              {groupedPagedVacantRows.map((group) => (
                <View key={group.propertyName} style={styles.propertyGroup}>
                  <View style={styles.propertyHeading}>
                    <View style={styles.propertyHeadingLine} />
                    <View style={styles.propertyHeadingPill}>
                      <Text style={styles.propertyHeadingText}>{group.propertyName}</Text>
                    </View>
                    <View style={styles.propertyHeadingLine} />
                  </View>
                  {group.vacancies.map((vacancy) => (
                    <View key={`${vacancy.unit._id}-${vacancy.bed?.bedNo || "slot"}`} style={styles.vacancyCard}>
                      <View style={styles.vacancyCopy}>
                        <Text style={styles.vacancyTitle}>{unitTypeLabel(vacancy.unit)}</Text>
                        <Text style={styles.vacancyMeta}>{formatVacancyMeta(vacancy.unit, vacancy.bed)}</Text>
                      </View>
                      <Pressable onPress={() => assigningQuickTenant ? assignQuickTenantToVacancy(vacancy) : openAdmissionForVacancy(vacancy)} disabled={quickSaving} style={styles.vacancyButton}>
                        <Plus size={16} color={colors.surface} />
                        <Text style={styles.vacancyButtonText}>{assigningQuickTenant ? "Assign" : "Add tenant"}</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              ))}
              {vacantRows.length > visibleVacancyCount ? (
                <Pressable onPress={() => setVisibleVacancyCount((current) => current + INITIAL_VACANCY_RENDER_COUNT)} style={styles.loadMoreButton}>
                  <Text style={styles.loadMoreButtonText}>Load more vacant units</Text>
                </Pressable>
              ) : null}
            </View>
          ) : activeTab === "quick" ? (
            <View style={styles.list}>
              <View style={styles.quickIntro}><View style={styles.quickIntroCopy}><Text style={styles.quickIntroTitle}>Unassigned tenants</Text><Text style={styles.quickIntroText}>Save a tenant now and assign a vacant unit later.</Text></View><Pressable onPress={() => openQuickAdd()} style={styles.quickPrimary}><Plus size={16} color="#fff" /><Text style={styles.quickPrimaryText}>Quick add</Text></Pressable></View>
              {!unassignedTenants.length ? <View style={styles.empty}><UserRound size={34} color={colors.subtle} /><Text style={styles.emptyTitle}>No unassigned tenants</Text><Text style={styles.emptyText}>Quick add tenant details here and assign a unit when one is ready.</Text></View> : null}
              {unassignedTenants.map((tenant) => <View key={tenant._id} style={styles.quickTenantCard}>
                <View style={styles.quickTenantHead}><View style={styles.quickAvatar}><Text style={styles.quickAvatarText}>{String(tenant.name || "T").trim().charAt(0).toUpperCase()}</Text></View><View style={styles.quickTenantIdentity}><Text style={styles.quickTenantName}>{toDisplayName(tenant.name)}</Text><Text style={styles.quickTenantPhone}>{tenant.phoneNo || "No phone number"}</Text>{tenant.firstRentStatus === "ADVANCE_PAID" ? <Text style={styles.quickTenantType}>Advance paid</Text> : null}</View></View>
                <View style={styles.quickTenantStats}><View style={styles.quickTenantStat}><Text style={styles.quickTenantStatLabel}>Monthly rent</Text><Text style={styles.quickTenantStatValue}>{money(tenant.baseRent ?? tenant.rentAmount)}</Text></View><View style={styles.quickTenantStat}><Text style={styles.quickTenantStatLabel}>Deposit</Text><Text style={styles.quickTenantStatValue}>{money(tenant.depositAmount)}</Text></View><View style={styles.quickTenantStat}><Text style={styles.quickTenantStatLabel}>Joining</Text><Text style={styles.quickTenantStatValue}>{tenant.joiningDate ? new Date(tenant.joiningDate).toLocaleDateString("en-IN") : "-"}</Text></View></View>
                <View style={styles.quickTenantActions}><Pressable onPress={() => openQuickAdd(tenant)} style={styles.quickEditButton}><Text style={styles.quickEditText}>Edit details</Text></Pressable><Pressable onPress={() => { setAssigningQuickTenant(tenant); setActiveTab("vacant"); }} style={styles.quickAssignButton}><Text style={styles.quickAssignText}>Assign unit</Text></Pressable></View>
              </View>)}
            </View>
          ) : (
            <View style={styles.list}>
              {!pagedVisibleTenants.length ? (
                <View style={styles.empty}>
                  <UserRound size={34} color={colors.subtle} />
                  <Text style={styles.emptyTitle}>{query ? "No tenant found" : `No ${activeTypeLabel.toLowerCase()} tenants yet`}</Text>
                  <Text style={styles.emptyText}>{query ? "Try another search." : "Add your first tenant to a vacant unit."}</Text>
                </View>
              ) : null}
              {groupedVisibleTenants.map((group) => (
                <View key={group.title} style={styles.propertyGroup}>
                  {!selectedBuilding ? <View style={styles.propertyHeading}>
                    <View style={styles.propertyHeadingLine} />
                    <View style={styles.propertyHeadingPill}>
                      <Text style={styles.propertyHeadingText}>{group.title}</Text>
                    </View>
                    <View style={styles.propertyHeadingLine} />
                  </View> : null}
                  {group.wingGroups.map((wingGroup) => (
                    <View key={`${group.title}-${wingGroup.wingKey}`} style={styles.wingTenantGroup}>
                      {wingGroup.wingLabel ? (
                        <View style={styles.wingHeading}>
                          <Text style={styles.wingHeadingText}>{wingGroup.wingLabel}</Text>
                        </View>
                      ) : null}
                      {wingGroup.rows.map((row, rowIndex) => {
                    const { tenant, overdue, totalDue, dueMonths, awaitingForm, docStatus } = row;
                    const photoMeta = tenantPhotoDocument(tenant);
                    const photoUrl = photoMeta?.document?.url || "";
                    const currentRentStatus = rentMonthStatus(
                      currentMonthSummary.get(String(tenant._id)),
                      tenant,
                      currentCalendarMonth
                    ).status;
                    const cardTone = currentRentStatus.toLowerCase();
                    const previousRoom = wingGroup.rows[rowIndex - 1]?.tenant?.roomNo;
                    const isNewRoom = rowIndex === 0 || String(previousRoom || "") !== String(tenant.roomNo || "");
                    return (
                <React.Fragment key={tenant._id}>
                {isNewRoom ? <View style={styles.roomSeparator}><View style={styles.roomSeparatorLine} /><Text style={styles.roomSeparatorText}>{activeType === "shop" ? "SHOP" : "ROOM"} {tenant.roomNo || "-"}</Text><View style={styles.roomSeparatorLine} /></View> : null}
                <Pressable
                  onPress={() => openTenantProfile(tenant)}
                  accessibilityRole="link"
                  accessibilityLabel={`Open ${toDisplayName(tenant.name)} tenant profile`}
                  style={[
                    styles.tenantRow,
                    responsive.isTiny && styles.tenantRowTiny,
                    cardTone === "paid" && styles.tenantRowPaid,
                    cardTone === "due" && styles.tenantRowDue,
                    cardTone === "pending" && styles.tenantRowPending,
                    cardTone === "upcoming" && styles.tenantRowUpcoming,
                    cardTone === "-" && (overdue > 0 || !docStatus.complete) && styles.tenantAlert,
                  ]}
                >
                  <View style={styles.tenantTopRow}>
                    <View style={styles.tenantMain}>
                      <View style={styles.photoFrame}>
                        {photoUrl ? (
                          <Image source={{ uri: photoUrl }} style={[styles.tenantPhoto, photoTransformStyle(photoMeta.document)]} contentFit="cover" />
                        ) : (
                          <View style={styles.photoFallback}><Text style={styles.photoFallbackText}>{String(tenant.name || "T").trim().charAt(0).toUpperCase()}</Text></View>
                        )}
                        {photoUrl ? <Pressable
                          onPress={(event) => { event.stopPropagation(); openTenantPhotoEditor(tenant); }}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit ${toDisplayName(tenant.name)} photo position`}
                          style={styles.photoEditButton}
                        ><Text style={styles.photoEditButtonText}>Edit</Text></Pressable> : null}
                      </View>
                      <View style={styles.tenantInfo}>
                        <Text style={styles.tenantName}>{toDisplayName(tenant.name)}</Text>
                        <View style={styles.badgeRow}>
                          {tenant.firstRentStatus === "ADVANCE_PAID" ? <Text style={styles.cycleBadge} numberOfLines={1}>Advance paid</Text> : null}
                          {propertyTypeFromTenant(tenant) === "bed" && canteenEnabled && tenant.hasCanteen ? (
                            <View style={[styles.canteenBadge, styles.canteenTaken]}>
                              <Text style={[styles.canteenText, styles.canteenTakenText]}>
                                Canteen
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.unitPill} numberOfLines={1}>{tenantUnitBadgeLabel(tenant)}</Text>
                        <View style={styles.depositPhoneRow}>
                          <Text style={styles.depositPhoneText} numberOfLines={1}>Deposit: {money(tenant.depositAmount)}</Text>
                          {tenant.phoneNo ? (
                            <>
                              <Text style={styles.depositPhoneDivider}>|</Text>
                              <Phone size={12} color={S.muted} />
                              <Text style={styles.depositPhoneText} numberOfLines={1}>{tenant.phoneNo}</Text>
                            </>
                          ) : null}
                        </View>
                        {scheduledLeaveLabel(tenant) ? <Text style={styles.scheduledLeaveNote}>{scheduledLeaveLabel(tenant)}</Text> : null}
                        {awaitingForm ? (
                          <View style={styles.statusRow}>
                            <Text style={styles.paymentStatus}>Waiting for tenant form</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <View style={styles.tenantSideActions}>
                      {!awaitingForm && totalDue > 0 ? <Pressable
                        onPress={(event) => { event.stopPropagation(); openRentAllocationModal(tenant, dueMonths, totalDue); }}
                        accessibilityRole="button"
                        accessibilityLabel={`Add rent for ${toDisplayName(tenant.name)}, due ${money(totalDue)}`}
                        style={styles.dueTopButton}
                      ><Text style={styles.dueTopLabel}>Due</Text><Text style={styles.dueTopAmount} numberOfLines={1} adjustsFontSizeToFit>{money(totalDue)}</Text></Pressable> : null}
                      <Pressable disabled={sharingTenantId === String(tenant._id)} onPress={(event) => { event.stopPropagation(); reshareTenantForm(tenant); }} style={[styles.rentButton, responsive.isTiny && styles.rentButtonTiny, sharingTenantId === String(tenant._id) && styles.disabledButton]}>
                        {sharingTenantId === String(tenant._id) ? <ActivityIndicator size="small" color={RENT_ACCENT} /> : <Share2 size={18} color={RENT_ACCENT} />}
                        <Text style={styles.rentButtonText}>Share</Text>
                      </Pressable>
                    </View>
                  </View>
                  {!awaitingForm ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.monthStrip}
                      style={styles.monthScroll}
                      snapToInterval={monthCardWidth}
                      decelerationRate="fast"
                      contentOffset={{ x: monthScrollOffset, y: 0 }}
                    >
                      {(() => {
                        const monthItems = rentMonths.map((month) => {
                          const monthSummary = rentSummaryByMonth.get(month.key)?.get(String(tenant._id));
                          return { month, item: rentMonthStatus(monthSummary, tenant, month) };
                        });
                        const firstUpcomingKey = monthItems.find(({ item }) => item.status === "Upcoming")?.month.key;
                        return monthItems.map(({ month, item }) => {
                        const paidMonth = item.status === "Paid";
                        const dueMonth = item.status === "Due" || item.status === "Pending";
                        const inactiveMonth = item.status === "-";
                        const laterUpcoming = item.status === "Upcoming" && month.key !== firstUpcomingKey;
                        return (
                          <Pressable
                            key={month.key}
                            disabled={inactiveMonth}
                            onPress={(event) => { event.stopPropagation(); openRentModal(tenant, month.key, item); }}
                            style={[
                              styles.monthBox,
                              { width: monthCardWidth },
                              paidMonth && styles.monthBoxPaid,
                              dueMonth && styles.monthBoxDue,
                              item.status === "Upcoming" && (laterUpcoming ? styles.monthBoxUpcomingLater : styles.monthBoxUpcoming),
                              inactiveMonth && styles.monthBoxInactive,
                            ]}
                          >
                            <Text style={styles.monthName} numberOfLines={1}>{item.monthLabel}</Text>
                            <View style={[styles.monthStatusPill, paidMonth && styles.monthPaidPill, dueMonth && styles.monthDuePill, item.status === "Upcoming" && (laterUpcoming ? styles.monthUpcomingPillLater : styles.monthUpcomingPill), inactiveMonth && styles.monthInactivePill]}>
                              <Text style={[styles.monthStatusText, paidMonth && styles.monthPaidText, dueMonth && styles.monthDueText, item.status === "Upcoming" && (laterUpcoming ? styles.monthUpcomingTextLater : styles.monthUpcomingText)]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62}>
                                {monthStatusLabel(item)}
                              </Text>
                            </View>
                            <Text style={[styles.monthRange, inactiveMonth && styles.monthPlaceholderText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                              {inactiveMonth ? "-" : item.rangeText}
                            </Text>
                            <Text style={[styles.monthRent, inactiveMonth && styles.monthPlaceholderText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>{inactiveMonth ? "-" : `Rent: ₹${Number(item.expected || 0).toLocaleString("en-IN")}`}</Text>
                            <Text style={[styles.monthTotal, inactiveMonth && styles.monthPlaceholderText]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>{inactiveMonth ? "-" : `Total: ₹${Number(item.totalExpected || 0).toLocaleString("en-IN")}`}</Text>
                          </Pressable>
                        );
                        });
                      })()}
                    </ScrollView>
                  ) : null}
                </Pressable>
                </React.Fragment>
              );})}
                    </View>
                  ))}
                </View>
              ))}
              {visibleTenants.length > visibleTenantCount ? (
                <Pressable onPress={() => setVisibleTenantCount((current) => current + INITIAL_TENANT_RENDER_COUNT)} style={styles.loadMoreButton}>
                  <Text style={styles.loadMoreButtonText}>Load more tenants</Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </ScrollView>
      </View>
      <Modal visible={importModalVisible} transparent animationType="fade" onRequestClose={closeTenantImportModal}>
        <View style={styles.importModalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} disabled={Boolean(importingType) || importFileLoading} onPress={closeTenantImportModal} />
          <View style={styles.importModal}>
            <View style={styles.importModalHeader}>
              <View style={styles.importModalIcon}><FileSpreadsheet size={23} color="#14935D" /></View>
              <View style={styles.importModalHeaderCopy}><Text style={styles.importModalTitle}>Import Tenants</Text><Text style={styles.importModalSubtitle}>Add multiple tenants using an Excel file</Text></View>
              <Pressable disabled={Boolean(importingType) || importFileLoading} onPress={closeTenantImportModal} style={styles.importModalClose}><Text style={styles.importModalCloseText}>X</Text></Pressable>
            </View>
            <View style={styles.importSteps}>
              {["Get Template", "Upload Excel", "Review & Import"].map((label, index) => {
                const step = index + 1;
                const complete = importModalStep > step;
                const active = importModalStep === step;
                return <View key={label} style={styles.importStep}>
                  <View style={[styles.importStepNumber, active && styles.importStepActive, complete && styles.importStepComplete]}>{complete ? <CheckCircle2 size={16} color="#FFF" /> : <Text style={[styles.importStepNumberText, active && styles.importStepNumberTextActive]}>{step}</Text>}</View>
                  <Text style={[styles.importStepLabel, active && styles.importStepLabelActive]} numberOfLines={1}>{label}</Text>
                </View>;
              })}
            </View>
            <ScrollView style={styles.importModalScroll} contentContainerStyle={styles.importModalBody} keyboardShouldPersistTaps="handled">
              {importModalStep === 1 ? <>
                <Text style={styles.importKicker}>STEP 1 OF 3</Text>
                <Text style={styles.importSectionTitle}>Get Template</Text>
                <Text style={styles.importDescription}>Download the Excel template, enter tenant details, then upload the completed file in the next step.</Text>
                <Text style={styles.importFieldLabel}>Tenant type</Text>
                <View style={styles.importTypeOptions}>{tenantTypes.map((option) => <Pressable key={option.value} onPress={() => { setImportType(option.value); setImportSelectedFile(null); setImportRows([]); setImportError(""); }} style={[styles.importTypeOption, importType === option.value && styles.importTypeOptionActive]}><Text style={[styles.importTypeOptionText, importType === option.value && styles.importTypeOptionTextActive]}>{option.label || typeDisplayName(option.value)}</Text></Pressable>)}</View>
                <Pressable disabled={templateType === importType} onPress={() => downloadImportTemplate(importType)} style={[styles.importPrimaryAction, templateType === importType && styles.disabledButton]}>
                  {templateType === importType ? <ActivityIndicator color="#FFF" size="small" /> : <Download size={18} color="#FFF" />}
                  <Text style={styles.importPrimaryActionText}>{templateType === importType ? "Preparing template..." : "Download Template (Excel)"}</Text>
                </Pressable>
                <Pressable onPress={() => setShowImportSample((value) => !value)} style={styles.importSecondaryAction}><Eye size={16} color={RENT_ACCENT} /><Text style={styles.importSecondaryActionText}>{showImportSample ? "Hide Sample" : "View Sample"}</Text></Pressable>
                {showImportSample ? (() => {
                  const sample = importSampleRows(importType)[0] || {};
                  const columns = Object.keys(sample).slice(0, 8);
                  return <View style={styles.importSampleCard}>
                    <Text style={styles.importSampleTitle}>Sample tenant row</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator>
                      <View>
                        <View style={styles.importTableRow}>{columns.map((column) => <Text key={column} style={[styles.importTableCell, styles.importTableHead]}>{column}</Text>)}</View>
                        <View style={styles.importTableRow}>{columns.map((column) => <Text key={column} style={styles.importTableCell} numberOfLines={2}>{String(sample[column] ?? "")}</Text>)}</View>
                      </View>
                    </ScrollView>
                  </View>;
                })() : null}
                <View style={styles.importGuidanceCard}>
                  <View style={styles.importGuidanceRow}><CheckCircle2 size={16} color="#159455" /><View style={styles.importGuidanceCopy}><Text style={styles.importGuidanceTitle}>Use the provided template</Text><Text style={styles.importGuidanceText}>Keep the column names and format unchanged.</Text></View></View>
                  <View style={styles.importGuidanceRow}><CheckCircle2 size={16} color="#159455" /><View style={styles.importGuidanceCopy}><Text style={styles.importGuidanceTitle}>Fill required tenant details</Text><Text style={styles.importGuidanceText}>Include name, phone, unit, deposit and joining date.</Text></View></View>
                  <View style={styles.importGuidanceRow}><Info size={16} color={RENT_ACCENT} /><View style={styles.importGuidanceCopy}><Text style={styles.importGuidanceTitle}>Prepare saved units first</Text><Text style={styles.importGuidanceText}>Each room, bed or shop must already exist in the selected property type.</Text></View></View>
                </View>
                <Text style={styles.importTemplateNote}>Download and use the template for {typeDisplayName(importType)}.</Text>
              </> : null}
              {importModalStep === 2 ? <>
                <Text style={styles.importKicker}>STEP 2 OF 3</Text>
                <Text style={styles.importSectionTitle}>Upload Excel</Text>
                <Text style={styles.importDescription}>Choose the completed template for {typeDisplayName(importType)}.</Text>
                <Pressable disabled={importFileLoading} onPress={() => selectTenantImportFile(importType)} style={styles.importDropzone}>
                  {importFileLoading ? <ActivityIndicator size="large" color={RENT_ACCENT} /> : <View style={styles.importUploadIcon}><Upload size={23} color={RENT_ACCENT} /></View>}
                  <Text style={styles.importDropzoneTitle}>{importFileLoading ? "Reading file..." : "Select an Excel or CSV file"}</Text>
                  <Text style={styles.importDropzoneHint}>Accepted formats: .xlsx, .xls and .csv</Text>
                </Pressable>
                <Text style={styles.importTemplateNote}>Your file will be checked and previewed before any tenants are imported.</Text>
              </> : null}
              {importModalStep === 3 ? (() => {
                const columns = Object.keys(importRows[0] || {}).slice(0, 8);
                return <>
                  <Text style={styles.importKicker}>STEP 3 OF 3</Text>
                  <Text style={styles.importSectionTitle}>Review &amp; Import</Text>
                  <Text style={styles.importDescription} numberOfLines={2}>{importSelectedFile?.name || "Selected file"} - {importRows.length} tenant row(s) found. Previewing the first {Math.min(importRows.length, 8)}.</Text>
                  <ScrollView horizontal style={styles.importPreviewScroll} showsHorizontalScrollIndicator>
                    <View>
                      <View style={styles.importTableRow}>{columns.map((column) => <Text key={column} style={[styles.importTableCell, styles.importTableHead]}>{column}</Text>)}</View>
                      {importRows.slice(0, 8).map((row, rowIndex) => <View key={`preview-${rowIndex}`} style={styles.importTableRow}>{columns.map((column) => <Text key={`${rowIndex}-${column}`} style={styles.importTableCell} numberOfLines={2}>{String(row[column] ?? "")}</Text>)}</View>)}
                    </View>
                  </ScrollView>
                  <Text style={styles.importTemplateNote}>Only rows shown here are previewed. The complete file ({importRows.length} rows) will be submitted.</Text>
                  <Pressable onPress={() => { setImportModalStep(2); setImportSelectedFile(null); setImportRows([]); setImportError(""); }} style={styles.importSecondaryAction}><Upload size={16} color={RENT_ACCENT} /><Text style={styles.importSecondaryActionText}>Choose a different file</Text></Pressable>
                </>;
              })() : null}
              {importError ? <Text style={styles.importError}>{importError}</Text> : null}
            </ScrollView>
            <View style={styles.importModalFooter}>
              <View style={styles.importFooterHint}><Info size={13} color={S.muted} /><Text style={styles.importFooterHintText}>Use the template notes to prepare the file.</Text></View>
              <View style={styles.importFooterActions}>
                <Pressable disabled={Boolean(importingType) || importFileLoading} onPress={importModalStep === 1 ? closeTenantImportModal : () => { setImportModalStep((step) => step - 1); setImportError(""); }} style={styles.importFooterCancel}><Text style={styles.importFooterCancelText}>{importModalStep === 1 ? "Cancel" : "Back"}</Text></Pressable>
                {importModalStep === 1 ? <Pressable onPress={() => setImportModalStep(2)} style={styles.importFooterPrimary}><Text style={styles.importFooterPrimaryText}>Next: Upload Excel</Text><ArrowRight size={16} color="#FFF" /></Pressable> : null}
                {importModalStep === 2 ? <Pressable disabled={importFileLoading} onPress={() => selectTenantImportFile(importType)} style={[styles.importFooterPrimary, importFileLoading && styles.disabledButton]}><Upload size={16} color="#FFF" /><Text style={styles.importFooterPrimaryText}>Choose Excel File</Text></Pressable> : null}
                {importModalStep === 3 ? <Pressable disabled={Boolean(importingType) || !importRows.length} onPress={() => confirmTenantImport(importType)} style={[styles.importFooterPrimary, (Boolean(importingType) || !importRows.length) && styles.disabledButton]}>{importingType === importType ? <ActivityIndicator size="small" color="#FFF" /> : <><Text style={styles.importFooterPrimaryText}>Import Tenants</Text><ArrowRight size={16} color="#FFF" /></>}</Pressable> : null}
              </View>
            </View>
          </View>
        </View>
      </Modal>
      <Modal visible={Boolean(photoEditorTenant)} transparent animationType="fade" onRequestClose={() => !photoEditorSaving && setPhotoEditorTenant(null)}>
        <View style={styles.photoEditorOverlay}>
          <Pressable style={StyleSheet.absoluteFill} disabled={photoEditorSaving} onPress={() => setPhotoEditorTenant(null)} />
          {photoEditorTenant ? <View style={styles.photoEditorModal}>
            <View style={styles.photoEditorHeader}>
              <View style={styles.photoEditorHeaderCopy}>
                <Text style={styles.photoEditorTitle}>Edit Photo</Text>
                <Text style={styles.photoEditorSubtitle} numberOfLines={1}>{toDisplayName(photoEditorTenant.name)}</Text>
              </View>
              <Pressable disabled={photoEditorSaving} onPress={() => setPhotoEditorTenant(null)} style={styles.photoEditorClose}><Text style={styles.photoEditorCloseText}>×</Text></Pressable>
            </View>
            <View style={styles.photoEditorBody}>
              <View style={styles.photoEditorPreview}>
                <Image source={{ uri: tenantPhotoUrl(photoEditorTenant) }} style={[styles.photoEditorImage, photoTransformStyle(photoEditorTransform)]} contentFit="contain" />
              </View>
              <View style={styles.photoEditorActions}>
                <Pressable onPress={() => setPhotoEditorTransform((current) => ({ ...current, rotate: (current.rotate + 270) % 360 }))} style={styles.photoEditorAction}><Text style={styles.photoEditorActionText}>Rotate L</Text></Pressable>
                <Pressable onPress={() => setPhotoEditorTransform((current) => ({ ...current, rotate: (current.rotate + 90) % 360 }))} style={styles.photoEditorAction}><Text style={styles.photoEditorActionText}>Rotate R</Text></Pressable>
                <Pressable onPress={() => setPhotoEditorTransform((current) => ({ ...current, flipX: !current.flipX }))} style={styles.photoEditorAction}><Text style={styles.photoEditorActionText}>Flip H</Text></Pressable>
                <Pressable onPress={() => setPhotoEditorTransform({ rotate: 0, flipX: false, flipY: false })} style={styles.photoEditorAction}><Text style={styles.photoEditorActionText}>Reset</Text></Pressable>
              </View>
              {photoEditorError ? <Text style={styles.photoEditorError}>{photoEditorError}</Text> : null}
            </View>
            <View style={styles.photoEditorFooter}>
              <Pressable disabled={photoEditorSaving} onPress={() => setPhotoEditorTenant(null)} style={styles.photoEditorCancel}><Text style={styles.photoEditorCancelText}>Cancel</Text></Pressable>
              <Pressable disabled={photoEditorSaving} onPress={saveTenantPhotoTransform} style={[styles.photoEditorSave, photoEditorSaving && styles.disabledButton]}>{photoEditorSaving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.photoEditorSaveText}>Save</Text>}</Pressable>
            </View>
          </View> : null}
        </View>
      </Modal>
      <Modal visible={Boolean(allocationTenant)} transparent animationType="slide" onRequestClose={() => !allocationSaving && setAllocationTenant(null)}>
        <View style={styles.rentEntryOverlay}>
          <Pressable style={StyleSheet.absoluteFill} disabled={allocationSaving} onPress={() => setAllocationTenant(null)} />
          {allocationTenant ? <View style={styles.rentEntryModal}>
            <View style={styles.rentEntryHeader}>
              <View style={styles.rentEntryHeaderCopy}><Text style={styles.rentEntryTitle}>Record rent payment</Text><Text style={styles.rentEntrySubtitle}>{toDisplayName(allocationTenant.name)} · {formatTenantUnit(allocationTenant)}</Text></View>
              <Pressable disabled={allocationSaving} onPress={() => setAllocationTenant(null)} style={styles.rentEntryClose}><Text style={styles.rentEntryCloseText}>×</Text></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.allocationBody} keyboardShouldPersistTaps="handled">
              <View style={styles.allocationDueCard}>
                <View style={styles.allocationSectionHeading}><Text style={styles.allocationSectionTitle}>Rent currently due</Text><Text style={styles.allocationDueTotal}>{money(allocationTotalDue)}</Text></View>
                {allocationDueMonths.length ? allocationDueMonths.map((month) => <View key={month.month || month.key} style={styles.allocationDueRow}><Text style={styles.allocationDueMonth}>{rentDueMonthLabel(month)}</Text><Text style={styles.allocationDueAmount}>{money(month.outstanding ?? month.balance)}</Text></View>) : <Text style={styles.allocationEmpty}>No rent months are currently due.</Text>}
              </View>
              <Text style={styles.allocationLabel}>Amount paid <Text style={styles.allocationRequired}>*</Text></Text>
              <TextInput value={allocationAmount} onChangeText={(value) => { setAllocationAmount(value.replace(/[^\d.]/g, "")); setAllocationAllowAdvance(false); setAllocationError(""); }} keyboardType="decimal-pad" placeholder="Enter amount" style={styles.rentEntryInput} />
              {allocationCyclesLoading && Number(allocationAmount) > 0 ? <View style={styles.allocationLoading}><ActivityIndicator color={RENT_ACCENT} /><Text style={styles.allocationLoadingText}>Calculating current and next cycle balances…</Text></View> : null}
              {allocationPreview.length ? <View style={styles.allocationPreview}>
                <Text style={styles.allocationSectionTitle}>Payment split · oldest due first</Text>
                {allocationPreview.map((month) => <View key={`preview-${month.month || month.key}`} style={styles.allocationPreviewRow}><Text style={styles.allocationPreviewMonth}>{rentDueMonthLabel(month)}{month.isCurrentCycle ? " · Current cycle" : month.isNextCycle ? " · Next month advance" : ""}</Text><Text style={styles.allocationPreviewAmount}>{money(month.allocated)}</Text></View>)}
              </View> : null}
              {allocationNeedsAdvanceConfirmation && !allocationCyclesLoading && !allocationLimitExceeded ? <Pressable onPress={() => { setAllocationAllowAdvance((value) => !value); setAllocationError(""); }} style={styles.allocationConfirmRow}><View style={[styles.allocationCheckbox, allocationAllowAdvance && styles.allocationCheckboxActive]}>{allocationAllowAdvance ? <Check size={14} color="#FFF" /> : null}</View><Text style={styles.allocationConfirmText}>Confirm the amount above current dues as advance rent.</Text></Pressable> : null}
              {allocationLimitExceeded ? <Text style={styles.allocationLimitError}>The amount exceeds the available balance across the due and following rent cycles. Maximum payment: ₹{allocationAvailableTotal.toLocaleString("en-IN")}.</Text> : null}
              <Text style={styles.allocationLabel}>Payment date <Text style={styles.allocationRequired}>*</Text></Text>
              <FormDateField label="" value={allocationDate} onChange={setAllocationDate} labelStyle={styles.quickFieldLabel} buttonStyle={styles.quickDateButton} textStyle={styles.quickDateText} />
              <Text style={styles.allocationLabel}>Payment method</Text>
              <View style={styles.rentEntryModes}>{["Cash", "Online"].map((mode) => <Pressable key={mode} onPress={() => setAllocationPaymentMode(mode)} style={[styles.rentEntryMode, allocationPaymentMode === mode && styles.rentEntryModeActive]}><Text style={[styles.rentEntryModeText, allocationPaymentMode === mode && styles.rentEntryModeTextActive]}>{mode}</Text></Pressable>)}</View>
              {allocationPaymentMode === "Online" ? <><Text style={styles.allocationLabel}>Reference number <Text style={styles.allocationRequired}>*</Text></Text><TextInput value={allocationUtr} onChangeText={setAllocationUtr} placeholder="UTR / transaction ID" style={styles.rentEntryInput} /></> : null}
              {allocationError ? <Text style={styles.rentEntryError}>{allocationError}</Text> : null}
            </ScrollView>
            <View style={styles.rentEntryFooter}>
              <Pressable disabled={allocationSaving} onPress={() => setAllocationTenant(null)} style={styles.rentEntryCancel}><Text style={styles.rentEntryCancelText}>Cancel</Text></Pressable>
              <Pressable disabled={allocationSaving || allocationCyclesLoading || allocationLimitExceeded || !allocationPreview.length || (allocationNeedsAdvanceConfirmation && !allocationAllowAdvance)} onPress={saveRentAllocation} style={[styles.rentEntrySave, (allocationSaving || allocationCyclesLoading || allocationLimitExceeded || !allocationPreview.length || (allocationNeedsAdvanceConfirmation && !allocationAllowAdvance)) && styles.disabledButton]}>{allocationSaving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.rentEntrySaveText}>Save payment</Text>}</Pressable>
            </View>
          </View> : null}
        </View>
      </Modal>
      <Modal visible={Boolean(rentModal)} transparent animationType="slide" onRequestClose={() => !rentModalSaving && setRentModal(null)}>
        <View style={styles.rentEntryOverlay}>
          <Pressable style={StyleSheet.absoluteFill} disabled={rentModalSaving} onPress={() => setRentModal(null)} />
          {rentModal ? <View style={styles.rentEntryModal}>
            <View style={styles.rentEntryHeader}>
              <View style={styles.rentEntryHeaderCopy}>
                <Text style={styles.rentEntryTitle}>Edit Rent for {toDisplayName(rentModal.tenant.name)}</Text>
                <Text style={styles.rentEntrySubtitle}>{formatTenantUnit(rentModal.tenant)} · {rentModal.month}</Text>
              </View>
              <Pressable disabled={rentModalSaving} onPress={() => setRentModal(null)} style={styles.rentEntryClose}><Text style={styles.rentEntryCloseText}>×</Text></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.rentEntryBody} keyboardShouldPersistTaps="handled">
              <View style={styles.rentEntrySummary}>
                <Text style={styles.rentEntrySectionTitle}>Payment split</Text>
                <Text style={styles.rentEntrySummaryMeta}>For {rentModalMonth}</Text>
                {rentModalQuoteLoading ? <Text style={styles.rentEntrySummaryMeta}>Updating canteen and light bill amounts…</Text> : null}
                <View style={styles.rentEntrySplitRow}><Text style={styles.rentEntrySplitLabel}>Rent</Text><Text style={styles.rentEntrySplitValue}>{money(Number(rentModalQuote?.expected ?? rentModal.expected) + Number(rentModalQuote?.discount ?? rentModalDiscount ?? 0))}</Text></View>
                {Number(rentModalDiscount || 0) > 0 ? <View style={styles.rentEntrySplitRow}><Text style={styles.rentEntrySplitLabel}>Monthly discount</Text><Text style={styles.rentEntrySplitValue}>- {money(rentModalDiscount)}</Text></View> : null}
                <View style={styles.rentEntrySplitRow}><Text style={styles.rentEntrySplitLabel}>Current rent payable</Text><Text style={styles.rentEntrySplitValue}>{money(Math.max(Number(rentModalQuote?.expected ?? rentModal.expected) + Number(rentModalQuote?.discount || 0) - Number(rentModalDiscount || 0), 0))}</Text></View>
                {rentModalQuote?.canteen?.applicable || Number(rentModalQuote?.canteen?.expected || 0) > 0 ? <View style={styles.rentEntryChargeBlock}>
                  <View style={styles.rentEntrySplitRow}><Text style={styles.rentEntrySplitLabel}>Canteen</Text><Text style={styles.rentEntrySplitValue}>{money(rentModalQuote.canteen.expected)}</Text></View>
                  <Text style={styles.rentEntryChargeMeta}>Paid {money(rentModalQuote.canteen.paid)} · Due {money(rentModalQuote.canteen.balance)}</Text>
                  {rentModalQuote.canteen.modeLabel ? <Text style={styles.rentEntryChargeMeta}>{rentModalQuote.canteen.modeLabel}</Text> : null}
                  {rentModalQuote.canteen.mealCounts ? <Text style={styles.rentEntryChargeMeta}>Breakfast {rentModalQuote.canteen.mealCounts.breakfast || 0} · Lunch {rentModalQuote.canteen.mealCounts.lunch || 0} · Dinner {rentModalQuote.canteen.mealCounts.dinner || 0}{rentModalQuote.canteen.presentDays ? ` · ${rentModalQuote.canteen.presentDays}/${rentModalQuote.canteen.daysInMonth} days` : ""}</Text> : null}
                </View> : null}
                {rentModalQuote?.lightBill?.applicable || Number(rentModalQuote?.lightBill?.expected || 0) > 0 ? <View style={styles.rentEntryChargeBlock}>
                  <View style={styles.rentEntrySplitRow}><Text style={styles.rentEntrySplitLabel}>Light bill</Text><Text style={styles.rentEntrySplitValue}>{money(rentModalQuote.lightBill.expected)}</Text></View>
                  <Text style={styles.rentEntryChargeMeta}>Paid {money(rentModalQuote.lightBill.paid)} · Due {money(rentModalQuote.lightBill.balance)}</Text>
                  {rentModalQuote.lightBill.modeLabel ? <Text style={styles.rentEntryChargeMeta}>{rentModalQuote.lightBill.modeLabel}</Text> : null}
                  {Array.isArray(rentModalQuote.lightBill.breakdown) && rentModalQuote.lightBill.breakdown.length ? <Text style={styles.rentEntryChargeMeta}>{rentModalQuote.lightBill.breakdown.slice(0, 2).map((part) => typeof part === "string" ? part : `${part.label || "Light bill"}${Number(part.amount || 0) ? ` ${money(part.amount)}` : ""}`).join(" · ")}</Text> : null}
                </View> : null}
                <View style={[styles.rentEntrySplitRow, styles.rentEntryTotalRow]}><Text style={styles.rentEntrySplitLabel}>Total payable</Text><Text style={styles.rentEntrySplitValue}>{money(Math.max(Number(rentModalQuote?.expected ?? rentModal.expected) + Number(rentModalQuote?.discount || 0) - Number(rentModalDiscount || 0), 0) + Number(rentModalQuote?.canteen?.expected || 0) + Number(rentModalQuote?.lightBill?.expected || 0))}</Text></View>
                <View style={styles.rentEntrySplitRow}><Text style={styles.rentEntrySplitLabel}>Total paid</Text><Text style={styles.rentEntrySplitValue}>{money(Number(rentModalQuote?.totalPaid ?? rentModal.paid))}</Text></View>
                <View style={[styles.rentEntrySplitRow, styles.rentEntryBalanceRow]}><Text style={styles.rentEntrySplitLabel}>Balance</Text><Text style={styles.rentEntryBalanceValue}>{money(Number(rentModalQuote?.totalBalance ?? rentModal.outstanding))}</Text></View>
                {!rentModalQuote?.lightBill?.applicable && rentModalQuote?.lightBill?.mode !== "owner_only" ? <Pressable onPress={openLightBillFromRentModal} style={styles.rentEntryLightButton}><Plus size={17} color={RENT_ACCENT} /><Text style={styles.rentEntryLightButtonText}>Add light bill for this tenant</Text></Pressable> : null}
              </View>
              <Text style={styles.rentEntryLabel}>Rent payment amount</Text>
              <TextInput value={rentModalAmount} onChangeText={(value) => { rentModalAmountEdited.current = true; setRentModalAmount(value.replace(/[^\d.]/g, "")); }} keyboardType="decimal-pad" placeholder="0" style={styles.rentEntryInput} />
              {propertyTypeFromTenant(rentModal.tenant) === "bed" && canteenEnabled && (rentModal.tenant.hasCanteen === true || String(rentModal.tenant.hasCanteen || rentModal.tenant.canteen || "").toLowerCase() === "yes") ? <>
                <Text style={styles.rentEntryLabel}>Canteen payment amount</Text>
                <TextInput value={rentModalCanteenAmount} onChangeText={(value) => setRentModalCanteenAmount(value.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" style={styles.rentEntryInput} />
                <Text style={styles.rentEntryHint}>Canteen due for {rentModalMonth}: {money(Number(rentModalQuote?.canteen?.balance || 0))}. Payment is applied to rent first.</Text>
              </> : null}
              <Text style={styles.rentEntryLabel}>Update type</Text>
              <View style={styles.rentEntryModes}>{[["add", "Add to existing"], ["replace", "Edit rent payment"]].map(([mode, label]) => <Pressable key={mode} onPress={() => setRentModalUpdateMode(mode)} style={[styles.rentEntryMode, rentModalUpdateMode === mode && styles.rentEntryModeActive]}><Text style={[styles.rentEntryModeText, rentModalUpdateMode === mode && styles.rentEntryModeTextActive]}>{label}</Text></Pressable>)}</View>
              <Text style={styles.rentEntryHint}>Use “Edit rent payment” to replace the amount already recorded for this month.</Text>
              <Text style={styles.rentEntryLabel}>Monthly discount</Text>
              <TextInput value={rentModalDiscount} onChangeText={(value) => setRentModalDiscount(value.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" style={styles.rentEntryInput} />
              <Text style={styles.rentEntryLabel}>Payment date</Text>
              <TextInput value={rentModalDate} onChangeText={setRentModalDate} placeholder="YYYY-MM-DD" style={styles.rentEntryInput} />
              <Text style={styles.rentEntryLabel}>Rent month</Text>
              <TextInput value={rentModalMonth} onChangeText={updateRentModalMonth} placeholder="YYYY-MM" keyboardType="numeric" style={styles.rentEntryInput} />
              <Text style={styles.rentEntryHint}>Choose the billing month. Payment date is recorded separately.</Text>
              <Text style={styles.rentEntryLabel}>Payment mode</Text>
              <View style={styles.rentEntryModes}>{["Cash", "Online"].map((mode) => <Pressable key={mode} onPress={() => setRentModalMode(mode)} style={[styles.rentEntryMode, rentModalMode === mode && styles.rentEntryModeActive]}><Text style={[styles.rentEntryModeText, rentModalMode === mode && styles.rentEntryModeTextActive]}>{mode}</Text></Pressable>)}</View>
              {rentModalMode === "Online" ? <><Text style={styles.rentEntryLabel}>UTR / reference (optional)</Text><TextInput value={rentModalUtr} onChangeText={setRentModalUtr} placeholder="Payment reference" style={styles.rentEntryInput} /></> : null}
              <Text style={styles.rentEntryLabel}>Payment note (optional)</Text>
              <TextInput value={rentModalNote} onChangeText={setRentModalNote} placeholder="Add a note for this payment" multiline style={[styles.rentEntryInput, styles.rentEntryNote]} />
              <Text style={styles.rentEntryLabel}>Receipt URL (optional)</Text>
              <TextInput value={rentModalReceiptUrl} onChangeText={setRentModalReceiptUrl} placeholder="Paste receipt link" autoCapitalize="none" keyboardType="url" style={styles.rentEntryInput} />
              {(() => {
                const existingEntry = (rentModal.tenant?.rents || []).find((entry) => String(entry?.month || "") === String(rentModal.month || ""));
                const payments = rentPaymentRecords(existingEntry);
                return <View style={styles.previousReceipts}>
                  <Text style={styles.previousReceiptsTitle}>Previous receipts for {rentModal.month}</Text>
                  {payments.length ? payments.map((payment, index) => <Pressable
                    key={payment._id || `${payment.date || "payment"}-${index}`}
                    disabled={!existingEntry?._id}
                    onPress={() => existingEntry?._id && router.push({ pathname: "/system/payment-receipt", params: { id: String(rentModal.tenant._id), rentId: String(existingEntry._id), paymentIndex: String(index), returnTo: "/system/tenants" } })}
                    style={styles.previousReceiptButton}
                  ><Receipt size={16} color={RENT_ACCENT} /><Text style={styles.previousReceiptText}>Receipt {index + 1} - {money(payment.amount ?? payment.rentAmount ?? 0)}</Text></Pressable>) : <Text style={styles.previousReceiptsEmpty}>No payments recorded for this month yet.</Text>}
                </View>;
              })()}
              {propertyTypeFromTenant(rentModal.tenant) === "bed" && canteenEnabled ? <Text style={styles.rentEntryHint}>Canteen service: {rentModal.tenant.hasCanteen || rentModal.tenant.canteen ? "Yes" : "No"}. Change this in Edit Tenant; attendance charges appear in the payment split above.</Text> : null}
              <Text style={styles.rentEntryTotal}>Total payment: {money(Number(rentModalAmount || 0) + Number(rentModalCanteenAmount || 0))}</Text>
              {rentModalError ? <Text style={styles.rentEntryError}>{rentModalError}</Text> : null}
            </ScrollView>
            <View style={styles.rentEntryFooter}>
              <Pressable disabled={rentModalSaving} onPress={() => setRentModal(null)} style={styles.rentEntryCancel}><Text style={styles.rentEntryCancelText}>Cancel</Text></Pressable>
              <Pressable disabled={rentModalSaving} onPress={saveRentFromModal} style={[styles.rentEntrySave, rentModalSaving && styles.disabledButton]}>{rentModalSaving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.rentEntrySaveText}>Save</Text>}</Pressable>
            </View>
          </View> : null}
        </View>
      </Modal>
      <Modal visible={Boolean(summaryModal)} transparent animationType="fade" onRequestClose={() => setSummaryModal("")}>
        <View style={styles.summaryModalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSummaryModal("")} />
          <View style={styles.summaryModal}>
            <View style={styles.summaryModalHeader}>
              <View style={styles.summaryModalHeaderCopy}>
                <Text style={styles.summaryModalTitle}>
                  {summaryModal === "vacant" ? `Vacant ${activeType === "all" ? "units" : activeType === "bed" ? "beds" : activeType === "room" ? "rooms" : "shops"} (${vacantUnitCount})` : summaryModal === "pending" ? `Pending Rents (${pendingSummaryRows.length})` : summaryModal === "upcoming" ? `Upcoming Rents (${upcomingSummaryRows.length})` : summaryModal === "canteenDues" ? `Canteen Dues (${canteenDueRows.length})` : `Canteen Tenants (${canteenTenantRows.length})`}
                </Text>
                <Text style={styles.summaryModalSubtitle}>{activeTypeLabel} rent and occupancy details</Text>
              </View>
              <Pressable onPress={() => setSummaryModal("")} style={styles.summaryModalClose}><Text style={styles.summaryModalCloseText}>X</Text></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.summaryModalBody}>
              {summaryModal === "vacant" ? (vacantRows.length ? vacantRows.map((vacancy, index) => <View key={`${vacancy.unit._id}-${vacancy.bed?.bedNo || index}`} style={styles.summaryModalRow}>
                <View style={styles.summaryModalRowCopy}><Text style={styles.summaryModalRowTitle}>{unitTypeLabel(vacancy.unit)}</Text><Text style={styles.summaryModalRowMeta}>{formatVacancyMeta(vacancy.unit, vacancy.bed)}</Text></View>
                <Pressable onPress={() => { setSummaryModal(""); openAdmissionForVacancy(vacancy); }} style={styles.summaryModalAction}><Text style={styles.summaryModalActionText}>Add tenant</Text></Pressable>
              </View>) : <Text style={styles.summaryModalEmpty}>No vacant units found.</Text>) : null}

              {summaryModal === "pending" ? (pendingSummaryRows.length ? pendingSummaryRows.map((row) => <View key={row.tenant._id} style={styles.summaryModalRow}>
                <View style={styles.summaryModalRowCopy}><Text style={styles.summaryModalRowTitle}>{toDisplayName(row.tenant.name)}</Text><Text style={styles.summaryModalRowMeta}>{formatTenantUnit(row.tenant)} · Due {money(row.totalDue)}</Text></View>
                <Pressable onPress={() => { const monthKeyValue = row.dueMonths?.[0]?.month || key; setSummaryModal(""); openRentModalForMonth(row.tenant, monthKeyValue); }} style={styles.summaryModalAction}><Text style={styles.summaryModalActionText}>Record rent</Text></Pressable>
              </View>) : <Text style={styles.summaryModalEmpty}>No pending rents found.</Text>) : null}

              {summaryModal === "upcoming" ? (upcomingSummaryRows.length ? upcomingSummaryRows.map((row) => {
                const monthItem = rentMonthStatus(currentMonthSummary.get(String(row.tenant._id)), row.tenant, currentCalendarMonth);
                return <View key={row.tenant._id} style={styles.summaryModalRow}>
                  <View style={styles.summaryModalRowCopy}><Text style={styles.summaryModalRowTitle}>{toDisplayName(row.tenant.name)}</Text><Text style={styles.summaryModalRowMeta}>{formatTenantUnit(row.tenant)} · {monthItem.rangeText} · {money(monthItem.totalExpected)}</Text></View>
                  <Pressable onPress={() => { setSummaryModal(""); openRentModalForMonth(row.tenant, currentCalendarMonthKey); }} style={styles.summaryModalAction}><Text style={styles.summaryModalActionText}>View rent</Text></Pressable>
                </View>;
              }) : <Text style={styles.summaryModalEmpty}>No upcoming rents found.</Text>) : null}

              {summaryModal === "canteenDues" ? (canteenDueRows.length ? canteenDueRows.map((entry) => <View key={entry.key} style={styles.summaryModalRow}>
                <View style={styles.summaryModalRowCopy}><Text style={styles.summaryModalRowTitle}>{toDisplayName(entry.tenant.name)}</Text><Text style={styles.summaryModalRowMeta}>{formatTenantUnit(entry.tenant)} · {entry.month} · {entry.mealCount} meals · {money(entry.amount)}</Text></View>
                <Text style={styles.summaryModalStatus}>{String(entry.status).toUpperCase()}</Text>
              </View>) : <Text style={styles.summaryModalEmpty}>No canteen dues found.</Text>) : null}

              {summaryModal === "canteenTenants" ? (canteenTenantRows.length ? canteenTenantRows.map(({ tenant }) => {
                const latest = latestCanteenEntry(tenant);
                return <View key={tenant._id} style={styles.summaryModalRow}>
                  <View style={styles.summaryModalRowCopy}><Text style={styles.summaryModalRowTitle}>{toDisplayName(tenant.name)}</Text><Text style={styles.summaryModalRowMeta}>{formatTenantUnit(tenant)} · {tenant.phoneNo || "No phone"} · {latest?.month || "No canteen history"}</Text></View>
                  <Text style={styles.summaryModalStatus}>{String(latest?.status || "-").toUpperCase()}</Text>
                </View>;
              }) : <Text style={styles.summaryModalEmpty}>No canteen tenants found.</Text>) : null}
            </ScrollView>
            <View style={styles.summaryModalFooter}><Pressable onPress={() => setSummaryModal("")} style={styles.summaryModalDone}><Text style={styles.summaryModalDoneText}>Close</Text></Pressable></View>
          </View>
        </View>
      </Modal>
      <Modal visible={quickModalVisible} transparent animationType="slide" onRequestClose={() => !quickSaving && setQuickModalVisible(false)}>
        <View style={styles.quickModalOverlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => !quickSaving && setQuickModalVisible(false)} /><View style={styles.quickModal}>
          <View style={styles.quickModalHeader}><View style={styles.quickModalHeaderCopy}><Text style={styles.quickModalTitle}>{quickEditing ? "Edit unassigned tenant" : "Quick add tenant"}</Text><Text style={styles.quickModalSubtitle}>Save tenant details now and assign a unit later.</Text></View><Pressable onPress={() => setQuickModalVisible(false)} style={styles.quickModalClose}><Text style={styles.quickModalCloseText}>X</Text></Pressable></View>
          <ScrollView contentContainerStyle={styles.quickModalBody} keyboardShouldPersistTaps="handled">
            <View style={styles.quickField}>
              <Text style={styles.quickFieldLabel}>Tenant section</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Choose tenant property type" onPress={() => setQuickTypeDropdownOpen((open) => !open)} style={styles.quickTypeSelect}>
                <Text style={styles.quickTypeSelectText}>{UNIT_TYPES.find((type) => type.value === quickDraft.propertyType)?.label || activeTypeLabel}</Text>
                <ChevronDown size={18} color={RENT_ACCENT} />
              </Pressable>
              {quickTypeDropdownOpen ? <View style={styles.quickTypeOptions}>{UNIT_TYPES.map((type) => <Pressable key={type.value} onPress={() => { setQuickDraft((current) => ({ ...current, propertyType: type.value })); setQuickTypeDropdownOpen(false); }} style={[styles.quickTypeOption, quickDraft.propertyType === type.value && styles.quickTypeOptionActive]}><Text style={[styles.quickTypeOptionText, quickDraft.propertyType === type.value && styles.quickTypeOptionTextActive]}>{type.label}</Text>{quickDraft.propertyType === type.value ? <Check size={17} color={RENT_ACCENT} /> : null}</Pressable>)}</View> : null}
            </View>
            {[["Tenant name", "name", "Your tenant's full name"], ["Mobile number", "phoneNo", "10-digit mobile number"], ["Monthly rent", "rentAmount", "0"], ["Deposit", "depositAmount", "0"], ["PIN code (optional)", "pincode", "6-digit PIN code"], ["Address (optional)", "address", "House, street, area"]].map(([label, keyName, placeholder]) => <View key={keyName} style={styles.quickField}><Text style={styles.quickFieldLabel}>{label}</Text><TextInput value={String(quickDraft[keyName] ?? "")} onChangeText={(value) => setQuickDraft((current) => ({ ...current, [keyName]: keyName === "phoneNo" ? value.replace(/\D/g, "").slice(0, 10) : keyName === "pincode" ? value.replace(/\D/g, "").slice(0, 6) : keyName === "rentAmount" || keyName === "depositAmount" ? value.replace(/[^\d.]/g, "") : value }))} keyboardType={keyName === "phoneNo" || keyName === "rentAmount" || keyName === "depositAmount" || keyName === "pincode" ? "numeric" : "default"} placeholder={placeholder} style={styles.quickInput} /></View>)}
            <View style={styles.quickField}><FormDateField label="Joining date" value={quickDraft.joiningDate} onChange={(value) => setQuickDraft((current) => ({ ...current, joiningDate: value }))} maximumDate={new Date()} labelStyle={styles.quickFieldLabel} buttonStyle={styles.quickDateButton} textStyle={styles.quickDateText} /></View>
            {quickPinLookupStatus === "loading" ? <Text style={styles.quickPinHint}>Looking up locality, city and state from PIN code…</Text> : null}
            {quickPinLookupStatus === "success" ? <Text style={styles.quickPinHint}>Location details filled from the PIN code. You can edit them.</Text> : null}
            {quickPinLookupStatus === "error" ? <Text style={styles.quickPinError}>Could not find this PIN code. Enter the location details manually.</Text> : null}
            {[['Locality / area', 'nearbyPlace'], ['City', 'city'], ['State', 'state']].map(([label, keyName]) => <View key={keyName} style={styles.quickField}><Text style={styles.quickFieldLabel}>{label}</Text><TextInput value={String(quickDraft[keyName] || '')} onChangeText={(value) => setQuickDraft((current) => ({ ...current, [keyName]: value }))} placeholder={label} style={styles.quickInput} /></View>)}
            <Text style={styles.quickFieldLabel}>First rent cycle</Text><View style={styles.quickCycleRow}>{[["ADVANCE_PAID", "Advance paid"], ["NOT_PAID", "Normal cycle"]].map(([value, label]) => <Pressable key={value} onPress={() => setQuickDraft((current) => ({ ...current, firstRentStatus: value }))} style={[styles.quickCycleOption, quickDraft.firstRentStatus === value && styles.quickCycleOptionActive]}><Text style={[styles.quickCycleText, quickDraft.firstRentStatus === value && styles.quickCycleTextActive]}>{label}</Text></Pressable>)}</View>
            <View style={styles.quickCycleNotes}>
              <Text style={styles.quickCycleNoteTitle} className=""><Text style={styles.quickCycleNoteTitle}>*Advance paid:</Text> Joining month rent is recorded as paid now.</Text>
              <Text style={styles.quickCycleNoteTitle}><Text style={styles.quickCycleNoteTitle}>*Normal cycle:</Text> Rent becomes due after the rent month ends.</Text>
            </View>
            {quickError ? <Text style={styles.quickError}>{quickError}</Text> : null}
          </ScrollView>
          <View style={styles.quickModalActions}><Pressable onPress={() => setQuickModalVisible(false)} disabled={quickSaving} style={styles.quickCancel}><Text style={styles.quickCancelText}>Cancel</Text></Pressable><Pressable onPress={saveQuickTenant} disabled={quickSaving} style={styles.quickSave}>{quickSaving ? <ActivityIndicator color="#fff" /> : <Text style={styles.quickSaveText}>{quickEditing ? "Save changes" : "Save unassigned tenant"}</Text>}</Pressable></View>
        </View></View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F3F5FF" },
  content: { flex: 1, width: "100%", maxWidth: 760, alignSelf: "center", padding: 14 },
  header: { marginBottom: 12, paddingHorizontal: 4 },
  eyebrow: { color: RENT_ACCENT, fontSize: 10, fontWeight: "900", letterSpacing: 1.1 },
  headerTiny: { alignItems: "flex-start" },
  mobilePageHeading: { minHeight: 88, marginTop: 4, marginBottom: 4, paddingHorizontal: 6, flexDirection: "row", alignItems: "center", gap: 10 },
  mobilePageIcon: { width: 54, height: 54, flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: 27, backgroundColor: "#DDEAFF" },
  mobilePageHeadingCopy: { flex: 1, minWidth: 0 },
  mobilePageTitle: { color: "#10224A", fontSize: 21, lineHeight: 25, fontWeight: "900" },
  mobilePageSubtitle: { marginTop: 2, color: "#647394", fontSize: 11, lineHeight: 14, fontWeight: "600" },
  mobilePageMeta: { marginTop: 2, color: "#647394", fontSize: 9, fontWeight: "700" },
  mobilePageArt: { width: 88, height: 68, flexShrink: 0 },
  scroller: { flex: 1, minHeight: 0 },
  scrollContent: { flexGrow: 1, paddingBottom: 112, gap: 10 },
  title: { marginTop: 3, fontSize: 21, lineHeight: 26, fontWeight: "900", color: "#16254A" },
  subtitle: { marginTop: 2, color: "#647394", fontSize: 11, fontWeight: "600" },
  addButton: { height: 44, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 14, backgroundColor: RENT_ACCENT, ...systemShadow },
  addButtonTiny: { flexGrow: 1, justifyContent: "center" },
  historyButton: { width: 42, height: 42, marginRight: 7, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 13, backgroundColor: S.card, ...systemShadow },
  addButtonText: { color: colors.surface, fontSize: 13, fontWeight: "700" },
  vacantHeaderButton: { height: 44, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 13, backgroundColor: S.card, ...systemShadow },
  vacantHeaderButtonActive: { borderColor: RENT_ACCENT, backgroundColor: "#E9EDFF" },
  vacantHeaderButtonText: { color: RENT_ACCENT, fontSize: 13, fontWeight: "800" },
  vacantHeaderButtonTextActive: { color: RENT_ACCENT },
  typeTabs: { height: 34, marginBottom: 2, flexDirection: "row", gap: 7, padding: 3, borderRadius: 13, backgroundColor: "#E8ECFA" },
  typeTab: { flex: 1, minWidth: 0, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  typeTabActive: { backgroundColor: RENT_ACCENT, ...systemShadow },
  typeTabText: { width: "100%", color: "#45577A", fontSize: 11, lineHeight: 14, fontWeight: "800", textAlign: "center" },
  typeTabTextActive: { color: "#FFF" },
  typeTabCount: { width: "100%", marginTop: 1, color: "#7481A0", fontSize: 10, fontWeight: "800", textAlign: "center" },
  actionsToggle: { minHeight: 70, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: "#DCE3F8", borderRadius: 18, backgroundColor: "#F7F8FF" },
  actionsToggleIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#E6EBFF" },
  actionsToggleCopy: { flex: 1 },
  actionsToggleTitle: { color: "#1B2A4F", fontSize: 14, fontWeight: "900" },
  actionsToggleHint: { marginTop: 3, color: "#7180A3", fontSize: 10, fontWeight: "600" },
  actionsToggleArrow: { color: RENT_ACCENT, fontSize: 27, fontWeight: "700" },
  actionGrid: { padding: 10, flexDirection: "row", flexWrap: "wrap", gap: 8, borderWidth: 1, borderColor: "#DCE3F8", borderRadius: 16, backgroundColor: "#FFF" },
  actionTile: { width: "48%", minHeight: 54, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#E5EAF8", borderRadius: 12, backgroundColor: "#FBFCFF" },
  actionTileIcon: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#E9EDFF" },
  actionTileText: { flex: 1, color: "#26375D", fontSize: 11, fontWeight: "800" },
  metricStrip: { gap: 8, paddingVertical: 2, paddingRight: 8 },
  metricCard: { width: 130, minHeight: 70, padding: 9, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 15 },
  metricLoading: { opacity: 0.72 },
  metricblue: { borderColor: "#C8D8FF", backgroundColor: "#EAF1FF" },
  metricgreen: { borderColor: "#BDEBD8", backgroundColor: "#E8FBF2" },
  metricorange: { borderColor: "#F6DCAA", backgroundColor: "#FFF6E7" },
  metricrose: { borderColor: "#F5CED8", backgroundColor: "#FFF0F4" },
  metricpurple: { borderColor: "#DCD5FF", backgroundColor: "#F2EFFF" },
  metricIcon: { width: 37, height: 37, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  metricIconblue: { backgroundColor: "#D4E3FF" },
  metricIcongreen: { backgroundColor: "#CDF3E2" },
  metricIconorange: { backgroundColor: "#FFEAC4" },
  metricIconrose: { backgroundColor: "#FFDDE6" },
  metricIconpurple: { backgroundColor: "#E5DEFF" },
  metricIconGlyph: { color: RENT_ACCENT, fontSize: 19, fontWeight: "900" },
  metricText: { flex: 1, minWidth: 0 },
  metricValue: { color: "#172649", fontSize: 16, fontWeight: "900" },
  metricLabel: { marginTop: 2, color: "#4F5F7D", fontSize: 9, fontWeight: "700" },
  launchRow: { flexDirection: "row", gap: 8 },
  launchButton: { flex: 1, minWidth: 0, minHeight: 43, paddingHorizontal: 4, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 12 },
  launchFormer: { backgroundColor: RENT_ACCENT },
  launchVacant: { backgroundColor: RENT_TEAL },
  launchQuick: { backgroundColor: RENT_AMBER },
  launchButtonText: { color: "#FFF", textAlign: "center", fontSize: 10, fontWeight: "900" },
  launchBedGlyph: { color: "#FFF", fontSize: 16, fontWeight: "900" },
  searchRow: { marginTop: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  searchBox: { flex: 1, minHeight: 45, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#D8E0F4", borderRadius: 12, backgroundColor: "#FFF" },
  searchInput: { flex: 1, minHeight: 44, marginLeft: 8, fontSize: 13, color: "#1E2D50" },
  locationFilterToggle: { minHeight: 54, marginTop: 0, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#DCE3F8", borderRadius: 15, backgroundColor: "#FFF" },
  locationFilterCopy: { flexDirection: "row", alignItems: "center", gap: 9 },
  filterToggleRight: { flexDirection: "row", alignItems: "center", gap: 5 },
  locationFilterTitle: { color: "#1B2A4F", fontSize: 13, fontWeight: "900" },
  locationFilterHint: { marginTop: 2, color: "#72809F", fontSize: 10 },
  locationFilterCount: { color: RENT_ACCENT, fontSize: 10, fontWeight: "900" },
  locationFilterPanel: { marginTop: -4, padding: 11, gap: 8, borderWidth: 1, borderColor: "#DCE3F8", borderRadius: 14, backgroundColor: "#FFF" },
  locationFilterSelect: { minHeight: 42, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderWidth: 1, borderColor: "#D8E0F4", borderRadius: 10, backgroundColor: "#FFF" },
  locationYearValue: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 5 },
  locationFilterLabel: { color: "#667492", fontSize: 11, fontWeight: "800" },
  locationFilterValue: { flex: 1, color: RENT_ACCENT, fontSize: 12, fontWeight: "800", textAlign: "right" },
  locationFilterReset: { minHeight: 36, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#EEF1FF" },
  locationFilterResetText: { color: RENT_ACCENT, fontSize: 11, fontWeight: "900" },
  summary: { minHeight: 78, marginTop: 12, padding: 14, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: S.border, borderRadius: 18, backgroundColor: S.card, ...systemShadow },
  summaryItem: { flex: 1 },
  summaryDivider: { width: 1, height: 38, marginHorizontal: 12, backgroundColor: S.border },
  summaryLabel: { color: S.muted, fontSize: 11, fontWeight: "800" },
  summaryValue: { marginTop: 6, color: S.orange, fontSize: 16, fontWeight: "900" },
  overdueValue: { color: S.red },
  filters: { marginTop: 10, flexDirection: "row", gap: 7 },
  filter: { minWidth: 108, height: 40, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 14, backgroundColor: S.card },
  filterActive: { borderColor: RENT_ACCENT, backgroundColor: "#E9EDFF" },
  filterText: { color: S.muted, fontSize: 11, fontWeight: "800" },
  filterTextActive: { color: RENT_ACCENT },
  monthNavigator: { padding: 11, borderWidth: 1, borderColor: "#DCE3F8", borderRadius: 16, backgroundColor: "#FFF" },
  monthNavigatorHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  monthNavigatorTitle: { color: "#697896", fontSize: 10, fontWeight: "800" },
  monthNavigatorRange: { marginTop: 2, color: "#1B2A4F", fontSize: 13, fontWeight: "900" },
  monthYearButton: { paddingHorizontal: 10, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 9, backgroundColor: "#EEF1FF" },
  monthYearButtonText: { color: RENT_ACCENT, fontSize: 11, fontWeight: "900" },
  yearDropdown: { maxHeight: 176, overflow: "hidden", borderWidth: 1, borderColor: "#D8E0F4", borderRadius: 10, backgroundColor: "#FFF" },
  yearDropdownList: { paddingVertical: 3 },
  yearDropdownOption: { minHeight: 42, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#EDF0F8" },
  yearDropdownOptionSelected: { backgroundColor: "#EEF1FF" },
  yearDropdownOptionText: { color: "#465786", fontSize: 13, fontWeight: "700" },
  yearDropdownOptionTextSelected: { color: RENT_ACCENT, fontWeight: "900" },
  monthNavigatorChips: { marginTop: 8, flexDirection: "row", gap: 6 },
  monthNavigatorChip: { flex: 1, minHeight: 31, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#F0F2FF" },
  monthNavigatorChipCurrent: { backgroundColor: "#DDE4FF" },
  monthNavigatorChipText: { color: "#465786", fontSize: 10, fontWeight: "800" },
  monthNavigatorChipTextCurrent: { color: RENT_ACCENT },
  propertyTabs: { gap: 8, paddingVertical: 2 },
  propertyTab: { width: 176, minHeight: 60, padding: 9, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#E0E6F5", borderRadius: 15, backgroundColor: "#FFF" },
  propertyTabActive: { borderWidth: 2, borderColor: RENT_ACCENT, backgroundColor: "#EEF2FF" },
  propertyTabIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#E9EDFF" },
  propertyTabIconActive: { backgroundColor: RENT_ACCENT },
  propertyTabGlyph: { color: RENT_ACCENT, fontSize: 19, fontWeight: "900" },
  propertyTabCopy: { flex: 1, minWidth: 0 },
  propertyTabName: { color: "#27385E", fontSize: 11, fontWeight: "900" },
  propertyTabNameActive: { color: "#182B59" },
  propertyTabHint: { marginTop: 2, color: "#7583A1", fontSize: 9, fontWeight: "600" },
  wingTabs: { gap: 7 },
  wingTab: { minHeight: 32, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#DBE2F5", borderRadius: 18, backgroundColor: "#FFF" },
  wingTabActive: { borderColor: RENT_ACCENT, backgroundColor: RENT_ACCENT },
  wingTabText: { color: "#566787", fontSize: 10, fontWeight: "800" },
  wingTabTextActive: { color: "#FFF" },
  tenantListHeading: { marginTop: 2, paddingHorizontal: 3, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  tenantListTitle: { color: "#1C2A4C", fontSize: 15, fontWeight: "900" },
  tenantListHint: { marginTop: 2, color: "#73809B", fontSize: 10, fontWeight: "600" },
  tenantCount: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, backgroundColor: "#E9EDFF", color: RENT_ACCENT, fontSize: 10, fontWeight: "900" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { paddingTop: 14, paddingBottom: 34, gap: 12 },
  propertyGroup: { gap: 10 },
  propertyHeading: { minHeight: 34, paddingHorizontal: 4, flexDirection: "row", alignItems: "center", gap: 10 },
  propertyHeadingLine: { flex: 1, height: 1, backgroundColor: "#D8E1F7" },
  propertyHeadingPill: { maxWidth: "72%", minHeight: 32, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D2DCFA", borderRadius: 999, backgroundColor: "#EFF2FF" },
  propertyHeadingText: { color: RENT_ACCENT, fontSize: 13, fontWeight: "900", textAlign: "center" },
  roomSeparator: { marginTop: 2, flexDirection: "row", alignItems: "center", gap: 8 },
  roomSeparatorLine: { flex: 1, height: 1, backgroundColor: "#D9E0F4" },
  roomSeparatorText: { paddingHorizontal: 9, paddingVertical: 4, borderWidth: 1, borderColor: "#D2DCFA", borderRadius: 12, backgroundColor: "#F4F6FF", color: "#3A4F86", fontSize: 10, fontWeight: "900" },
  wingTenantGroup: { gap: 8 },
  wingHeading: { paddingHorizontal: 8, marginTop: 2 },
  wingHeadingText: { color: S.muted, fontSize: 12, fontWeight: "800" },
  vacancyCard: { minHeight: 72, padding: 11, flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: "#DCE3F8", borderRadius: 15, backgroundColor: "#FFF" },
  vacancyCopy: { flex: 1, minWidth: 0 },
  vacancyTitle: { color: S.text, fontSize: 14, fontWeight: "900" },
  vacancyMeta: { marginTop: 4, color: S.muted, fontSize: 12, fontWeight: "700" },
  vacancyButton: { minHeight: 36, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10, backgroundColor: RENT_ACCENT },
  vacancyButtonText: { color: colors.surface, fontSize: 12, fontWeight: "900" },
  assignBanner: { minHeight: 56, paddingHorizontal: 12, paddingVertical: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, borderWidth: 1, borderColor: "#BFD2F6", borderRadius: 12, backgroundColor: "#EAF2FF" },
  assignBannerText: { flex: 1, color: "#26385E", fontSize: 12, fontWeight: "800" },
  assignBannerCancel: { color: RENT_ACCENT, fontSize: 12, fontWeight: "900" },
  quickIntro: { minHeight: 76, padding: 12, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: S.border, borderRadius: 16, backgroundColor: S.card },
  quickIntroCopy: { flex: 1 },
  quickIntroTitle: { color: S.text, fontSize: 15, fontWeight: "900" },
  quickIntroText: { marginTop: 4, color: S.muted, fontSize: 11, lineHeight: 15 },
  quickPrimary: { minHeight: 40, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 10, backgroundColor: RENT_ACCENT },
  quickPrimaryText: { color: "#FFF", fontSize: 12, fontWeight: "900" },
  quickTenantCard: { padding: 12, borderWidth: 1, borderColor: S.border, borderRadius: 16, backgroundColor: S.card, ...systemShadow },
  quickTenantHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  quickAvatar: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: S.soft },
  quickAvatarText: { color: RENT_ACCENT, fontSize: 20, fontWeight: "900" },
  quickTenantIdentity: { flex: 1, minWidth: 0 },
  quickTenantName: { color: S.text, fontSize: 15, fontWeight: "900" },
  quickTenantPhone: { marginTop: 2, color: S.muted, fontSize: 11, fontWeight: "700" },
  quickTenantType: { alignSelf: "flex-start", marginTop: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 9, backgroundColor: "#E9EDFF", color: RENT_ACCENT, fontSize: 9, fontWeight: "800" },
  quickTenantStats: { marginTop: 10, paddingVertical: 9, flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: S.border },
  quickTenantStat: { flex: 1, minWidth: 0 },
  quickTenantStatLabel: { color: S.muted, fontSize: 9, fontWeight: "700" },
  quickTenantStatValue: { marginTop: 3, color: S.text, fontSize: 11, fontWeight: "900" },
  quickTenantActions: { marginTop: 10, flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  quickEditButton: { minHeight: 36, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 9, backgroundColor: "#FFF" },
  quickEditText: { color: RENT_ACCENT, fontSize: 11, fontWeight: "900" },
  quickAssignButton: { minHeight: 36, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: RENT_ACCENT },
  quickAssignText: { color: "#FFF", fontSize: 11, fontWeight: "900" },
  loadMoreButton: { minHeight: 44, marginTop: 6, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 14, backgroundColor: S.card, ...systemShadow },
  loadMoreButtonText: { color: RENT_ACCENT, fontSize: 13, fontWeight: "900" },
  tenantRow: { minHeight: 82, overflow: "hidden", borderWidth: 1, borderLeftWidth: 4, borderColor: "#DEE4F3", borderLeftColor: RENT_ACCENT, borderRadius: 17, backgroundColor: "#FFF", ...systemShadow, position: "relative" },
  tenantRowTiny: { alignItems: "stretch" },
  tenantRowPaid: { borderColor: "#BCEBD2", borderLeftColor: "#16A34A" },
  tenantRowDue: { borderColor: "#F1C9D1", borderLeftColor: "#DC2626" },
  tenantRowPending: { borderColor: "#F3D28B", borderLeftColor: "#F59E0B" },
  tenantRowUpcoming: { borderColor: "#D8D9FE", borderLeftColor: "#6366F1" },
  tenantAlert: { borderColor: "#F2D8DE", borderLeftColor: "#E05E78" },
  tenantTopRow: { width: "100%", flexDirection: "row", alignItems: "center" },
  tenantMain: { flex: 1, minWidth: 0, minHeight: 96, padding: 10, flexDirection: "row", alignItems: "center" },
  photoFrame: { width: 62, height: 62, borderRadius: 18, overflow: "hidden", backgroundColor: "#E9EDFF", position: "relative" },
  tenantPhoto: { width: "100%", height: "100%" },
  photoEditButton: { position: "absolute", right: 3, bottom: 3, minWidth: 29, height: 21, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: "rgba(10,50,129,.9)" },
  photoEditButtonText: { color: "#FFF", fontSize: 8, fontWeight: "900" },
  photoFallback: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#E9EDFF" },
  photoFallbackText: { color: RENT_ACCENT, fontSize: 27, fontWeight: "900" },
  avatar: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: S.soft },
  avatarText: { color: S.deep, fontSize: 17, fontWeight: "900" },
  tenantInfo: { flex: 1, minWidth: 0, marginLeft: 11, paddingRight: 5 },
  tenantName: { color: "#1D2B4D", fontSize: 16, fontWeight: "900", lineHeight: 21, flexShrink: 1 },
  badgeRow: { marginTop: 5, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 5 },
  cycleBadge: { maxWidth: 128, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, overflow: "hidden", backgroundColor: "#DDF3FA", color: "#0879A8", fontSize: 9, fontWeight: "900" },
  unitPill: { alignSelf: "flex-start", maxWidth: "100%", marginTop: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, overflow: "hidden", backgroundColor: "#F4A9B9", color: "#FFF", fontSize: 10, fontWeight: "900" },
  depositPhoneRow: { marginTop: 5, flexDirection: "row", alignItems: "center", gap: 5 },
  depositPhoneText: { maxWidth: 120, color: S.muted, fontSize: 10, fontWeight: "800" },
  scheduledLeaveNote: { marginTop: 5, color: "#C43E32", fontSize: 10, fontWeight: "800" },
  depositPhoneDivider: { color: S.subtle, fontSize: 10, fontWeight: "900" },
  inlineFinance: { marginTop: 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  tenantMeta: { color: S.muted, fontSize: 10, fontWeight: "700", flexShrink: 1 },
  currentPending: { marginTop: 4, color: S.orange, fontSize: 11, fontWeight: "800" },
  statusRow: { marginTop: 5, flexDirection: "row", alignItems: "center" },
  tenantSideActions: { width: 112, marginRight: 7, alignItems: "flex-end", gap: 6 },
  dueTopButton: { maxWidth: "100%", minHeight: 36, paddingHorizontal: 9, paddingVertical: 4, alignItems: "flex-end", justifyContent: "center", borderWidth: 1, borderColor: "#F2C5CC", borderRadius: 10, backgroundColor: "#FFF0F4" },
  dueTopLabel: { color: "#A62F43", fontSize: 8, fontWeight: "800" },
  dueTopAmount: { maxWidth: "100%", color: "#A62F43", fontSize: 11, fontWeight: "900" },
  monthScroll: { width: "100%" },
  monthStrip: { paddingHorizontal: 0, paddingBottom: 0, flexDirection: "row", alignItems: "stretch", gap: 0 },
  monthBox: { minWidth: 0, height: 136, paddingHorizontal: 6, paddingTop: 10, paddingBottom: 9, alignItems: "center", justifyContent: "flex-start", borderWidth: 1, borderColor: "#DCE3F8", backgroundColor: "#FBFCFF" },
  monthBoxPaid: { borderColor: "#BCEBD2", backgroundColor: "#F0FFF6" },
  monthBoxDue: { borderColor: "#F1C9D1", backgroundColor: "#FFF5F6" },
  monthBoxUpcoming: { borderColor: "#F3D28B", backgroundColor: "#FFFAED" },
  monthBoxUpcomingLater: { borderColor: "rgba(99, 102, 241, 0.18)", backgroundColor: "#F5F7FF" },
  monthBoxInactive: { borderColor: S.border, backgroundColor: S.pale, opacity: 0.75 },
  monthName: { width: "100%", height: 17, color: S.text, fontSize: 10, lineHeight: 14, fontWeight: "900", textAlign: "center" },
  monthStatusPill: { width: "100%", height: 27, marginTop: 8, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 999 },
  monthPaidPill: { borderColor: "#8FE7B1", backgroundColor: "#E7FFF0" },
  monthDuePill: { borderColor: "#F0A0A0", backgroundColor: "#FFF0ED" },
  monthUpcomingPill: { borderColor: "#F2D18A", backgroundColor: "#FFF0C9" },
  monthUpcomingPillLater: { borderColor: "#C7D2FE", backgroundColor: "#E0E7FF" },
  monthInactivePill: { borderColor: S.border, backgroundColor: S.card },
  monthStatusText: { width: "100%", textAlign: "center", fontSize: 9, lineHeight: 12, fontWeight: "900" },
  monthPaidText: { color: S.mid },
  monthDueText: { color: S.red },
  monthUpcomingText: { color: "#9C6100" },
  monthUpcomingTextLater: { color: "#3730A3" },
  monthRange: { width: "100%", height: 14, marginTop: 8, color: S.text, fontSize: 9, lineHeight: 12, fontWeight: "800", textAlign: "center" },
  monthRent: { width: "100%", height: 14, marginTop: 6, color: S.text, fontSize: 9, lineHeight: 12, fontWeight: "900", textAlign: "center" },
  monthTotal: { width: "100%", height: 14, marginTop: 5, color: RENT_ACCENT, fontSize: 9, lineHeight: 12, fontWeight: "900", textAlign: "center" },
  monthPlaceholderText: { color: S.subtle },
  canteenBadge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: "hidden" },
  canteenTaken: { backgroundColor: "#DDF3E5" },
  canteenNotTaken: { backgroundColor: S.pale },
  canteenText: { fontSize: 10, fontWeight: "900" },
  canteenTakenText: { color: S.mid },
  canteenNotTakenText: { color: S.muted },
  paymentStatus: { marginTop: 5, color: S.orange, fontSize: 11, fontWeight: "800" },
  paymentPaid: { color: S.mid },
  paymentOverdue: { color: S.red },
  rentButton: { width: 58, height: 58, alignItems: "center", justifyContent: "center", borderLeftWidth: 1, borderLeftColor: "#E8ECF6" },
  rentButtonTiny: { width: 50 },
  rentButtonText: { marginTop: 3, color: RENT_ACCENT, fontSize: 10, fontWeight: "800" },
  disabledButton: { opacity: 0.35 },
  empty: { flex: 1, minHeight: 250, alignItems: "center", justifyContent: "center", padding: 24 },
  emptyTitle: { marginTop: 10, color: S.text, fontSize: 17, fontWeight: "900" },
  emptyText: { marginTop: 5, color: S.muted, textAlign: "center" },
  error: { color: S.red, textAlign: "center" },
  retry: { marginTop: 12, color: RENT_ACCENT, fontWeight: "800" },
  summaryModalOverlay: { flex: 1, justifyContent: "center", padding: 16, backgroundColor: "rgba(17,27,42,.56)" },
  summaryModal: { width: "100%", maxWidth: 560, maxHeight: "84%", overflow: "hidden", borderRadius: 17, backgroundColor: "#FFF" },
  summaryModalHeader: { minHeight: 68, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: RENT_ACCENT },
  summaryModalHeaderCopy: { flex: 1, minWidth: 0 },
  summaryModalTitle: { color: "#FFF", fontSize: 17, fontWeight: "900" },
  summaryModalSubtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 11 },
  summaryModalClose: { width: 35, height: 35, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.58)", borderRadius: 9, backgroundColor: "rgba(255,255,255,.12)" },
  summaryModalCloseText: { color: "#FFF", fontSize: 25, lineHeight: 28 },
  summaryModalBody: { padding: 12, gap: 8 },
  summaryModalRow: { minHeight: 64, padding: 11, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: "#E0E7F5", borderRadius: 12, backgroundColor: "#FBFCFF" },
  summaryModalRowCopy: { flex: 1, minWidth: 0 },
  summaryModalRowTitle: { color: S.text, fontSize: 13, fontWeight: "900" },
  summaryModalRowMeta: { marginTop: 4, color: S.muted, fontSize: 10, lineHeight: 14, fontWeight: "600" },
  summaryModalAction: { minHeight: 36, paddingHorizontal: 11, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: RENT_ACCENT },
  summaryModalActionText: { color: "#FFF", fontSize: 10, fontWeight: "900" },
  summaryModalStatus: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 9, backgroundColor: "#FFF2D8", color: "#A56700", fontSize: 9, fontWeight: "900" },
  summaryModalEmpty: { padding: 22, color: S.muted, textAlign: "center", fontSize: 13, fontWeight: "700" },
  summaryModalFooter: { padding: 12, borderTopWidth: 1, borderColor: S.border },
  summaryModalDone: { minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: RENT_ACCENT },
  summaryModalDoneText: { color: "#FFF", fontSize: 13, fontWeight: "900" },
  rentEntryOverlay: { flex: 1, justifyContent: "center", padding: 16, backgroundColor: "rgba(17,27,42,.56)" },
  rentEntryModal: { width: "100%", maxWidth: 500, maxHeight: "88%", overflow: "hidden", borderRadius: 17, backgroundColor: "#FFF" },
  rentEntryHeader: { minHeight: 68, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: RENT_ACCENT },
  rentEntryHeaderCopy: { flex: 1, minWidth: 0 },
  rentEntryTitle: { color: "#FFF", fontSize: 17, fontWeight: "900" },
  rentEntrySubtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 11 },
  rentEntryClose: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.58)", borderRadius: 9, backgroundColor: "rgba(255,255,255,.12)" },
  rentEntryCloseText: { color: "#FFF", fontSize: 24, lineHeight: 27 },
  rentEntryBody: { padding: 15, gap: 8 },
  allocationBody: { padding: 15, gap: 9 },
  allocationDueCard: { padding: 12, borderWidth: 1, borderColor: "#DDE5FF", borderRadius: 12, backgroundColor: "#F5F7FF" },
  allocationSectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  allocationSectionTitle: { color: S.text, fontSize: 13, fontWeight: "900" },
  allocationDueTotal: { color: RENT_ACCENT, fontSize: 14, fontWeight: "900" },
  allocationDueRow: { minHeight: 34, marginTop: 5, paddingTop: 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#E2E8FA" },
  allocationDueMonth: { color: S.muted, fontSize: 12, fontWeight: "700" },
  allocationDueAmount: { color: S.text, fontSize: 12, fontWeight: "900" },
  allocationEmpty: { marginTop: 6, color: S.muted, fontSize: 11, lineHeight: 16 },
  allocationLabel: { marginTop: 3, color: S.text, fontSize: 12, fontWeight: "800" },
  allocationRequired: { color: "#D93025" },
  allocationPreview: { padding: 11, borderWidth: 1, borderColor: "#BCEBD8", borderRadius: 11, backgroundColor: "#F1FFF7" },
  allocationLoading: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 8 },
  allocationLoadingText: { color: RENT_ACCENT, fontSize: 11, fontWeight: "700" },
  allocationPreviewRow: { minHeight: 32, marginTop: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#D9F2E5" },
  allocationPreviewMonth: { color: S.text, fontSize: 11, fontWeight: "700" },
  allocationPreviewAmount: { color: "#137641", fontSize: 12, fontWeight: "900" },
  allocationLimitError: { color: "#D93025", fontSize: 11, lineHeight: 16, fontWeight: "700" },
  allocationConfirmRow: { padding: 10, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#F1D38B", borderRadius: 10, backgroundColor: "#FFFAED" },
  allocationCheckbox: { width: 21, height: 21, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#B8C4DD", borderRadius: 5, backgroundColor: "#FFF" },
  allocationCheckboxActive: { borderColor: RENT_ACCENT, backgroundColor: RENT_ACCENT },
  allocationConfirmText: { flex: 1, color: "#6D5200", fontSize: 11, lineHeight: 16, fontWeight: "700" },
  rentEntrySummary: { marginBottom: 5, padding: 12, borderRadius: 11, borderWidth: 1, borderColor: "#DDE5FF", backgroundColor: "#F5F7FF" },
  rentEntrySectionTitle: { color: S.text, fontSize: 14, fontWeight: "900" },
  rentEntrySummaryLabel: { color: S.muted, fontSize: 10, fontWeight: "800" },
  rentEntrySummaryValue: { marginTop: 3, color: S.text, fontSize: 19, fontWeight: "900" },
  rentEntrySummaryMeta: { marginTop: 2, color: S.muted, fontSize: 10 },
  rentEntrySplitRow: { marginTop: 7, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  rentEntrySplitLabel: { color: S.muted, fontSize: 12, fontWeight: "700" },
  rentEntrySplitValue: { color: S.text, fontSize: 12, fontWeight: "900" },
  rentEntryChargeBlock: { marginTop: 8, padding: 9, borderWidth: 1, borderColor: "#DDE5FF", borderRadius: 9, backgroundColor: "#FFF" },
  rentEntryChargeMeta: { marginTop: 4, color: S.muted, fontSize: 10, lineHeight: 14 },
  rentEntryTotalRow: { paddingTop: 8, borderTopWidth: 1, borderColor: "#DDE5FF" },
  rentEntryBalanceRow: { marginTop: 9, paddingTop: 8, borderTopWidth: 1, borderColor: "#DDE5FF" },
  rentEntryBalanceValue: { color: "#D93025", fontSize: 14, fontWeight: "900" },
  rentEntryLabel: { marginTop: 4, color: S.text, fontSize: 11, fontWeight: "800" },
  rentEntryInput: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: S.border, borderRadius: 9, backgroundColor: "#FFF", color: S.text, fontSize: 13 },
  previousReceipts: { marginTop: 7, padding: 11, gap: 7, borderWidth: 1, borderColor: "#D7E1F2", borderRadius: 10, backgroundColor: "#F7FAFD" },
  previousReceiptsTitle: { color: "#21476B", fontSize: 12, fontWeight: "900" },
  previousReceiptButton: { minHeight: 34, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, borderWidth: 1, borderColor: RENT_ACCENT, borderRadius: 6, backgroundColor: "#FFF" },
  previousReceiptText: { color: RENT_ACCENT, fontSize: 11, fontWeight: "800" },
  previousReceiptsEmpty: { color: S.muted, fontSize: 10, lineHeight: 14 },
  rentEntryHint: { marginTop: -2, color: S.muted, fontSize: 10, lineHeight: 15 },
  rentEntryLightButton: { minHeight: 42, marginTop: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: 1, borderColor: RENT_ACCENT, borderRadius: 10, backgroundColor: "#FFF" },
  rentEntryLightButtonText: { color: RENT_ACCENT, fontSize: 12, fontWeight: "900" },
  rentEntryTotal: { paddingVertical: 10, color: S.text, fontSize: 13, fontWeight: "900" },
  rentEntryModes: { flexDirection: "row", gap: 8 },
  rentEntryMode: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 9, backgroundColor: "#FFF" },
  rentEntryModeActive: { borderColor: RENT_ACCENT, backgroundColor: "#EEF1FF" },
  rentEntryModeText: { color: S.muted, fontSize: 12, fontWeight: "800" },
  rentEntryModeTextActive: { color: RENT_ACCENT },
  rentEntryNote: { minHeight: 70, paddingTop: 10, textAlignVertical: "top" },
  rentEntryError: { color: "#D93025", fontSize: 11, fontWeight: "700" },
  rentEntryFooter: { padding: 12, flexDirection: "row", justifyContent: "flex-end", gap: 8, borderTopWidth: 1, borderColor: S.border },
  photoEditorOverlay: { flex: 1, justifyContent: "center", padding: 16, backgroundColor: "rgba(17,27,42,.58)" },
  photoEditorModal: { width: "100%", maxWidth: 480, overflow: "hidden", alignSelf: "center", borderRadius: 18, backgroundColor: "#FFF", ...systemShadow },
  photoEditorHeader: { minHeight: 66, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#3977EF" },
  photoEditorHeaderCopy: { flex: 1, minWidth: 0 },
  photoEditorTitle: { color: "#FFF", fontSize: 17, fontWeight: "900" },
  photoEditorSubtitle: { marginTop: 2, color: "rgba(255,255,255,.85)", fontSize: 11, fontWeight: "700" },
  photoEditorClose: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.65)", borderRadius: 9, backgroundColor: "rgba(255,255,255,.12)" },
  photoEditorCloseText: { color: "#FFF", fontSize: 24, lineHeight: 27 },
  photoEditorBody: { padding: 16 },
  photoEditorPreview: { width: "100%", height: 270, overflow: "hidden", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 13, backgroundColor: "#F4F7FC" },
  photoEditorImage: { width: "100%", height: "100%" },
  photoEditorActions: { marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  photoEditorAction: { flexGrow: 1, minWidth: "46%", minHeight: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D9F5", borderRadius: 9, backgroundColor: "#F5F8FF" },
  photoEditorActionText: { color: "#0A3281", fontSize: 12, fontWeight: "900" },
  photoEditorError: { marginTop: 10, color: "#D93025", fontSize: 11, fontWeight: "800" },
  photoEditorFooter: { padding: 12, flexDirection: "row", justifyContent: "flex-end", gap: 8, borderTopWidth: 1, borderColor: S.border },
  photoEditorCancel: { minWidth: 94, minHeight: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 9, backgroundColor: "#FFF" },
  photoEditorCancelText: { color: S.text, fontSize: 12, fontWeight: "900" },
  photoEditorSave: { minWidth: 110, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#3977EF" },
  photoEditorSaveText: { color: "#FFF", fontSize: 12, fontWeight: "900" },
  rentEntryCancel: { minHeight: 42, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 9, backgroundColor: "#FFF" },
  rentEntryCancelText: { color: S.text, fontSize: 12, fontWeight: "800" },
  rentEntrySave: { minWidth: 130, minHeight: 42, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: RENT_ACCENT },
  rentEntrySaveText: { color: "#FFF", fontSize: 12, fontWeight: "900" },
  profileModalAvatar: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "rgba(255,255,255,.2)" },
  profileModalInitial: { color: "#FFF", fontSize: 22, fontWeight: "900" },
  profileModalCard: { width: "100%", maxWidth: 560, maxHeight: "96%" },
  profileTabs: { flexDirection: "row", gap: 5, paddingHorizontal: 8, paddingTop: 8, backgroundColor: "#FFF", borderBottomWidth: 1, borderColor: S.border },
  profileTab: { flex: 1, minHeight: 42, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  profileTabActive: { borderBottomColor: RENT_ACCENT },
  profileTabText: { color: S.muted, textAlign: "center", fontSize: 10, fontWeight: "800" },
  profileTabTextActive: { color: RENT_ACCENT },
  profileModalBody: { padding: 12, gap: 9 },
  profileModalStatus: { flexDirection: "row", justifyContent: "space-between", gap: 8, padding: 10, borderRadius: 10, backgroundColor: "#EEF2FF" },
  profileModalStatusText: { color: RENT_ACCENT, fontSize: 10, fontWeight: "900" },
  profileModalSectionTitle: { marginTop: 5, color: S.text, fontSize: 14, fontWeight: "900" },
  profileModalGrid: { gap: 8 },
  profileModalField: { minHeight: 53, padding: 10, justifyContent: "center", borderWidth: 1, borderColor: "#E0E7F5", borderRadius: 10, backgroundColor: "#FBFCFF" },
  profileModalLabel: { color: S.muted, fontSize: 10, fontWeight: "700" },
  profileModalValue: { marginTop: 3, color: S.text, fontSize: 13, fontWeight: "800" },
  profileModalEmpty: { padding: 14, color: S.muted, fontSize: 12, textAlign: "center" },
  profileDocumentRow: { minHeight: 58, padding: 10, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: S.border, borderRadius: 10, backgroundColor: "#FFF" },
  profileDocumentCopy: { flex: 1, minWidth: 0 },
  profileDocumentTitle: { color: S.text, fontSize: 12, fontWeight: "900" },
  profileDocumentName: { marginTop: 3, color: S.muted, fontSize: 10 },
  profileDocumentActions: { alignItems: "flex-end", gap: 5 },
  profileDocumentAction: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 8, backgroundColor: RENT_ACCENT },
  profileDocumentDownload: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 7, backgroundColor: "#24506E" },
  profileDocumentActionText: { color: "#FFF", fontSize: 11, fontWeight: "900" },
  profileHistoryRow: { minHeight: 72, padding: 9, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: S.border, borderRadius: 10, backgroundColor: "#FFF" },
  profileHistoryMain: { flex: 1, minWidth: 0 },
  profileHistoryMonth: { color: S.text, fontSize: 12, fontWeight: "900" },
  profileHistoryMeta: { marginTop: 4, color: S.muted, fontSize: 9, lineHeight: 13 },
  profileHistoryAmount: { color: S.text, fontSize: 10, fontWeight: "900" },
  profileHistoryStatus: { minWidth: 54, paddingHorizontal: 5, paddingVertical: 5, overflow: "hidden", borderRadius: 8, backgroundColor: "#EEF2F7", color: S.muted, textAlign: "center", fontSize: 9, fontWeight: "900" },
  profileHistoryPaid: { backgroundColor: "#D9F6E5", color: "#137641" },
  profileHistoryDue: { backgroundColor: "#FFF0D6", color: "#9A6100" },
  importModalOverlay: { flex: 1, justifyContent: "center", padding: 12, backgroundColor: "rgba(17,27,42,.58)" },
  importModal: { width: "100%", maxWidth: 620, maxHeight: "94%", alignSelf: "center", overflow: "hidden", borderRadius: 18, backgroundColor: "#FFF" },
  importModalHeader: { minHeight: 78, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 11, borderBottomWidth: 1, borderColor: "#E1E9FA", backgroundColor: "#F3F7FF" },
  importModalIcon: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "#D9E8FF" },
  importModalHeaderCopy: { flex: 1, minWidth: 0 },
  importModalTitle: { color: "#132E61", fontSize: 19, fontWeight: "900" },
  importModalSubtitle: { marginTop: 3, color: S.muted, fontSize: 11 },
  importModalClose: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 10, backgroundColor: "#FFF" },
  importModalCloseText: { color: "#49638F", fontSize: 19, fontWeight: "700" },
  importSteps: { minHeight: 66, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-around", borderBottomWidth: 1, borderColor: "#E8EDF7" },
  importStep: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  importStepNumber: { width: 27, height: 27, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D5DFF0", borderRadius: 14, backgroundColor: "#F3F6FB" },
  importStepActive: { borderColor: RENT_ACCENT, backgroundColor: RENT_ACCENT },
  importStepComplete: { borderColor: RENT_ACCENT, backgroundColor: RENT_ACCENT },
  importStepNumberText: { color: S.muted, fontSize: 11, fontWeight: "900" },
  importStepNumberTextActive: { color: "#FFF" },
  importStepLabel: { maxWidth: 90, color: S.muted, fontSize: 9, fontWeight: "800" },
  importStepLabelActive: { color: RENT_ACCENT },
  importModalScroll: { flexShrink: 1 },
  importModalBody: { padding: 16, gap: 10 },
  importKicker: { alignSelf: "flex-start", paddingHorizontal: 9, paddingVertical: 5, borderRadius: 99, backgroundColor: "#E8F0FF", color: "#245AB8", fontSize: 10, fontWeight: "900" },
  importSectionTitle: { color: "#153466", fontSize: 20, fontWeight: "900" },
  importDescription: { color: S.muted, fontSize: 12, lineHeight: 18 },
  importFieldLabel: { marginTop: 2, color: S.text, fontSize: 11, fontWeight: "900" },
  importTypeOptions: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  importTypeOption: { minHeight: 34, paddingHorizontal: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 9, backgroundColor: "#FFF" },
  importTypeOptionActive: { borderColor: RENT_ACCENT, backgroundColor: "#EAF0FF" },
  importTypeOptionText: { color: S.muted, fontSize: 10, fontWeight: "800" },
  importTypeOptionTextActive: { color: RENT_ACCENT, fontWeight: "900" },
  importPrimaryAction: { minHeight: 48, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 10, backgroundColor: "#2167ED" },
  importPrimaryActionText: { color: "#FFF", fontSize: 13, fontWeight: "900" },
  importSecondaryAction: { minHeight: 40, alignSelf: "flex-start", paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 9, backgroundColor: "#FFF" },
  importSecondaryActionText: { color: RENT_ACCENT, fontSize: 12, fontWeight: "900" },
  importSampleCard: { padding: 10, gap: 8, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 11, backgroundColor: "#F9FBFF" },
  importSampleTitle: { color: "#173669", fontSize: 12, fontWeight: "900" },
  importTableRow: { flexDirection: "row" },
  importTableCell: { width: 110, minHeight: 40, paddingHorizontal: 7, paddingVertical: 6, borderRightWidth: 1, borderBottomWidth: 1, borderColor: "#D8DFEC", backgroundColor: "#FFF", color: S.text, fontSize: 10, lineHeight: 14 },
  importTableHead: { minHeight: 34, backgroundColor: "#DED5F4", color: "#173669", fontWeight: "900" },
  importGuidanceCard: { padding: 11, gap: 11, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 11, backgroundColor: "#F8FAFF" },
  importGuidanceRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  importGuidanceCopy: { flex: 1 },
  importGuidanceTitle: { color: "#173669", fontSize: 11, fontWeight: "900" },
  importGuidanceText: { marginTop: 2, color: S.muted, fontSize: 10, lineHeight: 14 },
  importTemplateNote: { color: S.muted, fontSize: 10, lineHeight: 15 },
  importDropzone: { minHeight: 178, padding: 18, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderStyle: "dashed", borderColor: "#9BB8F5", borderRadius: 15, backgroundColor: "#F4F7FF" },
  importUploadIcon: { width: 52, height: 52, marginBottom: 11, alignItems: "center", justifyContent: "center", borderRadius: 16, backgroundColor: "#E0E9FF" },
  importDropzoneTitle: { color: "#173669", fontSize: 14, fontWeight: "900", textAlign: "center" },
  importDropzoneHint: { marginTop: 6, color: S.muted, fontSize: 11, textAlign: "center" },
  importPreviewScroll: { maxHeight: 330, borderWidth: 1, borderColor: "#D8DFEC", borderRadius: 9 },
  importError: { padding: 10, borderWidth: 1, borderColor: "#F0C5C7", borderRadius: 9, backgroundColor: "#FFF2F2", color: "#B4232C", fontSize: 11, lineHeight: 16, fontWeight: "700" },
  importModalFooter: { padding: 12, gap: 10, borderTopWidth: 1, borderColor: "#E1E9FA", backgroundColor: "#FAFBFF" },
  importFooterHint: { flexDirection: "row", alignItems: "center", gap: 5 },
  importFooterHintText: { flex: 1, color: S.muted, fontSize: 9, lineHeight: 14 },
  importFooterActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  importFooterCancel: { minWidth: 78, minHeight: 42, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 9, backgroundColor: "#FFF" },
  importFooterCancelText: { color: "#36567E", fontSize: 12, fontWeight: "800" },
  importFooterPrimary: { minHeight: 42, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 9, backgroundColor: "#2167ED" },
  importFooterPrimaryText: { color: "#FFF", fontSize: 11, fontWeight: "900" },
  quickModalOverlay: { flex: 1, justifyContent: "center", padding: 18, backgroundColor: "rgba(17,27,42,.52)" },
  quickModal: { width: "100%", maxWidth: 500, maxHeight: "92%", overflow: "hidden", borderRadius: 15, backgroundColor: "#FFF" },
  quickModalHeader: { minHeight: 68, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: RENT_ACCENT },
  quickModalHeaderCopy: { flex: 1 },
  quickModalTitle: { color: "#FFF", fontSize: 18, fontWeight: "900" },
  quickModalSubtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 11 },
  quickModalClose: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.55)", borderRadius: 8, backgroundColor: "rgba(255,255,255,.12)" },
  quickModalCloseText: { color: "#FFF", fontSize: 24, lineHeight: 27 },
  quickModalBody: { padding: 16, paddingBottom: 20 },
  quickField: { marginBottom: 12 },
  quickFieldLabel: { marginBottom: 5, color: S.text, fontSize: 12, fontWeight: "800" },
  quickTypePill: { alignSelf: "flex-start", marginBottom: 12, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 9, backgroundColor: S.soft },
  quickTypePillText: { color: RENT_ACCENT, fontSize: 12, fontWeight: "900" },
  quickTypeSelect: { minHeight: 46, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 9, backgroundColor: "#FFF" },
  quickTypeSelectText: { color: S.text, fontSize: 13, fontWeight: "800" },
  quickTypeOptions: { marginTop: 5, overflow: "hidden", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 9, backgroundColor: "#FFF" },
  quickTypeOption: { minHeight: 44, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#E5EAF5" },
  quickTypeOptionActive: { backgroundColor: "#EEF1FF" },
  quickTypeOptionText: { color: S.text, fontSize: 13, fontWeight: "700" },
  quickTypeOptionTextActive: { color: RENT_ACCENT, fontWeight: "900" },
  quickInput: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 9, backgroundColor: "#FFF", color: S.text, fontSize: 14 },
  quickDateButton: { minHeight: 44, height: 44, paddingHorizontal: 12, borderColor: "#C9D9F8", borderRadius: 9 },
  quickDateText: { fontSize: 14, fontWeight: "400" },
  quickPinHint: { marginTop: 5, color: "#28734D", fontSize: 11, lineHeight: 16 },
  quickPinError: { marginTop: 5, color: S.red, fontSize: 11, lineHeight: 16 },
  quickCycleRow: { flexDirection: "row", gap: 8 },
  quickCycleHint: { marginTop: 7, color: S.muted, fontSize: 11, lineHeight: 16 },
  quickCycleOption: { flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: S.border, borderRadius: 9, backgroundColor: "#FFF" },
  quickCycleOptionActive: { borderColor: RENT_ACCENT, backgroundColor: "#E9EDFF" },
  quickCycleText: { color: S.muted, fontSize: 11, fontWeight: "800" },
  quickCycleTextActive: { color: "#245AB8" },
  quickError: { marginTop: 11, color: S.red, fontSize: 12, fontWeight: "700" },
  quickModalActions: { padding: 12, flexDirection: "row", justifyContent: "flex-end", gap: 9, borderTopWidth: 1, borderColor: S.border, backgroundColor: "#FFF" },
  quickCancel: { minWidth: 88, minHeight: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 9 },
  quickCancelText: { color: RENT_ACCENT, fontSize: 12, fontWeight: "800" },
  quickSave: { minWidth: 150, minHeight: 42, paddingHorizontal: 13, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: RENT_ACCENT },
  quickSaveText: { color: "#FFF", fontSize: 12, fontWeight: "900" },
    quickCycleNoteTitle: { fontSize:10, fontWeight:"900", color:S.text },
  quickCycleNotes:{marginTop:3},
});
