import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ArrowLeft, FileText, History, Plus, Trash2, Pencil } from "lucide-react-native";

import { getAuditLogs } from "../../src/api/auditApi";

const ENTITY_LABELS = {
  lightBill: "Light bill",
  staffExpense: "Staff expense",
  otherExpense: "Other expense",
  rentPayment: "Rent payment",
};

const FIELD_LABELS = {
  amount: "Bill amount",
  mainAmount: "Amount",
  salary: "Amount",
  rentAmount: "Rent amount",
  date: "Date",
  paymentMode: "Payment mode",
  utr: "UTR / reference",
  note: "Note",
  notes: "Notes",
  receiptUrl: "Receipt URL",
  month: "Rent month",
  name: "Name",
  type: "Type",
  status: "Status",
  propertyType: "Property type",
  roomNo: "Room / unit no.",
  roomId: "Room ID",
  meterNo: "Meter no.",
  totalReading: "Meter reading",
  customLabel: "Custom label",
  buildingName: "Building",
  scopeType: "Expense scope",
  scopeName: "Scope name",
  expenses: "Expense details",
  voidReason: "Void reason",
  paidAmount: "Total paid",
  billingMonth: "Billing month",
  billPayer: "Bill paid by",
  billingMode: "Billing method",
  isUnitLinked: "Linked to unit",
};

const MONEY_FIELDS = new Set(["amount", "mainAmount", "salary", "rentAmount", "paidAmount"]);
const DATE_FIELDS = new Set(["date", "createdAt", "updatedAt"]);
const HIDDEN_FIELDS = new Set(["_id", "__v", "tenantId", "rentId", "organizationId", "roomId", "paymentHistory"]);
const BLUE = "#3977EF";
const INK = "#102650";
const MUTED = "#60718D";
const BILLING_MODES = {
  owner_only: "Owner pays the bill", fixed_per_tenant: "Fixed amount per tenant",
  fixed_monthly: "Fixed amount every month", tenant_unit_manual: "Manual amount",
  tenant_unit_meter: "Meter reading", room_meter_split: "Meter rate",
  room_meter_rate: "Meter rate", room_meter_actual_bill: "Actual bill split",
  common_owner_bill: "Common bill · owner pays", common_meter_split: "Common bill · split among tenants",
};

function paramValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString("en-IN");
}

function formatShortDate(value) {
  if (!value) return "Date not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not recorded"
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function friendlyField(field) {
  return FIELD_LABELS[field] || String(field || "")
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (value) => value.toUpperCase());
}

function formatMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—";
}

function compactText(value) {
  const text = String(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

function cleanValue(field, value) {
  if (value === undefined || value === null || value === "") return "—";
  if (MONEY_FIELDS.has(field)) return formatMoney(value);
  if (DATE_FIELDS.has(field) || value instanceof Date) return formatDate(value);
  if (field === "billingMode") return BILLING_MODES[value] || friendlyField(value);
  if (field === "billingMonth" && /^\d{4}-\d{2}$/.test(String(value))) {
    const [year, month] = String(value).split("-").map(Number);
    return new Date(year, month - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  }
  if (field === "billPayer") return value === "owner" ? "Owner" : value === "tenant" ? "Tenant" : String(value);
  if (field === "isUnitLinked") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.map((item) => cleanValue("", item)).join(" · ") : "None";
  if (typeof value === "object") {
    if ("amount" in value && "date" in value) return `${formatMoney(value.amount)} on ${formatShortDate(value.date)}`;
    return Object.entries(value).filter(([key]) => !HIDDEN_FIELDS.has(key))
      .map(([key, item]) => `${friendlyField(key)}: ${cleanValue(key, item)}`).join(" · ") || "—";
  }
  return compactText(value);
}

function paymentKey(payment) {
  const date = new Date(payment?.date);
  return JSON.stringify([
    Number(payment?.amount || 0),
    Number.isNaN(date.getTime()) ? String(payment?.date || "") : date.toISOString(),
    String(payment?.note || ""),
  ]);
}

function paymentChanges(log) {
  const oldPayments = log.changes?.paymentHistory?.before ?? log.before?.paymentHistory;
  const newPayments = log.changes?.paymentHistory?.after ?? log.after?.paymentHistory;
  const remaining = Array.isArray(newPayments) ? [...newPayments] : [];
  const removed = [];
  (Array.isArray(oldPayments) ? oldPayments : []).forEach((payment) => {
    const index = remaining.findIndex((item) => paymentKey(item) === paymentKey(payment));
    if (index === -1) removed.push(payment);
    else remaining.splice(index, 1);
  });
  return { added: remaining, removed };
}

function billAmount(record) {
  const value = Number(record?.amount ?? record?.salary);
  return Number.isFinite(value) ? value : null;
}
function paidAmount(record) {
  if (record?.paidAmount !== undefined) {
    const value = Number(record.paidAmount);
    if (Number.isFinite(value)) return value;
  }
  return record?.status === "paid" ? billAmount(record) : null;
}
function remainingAmount(record) {
  const total = billAmount(record);
  const paid = paidAmount(record);
  return total === null || paid === null ? null : Math.max(total - paid, 0);
}

function lightBillEvent(log) {
  const { added, removed } = paymentChanges(log);
  const before = log.before || {};
  const after = log.after || {};
  const paidBefore = paidAmount(before);
  const paidAfter = paidAmount(after);
  const remainingBefore = remainingAmount(before);
  const remainingAfter = remainingAmount(after);
  let title = log.action === "create" ? "Bill created" : log.action === "delete" ? "Bill deleted" : "Bill updated";
  let tone = log.action === "delete" ? "red" : "blue";
  if (log.action === "update" && (added.length || removed.length || log.reason === "Payment record removed")) {
    title = (removed.length && !added.length) || log.reason === "Payment record removed" ? "Payment removed"
      : (added.length && !removed.length) ? "Payment added" : "Payment changed";
    tone = title === "Payment removed" ? "red" : title === "Payment added" ? "green" : "blue";
  } else if (log.action === "update" && paidBefore !== paidAfter && paidBefore !== null && paidAfter !== null) {
    title = "Paid amount updated";
    tone = paidAfter > paidBefore ? "green" : "red";
  }
  const payments = [...added.map((payment) => ({ ...payment, kind: "Added" })), ...removed.map((payment) => ({ ...payment, kind: "Removed" }))];
  const rows = [];
  if (log.action === "create" || log.action === "delete") {
    const record = log.action === "delete" ? before : after;
    if (record.billingMonth) rows.push({ label: "Billing month", value: cleanValue("billingMonth", record.billingMonth) });
    if (billAmount(record) !== null) rows.push({ label: "Bill amount", value: formatMoney(billAmount(record)) });
    if (paidAmount(record) !== null) rows.push({ label: "Total paid", value: formatMoney(paidAmount(record)) });
    if (remainingAmount(record) !== null) rows.push({ label: "Remaining", value: formatMoney(remainingAmount(record)) });
  } else {
    if (paidBefore !== null && paidAfter !== null && paidBefore !== paidAfter) rows.push({ label: "Total paid", value: `${formatMoney(paidBefore)}  →  ${formatMoney(paidAfter)}` });
    if (remainingBefore !== null && remainingAfter !== null && remainingBefore !== remainingAfter) rows.push({ label: "Remaining", value: `${formatMoney(remainingBefore)}  →  ${formatMoney(remainingAfter)}` });
    changeRows(log.changes).filter((row) => !["paidAmount", "status", "salary"].includes(row.field))
      .forEach((row) => rows.push({ label: row.label, value: `${row.before}  →  ${row.after}` }));
    if (log.changes?.status && !rows.length) rows.push({ label: "Status", value: `${cleanValue("status", log.changes.status.before)}  →  ${cleanValue("status", log.changes.status.after)}` });
  }
  return { title, tone, payments, rows };
}

function actionLabel(action) {
  if (action === "create") return "Created";
  if (action === "delete") return "Deleted";
  return "Updated";
}

function changeRows(changes) {
  return Object.entries(changes || {})
    .filter(([field]) => !HIDDEN_FIELDS.has(field))
    .map(([field, value]) => ({
      field,
      label: friendlyField(field),
      before: cleanValue(field, value?.before),
      after: cleanValue(field, value?.after),
    }));
}

function recordSummary(log) {
  const record = log.action === "delete" ? log.before : log.after;
  if (!record) return log.action === "create" ? "Record was created." : "Record was deleted.";
  const pieces = [];
  if (record.tenantName) pieces.push(record.tenantName);
  if (record.month) pieces.push(record.month);
  if (record.amount || record.mainAmount || record.salary) {
    pieces.push(formatMoney(record.amount ?? record.mainAmount ?? record.salary));
  }
  if (record.status) pieces.push(`Status: ${record.status}`);
  return pieces.length ? pieces.join(" | ") : (log.action === "create" ? "Record was created." : "Record was deleted.");
}

function genericEvent(log) {
  return {
    title: actionLabel(log.action),
    tone: log.action === "delete" ? "red" : "blue",
    payments: [],
    rows: changeRows(log.changes).map((row) => ({ label: row.label, value: `${row.before}  →  ${row.after}` })),
  };
}

export default function AuditHistoryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const entityType = paramValue(params.entityType);
  const entityId = paramValue(params.entityId);
  const title = paramValue(params.title);
  const returnTo = paramValue(params.returnTo) || "/system/more";
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const heading = useMemo(() => title || ENTITY_LABELS[entityType] || "Record", [entityType, title]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const data = await getAuditLogs({ entityType, entityId });
      setLogs(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load audit history.");
    } finally {
      setLoading(false);
    }
  }, [entityId, entityType]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable onPress={() => router.replace(returnTo)} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Back">
          <ArrowLeft size={22} color="#FFFFFF" />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.title}>{entityType === "lightBill" ? "Light bill history" : "Audit history"}</Text>
          <Text style={styles.subtitle} numberOfLines={2}>{heading}</Text>
        </View>
        <View style={styles.headerIcon}><History size={22} color="#FFFFFF" /></View>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {loading ? <View style={styles.loading}><ActivityIndicator size="large" color={BLUE} /></View> : null}
        {error ? <View style={styles.errorCard}><Text style={styles.error}>{error}</Text><Pressable onPress={load}><Text style={styles.retry}>Try again</Text></Pressable></View> : null}
        {!loading && !error && !logs.length ? (
          <View style={styles.empty}>
            <History size={34} color={MUTED} />
            <Text style={styles.emptyTitle}>No history yet</Text>
            <Text style={styles.emptyText}>Bill and payment changes will appear here.</Text>
          </View>
        ) : null}

        {!loading && !error ? logs.map((log, index) => {
          const event = entityType === "lightBill" ? lightBillEvent(log) : genericEvent(log);
          const Icon = event.title === "Payment added" ? Plus : event.tone === "red" ? Trash2 : log.action === "create" ? FileText : Pencil;
          return (
            <View key={log._id || index} style={[styles.log, event.tone === "red" && styles.logRed, event.tone === "green" && styles.logGreen]}>
              <View style={styles.logTop}>
                <View style={[styles.eventIcon, event.tone === "red" && styles.eventIconRed, event.tone === "green" && styles.eventIconGreen]}>
                  <Icon size={18} color={event.tone === "red" ? "#CC4047" : event.tone === "green" ? "#168754" : BLUE} />
                </View>
                <View style={styles.eventCopy}>
                  <Text style={styles.action}>{event.title}</Text>
                  <Text style={styles.meta}>{formatDate(log.createdAt)}{log.actorName ? ` · ${log.actorName}` : ""}</Text>
                </View>
              </View>
              {event.payments.map((payment, paymentIndex) => (
                <View key={`${payment.kind}-${paymentIndex}`} style={[styles.paymentRow, payment.kind === "Removed" && styles.paymentRowRemoved]}>
                  <View style={styles.paymentCopy}>
                    <Text style={styles.paymentLabel}>{payment.kind} payment</Text>
                    <Text style={styles.paymentDate}>{formatShortDate(payment.date)}</Text>
                  </View>
                  <Text style={[styles.paymentAmount, payment.kind === "Removed" && styles.paymentAmountRemoved]}>{formatMoney(payment.amount)}</Text>
                </View>
              ))}
              {event.rows.length ? <View style={styles.changes}>
                {event.rows.map((row, rowIndex) => <View key={`${row.label}-${rowIndex}`} style={styles.detailRow}>
                  <Text style={styles.field}>{row.label}</Text>
                  <Text style={styles.changeText}>{row.value}</Text>
                </View>)}
              </View> : !event.payments.length ? <Text style={styles.noChanges}>{entityType === "lightBill" ? "No amount or field changes recorded." : recordSummary(log)}</Text> : null}
              {log.reason && log.reason !== "Payment record removed" ? <Text style={styles.reason}>{log.reason}</Text> : null}
            </View>
          );
        }) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F2F5FF" },
  header: { width: "100%", minHeight: 82, paddingHorizontal: 16, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: BLUE },
  iconButton: { width: 44, height: 44, borderWidth: 1, borderColor: "#AFC8FF", borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF18" },
  headerText: { flex: 1, minWidth: 0 },
  title: { color: "#FFFFFF", fontSize: 22, fontWeight: "800" },
  subtitle: { marginTop: 3, color: "#E8F0FF", fontSize: 12, lineHeight: 17 },
  headerIcon: { width: 39, height: 39, borderRadius: 11, backgroundColor: "#FFFFFF22", alignItems: "center", justifyContent: "center" },
  body: { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 16, paddingTop: 18, paddingBottom: 48, gap: 12 },
  loading: { minHeight: 260, alignItems: "center", justifyContent: "center" },
  errorCard: { padding: 18, borderWidth: 1, borderColor: "#FFD1D3", borderRadius: 16, backgroundColor: "#FFF2F2" },
  error: { color: "#B8323C", fontSize: 13 },
  retry: { color: BLUE, fontWeight: "800", marginTop: 10 },
  empty: { minHeight: 260, alignItems: "center", justifyContent: "center", padding: 24 },
  emptyTitle: { marginTop: 10, color: INK, fontSize: 17, fontWeight: "800" },
  emptyText: { marginTop: 5, color: MUTED, textAlign: "center" },
  log: { padding: 15, borderWidth: 1, borderLeftWidth: 4, borderColor: "#D8E3F6", borderLeftColor: BLUE, borderRadius: 17, backgroundColor: "#FFFFFF", shadowColor: "#172D58", shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  logRed: { borderLeftColor: "#DD555B" },
  logGreen: { borderLeftColor: "#22A36B" },
  logTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  eventIcon: { width: 38, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "#E7F0FF" },
  eventIconRed: { backgroundColor: "#FFF0F0" },
  eventIconGreen: { backgroundColor: "#E8F8EF" },
  eventCopy: { flex: 1, minWidth: 0 },
  action: { color: INK, fontSize: 16, fontWeight: "800" },
  meta: { marginTop: 3, color: MUTED, fontSize: 11, lineHeight: 16 },
  paymentRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: "#ECF9F1" },
  paymentRowRemoved: { backgroundColor: "#FFF1F1" },
  paymentCopy: { flex: 1, minWidth: 0 },
  paymentLabel: { color: INK, fontSize: 13, fontWeight: "800" },
  paymentDate: { color: MUTED, fontSize: 11, marginTop: 3 },
  paymentAmount: { color: "#168754", fontSize: 17, fontWeight: "900" },
  paymentAmountRemoved: { color: "#CC4047" },
  changes: { marginTop: 13, paddingTop: 4, borderTopWidth: 1, borderTopColor: "#E7EDF8" },
  detailRow: { paddingVertical: 8, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 14 },
  field: { flex: 1, color: MUTED, fontSize: 12, lineHeight: 18 },
  changeText: { flex: 1.35, color: INK, fontSize: 12, lineHeight: 18, fontWeight: "700", textAlign: "right" },
  noChanges: { marginTop: 12, color: MUTED, fontSize: 12 },
  reason: { marginTop: 8, color: "#BA6B18", fontSize: 12, fontWeight: "700" },
});
