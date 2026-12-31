import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useRouter } from "expo-router";
import { Check, ChevronDown, IndianRupee, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getSystemDashboard } from "../../src/api/saasApi";
import { getLightBillSettings, updateLightBillSettings } from "../../src/api/lightBillApi";
import { allowedUnitTypes, isTypeAllowed } from "../../src/utils/subscriptionAccess";

const LIGHT_BILL_BLUE = "#3977EF";

const MODE_OPTIONS = {
  bed: [
    { value: "owner_only", title: "Owner pays the bill", subtitle: "Only record the hostel light bill. It will not be added to tenant rent." },
    { value: "fixed_per_tenant", title: "Fixed amount per tenant", subtitle: "Example: collect Rs. 300 per tenant every month with rent." },
    { value: "room_meter_rate", title: "Meter rate", subtitle: "Enter readings. Units above the included limit are charged at your set rate and split between active room tenants." },
    { value: "room_meter_actual_bill", title: "Actual bill split", subtitle: "Enter readings and the actual bill amount. Only the proportion above the included limit is split between active room tenants." },
    { value: "common_owner_bill", title: "One common hostel bill - owner pays", subtitle: "Record one bill for the entire hostel without adding it to tenant rent." },
    { value: "common_meter_split", title: "One common hostel bill - split among tenants", subtitle: "Divide one hostel bill equally between active tenants." },
  ],
  room: [
    { value: "owner_only", title: "Owner pays the bill", subtitle: "Only record the room light bill. It will not be added to tenant rent." },
    { value: "fixed_monthly", title: "Fixed amount every month", subtitle: "Example: collect Rs. 500 per room every month with rent." },
    { value: "tenant_unit_manual", title: "Enter amount manually", subtitle: "Add the bill amount for a selected room and collect it with rent." },
    { value: "tenant_unit_meter", title: "Use meter reading", subtitle: "Enter previous/current reading and rate to calculate the bill." },
  ],
  shop: [
    { value: "owner_only", title: "Owner pays the bill", subtitle: "Only record the shop light bill. It will not be added to tenant rent." },
    { value: "fixed_monthly", title: "Fixed amount every month", subtitle: "Example: collect Rs. 700 per shop every month with rent." },
    { value: "tenant_unit_manual", title: "Enter amount manually", subtitle: "Add the bill amount for a selected shop and collect it with rent." },
    { value: "tenant_unit_meter", title: "Use meter reading", subtitle: "Enter previous/current reading and rate to calculate the bill." },
  ],
};

const LEGACY_MODE_ALIASES = {
  record_only: "owner_only",
  tenant_direct: "owner_only",
  included_extra_split: "room_meter_rate",
  room_meter_split: "room_meter_rate",
  common_hostel_bill: "common_owner_bill",
};

const EMPTY_PROPERTY = {
  enabled: false,
  mode: "owner_only",
  addToRentCollection: false,
  fixedAmount: "",
  includedAmount: "",
  includedUnits: "",
  ratePerUnit: "",
  splitMethod: "equal_active_tenants",
  notes: "",
};

const PROPERTY_HINT = {
  bed: "Hostel Beds",
  room: "Residential Rooms",
  shop: "Commercial Shops",
};

function amountText(value) {
  const number = Number(value || 0);
  return number > 0 ? String(number) : "";
}

function normalizeProperty(settings = {}) {
  const mode = LEGACY_MODE_ALIASES[settings.mode] || settings.mode || "owner_only";
  return {
    ...EMPTY_PROPERTY,
    enabled: Boolean(settings.enabled),
    mode: mode === "none" ? "owner_only" : mode,
    addToRentCollection: canRecover(mode),
    fixedAmount: amountText(settings.fixedAmount),
    includedAmount: amountText(settings.includedAmount),
    includedUnits: amountText(settings.includedUnits),
    ratePerUnit: amountText(settings.ratePerUnit),
    splitMethod: settings.splitMethod || "equal_active_tenants",
    notes: settings.notes || "",
  };
}

function normalizeSettings(settings = {}) {
  return {
    bed: normalizeProperty(settings.bed),
    room: normalizeProperty(settings.room),
    shop: normalizeProperty(settings.shop),
  };
}

function moneyInput(value, onChange, placeholder = "0") {
  return (
    <View style={styles.moneyField}>
      <IndianRupee size={15} color={LIGHT_BILL_BLUE} />
      <TextInput
        value={value}
        onChangeText={(text) => onChange(text.replace(/[^\d.]/g, ""))}
        keyboardType="numeric"
        placeholder={placeholder}
        style={styles.moneyInput}
      />
    </View>
  );
}

function unitInput(value, onChange, placeholder = "100") {
  return (
    <TextInput
      value={value}
      onChangeText={(text) => onChange(text.replace(/[^\d]/g, ""))}
      keyboardType="numeric"
      placeholder={placeholder}
      style={styles.input}
    />
  );
}

function needsFixedAmount(mode) {
  return ["fixed_monthly", "fixed_per_tenant"].includes(mode);
}

function needsRate(mode) {
  return ["tenant_unit_meter", "room_meter_rate"].includes(mode);
}

function needsIncludedUnits(type, mode) {
  return type === "bed" && ["room_meter_rate", "room_meter_actual_bill"].includes(mode);
}

function canRecover(mode) {
  return !["none", "owner_only", "record_only", "tenant_direct", "common_owner_bill"].includes(mode);
}

function settingModeTitle(type, mode) {
  if (mode === "common_owner_bill") return "One common hostel bill - owner pays";
  if (mode === "common_meter_split") return "One common hostel bill - split among tenants";
  return (MODE_OPTIONS[type] || []).find((option) => option.value === mode)?.title || "Not configured";
}

export default function LightBillSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [form, setForm] = useState(normalizeSettings());
  const [unitAccess, setUnitAccess] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [openScenario, setOpenScenario] = useState("");

  const load = useCallback(async () => {
    try {
      setError("");
      const [settings, dashboard] = await Promise.all([getLightBillSettings(), getSystemDashboard()]);
      setForm(normalizeSettings(settings));
      setUnitAccess(dashboard?.units || dashboard);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load light bill settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const visibleTypes = useMemo(() => allowedUnitTypes(unitAccess).filter((type) => isTypeAllowed(type.value, unitAccess)), [unitAccess]);
  const enabledCount = visibleTypes.filter((type) => form[type.value]?.enabled).length;
  const panelHeight = Math.min(windowHeight - insets.top - insets.bottom - 24, 190 + visibleTypes.length * 94 + enabledCount * 45 + (openScenario ? 180 : 0));

  function setProperty(type, patch) {
    setForm((current) => ({ ...current, [type]: { ...current[type], ...patch } }));
  }

  function applyMode(type, mode) {
    setOpenScenario("");
    setProperty(type, {
      enabled: true,
      mode,
      addToRentCollection: canRecover(mode),
    });
  }

  function selectMode(type, mode) {
    const current = form[type] || EMPTY_PROPERTY;
    if (!current.enabled || current.mode === mode) {
      applyMode(type, mode);
      return;
    }

    Alert.alert(
      "Change light bill rule?",
      `${PROPERTY_HINT[type]} will change from ${settingModeTitle(type, current.mode)} to ${settingModeTitle(type, mode)}. Existing bills and recorded rent payments will not change. New bills and rent calculations will use the new rule after you save.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Change rule", style: "destructive", onPress: () => applyMode(type, mode) },
      ]
    );
  }

  async function save() {
    try {
      setSaving(true);
      setError("");
      for (const type of visibleTypes) {
        const property = form[type.value];
        if (!property?.enabled) continue;
        if (needsFixedAmount(property.mode) && Number(property.fixedAmount || 0) <= 0) {
          throw new Error(`Enter fixed monthly amount for ${PROPERTY_HINT[type.value]}.`);
        }
        if (needsRate(property.mode) && Number(property.ratePerUnit || 0) <= 0) {
          throw new Error(`Enter rate per unit for ${PROPERTY_HINT[type.value]}.`);
        }
        if (needsIncludedUnits(type.value, property.mode) && Number(property.includedUnits || 0) < 0) {
          throw new Error(`Enter valid included units for ${PROPERTY_HINT[type.value]}.`);
        }
      }
      const payload = {
        bed: {
          ...form.bed,
          addToRentCollection: canRecover(form.bed.mode),
          fixedAmount: Number(form.bed.fixedAmount || 0),
          includedAmount: Number(form.bed.includedAmount || 0),
          includedUnits: Number(form.bed.includedUnits || 0),
          ratePerUnit: Number(form.bed.ratePerUnit || 0),
          fixedCharge: 0,
        },
        room: {
          ...form.room,
          addToRentCollection: canRecover(form.room.mode),
          fixedAmount: Number(form.room.fixedAmount || 0),
          includedAmount: Number(form.room.includedAmount || 0),
          includedUnits: Number(form.room.includedUnits || 0),
          ratePerUnit: Number(form.room.ratePerUnit || 0),
          fixedCharge: 0,
        },
        shop: {
          ...form.shop,
          addToRentCollection: canRecover(form.shop.mode),
          fixedAmount: Number(form.shop.fixedAmount || 0),
          includedAmount: Number(form.shop.includedAmount || 0),
          includedUnits: Number(form.shop.includedUnits || 0),
          ratePerUnit: Number(form.shop.ratePerUnit || 0),
          fixedCharge: 0,
        },
      };
      await updateLightBillSettings(payload);
      Alert.alert("Saved", "Light bill settings updated successfully.");
      router.replace("/system/light-bills");
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to save light bill settings.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator size="large" color={LIGHT_BILL_BLUE} /></View>;

  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 12) }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.modalShell, { height: panelHeight }]}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Light bill settings</Text>
            <Text style={styles.subtitle}>Choose how electricity is recorded and recovered with rent.</Text>
          </View>
          <Pressable onPress={() => router.back()} style={styles.closeButton} accessibilityLabel="Close light bill settings"><X size={19} color="#FFFFFF" /></Pressable>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {visibleTypes.map((type) => {
            const property = form[type.value] || EMPTY_PROPERTY;
            const activeMode = property.mode || "owner_only";
            return (
              <View key={type.value} style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionHeading}>
                    <Text style={styles.sectionTitle}>{PROPERTY_HINT[type.value]}</Text>
                    <Text style={styles.sectionSubtitle}>{property.enabled ? settingModeTitle(type.value, activeMode) : "Not configured"}</Text>
                  </View>
                  <Pressable onPress={() => { setOpenScenario(""); setProperty(type.value, { enabled: !property.enabled }); }} accessibilityRole="switch" accessibilityState={{ checked: property.enabled }} style={[styles.switchTrack, property.enabled && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, property.enabled && styles.switchThumbActive]} />
                  </Pressable>
                </View>

                {property.enabled ? (
                  <View style={styles.configBox}>
                    <View style={styles.field}>
                      <Text style={styles.label}>Billing scenario</Text>
                      <Pressable onPress={() => setOpenScenario((current) => current === type.value ? "" : type.value)} style={[styles.select, openScenario === type.value && styles.selectOpen]} accessibilityRole="button" accessibilityState={{ expanded: openScenario === type.value }}>
                        <Text style={styles.selectText} numberOfLines={2}>{settingModeTitle(type.value, activeMode)}</Text>
                        <ChevronDown size={17} color="#18345F" />
                      </Pressable>
                      {openScenario === type.value ? <View style={styles.optionList}>
                        {(MODE_OPTIONS[type.value] || []).map((option) => <Pressable key={option.value} onPress={() => selectMode(type.value, option.value)} style={[styles.option, activeMode === option.value && styles.optionActive]}>
                          <Text style={[styles.optionTitle, activeMode === option.value && styles.optionTitleActive]}>{option.title}</Text>
                          {activeMode === option.value ? <Check size={16} color={LIGHT_BILL_BLUE} /> : null}
                        </Pressable>)}
                      </View> : null}
                    </View>
                    {needsFixedAmount(activeMode) ? <View style={styles.field}><Text style={styles.label}>Fixed monthly amount</Text>{moneyInput(property.fixedAmount, (value) => setProperty(type.value, { fixedAmount: value }))}</View> : null}
                    {needsRate(activeMode) ? <View style={styles.field}><Text style={styles.label}>Rate per unit</Text>{moneyInput(property.ratePerUnit, (value) => setProperty(type.value, { ratePerUnit: value }))}</View> : null}
                    {needsIncludedUnits(type.value, activeMode) ? <View style={styles.field}><Text style={styles.label}>Included units per room</Text>{unitInput(property.includedUnits, (value) => setProperty(type.value, { includedUnits: value }))}</View> : null}
                  </View>
                ) : null}
              </View>
            );
          })}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable onPress={() => router.back()} style={styles.cancelButton}><Text style={styles.cancelText}>Cancel</Text></Pressable>
          <Pressable onPress={save} disabled={saving} style={[styles.saveButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <><Check size={18} color="#FFFFFF" /><Text style={styles.saveText}>Save settings</Text></>}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 12, justifyContent: "center", backgroundColor: "#7C8AA5" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F6F8FF" },
  modalShell: { width: "100%", maxWidth: 720, alignSelf: "center", overflow: "hidden", borderRadius: 20, backgroundColor: "#FFFFFF" },
  header: { minHeight: 88, paddingHorizontal: 18, paddingVertical: 15, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: LIGHT_BILL_BLUE },
  headerText: { flex: 1, minWidth: 0 },
  title: { color: "#FFFFFF", fontSize: 22, fontWeight: "900" },
  subtitle: { marginTop: 4, color: "#EDF4FF", fontSize: 12, lineHeight: 17, fontWeight: "600" },
  closeButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)", borderRadius: 9, backgroundColor: "rgba(255,255,255,0.12)" },
  scroll: { flex: 1 },
  body: { padding: 12, paddingBottom: 18, gap: 10 },
  section: { padding: 15, borderWidth: 1, borderColor: "#D9E4F7", borderRadius: 13, backgroundColor: "#FAFBFE" },
  sectionHeader: { minHeight: 49, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  sectionHeading: { flex: 1, minWidth: 0 },
  sectionTitle: { color: "#112A58", fontSize: 18, fontWeight: "900" },
  sectionSubtitle: { marginTop: 3, color: "#60769B", fontSize: 12, fontWeight: "600" },
  switchTrack: { width: 41, height: 24, padding: 3, borderRadius: 12, backgroundColor: "#C8D2DE", justifyContent: "center" },
  switchTrackActive: { backgroundColor: LIGHT_BILL_BLUE },
  switchThumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: "#FFFFFF" },
  switchThumbActive: { alignSelf: "flex-end" },
  configBox: { marginTop: 13, gap: 12 },
  field: { gap: 6 },
  label: { color: "#2B4268", fontSize: 12, fontWeight: "800" },
  select: { minHeight: 44, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#C9D9F6", borderRadius: 9, backgroundColor: "#FFFFFF" },
  selectOpen: { borderColor: LIGHT_BILL_BLUE },
  selectText: { flex: 1, color: "#17325A", fontSize: 13, fontWeight: "700" },
  optionList: { overflow: "hidden", borderWidth: 1, borderColor: "#D5E0F4", borderRadius: 9, backgroundColor: "#FFFFFF" },
  option: { minHeight: 42, paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: "#EDF1F8" },
  optionActive: { backgroundColor: "#EAF1FF" },
  optionTitle: { flex: 1, color: "#203A63", fontSize: 12, fontWeight: "600" },
  optionTitleActive: { color: LIGHT_BILL_BLUE, fontWeight: "900" },
  input: { minHeight: 44, paddingHorizontal: 11, borderWidth: 1, borderColor: "#C9D9F6", borderRadius: 9, backgroundColor: "#FFFFFF", color: "#17325A", fontSize: 13, fontWeight: "600" },
  moneyField: { height: 44, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#C9D9F6", borderRadius: 9, backgroundColor: "#FFFFFF" },
  moneyInput: { flex: 1, marginLeft: 7, color: "#17325A", fontSize: 13, fontWeight: "700" },
  error: { padding: 9, color: "#B82F34", fontSize: 12, fontWeight: "700", borderRadius: 8, backgroundColor: "#FFF0F0" },
  footer: { minHeight: 74, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 10, borderTopWidth: 1, borderTopColor: "#DFE7F4", backgroundColor: "#F8FAFE" },
  cancelButton: { minHeight: 42, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#B8CDF4", borderRadius: 9, backgroundColor: "#FFFFFF" },
  cancelText: { color: "#2555A1", fontSize: 13, fontWeight: "800" },
  saveButton: { minHeight: 42, paddingHorizontal: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 9, backgroundColor: LIGHT_BILL_BLUE },
  saveText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.65 },
});
