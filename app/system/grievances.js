import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { AlertCircle, CheckCircle2, Clock3, Download, FileText, HelpCircle, MessageSquare, RefreshCw, RotateCcw, Search, Send, Wrench, X } from "lucide-react-native";
import * as XLSX from "xlsx";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import FormDateField from "../../src/components/FormDateField";
import { getAdminGrievances, updateAdminGrievance } from "../../src/api/saasApi";

const C = { bg: "#F6F8F7", card: "#fff", ink: "#102B5C", muted: "#63738A", blue: "#1768CE", border: "#D9E1E7", green: "#258467", amber: "#B26B00", red: "#D94D65" };
const statuses = [["all", "All cases"], ["open_cases", "Open cases"], ["open", "Pending action"], ["in_progress", "In progress"], ["resolved", "Resolved"]];
const statusLabel = { open: "Submitted", in_progress: "In progress", resolved: "Resolved", closed: "Closed" };
const formatDate = (value) => value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
const tenantOf = (item) => item?.tenantId && typeof item.tenantId === "object" ? item.tenantId : {};

export default function SystemGrievancesScreen() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [unitFilter, setUnitFilter] = useState("all");
  const [assignedFilter, setAssignedFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selector, setSelector] = useState(null);
  const [selected, setSelected] = useState(null);
  const [draftStatus, setDraftStatus] = useState("open");
  const [reply, setReply] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setRows(await getAdminGrievances()); }
    catch (e) { setError(e.response?.data?.message || "Unable to load tenant grievances."); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const counts = useMemo(() => ({
    total: rows.length,
    resolved: rows.filter((x) => ["resolved", "closed"].includes(x.status)).length,
    progress: rows.filter((x) => x.status === "in_progress").length,
    pending: rows.filter((x) => x.status === "open").length,
    overdue: rows.filter((x) => ["open", "in_progress"].includes(x.status) && Date.now() - new Date(x.createdAt).getTime() > 7 * 86400000).length,
  }), [rows]);
  const propertyOptions = useMemo(() => [...new Set(rows.map((item) => { const t=tenantOf(item); return t.propertyName||t.buildingName||t.building||item.propertyName||""; }).filter(Boolean))].sort(), [rows]);
  const unitOptions = useMemo(() => [...new Set(rows.map((item) => { const t=tenantOf(item); return [t.roomNo&&`Room ${t.roomNo}`,t.bedNo&&`Bed ${t.bedNo}`].filter(Boolean).join(" · "); }).filter(Boolean))].sort(), [rows]);
  const assignedOptions = useMemo(() => [...new Set(rows.map((item) => item.reviewedBy?.name).filter(Boolean))].sort(), [rows]);
  const visible = useMemo(() => rows.filter((item) => {
    const tenant = tenantOf(item);
    const haystack = [tenant.name, tenant.phoneNo, tenant.roomNo, tenant.bedNo, item.subject, item.description].filter(Boolean).join(" ").toLowerCase();
    const property = tenant.propertyName||tenant.buildingName||tenant.building||item.propertyName||"";
    const unit = [tenant.roomNo&&`Room ${tenant.roomNo}`,tenant.bedNo&&`Bed ${tenant.bedNo}`].filter(Boolean).join(" · ");
    const raised = new Date(item.createdAt).getTime();
    const from = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
    return (!search.trim() || haystack.includes(search.trim().toLowerCase())) && (filter === "all" || (filter === "open_cases" ? ["open", "in_progress"].includes(item.status) : item.status === filter)) && (propertyFilter === "all" || property === propertyFilter) && (unitFilter === "all" || unit === unitFilter) && (assignedFilter === "all" || item.reviewedBy?.name === assignedFilter) && (!from || raised >= from) && (!to || raised <= to);
  }), [rows, search, filter, propertyFilter, unitFilter, assignedFilter, fromDate, toDate]);

  function edit(item) {
    setSelected(item); setDraftStatus(item.status || "open"); setReply(item.adminReply || ""); setError(""); setSuccess("");
  }
  async function save() {
    if (!selected) return;
    setSaving(true); setError(""); setSuccess("");
    try {
      const updated = await updateAdminGrievance(selected._id, { status: draftStatus, adminReply: reply.trim() });
      setRows((current) => current.map((row) => row._id === updated._id ? updated : row));
      setSelected(null); setSuccess("Grievance updated. The tenant will receive a notification.");
    } catch (e) { setError(e.response?.data?.message || "Unable to update grievance."); }
    finally { setSaving(false); }
  }
  function resetFilters() { setSearch("");setFilter("all");setPropertyFilter("all");setUnitFilter("all");setAssignedFilter("all");setFromDate("");setToDate(""); }
  async function exportRows() {
    const sheet=XLSX.utils.aoa_to_sheet([["Tenant","Mobile","Room / Bed","Subject","Category","Incident date","Raised on","Status","Assigned to","Description","Admin reply"],...visible.map((item)=>{const t=tenantOf(item);return [t.name||item.tenantName,t.phoneNo||item.tenantPhone,[t.roomNo,t.bedNo].filter(Boolean).join(" / "),item.subject,item.category,item.incidentDate?formatDate(item.incidentDate):"",formatDate(item.createdAt),statusLabel[item.status]||item.status,item.reviewedBy?.name||"",item.description,item.adminReply||""]})]);
    const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,"Grievances");
    if(Platform.OS==="web"){XLSX.writeFile(book,"tenant-grievances.xlsx");return;}
    try { const base64=XLSX.write(book,{type:"base64",bookType:"xlsx"});const uri=`${FileSystem.cacheDirectory}tenant-grievances.xlsx`;await FileSystem.writeAsStringAsync(uri,base64,{encoding:FileSystem.EncodingType.Base64});if(await Sharing.isAvailableAsync())await Sharing.shareAsync(uri,{mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",dialogTitle:"Export grievances",UTI:"org.openxmlformats.spreadsheetml.sheet"});else Alert.alert("Export ready",uri); } catch(e){Alert.alert("Export failed",e.message||"Unable to export grievances.");}
  }

  return <View style={s.screen}>
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <View style={s.hero}><View style={s.heroIcon}><HelpCircle size={26} color="#fff"/></View><View style={{ flex: 1 }}><Text style={s.eyebrow}>TENANT SUPPORT</Text><Text style={s.title}>Grievances</Text><Text style={s.subtitle}>Review tenant concerns, update their status, and reply with a resolution.</Text></View></View>
      {error ? <Text style={s.error}>{error}</Text> : null}{success ? <Text style={s.success}>{success}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quickRow}>{statuses.map(([value, label]) => <Pressable key={value} onPress={() => setFilter(value)} style={[s.quickChip, filter === value && s.quickChipSelected]}><Text style={[s.quickText, filter === value && s.quickTextSelected]}>{label}</Text></Pressable>)}</ScrollView>
      <View style={s.searchBox}><Search size={18} color={C.muted}/><TextInput value={search} onChangeText={setSearch} placeholder="Search grievance, tenant, room, mobile..." placeholderTextColor="#8390A5" style={s.searchInput}/><Pressable onPress={load} accessibilityLabel="Refresh grievances"><RefreshCw size={17} color={C.blue}/></Pressable></View>
      <View style={s.filtersPanel}><Text style={s.filtersTitle}>Property and date filters</Text><View style={s.selectorRow}>{[["property",propertyFilter==="all"?"Property / Building":propertyFilter],["unit",unitFilter==="all"?"Room / Bed":unitFilter],["assigned",assignedFilter==="all"?"Assigned to":assignedFilter]].map(([kind,label])=><Pressable key={kind} onPress={()=>setSelector(kind)} style={s.selector}><Text numberOfLines={1} style={s.selectorText}>{label}</Text><Text style={s.selectorChevron}>⌄</Text></Pressable>)}</View><View style={s.dateRow}><FormDateField label="From date" value={fromDate} onChange={setFromDate} buttonStyle={s.dateInput} labelStyle={s.dateLabel} textStyle={s.dateText}/><FormDateField label="To date" value={toDate} onChange={setToDate} buttonStyle={s.dateInput} labelStyle={s.dateLabel} textStyle={s.dateText}/></View><View style={s.filterFooter}><Text style={s.resultCount}>{visible.length} of {rows.length} grievances</Text><Pressable onPress={resetFilters} style={s.resetButton}><RotateCcw size={14} color={C.muted}/><Text style={s.resetText}>Reset</Text></Pressable></View></View>
      <View style={s.stats}>{[[HelpCircle,"Total",counts.total,"#DCEAFF",C.blue],[CheckCircle2,"Resolved",counts.resolved,"#D9F8E8",C.green],[Clock3,"In progress",counts.progress,"#FFF1C9",C.amber],[AlertCircle,"Pending",counts.pending,"#FFE5E8",C.red],[Clock3,"Overdue",counts.overdue,"#EEE7FF","#7348B5"]].map(([Icon,label,value,bg,color])=><View key={label} style={[s.stat,{backgroundColor:bg}]}><Icon size={19} color={color}/><View style={{flex:1}}><Text style={s.statLabel}>{label}</Text><Text style={[s.statValue,{color}]}>{value}</Text></View></View>)}</View>
      {loading ? <ActivityIndicator style={{ marginTop: 40 }} color={C.blue}/> : visible.length ? visible.map((item,index) => {
        const tenant = tenantOf(item); const unit = [tenant.roomNo ? `Room ${tenant.roomNo}` : "", tenant.bedNo ? `Bed ${tenant.bedNo}` : ""].filter(Boolean).join(" · ") || "Unit not assigned";
        const tone = item.status === "resolved" || item.status === "closed" ? C.green : item.status === "in_progress" ? C.blue : C.amber;
        return <Pressable key={item._id || index} onPress={() => edit(item)} style={[s.caseCard,{borderLeftColor:tone}]}>
          <View style={s.caseTop}><View style={s.caseIcon}><Wrench size={19} color={C.blue}/></View><View style={{flex:1}}><Text style={s.tenantName}>{tenant.name || item.tenantName || "Tenant"}</Text><Text style={s.tenantMeta}>{unit} · {tenant.phoneNo || item.tenantPhone || "No mobile"}</Text></View><Text style={[s.status,{color:tone,backgroundColor:item.status === "resolved" || item.status === "closed" ? "#E2F5E9" : item.status === "in_progress" ? "#E2F0FF" : "#FFF1D6"}]}>{statusLabel[item.status] || item.status || "Submitted"}</Text></View>
          <View style={s.caseGrid}><View style={s.caseCell}><Text style={s.metaLabel}>GRIEVANCE (SUBJECT)</Text><Text style={s.subject}>{item.subject || "Tenant grievance"}</Text></View><View style={s.caseCell}><Text style={s.metaLabel}>CATEGORY</Text><Text style={s.category}>{String(item.category || "Other").replace(/_/g," ")}</Text></View><View style={s.caseCell}><Text style={s.metaLabel}>RAISED ON</Text><Text style={s.caseValue}>{formatDate(item.createdAt)}</Text></View><View style={s.caseCell}><Text style={s.metaLabel}>DESCRIPTION</Text><Text style={s.caseValue} numberOfLines={3}>{item.description || "—"}</Text></View></View>
          {item.adminReply ? <View style={s.replyPreview}><MessageSquare size={15} color={C.blue}/><Text numberOfLines={2} style={s.replyText}>{item.adminReply}</Text></View> : null}<Text style={s.editText}>Tap to review and reply</Text>
        </Pressable>;
      }) : <View style={s.empty}><FileText size={30} color={C.blue}/><Text style={s.emptyTitle}>{rows.length ? "No grievances match this filter" : "No grievances yet"}</Text><Text style={s.subtitle}>{rows.length ? "Change the search or status filter." : "Tenant submissions will appear here."}</Text></View>}
      <Pressable onPress={exportRows} disabled={!visible.length} style={[s.exportButton,!visible.length&&{opacity:.5}]}><Download size={17} color={C.blue}/><Text style={s.exportText}>Download Excel ({visible.length})</Text></Pressable>
    </ScrollView>
    <Modal transparent visible={Boolean(selector)} animationType="fade" onRequestClose={()=>setSelector(null)}><View style={s.selectorBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={()=>setSelector(null)}/><View style={s.selectorModal}><Text style={s.modalTitle}>{selector==="property"?"Property / Building":selector==="unit"?"Room / Bed":"Assigned to"}</Text>{["all",...(selector==="property"?propertyOptions:selector==="unit"?unitOptions:assignedOptions)].map((value,index)=><Pressable key={`${value}-${index}`} onPress={()=>{if(selector==="property")setPropertyFilter(value);else if(selector==="unit")setUnitFilter(value);else setAssignedFilter(value);setSelector(null);}} style={s.selectorOption}><Text style={s.selectorOptionText}>{value==="all"?"All":value}</Text></Pressable>)}</View></View></Modal>
    <Modal visible={Boolean(selected)} transparent animationType="slide" onRequestClose={() => setSelected(null)}><View style={s.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setSelected(null)}/><View style={s.modal}><View style={s.modalHead}><Text style={s.modalTitle}>Review grievance</Text><Pressable accessibilityLabel="Close" onPress={() => setSelected(null)} style={s.close}><X size={20} color={C.ink}/></Pressable></View><ScrollView keyboardShouldPersistTaps="handled"><Text style={s.subject}>{selected?.subject || "Tenant grievance"}</Text><Text style={s.tenantMeta}>{tenantOf(selected).name || selected?.tenantName || "Tenant"} · {formatDate(selected?.createdAt)}</Text><Text style={s.modalLabel}>Description</Text><Text style={s.caseValue}>{selected?.description || "—"}</Text>{selected?.incidentDate ? <Text style={s.tenantMeta}>Incident date: {formatDate(selected.incidentDate)}</Text> : null}{selected?.attachments?.length ? <View><Text style={s.modalLabel}>Attachments</Text>{selected.attachments.map((file,i)=><Text key={file.fileId || file.url || i} style={s.caseValue}>{file.filename || `Attachment ${i+1}`} · {file.url ? "Available" : "No URL"}</Text>)}</View> : null}<Text style={s.modalLabel}>Status</Text><View style={s.statusChoices}>{[["open","Submitted"],["in_progress","In progress"],["resolved","Resolved"],["closed","Closed"]].map(([value,label])=><Pressable key={value} onPress={() => setDraftStatus(value)} style={[s.choice,draftStatus === value && s.choiceActive]}><Text style={[s.choiceText,draftStatus === value && s.choiceTextActive]}>{label}</Text></Pressable>)}</View><Text style={s.modalLabel}>Reply to tenant</Text><TextInput value={reply} onChangeText={setReply} multiline maxLength={3000} placeholder="Write a response or resolution..." placeholderTextColor="#8390A5" style={s.replyInput}/><Text style={s.characterCount}>{reply.length}/3000</Text>{error ? <Text style={s.error}>{error}</Text> : null}<Pressable disabled={saving} onPress={save} style={[s.saveButton,saving&&{opacity:.65}]}>{saving?<ActivityIndicator color="#fff"/>:<><Send size={17} color="#fff"/><Text style={s.saveText}>Save update</Text></>}</Pressable></ScrollView></View></View></Modal>
  </View>;
}

const s = StyleSheet.create({
  screen:{flex:1,backgroundColor:C.bg},content:{maxWidth:760,width:"100%",alignSelf:"center",padding:16,paddingBottom:110},hero:{flexDirection:"row",alignItems:"center",gap:13,padding:17,marginBottom:13,borderWidth:1,borderColor:C.border,borderRadius:18,backgroundColor:"#EEF5FF"},heroIcon:{width:52,height:52,alignItems:"center",justifyContent:"center",borderRadius:16,backgroundColor:C.blue},eyebrow:{fontSize:10,fontWeight:"900",letterSpacing:1,color:C.blue},title:{marginTop:3,fontSize:25,fontWeight:"900",color:C.ink},subtitle:{marginTop:4,fontSize:13,lineHeight:19,color:C.muted},quickRow:{gap:8,paddingBottom:11},quickChip:{paddingVertical:9,paddingHorizontal:13,borderWidth:1,borderColor:C.border,borderRadius:20,backgroundColor:C.card},quickChipSelected:{backgroundColor:C.blue,borderColor:C.blue},quickText:{fontSize:12,fontWeight:"800",color:C.ink},quickTextSelected:{color:"#fff"},searchBox:{minHeight:48,flexDirection:"row",alignItems:"center",gap:9,paddingHorizontal:12,marginBottom:12,borderWidth:1,borderColor:C.border,borderRadius:13,backgroundColor:C.card},searchInput:{flex:1,minWidth:0,paddingVertical:10,color:C.ink,fontSize:13},filtersPanel:{padding:12,marginBottom:12,borderWidth:1,borderColor:C.border,borderRadius:15,backgroundColor:C.card},filtersTitle:{marginBottom:9,fontSize:13,fontWeight:"900",color:C.ink},selectorRow:{flexDirection:"row",flexWrap:"wrap",gap:7},selector:{minHeight:43,flexGrow:1,flexBasis:"30%",flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:5,paddingHorizontal:9,borderWidth:1,borderColor:C.border,borderRadius:11,backgroundColor:"#fff"},selectorText:{flex:1,fontSize:10,fontWeight:"700",color:C.ink},selectorChevron:{fontSize:14,color:C.muted},dateRow:{flexDirection:"row",gap:8,marginTop:1},dateInput:{height:43,paddingHorizontal:7,borderRadius:10},dateLabel:{marginTop:10,marginBottom:5,fontSize:10},dateText:{fontSize:10},filterFooter:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginTop:9},resultCount:{fontSize:11,color:C.muted},resetButton:{minHeight:34,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:5,paddingHorizontal:9,borderWidth:1,borderColor:C.border,borderRadius:10},resetText:{fontSize:10,fontWeight:"800",color:C.muted},stats:{flexDirection:"row",flexWrap:"wrap",gap:8,marginBottom:12},stat:{flexGrow:1,flexBasis:"30%",minHeight:68,flexDirection:"row",alignItems:"center",gap:8,padding:10,borderWidth:1,borderColor:"rgba(255,255,255,.8)",borderRadius:14},statLabel:{fontSize:10,fontWeight:"700",color:C.muted},statValue:{marginTop:2,fontSize:19,fontWeight:"900"},caseCard:{padding:13,marginBottom:11,borderWidth:1,borderColor:C.border,borderLeftWidth:5,borderRadius:16,backgroundColor:C.card},caseTop:{flexDirection:"row",alignItems:"center",gap:9},caseIcon:{width:39,height:39,alignItems:"center",justifyContent:"center",borderRadius:12,backgroundColor:"#EAF1FF"},tenantName:{fontSize:15,fontWeight:"900",color:C.ink},tenantMeta:{marginTop:3,fontSize:11,color:C.muted},status:{overflow:"hidden",paddingVertical:6,paddingHorizontal:9,borderRadius:14,fontSize:10,fontWeight:"900"},caseGrid:{flexDirection:"row",flexWrap:"wrap",marginTop:11,borderWidth:1,borderColor:"#E8EDF3",borderRadius:12,overflow:"hidden"},caseCell:{width:"50%",minHeight:67,padding:10,borderWidth:.5,borderColor:"#E8EDF3"},metaLabel:{fontSize:9,fontWeight:"900",letterSpacing:.4,color:"#71809B"},subject:{marginTop:5,fontSize:15,fontWeight:"900",color:C.ink},category:{alignSelf:"flex-start",marginTop:5,paddingHorizontal:9,paddingVertical:5,borderRadius:15,backgroundColor:"#EAF3FF",fontSize:11,fontWeight:"800",color:C.blue,textTransform:"capitalize"},caseValue:{marginTop:5,fontSize:12,lineHeight:18,color:C.ink},replyPreview:{flexDirection:"row",alignItems:"flex-start",gap:7,marginTop:10,padding:9,borderRadius:10,backgroundColor:"#F1F6FD"},replyText:{flex:1,fontSize:12,lineHeight:17,color:C.muted},editText:{marginTop:9,textAlign:"right",fontSize:11,fontWeight:"800",color:C.blue},empty:{alignItems:"center",justifyContent:"center",padding:30,borderWidth:1,borderColor:C.border,borderRadius:16,backgroundColor:C.card},emptyTitle:{marginTop:12,fontSize:16,fontWeight:"900",color:C.ink},error:{padding:11,marginBottom:10,borderRadius:11,backgroundColor:"#FFE8E6",color:"#B42318",fontSize:12},success:{padding:11,marginBottom:10,borderRadius:11,backgroundColor:"#E8F6F1",color:C.green,fontSize:12},exportButton:{minHeight:46,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,marginTop:3,borderWidth:1,borderColor:C.blue,borderRadius:12,backgroundColor:"#EAF3FF"},exportText:{fontSize:13,fontWeight:"900",color:C.blue},selectorBackdrop:{flex:1,justifyContent:"center",padding:22,backgroundColor:"rgba(10,27,56,.4)"},selectorModal:{maxHeight:"75%",padding:16,borderRadius:18,backgroundColor:C.card},selectorOption:{minHeight:44,justifyContent:"center",paddingHorizontal:10,borderBottomWidth:1,borderBottomColor:"#EDF0F4"},selectorOptionText:{fontSize:13,color:C.ink},modalBackdrop:{flex:1,justifyContent:"flex-end",backgroundColor:"rgba(10,27,56,.45)"},modal:{maxHeight:"86%",padding:17,paddingBottom:28,borderTopLeftRadius:22,borderTopRightRadius:22,backgroundColor:C.card},modalHead:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:12},modalTitle:{fontSize:20,fontWeight:"900",color:C.ink},close:{width:38,height:38,alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:C.border,borderRadius:12},modalLabel:{marginTop:15,marginBottom:7,fontSize:13,fontWeight:"900",color:C.ink},statusChoices:{flexDirection:"row",flexWrap:"wrap",gap:7},choice:{paddingVertical:8,paddingHorizontal:10,borderWidth:1,borderColor:C.border,borderRadius:18},choiceActive:{backgroundColor:C.blue,borderColor:C.blue},choiceText:{fontSize:11,fontWeight:"800",color:C.ink},choiceTextActive:{color:"#fff"},replyInput:{minHeight:105,padding:12,borderWidth:1,borderColor:C.border,borderRadius:12,textAlignVertical:"top",color:C.ink,fontSize:13},characterCount:{marginTop:4,textAlign:"right",fontSize:10,color:C.muted},saveButton:{minHeight:48,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,marginTop:12,borderRadius:12,backgroundColor:C.blue},saveText:{fontSize:14,fontWeight:"900",color:"#fff"}
});
