import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { BedDouble, Building2, Grid2X2, Home, Layers3, Store, UserRound } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getAppBootstrap, saveBusinessProfile, savePropertyTypes } from "../src/api/saasApi";
import { colors } from "../src/theme/colors";

const PROPERTY_TYPES = [
  { value: "bed", label: "Hostel", description: "Manage rooms and beds", Icon: BedDouble, tint: "#EEE8FF", accent: "#6840D7" },
  { value: "room", label: "Residential Room", description: "Manage residential rooms and flats", Icon: Home, tint: "#DDF5F1", accent: "#13A596" },
  { value: "shop", label: "Commercial Shop", description: "Manage commercial shops", Icon: Store, tint: "#FFF0E8", accent: "#E96A3C" },
];

export default function PropertyTypesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [bootstrap, setBootstrap] = useState(null);
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setError("");
      const data = await getAppBootstrap();
      if (data.user?.role === "superadmin") {
        router.replace("/superadmin");
        return;
      }
      if (!data.access?.needsPropertySelection) {
        if (data.access?.needsUnitSetup) router.replace("/trial-unit-setup");
        else router.replace("/system");
        return;
      }
      setBootstrap(data);
      setBusinessName(data.organization?.name === "New Business" ? "" : data.organization?.name || "");
      setOwnerName(data.organization?.ownerName === "Owner" ? "" : data.organization?.ownerName || data.user?.name || "");
      setSelected(Array.isArray(data.organization?.selectedPropertyTypes) ? data.organization.selectedPropertyTypes : []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load property setup. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  function toggleType(value) {
    setSelected((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
    setError("");
  }

  async function save() {
    if (!businessName.trim() || !ownerName.trim()) return setError("Enter both your business name and your name.");
    if (!selected.length) return setError("Please select at least one property type.");
    try {
      setSaving(true);
      setError("");
      await saveBusinessProfile({ businessName: businessName.trim(), ownerName: ownerName.trim() });
      await savePropertyTypes(selected, selected.includes("bed"));
      const latest = await getAppBootstrap();
      if (latest.access?.needsUnitSetup) router.replace("/trial-unit-setup");
      else router.replace("/system");
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to save property setup.");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !bootstrap) {
    return <View style={[styles.loading, { paddingTop: insets.top }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 12, 24), paddingBottom: Math.max(insets.bottom + 28, 36) }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.card}>
        <View style={styles.intro}>
          <View style={styles.introRow}>
            <View style={styles.introCopyColumn}>
              <Text style={styles.title}>Choose Your{"\n"}<Text style={styles.titleBlue}>Property Types</Text></Text>
              <View style={styles.accentLine} />
              <Text style={styles.introCopy}>Tell us about your business and choose the property types you manage. You can add these details later in your profile.</Text>
            </View>
            <Image source={require("../assets/images/property-buildings1.png")} resizeMode="cover" style={styles.illustration} />
          </View>
        </View>

        <View style={styles.form}>
          <View style={styles.field}>
            <View style={styles.fieldHeading}><View style={[styles.headingIcon, { backgroundColor: "#E7F0FF" }]}><Building2 size={19} color="#3476E9" /></View><Text style={styles.label}>Business / Hostel Name</Text></View>
            <View style={styles.inputWrap}><Grid2X2 size={19} color="#7083AC" /><TextInput value={businessName} onChangeText={setBusinessName} placeholder="Enter your business name" placeholderTextColor="#8390A8" maxLength={120} style={styles.input} /></View>
          </View>
          <View style={styles.field}>
            <View style={styles.fieldHeading}><View style={[styles.headingIcon, { backgroundColor: "#EEE9FF" }]}><UserRound size={19} color="#6E48DD" /></View><Text style={styles.label}>Your Name (Admin / Owner)</Text></View>
            <View style={styles.inputWrap}><UserRound size={19} color="#7083AC" /><TextInput value={ownerName} onChangeText={setOwnerName} placeholder="Enter your name" placeholderTextColor="#8390A8" maxLength={120} style={styles.input} /></View>
          </View>

          <View style={styles.selectionHeading}><View style={styles.layersIcon}><Layers3 size={21} color="#12A99B" /></View><View style={styles.selectionCopy}><Text style={styles.selectionTitle}>Select Property Types</Text><Text style={styles.selectionSubtitle}>Choose one or more property types you want to manage.</Text></View></View>
          <View style={styles.options}>
            {PROPERTY_TYPES.map(({ value, label, description, Icon, tint, accent }) => {
              const active = selected.includes(value);
              return <Pressable key={value} accessibilityRole="checkbox" accessibilityState={{ checked: active }} onPress={() => toggleType(value)} style={[styles.option, active && styles.optionActive]}>
                <View style={[styles.checkbox, active && styles.checkboxActive]}>{active ? <Text style={styles.checkmark}>✓</Text> : null}</View>
                <View style={[styles.typeIcon, { backgroundColor: tint }]}><Icon size={22} color={accent} /></View>
                <View style={styles.separator} />
                <View style={styles.typeCopy}><Text style={styles.typeTitle}>{label}</Text><Text style={styles.typeDescription}>{description}</Text></View>
              </Pressable>;
            })}
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable onPress={save} disabled={saving} style={[styles.saveButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color="#fff" /> : <><Text style={styles.saveText}>Save Property Types</Text><Text style={styles.arrow}>→</Text></>}
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#EAF1FF" },
  content: { width: "100%", maxWidth: 600, alignSelf: "center", paddingHorizontal: 14 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#EAF1FF" },
  card: { overflow: "hidden", borderRadius: 26, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "rgba(255,255,255,.9)", shadowColor: "#17345F", shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 5 },
  intro: { paddingTop: 17, paddingHorizontal: 18, paddingBottom: 2, backgroundColor: "#FFFFFF" },
  introRow: { minHeight: 145, flexDirection: "row", alignItems: "center", gap: 7 },
  introCopyColumn: { flex: 1, minWidth: 0, alignSelf: "stretch", justifyContent: "center" },
  title: { color: "#0D2054", fontSize: 21, lineHeight: 23, fontWeight: "900" },
  titleBlue: { color: "#3476E9" },
  accentLine: { width: 28, height: 3, marginTop: 8, borderRadius: 4, backgroundColor: "#6339E8" },
  introCopy: { marginTop: 8, color: "#526989", fontSize: 10, lineHeight: 15 },
  illustration: { width: "42%", height: 138, borderTopLeftRadius: 20, borderBottomLeftRadius: 54, backgroundColor: "#EEF3FF" },
  form: { paddingHorizontal: 16, paddingTop: 5, paddingBottom: 18 },
  field: { marginBottom: 14 },
  fieldHeading: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  headingIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 19 },
  label: { color: "#172B4D", fontSize: 14, fontWeight: "800" },
  inputWrap: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 14, borderWidth: 1, borderColor: "#D5E0F5", borderRadius: 15, backgroundColor: "#FFFFFF" },
  input: { flex: 1, height: 48, color: "#213B64", fontSize: 14 },
  selectionHeading: { marginTop: 5, marginBottom: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  layersIcon: { width: 46, height: 46, alignItems: "center", justifyContent: "center", borderRadius: 23, backgroundColor: "#DDF5F1" },
  selectionCopy: { flex: 1 },
  selectionTitle: { color: "#182E54", fontSize: 16, fontWeight: "900" },
  selectionSubtitle: { marginTop: 3, color: "#657995", fontSize: 11, lineHeight: 15 },
  options: { gap: 8 },
  option: { minHeight: 72, padding: 10, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: "#D7E1F5", borderRadius: 16, backgroundColor: "#FFFFFF" },
  optionActive: { borderColor: "#6B91EA", backgroundColor: "#F7FAFF" },
  checkbox: { width: 21, height: 21, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#9CA3AF", borderRadius: 3 },
  checkboxActive: { borderColor: "#3476E9", backgroundColor: "#3476E9" },
  checkmark: { color: "#FFFFFF", fontSize: 15, lineHeight: 18, fontWeight: "900" },
  typeIcon: { width: 51, height: 51, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  separator: { width: 1, height: 38, backgroundColor: "#DFE6F2" },
  typeCopy: { flex: 1, minWidth: 0 },
  typeTitle: { color: "#1A3156", fontSize: 14, fontWeight: "900" },
  typeDescription: { marginTop: 4, color: "#677D9D", fontSize: 11, lineHeight: 15 },
  error: { marginTop: 12, color: "#B42318", fontSize: 13, lineHeight: 18 },
  saveButton: { minHeight: 53, marginTop: 18, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14, borderRadius: 16, backgroundColor: "#3476E9", shadowColor: "#3476E9", shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  saveText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
  arrow: { color: "#FFFFFF", fontSize: 23, lineHeight: 25 },
  disabled: { opacity: 0.65 },
});
