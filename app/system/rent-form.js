import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, CreditCard, FileText, Plus, Utensils, Zap } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import FormDateField, { toDateValue } from "../../src/components/FormDateField";
import { addTenantRent, getTenant, getTenantRentDue, getTenantRentQuote } from "../../src/api/tenantApi";
import { formatTenantUnit } from "../../src/utils/unitLabels";
import { systemColors as colors } from "../../src/theme/systemTheme";

const RENT_ACCENT = "#1768CE";
const NAVY = "#102B5C";

function localDateValue(date = new Date()) {
  return toDateValue(date);
}

function parseDateValue(value) {
  const raw = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const parsed = new Date(`${raw}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function monthKey(date) {
  return `${date.toLocaleString("en-US", { month: "short" })}-${String(date.getFullYear()).slice(-2)}`;
}

function shiftMonth(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function dateFromMonthKey(value) {
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(match[1]);
  return new Date(2000 + Number(match[2]), month, 1);
}

function formatBreakdownLine(item) {
  if (!item) return "";
  if (typeof item === "string") return item;
  const amount = Number(item.amount || 0);
  const suffix = amount > 0 ? ` Rs. ${amount.toLocaleString("en-IN")}` : "";
  return `${item.label || "Light bill"}${suffix}`;
}

function isLightBillIncluded(quote) {
  return quote?.lightBill?.mode === "owner_only";
}

export default function RentFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, returnTo = "/system/tenants", month: requestedMonthParam } = useLocalSearchParams();
  const requestedMonth = Array.isArray(requestedMonthParam) ? requestedMonthParam[0] : requestedMonthParam;
  const [tenant, setTenant] = useState(null);
  const [due, setDue] = useState({ totalDue: 0, dueMonths: [] });
  const [selectedMonth, setSelectedMonth] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [amount, setAmount] = useState("");
  const [canteenAmount, setCanteenAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(localDateValue());
  const [paymentMode, setPaymentMode] = useState("Cash");
  const [rentUpdateMode, setRentUpdateMode] = useState("add");
  const [utr, setUtr] = useState("");
  const [note, setNote] = useState("");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [monthlyDiscount, setMonthlyDiscount] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [quote, setQuote] = useState(null);

  const loadTenant = useCallback(async () => {
    try {
      setRentUpdateMode("add");
      const [data, dueData] = await Promise.all([getTenant(id), getTenantRentDue(id)]);
      setTenant(data);
      setDue(dueData);
      const requestedDate = dateFromMonthKey(requestedMonth);
      if (requestedDate) {
        const requestedDue = dueData.dueMonths?.find((item) => item.month === requestedMonth);
        const rentEntry = (data.rents || []).find((rent) => rent.month === requestedMonth);
        const paid = Number(requestedDue?.paid ?? rentEntry?.rentAmount ?? 0);
        const expectedAmount = Number(requestedDue?.expected ?? data.baseRent ?? 0);
        const outstanding = requestedDue?.outstanding ?? Math.max(expectedAmount - paid, 0);
        setSelectedMonth(requestedDate);
        setRentUpdateMode("add");
        setAmount(String(outstanding || ""));
        return;
      }
      const firstDue = dueData.dueMonths?.[0];
      const dueDate = dateFromMonthKey(firstDue?.month);
      if (firstDue && dueDate) {
        setSelectedMonth(dueDate);
        setRentUpdateMode("add");
        setAmount(String(firstDue.outstanding || ""));
      } else {
        const currentKey = monthKey(new Date());
        const paid = Number((data.rents || []).find((rent) => rent.month === currentKey)?.rentAmount || 0);
        setAmount(String(Math.max(Number(data.baseRent || 0) - paid, 0) || ""));
      }
    }
    catch (err) {
      const serverDetail = err.response?.data?.error;
      setError(serverDetail ? `${err.response?.data?.message || "Unable to load tenant"}: ${serverDetail}` : (err.response?.data?.message || "Unable to load tenant."));
    }
    finally { setLoading(false); }
  }, [id, requestedMonth]);
  useFocusEffect(useCallback(() => { loadTenant(); }, [loadTenant]));

  const key = monthKey(selectedMonth);
  const hasCanteen = tenant?.hasCanteen === true || String(tenant?.canteen || "").toLowerCase() === "yes";
  const selectedDue = useMemo(() => (due.dueMonths || []).find((month) => month.month === key), [due.dueMonths, key]);
  const existingPaid = useMemo(() => Number(selectedDue?.paid ?? (tenant?.rents || []).find((rent) => rent.month === key)?.rentAmount ?? 0), [key, selectedDue?.paid, tenant]);
  const savedDiscount = Number(quote?.discount ?? (tenant?.rents || []).find((rent) => rent.month === key)?.discountAmount ?? 0);
  const appliedDiscount = Math.max(0, Number(monthlyDiscount || savedDiscount || 0));
  const actualRent = Number(quote?.expected ?? selectedDue?.expected ?? tenant?.baseRent ?? 0) + savedDiscount;
  const expected = Math.max(0, actualRent - appliedDiscount);
  const balance = Math.max(expected - existingPaid, 0);
  const canteenExpected = Number(quote?.canteen?.expected || 0);
  const canteenPaid = Number(quote?.canteen?.paid || 0);
  const canteenBalance = Math.max(canteenExpected - canteenPaid, 0);
  const lightBillExpected = Number(quote?.lightBill?.expected || 0);
  const lightBillPaid = Number(quote?.lightBill?.paid || 0);
  const lightBillBalance = Math.max(lightBillExpected - lightBillPaid, 0);
  const totalExpected = expected + canteenExpected + lightBillExpected;
  const totalPaid = Number(quote?.totalPaid ?? existingPaid + canteenPaid + lightBillPaid);
  const totalBalance = Math.max(balance + canteenBalance + lightBillBalance, 0);
  const selectedRentEntry = useMemo(() => (tenant?.rents || []).find((rent) => rent.month === key), [key, tenant]);
  const previousPayments = useMemo(() => {
    if (!selectedRentEntry) return [];
    if (Array.isArray(selectedRentEntry.payments) && selectedRentEntry.payments.length) return selectedRentEntry.payments;
    return selectedRentEntry.rentAmount > 0 ? [{ amount: selectedRentEntry.rentAmount, date: selectedRentEntry.date, paymentMode: selectedRentEntry.paymentMode }] : [];
  }, [selectedRentEntry]);

  useEffect(() => {
    if (!id || !tenant) return;
    let active = true;
    getTenantRentQuote(id, key).then((data) => {
      if (!active) return;
      setQuote(data);
      setAmount(String(Math.max(Number(data.balance ?? 0), 0) || ""));
      setCanteenAmount(String(Math.max(Number(data.canteen?.balance ?? 0), 0) || ""));
    }).catch((err) => {
      if (!active) return;
      setQuote(null);
      const serverDetail = err.response?.data?.error;
      setError(serverDetail ? `${err.response?.data?.message || "Unable to calculate rent"}: ${serverDetail}` : (err.response?.data?.message || "Unable to calculate tenant rent due."));
    });
    return () => { active = false; };
  }, [existingPaid, id, key, selectedDue, tenant]);

  useEffect(() => {
    const rentEntry = (tenant?.rents || []).find((rent) => rent.month === key);
    setMonthlyDiscount(String(Math.max(0, Number(rentEntry?.discountAmount || 0)) || ""));
  }, [key, tenant]);

  function changeMonth(amountToShift) {
    const next = shiftMonth(selectedMonth, amountToShift);
    setSelectedMonth(next);
    setQuote(null);
    setAmount("");
  }

  function selectDueMonth(dueMonth) {
    const date = dateFromMonthKey(dueMonth.month);
    if (!date) return;
    setSelectedMonth(date);
    setAmount(String(dueMonth.outstanding || ""));
    setError("");
  }

  function updateMonthlyDiscount(value) {
    setMonthlyDiscount(value);
    const nextDiscount = Math.max(0, Number(value || 0));
    const nextRentBalance = Math.max(0, actualRent - nextDiscount - existingPaid);
    setAmount(nextRentBalance > 0 ? String(nextRentBalance) : "");
  }

  function addLightBillForTenant() {
    if (!tenant?.roomId) {
      setError("This tenant is not linked to a unit yet.");
      return;
    }
    router.push({
      pathname: "/tenant-profile-light-bill",
      params: {
        billingMonth: key,
        unitId: String(tenant.roomId),
        propertyType: tenant.propertyType || "bed",
        returnTo: "/tenant-profile-payment",
        tenantId: String(id),
        rentReturnTo: String(returnTo),
      },
    });
  }

  const goBack = useCallback(() => {
    router.replace(String(returnTo || "/system/tenants"));
  }, [returnTo, router]);

  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [goBack]));

  async function saveRent() {
    const rentValue = Number(amount || 0);
    const canteenValue = Number(canteenAmount || 0);
    const value = rentValue + canteenValue;
    if (!Number.isFinite(rentValue) || rentValue < 0 || !Number.isFinite(canteenValue) || canteenValue < 0 || value <= 0) return setError("Enter a valid rent or canteen payment amount greater than zero.");
    if (canteenValue > canteenBalance) return setError(`Canteen payment cannot exceed the current balance of Rs. ${canteenBalance.toLocaleString("en-IN")}.`);
    if (canteenValue > 0 && rentValue < balance) return setError("Pay the remaining rent first. The system applies payments to rent before canteen dues.");
    if (canteenValue > 0 && rentUpdateMode === "replace") return setError("Choose Add to existing when recording a canteen payment.");
    const selectedPaymentDate = parseDateValue(paymentDate);
    if (!selectedPaymentDate) return setError("Select a valid payment date.");
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);
    if (selectedPaymentDate > todayEnd) return setError("Payment date cannot be in the future.");
    const safeReceiptUrl = receiptUrl.trim();
    if (safeReceiptUrl && !/^https?:\/\/\S+$/i.test(safeReceiptUrl)) {
      return setError("Receipt URL must start with http:// or https://.");
    }
    try {
      setSaving(true); setError("");
      const updatedTenant = await addTenantRent(id, {
        rentAmount: value,
        month: key,
        date: paymentDate,
        paymentDate,
        paymentMode,
        rentUpdateMode,
        discountAmount: appliedDiscount,
        expectedRent: expected + (rentUpdateMode === "add" ? existingPaid : 0),
        canteenApplied: tenant?.hasCanteen === true || String(tenant?.canteen || "").toLowerCase() === "yes" ? "yes" : "no",
        utr: paymentMode === "Online" ? utr.trim() : "",
        note: note.trim(),
        receiptUrl: safeReceiptUrl,
      });
      const rent = (updatedTenant.rents || []).find((entry) => entry.month === key);
      const index = Math.max((rent?.payments || []).length - 1, 0);
      router.replace({ pathname: "/tenant-profile-receipt", params: { id, rentId: rent?._id, paymentIndex: index, returnTo } });
    } catch (err) { setError(err.response?.data?.message || "Unable to record rent payment."); }
    finally { setSaving(false); }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator size="large" color={RENT_ACCENT} /></View>;

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.pageScroll} contentContainerStyle={styles.pageScrollContent} keyboardShouldPersistTaps="handled">
      <View style={[styles.header, { paddingTop: 10 + insets.top }]}>
        <Pressable onPress={goBack} style={styles.iconButton}><ArrowLeft size={22} color={NAVY} /></Pressable>
        <View style={styles.headerCopy}><Text style={styles.eyebrow}>TENANT MANAGEMENT</Text><Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>Add rent</Text><Text style={styles.headerHint}>Record rent, canteen, and light bill payment</Text></View>
      </View>
      <View style={styles.subtitle}><View style={styles.tenantAvatar}><Text style={styles.tenantInitial}>{String(tenant?.name || "T").trim().charAt(0).toUpperCase()}</Text></View><View style={{flex:1,minWidth:0}}><Text style={styles.tenantName} numberOfLines={1}>{tenant?.name}</Text><Text style={styles.tenantUnit} numberOfLines={1}>{formatTenantUnit(tenant || {})}</Text></View><View style={styles.monthBadge}><CalendarDays size={15} color={RENT_ACCENT}/><Text style={styles.monthBadgeText}>{selectedMonth.toLocaleString("en-IN", { month: "short", year: "numeric" })}</Text></View></View>
      <View style={styles.content}>

      <View style={styles.paymentHero}><View style={styles.paymentHeroIcon}><CreditCard size={25} color="#FFF"/></View><View style={{flex:1}}><Text style={styles.paymentHeroTitle}>Record payment</Text><Text style={styles.paymentHeroHint}>Review this month’s rent and any applicable services.</Text></View><View style={styles.paymentHeroArt}><FileText size={39} color="#9ABCF4"/></View></View>

      <View style={[styles.duePanel, !due.totalDue && styles.duePanelClear]}>
        <View style={styles.dueHeader}>
          <View><Text style={[styles.dueTitle, !due.totalDue && styles.dueClearText]}>{due.totalDue ? "Select a due month" : "No previous rent due"}</Text><Text style={styles.dueHint}>{due.totalDue ? "Tap the month this payment should clear" : "You can record the current or an advance month"}</Text></View>
          <Text style={[styles.dueTotal, !due.totalDue && styles.dueClearText]}>{due.totalDue ? `Rs. ${Number(due.totalDue).toLocaleString("en-IN")}` : "Clear"}</Text>
        </View>
        {due.dueMonths?.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dueMonths}>
            {due.dueMonths.map((dueMonth) => {
              const selected = dueMonth.month === key;
              return (
                <Pressable key={dueMonth.month} onPress={() => selectDueMonth(dueMonth)} style={[styles.dueMonth, selected && styles.dueMonthSelected]}>
                  <Text style={[styles.dueMonthName, selected && styles.dueMonthSelectedText]}>{dueMonth.month}</Text>
                  <Text style={[styles.dueMonthAmount, selected && styles.dueMonthSelectedText]}>Rs. {Number(dueMonth.outstanding).toLocaleString("en-IN")} due</Text>
                  <Text style={[styles.dueMonthMeta, selected && styles.dueMonthSelectedMeta]}>Paid Rs. {Number(dueMonth.paid).toLocaleString("en-IN")} / {Number(dueMonth.expected).toLocaleString("en-IN")}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      <Text style={styles.label}>Rent month</Text>
      <View style={styles.monthPicker}>
        <Pressable onPress={() => changeMonth(-1)} style={styles.monthButton}><ChevronLeft size={21} color={RENT_ACCENT} /></Pressable>
        <View style={styles.monthCenter}><Text style={styles.monthText}>{selectedMonth.toLocaleString("en-IN", { month: "long", year: "numeric" })}</Text></View>
        <Pressable onPress={() => changeMonth(1)} style={styles.monthButton}><ChevronRight size={21} color={RENT_ACCENT} /></Pressable>
      </View>

      <View style={styles.summaryCard}>
        <Text style={styles.summaryTitle}>Payment split</Text>
        {isLightBillIncluded(quote) ? (
          <View style={styles.infoBanner}>
            <Text style={styles.infoBannerText}>Light bill is included in rent for this tenant, so no separate electricity amount is added here.</Text>
          </View>
        ) : null}
        <View style={styles.splitRow}>
          <View style={styles.splitHeading}><View style={[styles.splitIcon,styles.rentIcon]}><CreditCard size={16} color={RENT_ACCENT}/></View><Text style={styles.splitLabel}>Rent</Text></View>
          <Text style={styles.discountMeta}>Actual rent: Rs. {Number(actualRent).toLocaleString("en-IN")}</Text>
          {appliedDiscount > 0 ? <Text style={styles.discountMeta}>Monthly discount applied: - Rs. {Number(appliedDiscount).toLocaleString("en-IN")}</Text> : null}
          <Text style={styles.discountMeta}>Current rent payable: Rs. {Number(expected).toLocaleString("en-IN")}</Text>
          <Text style={styles.splitValue}>Rs. {Number(expected).toLocaleString("en-IN")}</Text>
          <Text style={styles.splitMeta}>Paid Rs. {Number(existingPaid).toLocaleString("en-IN")} | Due Rs. {Number(balance).toLocaleString("en-IN")}</Text>
        </View>
        {quote?.canteen?.applicable || canteenExpected > 0 ? (
          <View style={styles.splitRow}>
            <View style={styles.splitHeading}><View style={[styles.splitIcon,styles.canteenIcon]}><Utensils size={16} color="#15945A"/></View><Text style={styles.splitLabel}>Canteen</Text></View>
            <Text style={styles.splitValue}>Rs. {Number(canteenExpected).toLocaleString("en-IN")}</Text>
            <Text style={styles.splitMeta}>Paid Rs. {Number(canteenPaid).toLocaleString("en-IN")} | Due Rs. {Number(canteenBalance).toLocaleString("en-IN")}</Text>
            {quote?.canteen?.mealCounts ? (
              <Text style={styles.splitMeta}>
                Breakfast {quote.canteen.mealCounts.breakfast || 0} | Lunch {quote.canteen.mealCounts.lunch || 0} | Dinner {quote.canteen.mealCounts.dinner || 0}
                {quote.canteen.presentDays ? ` | Charged ${quote.canteen.presentDays}/${quote.canteen.daysInMonth} days` : ""}
              </Text>
            ) : null}
          </View>
        ) : null}
        {quote?.lightBill?.applicable || lightBillExpected > 0 ? (
          <View style={styles.splitRow}>
            <View style={styles.splitHeading}><View style={[styles.splitIcon,styles.lightIcon]}><Zap size={16} color="#D99100"/></View><Text style={styles.splitLabel}>Light bill</Text></View>
            <Text style={styles.splitValue}>Rs. {Number(lightBillExpected).toLocaleString("en-IN")}</Text>
            <Text style={styles.splitMeta}>Paid Rs. {Number(lightBillPaid).toLocaleString("en-IN")} | Due Rs. {Number(lightBillBalance).toLocaleString("en-IN")}</Text>
            {quote?.lightBill?.modeLabel ? <Text style={styles.splitMeta}>{quote.lightBill.modeLabel}</Text> : null}
            {Array.isArray(quote?.lightBill?.breakdown) && quote.lightBill.breakdown.length ? (
              <Text style={styles.splitMeta}>{quote.lightBill.breakdown.slice(0, 2).map(formatBreakdownLine).filter(Boolean).join(" | ")}</Text>
            ) : null}
          </View>
        ) : null}
        {!quote?.lightBill?.applicable && !isLightBillIncluded(quote) ? (
          <Pressable onPress={addLightBillForTenant} style={styles.addLightBillButton}>
            <Plus size={17} color={RENT_ACCENT} />
            <Text style={styles.addLightBillText}>Add light bill for this tenant</Text>
          </Pressable>
        ) : null}
        <View style={styles.totalRow}>
          <View>
            <Text style={styles.summaryLabel}>Total payable</Text>
            <Text style={styles.summaryValue}>Rs. {Number(totalExpected).toLocaleString("en-IN")}</Text>
          </View>
          <View>
            <Text style={styles.summaryLabel}>Total paid</Text>
            <Text style={styles.summaryValue}>Rs. {Number(totalPaid).toLocaleString("en-IN")}</Text>
          </View>
          <View>
            <Text style={styles.summaryLabel}>Balance</Text>
            <Text style={styles.summaryValue}>Rs. {Number(totalBalance).toLocaleString("en-IN")}</Text>
          </View>
        </View>
      </View>

      <View style={styles.formCard}><View style={styles.formHeading}><View style={styles.formHeadingIcon}><CreditCard size={19} color={RENT_ACCENT}/></View><View><Text style={styles.formTitle}>Payment details</Text><Text style={styles.formHint}>Add each amount to the matching charge.</Text></View></View>
      <Text style={styles.label}>Monthly discount (optional)</Text>
      <TextInput value={monthlyDiscount} onChangeText={updateMonthlyDiscount} keyboardType="numeric" placeholder="Enter discount amount" style={styles.input} />

      <Text style={styles.label}>Update type</Text>
      <View style={styles.updateTypeCard}>
        <View style={styles.updateTypeOptions}>{[["add", "Add to existing"], ["replace", "Edit rent payment"]].map(([mode, label]) => <Pressable key={mode} onPress={() => setRentUpdateMode(mode)} style={[styles.updateTypeOption, rentUpdateMode === mode && styles.updateTypeOptionActive]}><Text style={[styles.updateTypeText, rentUpdateMode === mode && styles.updateTypeTextActive]}>{label}</Text></Pressable>)}</View>
        <Text style={styles.updateTypeHint}>{rentUpdateMode === "add" ? "This amount will be added to payments already recorded for this month." : "This amount will replace the rent payment total already recorded for this month."}</Text>
      </View>

      <Text style={styles.label}>Rent payment amount</Text>
      <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder={balance ? String(balance) : "Enter rent amount"} style={styles.input} />
      {hasCanteen ? <><Text style={styles.label}>Canteen payment amount</Text><TextInput value={canteenAmount} onChangeText={setCanteenAmount} keyboardType="numeric" placeholder={canteenBalance ? String(canteenBalance) : "0"} style={styles.input} /><Text style={styles.fieldHint}>Canteen balance for {selectedMonth.toLocaleString("en-IN", { month: "long", year: "numeric" })}: Rs. {canteenBalance.toLocaleString("en-IN")}. Rent is applied first.</Text></> : null}
      <View style={styles.paymentTotal}><Text style={styles.paymentTotalLabel}>Total payment</Text><Text style={styles.paymentTotalValue}>Rs. {(Number(amount || 0) + Number(canteenAmount || 0)).toLocaleString("en-IN")}</Text></View>

      <FormDateField label="Payment date" value={paymentDate} onChange={setPaymentDate} maximumDate={new Date()} />

      <Text style={styles.label}>Payment mode</Text>
      <View style={styles.segment}>{["Cash", "Online"].map((mode) => <Pressable key={mode} onPress={() => setPaymentMode(mode)} style={[styles.segmentButton, paymentMode === mode && styles.segmentActive]}><Text style={[styles.segmentText, paymentMode === mode && styles.segmentTextActive]}>{mode}</Text></Pressable>)}</View>

      {paymentMode === "Online" ? <><Text style={styles.label}>UTR/reference number (optional)</Text><TextInput value={utr} onChangeText={setUtr} placeholder="Payment reference" style={styles.input} /></> : null}
      <Text style={styles.label}>Note (optional)</Text>
      <TextInput value={note} onChangeText={setNote} placeholder="Payment note" multiline style={[styles.input, styles.multiline]} />
      <Text style={styles.label}>Receipt URL (optional)</Text>
      <TextInput value={receiptUrl} onChangeText={setReceiptUrl} autoCapitalize="none" keyboardType="url" placeholder="https://..." style={styles.input} />
      </View>

      {previousPayments.length ? <View style={styles.previousReceipts}><Text style={styles.previousReceiptsTitle}>Previous receipts for {key}</Text>{previousPayments.map((payment, index) => <Pressable key={payment._id || `${payment.date}-${index}`} onPress={() => router.push({ pathname: "/system/payment-receipt", params: { id, rentId: selectedRentEntry._id, paymentIndex: index, returnTo: "/system/rent-form", returnTenantId: id, returnMonth: key, returnRentReturnTo: returnTo } })} style={styles.previousReceiptButton}><FileText size={18} color={RENT_ACCENT} /><Text style={styles.previousReceiptText}>Receipt {index + 1} · Rs. {Number(payment.amount ?? payment.rentAmount ?? 0).toLocaleString("en-IN")}</Text></Pressable>)}</View> : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable onPress={saveRent} disabled={saving} style={[styles.saveButton, saving && styles.disabled]}>{saving ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.saveText}>Record payment</Text>}</Pressable>
      </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F1F5FD" },
  pageScroll: { flex: 1 },
  pageScrollContent: { flexGrow: 1, paddingBottom: 12 },
  content: { width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40, gap: 12 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: { width: "100%", minHeight: 88, paddingHorizontal: 17, paddingVertical: 12, flexDirection: "row", flexWrap: "nowrap", alignItems: "center", backgroundColor: "#FFF", borderBottomWidth: 1, borderBottomColor: "#E2E9F4" },
  iconButton: { width: 44, height: 44, marginRight: 11, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#DCE5F2", borderRadius: 14, backgroundColor: "#FFF" },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: { marginBottom: 2, color: RENT_ACCENT, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  title: { color: NAVY, fontSize: 23, fontWeight: "900" },
  headerHint: { marginTop: 3, color: colors.muted, fontSize: 11, fontWeight: "600" },
  subtitle: { minHeight: 70, marginHorizontal: 16, marginTop: 12, marginBottom: 0, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: "#DCE5F2", borderRadius: 16, backgroundColor: "#FFF" },
  tenantAvatar: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "#E6F0FF" },
  tenantInitial: { color: RENT_ACCENT, fontSize: 18, fontWeight: "900" },
  tenantName: { color: NAVY, fontSize: 14, fontWeight: "800" },
  tenantUnit: { marginTop: 3, color: colors.muted, fontSize: 11 },
  monthBadge: { minHeight: 34, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, borderRadius: 11, backgroundColor: "#EEF4FF" },
  monthBadgeText: { color: RENT_ACCENT, fontSize: 10, fontWeight: "800" },
  paymentHero: { minHeight: 106, paddingHorizontal: 14, paddingVertical: 13, flexDirection: "row", alignItems: "center", gap: 11, overflow: "hidden", borderWidth: 1, borderColor: "#D7E5FF", borderRadius: 18, backgroundColor: "#E8F1FF" },
  paymentHeroIcon: { width: 54, height: 54, alignItems: "center", justifyContent: "center", borderRadius: 28, backgroundColor: RENT_ACCENT },
  paymentHeroTitle: { color: NAVY, fontSize: 19, fontWeight: "900" },
  paymentHeroHint: { marginTop: 4, color: colors.muted, fontSize: 11, lineHeight: 16 },
  paymentHeroArt: { width: 54, height: 65, alignItems: "center", justifyContent: "center", borderRadius: 17, backgroundColor: "rgba(255,255,255,.65)" },
  duePanel: { marginTop: 0, padding: 15, borderWidth: 1, borderColor: "#DCE5F2", borderRadius: 17, backgroundColor: "#FFF", elevation: 2 },
  duePanelClear: { borderColor: "#DCE5F2", backgroundColor: "#FFF" },
  dueHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dueTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  dueHint: { marginTop: 3, color: colors.muted, fontSize: 10 },
  dueTotal: { marginLeft: 10, color: RENT_ACCENT, fontSize: 16, fontWeight: "900" },
  dueClearText: { color: colors.success },
  dueMonths: { paddingTop: 11, gap: 8 },
  dueMonth: { minWidth: 138, padding: 11, borderWidth: 1, borderColor: "#DCE5F2", borderRadius: 12, backgroundColor: "#F7FAFF" },
  dueMonthSelected: { borderColor: RENT_ACCENT, backgroundColor: RENT_ACCENT },
  dueMonthName: { color: colors.danger, fontSize: 13, fontWeight: "700" },
  dueMonthAmount: { marginTop: 5, color: colors.danger, fontSize: 12, fontWeight: "700" },
  dueMonthMeta: { marginTop: 4, color: colors.muted, fontSize: 9 },
  dueMonthSelectedText: { color: colors.surface },
  dueMonthSelectedMeta: { color: "#EAF0FF" },
  label: { marginTop: 16, marginBottom: 7, color: colors.text, fontSize: 13, fontWeight: "800" },
  input: { height: 50, paddingHorizontal: 14, borderWidth: 1, borderColor: "#D6DFF5", borderRadius: 11, backgroundColor: "#FFF", color: colors.text, fontSize: 15 },
  multiline: { height: 76, paddingTop: 13, textAlignVertical: "top" },
  monthPicker: { height: 52, flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#D6DFF5", borderRadius: 11, backgroundColor: "#FFF" },
  monthButton: { width: 48, height: 50, alignItems: "center", justifyContent: "center" },
  monthCenter: { flex: 1, alignItems: "center" },
  monthText: { color: colors.text, fontSize: 16, fontWeight: "800" },
  summaryCard: { marginTop: 0, padding: 15, borderWidth: 1, borderColor: "#DCE5F2", borderRadius: 17, backgroundColor: "#FFF", elevation: 2 },
  summaryTitle: { color: NAVY, fontSize: 18, fontWeight: "900" },
  infoBanner: { marginTop: 10, padding: 10, borderRadius: 7, backgroundColor: "#EEF4FF" },
  infoBannerText: { color: "#2459D3", fontSize: 12, fontWeight: "700" },
  splitRow: { marginTop: 10, padding: 12, borderWidth: 1, borderColor: "#E1E9F4", borderRadius: 13, backgroundColor: "#F8FAFE" },
  splitHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  splitIcon: { width: 29, height: 29, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  rentIcon: { backgroundColor: "#E6F0FF" },
  canteenIcon: { backgroundColor: "#E4F8EE" },
  lightIcon: { backgroundColor: "#FFF4D7" },
  splitLabel: { color: colors.text, fontSize: 13, fontWeight: "800" },
  splitValue: { marginTop: 3, color: RENT_ACCENT, fontSize: 18, fontWeight: "900" },
  splitMeta: { marginTop: 3, color: colors.muted, fontSize: 11, fontWeight: "700" },
  discountMeta: { marginTop: 3, color: colors.muted, fontSize: 11, fontWeight: "700" },
  previousReceipts: { marginTop: 18, padding: 12, borderWidth: 1, borderColor: "#DCE5FF", borderRadius: 13, backgroundColor: "#FFF" },
  previousReceiptsTitle: { color: colors.text, fontSize: 14, fontWeight: "800" },
  previousReceiptButton: { minHeight: 44, marginTop: 9, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, backgroundColor: "#F0F3FF" },
  previousReceiptText: { color: colors.primaryDark, fontSize: 12, fontWeight: "700" },
  addLightBillButton: { minHeight: 44, marginTop: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: 1, borderColor: RENT_ACCENT, borderRadius: 11, backgroundColor: "#FFF" },
  addLightBillText: { color: RENT_ACCENT, fontSize: 13, fontWeight: "800" },
  totalRow: { marginTop: 12, padding: 11, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8, borderRadius: 12, backgroundColor: "#EEF4FF" },
  summaryLabel: { color: colors.muted, fontSize: 11 },
  summaryValue: { marginTop: 5, color: colors.primaryDark, fontSize: 14, fontWeight: "700" },
  formCard: { marginTop: 0, padding: 15, borderWidth: 1, borderColor: "#DCE5F2", borderRadius: 17, backgroundColor: "#FFF", elevation: 2 },
  formHeading: { marginBottom: 2, flexDirection: "row", alignItems: "center", gap: 10 },
  formHeadingIcon: { width: 39, height: 39, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#E8F1FF" },
  formTitle: { color: NAVY, fontSize: 17, fontWeight: "900" },
  formHint: { marginTop: 2, color: colors.muted, fontSize: 11 },
  fieldHint: { marginTop: 6, color: colors.muted, fontSize: 11, lineHeight: 16 },
  paymentTotal: { marginTop: 14, padding: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 12, backgroundColor: "#E8F1FF" },
  paymentTotalLabel: { color: NAVY, fontSize: 13, fontWeight: "800" },
  paymentTotalValue: { color: RENT_ACCENT, fontSize: 18, fontWeight: "900" },
  updateTypeCard: { padding: 10, borderWidth: 1, borderColor: "#DCE5F2", borderRadius: 13, backgroundColor: "#F8FAFE" },
  updateTypeOptions: { flexDirection: "row", gap: 8 },
  updateTypeOption: { flex: 1, minHeight: 44, paddingHorizontal: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D6DFF5", borderRadius: 10, backgroundColor: "#FFF" },
  updateTypeOptionActive: { borderColor: RENT_ACCENT, backgroundColor: "#EEF1FF" },
  updateTypeText: { color: colors.muted, textAlign: "center", fontSize: 12, fontWeight: "800" },
  updateTypeTextActive: { color: RENT_ACCENT },
  updateTypeHint: { marginTop: 8, color: colors.muted, fontSize: 11, lineHeight: 16 },
  segment: { height: 48, padding: 3, flexDirection: "row", borderRadius: 11, backgroundColor: "#E6EAFE" },
  segmentButton: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 9 },
  segmentActive: { backgroundColor: "#FFF", elevation: 2 },
  segmentText: { color: colors.muted, fontWeight: "600" },
  segmentTextActive: { color: RENT_ACCENT },
  error: { marginTop: 14, color: colors.danger },
  saveButton: { height: 54, marginTop: 24, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#1768CE", elevation: 3 },
  saveText: { color: colors.surface, fontWeight: "700" },
  disabled: { opacity: 0.5 },
});
