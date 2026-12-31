import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { ArrowLeft, BedDouble, Building2, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Tag } from "lucide-react-native";

import FormDateField from "../../src/components/FormDateField";
import UnitDetailsSetupModal from "../../src/components/UnitDetailsSetupModal";
import { SystemAccessProvider } from "../../src/context/SystemAccessContext";
import UnitFormScreen from "./unit-form";
import WebImageCropper from "../../src/components/WebImageCropper";
import { getSystemDashboard } from "../../src/api/saasApi";
import { getCanteenSettings } from "../../src/api/canteenApi";
import { getRooms, updateBed } from "../../src/api/roomApi";
import { getTenants, uploadTenantDocuments } from "../../src/api/tenantApi";
import { ASSIGNMENT_TYPES, filterVacanciesByType, formatVacancyMeta, formatVacancyTitle } from "../../src/utils/unitLabels";
import { allowedUnitTypes, firstAllowedType } from "../../src/utils/subscriptionAccess";
import { hasCanteenFeature } from "../../src/utils/featureAccess";
import { systemColors as colors } from "../../src/theme/systemTheme";

const STEPS = ["Personal", "Address", "Contacts", "Work", "Payment & docs"];
const RELATIONS = ["Self", "Sister", "Brother", "Father", "Husband", "Mother"];
const FAMILY_DOCUMENT_TYPES = [
  ["aadhaar", "Aadhaar Card"],
  ["governmentId", "Other Government ID (PAN, etc.)"],
  ["photo", "Photo"],
];
const CANTEEN_MODE_LABELS = {
  per_meal: "Per meal pricing",
  meal_package: "Meal package monthly",
};
const FORM_ACCENT = "#536DFE";
let preferredAssignmentType = "bed";

async function lookupIndianPincode(pincode) {
  const response = await fetch(`https://api.postalpincode.in/pincode/${pincode}`);
  const payload = await response.json();
  const result = Array.isArray(payload) ? payload[0] : null;
  const offices = Array.isArray(result?.PostOffice) ? result.PostOffice : [];
  const office = offices.find((item) => item?.DeliveryStatus === "Delivery") || offices[0];
  if (!office || String(result?.Status || "").toLowerCase() !== "success") {
    throw new Error("PIN code details not found.");
  }
  return {
    locality: office.Name || "",
    city: office.District || office.Name || "",
    state: office.State || "",
  };
}

function blankForm() {
  return {
    name: "", phoneNo: "", dob: "", joiningDate: "",
    pincode: "", city: "", state: "", address: "", houseNo: "", nearbyPlace: "",
    relative1Relation: "Self", relative1Name: "", relative1Phone: "",
    relative2Relation: "Self", relative2Name: "", relative2Phone: "",
    familyMembers: "", familyMale: "0", familyFemale: "0", familyChildren: "0", otherFamilyMembers: [],
    passportNo: "", panCardNo: "", aadhaarCardNo: "", natureOfWork: "", previousAddress: "", officeName: "", officeAddress: "", officeMobileNo: "",
    shopName: "", shopBusiness: "", companyAddress: "", dateOfJoiningCollege: "", depositAmount: "",
    firstRentStatus: "NOT_PAID", paymentMode: "Cash", hasCanteen: false, canteenPlanType: "", canteenMonthlyAmount: "",
    canteenMealPrices: { breakfast: "", lunch: "", dinner: "" },
  };
}

function blankDocuments() {
  return { selfAadhar: [], parentAadhar: [], photo: [], panCard: [] };
}

function activeTenant(tenant) {
  if (!tenant.leaveDate) return true;
  const date = new Date(tenant.leaveDate);
  return Number.isNaN(date.getTime()) || date > new Date();
}

function buildVacancies(units, tenants) {
  const active = tenants.filter(activeTenant);
  const isOccupied = (unit, bed) => active.some((tenant) => {
    const sameUnit = tenant.roomId
      ? String(tenant.roomId) === String(unit._id)
      : String(tenant.category || "") === String(unit.category || "") && String(tenant.roomNo || "") === String(unit.roomNo || "");
    if (!sameUnit) return false;
    return unit.propertyType === "bed" ? String(tenant.bedNo || "") === String(bed.bedNo || "") : true;
  });

  return units.flatMap((unit) => {
    const beds = Array.isArray(unit.beds) ? unit.beds : [];
    if (unit.propertyType === "bed") return beds.filter((bed) => !isOccupied(unit, bed)).map((bed) => ({ unit, bed }));
    return beds[0] && !isOccupied(unit, beds[0]) ? [{ unit, bed: beds[0] }] : [];
  });
}

function Field({ label, required = false, error = "", ...props }) {
  return <><Text style={styles.label}>{label}{required ? <Text style={styles.requiredMark}> *</Text> : null}</Text><TextInput {...props} placeholderTextColor={props.placeholderTextColor || colors.muted} style={[styles.input, props.multiline && styles.multiline, error && styles.inputError]} />{error ? <Text style={styles.fieldError}>{error}</Text> : null}</>;
}

function RelationPicker({ label, value, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <Pressable onPress={() => setOpen((current) => !current)} style={styles.select}><Text style={styles.selectValue}>{value}</Text><ChevronDown size={19} color={colors.muted} /></Pressable>
      {open ? <View style={styles.options}>{RELATIONS.map((relation) => <Pressable key={relation} onPress={() => { onChange(relation); setOpen(false); }} style={[styles.option, relation === value && styles.optionSelected]}><Text style={styles.optionTitle}>{relation}</Text>{relation === value ? <Check size={18} color={colors.primary} /> : null}</Pressable>)}</View> : null}
    </>
  );
}

function FormSelect({ label, value, options, placeholder, onChange, error = "" }) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => String(option.value) === String(value));
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <Pressable onPress={() => setOpen((current) => !current)} style={[styles.select, error && styles.inputError]}>
        <Text style={styles.selectValue} numberOfLines={2}>{selected?.label || placeholder}</Text>
        <ChevronDown size={19} color={colors.muted} />
      </Pressable>
      {open ? <View style={styles.options}>{options.map((option) => <Pressable key={String(option.value)} onPress={() => { onChange(option.value); setOpen(false); }} style={[styles.option, String(option.value) === String(value) && styles.optionSelected]}>
        <View style={styles.optionText}><Text style={styles.optionTitle}>{option.label}</Text>{option.meta ? <Text style={styles.optionMeta}>{option.meta}</Text> : null}</View>
        {String(option.value) === String(value) ? <Check size={18} color={colors.primary} /> : null}
      </Pressable>)}</View> : null}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export default function TenantAdmissionScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const requestedType = Array.isArray(params.type) ? params.type[0] : params.type;
  const requestedRoomId = Array.isArray(params.roomId) ? params.roomId[0] : params.roomId;
  const requestedRoomNo = Array.isArray(params.roomNo) ? params.roomNo[0] : params.roomNo;
  const requestedBedNo = Array.isArray(params.bedNo) ? params.bedNo[0] : params.bedNo;
  const initialAssignmentType = ["bed", "room", "shop"].includes(requestedType) ? requestedType : preferredAssignmentType;
  const [step, setStep] = useState(0);
  const [vacancies, setVacancies] = useState([]);
  const [allUnits, setAllUnits] = useState([]);
  const [unitAccess, setUnitAccess] = useState(null);
  const [canteenEnabled, setCanteenEnabled] = useState(false);
  const [canteenSettings, setCanteenSettings] = useState(null);
  const [assignmentType, setAssignmentType] = useState(initialAssignmentType);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [priceMode, setPriceMode] = useState("current");
  const [newUnitPrice, setNewUnitPrice] = useState("");
  const [priceSaving, setPriceSaving] = useState(false);
  const [priceMessage, setPriceMessage] = useState("");
  const [error, setError] = useState("");
  const [touchedFields, setTouchedFields] = useState({});
  const [pinLookupStatus, setPinLookupStatus] = useState("idle");
  const [form, setForm] = useState(blankForm);
  const [documents, setDocuments] = useState(blankDocuments);
  const [familyDocumentRows, setFamilyDocumentRows] = useState([]);
  const [nextFamilyDocumentId, setNextFamilyDocumentId] = useState(1);
  const [familyDocPersonOpen, setFamilyDocPersonOpen] = useState("");
  const [cropRequest, setCropRequest] = useState(null);
  const [showUnitDetailsModal, setShowUnitDetailsModal] = useState(false);
  const [showAddUnitModal, setShowAddUnitModal] = useState(false);
  useEffect(() => {
    preferredAssignmentType = assignmentType;
  }, [assignmentType]);

  useEffect(() => {
    let active = true;
    const pincode = String(form.pincode || "").trim();

    if (!/^\d{6}$/.test(pincode)) {
      setPinLookupStatus("idle");
      return () => {
        active = false;
      };
    }

    setPinLookupStatus("loading");
    const timer = setTimeout(async () => {
      try {
        const result = await lookupIndianPincode(pincode);
        if (!active) return;
        setForm((current) => {
          if (String(current.pincode || "").trim() !== pincode) return current;
          return {
            ...current,
            nearbyPlace: result.locality || current.nearbyPlace,
            city: result.city || current.city,
            state: result.state || current.state,
          };
        });
        setPinLookupStatus("success");
      } catch (_error) {
        if (!active) return;
        setPinLookupStatus("error");
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [form.pincode]);

  const setValue = (key, value) => {
    setError("");
    setForm((current) => ({ ...current, [key]: value }));
  };
  function validateField(key) {
    const mealKey = key.startsWith("canteenMeal") ? key.slice("canteenMeal".length).toLowerCase() : "";
    const value = mealKey ? form.canteenMealPrices?.[mealKey] : form[key];
    if (key === "name" && !String(value || "").trim()) return "Enter the tenant name.";
    if (key === "phoneNo" && !/^\d{10}$/.test(String(value || ""))) return "Phone number must be exactly 10 digits.";
    if (key === "joiningDate" && !value) return "Select the tenant's joining date.";
    if (key === "unit" && !selected) return `Select a vacant ${isShop ? "shop" : isResidentialRoom ? "flat" : "room and bed"}.`;
    if (key === "pincode" && value && !/^\d{6}$/.test(String(value))) return "Enter a valid 6-digit PIN code.";
    if (["relative1Phone", "relative2Phone", "officeMobileNo"].includes(key) && value && !/^\d{10}$/.test(String(value))) return "Enter a valid 10-digit phone number.";
    if (key === "depositAmount") {
      if (String(value ?? "").trim() === "") return "Enter a deposit amount (use 0 if there is no deposit).";
      if (!Number.isFinite(Number(value)) || Number(value) < 0) return "Enter a valid amount of 0 or more.";
    }
    if (["canteenMonthlyAmount", "canteenMealBreakfast", "canteenMealLunch", "canteenMealDinner"].includes(key) && value && (!Number.isFinite(Number(value)) || Number(value) < 0)) return "Enter a valid amount of 0 or more.";
    if (["familyMembers", "familyMale", "familyFemale", "familyChildren"].includes(key) && value !== "") {
      if (!/^\d+$/.test(String(value)) || Number(value) > 50) return "Enter a whole number from 0 to 50.";
    }
    if (["familyMale", "familyFemale", "familyChildren"].includes(key)) {
      const counts = [form.familyMale, form.familyFemale, form.familyChildren].map((count) => Number(count || 0));
      const total = Number(form.familyMembers || 0);
      if (counts.reduce((sum, count) => sum + count, 0) > total) return "Gender and children counts cannot exceed the total family members.";
    }
    if (key === "aadhaarCardNo" && value && !/^\d{12}$/.test(String(value))) return "Aadhaar number must be exactly 12 digits.";
    if (key === "panCardNo" && value && !/^[A-Z]{5}\d{4}[A-Z]$/.test(String(value).toUpperCase())) return "Enter a valid 10-character PAN.";
    if (key === "passportNo" && value && !/^[A-Z]\d{7}$/.test(String(value).toUpperCase())) return "Enter one letter followed by 7 digits.";
    const memberPhone = /^otherFamilyMembers\.(\d+)\.phone$/.exec(key);
    if (memberPhone) {
      const phone = form.otherFamilyMembers?.[Number(memberPhone[1])]?.phone;
      if (phone && !/^\d{10}$/.test(String(phone))) return "Enter a valid 10-digit mobile number.";
    }
    const memberAge = /^otherFamilyMembers\.(\d+)\.age$/.exec(key);
    if (memberAge) {
      const age = form.otherFamilyMembers?.[Number(memberAge[1])]?.age;
      if (age && (!/^\d+$/.test(String(age)) || Number(age) > 120)) return "Enter an age from 0 to 120.";
    }
    return "";
  }
  const fieldError = (key) => touchedFields[key] ? validateField(key) : "";
  const touchField = (key) => setTouchedFields((current) => ({ ...current, [key]: true }));
  function currentStepFieldKeys() {
    if (step === 0) return ["name", "phoneNo", "joiningDate", "unit", "canteenMonthlyAmount", "canteenMealBreakfast", "canteenMealLunch", "canteenMealDinner"];
    if (step === 1) return ["pincode"];
    if (step === 2) return isShop ? [] : ["relative1Phone", "relative2Phone"];
    if (step === 3 && isResidentialRoom) return [
      "familyMembers", "familyMale", "familyFemale", "familyChildren", "aadhaarCardNo", "panCardNo", "passportNo", "officeMobileNo",
      ...(form.otherFamilyMembers || []).flatMap((_, index) => [`otherFamilyMembers.${index}.phone`, `otherFamilyMembers.${index}.age`]),
    ];
    if (step === 4) return ["depositAmount"];
    return [];
  }
  function setFamilyCount(value) {
    const count = Math.min(50, Math.max(0, Number(value) || 0));
    setForm((current) => ({
      ...current,
      familyMembers: value,
      otherFamilyMembers: Array.from({ length: Math.max(0, count - 1) }, (_, index) => current.otherFamilyMembers?.[index] || { name: "", age: "", occupation: "", phone: "" }),
    }));
    setFamilyDocumentRows((current) => current.map((row) => row.memberIndex !== "tenant" && Number(row.memberIndex) >= Math.max(0, count - 1) ? { ...row, memberIndex: "tenant" } : row));
  }
  function addFamilyDocumentRow() {
    const id = String(nextFamilyDocumentId);
    setNextFamilyDocumentId((current) => current + 1);
    setFamilyDocumentRows((current) => [...current, { id, memberIndex: "tenant", kind: "aadhaar" }]);
    setDocuments((current) => ({ ...current, [`family_${id}`]: [] }));
  }
  function removeFamilyDocumentRow(id) {
    setFamilyDocumentRows((current) => current.filter((row) => row.id !== id));
    setDocuments((current) => {
      const next = { ...current };
      delete next[`family_${id}`];
      return next;
    });
  }
  const loadData = useCallback(async () => {
    try {
      const [units, tenants, dashboardData, settingsData] = await Promise.all([getRooms(), getTenants(), getSystemDashboard(), getCanteenSettings().catch(() => null)]);
      const unitList = Array.isArray(units) ? units : [];
      setAllUnits(unitList);
      setVacancies(buildVacancies(unitList, Array.isArray(tenants) ? tenants : []));
      setUnitAccess(dashboardData?.units || dashboardData);
      setCanteenEnabled(hasCanteenFeature(dashboardData));
      setCanteenSettings(settingsData);
      setAssignmentType((current) => {
        const allowed = allowedUnitTypes(dashboardData?.units || dashboardData);
        const requested = ["bed", "room", "shop"].includes(requestedType) ? requestedType : null;
        if (requested && allowed.some((type) => type.value === requested)) return requested;
        if (allowed.some((type) => type.value === current)) return current;
        if (allowed.some((type) => type.value === preferredAssignmentType)) return preferredAssignmentType;
        return firstAllowedType(dashboardData?.units || dashboardData);
      });
    } catch (err) { setError(err.response?.data?.message || "Unable to load vacant units."); }
    finally { setLoading(false); }
  }, [requestedType]);
  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const filteredVacancies = useMemo(() => filterVacanciesByType(vacancies, assignmentType), [assignmentType, vacancies]);
  const assignmentTypes = useMemo(() => ASSIGNMENT_TYPES.filter((type) => allowedUnitTypes(unitAccess).some((allowed) => allowed.value === type.value)), [unitAccess]);
  const selected = filteredVacancies[selectedIndex];
  const isResidentialRoom = assignmentType === "room";
  const isShop = assignmentType === "shop";
  const addUnitLabel = assignmentType === "bed" ? "Add Bed" : isResidentialRoom ? "Add Room" : "Add Shop";
  const needsUnitDetails = Boolean(selected?.unit?.isPlaceholder);
  const canteenPlans = useMemo(() => (canteenSettings?.activeModes || []).filter((mode) => mode !== "guest_meal"), [canteenSettings]);
  const selectedCanteenPlan = form.canteenPlanType || canteenPlans[0] || "";
  const selectedCanteenMeta = useMemo(() => {
    if (selectedCanteenPlan === "meal_package") return { amount: Number(canteenSettings?.mealPackage?.monthlyAmount || 0), meals: canteenSettings?.mealPackage?.includedMeals || [] };
    return { amount: 0, meals: [] };
  }, [canteenSettings, selectedCanteenPlan]);
  const uniqueVacancyOptions = (rows, getValue, getLabel, getMeta = () => "") => {
    const seen = new Set();
    return rows.flatMap((row) => {
      const value = getValue(row);
      const key = String(value ?? "");
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ value, label: getLabel(row), meta: getMeta(row) }];
    });
  };
  const residentialBuildingOptions = uniqueVacancyOptions(filteredVacancies, ({ unit }) => unit.category || "", ({ unit }) => unit.category || "Property / building");
  const currentBuilding = selected?.unit?.category || "";
  const buildingVacancies = filteredVacancies.filter(({ unit }) => String(unit.category || "") === String(currentBuilding));
  const residentialWingOptions = uniqueVacancyOptions(buildingVacancies, ({ unit }) => unit.wingName || "__none__", ({ unit }) => unit.wingName || "No wing");
  const currentWing = selected?.unit?.wingName || "__none__";
  const wingVacancies = buildingVacancies.filter(({ unit }) => String(unit.wingName || "__none__") === String(currentWing));
  const residentialFloorOptions = uniqueVacancyOptions(wingVacancies, ({ unit }) => String(unit.floorNo || ""), ({ unit }) => `Floor ${unit.floorNo || "Ground Floor"}`);
  const currentFloor = String(selected?.unit?.floorNo || "");
  const floorVacancies = wingVacancies.filter(({ unit }) => String(unit.floorNo || "") === currentFloor);
  const residentialFlatOptions = uniqueVacancyOptions(floorVacancies, ({ unit }) => String(unit._id), ({ unit }) => String(unit.roomNo || "Flat"), ({ unit }) => unit.flatType || "");
  const currentRoomVacancies = filteredVacancies.filter(({ unit }) => String(unit._id) === String(selected?.unit?._id || ""));
  const roomOptions = uniqueVacancyOptions(filteredVacancies, ({ unit }) => String(unit._id), ({ unit }) => formatVacancyTitle(unit), ({ unit, bed }) => `${formatVacancyMeta(unit, bed)} · ${Number(bed?.price || 0).toLocaleString("en-IN")}/month`);
  const bedOptions = uniqueVacancyOptions(currentRoomVacancies, ({ bed }) => String(bed?.bedNo || ""), ({ bed }) => String(bed?.bedNo || "Bed"), ({ bed }) => bed?.bedCategory || "");

  useEffect(() => {
    setPriceMode("current");
    setNewUnitPrice("");
    setPriceMessage("");
  }, [selected?.unit?._id, selected?.bed?.bedNo]);

  async function saveSelectedUnitPrice() {
    const price = Number(newUnitPrice);
    if (!selected?.unit?._id || !selected?.bed?.bedNo || !Number.isFinite(price) || price < 0) {
      setPriceMessage("Enter a valid unit price.");
      return;
    }
    try {
      setPriceSaving(true);
      setPriceMessage("");
      await updateBed(selected.unit._id, selected.bed.bedNo, { price });
      setAllUnits((current) => current.map((unit) => String(unit._id) !== String(selected.unit._id) ? unit : {
        ...unit,
        beds: (unit.beds || []).map((bed) => String(bed.bedNo || "") === String(selected.bed.bedNo || "") ? { ...bed, price } : bed),
      }));
      setVacancies((current) => current.map((vacancy) => String(vacancy.unit?._id) === String(selected.unit._id) && String(vacancy.bed?.bedNo || "") === String(selected.bed.bedNo || "") ? {
        ...vacancy,
        unit: { ...vacancy.unit, beds: (vacancy.unit?.beds || []).map((bed) => String(bed.bedNo || "") === String(selected.bed.bedNo || "") ? { ...bed, price } : bed) },
        bed: { ...vacancy.bed, price },
      } : vacancy));
      setPriceMode("current");
      setNewUnitPrice("");
      setPriceMessage("Unit price updated.");
    } catch (err) {
      setPriceMessage(err.response?.data?.message || "Could not update the unit price.");
    } finally {
      setPriceSaving(false);
    }
  }

  useEffect(() => {
    if (needsUnitDetails) {
            setError("");
      setShowUnitDetailsModal(true);
    }
  }, [needsUnitDetails, selected?.unit?._id, selected?.bed?.bedNo]);

  useEffect(() => {
    if (!filteredVacancies.length) return;
    const matchedIndex = filteredVacancies.findIndex((vacancy) => {
      const sameRoomId = requestedRoomId ? String(vacancy.unit?._id || "") === String(requestedRoomId) : true;
      const sameRoomNo = requestedRoomNo ? String(vacancy.unit?.roomNo || "") === String(requestedRoomNo) : true;
      const sameBedNo = requestedBedNo ? String(vacancy.bed?.bedNo || "") === String(requestedBedNo) : true;
      return sameRoomId && sameRoomNo && sameBedNo;
    });
    if (matchedIndex >= 0) {
      setSelectedIndex(matchedIndex);
    } else {
      setSelectedIndex(0);
    }
  }, [filteredVacancies, requestedBedNo, requestedRoomId, requestedRoomNo]);

  async function chooseImage(key, index = 0) {
    setError("");
    const isSelfie = key === "photo" || (key.startsWith("family_") && familyDocumentRows.some((row) => `family_${row.id}` === key && row.kind === "photo"));
    const options = {
      mediaTypes: ["images"],
      allowsEditing: false,
      aspect: isSelfie ? [1, 1] : [4, 3],
      quality: 0.85,
    };
    const openPicker = (mode) => mode === "camera"
      ? ImagePicker.launchCameraAsync({ ...options, cameraType: ImagePicker.CameraType?.front || "front" })
      : ImagePicker.launchImageLibraryAsync(options);
    const selectSource = async () => {
      if (Platform.OS === "web") return "library";
      return await new Promise((resolve) => Alert.alert("Add document", "Choose how to add this document", [
        { text: "Camera", onPress: () => resolve("camera") },
        { text: "Upload / Gallery", onPress: () => resolve("library") },
        { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
      ]));
    };
    const source = await selectSource();
    if (!source) return;
    const permission = source === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return setError(source === "camera" ? "Camera permission is required." : "Photo library permission is required.");
    const result = await openPicker(source);
    if (result.canceled) return;
    const selectedImage = result.assets[0];
    if (Platform.OS === "web") {
      setCropRequest({ key, index, uri: selectedImage.uri, width: selectedImage.width, height: selectedImage.height, aspect: isSelfie ? 1 : 4 / 3 });
      return;
    }
    setCropRequest({ key, index, uri: selectedImage.uri, width: selectedImage.width, height: selectedImage.height, aspect: isSelfie ? 1 : 4 / 3 });
  }

  function removeDocument(key, index) {
    setDocuments((current) => ({ ...current, [key]: current[key].filter((_, itemIndex) => itemIndex !== index) }));
  }

  function validateStep() {
    if (step === 0 && needsUnitDetails) return "This unit is already added, but room or unit details are not set yet. Save unit details first.";
    if (step === 0 && assignmentType === "bed" && canteenEnabled && form.hasCanteen && (!canteenSettings?.isConfigured || !selectedCanteenPlan)) return "Configure canteen settings and choose a canteen billing plan.";
    return "";
  }

  function nextStep() {
    const keys = currentStepFieldKeys();
    setTouchedFields((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, true])) }));
    if (keys.some((key) => validateField(key))) {
      setError("");
      return;
    }
    const message = validateStep();
    if (message) return setError(message);
    setError(""); setStep((current) => current + 1);
  }

  function selectAssignmentType(value) {
    setAssignmentType(value);
    setSelectedIndex(0);
    setShowUnitDetailsModal(false);
    setError("");
  }

  function selectVacancy(index) {
    setSelectedIndex(index);
    touchField("unit");
    setShowUnitDetailsModal(false);
    setError("");
  }

  function selectFirstVacancy(predicate) {
    const index = filteredVacancies.findIndex(predicate);
    if (index >= 0) selectVacancy(index);
  }

  async function submit() {
    const keys = currentStepFieldKeys();
    setTouchedFields((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, true])) }));
    if (keys.some((key) => validateField(key))) {
      setError("");
      return;
    }
    const message = validateStep();
    if (message) return setError(message);
    try {
      setSaving(true); setError("");
      const standardDocuments = [
        ...documents.selfAadhar.map((document) => ({ ...document, relation: "Self Aadhaar Card" })),
        ...(isShop ? [] : documents.parentAadhar.map((document) => ({ ...document, relation: isResidentialRoom ? "Partner Aadhaar Card" : "Parent Aadhaar Card" }))),
        ...documents.photo.map((document) => ({ ...document, relation: isResidentialRoom ? "Tenant Photograph (Selfie)" : "Tenant Photo" })),
        ...(isShop ? documents.panCard.map((document) => ({ ...document, relation: "PAN Card" })) : []),
      ];
      const familyDocuments = isResidentialRoom ? familyDocumentRows.flatMap((row) => {
        const person = row.memberIndex === "tenant" ? "Tenant" : `Family Member ${Number(row.memberIndex) + 1}`;
        const kind = FAMILY_DOCUMENT_TYPES.find(([value]) => value === row.kind)?.[1] || "Document";
        const relation = `${person} ${kind}`;
        return (documents[`family_${row.id}`] || []).map((document) => ({ ...document, relation }));
      }) : [];
      await uploadTenantDocuments([...standardDocuments, ...familyDocuments], {
        ...form,
        roomId: selected.unit._id, propertyType: assignmentType, category: selected.unit.category || "", hasWing: Boolean(selected.unit.hasWing && selected.unit.wingName), wingName: selected.unit.wingName || "", floorNo: selected.unit.floorNo || "",
        roomNo: selected.unit.roomNo || "", bedNo: selected.bed.bedNo || "", baseRent: Number(selected.bed.price || 0),
        familyMembers: form.familyMembers ? Number(form.familyMembers) : 0,
        otherFamilyMembers: JSON.stringify((form.otherFamilyMembers || []).slice(0, Math.max(0, (Number(form.familyMembers) || 0) - 1))),
        hasCanteen: assignmentType === "bed" && canteenEnabled ? Boolean(form.hasCanteen) : false,
        canteenPlanType: assignmentType === "bed" && canteenEnabled && form.hasCanteen ? selectedCanteenPlan : "",
        canteenStartDate: assignmentType === "bed" && canteenEnabled && form.hasCanteen ? form.joiningDate : undefined,
        canteenMonthlyAmount: assignmentType === "bed" && canteenEnabled && form.hasCanteen ? Number(form.canteenMonthlyAmount || selectedCanteenMeta.amount || 0) : 0,
        canteenMealPrices: assignmentType === "bed" && canteenEnabled && form.hasCanteen ? {
          breakfast: Number(form.canteenMealPrices.breakfast || 0),
          lunch: Number(form.canteenMealPrices.lunch || 0),
          dinner: Number(form.canteenMealPrices.dinner || 0),
        } : { breakfast: 0, lunch: 0, dinner: 0 },
        canteenIncludedMeals: assignmentType === "bed" && canteenEnabled && form.hasCanteen ? selectedCanteenMeta.meals : [],
        shopName: form.shopName.trim(),
        shopBusiness: form.shopBusiness.trim(),
      });
      setForm(blankForm());
      setDocuments(blankDocuments());
      setFamilyDocumentRows([]);
      setNextFamilyDocumentId(1);
      setStep(0);
      setSelectedIndex(0);
      router.replace("/system/tenants");
    } catch (err) { setError(err.response?.data?.message || "Unable to save tenant admission."); }
    finally { setSaving(false); }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View>;

  return (
    <>
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[styles.topBar, { paddingTop: 10 + insets.top }]}>
        <Pressable onPress={() => step ? setStep(step - 1) : router.back()} style={styles.iconButton}><ArrowLeft size={22} color="#FFF" /></Pressable>
        <View style={styles.topTitle}><Text style={styles.title}>Add tenant</Text><Text style={styles.subtitle}>Step {step + 1} of {STEPS.length} · {STEPS[step]}</Text></View>
      </View>
      <View style={styles.progress}><View style={[styles.progressFill, { width: `${((step + 1) / STEPS.length) * 100}%` }]} /></View>

      <ScrollView style={styles.formScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="none" nestedScrollEnabled automaticallyAdjustKeyboardInsets>
        <View style={styles.formCard}>
        {step === 0 ? <>
          <Text style={styles.sectionTitle}>Personal and unit</Text>
          <Text style={styles.propertyTypeLabel}>Property Type <Text style={styles.requiredMark}>*</Text></Text>
          <View style={styles.typeSegment}>{assignmentTypes.map((type) => {
            const active = assignmentType === type.value;
            const TypeIcon = type.value === "bed" ? BedDouble : type.value === "room" ? Building2 : Tag;
            const shortLabel = type.value === "bed" ? "Hostel" : type.value === "room" ? "Residential Room" : "Commercial Shop";
            const iconColor = type.value === "bed" ? "#6939EE" : type.value === "room" ? "#3977EF" : "#159B79";
            return <Pressable key={type.value} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => selectAssignmentType(type.value)} style={[styles.typeButton, active && styles.typeButtonActive]}>
              <View style={[styles.typeIconBox, type.value === "bed" ? styles.typeIconHostel : type.value === "room" ? styles.typeIconResidential : styles.typeIconCommercial]}><TypeIcon size={20} color={iconColor} strokeWidth={2.2} /></View>
              <Text style={[styles.typeText, active && styles.typeTextActive]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.78}>{shortLabel}</Text>
            </Pressable>;
          })}</View>
          {filteredVacancies.length ? <>
            {isResidentialRoom ? <>
              <FormSelect label="Building" value={currentBuilding} options={residentialBuildingOptions} placeholder="Select Building" error={fieldError("unit")} onChange={(value) => selectFirstVacancy(({ unit }) => String(unit.category || "") === String(value))} />
              <FormSelect label="Wing" value={currentWing} options={residentialWingOptions} placeholder="Select Wing" error={fieldError("unit")} onChange={(value) => selectFirstVacancy(({ unit }) => String(unit.category || "") === String(currentBuilding) && String(unit.wingName || "__none__") === String(value))} />
              <FormSelect label="Floor" value={currentFloor} options={residentialFloorOptions} placeholder="Select Floor" error={fieldError("unit")} onChange={(value) => selectFirstVacancy(({ unit }) => String(unit.category || "") === String(currentBuilding) && String(unit.wingName || "__none__") === String(currentWing) && String(unit.floorNo || "") === String(value))} />
              <FormSelect label="Flat" value={String(selected?.unit?._id || "")} options={residentialFlatOptions} placeholder="Select Flat" error={fieldError("unit")} onChange={(value) => selectFirstVacancy(({ unit }) => String(unit._id) === String(value))} />
            </> : isShop ? <FormSelect label="Shop" value={String(selected?.unit?._id || "")} options={roomOptions} placeholder="Select Shop" error={fieldError("unit")} onChange={(value) => selectFirstVacancy(({ unit }) => String(unit._id) === String(value))} /> : <>
              <FormSelect label="Room" value={String(selected?.unit?._id || "")} options={roomOptions} placeholder="Select Room" error={fieldError("unit")} onChange={(value) => selectFirstVacancy(({ unit }) => String(unit._id) === String(value))} />
              <FormSelect label="Bed No" value={String(selected?.bed?.bedNo || "")} options={bedOptions} placeholder="Select Bed" error={fieldError("unit")} onChange={(value) => selectFirstVacancy(({ unit, bed }) => String(unit._id) === String(selected?.unit?._id) && String(bed?.bedNo || "") === String(value))} />
            </>}
          </> : <View style={styles.unitSetupNotice}><View style={styles.unitSetupCopy}><Text style={styles.unitSetupTitle}>No vacant {isShop ? "shops" : isResidentialRoom ? "rooms" : "beds"} available</Text><Text style={styles.unitSetupHint}>Create one here, then select it for this tenant.</Text>{fieldError("unit") ? <Text style={styles.fieldError}>{fieldError("unit")}</Text> : null}<Pressable onPress={() => { setError(""); setShowAddUnitModal(true); }} style={styles.addUnitInline}><Plus size={16} color="#FFF" /><Text style={styles.addUnitInlineText}>{addUnitLabel}</Text></Pressable></View></View>}
          {needsUnitDetails ? (
            <View style={styles.unitSetupNotice}>
              <View style={styles.unitSetupCopy}>
                <Text style={styles.unitSetupTitle}>Unit details not set yet</Text>
                <Text style={styles.unitSetupHint}>Set property, floor, unit number and rent before continuing.</Text>
              </View>
              <Pressable onPress={() => { setError(""); setShowUnitDetailsModal(true); }} style={styles.setUnitButton}>
                <Text style={styles.setUnitButtonText}>Set unit now</Text>
              </Pressable>
            </View>
          ) : null}
          <Field required label="Name" value={form.name} onBlur={() => touchField("name")} error={fieldError("name")} onChangeText={(value) => setValue("name", value)} placeholder="Tenant name" />
          {isShop ? <Field label="Shop name" value={form.shopName} onChangeText={(value) => setValue("shopName", value)} placeholder="Enter shop name" /> : null}
          <Field required label="Phone number" value={form.phoneNo} onBlur={() => touchField("phoneNo")} error={fieldError("phoneNo")} onChangeText={(value) => setValue("phoneNo", value.replace(/\D/g, "").slice(0, 10))} keyboardType="phone-pad" maxLength={10} placeholder="10-digit mobile number" />
          {!isShop ? <FormDateField label="Date of Birth (optional)" value={form.dob} onChange={(value) => setValue("dob", value)} maximumDate={new Date()} /> : null}
          <FormDateField label="Joining date" value={form.joiningDate} onChange={(value) => { setValue("joiningDate", value); touchField("joiningDate"); }} />
          {fieldError("joiningDate") ? <Text style={styles.fieldError}>{fieldError("joiningDate")}</Text> : null}
          {!isResidentialRoom && !isShop && canteenEnabled ? <>
            <Text style={styles.label}>Canteen facility</Text>
            <View style={styles.segment}>
              {[[true, "Yes"], [false, "No"]].map(([value, label]) => (
                <Pressable key={label} onPress={() => setValue("hasCanteen", value)} style={[styles.segmentButton, form.hasCanteen === value && styles.segmentActive]}>
                  <Text style={[styles.segmentText, form.hasCanteen === value && styles.segmentTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {form.hasCanteen ? (
              <>
                {!canteenSettings?.isConfigured ? (
                  <View style={styles.configWarning}>
                    <Text style={styles.configWarningText}>Canteen settings are not configured yet.</Text>
                    <Pressable onPress={() => router.push({ pathname: "/system/canteen-settings", params: { returnTo: "/system/tenant-admission" } })} style={styles.configButton}>
                      <Text style={styles.configButtonText}>Open canteen settings</Text>
                    </Pressable>
                  </View>
                ) : null}
                <Text style={styles.label}>Canteen billing plan</Text>
                <View style={styles.segment}>
                  {canteenPlans.map((plan) => (
                    <Pressable key={plan} onPress={() => setValue("canteenPlanType", plan)} style={[styles.segmentButton, selectedCanteenPlan === plan && styles.segmentActive]}>
                      <Text style={[styles.segmentText, selectedCanteenPlan === plan && styles.segmentTextActive]}>{CANTEEN_MODE_LABELS[plan] || plan}</Text>
                    </Pressable>
                  ))}
                </View>
                {selectedCanteenPlan === "per_meal" ? (
                  <>
                    <Text style={styles.label}>Individual meal prices (optional)</Text>
                    <Text style={styles.helperText}>Leave blank to use common canteen prices.</Text>
                    {[["breakfast", "Breakfast"], ["lunch", "Lunch"], ["dinner", "Dinner"]].map(([key, label]) => (
                      <Field key={key} label={`${label} price`} value={form.canteenMealPrices[key]} onBlur={() => touchField(`canteenMeal${label}`)} error={fieldError(`canteenMeal${label}`)} onChangeText={(value) => setValue("canteenMealPrices", { ...form.canteenMealPrices, [key]: value.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder={`Common ${label.toLowerCase()} price`} />
                    ))}
                  </>
                ) : (
                  <Field label="Individual monthly canteen amount (optional)" value={form.canteenMonthlyAmount} onBlur={() => touchField("canteenMonthlyAmount")} error={fieldError("canteenMonthlyAmount")} onChangeText={(value) => setValue("canteenMonthlyAmount", value.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder={`Common amount: ${selectedCanteenMeta.amount || 0}`} />
                )}
              </>
            ) : null}
          </> : null}
          {(isResidentialRoom || isShop) && selected ? <View style={styles.unitDetails}>
            <Text style={styles.unitDetailsTitle}>{isShop ? "Selected shop" : "Selected residential room"}</Text>
            <View style={styles.detailGrid}>
              <View style={styles.detailBox}><Text style={styles.detailLabel}>Building</Text><Text style={styles.detailValue}>{selected.unit.category || "-"}</Text></View>
              <View style={styles.detailBox}><Text style={styles.detailLabel}>Wing</Text><Text style={styles.detailValue}>{selected.unit.wingName || "-"}</Text></View>
              <View style={styles.detailBox}><Text style={styles.detailLabel}>Floor</Text><Text style={styles.detailValue}>{selected.unit.floorNo || "-"}</Text></View>
              <View style={styles.detailBox}><Text style={styles.detailLabel}>{isShop ? "Shop" : "Flat"}</Text><Text style={styles.detailValue}>{selected.unit.roomNo || "-"}</Text></View>
              <View style={styles.detailBoxFull}><Text style={styles.detailLabel}>{isShop ? "Shop price" : "Flat / room price"}</Text><Text style={styles.detailValue}>Rs. {Number(selected.bed?.price || 0).toLocaleString("en-IN")} monthly</Text></View>
            </View>
          </View> : null}
          {selected ? <View style={styles.pricePanel}>
            <Text style={styles.label}>{isShop ? "Shop Price (Monthly Rent)" : isResidentialRoom ? "Flat / Room Price (Monthly Rent)" : "Bed Price (Monthly Rent)"}</Text>
            <View style={styles.twoFieldRow}>
              <Pressable onPress={() => { setPriceMode("current"); setPriceMessage(""); }} style={[styles.priceChoice, priceMode === "current" && styles.priceChoiceActive]}><Text style={[styles.priceChoiceText, priceMode === "current" && styles.priceChoiceTextActive]}>Rs. {Number(selected.bed?.price || 0).toLocaleString("en-IN")} · current</Text></Pressable>
              <Pressable onPress={() => { setPriceMode("update"); setNewUnitPrice(String(selected.bed?.price ?? "")); setPriceMessage(""); }} style={[styles.priceChoice, priceMode === "update" && styles.priceChoiceActive]}><Text style={[styles.priceChoiceText, priceMode === "update" && styles.priceChoiceTextActive]}>Update price</Text></Pressable>
            </View>
            {priceMode === "update" ? <>
              <Field label="New monthly price" value={newUnitPrice} onChangeText={(value) => setNewUnitPrice(value.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
              <View style={styles.priceActions}><Pressable onPress={() => { setPriceMode("current"); setNewUnitPrice(""); setPriceMessage(""); }} style={styles.priceCancel}><Text style={styles.priceCancelText}>Cancel</Text></Pressable><Pressable onPress={saveSelectedUnitPrice} disabled={priceSaving} style={[styles.priceSave, priceSaving && styles.disabled]}><Text style={styles.priceSaveText}>{priceSaving ? "Saving…" : "Save price"}</Text></Pressable></View>
            </> : null}
            {priceMessage ? <Text style={[styles.helperText, priceMessage === "Unit price updated." && styles.successText]}>{priceMessage}</Text> : null}
          </View> : null}
        </> : null}

        {step === 1 ? <>
          <Text style={styles.sectionTitle}>Permanent address</Text>
          <Field label="Pincode" value={form.pincode} onBlur={() => touchField("pincode")} error={fieldError("pincode")} onChangeText={(value) => setValue("pincode", value)} keyboardType="number-pad" placeholder="6-digit pincode" />
          {pinLookupStatus === "loading" ? <Text style={styles.helperText}>Fetching city and state from PIN code...</Text> : null}
          {pinLookupStatus === "success" ? <Text style={styles.helperText}>City and state updated from PIN code. You can still edit them.</Text> : null}
          {pinLookupStatus === "error" ? <Text style={styles.error}>Could not fetch city/state for this PIN code. Please enter them manually.</Text> : null}
          <Field label="City" value={form.city} onChangeText={(value) => setValue("city", value)} />
          <Field label="State" value={form.state} onChangeText={(value) => setValue("state", value)} />
          <Field label="Local Address" value={form.address} onChangeText={(value) => setValue("address", value)} multiline placeholder="House, Street, Area" />
          <Field label="House number (optional)" value={form.houseNo} onChangeText={(value) => setValue("houseNo", value)} />
          <Field label="Nearby place (optional)" value={form.nearbyPlace} onChangeText={(value) => setValue("nearbyPlace", value)} />
        </> : null}

        {step === 2 && !isResidentialRoom && !isShop ? <>
          <Text style={styles.sectionTitle}>Emergency contacts</Text>
          <RelationPicker label="First contact relation" value={form.relative1Relation} onChange={(value) => setValue("relative1Relation", value)} />
          <Field label="Name" value={form.relative1Name} onChangeText={(value) => setValue("relative1Name", value)} />
          <Field label="Phone" value={form.relative1Phone} onBlur={() => touchField("relative1Phone")} error={fieldError("relative1Phone")} onChangeText={(value) => setValue("relative1Phone", value.replace(/\D/g, "").slice(0, 10))} keyboardType="phone-pad" maxLength={10} />
          <RelationPicker label="Second contact relation" value={form.relative2Relation} onChange={(value) => setValue("relative2Relation", value)} />
          <Field label="Name" value={form.relative2Name} onChangeText={(value) => setValue("relative2Name", value)} />
          <Field label="Phone" value={form.relative2Phone} onBlur={() => touchField("relative2Phone")} error={fieldError("relative2Phone")} onChangeText={(value) => setValue("relative2Phone", value.replace(/\D/g, "").slice(0, 10))} keyboardType="phone-pad" maxLength={10} />
        </> : null}

        {step === 2 && isResidentialRoom ? <>
          <Text style={styles.sectionTitle}>Residential details</Text>
          <View style={styles.summary}><Text style={styles.summaryLabel}>Flat / room price</Text><Text style={styles.summaryValue}>Rs. {selected?.bed?.price || 0}</Text></View>
          <Text style={styles.helperText}>Building, wing, floor and flat are taken from the vacant room you selected. Change the selected unit in step 1 if needed.</Text>
          {[1, 2].map((number) => {
            const relationKey = `relative${number}Relation`;
            const nameKey = `relative${number}Name`;
            const phoneKey = `relative${number}Phone`;
            return <View key={number} style={styles.relativeCard}>
              <Text style={styles.subsectionTitle}>Relative {number}</Text>
              <RelationPicker label="Relation" value={form[relationKey]} onChange={(value) => setValue(relationKey, value)} />
              <Field label="Name" value={form[nameKey]} onChangeText={(value) => setValue(nameKey, value)} placeholder="Name" />
              <Field label="Phone" value={form[phoneKey]} onBlur={() => touchField(phoneKey)} error={fieldError(phoneKey)} onChangeText={(value) => setValue(phoneKey, value)} keyboardType="phone-pad" placeholder="Phone" />
            </View>;
          })}
        </> : null}

        {step === 2 && isShop ? <>
          <Text style={styles.sectionTitle}>Shop details</Text>
          <View style={styles.summary}><Text style={styles.summaryLabel}>Shop price</Text><Text style={styles.summaryValue}>Rs. {selected?.bed?.price || 0}</Text></View>
          <Text style={styles.helperText}>Building, floor and shop are taken from the vacant shop you selected. Change the selected unit in step 1 if needed.</Text>
        </> : null}

        {step === 3 ? <>
          <Text style={styles.sectionTitle}>{isResidentialRoom ? "Family and work" : isShop ? "Shop work" : "Work or education"}</Text>
          {isResidentialRoom ? <>
            <Field label="No. of Family Members" value={form.familyMembers} onBlur={() => touchField("familyMembers")} error={fieldError("familyMembers")} onChangeText={setFamilyCount} keyboardType="number-pad" placeholder="0" />
            <View style={styles.threeFieldRow}>
              {[["familyMale", "Male"], ["familyFemale", "Female"], ["familyChildren", "Children's"]].map(([key, label]) => <View key={key} style={styles.threeFieldItem}><Field label={label} value={form[key]} onBlur={() => touchField(key)} error={fieldError(key)} onChangeText={(value) => setValue(key, value.replace(/\D/g, "").slice(0, 2))} keyboardType="number-pad" placeholder="0" /></View>)}
            </View>
            {(form.otherFamilyMembers || []).map((member, index) => <View key={`family-${index}`} style={styles.relativeCard}>
              <Text style={styles.subsectionTitle}>Other Family Member {index + 1}</Text>
              <Field label="Name" value={member.name} onChangeText={(value) => setValue("otherFamilyMembers", form.otherFamilyMembers.map((item, itemIndex) => itemIndex === index ? { ...item, name: value } : item))} />
              <View style={styles.twoFieldRow}>
                <View style={styles.twoFieldItem}><Field label="Age" value={member.age} onBlur={() => touchField(`otherFamilyMembers.${index}.age`)} error={fieldError(`otherFamilyMembers.${index}.age`)} onChangeText={(value) => setValue("otherFamilyMembers", form.otherFamilyMembers.map((item, itemIndex) => itemIndex === index ? { ...item, age: value.replace(/\D/g, "").slice(0, 3) } : item))} keyboardType="number-pad" /></View>
                <View style={styles.twoFieldItem}><Field label="Mobile No." value={member.phone} onBlur={() => touchField(`otherFamilyMembers.${index}.phone`)} error={fieldError(`otherFamilyMembers.${index}.phone`)} onChangeText={(value) => { touchField(`otherFamilyMembers.${index}.phone`); setForm((current) => ({ ...current, otherFamilyMembers: current.otherFamilyMembers.map((item, itemIndex) => itemIndex === index ? { ...item, phone: value.replace(/\D/g, "").slice(0, 10) } : item) })); }} keyboardType="phone-pad" /></View>
              </View>
              <Field label="Occupation" value={member.occupation} onChangeText={(value) => setValue("otherFamilyMembers", form.otherFamilyMembers.map((item, itemIndex) => itemIndex === index ? { ...item, occupation: value } : item))} />
            </View>)}
            {[["passportNo", "Passport No (optional)"], ["panCardNo", "PAN Card No"], ["aadhaarCardNo", "Aadhaar Card No"], ["natureOfWork", "Nature Of Work"], ["previousAddress", "Previous Address of Tenant"], ["officeName", "Office Name"], ["officeAddress", "Office Address / Company Address"], ["officeMobileNo", "Office Mobile No"]].map(([key, label]) => <Field key={key} label={label} value={form[key]} onBlur={() => touchField(key)} error={fieldError(key)} onChangeText={(value) => setValue(key, key === "panCardNo" || key === "passportNo" ? value.toUpperCase() : key === "aadhaarCardNo" || key === "officeMobileNo" ? value.replace(/\D/g, "").slice(0, key === "aadhaarCardNo" ? 12 : 10) : value)} keyboardType={key === "officeMobileNo" || key === "aadhaarCardNo" ? "number-pad" : "default"} multiline={key === "previousAddress" || key === "officeAddress"} />)}
          </> : null}
          {isShop ? <Field label="What are you selling/doing in shop" value={form.shopBusiness} onChangeText={(value) => setValue("shopBusiness", value)} multiline placeholder="Grocery, mobile repair, salon, tailoring" /> : <>
            <Field label="Company Address / College" value={form.companyAddress} onChangeText={(value) => setValue("companyAddress", value)} multiline placeholder="Name and address" />
            <FormDateField label="Joining date at company/college" value={form.dateOfJoiningCollege} onChange={(value) => setValue("dateOfJoiningCollege", value)} />
          </>}
        </> : null}

        {step === 4 ? <>
          <Text style={styles.sectionTitle}>Payment and documents</Text>
          <Text style={styles.helperText}>After choosing an image, adjust the crop, then tap Cancel to discard or Done/Choose to use it. Selfies use a square crop.</Text>
          <View style={styles.summary}><Text style={styles.summaryLabel}>Monthly rent</Text><Text style={styles.summaryValue}>Rs. {selected?.bed?.price || 0}</Text></View>
            <Field required label="Deposit amount" value={form.depositAmount} onBlur={() => touchField("depositAmount")} error={fieldError("depositAmount")} onChangeText={(value) => setValue("depositAmount", value)} keyboardType="decimal-pad" placeholder="0" />
          <Text style={styles.label}>Payment cycle</Text>
          <View style={styles.segment}>{[["NOT_PAID", "Normal cycle"], ["ADVANCE_PAID", "Advance cycle"]].map(([value, label]) => <Pressable key={value} onPress={() => setValue("firstRentStatus", value)} style={[styles.segmentButton, form.firstRentStatus === value && styles.segmentActive]}><Text style={[styles.segmentText, form.firstRentStatus === value && styles.segmentTextActive]}>{label}</Text></Pressable>)}</View>
          <View style={styles.cycleHelp}><Text style={styles.cycleHelpText}>• Normal cycle: rent becomes payable after the month completes.</Text><Text style={styles.cycleHelpText}>• Advance cycle: the joining month rent is paid at joining.</Text></View>
          {form.firstRentStatus === "ADVANCE_PAID" ? <><Text style={styles.label}>Payment mode</Text><View style={styles.segment}>{["Cash", "Online"].map((value) => <Pressable key={value} onPress={() => setValue("paymentMode", value)} style={[styles.segmentButton, form.paymentMode === value && styles.segmentActive]}><Text style={[styles.segmentText, form.paymentMode === value && styles.segmentTextActive]}>{value}</Text></Pressable>)}</View></> : null}
          {isResidentialRoom ? <View style={styles.familyDocuments}>
            <Text style={styles.subsectionTitle}>Family member documents</Text>
            <Text style={styles.helperText}>Choose a person and document type for each upload.</Text>
            {familyDocumentRows.map((row) => {
              const key = `family_${row.id}`;
              const familyDocumentList = documents[key] || [];
              const kindLabel = FAMILY_DOCUMENT_TYPES.find(([value]) => value === row.kind)?.[1] || "Aadhaar Card";
              const personLabel = row.memberIndex === "tenant" ? "Tenant" : `Family Member ${Number(row.memberIndex) + 1}`;
              return <View key={row.id} style={styles.familyDocumentRow}>
                <Text style={styles.label}>Person</Text>
                <Pressable onPress={() => setFamilyDocPersonOpen((current) => current === row.id ? "" : row.id)} style={styles.select}><Text style={styles.selectValue}>{personLabel}</Text><ChevronDown size={18} color={colors.muted} /></Pressable>
                {familyDocPersonOpen === row.id ? <View style={styles.options}>{[["tenant", "Tenant"], ...(form.otherFamilyMembers || []).map((_, index) => [String(index), `Family Member ${index + 1}`])].map(([value, label]) => <Pressable key={value} onPress={() => { setFamilyDocumentRows((current) => current.map((item) => item.id === row.id ? { ...item, memberIndex: value } : item)); setFamilyDocPersonOpen(""); }} style={styles.option}><Text style={styles.optionTitle}>{label}</Text></Pressable>)}</View> : null}
                <Text style={styles.label}>Document type</Text>
                <View style={styles.segment}>{FAMILY_DOCUMENT_TYPES.map(([value, label]) => <Pressable key={value} onPress={() => setFamilyDocumentRows((current) => current.map((item) => item.id === row.id ? { ...item, kind: value } : item))} style={[styles.segmentButton, row.kind === value && styles.segmentActive]}><Text style={[styles.segmentText, row.kind === value && styles.segmentTextActive]}>{label}</Text></Pressable>)}</View>
                {familyDocumentList.map((document, index) => <View key={`${row.id}-${index}`} style={styles.documentRow}><Pressable onPress={() => chooseImage(key, index)} style={[styles.documentButton, styles.documentButtonFlex, styles.documentReady]}><Check size={19} color={colors.success} /><Text style={[styles.documentText, styles.documentReadyText]}>{personLabel} {kindLabel} selected</Text></Pressable><Pressable onPress={() => removeDocument(key, index)} style={styles.removeDocument}><Text style={styles.removeDocumentText}>Remove</Text></Pressable></View>)}
                <View style={styles.familyDocumentActions}><Pressable onPress={() => chooseImage(key, familyDocumentList.length)} style={styles.addDocumentButton}><Text style={styles.addDocumentText}>+ Add {personLabel.toLowerCase()} {kindLabel.toLowerCase()}</Text></Pressable><Pressable onPress={() => removeFamilyDocumentRow(row.id)} style={styles.removeDocument}><Text style={styles.removeDocumentText}>Remove row</Text></Pressable></View>
              </View>;
            })}
            <Pressable onPress={addFamilyDocumentRow} style={styles.addDocumentButton}><Text style={styles.addDocumentText}>+ Add document</Text></Pressable>
          </View> : (isShop ? [["selfAadhar", "Self Aadhaar Card"], ["photo", "Tenant Photograph (Selfie)"], ["panCard", "PAN Card"]] : [["selfAadhar", "Self Aadhaar Card"], ["parentAadhar", "Parent Aadhaar Card"], ["photo", "Tenant Photograph (Selfie)"]]).map(([key, label]) => <View key={key}>
            <Text style={styles.label}>{label}</Text>
            {documents[key].map((document, index) => <View key={`${key}-${index}`} style={styles.documentRow}><Pressable onPress={() => chooseImage(key, index)} style={[styles.documentButton, styles.documentButtonFlex, document && styles.documentReady]}><Check size={19} color={colors.success} /><Text style={[styles.documentText, styles.documentReadyText]}>Document {index + 1} selected</Text></Pressable><Pressable onPress={() => removeDocument(key, index)} style={styles.removeDocument}><Text style={styles.removeDocumentText}>Remove</Text></Pressable></View>)}
            <Pressable onPress={() => chooseImage(key, documents[key].length)} style={styles.addDocumentButton}><Text style={styles.addDocumentText}>+ Add another {label.toLowerCase()}</Text></Pressable>
          </View>)}
        </> : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(9, insets.bottom + 6) }]}>
        {step > 0 ? <Pressable onPress={() => { setError(""); setStep(step - 1); }} style={styles.backButton}><ChevronLeft size={20} color={FORM_ACCENT} /><Text style={styles.backButtonText}>Back</Text></Pressable> : <View />}
        {step < STEPS.length - 1 ? <Pressable onPress={nextStep} style={styles.nextButton}><Text style={styles.nextText}>Continue</Text><ChevronRight size={20} color={colors.surface} /></Pressable> : <Pressable onPress={submit} disabled={saving} style={[styles.nextButton, saving && styles.disabled]}>{saving ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.nextText}>Save tenant</Text>}</Pressable>}
      </View>
    </KeyboardAvoidingView>
    <UnitDetailsSetupModal visible={showUnitDetailsModal && needsUnitDetails} unit={selected?.unit} bed={selected?.bed} savedUnits={allUnits} onClose={() => setShowUnitDetailsModal(false)} onSaved={({ unit, bed }) => {
      setAllUnits((current) => [...current.filter((item) => String(item._id) !== String(selected?.unit?._id) && String(item._id) !== String(unit._id)), unit]);
      setVacancies((current) => current.map((item) => String(item.unit?._id) === String(unit._id) && String(item.bed?.bedNo || "") === String(selected?.bed?.bedNo || "") ? { unit, bed } : item));
      setShowUnitDetailsModal(false);
    }} />
    <Modal visible={showAddUnitModal} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setShowAddUnitModal(false)}>
      <SystemAccessProvider source={unitAccess}>
        <UnitFormScreen embedded initialType={assignmentType} onClose={() => setShowAddUnitModal(false)} onSaved={async () => { setShowAddUnitModal(false); setSelectedIndex(0); await loadData(); }} />
      </SystemAccessProvider>
    </Modal>
    {cropRequest ? (
      <WebImageCropper
        sourceUri={cropRequest.uri}
        sourceWidth={cropRequest.width}
        sourceHeight={cropRequest.height}
        aspect={cropRequest.aspect}
        outputName={`${cropRequest.key}.jpg`}
        onCancel={(cropError) => {
          setCropRequest(null);
          if (cropError) setError(cropError.message || "Unable to crop image.");
        }}
        onConfirm={(image) => {
          setDocuments((current) => {
            const next = [...current[cropRequest.key]];
            next[cropRequest.index] = image;
            return { ...current, [cropRequest.key]: next };
          });
          setCropRequest(null);
        }}
      />
    ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F3F6FF" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  topBar: { width: "100%", maxWidth: 680, alignSelf: "center", minHeight: 78, paddingHorizontal: 15, paddingBottom: 10, flexDirection: "row", alignItems: "center", backgroundColor: FORM_ACCENT },
  iconButton: { width: 42, height: 42, marginRight: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.45)", borderRadius: 12, backgroundColor: "rgba(255,255,255,.12)" },
  topTitle: { flex: 1, marginLeft: 4 },
  title: { color: "#FFF", fontSize: 21, fontWeight: "900" },
  subtitle: { marginTop: 3, color: "#EAF0FF", fontSize: 11, fontWeight: "600" },
  progress: { height: 4, backgroundColor: "#DCE5FF" },
  progressFill: { height: 4, backgroundColor: FORM_ACCENT },
  formScroll: { flex: 1 },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24 },
  formCard: { padding: 16, borderWidth: 1, borderColor: "#DCE5FF", borderRadius: 15, backgroundColor: "#FFF" },
  sectionTitle: { marginTop: 8, marginBottom: 4, paddingBottom: 9, color: FORM_ACCENT, fontSize: 16, fontWeight: "900", borderBottomWidth: 1, borderBottomColor: "#DCE5FF" },
  subsectionTitle: { color: colors.text, fontSize: 15, fontWeight: "800" },
  relativeCard: { marginTop: 14, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface },
  threeFieldRow: { flexDirection: "row", gap: 8 },
  threeFieldItem: { flex: 1, minWidth: 0 },
  twoFieldRow: { flexDirection: "row", gap: 8 },
  twoFieldItem: { flex: 1, minWidth: 0 },
  label: { marginTop: 14, marginBottom: 7, color: colors.text, fontSize: 13, fontWeight: "800" },
  requiredMark: { color: colors.danger },
  input: { minHeight: 48, paddingHorizontal: 13, borderWidth: 1, borderColor: "#D6DFF5", borderRadius: 11, backgroundColor: "#FFF", color: colors.text, fontSize: 15 },
  inputError: { borderColor: colors.danger, borderWidth: 1.5 },
  fieldError: { marginTop: 5, color: colors.danger, fontSize: 12, lineHeight: 17, fontWeight: "600" },
  multiline: { height: 82, paddingTop: 13, textAlignVertical: "top" },
  select: { minHeight: 48, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#D6DFF5", borderRadius: 11, backgroundColor: "#FFF" },
  selectValue: { flex: 1, paddingRight: 8, color: colors.text, fontSize: 15, fontWeight: "600" },
  options: { marginTop: 5, overflow: "hidden", borderWidth: 1, borderColor: "#D6DFF5", borderRadius: 11, backgroundColor: "#FFF" },
  option: { minHeight: 46, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#E8ECF6" },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionText: { flex: 1 },
  optionGroupTitle: { paddingHorizontal: 13, paddingTop: 10, paddingBottom: 6, color: colors.text, fontSize: 12, fontWeight: "800", backgroundColor: colors.surfaceSoft },
  optionTitle: { color: colors.text, fontWeight: "600" },
  optionMeta: { marginTop: 3, color: colors.muted, fontSize: 12 },
  unitDetails: { marginTop: 16, padding: 13, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  unitDetailsTitle: { color: colors.text, fontSize: 15, fontWeight: "800" },
  detailGrid: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  detailBox: { flexGrow: 1, flexBasis: "47%", minHeight: 58, padding: 10, borderRadius: 6, backgroundColor: colors.surfaceSoft },
  detailBoxFull: { flexBasis: "100%", minHeight: 58, padding: 10, borderRadius: 6, backgroundColor: colors.primarySoft },
  detailLabel: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  detailValue: { marginTop: 4, color: colors.text, fontSize: 14, fontWeight: "700" },
  pricePanel: { marginTop: 12, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface },
  priceChoice: { flex: 1, minHeight: 42, paddingHorizontal: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  priceChoiceActive: { borderColor: FORM_ACCENT, backgroundColor: "#EEF1FF" },
  priceChoiceText: { color: colors.muted, fontSize: 12, fontWeight: "700", textAlign: "center" },
  priceChoiceTextActive: { color: FORM_ACCENT },
  priceActions: { marginTop: 10, flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  priceCancel: { minHeight: 40, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 7 },
  priceCancelText: { color: colors.muted, fontWeight: "700" },
  priceSave: { minHeight: 40, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: FORM_ACCENT },
  priceSaveText: { color: colors.surface, fontWeight: "800" },
  successText: { color: colors.success },
  unitSetupNotice: { marginTop: 14, padding: 13, flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: colors.primarySoft, borderRadius: 8, backgroundColor: colors.surface },
  unitSetupCopy: { flex: 1, minWidth: 0 },
  unitSetupTitle: { color: colors.text, fontSize: 15, fontWeight: "800" },
  unitSetupHint: { marginTop: 5, color: colors.muted, fontSize: 12, lineHeight: 18 },
  setUnitButton: { minHeight: 42, paddingHorizontal: 13, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: colors.primary },
  setUnitButtonText: { color: colors.surface, fontSize: 13, fontWeight: "800" },
  addUnitInline: { minHeight: 42, alignSelf: "flex-start", marginTop: 12, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 10, backgroundColor: FORM_ACCENT, elevation: 2 },
  addUnitInlineText: { color: "#FFF", fontSize: 13, fontWeight: "900" },
  modalOverlay: { flex: 1, padding: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(17, 27, 42, 0.42)" },
  unitModalHeader: { padding: 16, flexDirection: "row", alignItems: "flex-start", borderBottomWidth: 1, borderBottomColor: colors.border },
  unitModalTitleWrap: { flex: 1, minWidth: 0, paddingRight: 10 },
  unitModalTitle: { color: colors.text, fontSize: 18, fontWeight: "800" },
  unitModalSubtitle: { marginTop: 4, color: colors.muted, fontSize: 12, lineHeight: 18 },
  modalCloseButton: { minHeight: 36, paddingHorizontal: 10, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: colors.surfaceSoft },
  modalCloseText: { color: colors.primary, fontSize: 12, fontWeight: "800" },
  unitModalBody: { paddingHorizontal: 16, paddingBottom: 18 },
  saveUnitButton: { height: 48, marginTop: 18, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: colors.primary },
  saveUnitButtonText: { color: colors.surface, fontWeight: "800" },
  fieldLabel: { marginTop: 16, marginBottom: 7, color: colors.muted, fontSize: 14, fontWeight: "600" },
  categorySelect: { minHeight: 50, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  categorySelectText: { color: colors.text, fontWeight: "600" },
  categoryOptions: { marginTop: 5, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  categoryOption: { minHeight: 44, paddingHorizontal: 13, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: colors.surfaceSoft },
  categoryOptionText: { color: colors.text, fontWeight: "600" },
  categoryActions: { flexDirection: "row", gap: 8, marginTop: 8 },
  categoryAction: { paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: colors.primary, borderRadius: 7, backgroundColor: colors.primarySoft },
  categoryActionText: { color: colors.primary, fontSize: 12, fontWeight: "800" },
  categoryEditor: { flexDirection: "row", gap: 8, marginTop: 8 },
  categoryInput: { flex: 1, minHeight: 46, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 7, color: colors.text, backgroundColor: colors.surface },
  categorySave: { minHeight: 46, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: colors.primary },
  categorySaveText: { color: colors.surface, fontSize: 12, fontWeight: "800" },
  addMeterButton: { minHeight: 42, marginTop: 16, paddingHorizontal: 13, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.primarySoft },
  addMeterText: { color: colors.primary, fontWeight: "800" },
  skipMeterText: { marginTop: 8, color: colors.primary, fontSize: 12, fontWeight: "700", textAlign: "right" },
  unitDetailsError: { marginTop: 12, color: colors.danger, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  savedOptions: { marginTop: 5, overflow: "hidden", borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  savedOption: { minHeight: 42, paddingHorizontal: 13, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: colors.surfaceSoft },
  savedOptionText: { color: colors.text, fontWeight: "600" },
  summary: { height: 56, marginTop: 14, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 7, backgroundColor: colors.primarySoft },
  summaryLabel: { color: colors.muted, fontWeight: "600" },
  summaryValue: { color: colors.primaryDark, fontSize: 17, fontWeight: "700" },
  helperText: { marginTop: 10, color: colors.muted, fontSize: 13, lineHeight: 19 },
  cycleHelp: { marginTop: 8, padding: 10, borderRadius: 7, backgroundColor: colors.primarySoft },
  cycleHelpText: { color: colors.muted, fontSize: 11, lineHeight: 17 },
  configWarning: { marginTop: 12, padding: 12, borderWidth: 1, borderColor: colors.warningSoft, borderRadius: 8, backgroundColor: colors.peach },
  configWarningText: { color: colors.text, fontSize: 13, fontWeight: "700", lineHeight: 18 },
  configButton: { height: 42, marginTop: 10, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: FORM_ACCENT },
  configButtonText: { color: colors.surface, fontSize: 13, fontWeight: "800" },
  segment: { height: 48, padding: 3, flexDirection: "row", borderRadius: 7, backgroundColor: colors.border },
  propertyTypeLabel: { marginTop: 14, marginBottom: 9, color: colors.text, fontSize: 13, fontWeight: "800" },
  typeSegment: { flexDirection: "row", flexWrap: "nowrap", justifyContent: "space-between", gap: 8 },
  typeButton: { flex: 1, minWidth: 0, height: 95, flexShrink: 1, padding: 7, alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderColor: "#D6DFEF", borderRadius: 14, backgroundColor: "#FFF" },
  typeButtonActive: { borderWidth: 2, borderColor: "#6939EE", backgroundColor: "#FBF9FF", elevation: 4, shadowColor: "#6939EE", shadowOpacity: 0.18, shadowRadius: 7, shadowOffset: { width: 0, height: 3 } },
  typeIconBox: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 11 },
  typeIconHostel: { backgroundColor: "#EEE8FF" },
  typeIconResidential: { backgroundColor: "#E6F0FF" },
  typeIconCommercial: { backgroundColor: "#DDF5EF" },
  typeText: { color: "#26365A", fontSize: 10, fontWeight: "800", lineHeight: 14, textAlign: "center" },
  typeTextActive: { color: "#26365A" },
  segmentButton: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 5 },
  segmentActive: { backgroundColor: colors.surface },
  segmentText: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  segmentTextActive: { color: colors.primary },
  documentButton: { height: 48, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface },
  documentRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  documentButtonFlex: { flex: 1 },
  removeDocument: { paddingHorizontal: 8 },
  removeDocumentText: { color: colors.danger, fontWeight: "700" },
  addDocumentButton: { height: 42, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: colors.primary, borderRadius: 7, marginBottom: 14 },
  addDocumentText: { color: colors.primary, fontWeight: "700" },
  documentReady: { borderColor: colors.successSoft, backgroundColor: colors.successSoft },
  documentText: { color: colors.primary, fontWeight: "700" },
  documentReadyText: { color: colors.success },
  familyDocuments: { marginTop: 14, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface },
  familyDocumentRow: { marginTop: 12, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.background },
  familyDocumentActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  error: { marginTop: 16, color: colors.danger },
  footer: { minHeight: 68, paddingHorizontal: 16, paddingTop: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#DCE5FF", backgroundColor: "#FFF" },
  backButton: { height: 48, minWidth: 120, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderWidth: 1, borderColor: "#CBD6F0", borderRadius: 11, backgroundColor: "#FFF" },
  backButtonText: { color: FORM_ACCENT, fontWeight: "800" },
  nextButton: { height: 48, minWidth: 145, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 11, backgroundColor: FORM_ACCENT, elevation: 2 },
  nextText: { color: "#FFF", fontWeight: "900" },
  disabled: { opacity: 0.5 },
});
