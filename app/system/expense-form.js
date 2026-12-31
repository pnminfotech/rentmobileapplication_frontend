import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Check, ChevronDown, Plus, ReceiptText, Trash2, Upload } from "lucide-react-native";

import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { createExpense, getExpenses, updateExpense } from "../../src/api/expenseApi";
import { getRooms } from "../../src/api/roomApi";
import { useSystemAccess } from "../../src/context/SystemAccessContext";
import { stackedPropertyLabel } from "../../src/utils/unitLabels";
import { systemColors as colors } from "../../src/theme/systemTheme";

const PROPERTY_TYPES = [
  { label: "Hostel Beds", value: "bed" },
  { label: "Residential Rooms", value: "room" },
  { label: "Commercial Shop", value: "shop" },
];
const EMPTY_PAYMENT_DETAILS = { payeeName: "", contactNumber: "", upiId: "", bankName: "", accountName: "", accountNumber: "", ifscCode: "", qrCodeData: "" };
function normalizeIdentifier(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toUpperCase();
}

function normalizePropertyType(value) {
  if (value === "room" || value === "shop") return value;
  return "bed";
}

function propertyLabel(value) {
  const type = normalizePropertyType(value);
  if (type === "room") return "Room";
  if (type === "shop") return "Shop";
  return "Hostel";
}

function scopeTypeFor(value) {
  const type = normalizePropertyType(value);
  if (type === "room" || type === "shop") return type;
  return "hostel";
}

function unitMeta(unit) {
  const parts = [
    unit?.category,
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

function roomShopTitle(unit) {
  const type = normalizePropertyType(unit?.propertyType);
  const number = unit?.roomNo || "-";
  if (type === "shop") return `${unit?.category || "Shop"} | Shop ${number}`;
  return `${unit?.category || "Room"} | Room ${number}`;
}

export default function ExpenseFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { unitTypes, firstUnitType, isUnitTypeAllowed } = useSystemAccess();
  const visiblePropertyTypes = useMemo(
    () => PROPERTY_TYPES.filter((item) => unitTypes.some((allowed) => allowed.value === item.value)),
    [unitTypes]
  );
  const { id } = useLocalSearchParams();
  const editing = Boolean(id);
  const [category, setCategory] = useState("");
  const [showCategories, setShowCategories] = useState(false);
  const [notes, setNotes] = useState("");
  const [extraExpenses, setExtraExpenses] = useState([]);
  const [paymentDetails, setPaymentDetails] = useState(EMPTY_PAYMENT_DETAILS);
  const [showPayeeDetails, setShowPayeeDetails] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [amount, setAmount] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
  const [propertyType, setPropertyType] = useState(firstUnitType);
  const [scopeName, setScopeName] = useState("");
  const [roomNo, setRoomNo] = useState("");
  const [units, setUnits] = useState([]);
  const [existingExpenses, setExistingExpenses] = useState([]);
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [showUnits, setShowUnits] = useState(false);
  const [showBuildings, setShowBuildings] = useState(false);
  const [date, setDate] = useState(toDateValue());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadItem = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const [unitData, list] = await Promise.all([
        getRooms(),
        getExpenses(),
      ]);
      const unitList = (Array.isArray(unitData) ? unitData : [])
        .filter((unit) => isUnitTypeAllowed(normalizePropertyType(unit.propertyType)));
      const expenseList = Array.isArray(list) ? list : [];
      setUnits(unitList);
      setExistingExpenses(expenseList);
      if (!editing) return;

      const item = expenseList.find((entry) => String(entry._id) === String(id));
      if (!item) {
        setError("Expense not found.");
        return;
      }
      if (!isUnitTypeAllowed(normalizePropertyType(item.propertyType))) {
        setError("This property type is not included in the current subscription.");
        return;
      }
      const parts = Array.isArray(item.expenses) ? item.expenses : [];
      setCategory(parts[0] || "");
      setNotes(parts[1] || "");
      setExtraExpenses(parts.slice(2));
      setPaymentDetails({ ...EMPTY_PAYMENT_DETAILS, ...(item.paymentDetails || {}) });
      setAmount(String(item.mainAmount ?? ""));
      setPaidAmount(String(item.paidAmount ?? (String(item.status || "").toLowerCase() === "paid" ? item.mainAmount : 0)));
      setPropertyType(item.propertyType || "bed");
      setScopeName(item.scopeName || item.buildingName || "");
      setRoomNo(item.roomNo || "");
      const matchedUnit = unitList.find((unit) => {
        const unitType = normalizePropertyType(unit.propertyType);
        const itemType = normalizePropertyType(item.propertyType);
        if (itemType === "bed") return unitType === "bed" && unit.category === (item.scopeName || item.buildingName);
        return unitType === itemType && unit.roomNo === item.roomNo;
      });
      setSelectedUnitId(matchedUnit?._id || "");
      setDate(toDateValue(item.date));
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load expense.");
    } finally {
      setLoading(false);
    }
  }, [editing, id, isUnitTypeAllowed]);

  useFocusEffect(useCallback(() => { loadItem(); }, [loadItem]));

  const selectedUnit = useMemo(
    () => units.find((unit) => String(unit._id) === String(selectedUnitId)),
    [selectedUnitId, units]
  );
  const filteredUnits = useMemo(
    () => units.filter((unit) => normalizePropertyType(unit.propertyType) === propertyType && (!scopeName || String(unit.category || "").trim() === scopeName)),
    [propertyType, scopeName, units]
  );
  const buildingOptions = useMemo(() => [...new Set(units.filter((unit) => normalizePropertyType(unit.propertyType) === propertyType).map((unit) => String(unit.category || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })), [propertyType, units]);
  const hostelOptions = useMemo(() => {
    const names = [...new Set(units
      .filter((unit) => normalizePropertyType(unit.propertyType) === "bed")
      .map((unit) => String(unit.category || "").trim())
      .filter(Boolean))];
    return names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  }, [units]);
  const existingCategories = useMemo(() => {
    const map = new Map();
    existingExpenses.forEach((item) => {
      const first = Array.isArray(item.expenses) ? item.expenses[0] : "";
      const clean = String(first || "").trim().replace(/\s+/g, " ");
      const key = clean.toLowerCase();
      if (clean && !map.has(key)) map.set(key, clean);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [existingExpenses]);
  const existingDetails = useMemo(() => {
    const selected = String(category || "").trim().toLowerCase();
    const map = new Map();
    existingExpenses.forEach((item) => {
      const parts = Array.isArray(item.expenses) ? item.expenses : [];
      if (String(parts[0] || "").trim().toLowerCase() !== selected) return;
      const detail = parts.slice(1).join(" | ").trim().replace(/\s+/g, " ");
      const key = detail.toLowerCase();
      if (detail && !map.has(key)) map.set(key, detail);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [category, existingExpenses]);

  function selectPropertyType(value) {
    setPropertyType(value);
    setShowUnits(false);
    setShowBuildings(false);
    if (selectedUnit && normalizePropertyType(selectedUnit.propertyType) !== value) {
      setSelectedUnitId("");
      setRoomNo("");
      setScopeName("");
    }
  }

  function selectUnit(unit) {
    setSelectedUnitId(unit._id);
    setPropertyType(normalizePropertyType(unit.propertyType));
    setScopeName(unit.category || "");
    setRoomNo(normalizePropertyType(unit.propertyType) === "bed" ? "" : unit.roomNo || "");
    setShowUnits(false);
  }

  function selectHostel(name) {
    setSelectedUnitId("");
    setScopeName(name);
    setRoomNo("");
    setShowUnits(false);
  }

  async function saveItem() {
    const numericAmount = Number(amount);
    const matchedCategory = existingCategories.find((item) => item.toLowerCase() === category.trim().toLowerCase());
    if (!category.trim()) return setError("Enter expense category.");
    if (!scopeName.trim()) return setError("Select a property or building.");
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return setError("Enter a valid amount.");
    const numericPaidAmount = Number(paidAmount || 0);
    if (!Number.isFinite(numericPaidAmount) || numericPaidAmount < 0 || numericPaidAmount > numericAmount) return setError("Paid amount must be between zero and the main amount.");
    if (paymentDetails.contactNumber && !/^\d{10}$/.test(paymentDetails.contactNumber)) return setError("Payee contact number must be exactly 10 digits.");
    if (!date) return setError("Select a date.");

    try {
      setSaving(true);
      setError("");
      const payload = {
        propertyType,
        scopeType: scopeTypeFor(propertyType),
        scopeName: scopeName.trim(),
        buildingName: scopeName.trim(),
        roomNo: propertyType === "bed" ? "" : normalizeIdentifier(roomNo),
        mainAmount: numericAmount,
        ...(editing ? {} : { paidAmount: numericPaidAmount }),
        expenses: [matchedCategory || category.trim().replace(/\s+/g, " "), notes.trim().replace(/\s+/g, " "), ...extraExpenses.map((value) => value.trim().replace(/\s+/g, " "))].filter(Boolean),
        paymentDetails,
        status: numericPaidAmount >= numericAmount ? "paid" : numericPaidAmount > 0 ? "partial" : "pending",
        date,
      };
      if (editing) await updateExpense(id, payload);
      else await createExpense(payload);
      router.replace("/system/expenses");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save expense.");
    } finally {
      setSaving(false);
    }
  }

  function updatePaymentDetail(field, value) {
    setPaymentDetails((current) => ({ ...current, [field]: value }));
  }

  async function pickQrImage() {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], base64: true, quality: 0.7 });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const mimeType = asset.mimeType || "image/jpeg";
      if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) return setError("Choose a PNG, JPG, or WebP QR image.");
      const dataUrl = `data:${mimeType};base64,${asset.base64 || ""}`;
      if (!asset.base64 || dataUrl.length > 3 * 1024 * 1024) return setError("QR image must be smaller than 2 MB. Choose a smaller image.");
      updatePaymentDetail("qrCodeData", dataUrl);
      setError("");
    } catch {
      setError("Unable to open QR image picker.");
    }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View>;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.modalShell}>
      <View style={styles.headerBand}>
        <View style={styles.header}>
          <Pressable onPress={() => router.replace("/system/expenses")} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Close expense form"><ArrowLeft size={21} color="#FFFFFF" /></Pressable>
          <View style={styles.headerCopy}><Text style={styles.title}>{editing ? "Edit expense" : "Add expense"}</Text><Text style={styles.subtitle}>Record a business expense</Text></View>
          <View style={styles.headerIcon}><ReceiptText size={20} color="#FFFFFF" /></View>
        </View>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <View style={styles.sectionCard}>
      <Text style={styles.sectionHeading}>Expense details</Text>
      <Text style={styles.label}>Category</Text>
      <Pressable onPress={() => setShowCategories((value) => !value)} style={styles.select}>
        <View style={styles.selectText}>
          <Text style={styles.selectTitle}>{category || "Select existing category"}</Text>
          <Text style={styles.selectMeta}>{existingCategories.length ? `${existingCategories.length} previous categor${existingCategories.length === 1 ? "y" : "ies"}` : "No previous categories yet"}</Text>
        </View>
        <ChevronDown size={20} color={colors.muted} />
      </Pressable>
      {showCategories ? (
        <View style={styles.options}>
          {!existingCategories.length ? <Text style={styles.emptyOption}>No previous categories. Type a new category below.</Text> : null}
          {existingCategories.map((item) => (
            <Pressable key={item} onPress={() => { setCategory(item); setShowCategories(false); setShowDetails(false); }} style={[styles.option, category.trim().toLowerCase() === item.toLowerCase() && styles.optionSelected]}>
              <View style={styles.selectText}>
                <Text style={styles.optionTitle}>{item}</Text>
                <Text style={styles.selectMeta}>Reuse this category</Text>
              </View>
              {category.trim().toLowerCase() === item.toLowerCase() ? <Check size={18} color={colors.primary} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={styles.helper}>Use an existing category when possible. Type below only for a new category.</Text>
      <TextInput value={category} onChangeText={setCategory} placeholder="Repairs, internet, cleaning material" style={styles.input} />
      <Text style={styles.label}>Notes</Text>
      <Pressable disabled={!category.trim()} onPress={() => setShowDetails((value) => !value)} style={[styles.select, !category.trim() && styles.selectDisabled]}>
        <View style={styles.selectText}>
          <Text style={styles.selectTitle}>{notes || "Select previous details"}</Text>
          <Text style={styles.selectMeta}>{category.trim() ? `${existingDetails.length} previous detail${existingDetails.length === 1 ? "" : "s"}` : "Select category first"}</Text>
        </View>
        <ChevronDown size={20} color={colors.muted} />
      </Pressable>
      {showDetails ? (
        <View style={styles.options}>
          {!existingDetails.length ? <Text style={styles.emptyOption}>No previous details for this category. Type new details below.</Text> : null}
          {existingDetails.map((item) => (
            <Pressable key={item} onPress={() => { setNotes(item); setShowDetails(false); }} style={[styles.option, notes.trim().toLowerCase() === item.toLowerCase() && styles.optionSelected]}>
              <View style={styles.selectText}>
                <Text style={styles.optionTitle}>{item}</Text>
                <Text style={styles.selectMeta}>Reuse these details</Text>
              </View>
              {notes.trim().toLowerCase() === item.toLowerCase() ? <Check size={18} color={colors.primary} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      <TextInput value={notes} onChangeText={setNotes} placeholder="Optional details" style={styles.input} />
      <Text style={styles.label}>Additional expense items</Text>
      {extraExpenses.map((value, index) => <View key={index} style={styles.extraExpenseRow}><TextInput value={value} onChangeText={(next) => setExtraExpenses((current) => current.map((item, itemIndex) => itemIndex === index ? next : item))} placeholder={`Expense ${index + 2}`} style={[styles.input, styles.extraExpenseInput]} /><Pressable onPress={() => setExtraExpenses((current) => current.filter((_, itemIndex) => itemIndex !== index))} style={styles.removeItemButton} accessibilityLabel={`Remove expense ${index + 2}`}><Trash2 size={19} color="#C43E32" /></Pressable></View>)}
      <Pressable onPress={() => setExtraExpenses((current) => [...current, ""])} style={styles.addItemButton}><Plus size={17} color="#3977EF" /><Text style={styles.addItemText}>Add expense item</Text></Pressable>
      <Text style={styles.label}>Amount</Text>
      <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="1500" style={styles.input} />
      {editing ? <><Text style={styles.label}>Recorded payments</Text><View style={styles.readOnly}><Text style={styles.readOnlyText}>Rs. {Number(paidAmount || 0).toLocaleString("en-IN")}</Text></View><Pressable onPress={() => router.replace({ pathname: "/system/expenses", params: { paymentId: String(id) } })} style={styles.addItemButton}><Text style={styles.addItemText}>Manage payments and history</Text></Pressable></> : <><Text style={styles.label}>Amount paid so far</Text><TextInput value={paidAmount} onChangeText={setPaidAmount} onFocus={() => { if (paidAmount === "0") setPaidAmount(""); }} keyboardType="decimal-pad" placeholder="0" style={styles.input} /></>}
      <Text style={styles.label}>Property type</Text>
      <View style={styles.segmented}>{visiblePropertyTypes.map((item) => <Pressable key={item.value} onPress={() => selectPropertyType(item.value)} style={[styles.segment, propertyType === item.value && styles.segmentActive]}><Text style={[styles.segmentText, propertyType === item.value && styles.segmentTextActive]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.72}>{stackedPropertyLabel(item.label)}</Text></Pressable>)}</View>
      {propertyType !== "bed" ? <><Text style={styles.label}>Property / Building</Text><Pressable onPress={() => setShowBuildings((value) => !value)} style={styles.select}><View style={styles.selectText}><Text style={styles.selectTitle}>{scopeName || "Select property / building"}</Text></View><ChevronDown size={20} color={colors.muted} /></Pressable>{showBuildings ? <View style={styles.options}>{buildingOptions.map((name) => <Pressable key={name} onPress={() => { setScopeName(name); setSelectedUnitId(""); setRoomNo(""); setShowBuildings(false); }} style={styles.option}><Text style={styles.optionTitle}>{name}</Text></Pressable>)}</View> : null}</> : null}
      <Text style={styles.label}>Unit (optional)</Text>
      <Pressable onPress={() => setShowUnits((value) => !value)} style={styles.select}>
        <View style={styles.selectText}>
          <Text style={styles.selectTitle}>
            {propertyType === "bed"
              ? scopeName || "Select hostel/building"
              : selectedUnit ? roomShopTitle(selectedUnit) : `Select ${propertyLabel(propertyType).toLowerCase()}`}
          </Text>
          <Text style={styles.selectMeta}>
            {propertyType === "bed"
              ? "Hostel/building level expense"
              : selectedUnit ? unitMeta(selectedUnit) : `${propertyLabel(propertyType)} units only`}
          </Text>
        </View>
        <ChevronDown size={20} color={colors.muted} />
      </Pressable>
      {showUnits ? (
        <View style={styles.options}>
          {propertyType === "bed" ? (
            <>
              {!hostelOptions.length ? <Text style={styles.emptyOption}>No hostel/building names found.</Text> : null}
              {hostelOptions.map((name) => (
                <Pressable key={name} onPress={() => selectHostel(name)} style={[styles.option, scopeName === name && styles.optionSelected]}>
                  <View style={styles.selectText}>
                    <Text style={styles.optionTitle}>{name}</Text>
                    <Text style={styles.selectMeta}>Hostel/building expense</Text>
                  </View>
                  {scopeName === name ? <Check size={18} color={colors.primary} /> : null}
                </Pressable>
              ))}
            </>
          ) : filteredUnits.map((unit) => {
            const active = String(unit._id) === String(selectedUnitId);
            return (
              <Pressable key={unit._id} onPress={() => selectUnit(unit)} style={[styles.option, active && styles.optionSelected]}>
                <View style={styles.selectText}>
                  <Text style={styles.optionTitle}>{roomShopTitle(unit)}</Text>
                  <Text style={styles.selectMeta}>{unitMeta(unit)}</Text>
                </View>
                {active ? <Check size={18} color={colors.primary} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {propertyType === "bed" ? (
        <>
          <Text style={styles.label}>Hostel/building name (manual optional)</Text>
          <TextInput value={scopeName} onChangeText={(value) => { setScopeName(value); setSelectedUnitId(""); }} placeholder="Sai Hostel" style={styles.input} />
        </>
      ) : (
        <>
          <Text style={styles.label}>Unit number (manual optional)</Text>
          <TextInput value={roomNo} onChangeText={(value) => { setRoomNo(value); setSelectedUnitId(""); }} placeholder="101" style={styles.input} />
        </>
      )}
      <Pressable onPress={() => setShowPayeeDetails((value) => !value)} style={styles.payeeToggle}><Text style={styles.payeeToggleTitle}>Payee, contact & payment details (optional)</Text><ChevronDown size={20} color="#3977EF" /></Pressable>
      {showPayeeDetails ? <View style={styles.payeeCard}>
        {[["payeeName", "Payee name"], ["contactNumber", "Contact number"], ["upiId", "UPI ID"], ["bankName", "Bank name"], ["accountName", "Account holder"], ["accountNumber", "Account number"], ["ifscCode", "IFSC code"]].map(([field, label]) => <View key={field}><Text style={styles.label}>{label}</Text><TextInput value={paymentDetails[field]} onChangeText={(value) => updatePaymentDetail(field, field === "contactNumber" ? value.replace(/\D/g, "").slice(0, 10) : field === "accountNumber" ? value.replace(/\D/g, "") : field === "ifscCode" ? value.toUpperCase() : value)} keyboardType={field === "contactNumber" || field === "accountNumber" ? "number-pad" : "default"} placeholder={field === "upiId" ? "name@bank" : label} style={styles.input} /></View>)}
        <Text style={styles.label}>Payment QR code</Text><Pressable onPress={pickQrImage} style={styles.addItemButton}><Upload size={17} color="#3977EF" /><Text style={styles.addItemText}>Choose QR image</Text></Pressable>
        {paymentDetails.qrCodeData ? <View style={styles.qrPreview}><Image source={{ uri: paymentDetails.qrCodeData }} style={styles.qrImage} resizeMode="contain" /><Pressable onPress={() => updatePaymentDetail("qrCodeData", "")} style={styles.addItemButton}><Text style={styles.addItemText}>Remove QR</Text></Pressable></View> : null}
      </View> : null}
      <FormDateField label="Date" value={date} onChange={setDate} maximumDate={new Date()} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <View style={styles.footerActions}>
          <Pressable onPress={() => router.replace("/system/expenses")} style={styles.cancelButton}><Text style={styles.cancelButtonText}>Cancel</Text></Pressable>
          <Pressable onPress={saveItem} disabled={saving} style={[styles.saveButton, saving && styles.disabled]}>{saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>{editing ? "Update expense" : "Save expense"}</Text>}</Pressable>
        </View>
      </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "rgba(12, 27, 55, 0.58)" },
  modalShell: { flex: 1, width: "100%", maxWidth: 680, alignSelf: "center", overflow: "hidden", backgroundColor: "#F3F6FF" },
  scroll: { flex: 1 },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 14, paddingTop: 14, paddingBottom: 18 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3F6FF" },
  headerBand: { backgroundColor: "#3977EF" },
  header: { width: "100%", maxWidth: 640, minHeight: 76, paddingHorizontal: 15, paddingVertical: 10, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 10 },
  headerCopy: { flex: 1, minWidth: 0 },
  iconButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.68)", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.13)" },
  headerIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.18)" },
  title: { color: "#FFFFFF", fontSize: 20, fontWeight: "900" },
  subtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 12, fontWeight: "600" },
  sectionCard: { padding: 14, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 16, backgroundColor: "#FFFFFF" },
  sectionHeading: { color: "#112A58", fontSize: 16, fontWeight: "900" },
  label: { marginTop: 15, marginBottom: 7, color: colors.muted, fontSize: 14, fontWeight: "600" },
  input: { height: 50, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface, fontSize: 16 },
  select: { minHeight: 58, paddingHorizontal: 14, paddingVertical: 10, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  selectDisabled: { opacity: 0.6 },
  selectText: { flex: 1, minWidth: 0 },
  selectTitle: { color: colors.text, fontSize: 15, fontWeight: "800" },
  selectMeta: { marginTop: 4, color: colors.muted, fontSize: 12 },
  options: { marginTop: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 7, overflow: "hidden", backgroundColor: colors.surface },
  option: { minHeight: 58, paddingHorizontal: 14, paddingVertical: 10, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionTitle: { color: colors.text, fontSize: 14, fontWeight: "800" },
  emptyOption: { padding: 14, color: colors.muted, fontSize: 13, fontWeight: "600" },
  helper: { marginTop: 8, color: colors.muted, fontSize: 12 },
  extraExpenseRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  extraExpenseInput: { flex: 1 },
  removeItemButton: { width: 48, height: 50, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#F1C9D1", borderRadius: 9, backgroundColor: "#FFF5F6" },
  addItemButton: { minHeight: 42, marginTop: 8, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: 1, borderColor: "#A9C7FF", borderRadius: 9, backgroundColor: "#EEF4FF" },
  addItemText: { color: "#3977EF", fontSize: 13, fontWeight: "800" },
  readOnly: { minHeight: 50, paddingHorizontal: 14, justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: "#F4F8FB" },
  readOnlyText: { color: colors.text, fontSize: 16, fontWeight: "800" },
  payeeToggle: { minHeight: 52, marginTop: 22, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#C8D9F8", borderRadius: 10, backgroundColor: "#F4F8FF" },
  payeeToggleTitle: { flex: 1, color: "#17345E", fontSize: 13, fontWeight: "900" },
  payeeCard: { marginTop: 8, padding: 13, borderWidth: 1, borderColor: "#DCE6F6", borderRadius: 11, backgroundColor: "#FFFFFF" },
  qrPreview: { marginTop: 12, alignItems: "center" },
  qrImage: { width: 170, height: 170 },
  segmented: { minHeight: 68, flexDirection: "row", gap: 4, padding: 4, borderRadius: 7, backgroundColor: colors.border },
  segment: { flex: 1, minWidth: 0, minHeight: 58, paddingHorizontal: 3, paddingVertical: 5, alignItems: "center", justifyContent: "center", borderRadius: 5 },
  segmentActive: { backgroundColor: colors.surface },
  segmentText: { width: "100%", color: colors.muted, fontSize: 11, lineHeight: 14, fontWeight: "700", textAlign: "center" },
  segmentTextActive: { color: colors.primary },
  error: { marginTop: 18, color: colors.danger },
  footer: { paddingHorizontal: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#DCE5F7", backgroundColor: "#FFFFFF" },
  footerActions: { width: "100%", maxWidth: 640, alignSelf: "center", flexDirection: "row", gap: 10 },
  cancelButton: { flex: 1, height: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#CCD8EC", borderRadius: 10, backgroundColor: "#FFFFFF" },
  cancelButtonText: { color: "#243D64", fontSize: 14, fontWeight: "800" },
  saveButton: { flex: 1.5, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#3977EF" },
  disabled: { opacity: 0.65 },
  saveButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
});
