import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { ArrowRight, Bell, CalendarDays, CheckCircle2, Clock3, CreditCard, FileText, Home, Wrench, Upload } from "lucide-react-native";
import Svg, { Circle } from "react-native-svg";
import { getTenantMe, getTenantRents, tenantApi } from "../../src/api/tenantAuthApi";
import { clearTenantAuthToken } from "../../src/storage/tenantAuthStorage";

const colors = { bg: "#F4F3FB", card: "#FFFFFF", ink: "#102B5C", muted: "#627491", blue: "#1769E7", border: "#DCE6F5", green: "#19A363", amber: "#ED9B00", purple: "#843FE2" };
const money = (value = 0) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value) || 0);
const formatDate = (value, options = { day: "2-digit", month: "short", year: "numeric" }) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-IN", options);
};
const formatActivityDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
};
const RENT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function rentMonthIndex(value) {
  const match = String(value || "").trim().match(/^([A-Za-z]{3})-(\d{2}|\d{4})$/);
  if (!match) return null;
  const month = RENT_MONTHS.findIndex((item) => item.toLowerCase() === match[1].toLowerCase());
  if (month < 0) return null;
  const year = Number(match[2]);
  return (match[2].length === 2 ? 2000 + year : year) * 12 + month;
}
function rentCycleStart(tenant, cycleIndex) {
  const joined = tenant?.joiningDate ? new Date(tenant.joiningDate) : null;
  if (!joined || Number.isNaN(joined.getTime()) || cycleIndex == null) return null;
  const firstMonth = rentMonthIndex(tenant?.firstRentMonth) ?? joined.getFullYear() * 12 + joined.getMonth();
  const cycleStart = new Date(joined);
  cycleStart.setHours(0, 0, 0, 0);
  // Keep the same native Date month rollover the backend uses for cycle starts.
  cycleStart.setMonth(cycleStart.getMonth() + cycleIndex - firstMonth);
  return cycleStart;
}
function rentCycleEnd(tenant, cycleIndex) {
  const cycleStart = rentCycleStart(tenant, cycleIndex);
  if (!cycleStart) return null;
  const cycleEnd = new Date(cycleStart);
  cycleEnd.setMonth(cycleEnd.getMonth() + 1);
  return cycleEnd;
}
function rentEntryMonthIndex(entry) {
  const byMonth = rentMonthIndex(entry?.month);
  if (byMonth != null) return byMonth;
  const date = entry?.date || entry?.createdAt ? new Date(entry.date || entry.createdAt) : null;
  return date && !Number.isNaN(date.getTime()) ? date.getFullYear() * 12 + date.getMonth() : null;
}
function getPaymentRecords(rents = []) {
  return rents.flatMap((rent) => {
    const items = Array.isArray(rent?.payments) && rent.payments.length ? rent.payments : [rent];
    return items.map((payment, index) => ({
      key: payment?._id || `${rent?._id || rent?.month || "rent"}-${index}`,
      amount: Number(payment?.amount ?? payment?.rentAmount ?? rent?.rentAmount ?? rent?.amount) || 0,
      date: payment?.date || rent?.date || rent?.createdAt,
    }));
  }).filter((item) => item.amount > 0).sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
}

export default function TenantHomeScreen() {
  const router = useRouter();
  const { _refresh } = useLocalSearchParams();
  const [tenant, setTenant] = useState(null);
  const [rentData, setRentData] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [grievances, setGrievances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const [profileResult, rentResult, noticeResult, grievanceResult] = await Promise.allSettled([
      getTenantMe(), getTenantRents(), tenantApi.get("/tenant/announcements"), tenantApi.get("/tenant/grievances"),
    ]);
    if (profileResult.status === "fulfilled") setTenant(profileResult.value);
    if (rentResult.status === "fulfilled") setRentData(rentResult.value);
    if (noticeResult.status === "fulfilled") setAnnouncements(Array.isArray(noticeResult.value.data) ? noticeResult.value.data : []);
    if (grievanceResult.status === "fulfilled") setGrievances(Array.isArray(grievanceResult.value.data) ? grievanceResult.value.data : []);
    const failed = [profileResult, rentResult, noticeResult, grievanceResult].filter((result) => result.status === "rejected").map((result) => result.reason);
    if (failed.some((reason) => [401, 403].includes(reason?.response?.status))) {
      await clearTenantAuthToken();
      router.replace("/login");
    } else if (profileResult.status === "rejected") {
      setError(profileResult.reason?.response?.data?.message || "Unable to load your tenant account.");
    }
    setLoading(false);
  }, [router]);

  useFocusEffect(useCallback(() => { load(); }, [load, _refresh]));

  const dueMonths = Array.isArray(rentData?.dueMonths) ? rentData.dueMonths : [];
  const dueTotal = Number(rentData?.totalDue) || dueMonths.reduce((sum, item) => sum + (Number(item.outstanding ?? item.amount) || 0), 0);
  const activeRequests = grievances.filter((item) => ["open", "pending", "in_progress", "under review", "submitted"].includes(String(item.status || "").toLowerCase()));
  const baseRent = Number(rentData?.baseRent ?? tenant?.baseRent ?? tenant?.rentAmount ?? 0);
  const rentRecords = Array.isArray(rentData?.rents) ? rentData.rents : [];
  const paymentRecords = useMemo(() => getPaymentRecords(rentRecords), [rentRecords]);
  const roomLabel = tenant?.propertyType === "shop"
    ? `Shop ${tenant?.roomNo || tenant?.shopNo || "—"}`
    : `${tenant?.roomNo || "—"}${tenant?.bedNo ? ` / ${tenant.bedNo}` : ""}`;
  const pendingCycleIndexes = new Set(dueMonths.map((item) => rentMonthIndex(item.month)).filter((index) => index != null));
  const paidCycles = new Set(rentRecords.filter((item) => Number(item.rentAmount ?? item.amount) > 0).map(rentEntryMonthIndex).filter((index) => index != null && !pendingCycleIndexes.has(index)));
  const paidMonthCount = paidCycles.size;
  const now = new Date();
  const joined = tenant?.joiningDate ? new Date(tenant.joiningDate) : null;
  const firstCycleIndex = rentMonthIndex(tenant?.firstRentMonth) ?? (joined && !Number.isNaN(joined.getTime()) ? joined.getFullYear() * 12 + joined.getMonth() : null);
  let currentCycleIndex = null;
  if (firstCycleIndex != null && joined && !Number.isNaN(joined.getTime())) {
    for (let offset = 0; offset < 1200; offset += 1) {
      const candidate = firstCycleIndex + offset;
      const start = rentCycleStart(tenant, candidate);
      if (!start || start > now) break;
      const end = rentCycleEnd(tenant, candidate);
      if (!end || now < end) { currentCycleIndex = candidate; break; }
    }
  }
  const currentDue = currentCycleIndex == null ? null : dueMonths.find((item) => rentMonthIndex(item.month) === currentCycleIndex);
  const currentRecord = currentCycleIndex == null ? null : rentRecords.find((item) => rentEntryMonthIndex(item) === currentCycleIndex);
  const currentCycleEnd = currentCycleIndex == null ? null : rentCycleEnd(tenant, currentCycleIndex);
  const currentMonthStatus = currentDue
    ? "Pending"
    : currentRecord && Number(currentRecord.rentAmount ?? currentRecord.amount) > 0
      ? "Paid"
      : currentCycleEnd
        ? currentCycleEnd > now ? "Not due" : "Paid"
        : "—";
  const upcomingCycleIndex = currentCycleIndex == null ? null : currentCycleIndex + (currentMonthStatus === "Paid" ? 1 : 0);
  const upcomingPaymentDate = dueMonths[0]?.dueDate || dueMonths[0]?.cycleEnd || (upcomingCycleIndex == null ? null : rentCycleEnd(tenant, upcomingCycleIndex));
  const upcomingPaymentMonth = dueMonths[0]?.label || dueMonths[0]?.month || (upcomingCycleIndex == null ? "Rent" : `${RENT_MONTHS[upcomingCycleIndex % 12]}-${String(Math.floor(upcomingCycleIndex / 12)).slice(-2)}`);
  const notices = [
    ...announcements.slice(0, 3).map((item) => ({ type: "notice", title: item.title || item.subject || "Property notice", detail: item.message || item.body || item.content || "There is a new property notice.", category: item.category, date: item.publishedAt || item.createdAt, isNew: Date.now() - new Date(item.publishedAt || item.createdAt || 0).getTime() < 48 * 60 * 60 * 1000 })),
    ...(dueTotal > 0 ? dueMonths.slice(0, 2).map((item) => ({ type: "due", title: `Rent due · ${item.label || item.month || "Pending month"}`, detail: `${money(item.outstanding ?? item.amount)} pending · due ${formatDate(item.dueDate || item.cycleEnd)}.` })) : [{ type: "clear", title: "Rent is up to date", detail: "There are no outstanding rent payments." }]),
  ];
  const activity = [
    ...paymentRecords.slice(0, 3).map((item) => ({ key: item.key, type: "payment", title: "Payment recorded", detail: `${money(item.amount)} payment recorded.`, date: item.date })),
    ...(tenant?.createdAt ? [{ key: "account-created", type: "account", title: "Account created", detail: "Your tenant account was created.", date: tenant.createdAt }] : []),
  ].slice(0, 4);
  const circleLength = 2 * Math.PI * 44;
  const paidProgress = Math.min(paidMonthCount / 12, 1);

  return <ScrollView style={s.screen} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
    {loading ? <ActivityIndicator style={{ marginTop: 90 }} size="large" color={colors.blue} /> : <>
      {error ? <Pressable onPress={load} style={s.error}><Text style={s.errorText}>{error} · Tap to retry</Text></Pressable> : null}
      {announcements.length ? <NoticeTicker text={`${announcements[0].title || "Property notice"}  ·  ${announcements[0].message || "View important notice"}`} onPress={() => router.push("/tenant/notices")} /> : null}
      <View style={s.kpis}>
        <Kpi icon={Home} label="My room" value={roomLabel} tint="#DCEEFF" accent="#1769DF" />
        <Kpi icon={IndianRupeeIcon} label="Base rent" value={money(baseRent)} detail=" / month" tint="#DCEBFF" accent="#347DE0" />
        <Kpi icon={CalendarDays} label="Rent status" value={currentMonthStatus} tint={currentMonthStatus === "Pending" ? "#FFE5E8" : currentMonthStatus === "Not due" ? "#FFF4D3" : "#D9F8E8"} accent={currentMonthStatus === "Pending" ? "#E05263" : currentMonthStatus === "Not due" ? "#ED9B00" : "#19A363"} valueColor={currentMonthStatus === "Pending" ? "#C33E52" : currentMonthStatus === "Not due" ? "#A76B00" : "#168252"} />
        <Kpi icon={Wrench} label="Open requests" value={String(activeRequests.length)} tint="#F1E7FF" accent="#843FE2" />
      </View>
      <Pressable accessibilityRole="button" onPress={() => router.push("/tenant/rent")} style={[s.card,s.dueSummary]}><View style={s.dueSummaryIcon}><CreditCard size={21} color={colors.blue}/></View><View style={{flex:1}}><Text style={s.dueSummaryLabel}>Total rent outstanding</Text><Text style={s.dueSummaryAmount}>{money(dueTotal)}</Text><Text style={s.dueSummaryHint}>{dueMonths.length?`${dueMonths.length} billing month${dueMonths.length===1?"":"s"} · Tap to view month-wise dues`:"No pending rent months"}</Text></View><ArrowRight size={19} color={colors.blue}/></Pressable>

      <View style={[s.card,s.welcome]}>
        <Image source={require("../../assets/images/hostel-welcome.png")} resizeMode="contain" style={s.welcomeImage} />
        <View style={s.welcomeCopy}><Text style={s.welcomeTitle}>Welcome, {tenant?.name || "Tenant"} <Text>👋</Text></Text><View style={s.welcomeDate}><CalendarDays size={14} color={colors.blue}/><Text style={s.welcomeDateText}>Today is {new Date().toLocaleString("en-IN",{weekday:"long",day:"2-digit",month:"2-digit",year:"numeric"})}, {new Date().toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"})}</Text></View><Text style={s.welcomeText}>Manage your rent, stay details, requests and other services here.</Text></View>
      </View>

      <View style={s.card}><SectionTitle icon={Wrench} title="Quick Actions" tint="#FFF4C9" iconColor="#FFB300"/><View style={s.quickGrid}>
        <QuickAction label="Pay Rent" path="/tenant/payments" icon={CreditCard} tint="#E7F3FF" color="#0870E8" onPress={() => router.push("/tenant/payments")}/>
        <QuickAction label="Raise Maintenance" path="/tenant/support" icon={Wrench} tint="#E7F9EE" color="#15A45A" onPress={() => router.push("/tenant/support")}/>
        <QuickAction label="Upload Document" path="/tenant/documents" icon={Upload} tint="#FFF5DF" color="#ED9B00" onPress={() => router.push("/tenant/documents")}/>
        <QuickAction label="Move-out Request" path="/tenant/leave" icon={ArrowRight} tint="#F2EAFF" color="#773EE0" onPress={() => router.push("/tenant/leave")}/>
      </View></View>

      <View style={s.card}><SectionTitle icon={FileText} title="Lease Summary" action="View details" onAction={() => router.push("/tenant/profile")}/><View style={s.leaseRows}>
        <LeaseRow label="Room / Bed" value={roomLabel}/><LeaseRow label="Rent amount" value={`${money(baseRent)} / month`}/><LeaseRow label="Lease start" value={formatDate(tenant?.joiningDate)}/><LeaseRow label="Lease end" value={tenant?.leaveDate?formatDate(tenant.leaveDate):"—"} last/>
      </View></View>

      <View style={s.card}><SectionTitle icon={Home} title="Rent Overview"/><View style={s.rentOverview}>
        <View style={s.donut}><Svg width={116} height={116} viewBox="0 0 116 116"><Circle cx="58" cy="58" r="44" fill="none" stroke="#E9EEF6" strokeWidth="17"/><Circle cx="58" cy="58" r="44" fill="none" stroke="#23BD6B" strokeWidth="17" strokeDasharray={`${circleLength*paidProgress} ${circleLength}`} strokeLinecap="round" rotation={-90} origin="58, 58"/></Svg><View style={s.donutLabel}><Text style={s.donutValue}>{currentMonthStatus}</Text><Text style={s.donutCaption}>This cycle</Text></View></View>
        <View style={s.legend}><Legend color="#22BA67" label="Paid months" value={paidMonthCount}/><Pressable onPress={() => router.push("/tenant/rent")} style={s.legendRow}><View style={[s.dot,{backgroundColor:"#FFB600"}]}/><Text style={s.legendText}>Pending months</Text><Text style={s.legendCount}>{dueMonths.length}</Text></Pressable><Legend color="#ED4545" label="Overdue months" value={dueMonths.filter((item)=>item.dueDate&&new Date(item.dueDate)<new Date()).length}/></View>
      </View></View>

      <View style={s.card}><SectionTitle icon={CalendarDays} title="Upcoming Payment"/><View style={s.upcoming}><Text style={s.upcomingAmount}>{money(dueMonths[0]?.outstanding??dueMonths[0]?.amount??baseRent)}</Text><View style={s.upcomingDate}><CalendarDays size={15} color={colors.blue}/><Text style={s.upcomingDateText}>{upcomingPaymentDate?`Next due ${formatDate(upcomingPaymentDate)} · ${upcomingPaymentMonth}`:`Next due · ${new Date().toLocaleString("en-IN",{month:"short",year:"numeric"})}`}</Text></View><Pressable onPress={() => router.push("/tenant/payments")} style={s.payNow}><CreditCard size={17} color="#fff"/><Text style={s.payNowText}>Pay Now</Text></Pressable></View></View>

      <View style={s.card}><SectionTitle icon={Wrench} title="Maintenance Requests" action="View all" onAction={() => router.push("/tenant/support")}/><View style={s.maintenanceStatus}><View style={[s.roundIcon,{backgroundColor:"#E5F9ED"}]}>{activeRequests.length?<Clock3 size={23} color={colors.green}/>:<CheckCircle2 size={23} color={colors.green}/>}</View><View style={{flex:1}}><Text style={s.maintenanceTitle}>{activeRequests.length?`${activeRequests.length} active request${activeRequests.length===1?"":"s"}`:"No active requests"}</Text><Text style={s.maintenanceHint}>{activeRequests.length?"Support is reviewing your submitted grievances.":"Raise a request if you need maintenance support."}</Text></View></View><Pressable onPress={() => router.push("/tenant/support")} style={s.maintenanceCta}><Wrench size={17} color={colors.blue}/><Text style={s.maintenanceCtaText}>Raise Maintenance Request</Text></Pressable></View>

      <View style={s.card}><SectionTitle icon={Clock3} title="Recent Activity" action="View all" onAction={() => router.push("/tenant/payments")}/>{activity.length?activity.map((item)=><ActivityRow key={item.key} item={item}/>):<Text style={s.empty}>Your recent activity will appear here.</Text>}</View>

      <View style={s.card}><SectionTitle icon={Bell} title="Important Notices" action="View all" onAction={() => router.push("/tenant/notices")}/><View style={s.noticeList}>{notices.map((item,index)=><Pressable key={`${item.title}-${index}`} onPress={() => item.type==="notice"&&router.push("/tenant/notices")} style={[s.notice,item.type==="clear"?s.noticeGreen:item.type==="due"?s.noticeAmber:s.noticeBlue]}><View style={s.noticeIcon}>{item.type==="clear"?<CheckCircle2 size={19} color={colors.green}/>:<Bell size={18} color={item.type==="due"?colors.amber:colors.blue}/>}</View><View style={{flex:1}}><Text style={s.noticeTitle}>{item.title}{item.isNew?<Text style={s.newTag}>  NEW</Text>:null}</Text>{item.category?<Text style={s.noticeCategory}>{String(item.category).toUpperCase()}</Text>:null}<Text style={s.noticeDetail}>{item.detail}</Text>{item.date?<Text style={s.noticeDate}>{formatActivityDate(item.date)}</Text>:null}</View></Pressable>)}</View></View>
    </>}
  </ScrollView>;
}

function IndianRupeeIcon({size=20,color=colors.green}) { return <Text style={{fontSize:size+3,fontWeight:"800",color}}>₹</Text>; }
function Kpi({icon:Icon,label,value,detail,tint,accent,valueColor}) { return <View style={[s.kpi,{backgroundColor:tint,borderLeftColor:accent}]}><View style={s.kpiIcon}><Icon size={21} color={accent}/></View><View style={{flex:1,minWidth:0}}><Text style={s.kpiLabel}>{label}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={[s.kpiValue,{color:valueColor||colors.ink}]}>{value}<Text style={s.kpiDetail}>{detail}</Text></Text></View></View>; }
function SectionTitle({icon:Icon,title,action,onAction,tint,iconColor}) { return <View style={s.sectionHeader}><View style={s.sectionTitleWrap}>{tint?<View style={[s.sectionIcon,{backgroundColor:tint}]}><Icon size={17} color={iconColor||colors.blue}/></View>:<Icon size={20} color={colors.blue}/>}<Text style={s.sectionTitle}>{title}</Text></View>{action?<Pressable onPress={onAction} hitSlop={8}><Text style={s.viewAll}>{action}</Text></Pressable>:null}</View>; }
function QuickAction({label,icon:Icon,tint,color,onPress}) { return <Pressable onPress={onPress} style={s.quickAction}><View style={[s.quickIcon,{backgroundColor:tint}]}><Icon size={23} color={color}/></View><Text style={s.quickText}>{label}</Text></Pressable>; }
function LeaseRow({label,value,last}) { return <View style={[s.leaseRow,last&&s.lastRow]}><Text style={s.leaseLabel}>{label}</Text><Text style={s.leaseValue} numberOfLines={1}>{value}</Text></View>; }
function Legend({color,label,value}) { return <View style={s.legendRow}><View style={[s.dot,{backgroundColor:color}]}/><Text style={s.legendText}>{label}</Text><Text style={s.legendCount}>{value}</Text></View>; }
function ActivityRow({item}) { const isPayment=item.type==="payment"; return <View style={s.activityRow}><View style={[s.activityIcon,isPayment?s.activityGreen:s.activityBlue]}>{isPayment?<CreditCard size={18} color={colors.green}/>:<Bell size={17} color={colors.blue}/>}</View><View style={{flex:1}}><Text style={s.activityTitle}>{item.title}</Text><Text style={s.activityDetail}>{item.detail}</Text><Text style={s.activityDate}>{formatActivityDate(item.date)}</Text></View></View>; }

function NoticeTicker({ text, onPress }) {
  const animation = useRef(new Animated.Value(0)).current;
  const [viewportWidth, setViewportWidth] = useState(0);
  const [textWidth, setTextWidth] = useState(0);
  const distance = Math.max(textWidth + 36, viewportWidth + 36);

  useEffect(() => {
    if (!viewportWidth || !textWidth) return undefined;
    animation.setValue(0);
    const loop = Animated.loop(Animated.timing(animation, {
      toValue: -distance,
      duration: Math.max(7000, distance * 32),
      useNativeDriver: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [animation, distance, textWidth, viewportWidth]);

  return <Pressable accessibilityRole="button" accessibilityLabel={`Important notice: ${text}`} onPress={onPress} style={s.ticker} onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}>
    <Animated.View style={[s.tickerTrack, { transform: [{ translateX: animation }] }]}>
      {[0, 1].map((copy) => <View key={copy} accessible={false} style={[s.tickerSegment, { width: distance }]}>
        <View onLayout={copy === 0 ? (event) => setTextWidth(event.nativeEvent.layout.width) : undefined} style={s.tickerContent}><View style={s.tickerBadge}><Text style={s.tickerBadgeText}>NEW</Text></View><Text numberOfLines={1} style={s.tickerText}>{text}</Text></View>
      </View>)}
    </Animated.View>
  </Pressable>;
}

const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:colors.bg},content:{paddingHorizontal:14,paddingTop:12,paddingBottom:20,gap:12},
  ticker:{height:34,justifyContent:"center",overflow:"hidden",borderWidth:1,borderColor:"#E53E52",backgroundColor:"#fff"},tickerTrack:{flexDirection:"row",alignItems:"center"},tickerSegment:{flexShrink:0,justifyContent:"center",paddingLeft:10,paddingRight:26},tickerContent:{alignSelf:"flex-start",flexDirection:"row",alignItems:"center",gap:9},tickerBadge:{paddingHorizontal:8,paddingVertical:4,borderRadius:4,backgroundColor:"#C9142D"},tickerBadgeText:{fontSize:10,fontWeight:"900",color:"#fff"},tickerText:{flexShrink:0,fontSize:11,fontWeight:"700",color:"#BD263A"},
  kpis:{flexDirection:"row",flexWrap:"wrap",gap:9},kpi:{width:"48.5%",minHeight:76,flexDirection:"row",alignItems:"center",gap:9,padding:10,borderWidth:1,borderLeftWidth:4,borderColor:"rgba(255,255,255,.8)",borderRadius:15,elevation:2},kpiIcon:{width:42,height:42,flexShrink:0,alignItems:"center",justifyContent:"center",borderRadius:14,backgroundColor:"rgba(255,255,255,.75)"},kpiLabel:{color:"#18315D",fontSize:10,fontWeight:"800",textTransform:"uppercase"},kpiValue:{marginTop:3,fontSize:16,fontWeight:"800",color:colors.ink},kpiDetail:{fontSize:10,fontWeight:"600",color:"#18315D"},
  card:{padding:15,borderWidth:1,borderColor:"#DCE6F5",borderRadius:17,backgroundColor:"#fff",elevation:2},dueSummary:{minHeight:86,flexDirection:"row",alignItems:"center",gap:11,backgroundColor:"#E7F1FF"},dueSummaryIcon:{width:44,height:44,alignItems:"center",justifyContent:"center",borderRadius:14,backgroundColor:"#fff"},dueSummaryLabel:{fontSize:11,fontWeight:"800",color:"#395476"},dueSummaryAmount:{marginTop:2,fontSize:22,fontWeight:"900",color:"#102B5C"},dueSummaryHint:{marginTop:3,fontSize:11,color:"#627491"},welcome:{minHeight:158,flexDirection:"row",alignItems:"center",gap:8,overflow:"hidden",backgroundColor:"#F6FAFF"},welcomeImage:{width:88,height:105,flexShrink:0},welcomeCopy:{flex:1,minWidth:0},welcomeTitle:{fontSize:18,fontWeight:"800",lineHeight:24,color:"#092B70"},welcomeDate:{flexDirection:"row",alignItems:"center",gap:5,marginTop:6},welcomeDateText:{flex:1,fontSize:11,fontWeight:"700",color:"#314C73"},welcomeText:{marginTop:7,fontSize:12,lineHeight:17,color:"#536783"},
  sectionHeader:{minHeight:28,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8,marginBottom:13},sectionTitleWrap:{flex:1,flexDirection:"row",alignItems:"center",gap:9},sectionTitle:{fontSize:17,fontWeight:"800",color:"#092B70"},sectionIcon:{width:28,height:28,alignItems:"center",justifyContent:"center",borderRadius:9},viewAll:{color:"#075BEA",fontSize:13,fontWeight:"700"},
  quickGrid:{flexDirection:"row",justifyContent:"space-between",gap:7},quickAction:{flex:1,minWidth:0,minHeight:102,alignItems:"center",justifyContent:"center",gap:7,paddingHorizontal:3,paddingVertical:8,borderWidth:1,borderColor:"#EDF1F7",borderRadius:13,backgroundColor:"#fff"},quickIcon:{width:47,height:47,alignItems:"center",justifyContent:"center",borderRadius:14},quickText:{fontSize:10,fontWeight:"700",lineHeight:13,color:"#17315D",textAlign:"center"},
  leaseRows:{overflow:"hidden",borderWidth:1,borderColor:"#E0E8F3",borderRadius:11},leaseRow:{minHeight:43,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,paddingHorizontal:10,borderBottomWidth:1,borderBottomColor:"#E3E9F2"},lastRow:{borderBottomWidth:0},leaseLabel:{fontSize:13,color:"#405675"},leaseValue:{flexShrink:1,fontSize:13,fontWeight:"700",textAlign:"right",color:colors.ink},
  rentOverview:{minHeight:139,flexDirection:"row",alignItems:"center",justifyContent:"space-around",gap:10},donut:{width:116,height:116,alignItems:"center",justifyContent:"center"},donutLabel:{position:"absolute",width:74,height:74,alignItems:"center",justifyContent:"center",borderRadius:40,backgroundColor:"#fff"},donutValue:{fontSize:15,fontWeight:"800",color:"#123163"},donutCaption:{marginTop:2,fontSize:10,color:"#71819A"},legend:{flex:1,gap:10},legendRow:{flexDirection:"row",alignItems:"center",gap:7},dot:{width:12,height:12,borderRadius:6},legendText:{flex:1,fontSize:11,color:"#293F60"},legendCount:{minWidth:29,paddingHorizontal:7,paddingVertical:3,borderWidth:1,borderColor:"#EDF1F7",borderRadius:20,backgroundColor:"#fff",fontSize:11,fontWeight:"700",textAlign:"center",color:colors.ink},
  upcoming:{minHeight:151,padding:15,borderRadius:13,backgroundColor:"#EAF3FF"},upcomingAmount:{fontSize:30,fontWeight:"800",color:"#09295E"},upcomingDate:{flexDirection:"row",alignItems:"center",gap:6,marginTop:8},upcomingDateText:{flex:1,fontSize:12,color:"#476184"},payNow:{height:48,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,marginTop:15,borderRadius:10,backgroundColor:"#0860E8",elevation:3},payNowText:{fontSize:14,fontWeight:"800",color:"#fff"},
  maintenanceStatus:{minHeight:70,flexDirection:"row",alignItems:"center",gap:11,paddingVertical:6},roundIcon:{width:46,height:46,alignItems:"center",justifyContent:"center",borderRadius:24},maintenanceTitle:{fontSize:14,fontWeight:"800",color:"#123163"},maintenanceHint:{marginTop:4,fontSize:12,lineHeight:17,color:"#5D718E"},maintenanceCta:{minHeight:45,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,borderWidth:1,borderColor:"#DCE6F4",borderRadius:11},maintenanceCtaText:{fontSize:13,fontWeight:"700",color:"#075BEA"},
  activityRow:{minHeight:80,flexDirection:"row",alignItems:"center",gap:11,paddingVertical:10,borderBottomWidth:1,borderBottomColor:"#E7EDF5"},activityIcon:{width:42,height:42,alignItems:"center",justifyContent:"center",borderRadius:22},activityGreen:{backgroundColor:"#E7F9EF"},activityBlue:{backgroundColor:"#E8F2FF"},activityTitle:{fontSize:13,fontWeight:"800",color:"#132F5D"},activityDetail:{marginTop:4,fontSize:12,color:"#60738E"},activityDate:{marginTop:6,fontSize:11,color:"#687B97"},empty:{paddingVertical:14,fontSize:13,color:colors.muted},
  noticeList:{gap:9},notice:{minHeight:72,flexDirection:"row",alignItems:"flex-start",gap:11,padding:11,borderWidth:1,borderLeftWidth:4,borderColor:"#DCE7F5",borderRadius:12},noticeBlue:{borderLeftColor:"#3880F5",backgroundColor:"#F1F6FF"},noticeGreen:{borderLeftColor:"#1AAD69",backgroundColor:"#F1FBF4"},noticeAmber:{borderLeftColor:"#EBA21D",backgroundColor:"#FFF8E9"},noticeIcon:{width:40,height:40,alignItems:"center",justifyContent:"center",borderRadius:22,backgroundColor:"rgba(255,255,255,.85)"},noticeTitle:{fontSize:13,fontWeight:"800",color:"#17325F"},newTag:{color:"#C83244",fontSize:10,fontWeight:"900"},noticeCategory:{marginTop:3,fontSize:10,fontWeight:"800",color:"#3174DB"},noticeDetail:{marginTop:4,fontSize:12,lineHeight:17,color:"#5A6E8D"},noticeDate:{marginTop:5,fontSize:10,color:"#72829A"},error:{padding:13,borderRadius:12,backgroundColor:"#FFF1F0"},errorText:{fontSize:13,color:"#B42318"},
});
