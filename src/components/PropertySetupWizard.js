import { useMemo, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { BedDouble, Building2, Check, ChevronRight, CircleHelp, Tag, X } from "lucide-react-native";
import { savePropertyLocations } from "../api/roomApi";
import { useSystemAccess } from "../context/SystemAccessContext";

const TYPES = [{ value: "bed", label: "Hostel", unit: "beds" }, { value: "room", label: "Residential Room", unit: "rooms" }, { value: "shop", label: "Commercial Shop", unit: "shops" }];
const split = (value) => [...new Set(String(value || "").split(",").map((part) => part.trim()).filter(Boolean))];
const floorNames = (value) => String(value || "").trim() ? String(value).split(",").map((part) => part.trim()) : [];
const singular = (unit) => unit === "beds" ? "Bed" : unit === "shops" ? "Shop" : "Room";
const keyFor = (wing, floor) => `${wing || "No Wing"}::${floor}`;

export default function PropertySetupWizard({ visible, existing = [], units = [], initialType = "bed", onClose, onSaved }) {
  const { unitTypes } = useSystemAccess();
  const types = useMemo(() => TYPES.filter((type) => unitTypes.some((allowed) => allowed.value === type.value)), [unitTypes]);
  const [step, setStep] = useState(1);
  const [propertyType, setPropertyType] = useState(initialType);
  const [propertyName, setPropertyName] = useState("");
  const [addingNewName, setAddingNewName] = useState(true);
  const [propertyPickerOpen, setPropertyPickerOpen] = useState(false);
  const [wingText, setWingText] = useState("");
  const [floorsText, setFloorsText] = useState("");
  const [wingFloors, setWingFloors] = useState({});
  const [counts, setCounts] = useState({});
  const [setupMode, setSetupMode] = useState("bulk");
  const [draftBeforeCopy, setDraftBeforeCopy] = useState(null);
  const [copySource, setCopySource] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const wings = split(wingText);
  const floors = wings.length ? wings.flatMap((wing) => floorNames(wingFloors[wing]).map((floor) => ({ wing, floor, key: keyFor(wing, floor) }))) : floorNames(floorsText).map((floor) => ({ wing: "", floor, key: keyFor("", floor) }));
  const typeInfo = TYPES.find((type) => type.value === propertyType) || TYPES[0];
  const steps = ["Property", "Building", "Wing", "Floor", `${singular(typeInfo.unit)} setup`, `${singular(typeInfo.unit)} count`];
  const copyableLayouts = useMemo(() => {
    const layouts = new Map();
    function ensure(type, name) {
      const label = String(name || "").trim();
      if (!label) return null;
      const key = `${type || "bed"}::${label.toLowerCase()}`;
      if (!layouts.has(key)) layouts.set(key, { propertyType: type || "bed", name: label, wings: [], floors: [], floorUnitCounts: {} });
      return layouts.get(key);
    }
    existing.forEach((item) => {
      const layout = ensure(item.propertyType, item.name);
      if (!layout) return;
      layout.floors = [...new Set([...layout.floors, ...(item.floors || [])])];
      layout.floorUnitCounts = { ...layout.floorUnitCounts, ...(item.floorUnitCounts || {}) };
      (item.wings || []).forEach((wing) => {
        let target = layout.wings.find((entry) => entry.name.toLowerCase() === String(wing.name || "").toLowerCase());
        if (!target) { target = { name: wing.name, floors: [] }; layout.wings.push(target); }
        target.floors = [...new Set([...target.floors, ...(wing.floors || [])])];
      });
    });
    units.forEach((unit) => {
      const layout = ensure(unit.propertyType || "bed", unit.category);
      if (!layout || !unit.floorNo) return;
      const wingName = String(unit.wingName || "").trim();
      if (wingName) {
        let wing = layout.wings.find((entry) => entry.name.toLowerCase() === wingName.toLowerCase());
        if (!wing) { wing = { name: wingName, floors: [] }; layout.wings.push(wing); }
        wing.floors = [...new Set([...wing.floors, unit.floorNo])];
      } else layout.floors = [...new Set([...layout.floors, unit.floorNo])];
    });
    return [...layouts.values()];
  }, [existing, units]);
  const propertyNames = [...new Set([...copyableLayouts.map((item) => item.name), ...existing.map((item) => String(item.name || "").trim())].filter(Boolean))];
  const copyable = copyableLayouts.filter((item) => item.name?.trim().toLowerCase() !== propertyName.trim().toLowerCase() || item.propertyType !== propertyType);

  function reset() { setStep(1); setPropertyType(initialType); setPropertyName(""); setAddingNewName(true); setPropertyPickerOpen(false); setWingText(""); setFloorsText(""); setWingFloors({}); setCounts({}); setSetupMode("bulk"); setDraftBeforeCopy(null); setCopySource(null); setError(""); }
  function close(force = false) { if (saving && !force) return; reset(); onClose?.(); }
  function selectPropertyName(value) {
    setPropertyPickerOpen(false); setCopySource(null); setSetupMode("bulk"); setDraftBeforeCopy(null);
    if (value === "__new__") { setAddingNewName(true); setPropertyName(""); setWingText(""); setFloorsText(""); setWingFloors({}); setCounts({}); return; }
    setAddingNewName(false); setPropertyName(value);
    const matches = copyableLayouts.filter((item) => item.name === value && item.propertyType === propertyType);
    const location = matches[0];
    const locationWings = location?.wings || [];
    setWingText(locationWings.map((wing) => wing.name).join(", "));
    setFloorsText((location?.floors || []).join(", "));
    setWingFloors(Object.fromEntries(locationWings.map((wing) => [wing.name, (wing.floors || []).join(", ")])));
    setCounts({});
  }
  function copyLayout(item) {
    setCopySource(item);
    const sourceWings = item.wings || [];
    setWingText(sourceWings.map((wing) => wing.name).join(", "));
    setFloorsText((item.floors || []).join(", "));
    setWingFloors(Object.fromEntries(sourceWings.map((wing) => [wing.name, (wing.floors || []).join(", ")])));
    setCounts({});
  }
  function toggleCopySetup() {
    if (setupMode === "copy") {
      setSetupMode("bulk");
      setCopySource(null);
      if (draftBeforeCopy) {
        setWingText(draftBeforeCopy.wingText);
        setFloorsText(draftBeforeCopy.floorsText);
        setWingFloors(draftBeforeCopy.wingFloors);
      }
      setDraftBeforeCopy(null);
      return;
    }
    setDraftBeforeCopy({ wingText, floorsText, wingFloors });
    setSetupMode("copy");
    setCopySource(null);
  }
  function resizeFloorLabels(value, count) {
    const labels = floorNames(value).slice(0, count);
    while (labels.length < count) labels.push(labels.length === 0 ? "G" : String(labels.length));
    return labels.join(", ");
  }
  function updateFloorLabel(wing, index, label) {
    const values = floorNames(wing ? wingFloors[wing] : floorsText);
    values[index] = label;
    const next = values.join(", ");
    if (wing) setWingFloors((current) => ({ ...current, [wing]: next }));
    else setFloorsText(next);
  }
  function next() {
    setError("");
    if (step === 1) {
      if (!propertyName.trim()) return setError("Enter a property or building name.");
      if (addingNewName && existing.some((item) => item.propertyType === propertyType && item.name?.trim().toLowerCase() === propertyName.trim().toLowerCase())) return setError("A property with this name already exists.");
    }
    if (step === 2 && setupMode === "copy" && !copySource) return setError("Choose an existing building to copy its layout.");
    if (step === 4) {
      if (!floors.length) return setError("Add at least one floor before continuing.");
      if (floors.length > 100) return setError("Add up to 100 floors.");
      if (floors.some((row) => !row.floor || row.floor.length > 60 || row.floor.includes(",") || row.floor.includes("::"))) return setError("Enter a label of 60 characters or fewer for every floor. Commas and :: are not allowed.");
      if (new Set(floors.map((row) => `${row.wing.toLowerCase()}::${row.floor.toLowerCase()}`)).size !== floors.length) return setError("Floor names must be unique within each wing.");
    }
    if (step < steps.length) setStep((value) => value + 1);
    else save();
  }
  async function save(skipUnitPlanning = false) {
    setError("");
    if (!floors.length) return setError("Add at least one floor.");
    if (!skipUnitPlanning && floors.some((row) => counts[row.key] !== "" && (!Number.isInteger(Number(counts[row.key])) || Number(counts[row.key]) < 0))) return setError("Enter a whole number of units for every floor.");
    const currentLocation = existing.find((item) => item.propertyType === propertyType && item.name?.toLowerCase() === propertyName.trim().toLowerCase());
    const floorUnitCounts = skipUnitPlanning ? (currentLocation?.floorUnitCounts || {}) : Object.fromEntries(floors.filter((row) => counts[row.key] !== "").map((row) => [row.key, Number(counts[row.key]) || 0]));
    const property = { propertyType, name: propertyName.trim(), wings: wings.map((name) => ({ name, floors: split(wingFloors[name]) })), floors: wings.length ? [] : split(floorsText), floorUnitCounts };
    const floorRenames = [];
    if (currentLocation) {
      const oldFloors = currentLocation.wings?.length
        ? currentLocation.wings.flatMap((wing) => (wing.floors || []).map((floor, index) => ({ wing: wing.name, floor, index })))
        : (currentLocation.floors || []).map((floor, index) => ({ wing: "", floor, index }));
      for (const old of oldFloors) {
        const nextWing = wings.find((wing) => wing.toLowerCase() === String(old.wing || "").toLowerCase());
        const nextFloors = wings.length ? nextWing ? split(wingFloors[nextWing]) : [] : old.wing ? [] : split(floorsText);
        const nextFloor = nextFloors[old.index];
        if (!nextFloor) {
          const occupied = units.some((unit) => unit.propertyType === propertyType && String(unit.category || "").toLowerCase() === propertyName.trim().toLowerCase() && String(unit.wingName || "").toLowerCase() === String(old.wing || "").toLowerCase() && String(unit.floorNo || "").toLowerCase() === String(old.floor || "").toLowerCase());
          if (occupied) return setError(`Floor ${old.floor} contains units. Move or update those units before removing that floor.`);
        } else if (String(nextFloor).toLowerCase() !== String(old.floor).toLowerCase()) {
          floorRenames.push({ propertyType, category: propertyName.trim(), oldCategory: propertyName.trim(), wingName: old.wing || "", oldFloor: old.floor, newFloor: nextFloor });
        }
      }
    }
    const nextLocations = [...existing];
    const existingIndex = nextLocations.findIndex((item) => item.propertyType === propertyType && item.name?.trim().toLowerCase() === propertyName.trim().toLowerCase());
    if (existingIndex >= 0) nextLocations[existingIndex] = property;
    else nextLocations.push(property);
    try { setSaving(true); const saved = await savePropertyLocations(nextLocations, floorRenames); await onSaved?.(saved, propertyType); close(true); }
    catch (err) { setError(err.response?.data?.message || "Unable to save this property."); }
    finally { setSaving(false); }
  }

  return <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={s.header}><View style={s.headerIcon}><Building2 size={20} color="#FFFFFF" /></View><View style={s.headerCopy}><Text style={s.title}>Add New Property</Text><Text style={s.subtitle}>Set up the building, wings, floors and planned units</Text></View><Pressable onPress={close} style={s.close}><X size={21} color="#FFFFFF" /></Pressable></View>
      <ScrollView horizontal style={s.progressScroll} contentContainerStyle={s.progress} showsHorizontalScrollIndicator={false}>{steps.map((label, index) => { const value = index + 1; const active = value === step; const done = value < step; return <Pressable key={label} onPress={() => done && setStep(value)} style={s.progressStep}><View style={[s.stepCircle, active && s.stepActive, done && s.stepDone]}>{done ? <Check size={13} color="#FFF" /> : <Text style={[s.stepNumber, active && s.stepNumberActive]}>{value}</Text>}</View><Text style={[s.stepLabel, active && s.stepLabelActive]}>{label}</Text></Pressable>; })}</ScrollView>
      <ScrollView style={s.body} contentContainerStyle={s.bodyContent} keyboardShouldPersistTaps="handled">
        {step === 1 ? <View style={s.card}>
          <View style={s.cardHeading}><CircleHelp size={17} color="#3977EF" /><Text style={s.cardTitle}>Property Details</Text></View>
          <Text style={s.label}>Property Name *</Text>
          <Pressable onPress={() => setPropertyPickerOpen((open) => !open)} style={s.selector}><Text style={s.selectorText}>{addingNewName ? "+ Add a new property / building" : propertyName}</Text><Text style={s.selectorChevron}>⌄</Text></Pressable>
          {propertyPickerOpen ? <View style={s.selectorMenu}>{propertyNames.map((name) => <Pressable key={name} onPress={() => selectPropertyName(name)} style={s.selectorOption}><Text style={s.selectorOptionText}>{name}</Text></Pressable>)}<Pressable onPress={() => selectPropertyName("__new__")} style={s.selectorOption}><Text style={s.selectorOptionText}>+ Add a new property / building</Text></Pressable></View> : null}
          {addingNewName ? <TextInput value={propertyName} onChangeText={setPropertyName} placeholder="Enter property / building name" style={[s.input, s.newPropertyInput]} maxLength={100} /> : null}
          <Text style={s.label}>Property Type <Text style={s.required}>*</Text></Text>
          <View style={s.types}>{types.map((item) => {
            const Icon = item.value === "bed" ? BedDouble : item.value === "room" ? Building2 : Tag;
            const selected = propertyType === item.value;
            const iconColor = item.value === "bed" ? "#6939EE" : item.value === "room" ? "#3977EF" : "#159B79";
            const label = item.value === "bed" ? "Hostel" : item.value === "room" ? "Residential Room" : "Commercial Shop";
            return <Pressable key={item.value} onPress={() => { setPropertyType(item.value); setCopySource(null); setCounts({}); if (!addingNewName) { setWingText(""); setFloorsText(""); setWingFloors({}); } }} style={[s.typeCard, selected && s.typeSelected]}>
              <View style={[s.typeIcon, item.value === "bed" ? s.typeIconHostel : item.value === "room" ? s.typeIconResidential : s.typeIconCommercial]}><Icon size={19} color={iconColor} /></View>
              <Text style={s.typeText}>{label}</Text>
            </Pressable>;
          })}</View>
          <View style={s.info}>
            <View style={s.infoImageBox}><Image source={require("../../assets/images/property-buildings1.png")} style={s.propertyArt} resizeMode="contain" /></View>
            <Text style={s.infoTitle}>You will add next</Text>
            {["Building name", "Wings, if needed", "Floors for each wing", "Planned units on every floor", "Set unit details afterward"].map((item) => <View key={item} style={s.infoRow}><Check size={14} color="#22B573" /><Text style={s.infoText}>{item}</Text></View>)}
          </View>
        </View> : null}
        {step === 2 ? <View style={s.card}><Text style={s.cardTitle}>②  Building Setup</Text><Text style={s.help}>This property name is used as the building name in Units.</Text><View style={s.building}><Building2 size={19} color="#3977EF" /><Text style={s.buildingText}>{propertyName || "Enter a property name first"}</Text></View><Text style={s.label}>Setup option</Text><Pressable onPress={toggleCopySetup} disabled={!copyable.length && setupMode !== "copy"} style={[s.copyCard, setupMode === "copy" && s.copySelected, !copyable.length && s.disabled]}><Building2 size={19} color="#3977EF" /><View style={s.copyBody}><Text style={s.copyName}>Copy from Existing Building</Text><Text style={s.copyMeta}>{copyable.length ? "Reuse a saved wing and floor layout" : "No other saved buildings to copy yet"}</Text></View><Text style={s.radio}>{setupMode === "copy" ? "●" : "○"}</Text></Pressable>{setupMode === "copy" ? <View style={s.sourceList}>{copyable.map((item, index) => <Pressable key={`${item.propertyType}-${item.name}-${index}`} onPress={() => copyLayout(item)} style={[s.copyCard, copySource === item && s.copySelected]}><View><Text style={s.copyName}>{item.name}</Text><Text style={s.copyMeta}>{TYPES.find((t) => t.value === item.propertyType)?.label || item.propertyType}</Text></View>{copySource === item ? <Check size={19} color="#3977EF" /> : <ChevronRight size={18} color="#74849C" />}</Pressable>)}</View> : null}</View> : null}
        {step === 3 ? <View style={s.card}><Text style={s.cardTitle}>③  Add Wings</Text><Text style={s.help}>Add wing names separated by commas. Leave this blank for a building without wings.</Text><Text style={s.label}>Wing Names (optional)</Text><TextInput value={wingText} onChangeText={setWingText} placeholder="e.g. A, B, C" style={s.input} />{wings.length ? <View style={s.chips}>{wings.map((wing) => <Text key={wing} style={s.chip}>Wing {wing}</Text>)}</View> : null}</View> : null}
        {step === 4 ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>④  Add Floors</Text>
            <Text style={s.help}>Enter the floor count, then edit each label. For a building without a ground floor, use 1, 2, 3…</Text>
            {(wings.length ? wings : ['']).map((wing) => {
              const value = wing ? wingFloors[wing] || '' : floorsText;
              const labels = floorNames(value);
              return (
                <View key={wing || 'no-wing'} style={s.floorCard}>
                  <Text style={s.floorCardTitle}>{wing ? `Wing ${wing} floors` : 'Number of floors'}</Text>
                  <TextInput value={String(labels.length)} selectTextOnFocus keyboardType="number-pad" style={s.input} onChangeText={(text) => {
                    const count = Math.min(100, Math.max(0, Math.floor(Number(text) || 0)));
                    const next = resizeFloorLabels(value, count);
                    if (wing) setWingFloors((current) => ({ ...current, [wing]: next }));
                    else setFloorsText(next);
                  }} />
                  <View style={s.floorLabelGrid}>
                    {labels.map((label, index) => (
                      <View key={`${wing}-${index}`} style={s.floorLabelField}>
                        <Text style={s.floorFieldLabel}>Floor {index + 1}</Text>
                        <TextInput value={label} onChangeText={(next) => updateFloorLabel(wing, index, next)} placeholder="e.g. G or 1" maxLength={60} style={s.input} />
                      </View>
                    ))}
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}
        {step === 5 ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>⑤  Plan {typeInfo.unit[0].toUpperCase() + typeInfo.unit.slice(1)}</Text>
            <Text style={s.help}>Set the number of {typeInfo.unit} planned for each floor. The app creates those rows for you.</Text>
            {floors.length ? <>
              <Text style={s.countHeading}>Units planned on each floor</Text>
              <Text style={s.countHint}>Enter how many {typeInfo.unit} belong on each floor.</Text>
              {floors.map((row) => (
                <View key={row.key} style={s.countRow}>
                  <View style={s.countCopy}><Text style={s.countFloor}>{row.wing ? `Wing ${row.wing} · ` : ''}{row.floor}</Text><Text style={s.countHint}>{typeInfo.unit} planned</Text></View>
                  <TextInput value={String(counts[row.key] ?? '')} onChangeText={(value) => setCounts((current) => ({ ...current, [row.key]: value === '' ? '' : String(Math.max(0, Math.floor(Number(value) || 0))) }))} keyboardType="number-pad" style={s.countInput} placeholder="0" />
                </View>
              ))}
              <Text style={s.capacity}>Planned total: {floors.reduce((sum, row) => sum + (Number(counts[row.key]) || 0), 0)} {typeInfo.unit}</Text>
            </> : <Text style={s.emptyNote}>Add at least one floor in the previous step to set planned unit capacity.</Text>}
            <View style={s.skipNote}><Text style={s.skipTitle}>Not ready to add units?</Text><Text style={s.help}>Save the building, wings and floors now. You can plan units later from Edit Property.</Text><Pressable onPress={() => save(true)} disabled={saving} style={s.skipButton}><Text style={s.skipText}>{saving ? 'Saving…' : 'Skip unit planning and save'}</Text></Pressable></View>
          </View>
        ) : null}
        {step === 6 ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>⑥  Review Setup</Text>
            <Text style={s.help}>Review the building structure before saving.</Text>
            {[
              { label: 'Property type', value: typeInfo.label },
              { label: 'Building', value: propertyName || '—' },
              { label: 'Wings', value: wings.length ? wings.join(', ') : 'No wings' },
              { label: 'Floors', value: floors.map((row) => `${row.wing ? `Wing ${row.wing} · ` : ''}${row.floor}`).join(', ') || '—' },
              { label: `Planned ${typeInfo.unit}`, value: String(floors.reduce((sum, row) => sum + (Number(counts[row.key]) || 0), 0)) },
            ].map((item) => <View key={item.label} style={s.reviewRow}><Text style={s.reviewLabel}>{item.label}</Text><Text style={s.reviewValue}>{item.value}</Text></View>)}
            <View style={s.info}><Text style={s.infoText}>Planned unit rows will be created on save. Tenant rent is assigned when you add a tenant.</Text></View>
          </View>
        ) : null}
        {error ? <Text style={s.error}>{error}</Text> : null}
      </ScrollView>
      <View style={s.footer}><Pressable onPress={() => step === 1 ? close() : setStep((value) => value - 1)} style={s.back}><Text style={s.backText}>{step === 1 ? "Cancel" : "← Back"}</Text></Pressable>{step < steps.length ? <Pressable onPress={next} style={s.next}><Text style={s.nextText}>Next: {steps[step]}  →</Text></Pressable> : <Pressable disabled={saving} onPress={save} style={s.next}>{saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.nextText}>Save Property</Text>}</Pressable>}</View>
    </KeyboardAvoidingView>
  </Modal>;
}

const s = StyleSheet.create({
  screen:{flex:1,backgroundColor:"#F5F7FC"},header:{minHeight:82,paddingHorizontal:15,paddingVertical:12,flexDirection:"row",alignItems:"center",gap:10,backgroundColor:"#3977EF"},headerIcon:{width:42,height:42,alignItems:"center",justifyContent:"center",borderRadius:21,borderWidth:1,borderColor:"rgba(255,255,255,.45)"},headerCopy:{flex:1},title:{color:"#FFF",fontSize:19,fontWeight:"900"},subtitle:{marginTop:2,color:"#EAF1FF",fontSize:10,lineHeight:14,fontWeight:"700"},close:{width:38,height:38,alignItems:"center",justifyContent:"center",borderRadius:12,borderWidth:1,borderColor:"rgba(255,255,255,.45)"},
  progressScroll:{maxHeight:73,flexGrow:0,backgroundColor:"#FFF",borderBottomWidth:1,borderBottomColor:"#DEE6F2"},progress:{minWidth:"100%",paddingHorizontal:8,paddingVertical:9,alignItems:"center",justifyContent:"space-around"},progressStep:{width:57,alignItems:"center",gap:4},stepCircle:{width:30,height:30,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:"#B8C4D9",borderRadius:15,backgroundColor:"#FFF"},stepActive:{borderColor:"#6939EE",backgroundColor:"#6939EE"},stepDone:{borderColor:"#6939EE",backgroundColor:"#6939EE"},stepNumber:{color:"#62718A",fontSize:12,fontWeight:"800"},stepNumberActive:{color:"#FFF"},stepLabel:{color:"#64748B",fontSize:8,fontWeight:"700"},stepLabelActive:{color:"#4524B9",fontWeight:"900"},body:{flex:1},bodyContent:{padding:14,paddingBottom:24},card:{padding:15,borderWidth:1,borderColor:"#DDE5F2",borderRadius:16,backgroundColor:"#FFF",elevation:2},cardHeading:{marginBottom:12,flexDirection:"row",alignItems:"center",gap:8},cardTitle:{marginBottom:0,color:"#172C59",fontSize:17,fontWeight:"900"},required:{color:"#F0445E",fontWeight:"900"},label:{marginTop:13,marginBottom:7,color:"#1C2C4E",fontSize:13,fontWeight:"800"},input:{minHeight:47,paddingHorizontal:12,borderWidth:1,borderColor:"#D6DFEF",borderRadius:10,color:"#172C59",backgroundColor:"#FFF",fontSize:14},newPropertyInput:{marginTop:8},types:{flexDirection:"row",flexWrap:"nowrap",justifyContent:"space-between",gap:8},typeCard:{width:90,minWidth:90,maxWidth:90,height:95,flexShrink:0,padding:7,alignItems:"center",justifyContent:"center",gap:6,borderWidth:1,borderColor:"#D6DFEF",borderRadius:14,backgroundColor:"#FFF"},typeIcon:{width:36,height:36,alignItems:"center",justifyContent:"center",borderRadius:11},typeIconHostel:{backgroundColor:"#EEE8FF"},typeIconResidential:{backgroundColor:"#E6F0FF"},typeIconCommercial:{backgroundColor:"#DDF5EF"},typeSelected:{borderWidth:2,borderColor:"#6939EE",backgroundColor:"#FBF9FF",elevation:4,shadowColor:"#6939EE",shadowOpacity:0.18,shadowRadius:7,shadowOffset:{width:0,height:3}},typeText:{color:"#26365A",fontSize:10,fontWeight:"800",lineHeight:14,textAlign:"center"},info:{marginTop:14,padding:14,borderWidth:1,borderColor:"#E1E7FC",borderRadius:14,backgroundColor:"#F6F8FF"},infoImageBox:{height:112,marginBottom:10,padding:8,alignItems:"center",justifyContent:"center",borderRadius:12,backgroundColor:"#FFF"},infoTitle:{marginBottom:4,color:"#1E3260",fontSize:14,fontWeight:"900"},infoRow:{minHeight:24,flexDirection:"row",alignItems:"center",gap:8},infoText:{color:"#344667",fontSize:11,lineHeight:17},building:{minHeight:50,padding:12,flexDirection:"row",alignItems:"center",gap:10,borderRadius:10,backgroundColor:"#EFF5FF"},buildingText:{color:"#1B315F",fontSize:14,fontWeight:"900"},help:{marginTop:7,marginBottom:10,color:"#66758D",fontSize:11,lineHeight:16},copyCard:{minHeight:58,marginTop:7,padding:11,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderWidth:1,borderColor:"#DCE4F0",borderRadius:10},copySelected:{borderColor:"#3977EF",backgroundColor:"#F2F7FF"},copyName:{color:"#1A2D58",fontSize:13,fontWeight:"900"},copyMeta:{marginTop:3,color:"#697892",fontSize:10},example:{marginTop:5,marginBottom:8,color:"#76859D",fontSize:10},countRow:{minHeight:65,marginTop:8,padding:10,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderWidth:1,borderColor:"#DEE6F2",borderRadius:10,backgroundColor:"#FBFCFF"},countCopy:{flex:1},countFloor:{color:"#1A2D58",fontSize:13,fontWeight:"900"},countHint:{marginTop:3,color:"#75839A",fontSize:10},countInput:{width:66,height:42,borderWidth:1,borderColor:"#D6DFEF",borderRadius:9,color:"#172C59",backgroundColor:"#FFF",textAlign:"center",fontSize:15,fontWeight:"900"},error:{marginTop:10,padding:11,overflow:"hidden",borderRadius:9,color:"#B42318",backgroundColor:"#FEE4E2",fontSize:12,fontWeight:"700"},footer:{minHeight:70,paddingHorizontal:16,paddingVertical:11,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,borderTopWidth:1,borderTopColor:"#DDE5F2",backgroundColor:"#FFF"},back:{minHeight:43,paddingHorizontal:14,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:"#8794A9",borderRadius:10},backText:{color:"#34445F",fontSize:12,fontWeight:"800"},next:{minWidth:135,minHeight:44,paddingHorizontal:15,alignItems:"center",justifyContent:"center",borderRadius:11,backgroundColor:"#3977EF",elevation:3},nextText:{color:"#FFF",fontSize:12,fontWeight:"900"},
  selector:{minHeight:47,paddingHorizontal:12,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderWidth:1,borderColor:"#D6DFEF",borderRadius:10,backgroundColor:"#FFF"},selectorText:{flex:1,color:"#263957",fontSize:13},selectorChevron:{color:"#40577A",fontSize:19},selectorMenu:{marginTop:4,overflow:"hidden",borderWidth:1,borderColor:"#D6DFEF",borderRadius:10,backgroundColor:"#FFF"},selectorOption:{minHeight:42,paddingHorizontal:12,justifyContent:"center",borderBottomWidth:1,borderBottomColor:"#EDF0F6"},selectorOptionText:{color:"#263957",fontSize:12,fontWeight:"700"},disabled:{opacity:0.55},copyBody:{flex:1,marginHorizontal:9},radio:{color:"#6939EE",fontSize:18,fontWeight:"900"},sourceList:{marginTop:8},chips:{marginTop:12,flexDirection:"row",flexWrap:"wrap",gap:7},chip:{paddingHorizontal:11,paddingVertical:7,overflow:"hidden",borderWidth:1,borderColor:"#CBD9FB",borderRadius:16,color:"#2C4D89",backgroundColor:"#F1F6FF",fontSize:11,fontWeight:"800"},floorCard:{marginTop:10,padding:12,borderWidth:1,borderColor:"#DCE3F5",borderRadius:13,backgroundColor:"#FBFCFF"},floorCardTitle:{marginBottom:8,color:"#1C2B53",fontSize:13,fontWeight:"900"},floorLabelGrid:{marginTop:8,gap:8},floorLabelField:{gap:4},floorFieldLabel:{color:"#596A88",fontSize:10,fontWeight:"800"},countHeading:{marginTop:10,color:"#273B59",fontSize:13,fontWeight:"900"},capacity:{marginTop:12,padding:10,borderRadius:9,color:"#25467E",backgroundColor:"#EFF5FF",fontSize:12,fontWeight:"900"},emptyNote:{padding:12,color:"#66758D",fontSize:11,textAlign:"center"},skipNote:{marginTop:18,padding:12,borderWidth:1,borderColor:"#DDE5F2",borderRadius:11,backgroundColor:"#F7F9FD"},skipTitle:{color:"#1C2B53",fontSize:12,fontWeight:"900"},skipButton:{minHeight:40,marginTop:7,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:"#3977EF",borderRadius:9,backgroundColor:"#FFF"},skipText:{color:"#285CB2",fontSize:11,fontWeight:"900"},reviewRow:{minHeight:48,paddingVertical:8,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:12,borderBottomWidth:1,borderBottomColor:"#E8EDF4"},reviewLabel:{color:"#718098",fontSize:11},reviewValue:{flex:1,color:"#1C2F59",fontSize:12,fontWeight:"900",textAlign:"right"},
  propertyArt: { width: "100%", height: "100%" },
  selector: { minHeight: 47, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#D6DFEF", borderRadius: 10, backgroundColor: "#FFFFFF" },
  selectorText: { flex: 1, color: "#263957", fontSize: 13 }, selectorChevron: { color: "#40577A", fontSize: 19 }, selectorMenu: { marginTop: 4, overflow: "hidden", borderWidth: 1, borderColor: "#D6DFEF", borderRadius: 10, backgroundColor: "#FFFFFF" }, selectorOption: { minHeight: 42, paddingHorizontal: 12, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: "#EDF0F6" }, selectorOptionText: { color: "#263957", fontSize: 12, fontWeight: "700" },
  disabled: { opacity: 0.55 }, copyBody: { flex: 1, marginHorizontal: 9 }, radio: { color: "#6939EE", fontSize: 18, fontWeight: "900" }, sourceList: { marginTop: 8 }, chips: { marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 7 }, chip: { paddingHorizontal: 11, paddingVertical: 7, overflow: "hidden", borderWidth: 1, borderColor: "#CBD9FB", borderRadius: 16, color: "#2C4D89", backgroundColor: "#F1F6FF", fontSize: 11, fontWeight: "800" },
  floorCard: { marginTop: 10, padding: 12, borderWidth: 1, borderColor: "#DCE3F5", borderRadius: 13, backgroundColor: "#FBFCFF" }, floorCardTitle: { marginBottom: 8, color: "#1C2B53", fontSize: 13, fontWeight: "900" }, floorLabelGrid: { marginTop: 8, gap: 8 }, floorLabelField: { gap: 4 }, floorFieldLabel: { color: "#596A88", fontSize: 10, fontWeight: "800" }, countHeading: { marginTop: 10, color: "#273B59", fontSize: 13, fontWeight: "900" },
  capacity: { marginTop: 12, padding: 10, borderRadius: 9, color: "#25467E", backgroundColor: "#EFF5FF", fontSize: 12, fontWeight: "900" }, emptyNote: { padding: 12, color: "#66758D", fontSize: 11, textAlign: "center" }, skipNote: { marginTop: 18, padding: 12, borderWidth: 1, borderColor: "#DDE5F2", borderRadius: 11, backgroundColor: "#F7F9FD" }, skipTitle: { color: "#1C2B53", fontSize: 12, fontWeight: "900" }, skipButton: { minHeight: 40, marginTop: 7, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#3977EF", borderRadius: 9, backgroundColor: "#FFFFFF" }, skipText: { color: "#285CB2", fontSize: 11, fontWeight: "900" },
  reviewRow: { minHeight: 48, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottomWidth: 1, borderBottomColor: "#E8EDF4" }, reviewLabel: { color: "#718098", fontSize: 11 }, reviewValue: { flex: 1, color: "#1C2F59", fontSize: 12, fontWeight: "900", textAlign: "right" },
});

