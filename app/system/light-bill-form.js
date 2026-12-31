import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Zap } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { createLightBill, getLightBillSettings, getLightBills, updateLightBill } from "../../src/api/lightBillApi";
import { getRooms } from "../../src/api/roomApi";
import { useSystemAccess } from "../../src/context/SystemAccessContext";
import { stackedPropertyLabel } from "../../src/utils/unitLabels";
import { systemColors as colors } from "../../src/theme/systemTheme";

const LIGHT_BILL_BLUE = "#3977EF";

const PROPERTY_TYPES = [
  { label: "Hostel Beds", value: "bed" },
  { label: "Residential Rooms", value: "room" },
  { label: "Commercial Shop", value: "shop" },
];
const MODE_LABELS = {
  none: "No light bill flow",
  owner_only: "Owner pays the bill",
  tenant_unit_manual: "Enter amount manually",
  tenant_unit_meter: "Use meter reading",
  tenant_direct: "Owner pays the bill",
  fixed_monthly: "Fixed amount every month",
  room_meter_split: "Meter rate",
  room_meter_rate: "Meter rate",
  room_meter_actual_bill: "Actual bill split",
  fixed_per_tenant: "Fixed amount per tenant",
  common_owner_bill: "Common hostel bill - owner pays",
  included_extra_split: "Each room has a meter",
  common_meter_split: "Common hostel bill - split among tenants",
  record_only: "Owner pays the bill",
};

const LEGACY_MODE_ALIASES = {
  record_only: "owner_only",
  tenant_direct: "owner_only",
  included_extra_split: "room_meter_rate",
  room_meter_split: "room_meter_rate",
};
const OWNER_STYLE_MODES = new Set(["owner_only", "record_only", "common_owner_bill", "common_meter_split"]);
const METER_MODES = new Set(["tenant_unit_meter", "room_meter_split", "room_meter_rate", "room_meter_actual_bill"]);
const ROOM_METER_MODES = new Set(["room_meter_split", "room_meter_rate", "room_meter_actual_bill"]);
const MANUAL_MODES = new Set(["tenant_unit_manual"]);
const FIXED_MODES = new Set(["fixed_monthly", "fixed_per_tenant"]);
const NO_ENTRY_MODES = new Set(["fixed_monthly", "fixed_per_tenant"]);
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function billingMonthFromDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${MONTH_NAMES[date.getMonth()]}-${String(date.getFullYear()).slice(-2)}`;
}

function billingMonthLabel(value) {
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(value || ""));
  if (!match) return "Select month";
  return `${match[1]} 20${match[2]}`;
}

function shiftBillingMonth(value, offset) {
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(value || ""));
  const current = match ? new Date(2000 + Number(match[2]), MONTH_NAMES.indexOf(match[1]), 1) : new Date();
  return billingMonthFromDate(new Date(current.getFullYear(), current.getMonth() + offset, 1));
}

function normalizeIdentifier(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toUpperCase();
}

function normalizePropertyType(value) {
  if (value === "room" || value === "shop") return value;
  return "bed";
}

function normalizeMode(value) {
  return LEGACY_MODE_ALIASES[value] || value || "none";
}

function propertyLabel(value) {
  const type = normalizePropertyType(value);
  if (type === "room") return "Room";
  if (type === "shop") return "Shop";
  return "Room";
}

function propertyGroupLabel(value) {
  const type = normalizePropertyType(value);
  if (type === "room") return "Building";
  if (type === "shop") return "Market/building";
  return "Hostel/building";
}

function unitTitle(unit) {
  const type = normalizePropertyType(unit?.propertyType);
  const number = unit?.roomNo || "-";
  const displayNumber = unit?.roomNo ? number : "Unit number not set";
  if (type === "room") return `Room ${displayNumber}`;
  if (type === "shop") return `Shop ${displayNumber}`;
  return `Hostel room ${displayNumber}`;
}

function propertyDisplayName(name) {
  return String(name || "").trim().toLowerCase() === "unassigned"
    ? "Unit"
    : name;
}

function unitMeta(unit) {
  const parts = [
    unit?.category && String(unit.category).toLowerCase() !== "unassigned" ? unit.category : "Unit details not set",
    unit?.hasWing && unit?.wingName ? `Wing ${unit.wingName}` : "",
    unit?.floorNo ? `Floor ${unit.floorNo}` : "",
    unit?.flatType,
  ].filter(Boolean);

  const bedCount = Array.isArray(unit?.beds) ? unit.beds.length : 0;
  if (normalizePropertyType(unit?.propertyType) === "bed" && bedCount) {
    parts.push(`${bedCount} bed${bedCount === 1 ? "" : "s"}`);
  }
  return parts.join(" | ") || propertyLabel(unit?.propertyType);
}

export default function LightBillFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { unitTypes, firstUnitType, isUnitTypeAllowed } = useSystemAccess();
  const visiblePropertyTypes = useMemo(
    () => PROPERTY_TYPES.filter((item) => unitTypes.some((allowed) => allowed.value === item.value)),
    [unitTypes]
  );
  const {
    id,
    billingMonth: initialBillingMonth,
    unitId: requestedUnitId,
    propertyType: requestedPropertyType,
    roomNo: requestedRoomNo,
    category: requestedCategory,
    wingName: requestedWingName,
    floorNo: requestedFloorNo,
    returnTo,
    tenantId,
    rentReturnTo,
  } = useLocalSearchParams();
  const editing = Boolean(id);
  const type = "meter";
  const [propertyType, setPropertyType] = useState(firstUnitType);
  const [roomNo, setRoomNo] = useState("");
  const [meterNo, setMeterNo] = useState("");
  const [entryPreviousReading, setEntryPreviousReading] = useState(null);
  const [totalReading, setTotalReading] = useState("");
  const [amount, setAmount] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [newPaymentAmount, setNewPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(toDateValue());
  const [billingMonth, setBillingMonth] = useState(() => {
    const value = Array.isArray(initialBillingMonth) ? initialBillingMonth[0] : initialBillingMonth;
    return /^\w{3}-\d{2}$/.test(String(value || "")) ? String(value) : billingMonthFromDate(new Date());
  });
  const [date, setDate] = useState(toDateValue());
  const [lightSettings, setLightSettings] = useState(null);
  const [units, setUnits] = useState([]);
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [selectedPropertyName, setSelectedPropertyName] = useState("");
  const [showProperties, setShowProperties] = useState(false);
  const [showUnits, setShowUnits] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const title = editing ? "Edit light bill" : "Add light bill";

  const loadBill = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const [roomData, settings, bills] = await Promise.all([
        getRooms(),
        getLightBillSettings(),
        editing ? getLightBills() : Promise.resolve([]),
      ]);
      const unitList = (Array.isArray(roomData) ? roomData : [])
        .filter((unit) => isUnitTypeAllowed(normalizePropertyType(unit.propertyType)));
      setUnits(unitList);
      setLightSettings(settings);
      if (!editing) {
        const unitId = Array.isArray(requestedUnitId) ? requestedUnitId[0] : requestedUnitId;
        const requestedRoom = Array.isArray(requestedRoomNo) ? requestedRoomNo[0] : requestedRoomNo;
        const requestedBuilding = Array.isArray(requestedCategory) ? requestedCategory[0] : requestedCategory;
        const requestedWing = Array.isArray(requestedWingName) ? requestedWingName[0] : requestedWingName;
        const requestedFloor = Array.isArray(requestedFloorNo) ? requestedFloorNo[0] : requestedFloorNo;
        const requestedType = Array.isArray(requestedPropertyType) ? requestedPropertyType[0] : requestedPropertyType;
        const requestedUnit = unitList.find((unit) => String(unit._id) === String(unitId || ""))
          || (requestedRoom ? unitList.find((unit) =>
            normalizePropertyType(unit.propertyType) === normalizePropertyType(requestedType)
            && normalizeIdentifier(unit.roomNo) === normalizeIdentifier(requestedRoom)
            && (!requestedBuilding || unit.category === requestedBuilding)
            && (!requestedWing || unit.wingName === requestedWing)
            && (!requestedFloor || unit.floorNo === requestedFloor)
          ) : null);
        if (requestedUnit) {
          setPropertyType(normalizePropertyType(requestedUnit.propertyType));
          setSelectedUnitId(String(requestedUnit._id));
          setSelectedPropertyName(requestedUnit.category || "");
          setRoomNo(requestedUnit.roomNo || "");
          setMeterNo(requestedUnit.meterNo || "");
          setEntryPreviousReading(requestedUnit.lastMeterReading ?? null);
        } else {
          const normalizedType = normalizePropertyType(requestedType);
          setPropertyType(isUnitTypeAllowed(normalizedType) ? normalizedType : firstUnitType);
        }
        setPaymentHistory([]);
        setPaidAmount("");
        setNewPaymentAmount("");
        setPaymentDate(toDateValue());
        return;
      }

      const bill = (Array.isArray(bills) ? bills : []).find((item) => String(item._id) === String(id));
      if (!bill) {
        setError("Light bill not found.");
        return;
      }
      if (!isUnitTypeAllowed(normalizePropertyType(bill.propertyType))) {
        setError("This property type is not included in the current subscription.");
        return;
      }
      setPropertyType(bill.propertyType || "bed");
      setRoomNo(bill.roomNo || "");
      setMeterNo(bill.meterNo || "");
      setEntryPreviousReading(bill.previousReading ?? null);
      setTotalReading(String(bill.totalReading ?? ""));
      setAmount(String(bill.amount ?? bill.salary ?? ""));
      const recordedPaid = bill.paidAmount ?? (String(bill.status || "").toLowerCase() === "paid" ? bill.amount ?? bill.salary ?? 0 : 0);
      setPaidAmount(Number(recordedPaid) === 0 ? "" : String(recordedPaid));
      setPaymentHistory(Array.isArray(bill.paymentHistory) && bill.paymentHistory.length
        ? bill.paymentHistory
        : Number(recordedPaid) > 0 ? [{ amount: Number(recordedPaid), date: bill.date || toDateValue(), note: "Previously recorded" }] : []);
      setNewPaymentAmount("");
      setPaymentDate(toDateValue());
      setBillingMonth(bill.billingMonth || billingMonthFromDate(bill.date));
      setDate(toDateValue(bill.date));
      const matchedUnit = unitList.find((unit) => String(unit._id) === String(bill.roomId))
        || unitList.find((unit) =>
          unit.propertyType === bill.propertyType &&
          unit.roomNo === bill.roomNo &&
          (!bill.category || unit.category === bill.category) &&
          (!bill.wingName || unit.wingName === bill.wingName) &&
          (!bill.floorNo || unit.floorNo === bill.floorNo)
        );
      setSelectedUnitId(matchedUnit?._id || "");
      setSelectedPropertyName(matchedUnit?.category || "");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load light bill.");
    } finally {
      setLoading(false);
    }
  }, [editing, firstUnitType, id, isUnitTypeAllowed, requestedCategory, requestedFloorNo, requestedPropertyType, requestedRoomNo, requestedUnitId, requestedWingName]);

  useFocusEffect(useCallback(() => { loadBill(); }, [loadBill]));

  const selectedUnit = useMemo(
    () => units.find((unit) => String(unit._id) === String(selectedUnitId)),
    [selectedUnitId, units]
  );
  const filteredUnits = useMemo(
    () => units.filter((unit) => normalizePropertyType(unit.propertyType) === propertyType),
    [propertyType, units]
  );
  const propertyOptions = useMemo(() => {
    const names = new Set(filteredUnits.map((unit) => String(unit.category || "").trim()).filter(Boolean));
    return Array.from(names).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  }, [filteredUnits]);
  const unitOptions = useMemo(
    () => filteredUnits.filter((unit) => String(unit.category || "").trim() === selectedPropertyName),
    [filteredUnits, selectedPropertyName]
  );
  const propertySettings = lightSettings?.[propertyType] || {};
  const activeMode = propertySettings.enabled ? normalizeMode(propertySettings.mode) : "none";
  const ownerStyleMode = OWNER_STYLE_MODES.has(activeMode);
  const meterMode = METER_MODES.has(activeMode);
  const manualMode = MANUAL_MODES.has(activeMode);
  const fixedMode = FIXED_MODES.has(activeMode);
  const entryNotNeeded = !editing && NO_ENTRY_MODES.has(activeMode);
  // A hostel owner-paid bill can cover the whole property or a selected room.
  const hostelOwnerUnitOptional = propertyType === "bed" && activeMode === "owner_only";
  const requiresUnit = activeMode !== "none" && !["common_owner_bill", "common_meter_split"].includes(activeMode) && !(hostelOwnerUnitOptional && !selectedUnitId);
  const showUnitSelector = requiresUnit || hostelOwnerUnitOptional;
  const ratePerUnit = Number(propertySettings.ratePerUnit || 0);
  const fixedAmount = Number(propertySettings.fixedAmount || 0);
  const includedAmount = Number(propertySettings.includedAmount || 0);
  const includedUnits = Number(propertySettings.includedUnits || 0);
  const effectiveBillPayer = ownerStyleMode ? "owner" : "tenant";
  const previousReading = entryPreviousReading !== null && String(entryPreviousReading).trim() !== "" && Number.isFinite(Number(entryPreviousReading))
    ? Number(entryPreviousReading)
    : null;
  const currentReading = Number(totalReading || 0);
  const readingUnits = previousReading !== null && Number.isFinite(currentReading) && currentReading >= previousReading ? currentReading - previousReading : 0;
  const consumedUnits = meterMode ? readingUnits : 0;
  const roomMeterRateMode = activeMode === "room_meter_rate" || activeMode === "room_meter_split";
  const roomMeterActualBillMode = activeMode === "room_meter_actual_bill";
  const usesCalculatedMeterAmount = meterMode && !roomMeterActualBillMode;
  const calculatedAmount = meterMode && ratePerUnit > 0 ? Math.max(consumedUnits * ratePerUnit, 0) : 0;
  const extraUnits = meterMode ? Math.max(consumedUnits - includedUnits, 0) : 0;
  const tenantCharge = roomMeterActualBillMode
    ? (consumedUnits > 0 ? Math.max(Number(amount || 0) * extraUnits / consumedUnits, 0) : 0)
    : meterMode && ratePerUnit > 0
      ? Math.max(extraUnits * ratePerUnit, 0)
      : 0;

  useEffect(() => {
    if (editing) return;
    if (fixedMode && fixedAmount > 0) setAmount(String(fixedAmount));
  }, [editing, fixedAmount, fixedMode]);

  function selectPropertyType(value) {
    setPropertyType(value);
    setSelectedPropertyName("");
    setShowProperties(false);
    setShowUnits(false);
    setSelectedUnitId("");
    setRoomNo("");
    setMeterNo("");
    setEntryPreviousReading(null);
    setAmount("");
    setTotalReading("");
  }

  function selectPropertyName(value) {
    setSelectedPropertyName(value);
    setSelectedUnitId("");
    setRoomNo("");
    setMeterNo("");
    setEntryPreviousReading(null);
    setTotalReading("");
    if (fixedMode && fixedAmount > 0) setAmount(String(fixedAmount));
    setShowProperties(false);
    setShowUnits(false);
  }

  function selectUnit(unit) {
    setSelectedUnitId(unit._id);
    setPropertyType(normalizePropertyType(unit.propertyType));
    setSelectedPropertyName(unit.category || "");
    setRoomNo(unit.roomNo || "");
    setMeterNo(unit.meterNo || "");
    setEntryPreviousReading(unit.lastMeterReading ?? null);
    setShowUnits(false);
    setTotalReading(unit.lastMeterReading === null || unit.lastMeterReading === undefined ? "" : String(unit.lastMeterReading));
  }

  const generatedName = useMemo(() => {
    if (effectiveBillPayer === "owner") {
      if (["common_owner_bill", "common_meter_split"].includes(activeMode)) return `Common hostel light bill ${date || ""}`.trim();
      if (hostelOwnerUnitOptional && !selectedUnit) return `Common hostel light bill ${date || ""}`.trim();
      return selectedUnit ? `Owner paid - ${unitTitle(selectedUnit)}` : "Owner paid light bill";
    }
    if (fixedMode) return `Fixed light ${roomNo || propertyLabel(propertyType)}`.trim();
    if (manualMode) return `Light bill ${roomNo || propertyLabel(propertyType)}`.trim();
    return `Meter ${roomNo || meterNo || ""}`.trim();
  }, [activeMode, date, effectiveBillPayer, fixedMode, hostelOwnerUnitOptional, manualMode, meterNo, propertyType, roomNo, selectedUnit]);

  function validate() {
    const numericAmount = !editing && usesCalculatedMeterAmount ? Math.round(calculatedAmount) : Number(amount);
    const reading = totalReading ? Number(totalReading) : undefined;
    if (activeMode === "none") return "Choose a light bill scenario in Light bill settings first.";
    if (entryNotNeeded) return "No bill entry is needed for fixed monthly light bill. It will appear automatically while adding rent.";
    if (requiresUnit) {
      if (!selectedPropertyName) return `Select ${propertyGroupLabel(propertyType).toLowerCase()}.`;
      if (!selectedUnitId) return `Select ${propertyLabel(propertyType).toLowerCase()} unit.`;
      if (meterMode && !meterNo.trim()) return "Enter the meter number.";
      if (meterMode && (previousReading === null || previousReading < 0)) return "Enter the previous or starting meter reading.";
      if (meterMode && (!Number.isFinite(reading) || reading < 0)) return "Enter a valid meter reading.";
      if (meterMode && Number(reading) < previousReading) return "Current reading cannot be less than previous reading.";
    } else if (totalReading && (!Number.isFinite(reading) || reading < 0)) {
      return "Enter a valid meter reading.";
    }
    const allowsZeroAmount = usesCalculatedMeterAmount;
    if (!Number.isFinite(numericAmount) || numericAmount < 0 || (!allowsZeroAmount && numericAmount <= 0)) {
      return allowsZeroAmount ? "Enter zero or a valid bill amount." : "Enter a valid amount.";
    }
    if (!date) return "Select a date.";
    if (!billingMonth) return "Select a billing month.";
    return "";
  }

  async function saveBill() {
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }

    const numericAmount = editing ? Number(amount) : usesCalculatedMeterAmount ? Math.round(calculatedAmount) : Number(amount);
    const newPayment = Number(editing ? newPaymentAmount || 0 : paidAmount || 0);
    const savedPayments = editing ? paymentHistory : [];
    const numericPaidAmount = savedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0) + newPayment;
    if (!Number.isFinite(newPayment) || newPayment < 0) {
      setError("Enter a valid payment amount.");
      return;
    }
    if (newPayment > 0 && (!paymentDate || Number.isNaN(new Date(paymentDate).getTime()))) {
      setError("Choose a valid payment date.");
      return;
    }
    if (!Number.isFinite(numericPaidAmount) || numericPaidAmount < 0 || numericPaidAmount > numericAmount) {
      setError("Recorded payments cannot exceed the bill amount.");
      return;
    }
    const nextPaymentHistory = newPayment > 0 ? [...savedPayments, { amount: newPayment, date: paymentDate, note: "" }] : savedPayments;
    const payload = {
      name: generatedName,
      type,
      billPayer: effectiveBillPayer,
      billingMode: activeMode,
      isUnitLinked: requiresUnit,
      roomId: requiresUnit ? selectedUnitId || undefined : undefined,
      propertyType,
      category: requiresUnit ? selectedUnit?.category || "" : "",
      wingName: requiresUnit ? selectedUnit?.wingName || "" : "",
      floorNo: requiresUnit ? selectedUnit?.floorNo || "" : "",
      roomNo: requiresUnit ? normalizeIdentifier(roomNo) : "",
      meterNo: normalizeIdentifier(meterNo),
      previousReading: meterMode ? previousReading : undefined,
      totalReading: totalReading === "" ? undefined : Number(totalReading),
      consumedUnits: meterMode ? consumedUnits : undefined,
      includedUnits: ROOM_METER_MODES.has(activeMode) ? includedUnits : undefined,
      ratePerUnit: usesCalculatedMeterAmount ? ratePerUnit : undefined,
      fixedCharge: 0,
      amount: numericAmount,
      paidAmount: numericPaidAmount,
      paymentHistory: nextPaymentHistory,
      salary: undefined,
      customLabel: "",
      status: numericAmount > 0 && numericPaidAmount >= numericAmount ? "paid" : numericPaidAmount > 0 ? "partial" : "pending",
      billingMonth,
      date,
    };

    try {
      setSaving(true);
      setError("");
      if (editing) await updateLightBill(id, payload);
      else await createLightBill(payload);
      const target = Array.isArray(returnTo) ? returnTo[0] : returnTo;
      const targetTenantId = Array.isArray(tenantId) ? tenantId[0] : tenantId;
      const targetRentReturnTo = Array.isArray(rentReturnTo) ? rentReturnTo[0] : rentReturnTo;
      if ((target === "/system/rent-form" || target === "/tenant-profile-payment") && targetTenantId) {
        router.replace({
          pathname: target,
          params: { id: targetTenantId, month: billingMonth, returnTo: targetRentReturnTo || "/system/tenants" },
        });
      } else if (target === "/system/tenant-shift" && targetTenantId) {
        router.replace({
          pathname: target,
          params: { id: targetTenantId, returnTo: targetRentReturnTo || "/system/tenants" },
        });
      } else {
        router.replace({ pathname: "/system/light-bills", params: { billingMonth } });
      }
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save light bill.");
    } finally {
      setSaving(false);
    }
  }

  function closeForm() {
    const target = Array.isArray(returnTo) ? returnTo[0] : returnTo;
    const targetTenantId = Array.isArray(tenantId) ? tenantId[0] : tenantId;
    const targetRentReturnTo = Array.isArray(rentReturnTo) ? rentReturnTo[0] : rentReturnTo;
    if ((target === "/system/rent-form" || target === "/tenant-profile-payment") && targetTenantId) {
      router.replace({ pathname: target, params: { id: targetTenantId, month: billingMonth, returnTo: targetRentReturnTo || "/system/tenants" } });
    } else if (target === "/system/tenant-shift" && targetTenantId) {
      router.replace({ pathname: target, params: { id: targetTenantId, returnTo: targetRentReturnTo || "/system/tenants" } });
    } else {
      router.replace({ pathname: "/system/light-bills", params: { billingMonth } });
    }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator size="large" color={LIGHT_BILL_BLUE} /></View>;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.headerBand, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable onPress={closeForm} style={styles.iconButton}>
          <ArrowLeft size={22} color="#FFFFFF" />
        </Pressable>
        <View style={styles.headerCopy}><Text style={styles.title}>{title}</Text><Text style={styles.subtitle}>Record electricity charges</Text></View>
        <View style={styles.headerIcon}><Zap size={21} color="#FFFFFF" /></View>
      </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <View style={styles.sectionCard}>
      <Text style={styles.sectionHeading}>Property and billing rule</Text>

      <Text style={styles.label}>Property type</Text>
      <View style={styles.segmented}>
        {visiblePropertyTypes.map((item) => <Pressable key={item.value} onPress={() => selectPropertyType(item.value)} style={[styles.segment, propertyType === item.value && styles.segmentActive]}><Text style={[styles.segmentText, propertyType === item.value && styles.segmentTextActive]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.72}>{stackedPropertyLabel(item.label)}</Text></Pressable>)}
      </View>

      <View style={[styles.scenarioBox, activeMode === "none" && styles.scenarioBoxWarning]}>
        <Text style={styles.scenarioLabel}>Selected scenario</Text>
        <Text style={styles.scenarioTitle}>{MODE_LABELS[activeMode] || "Not configured"}</Text>
        <Text style={styles.scenarioText}>
          {activeMode === "none"
            ? "Open settings once and choose how light bill should work for this property type."
            : entryNotNeeded
              ? "No monthly bill entry is needed. This fixed amount will be added automatically in Add Rent."
            : activeMode === "common_owner_bill"
              ? "Record one bill for the whole hostel. It will not be added to tenant rent."
              : activeMode === "common_meter_split"
                ? "Record one bill for the whole hostel. The amount will be divided equally across all active hostel tenants."
            : hostelOwnerUnitOptional
              ? "Leave the room unselected for one shared owner-paid bill, or select the room this bill belongs to. It will not be added to tenant rent."
            : ownerStyleMode
              ? "Select the unit this bill belongs to. It will be recorded for that unit, but not added to tenant rent."
              : meterMode
                ? ROOM_METER_MODES.has(activeMode) && includedUnits > 0
                  ? "Select the unit and enter this month's reading. The app will calculate and split only usage above the included limit."
                  : "Select the unit, enter the current reading, and the app will calculate the amount."
                : fixedMode
                  ? "The fixed monthly amount from settings will be used."
                  : "Select the unit and enter the bill amount."}
        </Text>
        {activeMode === "none" ? (
          <Pressable onPress={() => router.push("/light-bill-settings")} style={styles.settingsLink}>
            <Text style={styles.settingsLinkText}>Open settings</Text>
          </Pressable>
        ) : null}
      </View>
      </View>

      {entryNotNeeded ? <View style={styles.noEntryBox}>
        <Text style={styles.noEntryTitle}>Nothing to save here</Text>
        <Text style={styles.noEntryText}>{MODE_LABELS[activeMode]} is calculated from settings. Open any tenant Add Rent screen for this month and the light bill amount will be included there.</Text>
        <Pressable onPress={() => router.replace("/light-bill-settings")} style={styles.settingsLink}><Text style={styles.settingsLinkText}>Change settings</Text></Pressable>
      </View> : null}

      {!entryNotNeeded && (showUnitSelector || meterMode) ? <View style={styles.sectionCard}>
        <Text style={styles.sectionHeading}>{showUnitSelector ? hostelOwnerUnitOptional ? "Choose a unit (optional)" : "Choose a unit" : "Common bill details"}</Text>
      {showUnitSelector ? (
        <>
          {hostelOwnerUnitOptional ? <Pressable onPress={() => { setSelectedPropertyName(""); setSelectedUnitId(""); setRoomNo(""); setMeterNo(""); setEntryPreviousReading(null); setTotalReading(""); setShowProperties(false); setShowUnits(false); }} style={styles.sharedBillChoice} accessibilityRole="button">
            <Text style={styles.sharedBillChoiceText}>{selectedUnitId ? "Use shared hostel bill (no room)" : "Shared hostel bill selected · no room required"}</Text>
          </Pressable> : null}
          <Text style={styles.label}>{propertyGroupLabel(propertyType)}</Text>
          <Pressable onPress={() => setShowProperties((value) => !value)} style={styles.select}>
            <View style={styles.selectText}>
              <Text style={styles.selectTitle}>{selectedPropertyName ? propertyDisplayName(selectedPropertyName) : `Select ${propertyGroupLabel(propertyType).toLowerCase()}`}</Text>
              <Text style={styles.selectMeta}>{propertyOptions.length} available</Text>
            </View>
            <ChevronDown size={20} color={colors.muted} />
          </Pressable>

          {String(selectedPropertyName || "").trim().toLowerCase() === "unassigned" ? (
            <Pressable onPress={() => router.push("/system/units")} style={styles.setDetailsButton}>
              <Text style={styles.setDetailsButtonText}>Set details</Text>
            </Pressable>
          ) : null}

          {showProperties ? (
            <View style={styles.options}>
              {!propertyOptions.length ? <Text style={styles.emptyOption}>No {propertyGroupLabel(propertyType).toLowerCase()} found.</Text> : null}
              {propertyOptions.map((name) => {
                const active = name === selectedPropertyName;
                const count = filteredUnits.filter((unit) => String(unit.category || "").trim() === name).length;
                return (
                  <Pressable key={name} onPress={() => selectPropertyName(name)} style={[styles.option, active && styles.optionSelected]}>
                    <View style={styles.selectText}>
                      <Text style={styles.optionTitle}>{propertyDisplayName(name)}</Text>
                      <Text style={styles.selectMeta}>{count} {propertyLabel(propertyType).toLowerCase()}{count === 1 ? "" : "s"}</Text>
                    </View>
                    {active ? <Check size={18} color={LIGHT_BILL_BLUE} /> : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <Text style={styles.label}>{propertyLabel(propertyType)}</Text>
          <Pressable disabled={!selectedPropertyName} onPress={() => setShowUnits((value) => !value)} style={[styles.select, !selectedPropertyName && styles.selectDisabled]}>
            <View style={styles.selectText}>
              <Text style={styles.selectTitle}>{selectedUnit ? unitTitle(selectedUnit) : `Select ${propertyLabel(propertyType).toLowerCase()}`}</Text>
              <Text style={styles.selectMeta}>
                {selectedUnit
                  ? `${unitMeta(selectedUnit)} | Meter ${selectedUnit.meterNo || "not set"} | Last reading ${selectedUnit.lastMeterReading ?? "not set"}`
                  : selectedPropertyName ? `${propertyDisplayName(selectedPropertyName)} only` : `Select ${propertyGroupLabel(propertyType).toLowerCase()} first`}
              </Text>
            </View>
            <ChevronDown size={20} color={colors.muted} />
          </Pressable>

          {showUnits ? (
            <View style={styles.options}>
              {!unitOptions.length ? <Text style={styles.emptyOption}>No {propertyLabel(propertyType).toLowerCase()} units found.</Text> : null}
              {unitOptions.map((unit) => {
                const active = String(unit._id) === String(selectedUnitId);
                return (
                  <Pressable key={unit._id} onPress={() => selectUnit(unit)} style={[styles.option, active && styles.optionSelected]}>
                    <View style={styles.selectText}>
                      <Text style={styles.optionTitle}>{unitTitle(unit)}</Text>
                      <Text style={styles.selectMeta}>{unitMeta(unit)}</Text>
                      <Text style={styles.selectMeta}>Meter {unit.meterNo || "not set"} | Last reading {unit.lastMeterReading ?? "not set"}</Text>
                    </View>
                    {active ? <Check size={18} color={LIGHT_BILL_BLUE} /> : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <Text style={styles.label}>Selected room or unit number</Text>
          <View style={styles.readOnly}><Text style={styles.readOnlyText}>{roomNo || "Select unit above"}</Text></View>

          {meterMode ? (
            <>
              <Text style={styles.label}>Meter number</Text>
              <TextInput value={meterNo} onChangeText={setMeterNo} placeholder="MTR-101" style={styles.input} />

              <Text style={styles.label}>Previous / starting meter reading</Text>
              <TextInput value={entryPreviousReading === null ? "" : String(entryPreviousReading)} onChangeText={setEntryPreviousReading} keyboardType="numeric" placeholder="Enter starting reading" style={styles.input} />
              <Text style={styles.helper}>{selectedUnit?.lastMeterReading == null ? "First bill? Enter the meter value at the start of this billing period to avoid charging earlier usage." : "Prefilled from the saved meter reading for this unit."}</Text>

              <Text style={styles.label}>Current reading</Text>
              <TextInput value={totalReading} onChangeText={setTotalReading} keyboardType="numeric" placeholder="250" style={styles.input} />
              <Text style={styles.helper}>Units consumed: {consumedUnits}{roomMeterRateMode ? ` | Rate Rs. ${ratePerUnit || 0}` : ""}</Text>
              {ROOM_METER_MODES.has(activeMode) && includedUnits > 0 ? (
                <Text style={styles.helper}>Included units: {includedUnits} | Extra units: {extraUnits} | Tenant charge: Rs. {Math.round(tenantCharge).toLocaleString("en-IN")}</Text>
              ) : null}
            </>
          ) : null}
        </>
      ) : meterMode ? (
        <>
          {meterMode ? (
            <>
              <Text style={styles.label}>Meter number (optional)</Text>
              <TextInput value={meterNo} onChangeText={setMeterNo} placeholder="MTR-OFFICE" style={styles.input} />

              <Text style={styles.label}>Current reading (optional)</Text>
              <TextInput value={totalReading} onChangeText={setTotalReading} keyboardType="numeric" placeholder="250" style={styles.input} />
            </>
          ) : null}
        </>
      ) : null}
      </View> : null}

      {!entryNotNeeded ? <View style={styles.sectionCard}>
      <Text style={styles.sectionHeading}>Bill amount and payment</Text>
      {fixedMode && fixedAmount > 0 ? <Text style={styles.helper}>Fixed amount from settings: Rs. {fixedAmount.toLocaleString("en-IN")}</Text> : null}
      {activeMode === "included_extra_split" ? <Text style={styles.helper}>Included amount per tenant: Rs. {includedAmount.toLocaleString("en-IN")}</Text> : null}
      {roomMeterRateMode && calculatedAmount >= 0 ? <Text style={styles.helper}>Calculated meter amount: Rs. {Math.round(calculatedAmount).toLocaleString("en-IN")}</Text> : null}
      {ROOM_METER_MODES.has(activeMode) && includedUnits > 0 && meterMode ? <Text style={styles.helper}>The reading is saved even when it is within the included limit. In that case, Rs. 0 is added to rent.</Text> : null}

      {!entryNotNeeded && (!roomMeterRateMode || editing) ? (
        <>
          <Text style={styles.label}>{roomMeterActualBillMode ? "Actual bill amount" : "Bill amount"}</Text>
          {!editing && usesCalculatedMeterAmount
            ? <View style={styles.readOnly}><Text style={styles.readOnlyText}>Rs. {Math.round(calculatedAmount).toLocaleString("en-IN")}</Text></View>
            : <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="1500" style={styles.input} />}
        </>
      ) : null}

      {!entryNotNeeded ? editing ? <>
        <Text style={styles.label}>Recorded payments</Text>
        <View style={styles.readOnly}><Text style={styles.readOnlyText}>Rs. {paymentHistory.reduce((sum, payment) => sum + Number(payment.amount || 0), 0).toLocaleString("en-IN")}</Text></View>
        <Text style={styles.label}>Add payment (optional)</Text>
        <TextInput value={newPaymentAmount} onChangeText={setNewPaymentAmount} keyboardType="decimal-pad" placeholder="Enter new payment amount" style={styles.input} />
      </> : <>
        <Text style={styles.label}>Amount paid so far</Text>
        <TextInput value={paidAmount} onChangeText={setPaidAmount} onFocus={() => { if (paidAmount === "0") setPaidAmount(""); }} keyboardType="decimal-pad" placeholder="0" style={styles.input} />
      </> : null}
      {Number(editing ? newPaymentAmount : paidAmount) > 0 ? <FormDateField label="Payment date" value={paymentDate} onChange={setPaymentDate} maximumDate={new Date()} /> : null}
      </View> : null}

      {!entryNotNeeded ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeading}>Billing period</Text>
          <Text style={styles.label}>Billing month</Text>
          <View style={styles.monthPicker}>
            <Pressable onPress={() => setBillingMonth((current) => shiftBillingMonth(current, -1))} style={styles.monthButton} accessibilityLabel="Previous billing month">
              <ChevronLeft size={20} color={LIGHT_BILL_BLUE} />
            </Pressable>
            <Text style={styles.monthText}>{billingMonthLabel(billingMonth)}</Text>
            <Pressable onPress={() => setBillingMonth((current) => shiftBillingMonth(current, 1))} style={styles.monthButton} accessibilityLabel="Next billing month">
              <ChevronRight size={20} color={LIGHT_BILL_BLUE} />
            </Pressable>
          </View>
          <Text style={styles.helper}>This month decides where the light bill is added in tenant rent.</Text>
          <FormDateField label="Bill date (reference)" value={date} onChange={setDate} maximumDate={new Date()} />
        </View>
      ) : null}

      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.footerActions}>
          <Pressable onPress={closeForm} style={styles.cancelButton}><Text style={styles.cancelButtonText}>Cancel</Text></Pressable>
          <Pressable onPress={saveBill} disabled={saving || entryNotNeeded} style={[styles.saveButton, (saving || entryNotNeeded) && styles.disabled]}>
            {saving ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.saveButtonText}>{editing ? "Update bill" : "Save bill"}</Text>}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F3F6FF" },
  scroll: { flex: 1 },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 15, paddingTop: 16, paddingBottom: 28, gap: 13 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3F6FF" },
  headerBand: { backgroundColor: LIGHT_BILL_BLUE },
  header: { width: "100%", maxWidth: 640, minHeight: 78, paddingHorizontal: 15, paddingVertical: 11, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 10 },
  headerCopy: { flex: 1, minWidth: 0 },
  iconButton: { width: 43, height: 43, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.7)", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.13)" },
  headerIcon: { width: 39, height: 39, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.18)" },
  title: { color: "#FFFFFF", fontSize: 20, fontWeight: "900" },
  subtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 12, fontWeight: "600" },
  sectionCard: { padding: 14, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 16, backgroundColor: "#FFFFFF" },
  sectionHeading: { color: "#112A58", fontSize: 16, fontWeight: "900" },
  scenarioBox: { marginTop: 14, padding: 12, borderWidth: 1, borderColor: "#CBDCFF", borderRadius: 11, backgroundColor: "#EAF1FF" },
  scenarioBoxWarning: { borderColor: "#F3CD9E", backgroundColor: "#FFF5E8" },
  scenarioLabel: { color: "#4676CA", fontSize: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: 0.5 },
  scenarioTitle: { marginTop: 4, color: "#123267", fontSize: 15, fontWeight: "900" },
  scenarioText: { marginTop: 5, color: "#526989", fontSize: 12, fontWeight: "600", lineHeight: 17 },
  settingsLink: { alignSelf: "flex-start", marginTop: 10, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 9, backgroundColor: LIGHT_BILL_BLUE },
  settingsLinkText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  setDetailsButton: { alignSelf: "flex-start", marginTop: 8, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 9, backgroundColor: LIGHT_BILL_BLUE },
  sharedBillChoice: { minHeight: 44, marginTop: 12, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#BED4FB", borderRadius: 10, backgroundColor: "#EAF1FF" },
  sharedBillChoiceText: { color: "#2455A0", fontSize: 12, fontWeight: "800", textAlign: "center" },
  setDetailsButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  label: { marginTop: 14, marginBottom: 7, color: "#213859", fontSize: 13, fontWeight: "800" },
  input: { height: 49, paddingHorizontal: 13, borderWidth: 1, borderColor: "#D4DEF1", borderRadius: 10, backgroundColor: "#FFFFFF", color: "#132A4E", fontSize: 15, fontWeight: "600" },
  monthPicker: { height: 49, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#D4DEF1", borderRadius: 10, backgroundColor: "#FFFFFF" },
  monthButton: { width: 47, height: 47, alignItems: "center", justifyContent: "center" },
  monthText: { flex: 1, color: "#132A4E", fontSize: 15, fontWeight: "900", textAlign: "center" },
  select: { minHeight: 58, paddingHorizontal: 13, paddingVertical: 9, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#D4DEF1", borderRadius: 10, backgroundColor: "#FFFFFF" },
  selectDisabled: { opacity: 0.55 },
  selectText: { flex: 1, minWidth: 0 },
  selectTitle: { color: "#132A4E", fontSize: 14, fontWeight: "800" },
  selectMeta: { marginTop: 3, color: "#607491", fontSize: 11, lineHeight: 15 },
  options: { marginTop: 6, borderWidth: 1, borderColor: "#D4DEF1", borderRadius: 10, overflow: "hidden", backgroundColor: "#FFFFFF" },
  option: { minHeight: 55, paddingHorizontal: 13, paddingVertical: 9, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#E8EDF7" },
  optionSelected: { backgroundColor: "#EAF1FF" },
  optionTitle: { color: "#132A4E", fontSize: 13, fontWeight: "800", textTransform: "capitalize" },
  emptyOption: { padding: 14, color: "#607491", fontSize: 13, fontWeight: "600" },
  readOnly: { minHeight: 49, paddingHorizontal: 13, justifyContent: "center", borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 10, backgroundColor: "#F4F7FF" },
  readOnlyText: { color: "#345179", fontSize: 14, fontWeight: "700" },
  noEntryBox: { padding: 14, borderWidth: 1, borderColor: "#CADBF7", borderRadius: 15, backgroundColor: "#EAF1FF" },
  noEntryTitle: { color: "#123267", fontSize: 16, fontWeight: "900" },
  noEntryText: { marginTop: 6, color: "#526989", fontSize: 12, fontWeight: "600", lineHeight: 18 },
  helper: { marginTop: 8, color: "#607491", fontSize: 11, lineHeight: 16, fontWeight: "600" },
  segmented: { minHeight: 54, marginTop: 2, flexDirection: "row", gap: 5, padding: 4, borderRadius: 10, backgroundColor: "#EDF2FC" },
  segment: { flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: 3, paddingVertical: 5, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  segmentActive: { backgroundColor: LIGHT_BILL_BLUE },
  segmentText: { width: "100%", color: "#536984", fontSize: 12, lineHeight: 15, fontWeight: "800", textAlign: "center" },
  segmentTextActive: { color: "#FFFFFF" },
  error: { marginBottom: 8, color: "#BF3038", fontSize: 12, fontWeight: "800" },
  footer: { paddingHorizontal: 15, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#DCE5F7", backgroundColor: "#FFFFFF" },
  footerActions: { width: "100%", maxWidth: 640, alignSelf: "center", flexDirection: "row", gap: 10 },
  cancelButton: { flex: 1, height: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#CCD8EC", borderRadius: 10, backgroundColor: "#FFFFFF" },
  cancelButtonText: { color: "#243D64", fontSize: 14, fontWeight: "800" },
  saveButton: { flex: 1.5, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: LIGHT_BILL_BLUE },
  disabled: { opacity: 0.55 },
  saveButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
});
