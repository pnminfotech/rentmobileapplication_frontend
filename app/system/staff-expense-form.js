import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, Check, ChevronDown, Users } from "lucide-react-native";

import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { createStaffExpense, getStaffExpenses, updateStaffExpense } from "../../src/api/staffExpenseApi";
import { systemColors as colors } from "../../src/theme/systemTheme";

const STATUSES = [
  { label: "Pending", value: "pending" },
  { label: "Paid", value: "paid" },
];
const EXPENSE_TYPES = [
  { label: "Employee Salary", value: "Employee" },
  { label: "Maushi", value: "Cleaning Lady" },
  { label: "Security", value: "Security" },
  { label: "Maintenance", value: "Maintenance" },
  { label: "Other", value: "Other" },
];

function normalizeText(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function canonicalKey(value) {
  return normalizeText(value).toLowerCase();
}

function canonicalType(value) {
  const normalized = canonicalKey(value);
  if (normalized === "employee salary") return "Employee";
  if (normalized === "maushi") return "Cleaning Lady";
  return EXPENSE_TYPES.find((item) => canonicalKey(item.value) === normalized || canonicalKey(item.label) === normalized)?.value || normalizeText(value) || "Employee";
}

function dateForMonth(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value || ""));
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, 1) : new Date();
}

export default function StaffExpenseFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, month: initialMonth } = useLocalSearchParams();
  const requestedMonth = Array.isArray(initialMonth) ? initialMonth[0] : initialMonth;
  const editing = Boolean(id);
  const [type, setType] = useState("Employee");
  const [showTypes, setShowTypes] = useState(false);
  const [name, setName] = useState("");
  const [showNames, setShowNames] = useState(false);
  const [items, setItems] = useState([]);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("pending");
  const [date, setDate] = useState(() => toDateValue(dateForMonth(requestedMonth)));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadItem = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const list = await getStaffExpenses();
      const records = Array.isArray(list) ? list : [];
      setItems(records);
      if (!editing) return;
      const item = records.find((entry) => String(entry._id) === String(id));
      if (!item) {
        setError("Staff expense not found.");
        return;
      }
      setType(canonicalType(item.type));
      setName(item.name || "");
      setAmount(String(item.amount ?? ""));
      setNotes(item.notes || "");
      setStatus(item.status || "pending");
      setDate(toDateValue(item.date));
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load staff expense.");
    } finally {
      setLoading(false);
    }
  }, [editing, id]);

  useFocusEffect(useCallback(() => { loadItem(); }, [loadItem]));

  const existingNames = useMemo(() => {
    const names = new Map();
    items
      .filter((item) => canonicalKey(canonicalType(item.type)) === canonicalKey(type))
      .forEach((item) => {
        const clean = normalizeText(item.name);
        if (clean && !names.has(canonicalKey(clean))) names.set(canonicalKey(clean), clean);
      });
    return Array.from(names.values()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [items, type]);

  function selectType(value) {
    setType(value);
    setShowTypes(false);
    setShowNames(false);
    if (!items.some((item) => canonicalKey(canonicalType(item.type)) === canonicalKey(value) && canonicalKey(item.name) === canonicalKey(name))) {
      setName("");
    }
  }

  async function saveItem() {
    const numericAmount = Number(amount);
    if (!type.trim()) return setError("Select expense type.");
    if (!name.trim()) return setError("Enter staff name.");
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return setError("Enter a valid amount.");
    if (!date) return setError("Select a date.");

    try {
      setSaving(true);
      setError("");
      const matchedName = existingNames.find((item) => canonicalKey(item) === canonicalKey(name));
      const payload = { type: canonicalType(type), name: matchedName || normalizeText(name), amount: numericAmount, notes: notes.trim(), status, date };
      if (editing) await updateStaffExpense(id, payload);
      else await createStaffExpense(payload);
      router.replace("/system/staff-expenses");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save staff expense.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View>;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.modalShell}>
      <View style={styles.headerBand}>
        <View style={styles.header}>
          <Pressable onPress={() => router.replace("/system/staff-expenses")} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Close staff expense form"><ArrowLeft size={21} color="#FFFFFF" /></Pressable>
          <View style={styles.headerCopy}><Text style={styles.title}>{editing ? "Edit staff expense" : "Add staff expense"}</Text><Text style={styles.subtitle}>Record staff payment or salary</Text></View>
          <View style={styles.headerIcon}><Users size={20} color="#FFFFFF" /></View>
        </View>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <View style={styles.sectionCard}>
      <Text style={styles.sectionHeading}>Staff expense details</Text>
      <Text style={styles.label}>Expense type</Text>
      <Pressable onPress={() => setShowTypes((value) => !value)} style={styles.select}>
        <Text style={styles.selectValue}>{EXPENSE_TYPES.find((item) => item.value === type)?.label || type}</Text>
        <ChevronDown size={20} color={colors.muted} />
      </Pressable>
      {showTypes ? (
        <View style={styles.options}>
          {EXPENSE_TYPES.map((item) => (
            <Pressable key={item.value} onPress={() => selectType(item.value)} style={[styles.option, type === item.value && styles.optionSelected]}>
              <Text style={[styles.optionText, type === item.value && styles.optionTextActive]}>{item.label}</Text>
              {type === item.value ? <Check size={18} color={colors.primary} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={styles.label}>Name (Employee / Cleaning Lady)</Text>
      <Pressable onPress={() => setShowNames((value) => !value)} style={styles.select}>
        <View style={styles.selectText}>
          <Text style={styles.selectValue}>{name || `Select existing ${type.toLowerCase()} name`}</Text>
          <Text style={styles.selectMeta}>{existingNames.length ? `${existingNames.length} existing name${existingNames.length === 1 ? "" : "s"}` : "No existing names yet"}</Text>
        </View>
        <ChevronDown size={20} color={colors.muted} />
      </Pressable>
      {showNames ? (
        <View style={styles.options}>
          {!existingNames.length ? <Text style={styles.emptyOption}>No previous names for {type}. Type a new name below.</Text> : null}
          {existingNames.map((item) => (
            <Pressable key={item} onPress={() => { setName(item); setShowNames(false); }} style={[styles.option, canonicalKey(name) === canonicalKey(item) && styles.optionSelected]}>
              <Text style={[styles.optionText, canonicalKey(name) === canonicalKey(item) && styles.optionTextActive]}>{item}</Text>
              {canonicalKey(name) === canonicalKey(item) ? <Check size={18} color={colors.primary} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={styles.helper}>Use an existing name when possible. Type below only for a new staff member.</Text>
      <TextInput value={name} onChangeText={setName} placeholder="Sunita (Cleaning Lady)" style={styles.input} />
      <FormDateField label="Month" value={date} onChange={setDate} />
      <Text style={styles.label}>Amount</Text>
      <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="10000" style={styles.input} />
      <Text style={styles.label}>Notes / Details</Text>
      <TextInput value={notes} onChangeText={setNotes} placeholder="Monthly salary, extra cleaning on weekend, etc." multiline style={[styles.input, styles.textArea]} />
      <Text style={styles.label}>Status</Text>
      <View style={styles.segmented}>{STATUSES.map((item) => <Pressable key={item.value} onPress={() => setStatus(item.value)} style={[styles.segment, status === item.value && styles.segmentActive]}><Text style={[styles.segmentText, status === item.value && styles.segmentTextActive]}>{item.label}</Text></Pressable>)}</View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <View style={styles.footerActions}>
          <Pressable onPress={() => router.replace("/system/staff-expenses")} style={styles.cancelButton}><Text style={styles.cancelButtonText}>Cancel</Text></Pressable>
          <Pressable onPress={saveItem} disabled={saving} style={[styles.saveButton, saving && styles.disabled]}>{saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>{editing ? "Update expense" : "Save expense"}</Text>}</Pressable>
        </View>
      </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "rgba(12, 27, 55, 0.58)" },
  modalShell: { flex: 1, width: "100%", maxWidth: 640, alignSelf: "center", overflow: "hidden", backgroundColor: "#F3F6FF" },
  scroll: { flex: 1 },
  content: { width: "100%", maxWidth: 610, alignSelf: "center", paddingHorizontal: 14, paddingTop: 14, paddingBottom: 18 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3F6FF" },
  headerBand: { backgroundColor: "#3977EF" },
  header: { width: "100%", maxWidth: 610, minHeight: 76, paddingHorizontal: 15, paddingVertical: 10, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 10 },
  headerCopy: { flex: 1, minWidth: 0 },
  iconButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.68)", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.13)" },
  headerIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "rgba(255,255,255,0.18)" },
  title: { color: "#FFFFFF", fontSize: 19, fontWeight: "900" },
  subtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 12, fontWeight: "600" },
  sectionCard: { padding: 14, borderWidth: 1, borderColor: "#DCE5F7", borderRadius: 16, backgroundColor: "#FFFFFF" },
  sectionHeading: { color: "#112A58", fontSize: 16, fontWeight: "900" },
  label: { marginTop: 15, marginBottom: 7, color: colors.muted, fontSize: 14, fontWeight: "600" },
  input: { height: 50, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface, fontSize: 16 },
  textArea: { minHeight: 86, paddingTop: 12, paddingBottom: 12, textAlignVertical: "top" },
  select: { minHeight: 50, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  selectText: { flex: 1, minWidth: 0 },
  selectValue: { color: colors.text, fontSize: 16 },
  selectMeta: { marginTop: 3, color: colors.muted, fontSize: 11 },
  options: { marginTop: 6, overflow: "hidden", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  option: { minHeight: 42, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.surfaceSoft },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionText: { flex: 1, color: colors.text, fontSize: 14 },
  optionTextActive: { color: colors.primary, fontWeight: "800" },
  emptyOption: { padding: 14, color: colors.muted, fontSize: 13, fontWeight: "600" },
  helper: { marginTop: 8, color: colors.muted, fontSize: 12 },
  segmented: { flexDirection: "row", padding: 4, borderRadius: 7, backgroundColor: colors.border },
  segment: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 5 },
  segmentActive: { backgroundColor: colors.surface },
  segmentText: { color: colors.muted, fontSize: 13, fontWeight: "700", textAlign: "center" },
  segmentTextActive: { color: colors.primary },
  error: { marginTop: 18, color: colors.danger },
  footer: { paddingHorizontal: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#DCE5F7", backgroundColor: "#FFFFFF" },
  footerActions: { width: "100%", maxWidth: 610, alignSelf: "center", flexDirection: "row", gap: 10 },
  cancelButton: { flex: 1, height: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#CCD8EC", borderRadius: 10, backgroundColor: "#FFFFFF" },
  cancelButtonText: { color: "#243D64", fontSize: 14, fontWeight: "800" },
  saveButton: { flex: 1.5, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#3977EF" },
  disabled: { opacity: 0.65 },
  saveButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
});
