import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import { getPropertyLocations, getRoomCategories, savePropertyLocations, updateBed, updateUnit } from "../api/roomApi";

const normalize = (value) => String(value || "").trim().replace(/\s+/g, " ");
const keyOf = (value) => normalize(value).toLowerCase();
const unique = (values) => Array.from(new Map(values.map((value) => [keyOf(value), normalize(value)])).values()).filter(Boolean);
const normalizeRoomCategory = (value) => normalize(value).toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toUpperCase()}`);
const FLAT_TYPE_OPTIONS = ["1RK", "1BHK", "2BHK", "3BHK"];

function Field({ label, required, value, onChange, options = [], numeric, clearOnFocus, placeholder, normalizeOnBlur }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(null);
  const filtered = options.filter((option) => query == null || !query || keyOf(option).includes(keyOf(query))).slice(0, 8);
  return <View style={s.fieldWrap}>
    <Text style={s.label}>{label}{required ? <Text style={s.required}> *</Text> : null}</Text>
    <View style={s.select}>
    <TextInput value={value} placeholder={placeholder} placeholderTextColor="#667085" onFocus={() => { if (clearOnFocus) onChange(""); setQuery(null); setOpen(true); }} onBlur={() => { if (normalizeOnBlur && value) { onChange(normalizeOnBlur(value)); setQuery(null); } }} onChangeText={(text) => { onChange(text); setQuery(text); setOpen(true); }} keyboardType={numeric ? "numeric" : "default"} style={s.selectInput} />
      {options.length ? <Pressable onPress={() => { setQuery(null); setOpen((current) => !current); }} style={s.selectArrow}><ChevronDown size={18} color="#63738A" /></Pressable> : null}
    </View>
    {open && filtered.length ? <View style={s.options}>{filtered.map((item) => <Pressable key={item} onPress={() => { onChange(item); setQuery(null); setOpen(false); }} style={s.option}><Text style={s.optionText}>{item}</Text></Pressable>)}</View> : null}
  </View>;
}

function ChoiceField({ label, required, value, options, adding, addLabel, placeholder, onChoose, onAdd }) {
  const [open, setOpen] = useState(false);
  return <View style={s.fieldWrap}>
    <Text style={s.label}>{label}{required ? <Text style={s.required}> *</Text> : null}</Text>
    <Pressable style={s.select} onPress={() => adding ? onChoose(value) : setOpen((current) => !current)}>
      <Text style={[s.choiceText, !value && s.choicePlaceholder]} numberOfLines={1}>{adding ? addLabel : value || placeholder}</Text>
      <ChevronDown size={18} color="#63738A" />
    </Pressable>
    {adding ? <TextInput value={value} onChangeText={onChoose} placeholder={addLabel.replace(/^\+\s*/, "Enter ")} placeholderTextColor="#667085" style={s.choiceInput} /> : null}
    {open && !adding ? <View style={s.options}>
      {options.map((option) => <Pressable key={option || "__empty"} onPress={() => { onChoose(option); setOpen(false); }} style={s.option}><Text style={s.optionText}>{option || "No wing / Main block"}</Text></Pressable>)}
      <Pressable onPress={() => { setOpen(false); onAdd(); }} style={s.option}><Text style={s.addChoiceText}>{addLabel}</Text></Pressable>
    </View> : null}
  </View>;
}

export default function UnitDetailsSetupModal({ visible, unit, bed, savedUnits = [], onClose, onSaved }) {
  const type = unit?.propertyType || "bed";
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [roomCategoryOptions, setRoomCategoryOptions] = useState([]);
  const [error, setError] = useState("");
  const [propertyLocations, setPropertyLocations] = useState([]);
  const [addingProperty, setAddingProperty] = useState(false);
  const [addingWing, setAddingWing] = useState(false);
  const [addingFloor, setAddingFloor] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    getRoomCategories().then((categories) => {
      if (active) setRoomCategoryOptions(categories.map(normalizeRoomCategory).filter(Boolean));
    }).catch(() => {});
    getPropertyLocations().then((locations) => {
      if (active) setPropertyLocations(Array.isArray(locations) ? locations : []);
    }).catch(() => {});
    setForm({
      // Planned units already carry their building, wing and floor. Preserve
      // those values so the user only fills in the remaining unit details.
      category: normalize(unit?.category),
      floorNo: normalize(unit?.floorNo),
      wingName: normalize(unit?.wingName),
      roomNo: unit?.isPlaceholder ? "" : normalize(unit?.roomNo),
      flatType: unit?.isPlaceholder ? "" : normalize(unit?.flatType),
      meterNo: unit?.isPlaceholder ? "" : normalize(unit?.meterNo),
      lastMeterReading: unit?.isPlaceholder || unit?.lastMeterReading == null ? "" : String(unit.lastMeterReading),
      bedCategory: unit?.isPlaceholder || keyOf(bed?.bedCategory) === "unassigned" ? "" : normalize(bed?.bedCategory),
      roomCategory: unit?.isPlaceholder ? "" : normalizeRoomCategory(unit?.roomCategory),
      bedNo: unit?.isPlaceholder ? "" : normalize(bed?.bedNo),
      monthlyPrice: bed?.price > 0 ? String(bed.price) : "",
    });
    setAddingProperty(false);
    setAddingWing(false);
    setAddingFloor(false);
    setError("");
    return () => { active = false; };
  }, [visible, unit?._id, bed?.bedNo]);

  const options = useMemo(() => {
    const existing = savedUnits.filter((item) => !item?.isPlaceholder);
    const matchingCategory = existing.filter((item) => !form.category || keyOf(item.category) === keyOf(form.category));
    const location = propertyLocations.find((item) => keyOf(item.name) === keyOf(form.category) && (!item.propertyType || item.propertyType === type));
    const locationWings = (location?.wings || []).map((item) => item?.name);
    const selectedWing = (location?.wings || []).find((item) => keyOf(item?.name) === keyOf(form.wingName));
    const locationFloors = form.wingName ? (selectedWing?.floors || []) : (location?.floors || []);
    const matchingFloor = matchingCategory.filter((item) => !form.floorNo || keyOf(item.floorNo) === keyOf(form.floorNo));
    return {
      category: unique([...existing.map((item) => item.category), ...propertyLocations.filter((item) => !item.propertyType || item.propertyType === type).map((item) => item.name)]),
      floorNo: unique([...matchingCategory.map((item) => item.floorNo), ...locationFloors]),
      wingName: unique([...matchingFloor.map((item) => item.wingName), ...locationWings]),
      flatType: unique([...FLAT_TYPE_OPTIONS, ...matchingFloor.map((item) => item.flatType)]),
      roomNo: unique(matchingFloor.map((item) => item.roomNo)),
      roomCategory: unique([...roomCategoryOptions, ...existing.map((item) => normalizeRoomCategory(item.roomCategory))]),
    };
  }, [savedUnits, propertyLocations, type, form.category, form.floorNo, form.wingName, roomCategoryOptions]);

  const set = (field, value) => { setForm((old) => ({ ...old, [field]: value })); setError(""); };
  const nameLabels = type === "shop"
    ? ["Property / building", "Shop number"]
    : type === "room"
      ? ["Property / building", "Room or unit number"]
      : ["Property / building", "Room number"];

  async function save() {
    const category = normalize(form.category);
    const floorNo = normalize(form.floorNo);
    const roomNo = normalize(form.roomNo);
    const bedNo = normalize(form.bedNo);
    const meterReading = form.lastMeterReading === "" ? null : Number(form.lastMeterReading);
    if (!category || !floorNo || !roomNo || (type === "bed" && unit?.isPlaceholder && !bedNo) || (type === "room" && !normalize(form.flatType))) {
      setError(type === "room" && !normalize(form.flatType) ? "Please enter flat type." : type === "bed" && unit?.isPlaceholder && !bedNo ? "Please enter a bed number." : "Property, floor and unit number are required.");
      return;
    }
    if (form.lastMeterReading !== "" && (!Number.isFinite(meterReading) || meterReading < 0)) { setError("Enter a valid last meter reading."); return; }

    const duplicateUnit = savedUnits.find((item) => String(item?._id || "") !== String(unit?._id || "") && !item?.isPlaceholder && keyOf(item.category) === keyOf(category) && keyOf(item.floorNo) === keyOf(floorNo) && keyOf(item.wingName) === keyOf(form.wingName) && keyOf(item.roomNo) === keyOf(roomNo));
    const roomConflict = duplicateUnit && (type !== "bed" || (duplicateUnit.beds || []).some((itemBed) => keyOf(itemBed.bedNo) === keyOf(bedNo)));
    if (roomConflict) { setError(type === "bed" ? "This bed number already exists in this room." : "This unit number already exists in this location."); return; }

    try {
      setSaving(true);
      setError("");
      const pendingBed = type === "bed" && unit?.isPlaceholder;
      const bedCategory = type === "shop" ? "Shop" : type === "room" ? "Rental Room" : normalize(form.bedCategory) || "Standard";
      let bedResult = bed;
      if (pendingBed) {
        bedResult = await updateBed(unit._id, bed?.bedNo || "1", {
          newBedNo: bedNo,
          bedCategory,
        });
      }
      const unitResult = await updateUnit(unit._id, {
        category,
        roomCategory: type === "bed" ? normalizeRoomCategory(form.roomCategory) : "",
        floorNo,
        wingName: normalize(form.wingName),
        hasWing: Boolean(normalize(form.wingName)),
        roomNo,
        flatType: type === "room" ? normalize(form.flatType) : "",
        meterNo: normalize(form.meterNo),
        lastMeterReading: meterReading,
      });
      const nextLocation = [...propertyLocations];
      const locationIndex = nextLocation.findIndex((item) => keyOf(item.name) === keyOf(category) && (!item.propertyType || item.propertyType === type));
      const location = locationIndex >= 0 ? { ...nextLocation[locationIndex] } : { propertyType: type, name: category, wings: [], floors: [] };
      if (form.wingName) {
        const wings = [...(location.wings || [])];
        const wingIndex = wings.findIndex((item) => keyOf(item.name) === keyOf(form.wingName));
        const wing = wingIndex >= 0 ? { ...wings[wingIndex] } : { name: normalize(form.wingName), floors: [] };
        wing.floors = unique([...(wing.floors || []), floorNo]);
        if (wingIndex >= 0) wings[wingIndex] = wing; else wings.push(wing);
        location.wings = wings;
      } else location.floors = unique([...(location.floors || []), floorNo]);
      if (locationIndex >= 0) nextLocation[locationIndex] = location; else nextLocation.push(location);
      try { setPropertyLocations(await savePropertyLocations(nextLocation)); } catch { setPropertyLocations(nextLocation); }
      const resultBed = bedResult?.bed || bedResult?.beds?.find?.((item) => keyOf(item.bedNo) === keyOf(bedNo)) || {
        ...bed,
        bedNo: pendingBed ? bedNo : bed?.bedNo,
        bedCategory,
      };
      const resultUnit = {
        ...unit,
        ...(unitResult?.unit || unitResult || {}),
        category,
        roomCategory: type === "bed" ? normalizeRoomCategory(form.roomCategory) : "",
        floorNo,
        wingName: normalize(form.wingName),
        hasWing: Boolean(normalize(form.wingName)),
        roomNo,
        flatType: type === "room" ? normalize(form.flatType) : "",
        meterNo: normalize(form.meterNo),
        lastMeterReading: meterReading,
        isPlaceholder: false,
        beds: (unitResult?.beds || unit?.beds || []).map((item) => keyOf(item.bedNo) === keyOf(bed?.bedNo) ? { ...item, ...resultBed } : item),
      };
      if (!resultUnit.beds.some((item) => keyOf(item.bedNo) === keyOf(resultBed.bedNo))) resultUnit.beds = [...resultUnit.beds, resultBed];
      await onSaved?.({ unit: resultUnit, bed: resultBed });
    } catch (err) {
      const message = err.response?.data?.message || err.message || "Please try again.";
      setError(message);
      Alert.alert("Unable to save unit", message);
    } finally {
      setSaving(false);
    }
  }

  return <Modal visible={visible} transparent animationType="fade" onRequestClose={saving ? undefined : onClose}>
    <KeyboardAvoidingView style={s.modalKeyboard} behavior={Platform.OS === "ios" ? "padding" : "height"}>
    <View style={s.overlay}><Pressable style={StyleSheet.absoluteFill} onPress={saving ? undefined : onClose} />
      <View style={s.card}>
        <View style={s.header}><View style={s.headerCopy}><Text style={s.title}>Set unit details</Text><Text style={s.hint}>Complete these details once before assigning a tenant.</Text></View><Pressable onPress={onClose} disabled={saving} style={s.close}><Text style={s.closeText}>Close</Text></Pressable></View>
        <ScrollView style={s.formScroll} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="none" nestedScrollEnabled automaticallyAdjustKeyboardInsets>
          <ChoiceField label={nameLabels[0]} required value={form.category || ""} options={options.category} adding={addingProperty} addLabel="+ Add a new property / building" placeholder="Select property / building" onChoose={(value) => { set("category", value); set("floorNo", ""); set("wingName", ""); set("flatType", ""); setAddingProperty(false); }} onAdd={() => { setAddingProperty(true); set("category", ""); set("floorNo", ""); set("wingName", ""); }} />
          <ChoiceField label="Wing or block (optional)" value={form.wingName || ""} options={["", ...options.wingName]} adding={addingWing} addLabel="+ Add a new wing" placeholder="No wing / select wing" onChoose={(value) => { set("wingName", value); set("floorNo", ""); setAddingWing(false); }} onAdd={() => { setAddingWing(true); set("wingName", ""); set("floorNo", ""); }} />
          <ChoiceField label="Floor" required value={form.floorNo || ""} options={options.floorNo} adding={addingFloor} addLabel="+ Add a new floor" placeholder="Select floor" onChoose={(value) => { set("floorNo", value); setAddingFloor(false); }} onAdd={() => { setAddingFloor(true); set("floorNo", ""); }} />
          {type === "room" ? <Field label="Flat type" required value={form.flatType || ""} onChange={(value) => set("flatType", value)} options={options.flatType} placeholder="Example: 1 BHK" /> : null}
          <Field label={nameLabels[1]} required value={form.roomNo || ""} onChange={(value) => set("roomNo", value)} options={options.roomNo} placeholder={type === "shop" ? "Example: S-01" : type === "room" ? "Example: 101 or A-101" : "Example: 101"} />
          {type === "bed" ? <Field label="Room sharing category (optional)" value={form.roomCategory || ""} onChange={(value) => set("roomCategory", value)} options={options.roomCategory} normalizeOnBlur={normalizeRoomCategory} placeholder="Example: Single sharing or Double sharing" /> : null}
          <Field label="Meter number (optional)" value={form.meterNo || ""} onChange={(value) => set("meterNo", value)} options={[]} placeholder="Example: MTR-101" />
          <Field label="Last meter reading (optional)" value={form.lastMeterReading || ""} onChange={(value) => set("lastMeterReading", value.replace(/[^0-9.]/g, ""))} numeric placeholder="Example: 250" />
          {type === "bed" && unit?.isPlaceholder ? <>
            <Field label="Bed number" required value={form.bedNo || ""} onChange={(value) => set("bedNo", value)} placeholder="Example: B-101" />
            <Field label="Bed category (optional)" value={form.bedCategory || ""} onChange={(value) => set("bedCategory", value)} placeholder="Example: Standard" />
          </> : null}
          {error ? <Text style={s.error}>{error}</Text> : null}
          <Pressable onPress={save} disabled={saving} style={s.save}>{saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>{unit?.isPlaceholder ? "Save details" : "Save changes"}</Text>}</Pressable>
        </ScrollView>
      </View>
    </View>
    </KeyboardAvoidingView>
  </Modal>;
}

const s = StyleSheet.create({
  modalKeyboard: { flex: 1 },
  overlay: { flex: 1, justifyContent: "center", padding: 18, backgroundColor: "rgba(16,31,43,.45)" },
  card: { maxHeight: "90%", borderRadius: 14, backgroundColor: "#fff", overflow: "hidden" },
  header: { minHeight: 68, padding: 18, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#3977EF" },
  headerCopy: { flex: 1 },
  title: { fontSize: 19, fontWeight: "900", color: "#FFFFFF" },
  hint: { marginTop: 5, color: "#EAF1FF", lineHeight: 18 },
  close: { alignSelf: "flex-start", padding: 8, borderWidth: 1, borderColor: "rgba(255,255,255,.55)", borderRadius: 8, backgroundColor: "rgba(255,255,255,.12)" },
  closeText: { color: "#FFFFFF", fontWeight: "900", fontSize: 12 },
  body: { padding: 18, paddingBottom: 22 },
  formScroll: { flexShrink: 1 },
  fieldWrap: { marginTop: 10 },
  label: { marginBottom: 5, fontWeight: "800", color: "#111B2A" },
  required: { color: "#C33737" },
  select: { minHeight: 44, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 7 },
  selectInput: { flex: 1, height: 44, paddingHorizontal: 11, color: "#111B2A" },
  choiceText: { flex: 1, paddingHorizontal: 11, color: "#111B2A" },
  choicePlaceholder: { color: "#667085" },
  choiceInput: { height: 44, marginTop: 7, paddingHorizontal: 11, borderWidth: 1, borderColor: "#C9D9F8", borderRadius: 7, color: "#111B2A" },
  addChoiceText: { color: "#3977EF", fontWeight: "800" },
  selectArrow: { width: 42, height: 44, alignItems: "center", justifyContent: "center" },
  options: { borderWidth: 1, borderColor: "#C9D9F8", borderTopWidth: 0, borderRadius: 7, backgroundColor: "#fff" },
  option: { padding: 10, borderBottomWidth: 1, borderBottomColor: "#EAF1FF" },
  optionText: { color: "#111B2A", fontWeight: "700" },
  addMeter: { height: 42, marginTop: 15, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#3977EF", borderRadius: 7, backgroundColor: "#EFF5FF" },
  addMeterText: { color: "#3977EF", fontWeight: "800" },
  link: { marginTop: 9, color: "#3977EF", textAlign: "right", fontSize: 12, fontWeight: "800" },
  error: { marginTop: 12, color: "#C33737", fontWeight: "700" },
  save: { height: 50, marginTop: 20, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#3977EF", elevation: 2 },
  saveText: { color: "#fff", fontWeight: "900" },
});
