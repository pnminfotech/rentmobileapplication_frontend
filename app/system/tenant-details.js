import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { Image } from "expo-image";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import FormDateField from "../../src/components/FormDateField";

import {
  ArrowLeft,
  BedDouble,
  Bell,
  Building2,
  CalendarDays,
  Check,
  ChevronRight,
  FileText,
  Home,
  MessageCircle,
  MoveRight,
  LogOut,
  Pencil,
  Phone,
  ReceiptText,
  Share2,
  ShieldCheck,
  Trash2,
  Utensils,
  UserRound,
} from "lucide-react-native";

import { allocateTenantRent, deleteTenant, getRentSummary, getTenant, getTenantRentDue } from "../../src/api/tenantApi";

/* ============================================================
   THEME
============================================================ */

const UI = {
  screen: "#F3F5FF",
  card: "#FFFFFF",

  text: "#10265A",
  muted: "#53698F",
  subtle: "#94A3B8",

  border: "#DFE4FF",

  primary: "#536DFE",
  primaryDark: "#173777",
  primarySoft: "#EEF0FF",

  green: "#258467",
  greenSoft: "#E8F6F1",

  orange: "#A96313",
  orangeSoft: "#FFF4E6",
  orangeBorder: "#F2D1A7",

  purple: "#7459A6",
  purpleSoft: "#F2ECFA",

  red: "#D64B4B",
  redSoft: "#FFF1F0",

  yellow: "#B07815",
  yellowSoft: "#FFF7DE",
};

/* avoids shadow* warning on web */

const lightShadow = Platform.select({
  web: {
    boxShadow: "0px 3px 10px rgba(36,79,112,0.06)",
  },

  android: {
    elevation: 1,
  },

  ios: {
    shadowColor: "#244F70",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: {
      width: 0,
      height: 3,
    },
  },

  default: {},
});

const mediumShadow = Platform.select({
  web: {
    boxShadow: "0px 5px 16px rgba(36,79,112,0.10)",
  },

  android: {
    elevation: 3,
  },

  ios: {
    shadowColor: "#244F70",
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: {
      width: 0,
      height: 5,
    },
  },

  default: {},
});

/* ============================================================
   TABS
============================================================ */

const TABS = [
  {
    key: "overview",
    label: "Overview",
    icon: Home,
  },
  {
    key: "payments",
    label: "Payments",
    icon: ReceiptText,
  },
  {
    key: "documents",
    label: "Documents",
    icon: FileText,
  },
];

/* ============================================================
   HELPERS
============================================================ */

function formatDate(value) {
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function money(value) {
  return `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;
}

function dueCycleDate(item) {
  const date = item?.cycleStart ? new Date(item.cycleStart) : null;
  if (date && !Number.isNaN(date.getTime())) return date;
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(item?.month || ""));
  if (!match) return new Date(9999, 0, 1);
  return new Date(2000 + Number(match[2]), ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(match[1]), 1);
}

function dueCycleLabel(item) {
  const date = dueCycleDate(item);
  return item?.label || (date.getFullYear() < 9999 ? date.toLocaleString("en-IN", { month: "long", year: "numeric" }) : String(item?.month || "Rent month"));
}

function previewDueAllocation(months, amount) {
  let remaining = Math.max(0, Number(amount) || 0);
  return [...months].sort((a, b) => dueCycleDate(a) - dueCycleDate(b)).flatMap((month) => {
    if (remaining <= 0) return [];
    const allocated = Math.min(remaining, Math.max(0, Number(month.outstanding ?? month.balance ?? 0)));
    remaining -= allocated;
    return allocated > 0 ? [{ ...month, allocated }] : [];
  });
}

function currentRentCycleDates(tenant, now = new Date()) {
  const joined = new Date(tenant?.joiningDate || tenant?.createdAt || now);
  if (Number.isNaN(joined.getTime())) return null;
  const firstRent = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(tenant?.firstRentMonth || ""));
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const firstBillYM = firstRent
    ? (2000 + Number(firstRent[2])) * 12 + monthNames.indexOf(firstRent[1])
    : joined.getFullYear() * 12 + joined.getMonth() + (isAdvancePaid(tenant) ? 0 : 1);
  const nowYM = now.getFullYear() * 12 + now.getMonth();
  for (let ym = firstBillYM; ym <= nowYM + 1; ym += 1) {
    const year = Math.floor(ym / 12);
    const monthIndex = ym % 12;
    const start = cycleStartForDue(tenant, new Date(year, monthIndex, 1));
    const end = new Date(start);
    end.setMonth(end.getMonth() + 1);
    if (start <= now && now < end) {
      return { current: new Date(year, monthIndex, 1), next: new Date(year, monthIndex + 1, 1) };
    }
  }
  return null;
}

function allocationCycleOption(tenant, date, summary, label) {
  if (!date) return null;
  const key = summaryMonthKey(date);
  const rent = (tenant?.rents || []).find((entry) => String(entry?.month || "") === key);
  const expected = Number(summary?.expected ?? tenant?.baseRent ?? tenant?.rentAmount ?? 0);
  const paid = Number(summary?.paid ?? rent?.rentAmount ?? rent?.totalAmount ?? 0);
  const outstanding = Math.max(Number(summary?.balance ?? expected - paid), 0);
  if (!outstanding) return null;
  const start = cycleStartForDue(tenant, date);
  return {
    month: key,
    cycleStart: start,
    label: date.toLocaleString("en-IN", { month: "long", year: "numeric" }),
    outstanding,
    isCurrentCycle: label === "current",
    isNextCycle: label === "next",
  };
}

function dueAllocationMonthsForAmount(dueMonths, currentCycle, nextCycle, amount) {
  const base = currentCycle ? [...dueMonths, currentCycle] : [...dueMonths];
  const uniqueBase = [...new Map(base.map((month) => [month.month || month.key, month])).values()];
  const baseTotal = uniqueBase.reduce((sum, month) => sum + Number(month.outstanding ?? month.balance ?? 0), 0);
  const months = Number(amount || 0) > baseTotal && nextCycle ? [...uniqueBase, nextCycle] : uniqueBase;
  return [...new Map(months.map((month) => [month.month || month.key, month])).values()]
    .sort((left, right) => dueCycleDate(left) - dueCycleDate(right));
}

function summaryMonthKey(date) {
  return `${date.toLocaleString("en-US", { month: "short" })}-${String(date.getFullYear()).slice(-2)}`;
}

function cycleStartForDue(tenant, date) {
  const joined = new Date(tenant?.joiningDate || tenant?.createdAt || date);
  if (Number.isNaN(joined.getTime())) return new Date(date.getFullYear(), date.getMonth(), 1);
  const firstRentMatch = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(tenant?.firstRentMonth || ""));
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const firstBillMonth = firstRentMatch
    ? (2000 + Number(firstRentMatch[2])) * 12 + monthNames.indexOf(firstRentMatch[1])
    : joined.getFullYear() * 12 + joined.getMonth() + (isAdvancePaid(tenant) ? 0 : 1);
  const cycleIndex = date.getFullYear() * 12 + date.getMonth() - firstBillMonth;
  if (cycleIndex < 0) {
    const day = Math.min(joined.getDate(), new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate());
    return new Date(date.getFullYear(), date.getMonth(), day);
  }
  const cycleStart = new Date(joined);
  cycleStart.setHours(0, 0, 0, 0);
  cycleStart.setMonth(cycleStart.getMonth() + cycleIndex);
  return cycleStart;
}

function isBeforeFirstRentMonth(tenant, date) {
  const joined = new Date(tenant?.joiningDate || tenant?.createdAt || date);
  if (Number.isNaN(joined.getTime())) return false;
  const savedFirstRent = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2})$/.exec(String(tenant?.firstRentMonth || ""));
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const firstBillMonth = savedFirstRent
    ? (2000 + Number(savedFirstRent[2])) * 12 + monthNames.indexOf(savedFirstRent[1])
    : joined.getFullYear() * 12 + joined.getMonth() + (isAdvancePaid(tenant) ? 0 : 1);
  return date.getFullYear() * 12 + date.getMonth() < firstBillMonth;
}

function formatDayMonth(date) {
  return `${date.getDate()} ${date.toLocaleString("en-US", { month: "short" })}`;
}

function rentMonthPresentation(tenant, date, summary) {
  const key = summaryMonthKey(date);
  const rent = (tenant?.rents || []).find((item) => String(item?.month || "") === key);
  const expected = Number(summary?.expected ?? tenant?.baseRent ?? tenant?.rentAmount ?? 0);
  const totalExpected = Number(summary?.totalExpected ?? expected);
  const payments = Array.isArray(rent?.payments) && rent.payments.length
    ? rent.payments
    : Number(rent?.rentAmount ?? rent?.totalAmount ?? 0) > 0
      ? [{ amount: rent.rentAmount ?? rent.totalAmount, date: rent.date || rent.createdAt, receiptUrl: rent.receiptUrl, paymentMode: rent.paymentMode, note: rent.note, utr: rent.utr }]
      : [];
  const paid = Number(summary?.totalPaid ?? summary?.paid ?? (payments.length
    ? payments.reduce((sum, item) => sum + Number(item.amount || item.rentAmount || 0), 0)
    : rent?.totalAmount ?? rent?.rentAmount ?? 0));
  const balance = Math.max(totalExpected - paid, 0);
  const now = new Date();
  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const offset = (date.getFullYear() - currentMonth.getFullYear()) * 12 + date.getMonth() - currentMonth.getMonth();
  const joiningDate = new Date(tenant?.joiningDate || tenant?.createdAt || date);
  const monthEnd = new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
  const beforeJoining = (!Number.isNaN(joiningDate.getTime()) && monthEnd < joiningDate)
    || isBeforeFirstRentMonth(tenant, date);
  const cycleStart = cycleStartForDue(tenant, date);
  const cycleEnd = new Date(cycleStart);
  cycleEnd.setMonth(cycleEnd.getMonth() + 1);
  const advance = isAdvancePaid(tenant);
  const cycleStarted = cycleStart <= now;
  const cycleCompleted = cycleEnd <= now;
  const status = beforeJoining
    ? "-"
    : totalExpected <= 0 && paid <= 0
      ? "Upcoming"
      : paid >= totalExpected && totalExpected > 0
        ? "Paid"
        : paid > 0
          ? "Pending"
          : offset > 0 || !cycleStarted
            ? "Upcoming"
            : !advance && !cycleCompleted
              ? "Upcoming"
              : "Due";
  const paymentDates = [
    ...payments.map((item) => item.date || item.createdAt),
    rent?.date,
    rent?.createdAt,
  ].filter(Boolean).map((value) => new Date(value)).filter((value) => !Number.isNaN(value.getTime()));
  const latestPayment = paymentDates.sort((left, right) => right.getTime() - left.getTime())[0];
  const statusDate = status === "Paid" && latestPayment ? formatDayMonth(latestPayment) : status === "-" ? "" : formatDayMonth(cycleStart);
  return {
    status,
    statusLabel: status === "-" ? "-" : status === "Pending" ? `Pending Rs. ${balance.toLocaleString("en-IN")}` : `${status} ${statusDate}`,
    expected: beforeJoining ? 0 : expected,
    totalExpected: beforeJoining ? 0 : totalExpected,
    paid: beforeJoining ? 0 : paid,
    balance: beforeJoining ? 0 : balance,
    rangeText: status === "-" ? "-" : `${formatDayMonth(cycleStart)} - ${formatDayMonth(cycleEnd)}`,
    key,
  };
}

function toDisplayName(value) {
  return String(value || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(
      (part) =>
        part.charAt(0).toUpperCase() +
        part.slice(1).toLowerCase()
    )
    .join(" ");
}

function hasCanteenEnabled(tenant) {
  if (tenant?.hasCanteen === true) return true;

  const value = String(tenant?.hasCanteen || "")
    .trim()
    .toLowerCase();

  return ["yes", "true", "enabled", "1"].includes(value);
}

function isAdvancePaid(tenant) {
  const value = String(tenant?.firstRentStatus || "")
    .trim()
    .toUpperCase();

  return value === "ADVANCE_PAID";
}

function phoneValue(tenant) {
  return String(
    tenant?.phoneNo ||
      tenant?.phone ||
      ""
  ).replace(/\D/g, "");
}

function tenantInitials(name) {
  const parts = String(name || "Tenant")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!parts.length) {
    return "T";
  }

  if (parts.length === 1) {
    return parts[0]
      .charAt(0)
      .toUpperCase();
  }

  return (
    parts[0].charAt(0) +
    parts[parts.length - 1].charAt(0)
  ).toUpperCase();
}

function tenantPhotoUrl(tenant) {
  if (tenant?.avatarUrl) {
    return tenant.avatarUrl;
  }

  if (tenant?.photoUrl) {
    return tenant.photoUrl;
  }

  const documents = Array.isArray(tenant?.documents)
    ? tenant.documents
    : [];

  const photo = documents.find((document) => {
    const label = `
      ${document?.relation || ""}
      ${document?.fileName || ""}
      ${document?.storedName || ""}
    `.toLowerCase();

    return (
      document?.url &&
      (
        label.includes("photo") ||
        label.includes("selfie") ||
        label.includes("photograph")
      )
    );
  });

  return photo?.url || "";
}

function tenantPhotoTransform(tenant) {
  const document = (Array.isArray(tenant?.documents) ? tenant.documents : []).find((item) => {
    const relation = String(item?.relation || "").toLowerCase();
    return item?.url && (relation.includes("photo") || relation.includes("selfie") || relation.includes("photograph"));
  });
  const transform = document?.photoTransform || document?.transform || {};
  const rotation = ((Number(transform.rotate || 0) % 360) + 360) % 360;
  return [{ rotate: `${rotation}deg` }, { scaleX: transform.flipX ? -1 : 1 }, { scaleY: transform.flipY ? -1 : 1 }];
}

function isImageDocument(document) {
  const value = `${document?.mimeType || ""} ${document?.fileName || ""} ${document?.url || ""}`.toLowerCase();
  return value.includes("image/") || /\.(png|jpe?g|webp|heic)(\?|$)/.test(value);
}

function propertyType(tenant) {
  const raw = String(
    tenant?.propertyType || ""
  ).toLowerCase();

  if (raw === "room") return "room";
  if (raw === "shop") return "shop";

  return "bed";
}

function roomNumber(tenant) {
  if (propertyType(tenant) === "shop") {
    return (
      tenant?.shopNumber ||
      tenant?.roomNo ||
      "-"
    );
  }

  return tenant?.roomNo || "-";
}

function unitText(tenant) {
  const type = propertyType(tenant);

  if (type === "shop") {
    const value =
      tenant?.shopNumber ||
      tenant?.roomNo;

    return value
      ? `Shop ${value}`
      : "-";
  }

  if (type === "room") {
    return tenant?.roomNo
      ? `Room ${tenant.roomNo}`
      : "-";
  }

  return [
    tenant?.roomNo
      ? `Room ${tenant.roomNo}`
      : "",

    tenant?.bedNo
      ? `Bed ${tenant.bedNo}`
      : "",
  ]
    .filter(Boolean)
    .join(" | ") || "-";
}

/* ============================================================
   RENT PAYMENT HELPER
============================================================ */

function flattenPayments(tenant) {
  const rents = Array.isArray(tenant?.rents)
    ? tenant.rents
    : [];

  const result = [];

  rents.forEach((rent) => {
    let payments = [];

    if (
      Array.isArray(rent?.payments) &&
      rent.payments.length
    ) {
      payments = rent.payments;
    } else if (
      Number(rent?.rentAmount || rent?.totalAmount || 0) > 0
    ) {
      payments = [
        {
          amount:
            rent.totalAmount ??
            rent.rentAmount ??
            0,

          date:
            rent.date ||
            rent.createdAt,

          paymentMode:
            rent.paymentMode,
        },
      ];
    }

    payments.forEach((payment, index) => {
      result.push({
        key: `${
          rent?._id ||
          rent?.month ||
          "rent"
        }-${index}`,

        month:
          rent?.month ||
          "Rent",

        amount: Number(
          payment?.amount ||
            payment?.rentAmount ||
            0
        ),

        date:
          payment?.date ||
          payment?.createdAt ||
          rent?.date,

        paymentMode:
          payment?.paymentMode ||
          "-",
      });
    });
  });

  return result.sort((a, b) => {
    const left =
      new Date(a.date || 0).getTime();

    const right =
      new Date(b.date || 0).getTime();

    return right - left;
  });
}

/* ============================================================
   REUSABLE COMPONENTS
============================================================ */

function InfoRow({
  label,
  value,
  last = false,
}) {
  return (
    <View
      style={[
        styles.infoRow,
        last && styles.infoRowLast,
      ]}
    >
      <Text style={styles.infoLabel}>
        {label}
      </Text>

      <Text
        style={styles.infoValue}
        numberOfLines={3}
      >
        {value || "-"}
      </Text>
    </View>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  subtitle,
  action,
  onAction,
  tone = "blue",
}) {
  const iconStyle =
    tone === "orange"
      ? styles.sectionIconOrange
      : tone === "green"
        ? styles.sectionIconGreen
        : tone === "purple"
          ? styles.sectionIconPurple
          : styles.sectionIconBlue;

  const iconColor =
    tone === "orange"
      ? UI.orange
      : tone === "green"
        ? UI.green
        : tone === "purple"
          ? UI.purple
          : UI.primaryDark;

  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleWrap}>
        <View
          style={[
            styles.sectionIcon,
            iconStyle,
          ]}
        >
          <Icon
            size={17}
            color={iconColor}
          />
        </View>

        <View style={styles.sectionHeadingCopy}>
          <Text style={styles.sectionTitle}>
            {title}
          </Text>

          {subtitle ? (
            <Text
              style={styles.sectionSubtitle}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      {action ? (
        <Pressable
          onPress={onAction}
          style={styles.sectionAction}
        >
          <Pencil
            size={13}
            color={UI.primary}
          />

          <Text style={styles.sectionActionText}>
            {action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/* ============================================================
   MAIN SCREEN
============================================================ */

export default function TenantDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const params =
    useLocalSearchParams();

  const idParam =
    params.id ??
    params.tenantId;

  const id = Array.isArray(idParam)
    ? idParam[0]
    : idParam;

  const returnToParam = Array.isArray(params.returnTo)
    ? params.returnTo[0]
    : params.returnTo ||
      "/system/tenants";

  const returnTo =
    returnToParam ===
    "/system/tenant-details"
      ? "/system/tenants"
      : returnToParam;
  const profileReturnTo = `/tenant-profile?id=${encodeURIComponent(String(id || ""))}&returnTo=${encodeURIComponent(String(returnTo))}`;

  const [tenant, setTenant] =
    useState(null);

  const [activeTab, setActiveTab] =
    useState("overview");

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [totalDue, setTotalDue] = useState(0);
  const [dueMonths, setDueMonths] = useState([]);
  const [allocationCurrentCycle, setAllocationCurrentCycle] = useState(null);
  const [allocationNextCycle, setAllocationNextCycle] = useState(null);
  const [allocationCyclesLoading, setAllocationCyclesLoading] = useState(false);
  const allocationCyclesRequest = useRef(0);
  const [allocationVisible, setAllocationVisible] = useState(false);
  const [allocationAmount, setAllocationAmount] = useState("");
  const [allocationDate, setAllocationDate] = useState(() => {
    const date = new Date();
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 10);
  });
  const [allocationMethod, setAllocationMethod] = useState("Cash");
  const [allocationReference, setAllocationReference] = useState("");
  const [allocationError, setAllocationError] = useState("");
  const [allocationSaving, setAllocationSaving] = useState(false);
  const [allocationConfirmed, setAllocationConfirmed] = useState(false);
  const [monthWindowOffset, setMonthWindowOffset] = useState(-1);
  const [rentMonthSummaries, setRentMonthSummaries] = useState(new Map());

  /* ========================================================
     LOAD
  ======================================================== */

  const load = useCallback(async () => {
    if (!id) {
      setError("Tenant id is missing.");
      setLoading(false);
      return;
    }

    try {
      setError("");

      const data = await getTenant(id);

      setTenant(data);
      const dueInfo = await getTenantRentDue(String(data._id));
      setDueMonths(Array.isArray(dueInfo?.dueMonths) ? dueInfo.dueMonths.filter((month) => Number(month?.outstanding ?? month?.balance ?? 0) > 0) : []);
      setTotalDue(Math.max(0, Number(dueInfo?.totalDue) || 0));
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          "Unable to load tenant details."
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      load();
    }, [load])
  );

  /* ========================================================
     DERIVED
  ======================================================== */

  const payments = useMemo(
    () => flattenPayments(tenant),
    [tenant]
  );

  const documents = useMemo(
    () =>
      Array.isArray(tenant?.documents)
        ? tenant.documents
        : [],
    [tenant]
  );

  const canteen =
    hasCanteenEnabled(tenant);

  const advance =
    isAdvancePaid(tenant);

  const photoUrl =
    tenantPhotoUrl(tenant);

  const phone =
    phoneValue(tenant);
  const currentMonthRecord = (tenant?.rents || []).find((rent) => rent.month === summaryMonthKey(new Date()));
  const currentMonthPaid = Array.isArray(currentMonthRecord?.payments) && currentMonthRecord.payments.length
    ? currentMonthRecord.payments.reduce((sum, payment) => sum + Number(payment.amount || payment.rentAmount || 0), 0)
    : Number(currentMonthRecord?.totalAmount || currentMonthRecord?.rentAmount || 0);
  const currentMonthExpected = Number(tenant?.baseRent || tenant?.rentAmount || 0);
  const profileRentStatus = currentMonthPaid >= currentMonthExpected && currentMonthExpected > 0 ? "Paid" : currentMonthPaid > 0 || totalDue > 0 ? "Pending" : "Upcoming";

  const monthPreview = useMemo(() => {
    const base = new Date();
    return Array.from({ length: 3 }, (_, index) => new Date(base.getFullYear(), base.getMonth() + monthWindowOffset + index, 1));
  }, [monthWindowOffset]);
  const firstUpcomingMonthKey = monthPreview.find((date) =>
    rentMonthPresentation(tenant, date, rentMonthSummaries.get(summaryMonthKey(date))).status === "Upcoming"
  );
  const firstUpcomingMonthKeyValue = firstUpcomingMonthKey ? summaryMonthKey(firstUpcomingMonthKey) : null;

  useEffect(() => {
    if (loading || !tenant?._id) return undefined;
    let active = true;
    setRentMonthSummaries(new Map());
    Promise.all(monthPreview.map(async (date) => {
      const key = summaryMonthKey(date);
      try {
        const response = await getRentSummary(key);
        const row = (response?.rows || []).find((item) => String(item.tenantId) === String(tenant._id));
        return [key, row || null];
      } catch {
        return [key, null];
      }
    })).then((rows) => {
      if (active) setRentMonthSummaries(new Map(rows));
    });
    return () => { active = false; };
  }, [loading, monthPreview, tenant?._id]);

  /* ========================================================
     NAVIGATION
  ======================================================== */

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace(returnTo);
  }

  function openRentEntry(date = new Date()) {
    router.push({
      pathname: "/tenant-profile-payment",
      params: { id, month: summaryMonthKey(date), returnTo: profileReturnTo },
    });
  }

  async function openDueAllocation() {
    if (!tenant?._id || totalDue <= 0) return;
    const requestId = ++allocationCyclesRequest.current;
    const cycleDates = currentRentCycleDates(tenant);
    const date = new Date();
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    setAllocationAmount("");
    setAllocationDate(date.toISOString().slice(0, 10));
    setAllocationMethod("Cash");
    setAllocationReference("");
    setAllocationError("");
    setAllocationConfirmed(false);
    setAllocationCurrentCycle(null);
    setAllocationNextCycle(null);
    setAllocationCyclesLoading(Boolean(cycleDates));
    setAllocationVisible(true);
    if (!cycleDates) return;
    try {
      const cycleKeys = [cycleDates.current, cycleDates.next].map(summaryMonthKey);
      const summaries = await Promise.all(cycleKeys.map(async (month) => {
        try { return await getRentSummary(month); } catch { return null; }
      }));
      if (allocationCyclesRequest.current !== requestId) return;
      const getTenantSummary = (summary) => (summary?.rows || []).find((row) => String(row.tenantId) === String(tenant._id)) || null;
      setAllocationCurrentCycle(allocationCycleOption(tenant, cycleDates.current, getTenantSummary(summaries[0]), "current"));
      setAllocationNextCycle(allocationCycleOption(tenant, cycleDates.next, getTenantSummary(summaries[1]), "next"));
    } finally {
      if (allocationCyclesRequest.current === requestId) setAllocationCyclesLoading(false);
    }
  }

  async function saveDueAllocation() {
    if (!tenant?._id || allocationSaving) return;
    const amount = Number(allocationAmount);
    if (!Number.isFinite(amount) || amount <= 0) return setAllocationError("Enter a payment amount greater than zero.");
    if (allocationCyclesLoading) return setAllocationError("Wait for rent cycle balances to finish loading.");
    if (amount > allocationAvailableTotal) return setAllocationError(`The amount exceeds the available balance across the due and following rent cycles. Maximum payment: ₹${allocationAvailableTotal.toLocaleString("en-IN")}.`);
    if (allocationNeedsConfirmation && !allocationConfirmed) return setAllocationError("Confirm the advance rent amount before saving.");
    if (allocationMethod === "Online" && !allocationReference.trim()) return setAllocationError("Enter the online payment reference number.");
    setAllocationError("");
    setAllocationSaving(true);
    try {
      const result = await allocateTenantRent(String(tenant._id), {
        amount,
        paymentDate: allocationDate,
        paymentMode: allocationMethod,
        utr: allocationMethod === "Online" ? allocationReference.trim() : "",
        allocationMode: "oldest_due_first",
        allowNextCycleAdvance: allocationNeedsConfirmation && allocationConfirmed,
      });
      setAllocationVisible(false);
      await load();
      const split = (result?.allocations || []).map((item) => `${item.month}: ${money(item.amount)}`).join("\n");
      Alert.alert("Rent payment recorded", split || "Payment saved successfully.");
    } catch (error) {
      if (error.response?.status === 409 && error.response?.data?.requiresAdvanceConfirmation) {
        setAllocationConfirmed(false);
        setAllocationError("This amount is more than the due balance. Confirm to apply the remainder as advance rent.");
      } else {
        setAllocationError(error.response?.data?.message || "Unable to record this rent payment.");
      }
    } finally {
      setAllocationSaving(false);
    }
  }

  function openFormerTenants() {
    router.push({ pathname: "/tenant-profile-former", params: { returnTo: profileReturnTo } });
  }

  function openVacantBeds() {
    router.push({ pathname: "/tenant-profile-vacancies", params: { type: propertyType(tenant), tab: "vacant" } });
  }

  function editTenant() {
    router.push({
      pathname:
        "/tenant-profile-edit",

      params: {
        id,
        returnTo: profileReturnTo,
      },
    });
  }

  function shiftTenant() {
    router.push({
      pathname: "/tenant-profile-shift",
      params: { id, returnTo: profileReturnTo },
    });
  }

  function requestDelete() {
    Alert.alert("Delete tenant", "This permanently deletes the tenant and their payment records. Continue?", [
      { text: "Cancel", style: "cancel" },
      { text: "Continue", style: "destructive", onPress: () => setShowDeleteModal(true) },
    ]);
  }

  async function confirmDelete() {
    if (!/^\d{4,8}$/.test(deletePassword.trim())) return Alert.alert("Security PIN required", "Enter your 4 to 8 digit security PIN to delete this tenant.");
    try {
      setDeleting(true);
      await deleteTenant(id, deletePassword);
      setShowDeleteModal(false);
      Alert.alert("Tenant deleted", "The tenant has been deleted successfully.", [{ text: "OK", onPress: () => router.replace(returnTo) }]);
    } catch (err) {
      Alert.alert("Unable to delete tenant", err.response?.data?.message || err.message || "Please check the security PIN and try again.");
    } finally {
      setDeleting(false);
    }
  }

  function markLeaving() {
    router.push({
      pathname:
        "/tenant-profile-leave",

      params: {
        id,
        returnTo: profileReturnTo,
      },
    });
  }

  /* ========================================================
     ACTIONS
  ======================================================== */

  async function callTenant() {
    if (!phone) return;
    try { await Linking.openURL(`tel:${phone}`); }
    catch { Alert.alert("Unable to call", "No phone app is available on this device."); }
  }

  async function messageTenant() {
    if (!phone) return;
    try { await Linking.openURL(`sms:${phone}`); }
    catch { Alert.alert("Unable to message", "No messaging app is available on this device."); }
  }

  async function shareTenant() {
    try {
      await Share.share({
        title: "Tenant details",
        message: [toDisplayName(tenant?.name), phone ? `+91 ${phone}` : "", tenant?.category || "", unitText(tenant)].filter(Boolean).join("\n"),
      });
    } catch { Alert.alert("Unable to share", "The tenant details could not be shared."); }
  }

  /* ========================================================
     LOADING
  ======================================================== */

  if (loading) {
    return (
      <View style={styles.loading}>
        <View style={styles.loadingIcon}>
          <UserRound
            size={28}
            color={UI.primaryDark}
          />
        </View>

        <ActivityIndicator
          size="small"
          color={UI.primary}
          style={{ marginTop: 14 }}
        />

        <Text style={styles.loadingText}>
          Loading tenant details...
        </Text>
      </View>
    );
  }

  /* ========================================================
     ERROR
  ======================================================== */

  if (error || !tenant) {
    return (
      <View style={styles.loading}>
        <Text style={styles.error}>
          {error ||
            "Tenant not found."}
        </Text>

        <Pressable
          onPress={goBack}
          style={styles.backButtonLarge}
        >
          <Text
            style={
              styles.backButtonLargeText
            }
          >
            Back to tenants
          </Text>
        </Pressable>
      </View>
    );
  }

  /* ========================================================
     UI
  ======================================================== */

  const allocationDueTotal = dueMonths.reduce((sum, month) => sum + Number(month.outstanding ?? month.balance ?? 0), 0);
  const allocationMonths = dueAllocationMonthsForAmount(dueMonths, allocationCurrentCycle, allocationNextCycle, allocationAmount);
  const allocationPreview = previewDueAllocation(allocationMonths, allocationAmount);
  const allocationAvailableTotal = allocationMonths.reduce((sum, month) => sum + Number(month.outstanding ?? month.balance ?? 0), 0);
  const allocationNeedsConfirmation = Number(allocationAmount || 0) > allocationDueTotal;
  const allocationLimitExceeded = !allocationCyclesLoading && Number(allocationAmount || 0) > allocationAvailableTotal;

  return (
    <View style={styles.screen}>

      <View style={styles.content}>
        <ScrollView
          style={[styles.scroll, { marginTop: -10 }]}
          contentContainerStyle={
            styles.scrollContent
          }
          stickyHeaderIndices={[]}
          scrollEnabled
          showsVerticalScrollIndicator={false}
        >

          {/* HEADER */}
          <View style={[styles.header, { paddingTop: 10 + insets.top, minHeight: 78 + insets.top }]}>
            <Pressable
              onPress={() => {
                if (tenant && unitText(tenant) !== "-") {
                  router.replace({ pathname: "/system/tenants", params: { type: propertyType(tenant), tab: "tenants" } });
                } else {
                  router.replace({ pathname: "/system/tenants", params: { type: propertyType(tenant || {}), tab: "quick" } });
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={tenant && unitText(tenant) !== "-" ? "Back to active tenants" : "Back to unassigned tenants"}
              style={[styles.headerButton, styles.headerBackToTenants]}
            >
              <ArrowLeft size={21} color={UI.primaryDark} />
              <Text style={styles.headerBackToTenantsText}>{tenant && unitText(tenant) !== "-" ? "Tenants" : "Quick added"}</Text>
            </Pressable>
            <View style={styles.headerCopy}>
              <Text style={styles.headerTitle}>Tenant Profile</Text>
            </View>
            <Pressable
              onPress={() => router.push({ pathname: "/tenant-profile-notifications", params: { returnTo: profileReturnTo } })}
              style={styles.headerButton}
            >
              <Bell size={18} color={UI.primaryDark} />
            </Pressable>
          </View>

          <View style={styles.profileShortcuts}>
            <Pressable onPress={openFormerTenants} style={[styles.profileShortcut, styles.profileShortcutFormer]}>
              <LogOut size={14} color="#FFFFFF" /><Text style={styles.profileShortcutText}>Leaved Tenants</Text>
            </Pressable>
            <Pressable onPress={openVacantBeds} style={[styles.profileShortcut, styles.profileShortcutVacant]}>
              <BedDouble size={14} color="#FFFFFF" /><Text style={styles.profileShortcutText}>Vacant {propertyType(tenant) === "bed" ? "Beds" : propertyType(tenant) === "room" ? "Rooms" : "Shops"}</Text>
            </Pressable>
          </View>

          {/* =============================================
              PROFILE HERO
          ============================================= */}

          <View style={styles.profileCard}>

            <View style={styles.profileTop}>

              <View style={styles.profileDecorCircleOne} />
              <View style={styles.profileDecorCircleTwo} />

              <View style={styles.avatar}>
                {photoUrl ? (
                  <Image
                    source={{
                      uri: photoUrl,
                    }}
                    style={[styles.avatarImage, { transform: tenantPhotoTransform(tenant) }]}
                    contentFit="cover"
                  />
                ) : (
                  <Text style={styles.avatarText}>
                    {tenantInitials(
                      tenant.name
                    )}
                  </Text>
                )}
              </View>

              <View style={styles.profileCopy}>

                <Text
                  style={styles.profileName}
                  numberOfLines={2}
                >
                  {toDisplayName(
                    tenant.name
                  )}
                </Text>

                <Text style={styles.profileDeposit}>Deposit {money(tenant.depositAmount)}</Text>

                <Text
                  style={styles.profilePhone}
                >
                  {phone
                    ? `+91 ${phone}`
                    : "Phone not available"}
                </Text>

                <View style={styles.badgeRow}>

                  {canteen ? (
                    <View
                      style={styles.canteenBadge}
                    >
                      <Utensils
                        size={12}
                        color={UI.orange}
                      />

                      <Text
                        style={
                          styles.canteenBadgeText
                        }
                      >
                        Canteen
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.cycleBadge}>

                    {advance ? (
                      <Check
                        size={12}
                        color={UI.primaryDark}
                      />
                    ) : null}

                    <Text
                      style={styles.cycleBadgeText}
                    >
                      {advance
                        ? "Advance cycle · paid at joining"
                        : "Normal · payable after cycle ends"}
                    </Text>
                  </View>

                </View>

              </View>

              <View style={styles.profileStatusStack}>
                <View
                  style={[
                    styles.activeBadge,
                    tenant.leaveDate && styles.leavingBadge,
                  ]}
                >
                  <View
                    style={[
                      styles.activeDot,
                      tenant.leaveDate && styles.leavingDot,
                    ]}
                  />

                  <Text
                    style={[
                      styles.activeText,
                      tenant.leaveDate && styles.leavingText,
                    ]}
                  >
                    {tenant.leaveDate ? "Leaving" : "Active"}
                  </Text>
                </View>
                {totalDue > 0 ? <Pressable accessibilityRole="button" accessibilityLabel={`Record rent payment, due ${money(totalDue)}`} onPress={openDueAllocation} style={styles.totalDueBadge}>
                  <Text style={styles.totalDueBadgeText}>Due {money(totalDue)}</Text>
                </Pressable> : null}
              </View>

            </View>

            <View style={styles.profileUnitStatusRow}>
              <Text style={styles.profileUnitBadge}>{unitText(tenant)}</Text>
              <Text style={[styles.profileRentBadge, profileRentStatus === "Paid" ? styles.profileRentBadgePaid : profileRentStatus === "Pending" ? styles.profileRentBadgePending : styles.profileRentBadgeUpcoming]}>{profileRentStatus}</Text>
            </View>

          </View>

          <View style={styles.profileRentMonths}>
            <View style={styles.profileMonthsHeading}>
              <View><Text style={styles.profileMonthsTitle}>Rent Months</Text><Text style={styles.profileMonthsRange}>{monthPreview[0].toLocaleString("en-US", { month: "short", year: "numeric" })} - {monthPreview[2].toLocaleString("en-US", { month: "short", year: "numeric" })}</Text></View>
              <View style={styles.profileMonthControls}>
                <Pressable accessibilityLabel="Previous rent months" onPress={() => setMonthWindowOffset((value) => value - 1)} style={styles.profileMonthArrow}><ArrowLeft size={13} color={UI.primaryDark} /></Pressable>
                <Pressable accessibilityLabel="Next rent months" onPress={() => setMonthWindowOffset((value) => value + 1)} style={styles.profileMonthArrow}><ChevronRight size={13} color={UI.primaryDark} /></Pressable>
              </View>
            </View>
            <View style={styles.profileMonthCards}>
              {monthPreview.map((date) => {
                const monthKey = summaryMonthKey(date);
                const item = rentMonthPresentation(tenant, date, rentMonthSummaries.get(monthKey));
                const paid = item.status === "Paid";
                const due = item.status === "Due" || item.status === "Pending";
                const upcoming = item.status === "Upcoming";
                const laterUpcoming = upcoming && monthKey !== firstUpcomingMonthKeyValue;
                const inactive = item.status === "-";
                return <Pressable key={monthKey} disabled={inactive} onPress={() => openRentEntry(date)} style={[styles.profileMonthCard, paid && styles.profileMonthPaid, due && styles.profileMonthDue, upcoming && (laterUpcoming ? styles.profileMonthUpcomingLater : styles.profileMonthUpcoming), inactive && styles.profileMonthInactive]}>
                  <Text numberOfLines={1} style={styles.profileMonthName}>{date.toLocaleString("en-US", { month: "short", year: "numeric" })}</Text>
                  <View style={[styles.profileMonthState, paid && styles.profileMonthStatePaid, due && styles.profileMonthStateDue, upcoming && (laterUpcoming ? styles.profileMonthStateUpcomingLater : styles.profileMonthStateUpcoming), inactive && styles.profileMonthStateInactive]}>
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62} style={[styles.profileMonthStateText, paid && styles.profileMonthStateTextPaid, due && styles.profileMonthStateTextDue, upcoming && (laterUpcoming ? styles.profileMonthStateTextUpcomingLater : styles.profileMonthStateTextUpcoming)]}>{item.statusLabel}</Text>
                  </View>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={[styles.profileMonthDate, inactive && styles.profileMonthPlaceholder]}>{item.rangeText}</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={[styles.profileMonthAmount, inactive && styles.profileMonthPlaceholder]}>{inactive ? "-" : `Rent: Rs. ${item.expected.toLocaleString("en-IN")}`}</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={[styles.profileMonthTotal, inactive && styles.profileMonthPlaceholder]}>{inactive ? "-" : `Total: Rs. ${item.totalExpected.toLocaleString("en-IN")}`}</Text>
                </Pressable>;
              })}
            </View>
          </View>

          {/* =============================================
              QUICK ACTIONS
          ============================================= */}

          <View style={styles.profilePrimaryActions}>
            <Pressable onPress={editTenant} style={[styles.profilePrimaryAction, styles.profileEditAction]}><View style={styles.profileActionIcon}><Pencil size={16} color="#F07813" /></View><Text style={styles.profilePrimaryActionText}>Edit Tenant</Text></Pressable>
            <Pressable onPress={requestDelete} style={[styles.profilePrimaryAction, styles.profileDeleteAction]}><View style={styles.profileActionIcon}><Trash2 size={16} color="#E34354" /></View><Text style={styles.profilePrimaryActionText}>Delete Tenant</Text></Pressable>
            <Pressable onPress={() => openRentEntry()} style={[styles.profilePrimaryAction, styles.profilePaymentAction]}><View style={styles.profileActionIcon}><ReceiptText size={16} color="#14895A" /></View><Text style={styles.profilePrimaryActionText}>Payment</Text></Pressable>
            <Pressable onPress={shiftTenant} style={[styles.profilePrimaryAction, styles.profileShiftAction]}><View style={styles.profileActionIcon}><MoveRight size={16} color="#1681DD" /></View><Text style={styles.profilePrimaryActionText}>Shift</Text></Pressable>
            <Pressable onPress={markLeaving} style={[styles.profilePrimaryAction, styles.profileLeaveAction]}><View style={styles.profileActionIcon}><LogOut size={16} color="#8A42D6" /></View><Text style={styles.profilePrimaryActionText}>Leave Tenant</Text></Pressable>
          </View>

          <View style={styles.contactActions}>
            <Pressable onPress={callTenant} disabled={!phone} style={[styles.contactAction, !phone && styles.disabled]}><Phone size={15} color={UI.green} /><Text style={styles.contactActionText}>Call</Text></Pressable>
            <Pressable onPress={messageTenant} disabled={!phone} style={[styles.contactAction, !phone && styles.disabled]}><MessageCircle size={15} color={UI.primaryDark} /><Text style={styles.contactActionText}>Message</Text></Pressable>
            <Pressable onPress={shareTenant} style={styles.contactAction}><Share2 size={15} color={UI.purple} /><Text style={styles.contactActionText}>Share</Text></Pressable>
          </View>
          {/* =============================================
              TAB BAR
          ============================================= */}

          <View style={styles.tabs}>
            {TABS.map((tab) => {
              const Icon = tab.icon;

              const active =
                activeTab === tab.key;

              return (
                <Pressable
                  key={tab.key}
                  onPress={() =>
                    setActiveTab(tab.key)
                  }
                  style={[
                    styles.tab,
                    active &&
                      styles.tabActive,
                  ]}
                >
                  <Icon
                    size={16}
                    color={
                      active
                        ? UI.primaryDark
                        : UI.muted
                    }
                  />

                  <Text
                    style={[
                      styles.tabText,
                      active &&
                        styles.tabTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* =============================================
              OVERVIEW
          ============================================= */}

          {activeTab === "overview" ? (
            <>

              {/* PERSONAL INFORMATION */}

              <View
                style={[
                  styles.sectionCard,
                  styles.sectionCardBlue,
                ]}
              >
                <SectionHeader
                  icon={UserRound}
                  title="Personal Information"
                  subtitle="Basic tenant and contact details"
                  action="Edit"
                  onAction={editTenant}
                  tone="blue"
                />

                <View style={styles.sectionBody}>
                  <InfoRow
                    label="Full Name"
                    value={toDisplayName(
                      tenant.name
                    )}
                  />

                  <InfoRow
                    label="Phone Number"
                    value={
                      phone
                        ? `+91 ${phone}`
                        : "-"
                    }
                  />

                  <InfoRow
                    label="Email"
                    value={
                      tenant.email || "-"
                    }
                  />

                  <InfoRow
                    label="Date of Birth"
                    value={formatDate(
                      tenant.dob ||
                        tenant.dateOfBirth
                    )}
                  />

                  <InfoRow
                    label="Emergency Contact"
                    value={
                      tenant.emergencyContact ||
                      tenant.relative1Phone ||
                      "-"
                    }
                  />

                  <InfoRow
                    label="Address"
                    value={
                      tenant.address || "-"
                    }
                    last
                  />
                </View>
              </View>

              {/* STAY INFORMATION */}

              <View
                style={[
                  styles.sectionCard,
                  styles.sectionCardPurple,
                ]}
              >
                <SectionHeader
                  icon={Home}
                  title="Stay Information"
                  subtitle="Property, rent and occupancy details"
                  action="Edit"
                  onAction={editTenant}
                  tone="purple"
                />

                <View style={styles.sectionBody}>

                  <InfoRow
                    label="Property"
                    value={
                      tenant.category || "-"
                    }
                  />

                  {tenant.wingName ? (
                    <InfoRow
                      label="Wing"
                      value={
                        tenant.wingName
                      }
                    />
                  ) : null}

                  <InfoRow
                    label={
                      propertyType(tenant) ===
                      "shop"
                        ? "Shop No."
                        : "Room No."
                    }
                    value={roomNumber(
                      tenant
                    )}
                  />

                  {propertyType(tenant) ===
                  "bed" ? (
                    <InfoRow
                      label="Bed No."
                      value={
                        tenant.bedNo || "-"
                      }
                    />
                  ) : null}

                  <InfoRow
                    label="Joining Date"
                    value={formatDate(
                      tenant.joiningDate
                    )}
                  />

                  <InfoRow
                    label="Leave Date"
                    value={formatDate(
                      tenant.leaveDate
                    )}
                  />

                  <InfoRow
                    label="Deposit"
                    value={money(
                      tenant.depositAmount
                    )}
                  />

                  <InfoRow
                    label="Monthly Rent"
                    value={money(
                      tenant.baseRent
                    )}
                    last
                  />

                </View>
              </View>

              {/* CANTEEN */}

              {propertyType(tenant) === "bed" ? (
                <View
                  style={[
                    styles.sectionCard,
                    styles.sectionCardOrange,
                  ]}
                >
                  <SectionHeader
                    icon={Utensils}
                    title="Additional Services"
                    subtitle="Services enabled for this tenant"
                    tone="orange"
                  />

                  <View
                    style={[
                      styles.serviceRow,
                      canteen
                        ? styles.serviceRowActive
                        : styles.serviceRowInactive,
                    ]}
                  >

                    <View style={styles.serviceIcon}>
                      <Utensils
                        size={20}
                        color={
                          canteen
                            ? UI.orange
                            : UI.muted
                        }
                      />
                    </View>

                    <View style={styles.serviceCopy}>
                      <Text style={styles.serviceTitle}>
                        Canteen
                      </Text>

                      <Text style={styles.serviceSubtitle}>
                        Breakfast / lunch / dinner service
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.serviceStatus,
                        canteen
                          ? styles.serviceEnabled
                          : styles.serviceDisabled,
                      ]}
                    >
                      {canteen ? (
                        <Check
                          size={12}
                          color={UI.green}
                        />
                      ) : null}

                      <Text
                        style={[
                          styles.serviceStatusText,
                          canteen
                            ? styles.serviceEnabledText
                            : styles.serviceDisabledText,
                        ]}
                      >
                        {canteen
                          ? "Enabled"
                          : "Not enabled"}
                      </Text>
                    </View>

                  </View>
                </View>
              ) : null}

              {/* RECENT PAYMENTS */}

              <View
                style={[
                  styles.sectionCard,
                  styles.sectionCardGreen,
                ]}
              >
                <View style={styles.sectionHeader}>

                  <View style={styles.sectionTitleWrap}>

                    <View
                      style={[
                        styles.sectionIcon,
                        styles.sectionIconGreen,
                      ]}
                    >
                      <ReceiptText
                        size={17}
                        color={UI.green}
                      />
                    </View>

                    <View style={styles.sectionHeadingCopy}>
                      <Text style={styles.sectionTitle}>
                        Recent Payments
                      </Text>

                      <Text style={styles.sectionSubtitle}>
                        Latest rent payment transactions
                      </Text>
                    </View>

                  </View>

                  <Pressable
                    onPress={() =>
                      setActiveTab("payments")
                    }
                    style={styles.viewAllButton}
                  >
                    <Text style={styles.viewAllText}>
                      View all
                    </Text>

                    <ChevronRight
                      size={15}
                      color={UI.primary}
                    />
                  </Pressable>

                </View>

                <View style={styles.simpleList}>

                  {payments
                    .slice(0, 3)
                    .map((payment) => (
                      <View
                        key={payment.key}
                        style={styles.paymentCard}
                      >

                        <View style={styles.paymentIcon}>
                          <ReceiptText
                            size={17}
                            color={UI.green}
                          />
                        </View>

                        <View style={styles.paymentMain}>
                          <Text style={styles.paymentMonth}>
                            {payment.month}
                          </Text>

                          <Text style={styles.paymentDate}>
                            {formatDate(
                              payment.date
                            )}
                          </Text>
                        </View>

                        <View style={styles.paymentRight}>
                          <Text style={styles.paymentAmount}>
                            {money(
                              payment.amount
                            )}
                          </Text>

                          <View style={styles.paidBadge}>
                            <Check
                              size={10}
                              color={UI.green}
                            />

                            <Text style={styles.paidBadgeText}>
                              Paid
                            </Text>
                          </View>
                        </View>

                      </View>
                    ))}

                  {!payments.length ? (
                    <View style={styles.emptyBox}>
                      <ReceiptText
                        size={22}
                        color={UI.subtle}
                      />

                      <Text style={styles.emptyText}>
                        No rent payments recorded yet.
                      </Text>
                    </View>
                  ) : null}

                </View>
              </View>

            </>
          ) : null}

          {/* =============================================
              PAYMENTS TAB
          ============================================= */}

          {activeTab === "payments" ? (
            <View
              style={[
                styles.sectionCard,
                styles.sectionCardGreen,
              ]}
            >
              <SectionHeader
                icon={ReceiptText}
                title="Payment History"
                subtitle={`${payments.length} payment transaction${
                  payments.length === 1
                    ? ""
                    : "s"
                }`}
                tone="green"
              />

              <View style={styles.simpleList}>

                {payments.map(
                  (payment) => (
                    <View
                      key={payment.key}
                      style={styles.paymentCard}
                    >

                      <View style={styles.paymentIcon}>
                        <ReceiptText
                          size={17}
                          color={UI.green}
                        />
                      </View>

                      <View style={styles.paymentMain}>
                        <Text style={styles.paymentMonth}>
                          {payment.month}
                        </Text>

                        <Text style={styles.paymentDate}>
                          {formatDate(
                            payment.date
                          )}
                          {" · "}
                          {payment.paymentMode}
                        </Text>
                      </View>

                      <View style={styles.paymentRight}>
                        <Text style={styles.paymentAmount}>
                          {money(
                            payment.amount
                          )}
                        </Text>

                        <View style={styles.paidBadge}>
                          <Check
                            size={10}
                            color={UI.green}
                          />

                          <Text style={styles.paidBadgeText}>
                            Paid
                          </Text>
                        </View>
                      </View>

                    </View>
                  )
                )}

                {!payments.length ? (
                  <View style={styles.emptyBox}>
                    <ReceiptText
                      size={24}
                      color={UI.subtle}
                    />

                    <Text style={styles.emptyTitle}>
                      No payments yet
                    </Text>

                    <Text style={styles.emptyText}>
                      Rent payments will appear here once they are recorded.
                    </Text>
                  </View>
                ) : null}

              </View>
            </View>
          ) : null}

          {/* =============================================
              DOCUMENTS
          ============================================= */}

          {activeTab === "documents" ? (
            <View
              style={[
                styles.sectionCard,
                styles.sectionCardBlue,
              ]}
            >
              <SectionHeader
                icon={FileText}
                title="Documents"
                subtitle={`${documents.length} uploaded document${
                  documents.length === 1
                    ? ""
                    : "s"
                }`}
                tone="blue"
              />

              <View style={styles.documentsGrid}>

                {documents.map(
                  (document, index) => {
                    const relation = String(document?.relation || document?.documentType || "").toLowerCase();
                    const sameRelationIndex = documents.slice(0, index + 1).filter((item) => String(item?.relation || item?.documentType || "").toLowerCase() === relation).length;
                    const documentLabel = relation.includes("self") && relation.includes("aadhaar")
                      ? `Tenant Aadhaar ${sameRelationIndex}`
                      : relation.includes("parent") || relation.includes("partner") || relation.includes("relative")
                        ? `Partner/relative Aadhaar ${sameRelationIndex}`
                        : relation.includes("photo") || relation.includes("photograph")
                          ? `Photo ${sameRelationIndex}`
                          : document?.documentType || document?.relation || document?.fileName || `Document ${index + 1}`;
                    return (
                    <Pressable
                      key={
                        document?._id ||
                        document?.url ||
                        index
                      }
                      style={styles.documentCard}
                      onPress={() => document?.url && Linking.openURL(document.url).catch(() => Alert.alert("Unable to open document", "This document link could not be opened."))}
                    >

                      {isImageDocument(document) && document?.url ? <Image source={{ uri: document.url }} style={styles.documentPreview} contentFit="cover" /> : <View style={styles.documentIcon}><FileText size={18} color={UI.primaryDark} /></View>}

                      <View style={styles.documentCopy}>

                        <Text
                          style={styles.documentTitle}
                          numberOfLines={1}
                        >
                          {documentLabel}
                        </Text>

                        <Text style={styles.documentMeta}>
                          {document?.createdAt
                            ? `Uploaded · ${formatDate(
                                document.createdAt
                              )}`
                            : ""}
                        </Text>

                      </View>

                     

                    </Pressable>
                    );
                  }
                )}

                {!documents.length ? (
                  <View style={styles.emptyBox}>
                    <FileText
                      size={24}
                      color={UI.subtle}
                    />

                    <Text style={styles.emptyTitle}>
                      No documents
                    </Text>

                    <Text style={styles.emptyText}>
                      Uploaded tenant documents will appear here.
                    </Text>
                  </View>
                ) : null}

              </View>
            </View>
          ) : null}

          {/* =============================================
              BOTTOM ACTIONS
          ============================================= */}

        </ScrollView>

      </View>
      <Modal visible={allocationVisible} transparent animationType="slide" onRequestClose={() => !allocationSaving && setAllocationVisible(false)}>
        <View style={styles.dueAllocationOverlay}>
          <Pressable style={StyleSheet.absoluteFill} disabled={allocationSaving} onPress={() => setAllocationVisible(false)} />
          <View style={styles.dueAllocationModal}>
            <View style={styles.dueAllocationHeader}>
              <View style={styles.dueAllocationHeaderCopy}><Text style={styles.dueAllocationTitle}>Record rent payment</Text><Text style={styles.dueAllocationSubtitle}>{toDisplayName(tenant?.name)} · {unitText(tenant)}</Text></View>
              <Pressable disabled={allocationSaving} onPress={() => setAllocationVisible(false)} style={styles.dueAllocationClose}><Text style={styles.dueAllocationCloseText}>×</Text></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.dueAllocationBody} keyboardShouldPersistTaps="handled">
              <View style={styles.dueAllocationDueCard}>
                <View style={styles.dueAllocationHeading}><Text style={styles.dueAllocationSectionTitle}>Rent currently due</Text><Text style={styles.dueAllocationTotal}>{money(totalDue)}</Text></View>
                {dueMonths.length ? dueMonths.map((month) => <View key={month.month || month.key} style={styles.dueAllocationDueRow}><Text style={styles.dueAllocationMonth}>{dueCycleLabel(month)}</Text><Text style={styles.dueAllocationAmount}>{money(month.outstanding ?? month.balance)}</Text></View>) : <Text style={styles.dueAllocationEmpty}>No rent months are currently due.</Text>}
              </View>
              <Text style={styles.dueAllocationLabel}>Amount paid <Text style={styles.dueAllocationRequired}>*</Text></Text>
              <TextInput value={allocationAmount} onChangeText={(value) => { setAllocationAmount(value.replace(/[^\d.]/g, "")); setAllocationConfirmed(false); setAllocationError(""); }} keyboardType="decimal-pad" placeholder="Enter amount" style={styles.dueAllocationInput} />
              {allocationCyclesLoading && Number(allocationAmount) > 0 ? <View style={styles.dueAllocationLoading}><ActivityIndicator color={UI.primary} /><Text style={styles.dueAllocationLoadingText}>Calculating current and next cycle balances…</Text></View> : null}
              {allocationPreview.length ? <View style={styles.dueAllocationPreview}>
                <Text style={styles.dueAllocationSectionTitle}>Payment split · oldest due first</Text>
                {allocationPreview.map((month) => <View key={`allocation-${month.month || month.key}`} style={styles.dueAllocationPreviewRow}><Text style={styles.dueAllocationMonth}>{dueCycleLabel(month)}{month.isCurrentCycle ? " · Current cycle" : month.isNextCycle ? " · Next month advance" : ""}</Text><Text style={styles.dueAllocationPreviewAmount}>{money(month.allocated)}</Text></View>)}
              </View> : null}
              {allocationNeedsConfirmation && !allocationCyclesLoading && !allocationLimitExceeded ? <Pressable onPress={() => { setAllocationConfirmed((value) => !value); setAllocationError(""); }} style={styles.dueAllocationConfirmRow}><View style={[styles.dueAllocationCheckbox, allocationConfirmed && styles.dueAllocationCheckboxActive]}>{allocationConfirmed ? <Check size={14} color="#FFF" /> : null}</View><Text style={styles.dueAllocationConfirmText}>Confirm the amount above current dues as advance rent.</Text></Pressable> : null}
              {allocationLimitExceeded ? <Text style={styles.dueAllocationLimitError}>The amount exceeds the available balance across the due and following rent cycles. Maximum payment: ₹{allocationAvailableTotal.toLocaleString("en-IN")}.</Text> : null}
              <Text style={styles.dueAllocationLabel}>Payment date <Text style={styles.dueAllocationRequired}>*</Text></Text>
              <FormDateField label="" value={allocationDate} onChange={setAllocationDate} buttonStyle={styles.dueAllocationDate} textStyle={styles.dueAllocationDateText} />
              <Text style={styles.dueAllocationLabel}>Payment method</Text>
              <View style={styles.dueAllocationMethods}>{["Cash", "Online"].map((method) => <Pressable key={method} onPress={() => setAllocationMethod(method)} style={[styles.dueAllocationMethod, allocationMethod === method && styles.dueAllocationMethodActive]}><Text style={[styles.dueAllocationMethodText, allocationMethod === method && styles.dueAllocationMethodTextActive]}>{method}</Text></Pressable>)}</View>
              {allocationMethod === "Online" ? <><Text style={styles.dueAllocationLabel}>Reference number <Text style={styles.dueAllocationRequired}>*</Text></Text><TextInput value={allocationReference} onChangeText={setAllocationReference} placeholder="UTR / transaction ID" style={styles.dueAllocationInput} /></> : null}
              {allocationError ? <Text style={styles.dueAllocationError}>{allocationError}</Text> : null}
            </ScrollView>
            <View style={styles.dueAllocationFooter}><Pressable disabled={allocationSaving} onPress={() => setAllocationVisible(false)} style={styles.dueAllocationCancel}><Text style={styles.dueAllocationCancelText}>Cancel</Text></Pressable><Pressable disabled={allocationSaving || allocationCyclesLoading || allocationLimitExceeded || !allocationPreview.length || (allocationNeedsConfirmation && !allocationConfirmed)} onPress={saveDueAllocation} style={[styles.dueAllocationSave, (allocationSaving || allocationCyclesLoading || allocationLimitExceeded || !allocationPreview.length || (allocationNeedsConfirmation && !allocationConfirmed)) && styles.dueAllocationDisabled]}>{allocationSaving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.dueAllocationSaveText}>Save payment</Text>}</Pressable></View>
          </View>
        </View>
      </Modal>
      <Modal visible={showDeleteModal} transparent animationType="fade" onRequestClose={() => setShowDeleteModal(false)}>
        <View style={styles.deleteOverlay}>
          <View style={styles.deleteModal}>
            <Text style={styles.deleteTitle}>Confirm deletion</Text>
            <Text style={styles.deleteHint}>Enter your security PIN to permanently delete {tenant.name}.</Text>
            <TextInput value={deletePassword} onChangeText={(value) => setDeletePassword(value.replace(/\D/g, "").slice(0, 8))} keyboardType="number-pad" secureTextEntry placeholder="Security PIN" style={styles.deleteInput} />
            <View style={styles.deleteActions}>
              <Pressable onPress={() => { setShowDeleteModal(false); setDeletePassword(""); }} style={styles.deleteCancel}><Text style={styles.deleteCancelText}>Cancel</Text></Pressable>
              <Pressable onPress={confirmDelete} disabled={deleting} style={styles.deleteConfirm}>{deleting ? <ActivityIndicator color="#fff" /> : <Text style={styles.deleteConfirmText}>Delete tenant</Text>}</Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/* ============================================================
   STYLES
============================================================ */

const styles = StyleSheet.create({

  screen: {
    flex: 1,
    backgroundColor: UI.screen,
  },

  content: {
    flex: 1,
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingTop: 10,
  },

  /* ========================================================
     LOADING
  ======================================================== */

  loading: {
    flex: 1,
    padding: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: UI.screen,
  },

  loadingIcon: {
    width: 58,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: UI.primarySoft,
  },

  loadingText: {
    marginTop: 9,
    color: UI.muted,
    fontSize: 11,
    fontWeight: "700",
  },

  error: {
    color: UI.red,
    fontSize: 13,
    fontWeight: "800",
    textAlign: "center",
  },

  backButtonLarge: {
    marginTop: 14,
    height: 42,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: UI.primaryDark,
  },

  backButtonLargeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "900",
  },

  /* ========================================================
     HEADER
  ======================================================== */

  header: {
    minHeight: 54,
    marginBottom: 8,
    paddingHorizontal: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 9,
  },

  headerButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8FF",
    backgroundColor: "#FFFFFF",
    ...lightShadow,
  },
  headerBackToTenants: { width: "auto", minWidth: 40, paddingHorizontal: 10, flexDirection: "row", gap: 5 },
  headerBackToTenantsText: { color: UI.primaryDark, fontSize: 11, fontWeight: "800" },

  headerEditButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#C6D9E8",
    backgroundColor: UI.primarySoft,
  },

  headerCopy: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },

  headerTitle: {
    color: UI.text,
    fontSize: 17,
    fontWeight: "900",
  },

  profileShortcuts: {
    marginBottom: 11,
    flexDirection: "row",
    gap: 10,
  },
  profileShortcut: {
    flex: 1,
    minHeight: 43,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 22,
  },
  profileShortcutFormer: { backgroundColor: "#6867F6" },
  profileShortcutVacant: { backgroundColor: "#08B7A8" },
  profileShortcutText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  profileRentMonths: {
    marginBottom: 11,
    padding: 10,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#E5EAFB",
    backgroundColor: "#FFFFFF",
    ...lightShadow,
  },
  profileMonthsHeading: { marginBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  profileMonthsTitle: { color: UI.primaryDark, fontSize: 10, fontWeight: "800" },
  profileMonthsRange: { marginTop: 2, color: UI.text, fontSize: 13, fontWeight: "900" },
  profileMonthControls: { flexDirection: "row", gap: 5 },
  profileMonthArrow: { width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "#F1F3FF" },
  profileMonthCards: { flexDirection: "row", gap: 6 },
  profileMonthCard: { flex: 1, minWidth: 0, height: 136, paddingHorizontal: 6, paddingTop: 10, paddingBottom: 9, alignItems: "center", justifyContent: "flex-start", borderRadius: 13, borderWidth: 1, borderColor: "#DCE3F8", backgroundColor: "#FBFCFF" },
  profileMonthPaid: { borderColor: "#BCEBD2", backgroundColor: "#F0FFF6" },
  profileMonthDue: { borderColor: "#F1C9D1", backgroundColor: "#FFF5F6" },
  profileMonthUpcoming: { borderColor: "#F3D28B", backgroundColor: "#FFFAED" },
  profileMonthUpcomingLater: { borderColor: "rgba(99, 102, 241, 0.18)", backgroundColor: "#F5F7FF" },
  profileMonthInactive: { borderColor: "#DCE3F8", backgroundColor: "#F5F6FA", opacity: 0.75 },
  profileMonthName: { width: "100%", height: 17, color: UI.text, fontSize: 10, lineHeight: 14, fontWeight: "900", textAlign: "center" },
  profileMonthState: { width: "100%", height: 27, marginTop: 8, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 999 },
  profileMonthStatePaid: { borderColor: "#8FE7B1", backgroundColor: "#E7FFF0" },
  profileMonthStateDue: { borderColor: "#F0A0A0", backgroundColor: "#FFF0ED" },
  profileMonthStateUpcoming: { borderColor: "#F2D18A", backgroundColor: "#FFF0C9" },
  profileMonthStateUpcomingLater: { borderColor: "#C7D2FE", backgroundColor: "#E0E7FF" },
  profileMonthStateInactive: { borderColor: "#DCE3F8", backgroundColor: "#FFF" },
  profileMonthStateText: { width: "100%", textAlign: "center", fontSize: 9, lineHeight: 12, fontWeight: "900", color: UI.muted },
  profileMonthStateTextPaid: { color: "#12804C" },
  profileMonthStateTextDue: { color: "#D93025" },
  profileMonthStateTextUpcoming: { color: "#9C6100" },
  profileMonthStateTextUpcomingLater: { color: "#3730A3" },
  profileMonthDate: { width: "100%", height: 14, marginTop: 8, color: UI.text, fontSize: 9, lineHeight: 12, fontWeight: "800", textAlign: "center" },
  profileMonthAmount: { width: "100%", height: 14, marginTop: 6, color: UI.text, fontSize: 9, lineHeight: 12, fontWeight: "900", textAlign: "center" },
  profileMonthTotal: { width: "100%", height: 14, marginTop: 5, color: "#1769D2", fontSize: 9, lineHeight: 12, fontWeight: "900", textAlign: "center" },
  profileMonthPlaceholder: { color: UI.subtle },

  headerSubtitle: {
    marginTop: 2,
    color: UI.muted,
    fontSize: 11,
    fontWeight: "600",
  },

  scroll: {
    flex: 1,
  },

  scrollContent: {
    paddingBottom: 45,
  },

  /* ========================================================
     PROFILE CARD
  ======================================================== */

  profileCard: {
    overflow: "hidden",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E0E6FF",
    backgroundColor: UI.card,
    ...mediumShadow,
  },

  profileTop: {
    position: "relative",
    minHeight: 112,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
  },

  profileDecorCircleOne: {
    position: "absolute",
    width: 130,
    height: 130,
    top: -70,
    right: -40,
    borderRadius: 65,
    backgroundColor: "#DFEDF6",
  },

  profileDecorCircleTwo: {
    position: "absolute",
    width: 80,
    height: 80,
    bottom: -55,
    left: 85,
    borderRadius: 40,
    backgroundColor: "#E6F2F8",
  },

  avatar: {
    width: 72,
    height: 72,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    backgroundColor: "#7277FF",
    ...mediumShadow,
  },

  avatarImage: {
    width: "100%",
    height: "100%",
  },

  avatarText: {
    color: "#FFFFFF",
    fontSize: 25,
    fontWeight: "900",
  },

  profileCopy: {
    flex: 1,
    minWidth: 0,
    marginLeft: 12,
  },

  profileName: {
    color: UI.text,
    fontSize: 20,
    lineHeight: 23,
    fontWeight: "900",
  },

  profilePhone: {
    marginTop: 3,
    color: UI.muted,
    fontSize: 11,
    fontWeight: "700",
  },

  profileDeposit: { marginTop: 5, color: UI.muted, fontSize: 11, fontWeight: "700" },
  profileUnitStatusRow: { paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#FFFFFF" },
  profileUnitBadge: { paddingHorizontal: 12, paddingVertical: 8, overflow: "hidden", borderRadius: 18, backgroundColor: "#FFE1E9", color: "#D7375A", fontSize: 11, fontWeight: "900" },
  profileRentBadge: { paddingHorizontal: 13, paddingVertical: 8, overflow: "hidden", borderRadius: 18, fontSize: 11, fontWeight: "900" },
  profileRentBadgePaid: { backgroundColor: "#D9F7E8", color: "#13824C" },
  profileRentBadgePending: { backgroundColor: "#FFF1D6", color: "#A76500" },
  profileRentBadgeUpcoming: { backgroundColor: "#E6E8FF", color: "#4142B7" },

  badgeRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },

  /* CANTEEN BADGE */

  canteenBadge: {
    minHeight: 27,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#F3C88E",
    backgroundColor: "#FFF1DE",
  },

  canteenBadgeText: {
    color: UI.orange,
    fontSize: 9,
    fontWeight: "900",
  },

  /* PAYMENT CYCLE */

  cycleBadge: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    flexShrink: 1,
    minHeight: 27,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#B7D0E2",
    backgroundColor: "#E8F3FA",
  },

  cycleBadgeText: {
    flexShrink: 1,
    color: UI.primaryDark,
    fontSize: 8,
    lineHeight: 12,
    fontWeight: "900",
  },

  /* ACTIVE */

  activeBadge: {
    alignSelf: "flex-start",
    minHeight: 27,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#B9DFC9",
    backgroundColor: "#EAF7F0",
  },

  profileStatusStack: {
    alignItems: "flex-end",
    gap: 7,
  },

  totalDueBadge: {
    alignSelf: "flex-end",
    minHeight: 27,
    paddingHorizontal: 9,
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#F0B9B5",
    backgroundColor: UI.redSoft,
  },

  totalDueBadgeText: {
    color: UI.red,
    fontSize: 9,
    fontWeight: "900",
  },
  dueAllocationOverlay: { flex: 1, justifyContent: "center", padding: 16, backgroundColor: "rgba(17,27,42,.56)" },
  dueAllocationModal: { width: "100%", maxWidth: 500, maxHeight: "88%", alignSelf: "center", overflow: "hidden", borderRadius: 17, backgroundColor: "#FFF" },
  dueAllocationHeader: { minHeight: 66, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: UI.primary },
  dueAllocationHeaderCopy: { flex: 1, minWidth: 0 },
  dueAllocationTitle: { color: "#FFF", fontSize: 17, fontWeight: "900" },
  dueAllocationSubtitle: { marginTop: 3, color: "#EAF1FF", fontSize: 11 },
  dueAllocationClose: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.58)", borderRadius: 9, backgroundColor: "rgba(255,255,255,.12)" },
  dueAllocationCloseText: { color: "#FFF", fontSize: 24, lineHeight: 27 },
  dueAllocationBody: { padding: 15, gap: 9 },
  dueAllocationDueCard: { padding: 12, borderWidth: 1, borderColor: "#DDE5FF", borderRadius: 12, backgroundColor: "#F5F7FF" },
  dueAllocationHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  dueAllocationSectionTitle: { color: UI.text, fontSize: 13, fontWeight: "900" },
  dueAllocationTotal: { color: UI.primary, fontSize: 14, fontWeight: "900" },
  dueAllocationDueRow: { minHeight: 34, marginTop: 5, paddingTop: 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#E2E8FA" },
  dueAllocationMonth: { color: UI.muted, fontSize: 12, fontWeight: "700" },
  dueAllocationAmount: { color: UI.text, fontSize: 12, fontWeight: "900" },
  dueAllocationEmpty: { marginTop: 6, color: UI.muted, fontSize: 11, lineHeight: 16 },
  dueAllocationLabel: { marginTop: 3, color: UI.text, fontSize: 12, fontWeight: "800" },
  dueAllocationRequired: { color: UI.red },
  dueAllocationInput: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: UI.border, borderRadius: 9, backgroundColor: "#FFF", color: UI.text, fontSize: 13 },
  dueAllocationPreview: { padding: 11, borderWidth: 1, borderColor: "#BCEBD8", borderRadius: 11, backgroundColor: "#F1FFF7" },
  dueAllocationLoading: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 8 },
  dueAllocationLoadingText: { color: UI.primary, fontSize: 11, fontWeight: "700" },
  dueAllocationPreviewRow: { minHeight: 32, marginTop: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#D9F2E5" },
  dueAllocationPreviewAmount: { color: "#137641", fontSize: 12, fontWeight: "900" },
  dueAllocationLimitError: { color: UI.red, fontSize: 11, lineHeight: 16, fontWeight: "700" },
  dueAllocationDate: { minHeight: 44, height: 44, paddingHorizontal: 12, borderColor: UI.border, borderRadius: 9 },
  dueAllocationDateText: { fontSize: 13, fontWeight: "400" },
  dueAllocationMethods: { flexDirection: "row", gap: 8 },
  dueAllocationMethod: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: UI.border, borderRadius: 9, backgroundColor: "#FFF" },
  dueAllocationMethodActive: { borderColor: UI.primary, backgroundColor: UI.primarySoft },
  dueAllocationMethodText: { color: UI.muted, fontSize: 12, fontWeight: "800" },
  dueAllocationMethodTextActive: { color: UI.primary },
  dueAllocationConfirmRow: { padding: 10, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#F1D38B", borderRadius: 10, backgroundColor: "#FFFAED" },
  dueAllocationCheckbox: { width: 21, height: 21, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#B8C4DD", borderRadius: 5, backgroundColor: "#FFF" },
  dueAllocationCheckboxActive: { borderColor: UI.primary, backgroundColor: UI.primary },
  dueAllocationConfirmText: { flex: 1, color: "#6D5200", fontSize: 11, lineHeight: 16, fontWeight: "700" },
  dueAllocationError: { color: UI.red, fontSize: 11, fontWeight: "700" },
  dueAllocationFooter: { padding: 12, flexDirection: "row", justifyContent: "flex-end", gap: 8, borderTopWidth: 1, borderColor: UI.border },
  dueAllocationCancel: { minHeight: 42, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: UI.border, borderRadius: 9, backgroundColor: "#FFF" },
  dueAllocationCancelText: { color: UI.text, fontSize: 12, fontWeight: "800" },
  dueAllocationSave: { minWidth: 130, minHeight: 42, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: UI.primary },
  dueAllocationDisabled: { opacity: 0.55 },
  dueAllocationSaveText: { color: "#FFF", fontSize: 12, fontWeight: "900" },

  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: UI.green,
  },

  activeText: {
    color: UI.green,
    fontSize: 9,
    fontWeight: "900",
  },

  leavingBadge: {
    borderColor: "#F1D0A2",
    backgroundColor: UI.yellowSoft,
  },

  leavingDot: {
    backgroundColor: UI.yellow,
  },

  leavingText: {
    color: UI.yellow,
  },

  /* ========================================================
     PROFILE STATS
  ======================================================== */

  quickStats: {
    minHeight: 90,
    paddingVertical: 12,
    paddingHorizontal: 6,
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
  },

  quickStat: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },

  quickStatIconBlue: {
    width: 31,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: UI.primarySoft,
  },

  quickStatIconOrange: {
    width: 31,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: UI.orangeSoft,
  },

  quickStatIconPurple: {
    width: 31,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: UI.purpleSoft,
  },

  quickStatLabel: {
    marginTop: 5,
    color: UI.muted,
    fontSize: 9,
    fontWeight: "700",
  },

  quickStatValue: {
    marginTop: 3,
    width: "100%",
    color: UI.text,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: "900",
    textAlign: "center",
  },

  quickDivider: {
    width: 1,
    marginVertical: 8,
    backgroundColor: UI.border,
  },

  /* ========================================================
     QUICK ACTIONS
  ======================================================== */

  profilePrimaryActions: {
    marginTop: 11,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
  },
  profilePrimaryAction: {
    width: "47.5%",
    minHeight: 49,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 13,
    borderWidth: 1,
    ...lightShadow,
  },
  profileActionIcon: { width: 31, height: 31, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "rgba(255,255,255,.94)" },
  profilePrimaryActionText: { flex: 1, color: UI.text, fontSize: 10, fontWeight: "900" },
  profileEditAction: { borderColor: "#FFD4A1", backgroundColor: "#FFF7EC" },
  profileDeleteAction: { borderColor: "#FFC9D1", backgroundColor: "#FFF2F4" },
  profilePaymentAction: { borderColor: "#A7E8C5", backgroundColor: "#F0FFF6" },
  profileShiftAction: { borderColor: "#B8DDFF", backgroundColor: "#F1F8FF" },
  profileLeaveAction: { borderColor: "#DFC5FF", backgroundColor: "#FBF4FF" },

  contactActions: { marginTop: 8, paddingVertical: 5, flexDirection: "row", justifyContent: "center", gap: 16 },
  contactAction: { minHeight: 34, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 18, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: UI.border },
  contactActionText: { color: UI.text, fontSize: 10, fontWeight: "800" },

  quickActions: {
    marginTop: 10,
    flexDirection: "row",
    gap: 7,
  },

  quickAction: {
    flex: 1,
    minWidth: 0,
    height: 68,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderRadius: 11,
    borderWidth: 1,
    ...lightShadow,
  },

  quickActionCall: {
    borderColor: "#CBE2D7",
    backgroundColor: "#F2FAF6",
  },

  quickActionMessage: {
    borderColor: "#C9DCEB",
    backgroundColor: "#F3F8FC",
  },

  quickActionRent: {
    borderColor: "#EFD5A8",
    backgroundColor: "#FFF9EF",
  },

  quickActionShare: {
    borderColor: "#DDD0EE",
    backgroundColor: "#F8F5FC",
  },

  quickActionShift: {
    borderColor: "#DDD0EE",
    backgroundColor: "#F8F5FC",
  },

  quickActionIconGreen: {
    width: 31,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: UI.greenSoft,
  },

  quickActionIconBlue: {
    width: 31,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: UI.primarySoft,
  },

  quickActionIconOrange: {
    width: 31,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: UI.orangeSoft,
  },

  quickActionIconPurple: {
    width: 31,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: UI.purpleSoft,
  },

  quickActionText: {
    color: UI.text,
    fontSize: 9,
    fontWeight: "900",
  },

  disabled: {
    opacity: 0.35,
  },

  /* ========================================================
     TABS
  ======================================================== */

  tabs: {
    minHeight: 56,
    marginTop: 11,
    padding: 4,
    flexDirection: "row",
    alignItems: "stretch",
    borderRadius: 11,
    borderWidth: 1,
    borderColor: UI.border,
    backgroundColor: "#ECEFF1",
  },

  tab: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: 8,
  },

  tabActive: {
    borderWidth: 1,
    borderColor: "#C8D8E5",
    backgroundColor: "#FFFFFF",
    ...lightShadow,
  },

  tabText: {
    color: UI.muted,
    fontSize: 9,
    fontWeight: "700",
  },

  tabTextActive: {
    color: UI.primaryDark,
    fontWeight: "900",
  },

  /* ========================================================
     SECTION CARDS
  ======================================================== */

  sectionCard: {
    marginTop: 11,
    overflow: "hidden",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D4DEE5",
    borderLeftWidth: 4,
    backgroundColor: UI.card,
    ...lightShadow,
  },

  sectionCardBlue: {
    borderLeftColor: UI.primary,
  },

  sectionCardOrange: {
    borderLeftColor: "#D99B46",
  },

  sectionCardGreen: {
    borderLeftColor: UI.green,
  },

  sectionCardPurple: {
    borderLeftColor: "#8B72B5",
  },

  sectionHeader: {
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: "#E3E8EC",
    backgroundColor: "#FAFCFD",
  },

  sectionTitleWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },

  sectionIcon: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
  },

  sectionIconBlue: {
    backgroundColor: UI.primarySoft,
  },

  sectionIconOrange: {
    backgroundColor: UI.orangeSoft,
  },

  sectionIconGreen: {
    backgroundColor: UI.greenSoft,
  },

  sectionIconPurple: {
    backgroundColor: UI.purpleSoft,
  },

  sectionHeadingCopy: {
    flex: 1,
    minWidth: 0,
  },

  sectionTitle: {
    color: UI.text,
    fontSize: 14,
    fontWeight: "900",
  },

  sectionSubtitle: {
    marginTop: 2,
    color: UI.muted,
    fontSize: 9,
    fontWeight: "600",
  },

  sectionAction: {
    height: 31,
    paddingHorizontal: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 7,
    backgroundColor: UI.primarySoft,
  },

  sectionActionText: {
    color: UI.primaryDark,
    fontSize: 9,
    fontWeight: "900",
  },

  sectionBody: {
    paddingHorizontal: 12,
    paddingVertical: 5,
  },

  /* ========================================================
     INFO
  ======================================================== */

  infoRow: {
    minHeight: 43,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E4E9ED",
  },

  infoRowLast: {
    borderBottomWidth: 0,
  },

  infoLabel: {
    width: "42%",
    color: "#718096",
    fontSize: 10,
    fontWeight: "700",
  },

  infoValue: {
    flex: 1,
    color: UI.text,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "800",
  },

  /* ========================================================
     CANTEEN SERVICE
  ======================================================== */

  serviceRow: {
    minHeight: 74,
    margin: 10,
    padding: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 10,
    borderWidth: 1,
  },

  serviceRowActive: {
    borderColor: "#F0D6B0",
    backgroundColor: "#FFF8EF",
  },

  serviceRowInactive: {
    borderColor: UI.border,
    backgroundColor: "#F8F9FA",
  },

  serviceIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#FFE9CD",
  },

  serviceCopy: {
    flex: 1,
    minWidth: 0,
  },

  serviceTitle: {
    color: UI.text,
    fontSize: 12,
    fontWeight: "900",
  },

  serviceSubtitle: {
    marginTop: 3,
    color: UI.muted,
    fontSize: 9,
    fontWeight: "600",
  },

  serviceStatus: {
    minHeight: 27,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRadius: 999,
  },

  serviceEnabled: {
    backgroundColor: UI.greenSoft,
  },

  serviceDisabled: {
    backgroundColor: "#ECEFF1",
  },

  serviceStatusText: {
    fontSize: 9,
    fontWeight: "900",
  },

  serviceEnabledText: {
    color: UI.green,
  },

  serviceDisabledText: {
    color: UI.muted,
  },

  /* ========================================================
     VIEW ALL
  ======================================================== */

  viewAllButton: {
    minHeight: 31,
    paddingHorizontal: 5,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },

  viewAllText: {
    color: UI.primary,
    fontSize: 9,
    fontWeight: "900",
  },

  /* ========================================================
     PAYMENTS
  ======================================================== */

  simpleList: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },

  documentsGrid: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },

  paymentCard: {
    minHeight: 62,
    marginVertical: 4,
    padding: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#E2E7EB",
    backgroundColor: "#FCFDFD",
  },

  paymentIcon: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: UI.greenSoft,
  },

  paymentMain: {
    flex: 1,
    minWidth: 0,
  },

  paymentMonth: {
    color: UI.text,
    fontSize: 11,
    fontWeight: "900",
  },

  paymentDate: {
    marginTop: 3,
    color: UI.muted,
    fontSize: 8,
    fontWeight: "600",
  },

  paymentRight: {
    alignItems: "flex-end",
  },

  paymentAmount: {
    color: UI.text,
    fontSize: 11,
    fontWeight: "900",
  },

  paidBadge: {
    minHeight: 23,
    marginTop: 4,
    paddingHorizontal: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    backgroundColor: UI.greenSoft,
  },

  paidBadgeText: {
    color: UI.green,
    fontSize: 8,
    fontWeight: "900",
  },

  /* ========================================================
     DOCUMENTS
  ======================================================== */

  documentCard: {
    width: "48.5%",
    minHeight: 156,
    marginVertical: 4,
    padding: 8,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#E1E8ED",
    backgroundColor: "#FBFCFD",
  },

  documentIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: UI.primarySoft,
  },

  documentPreview: {
    width: "100%",
    height: 105,
    borderRadius: 8,
    backgroundColor: UI.primarySoft,
  },

  documentCopy: {
    width: "100%",
    minWidth: 0,
    alignItems: "center",
  },

  documentTitle: {
    color: UI.text,
    fontSize: 10,
    fontWeight: "900",
    textAlign: "center",
  },

  documentMeta: {
    marginTop: 3,
    color: UI.muted,
    fontSize: 8,
    fontWeight: "600",
  },

  availableBadge: {
    minHeight: 25,
    paddingHorizontal: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    backgroundColor: UI.greenSoft,
  },

  availableText: {
    color: UI.green,
    fontSize: 8,
    fontWeight: "900",
  },

  /* ========================================================
     NOTES
  ======================================================== */

  noteCard: {
    minHeight: 60,
    marginVertical: 4,
    padding: 10,
    flexDirection: "row",
    gap: 9,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#E3D9F0",
    backgroundColor: "#FAF8FD",
  },

  noteIcon: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: UI.purpleSoft,
  },

  noteCopy: {
    flex: 1,
    minWidth: 0,
  },

  noteText: {
    color: UI.text,
    fontSize: 10,
    lineHeight: 16,
    fontWeight: "700",
  },

  noteDate: {
    marginTop: 5,
    color: UI.muted,
    fontSize: 8,
    fontWeight: "600",
  },

  /* ========================================================
     EMPTY
  ======================================================== */

  emptyBox: {
    minHeight: 115,
    marginVertical: 5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    borderRadius: 9,
    backgroundColor: "#F8FAFB",
  },

  emptyTitle: {
    marginTop: 7,
    color: UI.text,
    fontSize: 11,
    fontWeight: "900",
  },

  emptyText: {
    marginTop: 4,
    color: UI.muted,
    fontSize: 9,
    lineHeight: 14,
    fontWeight: "600",
    textAlign: "center",
  },

  /* ========================================================
     BOTTOM ACTIONS
  ======================================================== */

  bottomActions: {
    marginTop: 14,
    flexDirection: "row",
    gap: 8,
  },

  leaveButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#E89A9A",
    backgroundColor: "#FFF9F8",
  },

  leaveButtonIcon: {
    width: 27,
    height: 27,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
    backgroundColor: UI.redSoft,
  },

  leaveButtonText: {
    color: UI.red,
    fontSize: 10,
    fontWeight: "900",
  },

  editButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 10,
    backgroundColor: UI.primaryDark,
    ...mediumShadow,
  },

  editButtonText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
  },

  deleteButton: { flex: 0.8, minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 10, borderWidth: 1.5, borderColor: "#E89A9A", backgroundColor: "#FFF1F1" },
  deleteButtonText: { color: UI.red, fontSize: 10, fontWeight: "900" },
  deleteOverlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 22, backgroundColor: "rgba(16,31,43,.45)" },
  deleteModal: { width: "100%", maxWidth: 380, padding: 20, borderRadius: 14, backgroundColor: "#FFFFFF" },
  deleteTitle: { color: UI.text, fontSize: 19, fontWeight: "800" },
  deleteHint: { marginTop: 8, color: UI.muted, fontSize: 13, lineHeight: 19 },
  deleteInput: { height: 48, marginTop: 16, paddingHorizontal: 13, borderWidth: 1, borderColor: UI.border, borderRadius: 8, color: UI.text },
  deleteActions: { marginTop: 16, flexDirection: "row", justifyContent: "flex-end", gap: 9 },
  deleteCancel: { minHeight: 42, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: UI.primarySoft },
  deleteCancelText: { color: UI.primaryDark, fontWeight: "800" },
  deleteConfirm: { minWidth: 118, minHeight: 42, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: UI.red },
  deleteConfirmText: { color: "#FFFFFF", fontWeight: "800" },

});
