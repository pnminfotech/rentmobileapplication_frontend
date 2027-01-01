import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Print from "expo-print";
import { ArrowLeft, Download, ExternalLink, FileText } from "lucide-react-native";
import { getTenantMe, getTenantRents } from "../../src/api/tenantAuthApi";
import { shareHtmlAsPdf } from "../../src/utils/sharePdf";

const C = { bg: "#F1F5FD", ink: "#102B5C", muted: "#627491", blue: "#1768CE", border: "#DCE5F2", green: "#168252" };
const money = (value) => `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]));

export default function TenantReceiptScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const [tenant, setTenant] = useState(null);
  const [rent, setRent] = useState(null);
  const [payment, setPayment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [profile, rentData] = await Promise.all([getTenantMe(), getTenantRents()]);
      const entry = (rentData.rents || []).find((item) =>
        (params.rentId && String(item._id) === String(params.rentId)) || (!params.rentId && item.month === params.month));
      if (!entry) throw new Error("This rent receipt could not be found.");
      const payments = Array.isArray(entry.payments) && entry.payments.length
        ? entry.payments
        : [{ amount: entry.totalAmount ?? entry.rentAmount ?? entry.amount, rentAmount: entry.rentAmount, canteenAmount: entry.canteenAmount, lightBillAmount: entry.lightBillAmount, extraAmount: entry.extraAmount, date: entry.date, paymentMode: entry.paymentMode, utr: entry.utr, note: entry.note, receiptUrl: entry.receiptUrl }];
      const index = Math.min(Math.max(Number(params.paymentIndex) || 0, 0), payments.length - 1);
      setTenant(profile); setRent(entry); setPayment(payments[index]);
    } catch (requestError) { setError(requestError.response?.data?.message || requestError.message || "Unable to load this receipt."); }
    finally { setLoading(false); }
  }, [params.month, params.paymentIndex, params.rentId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const total = Number(payment?.amount ?? payment?.totalAmount ?? 0)
    || Number(payment?.rentAmount || 0) + Number(payment?.canteenAmount || 0) + Number(payment?.lightBillAmount || 0) + Number(payment?.extraAmount || 0);
  const charges = [
    ["Rent", Number(payment?.rentAmount ?? rent?.rentAmount ?? 0)],
    ["Canteen", Number(payment?.canteenAmount ?? rent?.canteenAmount ?? 0)],
    ["Light bill", Number(payment?.lightBillAmount ?? rent?.lightBillAmount ?? 0)],
    ["Other", Number(payment?.extraAmount ?? payment?.otherAmount ?? rent?.extraAmount ?? rent?.otherAmount ?? 0)],
  ].filter(([, value]) => value > 0);
  const receiptNumber = payment?.receiptNo || payment?.receiptNumber || `R-${String(tenant?.srNo || "0").padStart(4, "0")}-${String(rent?._id || rent?.month || "payment").slice(-6).toUpperCase()}-${(Number(params.paymentIndex) || 0) + 1}`;
  const unit = tenant?.propertyType === "shop"
    ? `Shop ${tenant?.roomNo || tenant?.shopNo || "-"}`
    : `Room ${tenant?.roomNo || "-"}${tenant?.bedNo ? ` / Bed ${tenant.bedNo}` : ""}`;
  const paidDate = payment?.date ? new Date(payment.date) : null;
  const dateLabel = paidDate && !Number.isNaN(paidDate.getTime()) ? paidDate.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-";
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;color:#102b5c;padding:32px}.head{border-bottom:2px solid #1768ce;padding-bottom:16px}.brand{font-size:24px;font-weight:700}.sub{color:#627491;margin-top:5px}.meta{margin-top:20px;padding:14px;background:#f1f5fd}.row{display:flex;justify-content:space-between;gap:18px;padding:11px 0;border-bottom:1px solid #dce5f2}.label{color:#627491}.amount{font-size:28px;font-weight:700;color:#168252;margin:22px 0}.total{font-weight:700}.foot{margin-top:26px;color:#627491;font-size:11px;text-align:center}</style></head><body><div class="head"><div class="brand">${escapeHtml(tenant?.category || "Rent Management")}</div><div class="sub">Rent payment receipt</div></div><div class="meta"><div>Receipt: ${escapeHtml(receiptNumber)}</div><div>Date: ${escapeHtml(dateLabel)}</div></div><div class="amount">${escapeHtml(money(total))}</div><div class="row"><span class="label">Tenant</span><b>${escapeHtml(tenant?.name || "Tenant")}</b></div><div class="row"><span class="label">Unit</span><b>${escapeHtml(unit)}</b></div><div class="row"><span class="label">Billing month</span><b>${escapeHtml(rent?.month || params.month || "-")}</b></div>${charges.map(([label,value]) => `<div class="row"><span class="label">${escapeHtml(label)}</span><b>${escapeHtml(money(value))}</b></div>`).join("")}<div class="row"><span class="label">Payment mode</span><b>${escapeHtml(payment?.paymentMode || "Cash")}</b></div>${payment?.utr ? `<div class="row"><span class="label">Reference</span><b>${escapeHtml(payment.utr)}</b></div>` : ""}${payment?.note ? `<div class="row"><span class="label">Note</span><b>${escapeHtml(payment.note)}</b></div>` : ""}<div class="foot">Computer-generated receipt. No signature is required.</div></body></html>`;

  async function downloadReceipt() {
    try {
      setSaving(true);
      if (Platform.OS === "web") await Print.printAsync({ html });
      else await shareHtmlAsPdf(html, { fileName: `rent-receipt-${rent?.month || "payment"}.pdf`, dialogTitle: "Save or share rent receipt" });
    } catch (printError) { Alert.alert("Receipt unavailable", printError.message || "Unable to create the receipt PDF."); }
    finally { setSaving(false); }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator size="large" color={C.blue}/></View>;
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
    <View style={styles.header}><Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}><ArrowLeft size={20} color={C.ink}/></Pressable><View style={{flex:1}}><Text style={styles.title}>Payment receipt</Text><Text style={styles.subTitle}>{rent?.month || params.month || "Rent payment"}</Text></View></View>
    {error ? <View style={styles.error}><Text style={styles.errorText}>{error}</Text><Pressable onPress={load}><Text style={styles.retry}>Try again</Text></Pressable></View> : payment ? <>
      <View style={styles.receipt}><View style={styles.receiptTop}><View style={styles.receiptIcon}><FileText size={22} color={C.blue}/></View><View style={{flex:1}}><Text style={styles.brand}>{tenant?.category || "Rent Management"}</Text><Text style={styles.receiptSub}>Computer-generated rent receipt</Text></View></View>
        <View style={styles.meta}><Text style={styles.metaLine}>Receipt: {receiptNumber}</Text><Text style={styles.metaLine}>Date: {dateLabel}</Text></View>
        <Text style={styles.total}>{money(total)}</Text>
        {[['Received from', tenant?.name || 'Tenant'], ['Unit', unit], ['Billing month', rent?.month || params.month || '-'], ...charges, ['Payment mode', payment?.paymentMode || 'Cash'], ['Reference', payment?.utr], ['Note', payment?.note]].filter(([, value]) => value !== undefined && value !== null && value !== '').map(([label, value]) => <View key={label} style={styles.row}><Text style={styles.label}>{label}</Text><Text style={styles.value}>{typeof value === 'number' ? money(value) : value}</Text></View>)}
        <Text style={styles.footer}>No signature is required for this computer-generated receipt.</Text>
      </View>
      <Pressable accessibilityRole="button" disabled={saving} onPress={downloadReceipt} style={[styles.download,saving&&styles.disabled]}>{saving?<ActivityIndicator color="#fff"/>:<><Download size={19} color="#fff"/><Text style={styles.downloadText}>{Platform.OS === "web" ? "Print / save as PDF" : "Download receipt PDF"}</Text></>}</Pressable>
      {payment?.receiptUrl ? <Pressable accessibilityRole="button" onPress={() => Linking.openURL(payment.receiptUrl)} style={styles.original}><ExternalLink size={16} color={C.blue}/><Text style={styles.originalText}>Open uploaded receipt</Text></Pressable> : null}
    </> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  screen:{flex:1,backgroundColor:C.bg},content:{width:"100%",maxWidth:680,alignSelf:"center",padding:16,paddingBottom:36},loading:{flex:1,alignItems:"center",justifyContent:"center",backgroundColor:C.bg},header:{flexDirection:"row",alignItems:"center",gap:11,marginBottom:14},back:{width:44,height:44,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:C.border,borderRadius:14,backgroundColor:"#fff"},title:{color:C.ink,fontSize:21,fontWeight:"900"},subTitle:{marginTop:3,color:C.muted,fontSize:12},receipt:{padding:17,borderWidth:1,borderColor:C.border,borderRadius:18,backgroundColor:"#fff"},receiptTop:{flexDirection:"row",alignItems:"center",gap:11},receiptIcon:{width:45,height:45,alignItems:"center",justifyContent:"center",borderRadius:14,backgroundColor:"#EAF1FF"},brand:{color:C.ink,fontSize:18,fontWeight:"900"},receiptSub:{marginTop:3,color:C.muted,fontSize:11},meta:{marginTop:17,padding:12,borderRadius:11,backgroundColor:"#F1F5FD"},metaLine:{marginVertical:2,color:C.muted,fontSize:12},total:{marginVertical:19,color:C.green,fontSize:28,fontWeight:"900"},row:{minHeight:42,paddingVertical:10,flexDirection:"row",justifyContent:"space-between",gap:12,borderBottomWidth:1,borderBottomColor:"#EDF0F5"},label:{color:C.muted,fontSize:12},value:{flex:1,color:C.ink,fontSize:12,fontWeight:"700",textAlign:"right"},footer:{marginTop:20,color:C.muted,fontSize:10,textAlign:"center"},download:{minHeight:52,marginTop:13,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,borderRadius:13,backgroundColor:C.blue},downloadText:{color:"#fff",fontSize:14,fontWeight:"900"},disabled:{opacity:.65},original:{minHeight:44,marginTop:9,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:7,borderWidth:1,borderColor:C.border,borderRadius:12,backgroundColor:"#fff"},originalText:{color:C.blue,fontSize:12,fontWeight:"800"},error:{padding:14,borderRadius:13,backgroundColor:"#FFF0EE"},errorText:{color:"#B42318",fontSize:13},retry:{marginTop:8,color:C.blue,fontSize:13,fontWeight:"800"},
});
