import { useCallback, useEffect, useMemo, useState } from "react";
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
import { useLocalSearchParams, useRouter } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { Building2, ChevronDown, House, Layers3, Plus, X } from "lucide-react-native";

import { createRoom, getPropertyLocations, getRooms, savePropertyLocations } from "../../src/api/roomApi";
import { useSystemAccess } from "../../src/context/SystemAccessContext";
import { systemColors as colors } from "../../src/theme/systemTheme";

const UNIT_TYPES = [
  { label: "Hostel", value: "bed" },
  { label: "Residential Room", value: "room" },
  { label: "Commercial Shop", value: "shop" },
];
const FLAT_TYPE_OPTIONS = ["1RK", "1BHK", "2BHK", "3BHK"];

function normalizeIdentifier(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toUpperCase();
}

function normalizeKey(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function cleanFloorName(value) {
  return String(value || "").replace(/^\s*\$+\s*/, "").trim();
}

function uniqueValues(items, selector) {
  const seen = new Set();
  return items.reduce((list, item) => {
    const value = String(selector(item) || "").trim();
    const key = normalizeKey(value);
    if (!value || seen.has(key)) return list;
    seen.add(key);
    return [...list, value];
  }, []);
}

function uniqueStrings(values) {
  const seen = new Set();
  return values.reduce((result, value) => {
    const text = String(value || "").trim();
    const key = normalizeKey(text);
    if (!text || seen.has(key)) return result;
    seen.add(key);
    return [...result, text];
  }, []);
}

function SelectField({ value, options, placeholder, addLabel, onSelect, onAdd, label, Icon }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.selectWrap}>
    <Pressable onPress={() => setOpen((current) => !current)} style={[styles.selectField, label && styles.selectFieldLabeled, open && styles.selectFieldOpen]}>
      {Icon ? <View style={styles.selectIcon}><Icon size={17} color="#FFFFFF" /></View> : null}
      <View style={styles.selectCopy}>
        {label ? <Text style={styles.selectLabel}>{label}</Text> : null}
        <Text style={[styles.selectValue, !value && styles.selectPlaceholder]} numberOfLines={1}>{value || placeholder}</Text>
      </View>
      <ChevronDown size={18} color="#24364D" />
    </Pressable>
    {open ? <View style={styles.selectMenu}>
      {placeholder ? <Pressable onPress={() => { onSelect(""); setOpen(false); }} style={styles.selectOption}><Text style={styles.selectOptionText}>{placeholder}</Text></Pressable> : null}
      {options.map((option) => <Pressable key={option} onPress={() => { onSelect(option); setOpen(false); }} style={[styles.selectOption, normalizeKey(option) === normalizeKey(value) && styles.selectOptionActive]}><Text style={[styles.selectOptionText, normalizeKey(option) === normalizeKey(value) && styles.selectOptionTextActive]}>{option}</Text></Pressable>)}
      {addLabel ? <Pressable onPress={() => { setOpen(false); onAdd?.(); }} style={styles.selectOption}><Text style={styles.selectOptionText}>{addLabel}</Text></Pressable> : null}
    </View> : null}
  </View>;
}

function unitTypeOf(unit) {
  const type = String(unit?.propertyType || "bed").toLowerCase();
  return type === "room" || type === "shop" ? type : "bed";
}

export default function UnitFormScreen({ embedded = false, initialType: embeddedType = "", initialLocation = {}, onClose, onSaved } = {}) {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { unitTypes, firstUnitType, isUnitTypeAllowed } = useSystemAccess();
  const visibleUnitTypes = useMemo(
    () => UNIT_TYPES.filter((item) => unitTypes.some((allowed) => allowed.value === item.value)),
    [unitTypes]
  );
  const requestedType = embedded ? embeddedType : Array.isArray(params.type) ? params.type[0] : params.type;
  const initialType = isUnitTypeAllowed(requestedType) ? requestedType : firstUnitType;

  const [propertyType, setPropertyType] = useState(initialType);
  const [category, setCategory] = useState(() => String(initialLocation.category || params.category || ""));
  const [floorNo, setFloorNo] = useState(() => cleanFloorName(initialLocation.floorNo || params.floorNo || ""));
  const [roomNo, setRoomNo] = useState("");
  const [hasWing, setHasWing] = useState(() => Boolean(String(initialLocation.wingName || params.wingName || "").trim()));
  const [wingName, setWingName] = useState(() => String(initialLocation.wingName || params.wingName || ""));
  const [flatType, setFlatType] = useState("");
  const [roomCategory, setRoomCategory] = useState("");
  const [bedCount, setBedCount] = useState("1");
  const [bedNumbers, setBedNumbers] = useState([""]);
  const [bedCategoryValues, setBedCategoryValues] = useState([""]);
  const [unitCount, setUnitCount] = useState("1");
  const [unitNumbers, setUnitNumbers] = useState([""]);
  const [units, setUnits] = useState([]);
  const [propertyLocations, setPropertyLocations] = useState([]);
  const [addingNewProperty, setAddingNewProperty] = useState(false);
  const [addingNewWing, setAddingNewWing] = useState(false);
  const [addingNewFloor, setAddingNewFloor] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const loadUnits = useCallback(async () => {
    try {
      const [data, locations] = await Promise.all([getRooms(), getPropertyLocations().catch(() => [])]);
      setUnits(Array.isArray(data) ? data : []);
      setPropertyLocations(Array.isArray(locations) ? locations : []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load existing units.");
    } finally {}
  }, []);

  useFocusEffect(useCallback(() => { loadUnits(); }, [loadUnits]));

  useEffect(() => {
    if (!isUnitTypeAllowed(propertyType)) setPropertyType(firstUnitType);
  }, [firstUnitType, isUnitTypeAllowed, propertyType]);

  const labels = useMemo(() => {
    if (propertyType === "bed") {
      return {
        title: "Add hostel beds",
        category: "Hostel or building",
        number: "Room number",
        numberPlaceholder: " 101",
        price: "Monthly price per bed",
      };
    }
    if (propertyType === "room") {
      return {
        title: "Add rental room",
        category: "Property or building",
        number: "Room or unit number",
        numberPlaceholder: " A-101",
        price: "Monthly room rent",
      };
    }
    return {
      title: "Add shop",
      category: "Market or building",
      number: "Shop number",
      numberPlaceholder: " S-12",
      price: "Monthly shop rent",
    };
  }, [propertyType]);

  const unitsOfType = useMemo(
    () => units.filter((unit) => unitTypeOf(unit) === propertyType),
    [propertyType, units]
  );

  const locationSourceUnits = useMemo(() => units, [units]);
  const selectedLocation = useMemo(() => propertyLocations.find((item) => item.propertyType === propertyType && normalizeKey(item.name) === normalizeKey(category)), [propertyLocations, propertyType, category]);
  const categoryOptions = useMemo(() => uniqueStrings([...units.map((unit) => unit.category), ...propertyLocations.filter((item) => item.propertyType === propertyType).map((item) => item.name)]), [units, propertyLocations, propertyType]);
  const wingOptions = useMemo(() => uniqueStrings([
    ...(selectedLocation?.wings || []).map((wing) => wing.name),
    ...locationSourceUnits.filter((unit) => normalizeKey(unit.category) === normalizeKey(category)).map((unit) => unit.wingName),
  ]), [selectedLocation, locationSourceUnits, category]);

  const floorOptions = useMemo(() => {
    const categoryKey = normalizeKey(category);
    const selectedWing = (selectedLocation?.wings || []).find((wing) => normalizeKey(wing.name) === normalizeKey(wingName));
    const structureFloors = hasWing ? (selectedWing?.floors || []) : (selectedLocation?.floors || []);
    const unitFloors = locationSourceUnits.filter((unit) => (!categoryKey || normalizeKey(unit.category) === categoryKey) && (hasWing ? normalizeKey(unit.wingName) === normalizeKey(wingName) : !String(unit.wingName || "").trim())).map((unit) => unit.floorNo);
    return uniqueStrings([...structureFloors, ...unitFloors].map(cleanFloorName));
  }, [category, locationSourceUnits, selectedLocation, hasWing, wingName]);

  const flatTypeOptions = useMemo(() => {
    const categoryKey = normalizeKey(category);
    const floorKey = normalizeKey(floorNo);
    return uniqueStrings([
      ...FLAT_TYPE_OPTIONS,
      ...uniqueValues(
      locationSourceUnits.filter((unit) => {
        if (categoryKey && normalizeKey(unit.category) !== categoryKey) return false;
        if (floorKey && normalizeKey(unit.floorNo) !== floorKey) return false;
        return Boolean(unit.flatType);
      }),
      (unit) => unit.flatType
      ),
    ]);
  }, [category, floorNo, locationSourceUnits]);

  const selectedLocationUnits = useMemo(() => {
    const categoryKey = normalizeKey(category);
    const floorKey = normalizeKey(floorNo);
    const wingKey = normalizeKey(wingName);
    if (!categoryKey || !floorKey) return [];
    return unitsOfType
      .filter((unit) => {
        if (normalizeKey(unit.category) !== categoryKey) return false;
        if (normalizeKey(unit.floorNo) !== floorKey) return false;
        if (hasWing && wingKey && normalizeKey(unit.wingName) !== wingKey) return false;
        return true;
      })
      .sort((a, b) => String(a.roomNo || "").localeCompare(String(b.roomNo || ""), undefined, { numeric: true }));
  }, [category, floorNo, hasWing, unitsOfType, wingName]);

  async function saveStructure(nextLocation) {
    const next = [...propertyLocations];
    const index = next.findIndex((item) => item.propertyType === propertyType && normalizeKey(item.name) === normalizeKey(category));
    if (index >= 0) next[index] = nextLocation; else next.push(nextLocation);
    const saved = await savePropertyLocations(next);
    setPropertyLocations(saved);
  }

  async function addWingDraft() {
    const name = wingName.trim();
    if (!category.trim() || !name) { setError("Enter a building and wing name first."); return; }
    const base = selectedLocation || { propertyType, name: category.trim(), wings: [], floors: [], floorUnitCounts: {} };
    if ((base.wings || []).some((wing) => normalizeKey(wing.name) === normalizeKey(name))) { setError("This wing already exists."); return; }
    try {
      await saveStructure({ ...base, wings: [...(base.wings || []), { name, floors: [] }] });
      setHasWing(true); setWingName(name); setFloorNo(""); setAddingNewWing(false); setAddingNewProperty(false); setError("");
    } catch (err) { setError(err.response?.data?.message || "Unable to save wing."); }
  }

  async function addFloorDraft() {
    const name = floorNo.trim();
    if (!category.trim() || !name || (hasWing && !wingName.trim())) { setError("Select a building and wing, then enter a floor name."); return; }
    const base = selectedLocation || { propertyType, name: category.trim(), wings: [], floors: [], floorUnitCounts: {} };
    try {
      if (hasWing) {
        const wings = [...(base.wings || [])];
        const index = wings.findIndex((wing) => normalizeKey(wing.name) === normalizeKey(wingName));
        if (index < 0) return setError("Save the wing before adding its floor.");
        if ((wings[index].floors || []).some((floor) => normalizeKey(floor) === normalizeKey(name))) return setError("This floor already exists in the selected wing.");
        wings[index] = { ...wings[index], floors: [...(wings[index].floors || []), name] };
        await saveStructure({ ...base, wings });
      } else {
        if ((base.floors || []).some((floor) => normalizeKey(floor) === normalizeKey(name))) return setError("This floor already exists.");
        await saveStructure({ ...base, floors: [...(base.floors || []), name] });
      }
      setAddingNewFloor(false); setAddingNewProperty(false); setError("");
    } catch (err) { setError(err.response?.data?.message || "Unable to save floor."); }
  }

  function selectType(value) {
    setPropertyType(value);
    setError("");
    setCategory("");
    setFloorNo("");
    setRoomNo("");
    setRoomCategory("");
    setBedCount("1");
    setBedNumbers([""]);
    setBedCategoryValues([""]);
    setUnitCount("1"); setUnitNumbers([""]);
    setAddingNewProperty(false); setAddingNewWing(false); setAddingNewFloor(false); setHasWing(false); setWingName("");
    if (value !== "room") setFlatType("");
  }

  function selectCategory(value) {
    const location = propertyLocations.find((item) => item.propertyType === propertyType && normalizeKey(item.name) === normalizeKey(value));
    const wings = uniqueStrings([...(location?.wings || []).map((wing) => wing.name), ...units.filter((unit) => unitTypeOf(unit) === propertyType && normalizeKey(unit.category) === normalizeKey(value)).map((unit) => unit.wingName)]);
    setCategory(value);
    setFloorNo("");
    setRoomNo("");
    setHasWing(wings.length > 0);
    setWingName(wings[0] || "");
    setFlatType("");
    setRoomCategory("");
    setAddingNewProperty(false); setAddingNewWing(false); setAddingNewFloor(false);
    setError("");
  }

  async function saveUnit() {
    const numberOfBeds = Number(bedCount);
    const numberOfUnits = Number(unitCount);
    const finalUnitNumbers = unitNumbers.slice(0, numberOfUnits).map((value) => String(value || "").trim());

    if (!category.trim() || !floorNo.trim() || (hasWing && !wingName.trim())) {
      setError(`${labels.category}, floor and selected wing are required.`);
      return;
    }
    if (propertyType === "bed" && (!Number.isInteger(numberOfBeds) || numberOfBeds < 1)) {
      setError("Enter a valid number of beds.");
      return;
    }
    if (propertyType === "bed" && !roomNo.trim()) {
      setError("Room number is required.");
      return;
    }
    if (propertyType !== "bed" && (!Number.isInteger(numberOfUnits) || numberOfUnits < 1 || finalUnitNumbers.length !== numberOfUnits || finalUnitNumbers.some((value) => !value))) {
      setError(`Enter a number for each ${propertyType === "shop" ? "shop" : "room"}.`);
      return;
    }
    if (propertyType !== "bed" && new Set(finalUnitNumbers.map(normalizeIdentifier)).size !== finalUnitNumbers.length) {
      setError("Each unit number must be unique.");
      return;
    }
    const finalBedNumbers = bedNumbers.slice(0, numberOfBeds).map((value) => String(value || "").trim());
    const finalBedCategories = bedCategoryValues.slice(0, numberOfBeds).map((value) => String(value || "").trim());
    if (propertyType === "bed" && (finalBedNumbers.length !== numberOfBeds || finalBedNumbers.some((value) => !value))) {
      setError("Enter a bed number for each bed.");
      return;
    }
    if (propertyType === "bed" && new Set(finalBedNumbers.map(normalizeKey)).size !== finalBedNumbers.length) {
      setError("Each bed number must be unique.");
      return;
    }
    if (propertyType === "room" && !flatType.trim()) {
      setError("Enter the flat type.");
      return;
    }
    if (hasWing && !wingName.trim()) {
      setError("Enter the wing or block name.");
      return;
    }

    const categoryKey = normalizeKey(category);
    const floorKey = normalizeKey(floorNo);
    const wingKey = hasWing ? normalizeKey(wingName) : "";
    const requestedNumbers = propertyType === "bed" ? [roomNo.trim()] : finalUnitNumbers;
    const duplicateNumber = requestedNumbers.find((number) => unitsOfType.some((unit) =>
      normalizeKey(unit.category) === categoryKey && normalizeKey(unit.floorNo) === floorKey &&
      normalizeIdentifier(unit.roomNo) === normalizeIdentifier(number) && normalizeKey(unit.wingName) === wingKey && !unit.isPlaceholder
    ));
    if (duplicateNumber) {
      setError(`${propertyType === "bed" ? labels.number : propertyType === "shop" ? "Shop number" : "Room number"} ${duplicateNumber} already exists in this location.`);
      return;
    }

    try {
      setLoading(true);
      setError("");
      const commonPayload = {
        propertyType, category: category.trim(), floorNo: floorNo.trim(), hasWing,
        wingName: hasWing ? wingName.trim() : "",
        flatType: propertyType === "room" ? flatType.trim() : "",
        roomCategory: propertyType === "bed" ? roomCategory.trim() : "",
      };
      if (propertyType === "bed") await createRoom({
        ...commonPayload, roomNo: normalizeIdentifier(roomNo), bedCount: numberOfBeds,
        bedNumbers: finalBedNumbers, bedCategories: finalBedCategories,
      });
      else for (const unitNumber of finalUnitNumbers) await createRoom({ ...commonPayload, roomNo: normalizeIdentifier(unitNumber) });
      const base = selectedLocation || { propertyType, name: category.trim(), wings: [], floors: [], floorUnitCounts: {} };
      let nextLocation = { ...base };
      if (hasWing) {
        const wings = [...(base.wings || [])];
        const index = wings.findIndex((wing) => normalizeKey(wing.name) === normalizeKey(wingName));
        if (index >= 0) wings[index] = { ...wings[index], floors: uniqueStrings([...(wings[index].floors || []), floorNo.trim()]) };
        else wings.push({ name: wingName.trim(), floors: [floorNo.trim()] });
        nextLocation.wings = wings;
      } else nextLocation.floors = uniqueStrings([...(base.floors || []), floorNo.trim()]);
      const nextLocations = [...propertyLocations];
      const locationIndex = nextLocations.findIndex((item) => item.propertyType === propertyType && normalizeKey(item.name) === categoryKey);
      if (locationIndex >= 0) nextLocations[locationIndex] = nextLocation; else nextLocations.push(nextLocation);
      try { setPropertyLocations(await savePropertyLocations(nextLocations)); } catch { setPropertyLocations(nextLocations); }
      if (embedded) await onSaved?.();
      else router.replace("/system/units");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to create unit.");
    } finally {
      setLoading(false);
    }
  }

  const activeWing = hasWing ? wingName : "";
  const unitLabel = propertyType === "bed" ? "room" : propertyType === "room" ? "room" : "shop";
  const unitLabelTitle = propertyType === "bed" ? "Room" : propertyType === "room" ? "Residential Room" : "Shop";
  const selectedWingLocation = (selectedLocation?.wings || []).find((wing) => normalizeKey(wing.name) === normalizeKey(activeWing));
  const visibleFloorCount = selectedLocationUnits.length;
  const selectedWingFloorCount = wingOptions.length ? uniqueStrings([
    ...(selectedWingLocation?.floors || []),
    ...units.filter((unit) => normalizeKey(unit.category) === normalizeKey(category) && normalizeKey(unit.wingName) === normalizeKey(activeWing)).map((unit) => unit.floorNo),
  ]).length : 0;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.headerMark}><Layers3 size={20} color="#FFF" /></View>
        <View style={styles.headerCopy}><Text style={styles.title}>Add Unit</Text><Text style={styles.headerSubtitle}>Add hostel building, wing, floor and room</Text></View>
        <Image source={require("../../assets/images/3.png")} resizeMode="contain" style={styles.headerArt} />
        <Pressable onPress={() => embedded ? onClose?.() : router.replace("/system/units")} style={styles.iconButton}>
          <X size={20} color="#FFF" />
        </Pressable>
      </View>
    <ScrollView style={styles.formScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <SelectField label="Property Type" Icon={House} value={visibleUnitTypes.find((item) => item.value === propertyType)?.label || "Hostel"} options={visibleUnitTypes.map((item) => item.label)} placeholder="Select property type" onSelect={(label) => selectType(visibleUnitTypes.find((item) => item.label === label)?.value || propertyType)} />
      <SelectField label="Building" Icon={Building2} value={addingNewProperty ? "+ Add a new property / building" : category} options={categoryOptions} placeholder="Select property / building" addLabel="+ Add a new property / building" onSelect={selectCategory} onAdd={() => { setAddingNewProperty(true); setCategory(""); setHasWing(false); setWingName(""); setFloorNo(""); }} />
      {addingNewProperty ? <TextInput value={category} onChangeText={(value) => { setCategory(value); setFloorNo(""); setWingName(""); }} className="entproperty" placeholder="Enter property / building name" style={styles.input} /> : null}

      {category.trim() ? <View style={styles.setupPanel}>
        <View style={styles.setupIntro}><View style={styles.setupIcon}><House size={21} color="#FFFFFF" /></View><View style={styles.setupCopy}><Text style={styles.setupTitle}>{propertyType === "bed" ? "Hostel Setup" : propertyType === "room" ? "Residential Setup" : "Commercial Setup"}</Text><Text style={styles.setupDescription}>Building: {category}</Text><Text style={styles.setupSelected}>Selected: {hasWing ? `${activeWing || "Choose wing"} -> ` : ""}{cleanFloorName(floorNo) || "Choose floor"} - Add {unitLabelTitle}</Text></View></View>

        <View style={styles.stepCard}>
          <View style={styles.stepHeading}><Text style={styles.stepNumber}>1</Text><View style={styles.stepHeadingCopy}><Text style={styles.stepTitle}>Add or Select Wing</Text><Text style={styles.stepHint}>Enter a wing name, then save the wing.</Text></View><Layers3 size={19} color="#3977efe0" /></View>
          <SelectField value={addingNewWing ? "+ Add a new wing" : hasWing ? wingName : "No wing"} options={uniqueStrings(["No wing", ...wingOptions])} placeholder="Select a wing" addLabel="+ Add a new wing" onSelect={(value) => { if (value === "No wing") { setHasWing(false); setWingName(""); setFloorNo(""); } else { setHasWing(true); setWingName(value); setFloorNo(""); } setAddingNewWing(false); }} onAdd={() => { setHasWing(true); setAddingNewWing(true); setWingName(""); setFloorNo(""); }} />
          {addingNewWing ? <View style={styles.addChoiceRow}><TextInput value={wingName} onChangeText={setWingName} placeholder="A" style={[styles.input, styles.flexInput]} /><Pressable onPress={addWingDraft} style={styles.saveSmall}><Text style={styles.saveSmallText}>Add Wing</Text></Pressable></View> : null}
          <View style={styles.chips}>{wingOptions.map((wing) => {
            const floorCount = uniqueStrings([...(selectedLocation?.wings || []).find((item) => normalizeKey(item.name) === normalizeKey(wing))?.floors || [], ...units.filter((unit) => normalizeKey(unit.category) === normalizeKey(category) && normalizeKey(unit.wingName) === normalizeKey(wing)).map((unit) => unit.floorNo)]).length;
            const roomCount = units.filter((unit) => normalizeKey(unit.category) === normalizeKey(category) && normalizeKey(unit.wingName) === normalizeKey(wing)).length;
            return <Pressable key={wing} onPress={() => { setHasWing(true); setWingName(wing); setFloorNo(""); }} style={[styles.chip, hasWing && normalizeKey(wingName) === normalizeKey(wing) && styles.chipActive]}><Text style={[styles.chipText, hasWing && normalizeKey(wingName) === normalizeKey(wing) && styles.chipTextActive]}>{wing} · {floorCount} floor(s) · {roomCount} {unitLabel}(s)</Text></Pressable>;
          })}</View>
        </View>

        <View style={styles.stepCard}>
          <View style={styles.stepHeading}><Text style={styles.stepNumber}>2</Text><View style={styles.stepHeadingCopy}><Text style={styles.stepTitle}>Add or Select Floor{hasWing && wingName ? ` In ${wingName}` : ""}</Text><Text style={styles.stepHint}>Choose a saved floor or add a new one.</Text></View><Layers3 size={19} color="#3977efe0" /></View>
          <SelectField value={addingNewFloor ? "+ Add a new floor" : floorNo} options={floorOptions} placeholder={hasWing && !wingName ? "Select a wing first" : "Select a saved floor"} addLabel="+ Add a new floor" onSelect={(value) => { setFloorNo(value); setAddingNewFloor(false); }} onAdd={() => { setAddingNewFloor(true); setFloorNo(""); }} />
          {addingNewFloor ? <View style={styles.addChoiceRow}><TextInput value={floorNo} onChangeText={setFloorNo} placeholder="G / 1" style={[styles.input, styles.flexInput]} /><Pressable onPress={addFloorDraft} style={styles.saveSmall}><Text style={styles.saveSmallText}>Save Floor</Text></Pressable></View> : null}
          <View style={styles.chips}>{floorOptions.map((floor) => {
            const count = units.filter((unit) => normalizeKey(unit.category) === normalizeKey(category) && normalizeKey(unit.floorNo) === normalizeKey(floor) && normalizeKey(unit.wingName) === normalizeKey(activeWing)).length;
            return <Pressable key={floor} onPress={() => setFloorNo(floor)} style={[styles.chip, normalizeKey(floorNo) === normalizeKey(floor) && styles.chipActive]}><Text style={[styles.chipText, normalizeKey(floorNo) === normalizeKey(floor) && styles.chipTextActive]}>{floor} · {count} {unitLabel}(s)</Text></Pressable>;
          })}</View>
        </View>

        <View style={styles.stepCard}>
          <View style={styles.stepHeading}><Text style={styles.stepNumber}>3</Text><View style={styles.stepHeadingCopy}><Text style={styles.stepTitle}>Add {unitLabelTitle}</Text><Text style={styles.stepHint}>{floorNo ? `Selected location: ${hasWing ? `${wingName} -> ` : ""}${floorNo}. Current count: ${visibleFloorCount}` : `Select a ${hasWing ? "wing and " : ""}floor first, then enter the details.`}</Text></View><Building2 size={19} color="#3977efe0" /></View>
          {propertyType === "room" ? <><Text style={styles.label}>Flat type</Text><SelectField value={flatType} options={flatTypeOptions} placeholder="Select flat type" onSelect={setFlatType} /><TextInput value={flatType} onChangeText={setFlatType} placeholder="1 RK or 1 BHK" style={styles.input} /></> : null}
          {propertyType === "bed" ? <>
            <Text style={styles.label}>Room number</Text><TextInput value={roomNo} onChangeText={setRoomNo} placeholder="101" style={styles.input} />
            <Text style={styles.label}>Room sharing category (optional)</Text><TextInput value={roomCategory} onChangeText={setRoomCategory} placeholder="Single sharing, Double sharing" style={styles.input} />
            <Text style={styles.label}>Number of beds</Text><TextInput value={bedCount} onChangeText={(value) => { setBedCount(value); const count = Math.min(100, Math.max(0, Math.floor(Number(value) || 0))); setBedNumbers((current) => Array.from({ length: count }, (_, index) => current[index] || "")); setBedCategoryValues((current) => Array.from({ length: count }, (_, index) => current[index] || "")); }} keyboardType="number-pad" placeholder="1" style={styles.input} />
            {Array.from({ length: Math.min(100, Math.max(0, Math.floor(Number(bedCount) || 0))) }, (_, index) => <View key={`bed-entry-${index}`} style={styles.bedEntry}><View style={styles.bedField}><Text style={styles.bedFieldLabel}>Bed number</Text><TextInput value={bedNumbers[index] || ""} onChangeText={(value) => setBedNumbers((current) => current.map((item, itemIndex) => itemIndex === index ? value : item))} placeholder={`${index + 1}`} style={styles.input} /></View><View style={styles.bedField}><Text style={styles.bedFieldLabel}>Bed category</Text><TextInput value={bedCategoryValues[index] || ""} onChangeText={(value) => setBedCategoryValues((current) => current.map((item, itemIndex) => itemIndex === index ? value : item))} placeholder="Standard" style={styles.input} /></View></View>)}
          </> : <>
            <Text style={styles.label}>Number of {unitLabelTitle.toLowerCase()}s</Text><TextInput value={unitCount} onChangeText={(value) => { setUnitCount(value); const count = Math.min(100, Math.max(0, Math.floor(Number(value) || 0))); setUnitNumbers((current) => Array.from({ length: count }, (_, index) => current[index] || "")); }} keyboardType="number-pad" placeholder="1" style={styles.input} />
            {Array.from({ length: Math.min(100, Math.max(0, Math.floor(Number(unitCount) || 0))) }, (_, index) => <TextInput key={`unit-entry-${index}`} value={unitNumbers[index] || ""} onChangeText={(value) => setUnitNumbers((current) => current.map((item, itemIndex) => itemIndex === index ? value : item))} placeholder={`${unitLabelTitle} No. ${index + 1}`} style={styles.input} />)}
          </>}
        </View>
      </View> : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </ScrollView>
    <View style={styles.formFooter}><Pressable onPress={() => embedded ? onClose?.() : router.replace("/system/units")} style={styles.cancelButton}><Text style={styles.cancelButtonText}>Cancel</Text></Pressable><Pressable onPress={saveUnit} disabled={loading} style={[styles.addButton, loading && styles.disabled]}>{loading ? <ActivityIndicator color="#FFF" /> : <><Plus size={16} color="#FFF" /><Text style={styles.addButtonText}>Add</Text></>}</Pressable></View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F4F5FF" },
  formScroll: { flex: 1 },
  content: { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 12, paddingTop: 9, paddingBottom: 16, gap: 7 },
  header: { minHeight: 74, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", backgroundColor: "#3977EF", overflow: "hidden" },
  headerMark: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "rgba(255,255,255,.2)" },
  headerCopy: { flex: 1, marginLeft: 8, zIndex: 1 },
  headerSubtitle: { marginTop: 2, color: "#F0F0FF", fontSize: 10, fontWeight: "600" },
  headerArt: { position: "absolute", right: 45, bottom: -10, width: 92, height: 72, opacity: 0.92 },
  iconButton: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.7)", borderRadius: 8, zIndex: 2 },
  title: { color: "#FFF", fontSize: 17, fontWeight: "900" },
  label: { marginTop: 9, marginBottom: 5, color: "#17212F", fontSize: 13, fontWeight: "900" },
  input: { minHeight: 40, paddingHorizontal: 10, borderWidth: 1, borderColor: "#D7DDF1", borderRadius: 8, backgroundColor: "#FFF", color: "#263957", fontSize: 14, marginTop:6 },
  bedEntry: { marginTop: 8, flexDirection: "row", gap: 8 },
  bedField: { flex: 1, minWidth: 0, gap: 4 },
  bedFieldLabel: { color: "#17212F", fontSize: 11, fontWeight: "800" },
  flexInput: { flex: 1, minWidth: 0 },
  selectWrap: { position: "relative", zIndex: 5 },
  selectField: { minHeight: 39, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#D7DDF1", borderRadius: 9, backgroundColor: "#FFF" },
  selectFieldLabeled: { minHeight: 43, justifyContent: "flex-start" },
  selectIcon: { width: 27, height: 27, marginRight: 8, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#3977efe0" },
  selectCopy: { flex: 1, minWidth: 0, justifyContent: "center" },
  selectLabel: { color: "#68748A", fontSize: 9, fontWeight: "700" },
  selectFieldOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderColor: "#3977efe0" },
  selectValue: { color: "#263957", fontSize: 13, fontWeight: "700", textAlignVertical: "center" },
  selectPlaceholder: { color: "#667085" },
  selectChevron: { marginLeft: 8, color: "#24364D", fontSize: 18 },
  selectMenu: { maxHeight: 220, overflow: "hidden", borderWidth: 1, borderTopWidth: 0, borderColor: "#888", borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: "#FFF", elevation: 0 },
  selectOption: { minHeight: 26, paddingHorizontal: 12, justifyContent: "center" },
  selectOptionActive: { backgroundColor: "#3977efe0" },
  selectOptionText: { color: "#142B4A", fontSize: 13 },
  selectOptionTextActive: { color: "#FFF" },
  selectOptionAdd: { color: "#3977efe0", fontSize: 13, fontWeight: "800" },
  setupPanel: { padding: 0, borderWidth: 0, backgroundColor: "transparent", gap: 6 },
  setupIntro: { minHeight: 58, paddingHorizontal: 9, paddingVertical: 7, flexDirection: "row", alignItems: "center", borderRadius: 11, backgroundColor: "#3977ef36" },
  setupIcon: { width: 36, height: 36, marginRight: 9, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#3977ef36" },
  setupCopy: { flex: 1 },
  setupTitle: { color: "#182230", fontSize: 14, fontWeight: "900" },
  setupDescription: { marginTop: 1, color: "#526174", fontSize: 11 },
  setupSelected: { marginTop: 2, color: "#3977efe0", fontSize: 11, fontWeight: "700" },
  stepCard: { padding: 9, borderWidth: 1, borderColor: "#E4E4F2", borderRadius: 11, backgroundColor: "#FFF", elevation: 1 },
  stepHeading: { minHeight: 34, marginBottom: 6, flexDirection: "row", alignItems: "center", gap: 8 },
  stepHeadingCopy: { flex: 1 },
  stepNumber: { width: 22, height: 22, overflow: "hidden", borderRadius: 11, backgroundColor: "#3977efe0", color: "#FFF", textAlign: "center", textAlignVertical: "center", fontSize: 11, fontWeight: "900" },
  stepTitle: { color: "#202A37", fontSize: 13, fontWeight: "900" },
  stepHint: { marginTop: 1, marginBottom: 0, color: "#68748A", fontSize: 11, lineHeight: 15 },
  addChoiceRow: { marginTop: 8, flexDirection: "row", gap: 8, alignItems: "center" },
  saveSmall: { minHeight: 36, paddingHorizontal: 10, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: "#3977efe0" },
  saveSmallText: { color: "#FFF", fontSize: 11, fontWeight: "900" },
  chips: { marginTop: 6, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { minHeight: 24, paddingHorizontal: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#0a3281e0", borderRadius: 7, backgroundColor: "#EFF4FF" },
  chipActive: { borderColor: "#3977efe0", backgroundColor: "#3977efe0" },
  chipText: { color: "#0a3281e0", fontSize: 10, fontWeight: "800" },
  chipTextActive: { color: "#FFF" },
  formFooter: { minHeight: 56, paddingHorizontal: 12, paddingVertical: 7, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderTopWidth: 1, borderTopColor: "#E7E7F1", backgroundColor: "#FFF" },
  cancelButton: { flex: 1, minHeight: 37, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D4D8EA", borderRadius: 9, backgroundColor: "#FFF" },
  cancelButtonText: { color: "#27304B", fontSize: 13, fontWeight: "900" },
  addButton: { flex: 1, minHeight: 37, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 9, backgroundColor: "#3977efe0", elevation: 3 },
  addButtonText: { color: "#FFF", fontSize: 14, fontWeight: "900" },
  optionWrap: { marginBottom: 8, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  optionChip: { maxWidth: "100%", minHeight: 36, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  optionChipActive: { borderColor: colors.border, backgroundColor: colors.primarySoft },
  optionText: { maxWidth: 220, color: colors.muted, fontSize: 13, fontWeight: "600" },
  optionTextActive: { color: colors.primary },
  optionHelper: { marginBottom: 8, color: colors.muted, fontSize: 12, fontWeight: "600" },
  segmented: { minHeight: 68, flexDirection: "row", gap: 4, padding: 4, borderRadius: 7, backgroundColor: colors.border },
  segment: { flex: 1, minWidth: 0, minHeight: 58, paddingHorizontal: 3, paddingVertical: 5, alignItems: "center", justifyContent: "center", borderRadius: 5 },
  segmentActive: { backgroundColor: colors.surface },
  segmentText: { width: "100%", color: colors.muted, fontSize: 11, lineHeight: 14, fontWeight: "700", textAlign: "center" },
  segmentTextActive: { color: colors.primary },
  modeTabs: { minHeight: 52, flexDirection: "row", gap: 6, padding: 5, borderRadius: 10, backgroundColor: colors.border },
  modeTab: { flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  modeTabActive: { backgroundColor: colors.surface },
  modeTabText: { color: colors.muted, fontSize: 13, fontWeight: "800" },
  modeTabTextActive: { color: colors.primary },
  switchRow: { marginTop: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  switchLabel: { color: colors.muted, fontSize: 14, fontWeight: "600" },
  existingPanel: { marginTop: 16, padding: 12, borderWidth: 1, borderColor: colors.primarySoft, borderRadius: 8, backgroundColor: colors.primarySoft },
  existingTitle: { color: colors.text, fontSize: 15, fontWeight: "700" },
  existingHint: { marginTop: 4, marginBottom: 10, color: colors.muted, fontSize: 12, lineHeight: 17 },
  existingRow: { minHeight: 58, marginTop: 8, paddingHorizontal: 12, paddingVertical: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  existingInfo: { flex: 1, minWidth: 0, paddingRight: 10 },
  existingName: { color: colors.text, fontSize: 13, fontWeight: "700" },
  existingMeta: { marginTop: 3, color: colors.muted, fontSize: 12, fontWeight: "600" },
  existingOnlyHint: { marginTop: 12, padding: 12, color: colors.muted, fontSize: 13, fontWeight: "700", lineHeight: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface },
  error: { marginTop: 18, color: colors.danger },
  saveButton: { height: 50, marginTop: 26, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: colors.primary },
  disabled: { opacity: 0.65 },
  saveButtonText: { color: colors.surface, fontSize: 16, fontWeight: "700" },
  entproperty:{ marginTop:6}
});
