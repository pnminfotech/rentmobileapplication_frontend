import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import DateTimePicker from "@react-native-community/datetimepicker";
import { Archive, Bell, CalendarDays, Check, ChevronDown, Clock3, FileText, Flag, Grid2X2, Send, Trash2 } from "lucide-react-native";
import { archiveAdminNotice, getAdminNotices, publishAdminNotice } from "../../src/api/saasApi";

const C = { bg: "#F6F8F7", card: "#fff", ink: "#102B5C", muted: "#63738A", blue: "#1768CE", border: "#D9E1E7", green: "#258467", red: "#D94D65" };
const initial = { title: "", message: "", category: "general", priority: "normal", expiresAt: "" };
const categories = [["general","General"],["maintenance","Maintenance"],["payment","Payment"],["event","Event"],["urgent","Urgent"]];
const priorities = [["normal","Normal"],["important","Important"],["urgent","Urgent"]];
const filters = [["all","All"],["normal","Normal"],["general","General"],["new","NEW"]];
const categoryLabel = Object.fromEntries(categories);
const priorityLabel = Object.fromEntries(priorities);
const dateLabel = (value) => value ? new Date(value).toLocaleString("en-IN", { day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit" }) : "No expiry";
const recent = (item) => { const time = new Date(item?.publishedAt || item?.createdAt || 0).getTime(); return Number.isFinite(time) && time > 0 && Date.now() - time < 48 * 60 * 60 * 1000; };
const localDateValue = (date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
const localTimeValue = (date) => `${String(date.getHours()).padStart(2,"0")}:${String(date.getMinutes()).padStart(2,"0")}`;

export default function SystemNoticesScreen() {
  const [notices, setNotices] = useState([]);
  const [form, setForm] = useState(initial);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("all");
  const [picker, setPicker] = useState("");
  const [pickerValue, setPickerValue] = useState(new Date());

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setNotices(await getAdminNotices()); }
    catch (e) { setError(e.response?.data?.message || "Unable to load notices."); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const publishedCount = notices.filter((item) => item.isPublished).length;
  const visible = useMemo(() => notices.filter((item) => filter === "normal" ? item.priority === "normal" : filter === "general" ? item.category === "general" : filter === "new" ? recent(item) : true), [notices, filter]);
  const expiry = form.expiresAt ? new Date(form.expiresAt) : null;
  function openPicker(kind) { setPickerValue(expiry && !Number.isNaN(expiry.getTime()) ? expiry : new Date(Date.now()+86400000)); setPicker(kind); }
  function setPickedValue(kind, date) {
    const next = expiry && !Number.isNaN(expiry.getTime()) ? new Date(expiry) : new Date();
    if (kind === "date") next.setFullYear(date.getFullYear(),date.getMonth(),date.getDate()); else next.setHours(date.getHours(),date.getMinutes(),0,0);
    setForm((current) => ({...current,expiresAt:next.toISOString()}));
  }
  async function publish() {
    setError(""); setMessage("");
    if (form.title.trim().length < 3) return setError("Enter a notice title with at least 3 characters.");
    if (form.message.trim().length < 3) return setError("Enter the notice details before publishing.");
    if (expiry && expiry.getTime() <= Date.now()) return setError("Choose an expiry time in the future.");
    setSaving(true);
    try {
      const created = await publishAdminNotice({...form,title:form.title.trim(),message:form.message.trim(),expiresAt:form.expiresAt||null});
      setNotices((current) => [created,...current]); setForm(initial); setFilter("all"); setMessage("Notice published. Tenants can now see it in their dashboard.");
    } catch (e) { setError(e.response?.data?.message || "Unable to publish the notice."); }
    finally { setSaving(false); }
  }
  async function archive(id) {
    setArchiving(id); setError(""); setMessage("");
    try { await archiveAdminNotice(id); setNotices((current) => current.map((item) => item._id === id ? {...item,isPublished:false} : item)); setMessage("Notice archived. It will no longer appear to tenants."); }
    catch (e) { setError(e.response?.data?.message || "Unable to archive the notice."); }
    finally { setArchiving(""); }
  }

  return <View style={s.screen}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <View style={s.hero}><View style={s.heroIcon}><Bell size={25} color="#fff"/></View><View style={{flex:1}}><Text style={s.eyebrow}>TENANT COMMUNICATION</Text><Text style={s.heroTitle}>Notices</Text><Text style={s.heroCopy}>Publish important updates for tenants in your property.</Text></View><View style={s.count}><Text style={s.countValue}>{publishedCount}</Text><Text style={s.countLabel}>Published notices</Text></View></View>
    {error?<Text style={s.error}>{error}</Text>:null}{message?<Text style={s.success}>{message}</Text>:null}
    <View style={s.panel}><View style={s.panelHead}><View style={s.iconTile}><Send size={21} color={C.blue}/></View><View style={{flex:1}}><Text style={s.panelTitle}>Send a notice</Text><Text style={s.panelHint}>Published notices appear in the tenant dashboard and Announcements page.</Text></View></View>
      <Text style={s.label}>Notice title <Text style={s.required}>*</Text></Text><TextInput value={form.title} onChangeText={(title)=>setForm((current)=>({...current,title}))} maxLength={120} placeholder="e.g. Water supply maintenance" placeholderTextColor="#8190A3" style={s.input}/>
      <View style={s.fieldHeading}><Grid2X2 size={16} color={C.blue}/><Text style={s.label}>Category</Text></View><View style={s.optionGrid}>{categories.map(([value,label])=><Pressable key={value} onPress={()=>setForm((current)=>({...current,category:value}))} style={[s.option,form.category===value&&s.optionSelected]}><Text style={[s.optionText,form.category===value&&s.optionTextSelected]}>{label}</Text><ChevronDown size={14} color={form.category===value?C.blue:C.muted}/></Pressable>)}</View>
      <View style={s.fieldHeading}><Flag size={16} color={C.blue}/><Text style={s.label}>Priority</Text></View><View style={s.optionGrid}>{priorities.map(([value,label])=><Pressable key={value} onPress={()=>setForm((current)=>({...current,priority:value}))} style={[s.option,form.priority===value&&s.prioritySelected]}><Text style={[s.optionText,form.priority===value&&s.optionTextSelected]}>{label}</Text><ChevronDown size={14} color={form.priority===value?C.blue:C.muted}/></Pressable>)}</View>
      <Text style={s.label}>Message <Text style={s.required}>*</Text></Text><TextInput value={form.message} onChangeText={(message)=>setForm((current)=>({...current,message}))} maxLength={5000} multiline placeholder="Write the information tenants need to know..." placeholderTextColor="#8190A3" style={s.messageInput}/><Text style={s.charCount}>{form.message.length}/5000</Text>
      <Text style={s.label}>Expiry date and time <Text style={s.optional}>(optional)</Text></Text><View style={s.expiryRow}><Pressable onPress={()=>openPicker("date")} style={s.expiryButton}><CalendarDays size={18} color={C.blue}/><Text style={s.expiryText}>{expiry?expiry.toLocaleDateString("en-IN"):"Choose date"}</Text></Pressable><Pressable onPress={()=>openPicker("time")} style={s.expiryButton}><Clock3 size={18} color={C.blue}/><Text style={s.expiryText}>{expiry?expiry.toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"}):"Choose time"}</Text></Pressable></View><Pressable onPress={()=>setForm((current)=>({...current,expiresAt:""}))} style={s.clearExpiry}><Clock3 size={16} color={C.muted}/><Text style={s.clearText}>Clear expiry</Text></Pressable>
      <Pressable disabled={saving} onPress={publish} style={[s.publishButton,saving&&{opacity:.65}]}>{saving?<ActivityIndicator color="#fff"/>:<><Send size={17} color="#fff"/><Text style={s.publishText}>Publish notice</Text></>}</Pressable>
    </View>
    <View style={s.panel}><View style={s.panelHead}><View style={s.iconTile}><Clock3 size={21} color={C.blue}/></View><View style={{flex:1}}><Text style={s.panelTitle}>Notice history</Text><Text style={s.panelHint}>Review published and archived notices.</Text></View></View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterRow}>{filters.map(([value,label])=><Pressable key={value} onPress={()=>setFilter(value)} style={[s.filterChip,filter===value&&s.filterActive,value==="new"&&s.newChip]}><Text style={[s.filterText,filter===value&&s.filterTextActive,value==="new"&&filter!==value&&s.newText]}>{label}</Text></Pressable>)}<Pressable onPress={()=>setFilter("all")} style={s.resetButton}><Text style={s.resetText}>Reset filters</Text></Pressable></ScrollView>
      {loading?<ActivityIndicator style={{marginTop:20}} color={C.blue}/>:visible.length?visible.map((item,index)=>{const isRecent=recent(item);const color=item.isPublished?C.green:"#7B8797";return <View key={item._id||index} style={[s.noticeCard,{borderLeftColor:color}]}><View style={s.noticeTop}><View style={s.badgeRow}><Text style={s.priorityBadge}>{priorityLabel[item.priority]||"Normal"}</Text><Text style={s.categoryBadge}>{categoryLabel[item.category]||"General"}</Text>{isRecent?<Text style={s.newBadge}>NEW</Text>:null}</View><Text style={[s.liveBadge,!item.isPublished&&s.archivedBadge]}>{item.isPublished?"✓ Published":"Archived"}</Text></View><Text style={s.noticeTitle}>{item.title||"Notice"}</Text><Text style={s.noticeMessage}>{item.message||""}</Text><View style={s.noticeMeta}><CalendarDays size={16} color={C.muted}/><Text style={s.noticeMetaText}>{dateLabel(item.publishedAt||item.createdAt)}</Text></View><View style={s.noticeMeta}><Clock3 size={16} color={C.muted}/><Text style={s.noticeMetaText}>Expires {dateLabel(item.expiresAt)}</Text></View>{item.isPublished?<Pressable disabled={archiving===item._id} onPress={()=>archive(item._id)} style={s.archiveButton}>{archiving===item._id?<ActivityIndicator color={C.ink}/>:<><Archive size={16} color={C.ink}/><Text style={s.archiveText}>Archive</Text></>}</Pressable>:null}</View>}) : <View style={s.empty}><FileText size={28} color={C.blue}/><Text style={s.emptyTitle}>{notices.length?"No notices match this filter":"No notices yet"}</Text><Text style={s.panelHint}>{notices.length?"Choose another filter to see more notices.":"Publish a notice to share it with your tenants."}</Text></View>}
    </View>
  </ScrollView>
  {picker?<DateTimePicker value={pickerValue} mode={picker} display={Platform.OS==="ios"?"spinner":picker==="date"?"calendar":"clock"} minimumDate={new Date()} onValueChange={(_event,date)=>{if(date){setPickerValue(date);setPickedValue(picker,date);}if(Platform.OS==="android")setPicker("");}} onDismiss={()=>setPicker("")}/>:null}{picker&&Platform.OS==="ios"?<Pressable onPress={()=>setPicker("")} style={s.pickerDone}><Text style={s.resetText}>Done</Text></Pressable>:null}</View>;
}

const s=StyleSheet.create({screen:{flex:1,backgroundColor:C.bg},content:{width:"100%",maxWidth:760,alignSelf:"center",padding:15,paddingBottom:110},hero:{flexDirection:"row",alignItems:"center",gap:11,padding:15,marginBottom:12,borderWidth:1,borderColor:C.border,borderRadius:18,backgroundColor:"#EEF5FF"},heroIcon:{width:48,height:48,alignItems:"center",justifyContent:"center",borderRadius:15,backgroundColor:C.blue},eyebrow:{fontSize:9,fontWeight:"900",letterSpacing:1,color:C.blue},heroTitle:{marginTop:2,fontSize:23,fontWeight:"900",color:C.ink},heroCopy:{marginTop:3,fontSize:11,lineHeight:16,color:C.muted},count:{width:82,minHeight:68,alignItems:"center",justifyContent:"center",padding:6,borderWidth:1,borderColor:"#D8E5FA",borderRadius:13,backgroundColor:"#EAF2FF"},countValue:{fontSize:24,fontWeight:"900",color:C.blue},countLabel:{fontSize:9,fontWeight:"800",textAlign:"center",color:C.blue},panel:{padding:14,marginBottom:12,borderWidth:1,borderColor:C.border,borderRadius:18,backgroundColor:C.card},panelHead:{flexDirection:"row",alignItems:"center",gap:10,marginBottom:14},iconTile:{width:42,height:42,alignItems:"center",justifyContent:"center",borderRadius:13,backgroundColor:"#EAF1FF"},panelTitle:{fontSize:18,fontWeight:"900",color:C.ink},panelHint:{marginTop:3,fontSize:12,lineHeight:17,color:C.muted},label:{marginTop:11,marginBottom:6,fontSize:13,fontWeight:"900",color:C.ink},required:{color:C.red},optional:{fontWeight:"500",color:C.muted},input:{minHeight:49,paddingHorizontal:13,borderWidth:1,borderColor:C.border,borderRadius:12,backgroundColor:"#fff",fontSize:14,color:C.ink},fieldHeading:{flexDirection:"row",alignItems:"center",gap:7,marginTop:5},optionGrid:{flexDirection:"row",flexWrap:"wrap",gap:7},option:{minHeight:41,flexGrow:1,flexBasis:"30%",flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:5,paddingHorizontal:10,borderWidth:1,borderColor:C.border,borderRadius:11,backgroundColor:"#F8FAFC"},optionSelected:{borderColor:"#B9D0F3",backgroundColor:"#EAF3FF"},prioritySelected:{borderColor:"#BCE7D2",backgroundColor:"#EFFBF4"},optionText:{fontSize:11,fontWeight:"800",color:C.muted},optionTextSelected:{color:C.blue},messageInput:{minHeight:125,padding:13,borderWidth:1,borderColor:C.border,borderRadius:12,textAlignVertical:"top",fontSize:14,color:C.ink},charCount:{marginTop:4,textAlign:"right",fontSize:11,color:C.muted},expiryRow:{flexDirection:"row",gap:8},expiryButton:{minHeight:47,flex:1,flexDirection:"row",alignItems:"center",gap:7,paddingHorizontal:9,borderWidth:1,borderColor:C.border,borderRadius:12,backgroundColor:"#fff"},expiryText:{flex:1,fontSize:11,fontWeight:"700",color:C.ink},clearExpiry:{minHeight:42,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:7,marginTop:6},clearText:{fontSize:12,fontWeight:"800",color:C.muted},publishButton:{minHeight:51,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:9,marginTop:8,borderRadius:13,backgroundColor:C.blue},publishText:{fontSize:14,fontWeight:"900",color:"#fff"},filterRow:{gap:8,paddingBottom:12},filterChip:{paddingVertical:9,paddingHorizontal:14,borderRadius:17,backgroundColor:"#EAF1FF"},filterActive:{backgroundColor:C.blue},newChip:{backgroundColor:"#FFE5E8"},filterText:{fontSize:12,fontWeight:"900",color:C.blue},filterTextActive:{color:"#fff"},newText:{color:"#C33E52"},resetButton:{minHeight:35,justifyContent:"center",paddingHorizontal:11,borderWidth:1,borderColor:C.border,borderRadius:11},resetText:{fontSize:11,fontWeight:"800",color:C.muted},noticeCard:{padding:13,marginBottom:10,borderWidth:1,borderColor:C.border,borderLeftWidth:5,borderRadius:15,backgroundColor:C.card},noticeTop:{flexDirection:"row",alignItems:"flex-start",justifyContent:"space-between",gap:7},badgeRow:{flex:1,flexDirection:"row",flexWrap:"wrap",gap:6},priorityBadge:{paddingVertical:5,paddingHorizontal:9,borderRadius:15,backgroundColor:"#EAF1FF",fontSize:10,fontWeight:"900",color:C.blue},categoryBadge:{paddingVertical:5,paddingHorizontal:9,borderRadius:15,backgroundColor:"#EEE7FF",fontSize:10,fontWeight:"900",color:"#6846AE"},newBadge:{paddingVertical:5,paddingHorizontal:9,borderRadius:15,backgroundColor:"#FFE5E8",fontSize:10,fontWeight:"900",color:"#C33E52"},liveBadge:{paddingVertical:5,paddingHorizontal:8,borderRadius:15,backgroundColor:"#D9F8E8",fontSize:10,fontWeight:"900",color:C.green},archivedBadge:{backgroundColor:"#EEF1F5",color:"#718096"},noticeTitle:{marginTop:10,textAlign:"center",fontSize:17,fontWeight:"900",color:C.ink},noticeMessage:{marginTop:5,textAlign:"center",fontSize:13,lineHeight:19,color:C.muted},noticeMeta:{flexDirection:"row",alignItems:"center",gap:8,marginTop:11},noticeMetaText:{fontSize:12,color:C.muted},archiveButton:{minHeight:42,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:7,marginTop:12,borderWidth:1,borderColor:C.border,borderRadius:12},archiveText:{fontSize:12,fontWeight:"900",color:C.ink},empty:{alignItems:"center",padding:26},emptyTitle:{marginTop:10,fontSize:15,fontWeight:"900",color:C.ink},error:{padding:11,marginBottom:10,borderRadius:11,backgroundColor:"#FFE8E6",color:"#B42318",fontSize:12},success:{padding:11,marginBottom:10,borderRadius:11,backgroundColor:"#E8F6F1",color:C.green,fontSize:12},pickerDone:{position:"absolute",bottom:0,left:0,right:0,height:46,alignItems:"center",justifyContent:"center",backgroundColor:C.card}});
