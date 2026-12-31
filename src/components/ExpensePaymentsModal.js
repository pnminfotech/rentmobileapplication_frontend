import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { CalendarDays, ReceiptText, X } from "lucide-react-native";

import { updateExpense } from "../api/expenseApi";
import FormDateField, { toDateValue } from "./FormDateField";

const money = (value) => `Rs. ${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function initialPayments(expense) {
  if (Array.isArray(expense?.paymentHistory) && expense.paymentHistory.length) return expense.paymentHistory;
  const paid = Number(expense?.paidAmount ?? (expense?.status === "paid" ? expense?.mainAmount : 0)) || 0;
  return paid > 0 ? [{ amount: paid, date: expense?.date || new Date().toISOString(), note: "Previously recorded" }] : [];
}

export default function ExpensePaymentsModal({ expense, onClose, onSaved }) {
  const [history, setHistory] = useState([]);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(toDateValue());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setHistory(initialPayments(expense));
    setAmount("");
    setDate(toDateValue());
    setError("");
  }, [expense?._id]);

  const total = Number(expense?.mainAmount || 0);
  const paid = history.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const balance = Math.max(total - paid, 0);
  const details = expense?.paymentDetails || {};
  const hasDetails = Object.values(details).some(Boolean);

  async function savePayment() {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > balance) return setError(`Enter a payment between Rs. 0.01 and ${money(balance)}.`);
    if (!date || Number.isNaN(new Date(date).getTime())) return setError("Choose a valid payment date.");
    try {
      setSaving(true);
      setError("");
      const paymentHistory = [...history, { amount: numericAmount, date, note: "" }];
      const updated = await updateExpense(expense._id, { paymentHistory });
      setHistory(paymentHistory);
      setAmount("");
      onSaved(updated?._id ? updated : { ...expense, paymentHistory, paidAmount: paid + numericAmount });
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save payment.");
    } finally {
      setSaving(false);
    }
  }

  return <Modal visible={Boolean(expense)} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.overlay}><Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.modal}>
        <View style={styles.header}><View style={styles.headerIcon}><ReceiptText size={20} color="#FFFFFF" /></View><View style={styles.headerCopy}><Text style={styles.title}>Expense payments</Text><Text style={styles.subtitle} numberOfLines={2}>{[expense?.scopeName || expense?.buildingName, ...(expense?.expenses || [])].filter(Boolean).join(" · ")}</Text></View><Pressable onPress={onClose} style={styles.close} accessibilityLabel="Close payments"><X size={20} color="#FFFFFF" /></Pressable></View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.summary}><View style={[styles.summaryCard, styles.mainCard]}><Text style={styles.summaryLabel}>MAIN AMOUNT</Text><Text style={styles.summaryValue}>{money(total)}</Text></View><View style={[styles.summaryCard, styles.paidCard]}><Text style={styles.summaryLabel}>PAID</Text><Text style={styles.summaryValue}>{money(paid)}</Text></View><View style={[styles.summaryCard, styles.pendingCard]}><Text style={styles.summaryLabel}>PENDING</Text><Text style={styles.summaryValue}>{money(balance)}</Text></View></View>
          {hasDetails ? <View style={styles.payeeCard}><Text style={styles.sectionTitle}>Payee details</Text>{[["payeeName", "Payee"], ["contactNumber", "Contact"], ["upiId", "UPI ID"], ["bankName", "Bank"], ["accountName", "Account holder"], ["accountNumber", "Account number"], ["ifscCode", "IFSC"]].filter(([key]) => details[key]).map(([key, label]) => <Pressable key={key} disabled={key !== "contactNumber"} onPress={() => Linking.openURL(`tel:${details[key]}`)} style={styles.detailRow}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue} selectable>{details[key]}</Text></Pressable>)}{details.qrCodeData ? <Image source={{ uri: details.qrCodeData }} style={styles.qrImage} resizeMode="contain" /> : null}</View> : null}
          <Text style={styles.fieldLabel}>Amount paid</Text><TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="Enter payment amount" style={styles.input} editable={balance > 0} />
          <FormDateField label="Payment date" value={date} onChange={setDate} maximumDate={new Date()} />
          <Pressable onPress={savePayment} disabled={saving || balance <= 0} style={[styles.payButton, (saving || balance <= 0) && styles.disabled]}>{saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.payButtonText}>Add payment</Text>}</Pressable>
          <View style={styles.historyHeading}><CalendarDays size={18} color="#3977EF" /><Text style={styles.sectionTitle}>All payments</Text></View>
          {history.length ? history.map((item, index) => <View key={`${item.date}-${index}`} style={styles.historyRow}><View><Text style={styles.historyAmount}>{money(item.amount)}</Text><Text style={styles.historyDate}>{item.note === "Previously recorded" ? "Previously recorded" : new Date(item.date).toLocaleDateString("en-IN")}</Text></View></View>) : <Text style={styles.empty}>No payments recorded yet.</Text>}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", padding: 14, backgroundColor: "rgba(20,38,74,0.58)" },
  modal: { width: "100%", maxWidth: 560, maxHeight: "86%", alignSelf: "center", overflow: "hidden", borderRadius: 18, backgroundColor: "#FFFFFF" },
  header: { minHeight: 80, padding: 14, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#3977EF" },
  headerIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C8DBFF", borderRadius: 10 },
  headerCopy: { flex: 1 }, title: { color: "#FFFFFF", fontSize: 19, fontWeight: "900" }, subtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 11 },
  close: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#C8DBFF", borderRadius: 9 },
  body: { padding: 14, paddingBottom: 24 }, error: { marginBottom: 12, color: "#B53535", fontSize: 12, fontWeight: "800" },
  summary: { flexDirection: "row", gap: 6, marginBottom: 18 }, summaryCard: { flex: 1, minWidth: 0, minHeight: 72, padding: 8, justifyContent: "center", borderWidth: 1, borderRadius: 11 }, mainCard: { borderColor: "#D8E2F5", backgroundColor: "#F1F6FF" }, paidCard: { borderColor: "#CBEED8", backgroundColor: "#E8F9EE" }, pendingCard: { borderColor: "#F8DEC6", backgroundColor: "#FFF2E7" },
  summaryLabel: { color: "#63738A", fontSize: 8, fontWeight: "900" }, summaryValue: { marginTop: 5, color: "#17345E", fontSize: 13, fontWeight: "900" },
  payeeCard: { marginBottom: 18, padding: 12, borderWidth: 1, borderColor: "#D6E3F7", borderRadius: 12, backgroundColor: "#F6F9FF" }, sectionTitle: { color: "#17345E", fontSize: 15, fontWeight: "900" }, detailRow: { flexDirection: "row", gap: 8, marginTop: 7 }, detailLabel: { width: 95, color: "#63738A", fontSize: 11, fontWeight: "700" }, detailValue: { flex: 1, color: "#17345E", fontSize: 11, fontWeight: "800" }, qrImage: { width: 170, height: 170, marginTop: 12, alignSelf: "center" },
  fieldLabel: { marginBottom: 7, color: "#17345E", fontSize: 13, fontWeight: "800" }, input: { height: 48, paddingHorizontal: 12, borderWidth: 1, borderColor: "#CBD8EE", borderRadius: 9, color: "#17345E", backgroundColor: "#FFFFFF", fontSize: 14 },
  payButton: { minHeight: 47, marginTop: 14, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#3977EF" }, payButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" }, disabled: { opacity: 0.5 },
  historyHeading: { marginTop: 21, paddingTop: 15, flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: "#E0E7F3" }, historyRow: { marginTop: 9, padding: 12, borderWidth: 1, borderColor: "#DFE8F8", borderRadius: 11, backgroundColor: "#F8FAFF" }, historyAmount: { color: "#17345E", fontSize: 14, fontWeight: "900" }, historyDate: { marginTop: 3, color: "#63738A", fontSize: 11 }, empty: { marginTop: 12, color: "#63738A", fontSize: 12 },
});
