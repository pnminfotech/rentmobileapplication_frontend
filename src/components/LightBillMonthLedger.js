import { useMemo, useState } from "react";
import { Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronLeft, ChevronRight, Eye, History, Pencil, Plus, Trash2, X, Zap } from "lucide-react-native";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CURRENT_MONTH_START = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const monthKey = (date) => `${MONTHS[date.getMonth()]}-${String(date.getFullYear()).slice(-2)}`;
const monthTitle = (date) => date.toLocaleDateString("en-IN", { month: "short", year: "numeric" });

function parseMonth(value) {
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(value || ""));
  return match ? new Date(2000 + Number(match[2]), MONTHS.indexOf(match[1]), 1) : null;
}

function groupKey(bill) {
  const type = bill.propertyType || "bed";
  if (bill.isUnitLinked === false) return `common:${type}:${bill.category || ""}:${bill.name || bill.customLabel || ""}`;
  const id = bill.roomId?._id || bill.roomId;
  return id ? `${type}:${id}` : [type, bill.category, bill.wingName, bill.floorNo, bill.roomNo].join(":");
}

export function groupLightBills(bills) {
  const map = new Map();
  bills.forEach((bill) => {
    const key = groupKey(bill);
    if (!map.has(key)) map.set(key, { key, bill, bills: [] });
    map.get(key).bills.push(bill);
  });
  return [...map.values()];
}

function paidAmount(bill) {
  const amount = Number(bill.amount ?? bill.salary ?? 0);
  const legacyPaid = String(bill.status || "").toLowerCase() === "paid" ? amount : 0;
  return Math.min(Math.max(Number(bill.paidAmount ?? legacyPaid) || 0, 0), Math.max(amount, 0));
}

function lastPaymentDate(bills) {
  const dates = bills.flatMap((bill) => bill.paymentHistory || []).map((payment) => new Date(payment.date)).filter((date) => !Number.isNaN(date.getTime()));
  return dates.length ? new Date(Math.max(...dates.map((date) => date.getTime()))).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
}

function titleFor(bill) {
  if (bill.isUnitLinked === false) return "Common / owner bill";
  return `${bill.propertyType === "shop" ? "Shop" : "Room"} ${bill.roomNo || "-"}`;
}

function MonthCell({ date, bills, onPress, canAdd, firstUpcoming }) {
  const amount = bills.reduce((sum, bill) => sum + Number(bill.amount ?? bill.salary ?? 0), 0);
  const paid = bills.reduce((sum, bill) => sum + paidAmount(bill), 0);
  const due = Math.max(amount - paid, 0);
  const status = !bills.length ? date > CURRENT_MONTH_START ? "upcoming" : "unbilled" : due <= 0 && amount > 0 ? "paid" : paid > 0 ? "partial" : "pending";
  const paidDate = status === "paid" ? lastPaymentDate(bills) : "";
  const cellStyle = [styles.monthCell, styles[`month${status}`], status === "upcoming" && firstUpcoming && styles.monthupcomingFirst];
  const badgeStyle = [styles.status, styles[`status${status}`], status === "upcoming" && firstUpcoming && styles.statusupcomingFirst];
  const badgeTextStyle = [styles.statusText, styles[`statusText${status}`], status === "upcoming" && firstUpcoming && styles.statusTextupcomingFirst];
  if (!bills.length) {
    return <View style={cellStyle}>
      <Text style={styles.monthName}>{monthTitle(date)}</Text>
      {canAdd
        ? <Pressable onPress={onPress} style={badgeStyle} accessibilityRole="button" accessibilityLabel={`Add ${monthTitle(date)} bill`}>
          <Text style={badgeTextStyle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62}>{status === "unbilled" ? "Not billed" : "Upcoming"}</Text>
        </Pressable>
        : <View style={badgeStyle}><Text style={badgeTextStyle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62}>{status === "unbilled" ? "Not billed" : "Upcoming"}</Text></View>}
      <Text style={styles.noBill}>—</Text>
    </View>;
  }
  return <Pressable onPress={onPress} style={cellStyle} accessibilityRole="button" accessibilityLabel={`View ${monthTitle(date)} bill`}>
    <Text style={styles.monthName}>{monthTitle(date)}</Text>
    <View style={badgeStyle}>
      <Text style={badgeTextStyle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62}>
        {status === "paid" ? `Paid${paidDate ? ` ${paidDate}` : ""}` : `Pending ${money(due)}`}
      </Text>
    </View>
    <Text style={styles.monthAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>Bill: {money(amount)}</Text>
    <Text style={styles.monthCollected} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>Collected: {money(paid)}</Text>
  </Pressable>;
}

export default function LightBillMonthLedger({ visibleBills, pageGroups, onPayments, onEdit, onHistory, onDelete, onAdd, canAddForType }) {
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const baseMonth = useMemo(() => {
    const dates = visibleBills.map((bill) => parseMonth(bill.billingMonth)).filter(Boolean);
    return dates.length ? new Date(Math.max(...dates.map((date) => date.getTime()))) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  }, [visibleBills]);
  const months = [0, 1, 2].map((index) => new Date(baseMonth.getFullYear(), baseMonth.getMonth() - 1 + monthOffset + index, 1));
  const firstUpcomingFor = (bills) => months.find((date) => date > CURRENT_MONTH_START && !bills.some((bill) => bill.billingMonth === monthKey(date)));
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 20 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dx < -45) setMonthOffset((value) => value + 1);
      if (gesture.dx > 45) setMonthOffset((value) => value - 1);
    },
  }), []);
  const closeThen = (action) => { setSelectedGroup(null); setTimeout(action, 180); };
  const openBill = (bill) => { if (selectedGroup) closeThen(() => onPayments(bill)); else onPayments(bill); };
  return <>
    <View style={styles.monthWindow}>
      <Pressable onPress={() => setMonthOffset((value) => value - 1)} style={styles.monthArrow} accessibilityLabel="Previous months"><ChevronLeft size={21} color="#123767" /></Pressable>
      <Text style={styles.windowText}>{monthTitle(months[0])} – {monthTitle(months[2])}</Text>
      <Pressable onPress={() => setMonthOffset((value) => value + 1)} style={styles.monthArrow} accessibilityLabel="Next months"><ChevronRight size={21} color="#123767" /></Pressable>
    </View>
    {pageGroups.map((group) => {
      const bill = group.bill;
      const due = group.bills.reduce((sum, item) => sum + Math.max(Number(item.amount ?? item.salary ?? 0) - paidAmount(item), 0), 0);
      const firstUpcomingKey = monthKey(firstUpcomingFor(group.bills) || months[0]);
      const hasCurrentMonthBill = group.bills.some((item) => item.billingMonth === monthKey(CURRENT_MONTH_START));
      const cardTone = due <= 0 ? (hasCurrentMonthBill ? "paid" : "upcoming") : group.bills.some((item) => paidAmount(item) > 0 && paidAmount(item) < Number(item.amount ?? item.salary ?? 0)) ? "partial" : "pending";
      return <View key={group.key} style={[styles.card, cardTone === "partial" && styles.cardPartial, cardTone === "pending" && styles.cardPending, cardTone === "upcoming" && styles.cardUpcoming]}>
        <View style={styles.cardHeader}>
          <View style={styles.unitIcon}><Zap size={22} color="#1C6DEC" fill="#1C6DEC" /></View>
          <View style={styles.unitCopy}><Text style={styles.unitTitle}>{titleFor(bill)}</Text><Text style={styles.unitMeta} numberOfLines={2}>{[bill.category, bill.wingName ? `Wing ${bill.wingName}` : "", bill.floorNo != null ? `Floor ${bill.floorNo}` : ""].filter(Boolean).join(" · ")}</Text>{bill.meterNo ? <Text style={styles.unitMeter}>Meter {bill.meterNo}</Text> : null}</View>
          <Pressable onPress={() => setSelectedGroup(group)} style={styles.viewButton} accessibilityRole="button" accessibilityLabel={`View bills for ${titleFor(bill)}`}><Eye size={19} color="#155DEB" /><Text style={styles.viewText}>View</Text></Pressable>
        </View>
        <View style={styles.monthCells} {...swipe.panHandlers}>{months.map((date) => <MonthCell key={monthKey(date)} date={date} bills={group.bills.filter((item) => item.billingMonth === monthKey(date))} canAdd={canAddForType(bill.propertyType)} firstUpcoming={monthKey(date) === firstUpcomingKey} onPress={() => { const matches = group.bills.filter((item) => item.billingMonth === monthKey(date)); if (matches.length === 1) openBill(matches[0]); else if (matches.length > 1) setSelectedGroup(group); else if (canAddForType(bill.propertyType)) onAdd({ propertyType: bill.propertyType || "bed", unitId: bill.isUnitLinked === false ? "" : bill.roomId?._id || bill.roomId || "", roomNo: bill.isUnitLinked === false ? "" : bill.roomNo || "", category: bill.category || "", wingName: bill.wingName || "", floorNo: bill.floorNo || "", billingMonth: monthKey(date) }); }} />)}</View>
        <View style={styles.cardFooter}><Text style={styles.totalLabel}>Total due: <Text style={[styles.totalValue, due > 0 ? styles.totalDue : styles.totalClear]}>{money(due)}</Text></Text></View>
      </View>;
    })}
    <Modal visible={Boolean(selectedGroup)} transparent animationType="fade" onRequestClose={() => setSelectedGroup(null)}>
      <View style={styles.overlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => setSelectedGroup(null)} /><View style={styles.modal}>
        <View style={styles.modalHeader}><View style={styles.modalHeading}><Text style={styles.modalTitle}>{selectedGroup ? titleFor(selectedGroup.bill) : "Light bills"}</Text><Text style={styles.modalSubtitle}>Choose a bill to view, edit or manage</Text></View><Pressable onPress={() => setSelectedGroup(null)} style={styles.closeButton}><X size={20} color="#FFFFFF" /></Pressable></View>
        <ScrollView contentContainerStyle={styles.modalBody}>{selectedGroup?.bills.map((bill) => <View key={bill._id} style={styles.modalBill}>
          <View style={styles.modalBillTop}><Text style={styles.modalBillMonth}>{parseMonth(bill.billingMonth) ? monthTitle(parseMonth(bill.billingMonth)) : bill.billingMonth || "Bill"}</Text><Text style={styles.modalBillAmount}>{money(bill.amount ?? bill.salary)}</Text></View>
          <Text style={styles.modalBillMeta}>{money(paidAmount(bill))} collected · {money(Math.max(Number(bill.amount ?? bill.salary ?? 0) - paidAmount(bill), 0))} due</Text>
          <View style={styles.modalActions}><Pressable onPress={() => openBill(bill)} style={styles.modalAction}><Eye size={16} color="#3977EF" /><Text style={styles.modalActionText}>Payments</Text></Pressable><Pressable onPress={() => closeThen(() => onEdit(bill))} style={styles.modalAction}><Pencil size={16} color="#3977EF" /><Text style={styles.modalActionText}>Edit</Text></Pressable><Pressable onPress={() => closeThen(() => onHistory(bill))} style={styles.modalAction}><History size={16} color="#3977EF" /><Text style={styles.modalActionText}>History</Text></Pressable><Pressable onPress={() => closeThen(() => onDelete(bill))} style={styles.modalAction}><Trash2 size={16} color="#D94841" /><Text style={[styles.modalActionText, styles.danger]}>Delete</Text></Pressable></View>
        </View>)}</ScrollView>
        {canAddForType(selectedGroup?.bill?.propertyType) ? <Pressable onPress={() => closeThen(() => { const bill = selectedGroup.bill; onAdd({ propertyType: bill.propertyType, unitId: bill.isUnitLinked === false ? "" : bill.roomId?._id || bill.roomId || "", roomNo: bill.roomNo || "", category: bill.category || "", wingName: bill.wingName || "", floorNo: bill.floorNo || "" }); })} style={styles.addButton}><Plus size={18} color="#FFFFFF" /><Text style={styles.addText}>Add Light Bill</Text></Pressable> : null}
      </View></View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  monthWindow: { alignSelf: "center", minHeight: 42, marginBottom: 3, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 11, borderRadius: 22, backgroundColor: "#E8F1FF" },
  monthArrow: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  windowText: { color: "#123767", fontSize: 15, fontWeight: "900" },
  card: { overflow: "hidden", borderWidth: 1, borderLeftWidth: 5, borderColor: "#BCEBD2", borderLeftColor: "#16A34A", borderRadius: 16, backgroundColor: "#FFFFFF", shadowColor: "#315691", shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  cardPartial: { borderColor: "#F3D28B", borderLeftColor: "#F59E0B" },
  cardPending: { borderColor: "#F1C9D1", borderLeftColor: "#DC2626" },
  cardUpcoming: { borderColor: "#D8D9FE", borderLeftColor: "#6366F1" },
  cardHeader: { minHeight: 79, paddingHorizontal: 10, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  unitIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#E4F0FF" },
  unitCopy: { flex: 1, minWidth: 0 },
  unitTitle: { color: "#14264A", fontSize: 16, fontWeight: "900" },
  unitMeta: { marginTop: 2, color: "#60718A", fontSize: 11, fontWeight: "600" },
  unitMeter: { marginTop: 2, color: "#60718A", fontSize: 10, fontWeight: "700" },
  viewButton: { width: 50, minHeight: 45, alignItems: "center", justifyContent: "center", borderLeftWidth: 1, borderLeftColor: "#DAE3F1" },
  viewText: { marginTop: 2, color: "#155DEB", fontSize: 11, fontWeight: "800" },
  monthCells: { flexDirection: "row", alignItems: "stretch" },
  monthCell: { flex: 1, minWidth: 0, height: 136, paddingHorizontal: 5, paddingTop: 10, paddingBottom: 9, alignItems: "center", borderWidth: 1, borderColor: "#DCE3F8", backgroundColor: "#FBFCFF" },
  monthpaid: { borderColor: "#BCEBD2", backgroundColor: "#F0FFF6" }, monthpartial: { borderColor: "#F1C9D1", backgroundColor: "#FFF5F6" }, monthpending: { borderColor: "#F1C9D1", backgroundColor: "#FFF5F6" }, monthupcoming: { borderColor: "rgba(99, 102, 241, 0.18)", backgroundColor: "#F5F7FF" }, monthupcomingFirst: { borderColor: "#F3D28B", backgroundColor: "#FFFAED" }, monthunbilled: { borderColor: "#DCE3F8", backgroundColor: "#F4F8FB" },
  monthName: { width: "100%", height: 17, color: "#111B2A", fontSize: 10, lineHeight: 14, fontWeight: "900", textAlign: "center" },
  status: { width: "100%", height: 27, marginTop: 8, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 999 },
  statusText: { width: "100%", textAlign: "center", fontSize: 9, lineHeight: 12, fontWeight: "900" },
  statuspaid: { borderColor: "#8FE7B1", backgroundColor: "#E7FFF0" },
  statuspartial: { borderColor: "#F0A0A0", backgroundColor: "#FFF0ED" },
  statuspending: { borderColor: "#F0A0A0", backgroundColor: "#FFF0ED" },
  statusupcoming: { borderColor: "#C7D2FE", backgroundColor: "#E0E7FF" },
  statusupcomingFirst: { borderColor: "#F2D18A", backgroundColor: "#FFF0C9" },
  statusunbilled: { borderColor: "#DCE3F8", backgroundColor: "#FFFFFF" },
  statusTextpaid: { color: "#4F7FA6" },
  statusTextpartial: { color: "#C43E32" },
  statusTextpending: { color: "#C43E32" },
  statusTextupcoming: { color: "#3730A3" },
  statusTextupcomingFirst: { color: "#9C6100" },
  statusTextunbilled: { color: "#647184" },
  monthAmount: { width: "100%", height: 14, marginTop: 14, color: "#1D2A43", fontSize: 9, lineHeight: 12, fontWeight: "900", textAlign: "center" },
  monthCollected: { width: "100%", height: 14, marginTop: 5, color: "#536DFE", fontSize: 9, lineHeight: 12, fontWeight: "900", textAlign: "center" },
  noBill: { marginTop: 16, color: "#78869A", fontSize: 10, fontWeight: "700" },
  cardFooter: { minHeight: 38, paddingHorizontal: 13, alignItems: "flex-end", justifyContent: "center", backgroundColor: "#E5F0FF" },
  totalLabel: { color: "#334865", fontSize: 13, fontWeight: "800" },
  totalValue: { color: "#155DEB", fontSize: 16, fontWeight: "900" },
  totalDue: { color: "#A62F43" }, totalClear: { color: "#16A34A" },
  overlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16, backgroundColor: "rgba(17,34,68,0.58)" },
  modal: { width: "100%", maxWidth: 500, maxHeight: "80%", overflow: "hidden", borderRadius: 17, backgroundColor: "#FFFFFF" },
  modalHeader: { minHeight: 72, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", backgroundColor: "#3977EF" },
  modalHeading: { flex: 1 }, modalTitle: { color: "#FFFFFF", fontSize: 18, fontWeight: "900" }, modalSubtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 11 },
  closeButton: { width: 33, height: 33, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#D3E1FF", borderRadius: 9 },
  modalBody: { padding: 12, gap: 9 }, modalBill: { padding: 11, borderWidth: 1, borderColor: "#D6E3F7", borderRadius: 11, backgroundColor: "#F8FAFF" },
  modalBillTop: { flexDirection: "row", justifyContent: "space-between" }, modalBillMonth: { color: "#14264A", fontSize: 14, fontWeight: "900" }, modalBillAmount: { color: "#14264A", fontSize: 14, fontWeight: "900" }, modalBillMeta: { marginTop: 4, color: "#60718A", fontSize: 11 },
  modalActions: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 6 }, modalAction: { minHeight: 33, paddingHorizontal: 7, flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: "#C9D9F7", borderRadius: 7, backgroundColor: "#FFFFFF" }, modalActionText: { color: "#3977EF", fontSize: 10, fontWeight: "800" }, danger: { color: "#D94841" },
  addButton: { minHeight: 46, margin: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 9, backgroundColor: "#3977EF" }, addText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
});
