import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  ImageBackground,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  BedDouble, Building2, RotateCcw,
  DoorOpen, Plus, Search, SlidersHorizontal, Store, Check, Bell,
  Pencil, X, Trash2, ChevronDown, Layers3, History,
} from "lucide-react-native";
import {
  getRooms,
  getUnitUsage,
  getUnitHistory,
  addBed,
  updateBed,
  deleteBed,
  deleteUnit,
  getPropertyLocations,
  savePropertyLocations,
  renameProperty,
} from "../../src/api/roomApi";
import { getTenants } from "../../src/api/tenantApi";
import { useSystemAccess } from "../../src/context/SystemAccessContext";
import UnitDetailsSetupModal from "../../src/components/UnitDetailsSetupModal";
import PropertySetupWizard from "../../src/components/PropertySetupWizard";
import SecurityPinModal from "../../src/components/SecurityPinModal";
import UnitFormScreen from "./unit-form";
import { systemColors } from "../../src/theme/systemTheme";
import { useResponsive } from "../../src/utils/responsive";

const UI = {
  screen: "#F6F8F7", card: "#FFFFFF", text: "#111B2A", muted: "#63738A",
  border: "#D9E1E7", primary: "#4F7FA6", primaryDark: "#244F70",
  primarySoft: "#E7F1F8", amber: "#A66B00", amberSoft: "#FFF2CF", track: "#E5EBEE",
};

const TYPES = [
  { value: "all", label: "All" },
  { value: "bed", label: "Hostel" },
  { value: "room", label: "Residential" },
  { value: "shop", label: "Commercial" },
];

const TYPE_LABELS = {
  bed: "Hostel",
  room: "Residential",
  shop: "Commercial",
};

function compareFloorNames(left, right) {
  const a = String(left || "").trim();
  const b = String(right || "").trim();
  const aGround = /^(g|ground|ground floor)$/i.test(a);
  const bGround = /^(g|ground|ground floor)$/i.test(b);
  if (aGround !== bGround) return aGround ? -1 : 1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function activeTenant(tenant) {
  if (!tenant?.leaveDate) return true;
  const leave = new Date(tenant.leaveDate);
  return Number.isNaN(leave.getTime()) || leave > new Date();
}

function sameUnit(tenant, unit) {
  if (tenant?.roomId) return String(tenant.roomId) === String(unit?._id);
  return (
    String(tenant?.category || "") === String(unit?.category || "") &&
    String(tenant?.roomNo || "") === String(unit?.roomNo || "")
  );
}

function unitOccupancy(unit, tenants) {
  const type = unit?.propertyType || "bed";
  const beds = Array.isArray(unit?.beds) ? unit.beds : [];
  const slots = type === "bed" ? beds : [beds[0] || { bedNo: "unit" }];
  const occupied = slots.filter((bed) =>
    tenants.some((tenant) =>
      sameUnit(tenant, unit) &&
      (type !== "bed" || String(tenant?.bedNo || "") === String(bed?.bedNo || ""))
    )
  ).length;
  return { total: slots.length, occupied, vacant: Math.max(slots.length - occupied, 0) };
}

function groupUnits(units, tenants) {
  const grouped = new Map();
  units.forEach((unit) => {
    const hasPlannedLocation = Boolean(unit.planGenerated && unit.category && unit.floorNo && String(unit.category).toLowerCase() !== "unassigned");
    const building = unit.isPlaceholder && !hasPlannedLocation
      ? "Units to set up"
      : String(unit.category || "Property not named").trim();
    const wing = unit.isPlaceholder && !hasPlannedLocation ? "Details pending" : String(unit.wingName || "Main Block").trim();
    const floor = unit.isPlaceholder && !hasPlannedLocation ? "Details pending" : String(unit.floorNo || "Floor not set").trim();
    if (!grouped.has(building)) grouped.set(building, new Map());
    if (!grouped.get(building).has(wing)) grouped.get(building).set(wing, new Map());
    if (!grouped.get(building).get(wing).has(floor)) grouped.get(building).get(wing).set(floor, []);
    grouped.get(building).get(wing).get(floor).push({ ...unit, occupancy: unitOccupancy(unit, tenants) });
  });
  return Array.from(grouped, ([name, wings]) => ({
    name,
    isReserved: Array.from(wings.values()).flatMap((floors) => Array.from(floors.values()).flat()).every((unit) => unit.isPlaceholder && !unit.planGenerated),
    location: Array.from(wings.values()).flatMap((floors) => Array.from(floors.values()).flat())[0]?.address ||
      Array.from(wings.values()).flatMap((floors) => Array.from(floors.values()).flat())[0]?.location || (name === "Units to set up" ? "Tap a unit to add its details" : "Property"),
    wings: Array.from(wings, ([name, floors]) => {
      const floorList = Array.from(floors, ([floorName, rooms]) => ({
        name: floorName,
        rooms: rooms.sort((a, b) => {
          if (Boolean(a.isPlaceholder) !== Boolean(b.isPlaceholder)) return a.isPlaceholder ? 1 : -1;
          return String(a.roomNo || "").localeCompare(String(b.roomNo || ""), undefined, { numeric: true });
        }),
      })).sort((a, b) => compareFloorNames(a.name, b.name));
      return {
        name,
        floors: floorList,
        rooms: floorList.flatMap((floor) => floor.rooms),
      };
    }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
  })).sort((a, b) => {
    if (Boolean(a.isReserved) !== Boolean(b.isReserved)) return a.isReserved ? 1 : -1;
    return a.name.localeCompare(b.name, undefined, { numeric: true });
  });
}

function mergeSavedPropertyLayouts(buildings, propertyLocations, propertyType, filters = {}) {
  const result = new Map(buildings.map((building) => [building.name.trim().toLowerCase(), building]));
  const query = String(filters.query || "").trim().toLowerCase();
  (propertyLocations || []).filter((location) => location.propertyType === propertyType).forEach((location) => {
    const name = String(location.name || "").trim();
    if (!name || (filters.category && name !== filters.category)) return;
    const sourceWings = (location.wings || []).length
      ? location.wings
      : [{ name: "Main Block", floors: location.floors || [] }];
    const matchingWings = sourceWings.filter((wing) => !filters.wing || (wing.name || "Main Block") === filters.wing);
    const visibleWings = matchingWings.map((wing) => {
      const floorNames = [...new Set((wing.floors || []).map((floor) => String(floor || "").trim()).filter(Boolean))]
        .filter((floor) => !filters.floor || floor === filters.floor);
      const floors = floorNames.map((floorName) => ({ name: floorName, rooms: [] }));
      return { name: wing.name || "Main Block", floors, rooms: [] };
    }).filter((wing) => wing.floors.length || !filters.floor);
    const propertyMatchesSearch = !query || [name, ...visibleWings.flatMap((wing) => [wing.name, ...wing.floors.map((floor) => floor.name)])]
      .some((value) => String(value || "").toLowerCase().includes(query));
    if (!propertyMatchesSearch) return;

    const key = name.toLowerCase();
    const existing = result.get(key);
    if (!existing) {
      result.set(key, {
        name,
        isReserved: false,
        location: "Property",
        wings: visibleWings,
      });
      return;
    }
    visibleWings.forEach((layoutWing) => {
      let targetWing = existing.wings.find((wing) => wing.name.toLowerCase() === layoutWing.name.toLowerCase());
      if (!targetWing) {
        targetWing = { ...layoutWing, floors: [...layoutWing.floors], rooms: [] };
        existing.wings.push(targetWing);
      }
      layoutWing.floors.forEach((layoutFloor) => {
        if (!targetWing.floors.some((floor) => floor.name.toLowerCase() === layoutFloor.name.toLowerCase())) {
          targetWing.floors.push(layoutFloor);
        }
      });
      targetWing.floors.sort((a, b) => compareFloorNames(a.name, b.name));
      targetWing.rooms = targetWing.floors.flatMap((floor) => floor.rooms);
    });
    existing.wings.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  });
  return [...result.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

function TypeTabs({ value, onChange, types }) {
  return (
    <View style={styles.typeTabs}>
      {types.map((type) => (
        <Pressable key={type.value} onPress={() => onChange(type.value)}
          style={[styles.typeTab, value === type.value && styles.typeTabActive]}>
          <Text style={[styles.typeTabText, value === type.value && styles.typeTabTextActive]}>
            {type.label}
          </Text>
          {value === type.value ? <View style={styles.activeLine} /> : null}
        </Pressable>
      ))}
    </View>
  );
}

function FilterDropdown({ value, options, onSelect }) {
  const [open, setOpen] = useState(false);
  return <View style={styles.filterSelectWrap}>
    <Pressable onPress={() => setOpen((current) => !current)} style={[styles.filterSelect, open && styles.filterSelectOpen]}>
      <Text style={styles.filterSelectText} numberOfLines={1}>{value || "All"}</Text><ChevronDown size={15} color="#313B4A" />
    </Pressable>
    {open ? <View style={styles.filterSelectMenu}>{options.map((option) => <Pressable key={option.label} onPress={() => { onSelect(option.value); setOpen(false); }} style={[styles.filterSelectOption, value === option.value && styles.filterSelectOptionActive]}><Text style={[styles.filterSelectOptionText, value === option.value && styles.filterSelectOptionTextActive]}>{option.label}</Text></Pressable>)}</View> : null}
  </View>;
}

function SummaryCard({ stats, type, quota }) {
  if (type === "all") {
    const rate = stats.total ? Math.round((stats.occupied / stats.total) * 100) : 0;
    const limits = quota?.limits || {};
    const usage = quota?.usage || {};
    const remaining = quota?.remaining || {};
    const totalLimit = ["beds", "rooms", "shops"].reduce((sum, key) => sum + Number(limits[key] || 0), 0);
    const totalUsed = ["beds", "rooms", "shops"].reduce((sum, key) => sum + Number(usage[key] || 0), 0) || stats.total;
    const totalRemaining = ["beds", "rooms", "shops"].reduce((sum, key) => sum + Number(remaining[key] || 0), 0);
    return (
      <View style={styles.summary}>
        <View style={styles.summaryTop}>
          <Text style={styles.summaryTitle}>
            {totalLimit ? `${totalUsed} of ${totalLimit} units added` : `${totalUsed} units added`}
          </Text>
          <Text style={styles.summaryRate}>{rate}% <Text style={styles.summaryRateLabel}>occupancy</Text></Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${rate}%` }]} />
        </View>
        <View style={styles.summaryBottom}>
          <View style={styles.summaryMetric}>
            <View style={styles.neutralIcon}><BedDouble size={16} color="#40566D" /></View>
            <View><Text style={styles.summaryValue}>{stats.occupied}</Text><Text style={styles.summaryLabel}>occupied</Text></View>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryMetric}>
            <View style={styles.neutralIcon}><Building2 size={16} color="#40566D" /></View>
            <View><Text style={styles.summaryValue}>{stats.vacant}</Text><Text style={styles.summaryLabel}>vacant</Text></View>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryMetric}>
            <View style={styles.neutralIcon}><Plus size={16} color="#40566D" /></View>
            <View><Text style={styles.summaryValue}>{totalLimit ? totalRemaining : "-"}</Text><Text style={styles.summaryLabel}>can add</Text></View>
          </View>
        </View>
      </View>
    );
  }

  const noun = type === "bed" ? "beds" : type === "room" ? "rooms" : "shops";
  const rate = stats.total ? Math.round((stats.occupied / stats.total) * 100) : 0;
  const quotaKey = type === "bed" ? "beds" : type === "room" ? "rooms" : "shops";
  const limit = quota?.limits?.[quotaKey];
  const used = quota?.usage?.[quotaKey] ?? stats.total;
  const remaining = quota?.remaining?.[quotaKey];
  return (
    <View style={styles.summary}>
      <View style={styles.summaryTop}>
        <Text style={styles.summaryTitle}>
          {limit == null ? `${used} ${noun} added` : `${used} of ${limit} ${noun} added`}
        </Text>
        <Text style={styles.summaryRate}>{rate}% <Text style={styles.summaryRateLabel}>occupancy</Text></Text>
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${rate}%` }]} />
      </View>
      <View style={styles.summaryBottom}>
        <View style={styles.summaryMetric}>
          <View style={styles.neutralIcon}><BedDouble size={16} color="#40566D" /></View>
          <View><Text style={styles.summaryValue}>{stats.occupied}</Text><Text style={styles.summaryLabel}>occupied</Text></View>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryMetric}>
          <View style={styles.neutralIcon}><Building2 size={16} color="#40566D" /></View>
          <View><Text style={styles.summaryValue}>{stats.vacant}</Text><Text style={styles.summaryLabel}>vacant</Text></View>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryMetric}>
          <View style={styles.neutralIcon}><Plus size={16} color="#40566D" /></View>
          <View><Text style={styles.summaryValue}>{remaining ?? "-"}</Text><Text style={styles.summaryLabel}>can add</Text></View>
        </View>
      </View>
    </View>
  );
}

function MobileSummaryCards({ units, stats, type }) {
  const roomCount = units.filter((unit) => !unit.isPlaceholder).length;
  const metrics = type === "bed" ? [
    { label: "Total Rooms", value: roomCount, icon: Building2, tone: "blue", color: "#2475F2" },
    { label: "Total Beds", value: stats.total, icon: BedDouble, tone: "purple", color: "#7951E8" },
    { label: "Occupied Beds", value: stats.occupied, icon: Check, tone: "green", color: "#1FAA61" },
    { label: "Available Beds", value: stats.vacant, icon: BedDouble, tone: "amber", color: "#F18A00" },
  ] : [
    { label: type === "all" ? "Total Units" : type === "shop" ? "Total Shops" : "Total Rooms", value: type === "all" ? stats.total : roomCount, icon: Building2, tone: "blue", color: "#2475F2" },
    { label: "Occupied", value: stats.occupied, icon: Check, tone: "green", color: "#1FAA61" },
    { label: "Available", value: stats.vacant, icon: DoorOpen, tone: "amber", color: "#F18A00" },
  ];
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mobileSummaryRow}>
    {metrics.map(({ label, value, icon: Icon, tone, color }) => <View key={label} style={[styles.mobileSummaryCard, styles[`mobileSummary${tone}`]]}>
      <View style={[styles.mobileSummaryIcon, styles[`mobileSummaryIcon${tone}`]]}><Icon size={19} color={color} /></View>
      <View style={styles.mobileSummaryCopy}><Text style={styles.mobileSummaryValue}>{value}</Text><Text style={styles.mobileSummaryLabel}>{label}</Text>{tone === "green" && type === "bed" ? <Text style={styles.mobileSummaryRate}>({stats.total ? Math.round(stats.occupied / stats.total * 100) : 0}%)</Text> : null}</View>
    </View>)}
  </ScrollView>;
}

function RoomRow({ room, type, onPress, index, tenants = [], onAddBed, onHistory, onDelete, onEditBed }) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const { occupied, total, vacant } = room.occupancy;
  const rate = total ? Math.round((occupied / total) * 100) : 0;
  const rowType = type === "all" ? room.propertyType || "bed" : type;
  const label = rowType === "bed" ? "beds" : rowType === "room" ? "room" : "shop";
  const Icon = rowType === "bed" ? BedDouble : rowType === "shop" ? Store : DoorOpen;
  const roomTitle = room.isPlaceholder
    ? `Unit ${index + 1}`
    : `${rowType === "shop" ? "Shop" : "Room"} ${room.roomNo}`;
  const roomMeta = room.isPlaceholder
    ? "Details pending"
    : rowType === "room" && room.flatType
      ? `${room.flatType} · ${total} ${label}${total === 1 ? "" : "s"}`
      : `${total} ${label}${total === 1 ? "" : "s"}`;
  if (room.isPlaceholder) return <Pressable onPress={onPress} style={styles.pendingUnit}><View style={styles.pendingBadge}><Text style={styles.pendingBadgeText}>Needs setup</Text></View><Text style={styles.pendingTitle}>{rowType === "bed" ? "Bed details needed" : `${rowType === "shop" ? "Shop" : "Room"} details needed`}</Text><Text style={styles.pendingHint}>Tap to add its number and remaining details</Text></Pressable>;
  const beds = rowType === "bed" ? (room.beds || []) : [];
  return <View style={styles.unitCard}>
    <View style={styles.unitCardHeader}>
      <Pressable onPress={onPress} style={styles.unitIdentity}>
        <View style={styles.roomIcon}><Icon size={20} color="#1873F8" /></View>
        <View style={styles.roomNameWrap}><Text style={styles.roomName}>{roomTitle}</Text><Text style={styles.roomMeta}>{roomMeta}{room.roomCategory ? ` · ${room.roomCategory}` : ""}</Text></View>
      </Pressable>
      <Pressable onPress={() => setActionsOpen((value) => !value)} style={styles.actionsButton}><Text style={styles.actionsButtonText}>···  Actions</Text><ChevronDown size={14} color="#1873F8" /></Pressable>
    </View>
    {actionsOpen ? <View style={styles.actionMenu}><Pressable onPress={() => { setActionsOpen(false); onHistory?.(room); }} style={styles.actionMenuItem}><RotateCcw size={14} color={UI.primary} /><Text style={styles.actionMenuText}>{rowType === "bed" ? "Bed history" : "Unit history"}</Text></Pressable><Pressable onPress={() => { setActionsOpen(false); onPress(); }} style={styles.actionMenuItem}><Pencil size={14} color={UI.primary} /><Text style={styles.actionMenuText}>Edit {rowType === "shop" ? "shop" : "room"}</Text></Pressable><Pressable onPress={() => { setActionsOpen(false); onDelete?.(room); }} style={styles.actionMenuItem}><Trash2 size={14} color={systemColors.danger} /><Text style={[styles.actionMenuText, { color: systemColors.danger }]}>Delete {rowType === "shop" ? "shop" : "room"}</Text></Pressable></View> : null}
    {rowType === "bed" ? <View style={styles.bedList}>{beds.map((bed, idx) => {
      const isOccupied = tenants.some((tenant) => sameUnit(tenant, room) && String(tenant?.bedNo || "") === String(bed?.bedNo || ""));
      return <View key={`${bed.bedNo}-${idx}`} style={styles.bedTile}>
        <View style={styles.bedTileActions}><Text style={styles.bedTileTitle}>Bed {bed.bedNo}</Text><View style={styles.bedActionIcons}><Pressable onPress={() => onHistory?.(room, bed.bedNo)} accessibilityLabel={`History for bed ${bed.bedNo}`}><History size={13} color="#64748B" /></Pressable><Pressable onPress={() => onEditBed?.(room, bed)} accessibilityLabel={`Edit bed ${bed.bedNo}`}><Pencil size={13} color="#64748B" /></Pressable><Pressable onPress={() => onDelete?.(room, bed)} accessibilityLabel={`Delete bed ${bed.bedNo}`}><Trash2 size={13} color="#C75B5B" /></Pressable></View></View>
        <BedDouble size={19} color={isOccupied ? "#D68A00" : "#20A765"} />
        <Text style={[styles.bedStatus, isOccupied ? styles.bedOccupied : styles.bedAvailable]}>{isOccupied ? "Occupied" : "Available"}</Text>
        <Text style={styles.bedCategory}>{bed.bedCategory || "Standard"}</Text>
      </View>;
    })}</View> : <View style={styles.flatUnitMeta}><Text style={[styles.statusPill, vacant ? styles.vacantPill : styles.fullPill]}>{vacant ? "Available" : "Occupied"}</Text><Text style={styles.occupancyText}>{occupied}/{total} occupied</Text></View>}
    {rowType === "bed" ? <Pressable onPress={() => onAddBed?.(room)} style={styles.addBedButton}><Plus size={15} color="#FFF" /><Text style={styles.addBedText}>Add Bed</Text></Pressable> : null}
    <View style={styles.unitCardFooter}><Text style={styles.occupancyText}>{occupied}/{total} occupied</Text><View style={styles.roomTrack}><View style={[styles.roomFill, { width: `${rate}%` }]} /></View><Text style={[styles.statusPill, vacant ? styles.vacantPill : styles.fullPill]}>{vacant ? `${vacant} Vacant` : "Full"}</Text></View>
  </View>;
}

function BuildingCard({
  building,
  type,
  onRoomPress,
  onRename,
  onAddRoom,
  onDeleteFloor,
  tenants,
  onAddBed,
  onHistory,
  onDelete,
  onEditBed,
}) {
  const [collapsedFloors, setCollapsedFloors] = useState({});
  const buildingRooms = building.wings.flatMap((wing) => wing.rooms).filter((room) => !room.isPlaceholder).length;
  const buildingBeds = building.wings.flatMap((wing) => wing.rooms).reduce((total, room) => total + (room.beds?.length || 0), 0);
  const propertyCount = type === "bed" ? buildingBeds : buildingRooms;
  const buildingWingCount = building.wings.filter((wing) => wing.name !== "Main Block" && wing.name !== "Details pending").length;
  return (
    <View style={styles.buildingCard}>
      <View style={styles.buildingHeader}>
        <View style={styles.buildingIcon}><Building2 size={19} color="#40566D" /></View>
        <View style={styles.buildingCopy}>
          <View style={styles.buildingNameRow}>

            <Text
              style={styles.buildingName}
              numberOfLines={1}
            >
              {building.name}
            </Text>

            <Pressable
              onPress={() => onRename(building, type)}
              style={styles.editPropertyButton}
            >
              <Pencil size={12} color="#FFF" /><Text style={styles.editPropertyText}>Edit</Text>
            </Pressable>

          </View>
          <View style={styles.locationRow}><Building2 size={10} color={UI.muted} /><Text style={styles.location}>{buildingWingCount} {buildingWingCount === 1 ? "Wing" : "Wings"}</Text><Text style={styles.locationDot}>·</Text><BedDouble size={11} color={UI.muted} /><Text style={styles.location}>{propertyCount} {type === "bed" ? "beds" : "units"}</Text></View>
        </View>
      </View>

      {building.wings.map((wing) => <View key={wing.name} style={styles.wingSection}>
        {wing.name !== "Main Block" ? <Text style={styles.wingSectionTitle}>{wing.name === "Details pending" ? "Set details" : `WING ${wing.name.toUpperCase()}`}</Text> : null}
        {wing.floors.map((floor) => <View key={floor.name} style={styles.floorCard}>
          <View style={styles.floorHeader}>
            <Pressable onPress={() => setCollapsedFloors((current) => ({ ...current, [floor.name]: !current[floor.name] }))} style={styles.floorTitleWrap}><ChevronDown size={15} color="#7185A5" /><Layers3 size={16} color="#7050D8" /><View><Text style={styles.floorText}>{floor.name === "G" || floor.name === "Ground" ? "Ground Floor" : `Floor ${floor.name}`}</Text><Text style={styles.floorCount}>{floor.rooms.filter((room) => !room.isPlaceholder).length} units · {wing.name === "Main Block" ? "No wing" : `Wing ${wing.name}`}</Text></View></Pressable>
            <View style={styles.floorActions}><Pressable onPress={() => onAddRoom?.(building, wing, floor)} style={styles.addRoomButton}><Plus size={14} color="#FFF" /><Text style={styles.floorActionText}>Add Room</Text></Pressable><Pressable onPress={() => onDeleteFloor?.(building, wing, floor)} style={styles.deleteFloorButton}><Trash2 size={13} color="#FFF" /><Text style={styles.floorActionText}>Delete floor</Text></Pressable></View>
          </View>
          {!collapsedFloors[floor.name] ? <View style={styles.floorUnits}>{floor.rooms.map((room, index) => <RoomRow key={room._id} room={room} type={type} index={index} tenants={tenants} onAddBed={onAddBed} onHistory={onHistory} onDelete={onDelete} onEditBed={onEditBed} onPress={() => onRoomPress(room)} />)}</View> : null}
        </View>)}
      </View>)}
    </View>
  );
}

export default function UnitsModernScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { openUnitId } = useLocalSearchParams();
  const openedUnitRef = useRef("");
  const responsive = useResponsive();
  const { unitTypes, firstUnitType } = useSystemAccess();
  const visibleTypes = useMemo(
    () => {
      const allowed = TYPES.filter((type) => type.value !== "all" && unitTypes.some((item) => item.value === type.value));
      return allowed.length > 1 ? [TYPES[0], ...allowed] : allowed;
    },
    [unitTypes]
  );
  const [units, setUnits] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [propertyLocations, setPropertyLocations] = useState([]);
  const [quota, setQuota] = useState(null);
  const [type, setType] = useState(() => unitTypes.length > 1 ? "all" : firstUnitType);
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [wingFilter, setWingFilter] = useState("");
  const [floorFilter, setFloorFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [renameTarget, setRenameTarget] = useState(null);
  const [renamePropertyType, setRenamePropertyType] = useState(type);
  const [propertyName, setPropertyName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [unitDetailsTarget, setUnitDetailsTarget] = useState(null);
  const [addPropertyOpen, setAddPropertyOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState(null);
  const [historyData, setHistoryData] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [addRoomTarget, setAddRoomTarget] = useState(null);
  const [addBedTarget, setAddBedTarget] = useState(null);
  const [bedDraft, setBedDraft] = useState({ bedNo: "", bedCategory: "", price: "" });
  const [savingBed, setSavingBed] = useState(false);
  const [bedError, setBedError] = useState("");
  const [editBedTarget, setEditBedTarget] = useState(null);
  const [editBedDraft, setEditBedDraft] = useState({ bedCategory: "", price: "" });
  const [savingBedEdit, setSavingBedEdit] = useState(false);
  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      setError("");
      const [unitData, tenantData, quotaData, propertyData] = await Promise.all([
        getRooms(),
        getTenants(),
        getUnitUsage().catch(() => null),
        getPropertyLocations().catch(() => []),
      ]);
      setUnits(Array.isArray(unitData) ? unitData : []);
      setTenants((Array.isArray(tenantData) ? tenantData : []).filter(activeTenant));
      setQuota(quotaData);
      setPropertyLocations(Array.isArray(propertyData) ? propertyData : []);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load units.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => {
    const targetId = String(openUnitId || "");
    if (!targetId || openedUnitRef.current === targetId || !units.length) return;
    const unit = units.find((item) => String(item?._id) === targetId);
    if (!unit) return;
    openedUnitRef.current = targetId;
    openUnitDetails(unit);
  }, [openUnitId, units]);
  function openRenameProperty(building, propertyType = type) {
    setRenameTarget(building);
    setRenamePropertyType(propertyType);
    setPropertyName(building?.name || "");
  }

  function closeRenameProperty() {
    if (renaming) return;

    setRenameTarget(null);
    setPropertyName("");
  }

  function openUnitDetails(unit) {
    setUnitDetailsTarget(unit);
  }

  function addRoomAt(building, wing, floor, propertyType = type === "all" ? firstUnitType : type) {
    setAddRoomTarget({
      type: propertyType,
      category: building.name === "Units to set up" ? "" : building.name,
      wingName: wing.name === "Main Block" || wing.name === "Details pending" ? "" : wing.name,
      floorNo: floor.name === "Details pending" || floor.name === "Floor not set" ? "" : floor.name,
    });
  }

  function openAddBed(room) {
    setAddBedTarget(room);
    setBedDraft({ bedNo: "", bedCategory: "", price: "" });
    setBedError("");
  }

  async function saveNewBed() {
    const monthlyPrice = Number(bedDraft.price);
    if (!addBedTarget || !String(bedDraft.bedNo).trim()) return setBedError("Enter a bed number.");
    if (!Number.isFinite(monthlyPrice) || monthlyPrice <= 0) return setBedError("Enter a valid monthly price.");
    const pendingCount = units.filter((item) => item.propertyType === "bed" && item.isPlaceholder).length;
    if (!(quota?.remaining?.beds > 0) && !pendingCount) return setBedError("No beds are available to add. Increase your bed limit first.");
    try {
      setSavingBed(true);
      await addBed(addBedTarget._id, { bedNo: bedDraft.bedNo.trim(), bedCategory: bedDraft.bedCategory.trim() || "Standard", price: monthlyPrice, usePlaceholder: !(quota?.remaining?.beds > 0) && pendingCount > 0 });
      setAddBedTarget(null);
      await load();
    } catch (err) { setBedError(err.response?.data?.message || "Unable to add bed."); }
    finally { setSavingBed(false); }
  }

  function openBedEdit(room, bed) {
    setEditBedTarget({ room, bed });
    setEditBedDraft({ bedCategory: bed?.bedCategory || "Standard", price: bed?.price == null ? "" : String(bed.price) });
  }

  async function saveBedEdit() {
    if (!editBedTarget) return;
    const price = Number(editBedDraft.price);
    if (!Number.isFinite(price) || price < 0) return Alert.alert("Invalid price", "Enter a valid monthly price.");
    try {
      setSavingBedEdit(true);
      await updateBed(editBedTarget.room._id, editBedTarget.bed.bedNo, { bedCategory: editBedDraft.bedCategory.trim() || "Standard", price });
      setEditBedTarget(null);
      await load();
    } catch (err) { Alert.alert("Unable to update bed", err.response?.data?.message || "Please try again."); }
    finally { setSavingBedEdit(false); }
  }

  function deleteFloorAt(building, wing, floor, propertyType = type === "all" ? firstUnitType : type) {
    const matchingUnits = units.filter((item) => (item.propertyType || "bed") === propertyType &&
      String(item.category || "").toLowerCase() === String(building.name || "").toLowerCase() &&
      String(item.wingName || "").toLowerCase() === String(wing.name === "Main Block" ? "" : wing.name).toLowerCase() &&
      String(item.floorNo || "").toLowerCase() === String(floor.name || "").toLowerCase());
    if (matchingUnits.length) {
      Alert.alert("Floor has units", "Move or delete the units and planned rows on this floor before deleting it.");
      return;
    }
    const locationIndex = propertyLocations.findIndex((item) => item.propertyType === propertyType && String(item.name || "").toLowerCase() === String(building.name || "").toLowerCase());
    if (locationIndex < 0) {
      Alert.alert("Saved structure not found", "This floor is not part of a saved property structure.");
      return;
    }
    Alert.alert("Delete floor?", `Delete ${floor.name} from ${building.name}${wing.name === "Main Block" ? "" : `, Wing ${wing.name}`}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive", onPress: async () => {
          const current = propertyLocations[locationIndex];
          const nextLocation = { ...current };
          if (wing.name === "Main Block") nextLocation.floors = (current.floors || []).filter((item) => String(item).toLowerCase() !== String(floor.name).toLowerCase());
          else nextLocation.wings = (current.wings || []).map((item) => String(item.name).toLowerCase() === String(wing.name).toLowerCase() ? { ...item, floors: (item.floors || []).filter((name) => String(name).toLowerCase() !== String(floor.name).toLowerCase()) } : item);
          const nextCounts = { ...(current.floorUnitCounts || {}) };
          Object.keys(nextCounts).forEach((key) => { const [countWing, countFloor] = key.split("::"); if (String(countWing || "No Wing").toLowerCase() === String(wing.name === "Main Block" ? "No Wing" : wing.name).toLowerCase() && String(countFloor || "").toLowerCase() === String(floor.name).toLowerCase()) delete nextCounts[key]; });
          nextLocation.floorUnitCounts = nextCounts;
          const next = [...propertyLocations]; next[locationIndex] = nextLocation;
          try { const saved = await savePropertyLocations(next); setPropertyLocations(saved); await load(); }
          catch (err) { Alert.alert("Unable to delete floor", err.response?.data?.message || "Please try again."); }
        }
      },
    ]);
  }

  function closeUnitDetails() {
    setUnitDetailsTarget(null);
  }

  async function openUnitHistory(unit, bedNo = "") {
    setHistoryTarget({ unit, bedNo });
    setHistoryData(null);
    setHistoryLoading(true);
    try { setHistoryData(await getUnitHistory(unit._id, bedNo)); }
    catch (err) { Alert.alert("Unable to load history", err.response?.data?.message || "Please try again."); setHistoryTarget(null); }
    finally { setHistoryLoading(false); }
  }

  function confirmDeleteUnit(unit, bed = null) {
    const isBed = Boolean(bed);
    Alert.alert(isBed ? "Delete bed?" : "Delete unit?", isBed
      ? `Bed ${bed.bedNo} will be removed from Room ${unit.roomNo}.`
      : `${unit.propertyType === "shop" ? "Shop" : "Room"} ${unit.roomNo} will be removed.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Continue", style: "destructive", onPress: () => setPendingDelete({ unit, bed }) },
    ]);
  }

  async function deleteWithPin(pin, resetPin) {
    if (!pendingDelete || deleteLoading) return;
    try {
      setDeleteLoading(true);
      if (pendingDelete.bed) await deleteBed(pendingDelete.unit._id, pendingDelete.bed.bedNo, pin);
      else await deleteUnit(pendingDelete.unit._id, pin);
      setPendingDelete(null);
      resetPin?.();
      await load();
    } catch (err) {
      Alert.alert("Unable to delete", err.response?.data?.message || "Please verify the PIN and try again.");
    } finally { setDeleteLoading(false); }
  }

  async function savePropertyName() {
    const nextName = String(propertyName || "")
      .trim()
      .replace(/\s+/g, " ");

    const oldName = String(renameTarget?.name || "").trim();

    if (!nextName) {
      Alert.alert(
        "Property name required",
        "Please enter a property name."
      );
      return;
    }

    if (!oldName || nextName === oldName) {
      closeRenameProperty();
      return;
    }

    try {
      setRenaming(true);

      await renameProperty({
        propertyType: renamePropertyType,
        oldName,
        newName: nextName,
      });

      // Preserve selected wing after rename
      setWingByBuilding((current) => {
        const next = { ...current };

        if (
          Object.prototype.hasOwnProperty.call(next, oldName)
        ) {
          next[nextName] = next[oldName];
          delete next[oldName];
        }

        return next;
      });

      setRenameTarget(null);
      setPropertyName("");

      // Reload all units
      await load();

      Alert.alert(
        "Property updated",
        `"${oldName}" has been renamed to "${nextName}".`
      );
    } catch (err) {
      Alert.alert(
        "Unable to rename property",
        err.response?.data?.message ||
        err.message ||
        "Please try again."
      );
    } finally {
      setRenaming(false);
    }
  }
  const typeUnits = useMemo(() => units.filter((unit) => type === "all" || (unit.propertyType || "bed") === type), [units, type]);
  const filterOptions = useMemo(() => ({
    categories: [...new Set([...typeUnits.map((unit) => String(unit.category || "").trim()), ...propertyLocations.filter((item) => type === "all" || item.propertyType === type).map((item) => String(item.name || "").trim())].filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    wings: [...new Set([
      ...typeUnits.filter((unit) => !categoryFilter || unit.category === categoryFilter).map((unit) => String(unit.wingName || "Main Block").trim()),
      ...propertyLocations.filter((item) => (type === "all" || item.propertyType === type) && (!categoryFilter || item.name === categoryFilter)).flatMap((item) => (item.wings || []).map((wing) => String(wing.name || "Main Block").trim())),
    ].filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    floors: [...new Set([
      ...typeUnits.filter((unit) => (!categoryFilter || unit.category === categoryFilter) && (!wingFilter || (unit.wingName || "Main Block") === wingFilter)).map((unit) => String(unit.floorNo || "Floor not set").trim()),
      ...propertyLocations.filter((item) => (type === "all" || item.propertyType === type) && (!categoryFilter || item.name === categoryFilter)).flatMap((item) => (item.wings || []).filter((wing) => !wingFilter || (wing.name || "Main Block") === wingFilter).flatMap((wing) => wing.floors || []).concat(!item.wings?.length && !wingFilter ? item.floors || [] : [])),
    ].map((value) => String(value || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
  }), [typeUnits, categoryFilter, wingFilter, propertyLocations, type]);
  const filteredUnits = useMemo(() => {
    const term = query.trim().toLowerCase();
    return units.filter((unit) => {
      const unitType = unit.propertyType || "bed";
      if (type !== "all" && unitType !== type) return false;
      if (categoryFilter && unit.category !== categoryFilter) return false;
      if (wingFilter && (unit.wingName || "Main Block") !== wingFilter) return false;
      if (floorFilter && (unit.floorNo || "Floor not set") !== floorFilter) return false;
      if (!term) return true;
      return [unit.category, unit.wingName, unit.roomNo, unit.floorNo, unit.flatType]
        .some((value) => String(value || "").toLowerCase().includes(term)) ||
        (unit.beds || []).some((bed) => String(bed.bedNo || "").toLowerCase().includes(term));
    });
  }, [units, type, query, categoryFilter, wingFilter, floorFilter]);

  const buildings = useMemo(() => mergeSavedPropertyLayouts(
    groupUnits(filteredUnits, tenants),
    propertyLocations,
    type,
    { category: categoryFilter, wing: wingFilter, floor: floorFilter, query },
  ), [filteredUnits, tenants, propertyLocations, type, categoryFilter, wingFilter, floorFilter, query]);
  const propertySections = useMemo(() => {
    if (type !== "all") return [];
    return visibleTypes
      .filter((item) => item.value !== "all")
      .map((item) => {
        const sectionUnits = filteredUnits.filter((unit) => (unit.propertyType || "bed") === item.value);
        const sectionProperties = propertyLocations.filter((location) => location.propertyType === item.value);
        return {
          key: item.value,
          title: TYPE_LABELS[item.value] || item.label,
          buildings: mergeSavedPropertyLayouts(groupUnits(sectionUnits, tenants), sectionProperties, item.value, { category: categoryFilter, wing: wingFilter, floor: floorFilter, query }),
          unitCount: sectionUnits.length,
        };
      })
      .filter((section) => section.buildings.length);
  }, [filteredUnits, tenants, type, visibleTypes, propertyLocations, categoryFilter, wingFilter, floorFilter, query]);
  const stats = useMemo(() => filteredUnits.reduce((sum, unit) => {
    const value = unitOccupancy(unit, tenants);
    return { total: sum.total + value.total, occupied: sum.occupied + value.occupied, vacant: sum.vacant + value.vacant };
  }, { total: 0, occupied: 0, vacant: 0 }), [filteredUnits, tenants]);

  if (loading) {
    return <View style={styles.loading}><ActivityIndicator size="large" color={UI.primary} /></View>;
  }

  return (
    <View style={styles.screen}>
      <ScrollView style={styles.scrollView}
        contentContainerStyle={[styles.content, { paddingHorizontal: responsive.pagePadding, paddingBottom: responsive.isTablet ? 24 : 78 + insets.bottom }]}
        showsVerticalScrollIndicator={false} refreshing={refreshing} onRefresh={load}>
        {responsive.isTablet ? <View style={styles.header}>
          <View style={styles.headerCopy}><Text style={styles.title}>Units</Text><Text style={styles.subtitle}>Manage buildings, rooms & beds</Text></View>
          <View style={styles.headerActions}><Pressable onPress={() => setFiltersOpen((open) => !open)} style={styles.headerIconButton} accessibilityLabel="Filter units"><SlidersHorizontal size={17} color={UI.primaryDark} /></Pressable><Pressable onPress={() => setAddPropertyOpen(true)} style={styles.addUnitButton}><Plus size={16} color="#FFF" /><Text style={styles.addUnitText}>Add Property</Text></Pressable><Pressable onPress={load} style={styles.headerIconButton} accessibilityLabel="Refresh units"><RotateCcw size={17} color={UI.primaryDark} /></Pressable><Pressable onPress={() => router.push("/system/notifications")} style={styles.headerIconButton} accessibilityLabel="Notifications"><Bell size={17} color={UI.primaryDark} /></Pressable></View>
        </View> : <View style={styles.mobilePageHeading}>
          <View style={styles.mobilePageIcon}><BedDouble size={25} color="#1673F8" /></View>
          <View style={styles.headerCopy}><Text style={styles.mobilePageTitle}>{TYPE_LABELS[type] || "Units"}</Text><Text style={styles.subtitle}>{type === "bed" ? "Manage your hostel rooms and beds" : "Manage your properties and units"}</Text></View>
          <Image source={require("../../assets/images/property-buildings.png")} resizeMode="contain" style={styles.mobilePageArt} />
        </View>}

        <TypeTabs value={type} onChange={(nextType) => { setType(nextType); setCategoryFilter(""); setWingFilter(""); setFloorFilter(""); }} types={visibleTypes} />
        {responsive.isTablet ? <SummaryCard stats={stats} type={type} quota={quota} /> : <MobileSummaryCards units={filteredUnits} stats={stats} type={type} />}

        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Search size={19} color={UI.muted} />
            <TextInput value={query} onChangeText={setQuery}
              placeholder="Search property, room, bed or floor" placeholderTextColor="#98A2B3"
              style={styles.searchInput} />
          </View>
          {!responsive.isTablet ? <Pressable onPress={() => setAddPropertyOpen(true)} style={styles.mobileAddProperty}><Plus size={16} color="#FFF" /><Text style={styles.mobileAddPropertyText}>Add Property</Text></Pressable> : null}
        </View>

        {!responsive.isTablet ? <Pressable onPress={() => setFiltersOpen((open) => !open)} style={styles.mobileFilterToggle}>
          <SlidersHorizontal size={16} color="#253A63" /><View style={styles.mobileFilterCopy}><Text style={styles.mobileFilterTitle}>Room Filters</Text><Text style={styles.mobileFilterHint}>Find and manage rooms easily</Text></View>
          <Text style={styles.mobileShownCount}>{filteredUnits.length} SHOWN</Text><ChevronDown size={16} color="#4538D0" style={filtersOpen && styles.chevronUp} />
        </Pressable> : null}

        {filtersOpen ? (responsive.isTablet ? <View style={styles.filterPanel}>
          <View style={styles.filterPanelHeader}><View><Text style={styles.filterPanelTitle}>Refine units</Text><Text style={styles.filterPanelHint}>Filter by property, wing and floor</Text></View><Pressable onPress={() => { setCategoryFilter(""); setWingFilter(""); setFloorFilter(""); setQuery(""); }} style={styles.resetFilters}><RotateCcw size={13} color={UI.primaryDark} /><Text style={styles.resetFiltersText}>Reset</Text></Pressable></View>
          {[{ label: "Property", value: categoryFilter, values: filterOptions.categories, set: (value) => { setCategoryFilter(value); setWingFilter(""); setFloorFilter(""); } }, { label: "Wing", value: wingFilter, values: filterOptions.wings, set: (value) => { setWingFilter(value); setFloorFilter(""); } }, { label: "Floor", value: floorFilter, values: filterOptions.floors, set: setFloorFilter }].map((group) => (
            <View key={group.label} style={styles.filterGroup}><Text style={styles.filterGroupLabel}>{group.label}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChoices}><Pressable onPress={() => group.set("")} style={[styles.filterChoice, !group.value && styles.filterChoiceActive]}><Text style={[styles.filterChoiceText, !group.value && styles.filterChoiceTextActive]}>All</Text></Pressable>{group.values.map((value) => <Pressable key={value} onPress={() => group.set(value === group.value ? "" : value)} style={[styles.filterChoice, group.value === value && styles.filterChoiceActive]}><Text style={[styles.filterChoiceText, group.value === value && styles.filterChoiceTextActive]} numberOfLines={1}>{value}</Text></Pressable>)}</ScrollView></View>
          ))}
        </View> : <View style={styles.mobileFilterPanel}>
          <View style={styles.mobileFilterPanelTitleRow}><View style={styles.mobileRefineIcon}><SlidersHorizontal size={16} color="#5360B5" /></View><View><Text style={styles.mobileRefineTitle}>Refine Your Room List</Text><Text style={styles.mobileRefineHint}>Apply filters to view specific rooms</Text></View></View>
          {[
            { label: "Property Type", Icon: BedDouble, value: type === "all" ? "All" : TYPE_LABELS[type], options: visibleTypes.map((item) => ({ label: item.label, value: item.value })), onSelect: (value) => { setType(value); setCategoryFilter(""); setWingFilter(""); setFloorFilter(""); } },
            { label: "Category", Icon: Layers3, value: categoryFilter || "All", options: [{ label: "All", value: "" }, ...filterOptions.categories.map((value) => ({ label: value, value }))], onSelect: (value) => { setCategoryFilter(value); setWingFilter(""); setFloorFilter(""); } },
            { label: "Wing", Icon: Building2, value: wingFilter || "All", options: [{ label: "All", value: "" }, ...filterOptions.wings.map((value) => ({ label: value, value }))], onSelect: (value) => { setWingFilter(value); setFloorFilter(""); } },
            { label: "Floor", Icon: Layers3, value: floorFilter || "All", options: [{ label: "All", value: "" }, ...filterOptions.floors.map((value) => ({ label: value, value }))], onSelect: setFloorFilter },
          ].map(({ label, Icon, value, options, onSelect }) => <View key={label} style={styles.mobileFilterRow}><View style={styles.mobileFilterLabel}><View style={styles.mobileFilterRowIcon}><Icon size={14} color="#376BDA" /></View><Text style={styles.mobileFilterRowText}>{label}</Text></View><FilterDropdown value={value} options={options} onSelect={onSelect} /></View>)}
          <View style={styles.mobileFilterActions}><Pressable onPress={() => { setType(visibleTypes.some((item) => item.value === "all") ? "all" : firstUnitType); setCategoryFilter(""); setWingFilter(""); setFloorFilter(""); setQuery(""); }} style={styles.mobileResetButton}><RotateCcw size={13} color="#8590A6" /><Text style={styles.mobileResetText}>Reset Filters</Text></Pressable><Pressable onPress={() => setFiltersOpen(false)} style={styles.mobileApplyButton}><Search size={13} color="#FFF" /><Text style={styles.mobileApplyText}>Apply Filters</Text></Pressable></View>
        </View>) : null}

        {!responsive.isTablet ? <>
          <ImageBackground source={require("../../assets/images/room1.png")} resizeMode="cover" style={styles.mobilePropertiesBanner} imageStyle={styles.mobileBannerImage}>
            <View style={styles.mobileBannerCopy}><Text style={styles.mobileBannerTitle}>Properties / Buildings</Text><Text style={styles.mobileBannerSubtitle}>▦ Property → wing → floor → {type === "bed" ? "bed" : "unit"}</Text>
              {/* <Text style={styles.mobileBannerHint}>Manage all your buildings and units in one place</Text> */}
            </View>
          </ImageBackground>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mobilePropertyTabs}>
            <Pressable onPress={() => { setCategoryFilter(""); setWingFilter(""); setFloorFilter(""); }} style={[styles.mobilePropertyTab, !categoryFilter && styles.mobilePropertyTabActive]}><View style={styles.mobilePropertyTabIcon}><Layers3 size={18} color="#FFF" /></View><View><Text style={styles.mobilePropertyTabTitle}>All properties</Text><Text style={styles.mobilePropertyTabHint}>View every building</Text></View></Pressable>
            {filterOptions.categories.map((name, index) => <Pressable key={name} onPress={() => { setCategoryFilter(categoryFilter === name ? "" : name); setWingFilter(""); setFloorFilter(""); }} style={[styles.mobilePropertyTab, styles[`mobilePropertyTabTone${index % 3}`], categoryFilter === name && styles.mobilePropertyTabActive]}><View style={[styles.mobilePropertyTabIcon, styles[`mobilePropertyTabIconTone${index % 3}`]]}><Building2 size={17} color="#FFF" /></View><View><Text style={styles.mobilePropertyTabTitle} numberOfLines={1}>{name}</Text><Text style={styles.mobilePropertyTabHint}>Property building</Text></View></Pressable>)}
          </ScrollView>
        </> : null}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Properties</Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!error && (type === "all" ? !propertySections.some((section) => section.buildings.length) : !buildings.length) ? (
          <View style={styles.empty}><Building2 size={30} color={UI.muted} /><Text style={styles.emptyTitle}>No units found</Text><Text style={styles.emptyText}>Add a unit or change the selected property type.</Text></View>
        ) : null}

        <View style={styles.list}>
          {type === "all" ? (
            propertySections.map((section) => (
              <View key={section.key} style={styles.propertyTypeSection}>
                <View style={styles.propertyTypeHeader}>
                  <Text style={styles.propertyTypeTitle}>{section.title}</Text>
                  <Text style={styles.propertyTypeCount}>{section.unitCount} {section.unitCount === 1 ? "unit" : "units"}</Text>
                </View>
                {section.buildings.map((building) => (
                  <BuildingCard
                    key={`${section.key}-${building.name}`}
                    building={building}
                    type={section.key}
                    onRoomPress={(room) => {
                      if (room.isPlaceholder) {
                        openUnitDetails(room);
                        return;
                      }
                      openUnitDetails(room);
                    }}
                    onRename={openRenameProperty}
                    tenants={tenants}
                    onHistory={openUnitHistory}
                    onDelete={confirmDeleteUnit}
                    onAddRoom={(b, w, f) => addRoomAt(b, w, f, section.key)}
                    onDeleteFloor={(b, w, f) => deleteFloorAt(b, w, f, section.key)}
                    onAddBed={openAddBed}
                    onEditBed={openBedEdit}
                  />
                ))}
              </View>
            ))
          ) : (
            buildings.map((building) => (
              <BuildingCard
                key={building.name}
                building={building}
                type={type}
                onRoomPress={(room) => {
                  if (room.isPlaceholder) {
                    openUnitDetails(room);
                    return;
                  }
                  openUnitDetails(room);
                }}
                onRename={openRenameProperty}
                tenants={tenants}
                onHistory={openUnitHistory}
                onDelete={confirmDeleteUnit}
                onAddRoom={(b, w, f) => addRoomAt(b, w, f, type)}
                onDeleteFloor={(b, w, f) => deleteFloorAt(b, w, f, type)}
                onAddBed={openAddBed}
                onEditBed={openBedEdit}
              />
            ))
          )}
        </View>

        {/* Initial units are created during registration; the redundant Add Unit action is intentionally hidden. */}


        <Modal
          visible={Boolean(renameTarget)}
          transparent
          animationType="fade"
          onRequestClose={closeRenameProperty}
        >
          <View style={styles.renameOverlay}>

            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={closeRenameProperty}
            />

            <View style={styles.renameModal}>

              <View style={styles.renameHeader}>

                <View style={styles.renameHeaderIcon}>
                  <Building2
                    size={19}
                    color={UI.primaryDark}
                  />
                </View>

                <View style={styles.renameHeaderCopy}>

                  <Text style={styles.renameTitle}>
                    Rename property
                  </Text>

                  <Text style={styles.renameSubtitle}>
                    This will update the property name for
                    all units and tenants inside it.
                  </Text>

                </View>

                <Pressable
                  onPress={closeRenameProperty}
                  style={styles.renameClose}
                >
                  <X
                    size={18}
                    color={UI.primaryDark}
                  />
                </Pressable>

              </View>

              <Text style={styles.renameLabel}>
                Property name
              </Text>

              <TextInput
                value={propertyName}
                onChangeText={setPropertyName}
                autoFocus
                placeholder="Enter property name"
                placeholderTextColor="#98A2B3"
                style={styles.renameInput}
                editable={!renaming}
                returnKeyType="done"
                onSubmitEditing={savePropertyName}
              />

              <View style={styles.renameActions}>

                <Pressable
                  disabled={renaming}
                  onPress={closeRenameProperty}
                  style={styles.renameCancel}
                >
                  <Text style={styles.renameCancelText}>
                    Cancel
                  </Text>
                </Pressable>

                <Pressable
                  disabled={renaming}
                  onPress={savePropertyName}
                  style={[
                    styles.renameSave,
                    renaming && styles.disabledAction,
                  ]}
                >
                  {renaming ? (
                    <ActivityIndicator
                      size="small"
                      color="#FFF"
                    />
                  ) : (
                    <>
                      <Check size={16} color="#FFF" />

                      <Text style={styles.renameSaveText}>
                        Update name
                      </Text>
                    </>
                  )}
                </Pressable>

              </View>

            </View>

          </View>
        </Modal>
        <Modal visible={Boolean(historyTarget)} transparent animationType="fade" onRequestClose={() => setHistoryTarget(null)}>
          <View style={styles.renameOverlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => setHistoryTarget(null)} /><View style={styles.historyModal}>
            <View style={styles.historyHeader}><View style={styles.renameHeaderCopy}><Text style={styles.renameTitle}>{historyTarget?.bedNo ? `Bed ${historyTarget.bedNo} history` : "Unit history"}</Text><Text style={styles.renameSubtitle}>{historyTarget?.unit?.category} · {historyTarget?.unit?.roomNo}</Text></View><Pressable onPress={() => setHistoryTarget(null)} style={styles.renameClose}><X size={18} color={UI.primaryDark} /></Pressable></View>
            {historyLoading ? <ActivityIndicator size="large" color={UI.primary} style={{ margin: 24 }} /> : <ScrollView style={styles.historyList}>
              {!historyData?.records?.length ? <Text style={styles.emptyText}>No tenant history recorded for this unit.</Text> : historyData.records.map((record, index) => <View key={`${record.tenantId}-${index}`} style={styles.historyRecord}><Text style={styles.historyTenant}>{record.tenantName || "Tenant"}</Text><Text style={styles.historyMeta}>{record.status} · {record.startedAt ? new Date(record.startedAt).toLocaleDateString() : "Date not available"}{record.endedAt ? ` – ${new Date(record.endedAt).toLocaleDateString()}` : ""}</Text><Text style={styles.historyMeta}>{record.phoneNo || ""}{record.monthlyRent != null ? ` · Rent ₹${Number(record.monthlyRent).toLocaleString("en-IN")}` : ""}</Text></View>)}
            </ScrollView>}
          </View></View>
        </Modal>
        <Modal visible={Boolean(addRoomTarget)} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setAddRoomTarget(null)}>
          <View style={styles.embeddedModal}><UnitFormScreen embedded initialType={addRoomTarget?.type || firstUnitType} initialLocation={addRoomTarget || {}} onClose={() => setAddRoomTarget(null)} onSaved={async () => { setAddRoomTarget(null); await load(); }} /></View>
        </Modal>
        <Modal visible={Boolean(addBedTarget)} transparent animationType="slide" onRequestClose={() => !savingBed && setAddBedTarget(null)}>
          <View style={styles.formOverlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => !savingBed && setAddBedTarget(null)} /><View style={styles.actionModal}>
            <View style={styles.actionModalHeader}><View style={styles.renameHeaderCopy}><Text style={styles.renameTitle}>Add Bed</Text><Text style={styles.renameSubtitle}>{addBedTarget ? `${addBedTarget.category} · ${addBedTarget.wingName ? `Wing ${addBedTarget.wingName} · ` : ""}Floor ${addBedTarget.floorNo} · Room ${addBedTarget.roomNo}` : ""}</Text></View><Pressable onPress={() => setAddBedTarget(null)} style={styles.renameClose}><X size={18} color={UI.primaryDark} /></Pressable></View>
            <Text style={styles.renameLabel}>Bed number</Text><TextInput value={bedDraft.bedNo} onChangeText={(value) => setBedDraft((current) => ({ ...current, bedNo: value }))} placeholder="1" style={styles.renameInput} />
            <Text style={styles.renameLabel}>Bed category</Text><TextInput value={bedDraft.bedCategory} onChangeText={(value) => setBedDraft((current) => ({ ...current, bedCategory: value }))} placeholder="Standard" style={styles.renameInput} />
            <Text style={styles.renameLabel}>Monthly price</Text><TextInput value={bedDraft.price} onChangeText={(value) => setBedDraft((current) => ({ ...current, price: value.replace(/[^0-9.]/g, "") }))} keyboardType="numeric" placeholder="5000" style={styles.renameInput} />
            {!(quota?.remaining?.beds > 0) && units.some((item) => item.propertyType === "bed" && item.isPlaceholder) ? <Text style={styles.modalNote}>This bed will use one of your existing pending bed units.</Text> : null}
            {bedError ? <Text style={styles.error}>{bedError}</Text> : null}
            <View style={styles.renameActions}><Pressable onPress={() => setAddBedTarget(null)} disabled={savingBed} style={styles.renameCancel}><Text style={styles.renameCancelText}>Cancel</Text></Pressable><Pressable onPress={saveNewBed} disabled={savingBed} style={styles.renameSave}>{savingBed ? <ActivityIndicator color="#FFF" /> : <Text style={styles.renameSaveText}>Add Bed</Text>}</Pressable></View>
          </View></View>
        </Modal>
        <Modal visible={Boolean(editBedTarget)} transparent animationType="fade" onRequestClose={() => !savingBedEdit && setEditBedTarget(null)}>
          <View style={styles.formOverlay}><Pressable style={StyleSheet.absoluteFill} onPress={() => !savingBedEdit && setEditBedTarget(null)} /><View style={styles.actionModal}>
            <View style={styles.actionModalHeader}><View style={styles.renameHeaderCopy}><Text style={styles.renameTitle}>Edit Bed {editBedTarget?.bed?.bedNo}</Text><Text style={styles.renameSubtitle}>Update its category and monthly price.</Text></View><Pressable onPress={() => setEditBedTarget(null)} style={styles.renameClose}><X size={18} color={UI.primaryDark} /></Pressable></View>
            <Text style={styles.renameLabel}>Bed category</Text><TextInput value={editBedDraft.bedCategory} onChangeText={(value) => setEditBedDraft((current) => ({ ...current, bedCategory: value }))} style={styles.renameInput} />
            <Text style={styles.renameLabel}>Monthly price</Text><TextInput value={editBedDraft.price} onChangeText={(value) => setEditBedDraft((current) => ({ ...current, price: value.replace(/[^0-9.]/g, "") }))} keyboardType="numeric" style={styles.renameInput} />
            <View style={styles.renameActions}><Pressable onPress={() => setEditBedTarget(null)} disabled={savingBedEdit} style={styles.renameCancel}><Text style={styles.renameCancelText}>Cancel</Text></Pressable><Pressable onPress={saveBedEdit} disabled={savingBedEdit} style={styles.renameSave}>{savingBedEdit ? <ActivityIndicator color="#FFF" /> : <Text style={styles.renameSaveText}>Save Changes</Text>}</Pressable></View>
          </View></View>
        </Modal>
        <UnitDetailsSetupModal visible={Boolean(unitDetailsTarget)} unit={unitDetailsTarget} bed={unitDetailsTarget?.beds?.[0]} savedUnits={units} onClose={closeUnitDetails} onSaved={async () => { setUnitDetailsTarget(null); await load(); }} />
        <SecurityPinModal visible={Boolean(pendingDelete)} title={pendingDelete?.bed ? "Delete bed" : "Delete unit"} message="Enter your security PIN to confirm deletion." loading={deleteLoading} onClose={() => setPendingDelete(null)} onConfirm={deleteWithPin} />
      </ScrollView>
      <PropertySetupWizard visible={addPropertyOpen} existing={propertyLocations} units={units} initialType={type === "all" ? firstUnitType : type} onClose={() => setAddPropertyOpen(false)} onSaved={async (saved, savedType) => { setPropertyLocations(saved); if (savedType) setType(savedType); setCategoryFilter(""); setWingFilter(""); setFloorFilter(""); await load(); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UI.screen },
  scrollView: { flex: 1 },
  content: { paddingTop: 4, paddingBottom: 18 },
  categoryAction: { paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: UI.primary, borderRadius: 7, backgroundColor: UI.blueSoft },
  categoryActionText: { color: UI.primaryDark, fontSize: 11, fontWeight: "800" },
  requiredMark: { color: systemColors.danger, fontWeight: "900" },
  optionalText: { color: UI.muted, fontSize: 11, fontWeight: "600" },
  fieldError: { marginTop: 4, color: systemColors.danger, fontSize: 11, fontWeight: "700" },
  addMeterButton: { minHeight: 42, marginTop: 12, paddingHorizontal: 12, justifyContent: "center", borderWidth: 1, borderColor: UI.primary, borderRadius: 8, backgroundColor: UI.primarySoft },
  addMeterText: { color: UI.primaryDark, fontSize: 12, fontWeight: "900" },
  skipMeterButton: { alignSelf: "flex-start", marginTop: 7, paddingVertical: 5 },
  skipMeterText: { color: UI.primaryDark, fontSize: 11, fontWeight: "800" },
  categoryDropdownButton: { minHeight: 48, marginBottom: 7, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: UI.border, borderRadius: 7, backgroundColor: UI.card },
  categoryDropdownText: { color: UI.text, fontSize: 15, fontWeight: "800" },
  categoryDropdownChevron: { color: UI.primaryDark, fontSize: 12, fontWeight: "900" },
  categoryMenu: { marginTop: -4, marginBottom: 7, overflow: "hidden", borderWidth: 1, borderColor: UI.border, borderRadius: 7, backgroundColor: UI.card },
  categoryMenuItem: { minHeight: 40, paddingHorizontal: 14, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: UI.border },
  categoryMenuItemSelected: { backgroundColor: UI.blueSoft },
  categoryMenuText: { color: UI.text, fontSize: 14, fontWeight: "700" },
  categoryMenuTextSelected: { color: UI.primaryDark, fontWeight: "900" },
  customCategoryRow: { marginTop: 8, flexDirection: "row", gap: 8, alignItems: "center" },
  customCategoryInput: { flex: 1, marginBottom: 0 },
  customCategorySave: { minHeight: 46, paddingHorizontal: 13, justifyContent: "center", borderRadius: 7, backgroundColor: UI.primaryDark },
  customCategorySaveText: { color: "#FFF", fontSize: 12, fontWeight: "900" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: UI.screen },
  header: { minHeight: 58, flexDirection: "row", alignItems: "center", marginBottom: 8 },
  headerCopy: { flex: 1 },
  title: { color: UI.text, fontSize: 26, fontWeight: "900" },
  subtitle: { marginTop: 2, color: UI.muted, fontSize: 12, fontWeight: "600" },
  addUnitButton: { minHeight: 40, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10, backgroundColor: UI.primary },
  addUnitText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  circleButton: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  addCircle: { width: 36, height: 36, marginLeft: 7, borderRadius: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: UI.primary, backgroundColor: UI.card },
  typeTabs: { height: 34, padding: 2, flexDirection: "row", borderRadius: 8, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  typeTab: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: 7 },
  typeTabActive: { borderWidth: 1, borderColor: UI.primaryDark, backgroundColor: UI.card },
  typeTabText: { color: UI.muted, fontSize: 12, fontWeight: "700" },
  typeTabTextActive: { color: UI.text, fontWeight: "900" },
  activeLine: { position: "absolute", bottom: -3, width: 42, height: 2, borderRadius: 1, backgroundColor: UI.primary },
  summary: { marginTop: 9, padding: 11, borderRadius: 9, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  summaryTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  summaryTitle: { flex: 1, color: UI.text, fontSize: 16, fontWeight: "900" },
  summaryRate: { color: UI.primary, fontSize: 16, fontWeight: "900" },
  summaryRateLabel: { color: UI.muted, fontSize: 11, fontWeight: "600" },
  progressTrack: { height: 6, marginTop: 8, overflow: "hidden", borderRadius: 3, backgroundColor: UI.track },
  progressFill: { height: "100%", borderRadius: 5, backgroundColor: UI.primary },
  summaryBottom: { marginTop: 9, paddingTop: 9, flexDirection: "row", borderTopWidth: 1, borderTopColor: UI.border },
  summaryMetric: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  neutralIcon: { width: 30, height: 30, flexShrink: 0, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: UI.primarySoft },
  summaryValue: { color: UI.text, fontSize: 16, fontWeight: "900" },
  summaryLabel: { color: UI.muted, fontSize: 10, fontWeight: "600" },
  summaryDivider: { width: 1, height: 32, backgroundColor: UI.border },
  searchRow: { marginTop: 7, flexDirection: "row", gap: 7 },
  searchBox: { flex: 1, height: 43, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", borderRadius: 11, borderWidth: 1, borderColor: "#DCE3F2", backgroundColor: UI.card },
  searchInput: { flex: 1, height: "100%", marginLeft: 7, color: UI.text, fontSize: 12 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 7 },
  headerIconButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: UI.border, borderRadius: 10, backgroundColor: "#FFFFFF" },
  headerIconButtonActive: { borderColor: UI.primary, backgroundColor: UI.primary },
  mobilePageHeading: { minHeight: 83, marginTop: 4, marginBottom: 4, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  mobilePageIcon: { width: 54, height: 54, alignItems: "center", justifyContent: "center", borderRadius: 27, backgroundColor: "#DDEAFF" },
  mobilePageTitle: { color: "#10224A", fontSize: 22, fontWeight: "900" },
  mobilePageArt: { width: 92, height: 68 },
  mobileSummaryRow: { paddingVertical: 5, paddingRight: 8, gap: 7 },
  mobileSummaryCard: { width: 140, minHeight: 70, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 13 },
  mobileSummaryblue: { borderColor: "#CFE0FF", backgroundColor: "#EFF5FF" },
  mobileSummarypurple: { borderColor: "#E7D6FF", backgroundColor: "#F7F1FF" },
  mobileSummarygreen: { borderColor: "#C8F0D9", backgroundColor: "#ECFFF3" },
  mobileSummaryamber: { borderColor: "#FFE0AE", backgroundColor: "#FFF7E9" },
  mobileSummaryIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  mobileSummaryIconblue: { backgroundColor: "#DFEBFF" },
  mobileSummaryIconpurple: { backgroundColor: "#EEE3FF" },
  mobileSummaryIcongreen: { backgroundColor: "#D2F5E0" },
  mobileSummaryIconamber: { backgroundColor: "#FFEDCC" },
  mobileSummaryCopy: { flex: 1, minWidth: 0 },
  mobileSummaryValue: { color: "#14264A", fontSize: 21, lineHeight: 23, fontWeight: "900" },
  mobileSummaryLabel: { color: "#26395C", fontSize: 10, fontWeight: "700" },
  mobileSummaryRate: { color: "#5144D4", fontSize: 9, fontWeight: "800" },
  mobileAddProperty: { minHeight: 43, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 10, backgroundColor: "#176FF3" },
  mobileAddPropertyText: { color: "#FFF", fontSize: 10, fontWeight: "900" },
  mobileFilterToggle: { minHeight: 55, marginTop: 8, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#E0E6F3", borderRadius: 13, backgroundColor: "#FFF" },
  mobileFilterCopy: { flex: 1 },
  mobileFilterTitle: { color: "#192B50", fontSize: 13, fontWeight: "900" },
  mobileFilterHint: { marginTop: 1, color: "#6D7C99", fontSize: 9 },
  mobileShownCount: { maxWidth: 58, color: "#4E40D3", fontSize: 10, fontWeight: "900", textAlign: "right" },
  chevronUp: { transform: [{ rotate: "180deg" }] },
  mobilePropertiesBanner: { width: "100%", height: 91, marginTop: 9, overflow: "hidden", justifyContent: "center", borderWidth: 1, borderColor: "#D6E4FF", borderRadius: 14, backgroundColor: "#EAF2FF" },
  mobileBannerImage: { borderRadius: 14, opacity: 0.85 },
  mobileBannerCopy: {
    position: "absolute", top: 10, right: 10, bottom: 10, left: "29%",
    padding: 12, justifyContent: "center", borderRadius: 8,
    backgroundColor: "rgba(139, 165, 250, 0.48)",
  },
  mobileBannerTitle: { color: "#14264B", fontSize: 12, fontWeight: "900" },
  mobileBannerSubtitle: { marginTop: 3, color: "#24508B", fontSize: 9, fontWeight: "700" },
  mobileBannerHint: { marginTop: 4, color: "#66799A", fontSize: 8 },
  mobilePropertyTabs: { paddingVertical: 8, gap: 8 },
  mobilePropertyTab: { width: 164, minHeight: 60, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#E1D5FF", borderRadius: 13, backgroundColor: "#F6F0FF" },
  mobilePropertyTabActive: { borderWidth: 2, borderColor: "#3478FF", backgroundColor: "#EFF5FF" },
  mobilePropertyTabTone0: { borderColor: "#E2D7FF", backgroundColor: "#F7F2FF" },
  mobilePropertyTabTone1: { borderColor: "#C9F1D8", backgroundColor: "#EDFFF4" },
  mobilePropertyTabTone2: { borderColor: "#FFDDB4", backgroundColor: "#FFF8EE" },
  mobilePropertyTabIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#367EFF" },
  mobilePropertyTabIconTone0: { backgroundColor: "#7954EC" },
  mobilePropertyTabIconTone1: { backgroundColor: "#1BA96A" },
  mobilePropertyTabIconTone2: { backgroundColor: "#E67B32" },
  mobilePropertyTabTitle: { maxWidth: 102, color: "#183052", fontSize: 11, fontWeight: "900" },
  mobilePropertyTabHint: { marginTop: 2, color: "#71809C", fontSize: 9, fontWeight: "700" },
  filterPanel: { marginTop: 8, padding: 11, borderRadius: 10, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  mobileFilterPanel: { marginTop: 8, padding: 14, borderWidth: 1, borderColor: "#E7E8FF", borderRadius: 22, backgroundColor: "#FFF", elevation: 2 },
  mobileFilterPanelTitleRow: { minHeight: 36, marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 9 },
  mobileRefineIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#EBE9FF" },
  mobileRefineTitle: { color: "#14264C", fontSize: 14, fontWeight: "900" },
  mobileRefineHint: { marginTop: 1, color: "#6E7B94", fontSize: 10 },
  mobileFilterRow: { minHeight: 45, marginTop: 5, flexDirection: "row", alignItems: "center", gap: 9 },
  mobileFilterLabel: { width: "34%", flexDirection: "row", alignItems: "center", gap: 7 },
  mobileFilterRowIcon: { width: 27, height: 27, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "#F0F3FF" },
  mobileFilterRowText: { flex: 1, color: "#273A5B", fontSize: 10, fontWeight: "700" },
  filterSelectWrap: { flex: 1, zIndex: 2 },
  filterSelect: { minHeight: 40, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: "#D5DDF0", borderRadius: 10, backgroundColor: "#FFF" },
  filterSelectOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderColor: "#7A6CF2" },
  filterSelectText: { flex: 1, color: "#25324A", fontSize: 11 },
  filterSelectMenu: { maxHeight: 150, borderWidth: 1, borderTopWidth: 0, borderColor: "#D5DDF0", borderBottomLeftRadius: 9, borderBottomRightRadius: 9, backgroundColor: "#FFF" },
  filterSelectOption: { minHeight: 34, paddingHorizontal: 10, justifyContent: "center", borderTopWidth: 1, borderTopColor: "#F0F2F8" },
  filterSelectOptionActive: { backgroundColor: "#EFEDFF" },
  filterSelectOptionText: { color: "#25324A", fontSize: 11 },
  filterSelectOptionTextActive: { color: "#5844E7", fontWeight: "900" },
  mobileFilterActions: { marginTop: 12, flexDirection: "row", gap: 8 },
  mobileResetButton: { flex: 1, minHeight: 39, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderWidth: 1, borderColor: "#DDE2EE", borderRadius: 10, backgroundColor: "#F8F9FC" },
  mobileResetText: { color: "#7B879B", fontSize: 10, fontWeight: "800" },
  mobileApplyButton: { flex: 1, minHeight: 39, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 10, backgroundColor: "#5140EA", elevation: 3 },
  mobileApplyText: { color: "#FFF", fontSize: 10, fontWeight: "900" },
  filterPanelHeader: { marginBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  filterPanelTitle: { color: UI.text, fontSize: 13, fontWeight: "900" },
  filterPanelHint: { marginTop: 2, color: UI.muted, fontSize: 10 },
  resetFilters: { minHeight: 30, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 7, backgroundColor: UI.primarySoft },
  resetFiltersText: { color: UI.primaryDark, fontSize: 10, fontWeight: "900" },
  filterGroup: { marginTop: 7 },
  filterGroupLabel: { marginBottom: 5, color: UI.muted, fontSize: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: 0.4 },
  filterChoices: { gap: 6, paddingRight: 8 },
  filterChoice: { minHeight: 29, maxWidth: 160, paddingHorizontal: 10, alignItems: "center", justifyContent: "center", borderRadius: 15, borderWidth: 1, borderColor: UI.border, backgroundColor: "#FFFFFF" },
  filterChoiceActive: { borderColor: UI.primary, backgroundColor: UI.primarySoft },
  filterChoiceText: { color: UI.muted, fontSize: 10, fontWeight: "700" },
  filterChoiceTextActive: { color: UI.primaryDark, fontWeight: "900" },
  sectionHeader: { marginTop: 13, marginBottom: 7, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { color: UI.text, fontSize: 18, fontWeight: "900" },
  sortButton: { height: 32, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 8, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  sortText: { color: UI.text, fontSize: 11, fontWeight: "700" },
  list: { gap: 8 },
  propertyTypeSection: { gap: 9 },
  propertyTypeHeader: { minHeight: 38, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 8, backgroundColor: UI.primarySoft },
  propertyTypeTitle: { color: UI.primaryDark, fontSize: 13, fontWeight: "900", textTransform: "uppercase" },
  propertyTypeCount: { color: UI.muted, fontSize: 11, fontWeight: "900" },
  buildingCard: { overflow: "hidden", borderRadius: 9, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  buildingHeader: { minHeight: 58, paddingHorizontal: 10, paddingVertical: 10, flexDirection: "row", alignItems: "center" },
  buildingIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: UI.primarySoft },
  buildingCopy: { flex: 1, minWidth: 0, marginLeft: 9 },
  buildingNameRow: {
    flexDirection: "row",
    flexWrap: "nowrap",
    alignItems: "center",
    alignContent: "flex-end",
    justifyContent: "space-between",
  },

  buildingName: {
    flexShrink: 1,
    color: UI.text,
    fontSize: 16,
    fontWeight: "900",
  },

  editPropertyButton: { minHeight: 31, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 8, backgroundColor: "#62C68B" },
  editPropertyText: { color: "#FFF", fontSize: 10, fontWeight: "900" },
  locationRow: { marginTop: 2, flexDirection: "row", alignItems: "center", gap: 3 },
  location: { flex: 1, color: UI.muted, fontSize: 10, fontWeight: "600" },
  locationDot: { marginHorizontal: 1, color: "#8B9AB2", fontSize: 10 },
  activeStatus: { marginRight: 4, flexDirection: "row", alignItems: "center", gap: 4 },
  activeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: UI.primary },
  activeText: { color: UI.primary, fontSize: 10, fontWeight: "700" },
  wingTabs: { paddingHorizontal: 10, paddingBottom: 7, gap: 6 },
  wingTab: { minWidth: 82, height: 30, paddingHorizontal: 11, alignItems: "center", justifyContent: "center", borderRadius: 7, backgroundColor: "#F0F3F5" },
  wingTabActive: { borderWidth: 1, borderColor: UI.primary, backgroundColor: UI.primarySoft },
  wingText: { color: UI.muted, fontSize: 11, fontWeight: "700" },
  wingTextActive: { color: UI.primaryDark, fontWeight: "900" },
  rooms: { marginHorizontal: 10, borderTopWidth: 1, borderTopColor: UI.border },
  floorSection: { borderTopWidth: 1, borderTopColor: UI.border },
  floorHeader: { minHeight: 30, paddingTop: 9, paddingBottom: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  floorText: { color: UI.primaryDark, fontSize: 12, fontWeight: "900" },
  floorCount: { color: UI.muted, fontSize: 10, fontWeight: "800" },
  roomRow: { minHeight: 56, flexDirection: "row", alignItems: "center" },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: UI.border },
  roomIcon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: UI.primarySoft },
  roomNameWrap: { width: 98, marginLeft: 7 },
  roomTypeLabel: { marginBottom: 1, color: UI.primaryDark, fontSize: 9, fontWeight: "900", textTransform: "uppercase" },
  roomName: { color: UI.text, fontSize: 13, fontWeight: "900" },
  roomMeta: { marginTop: 2, color: UI.muted, fontSize: 10, fontWeight: "700" },
  occupancyWrap: { flex: 1, minWidth: 68, marginRight: 6 },
  occupancyText: { color: UI.muted, fontSize: 10, fontWeight: "700" },
  roomTrack: { height: 5, marginTop: 4, overflow: "hidden", borderRadius: 3, backgroundColor: UI.track },
  roomFill: { height: "100%", borderRadius: 3, backgroundColor: UI.primary },
  statusPill: { minWidth: 55, paddingHorizontal: 6, paddingVertical: 5, alignItems: "center", borderRadius: 8, marginRight: 3 },
  fullPill: { backgroundColor: UI.primarySoft },
  vacantPill: { backgroundColor: UI.amberSoft },
  statusText: { fontSize: 9, fontWeight: "900" },
  fullText: { color: UI.primaryDark },
  vacantText: { color: UI.amber },
  floatingButton: { alignSelf: "flex-end", marginTop: 12, minHeight: 44, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 7, borderRadius: 9, backgroundColor: UI.primary },
  floatingText: { color: "#FFF", fontSize: 13, fontWeight: "900" },
  disabledAction: { opacity: 0.45 },
  empty: { minHeight: 120, alignItems: "center", justifyContent: "center", borderRadius: 9, borderWidth: 1, borderColor: UI.border, backgroundColor: UI.card },
  emptyTitle: { marginTop: 10, color: UI.text, fontSize: 15, fontWeight: "900" },
  emptyText: { marginTop: 4, color: UI.muted, fontSize: 11 },
  error: { marginBottom: 10, padding: 12, borderRadius: 12, color: systemColors.danger, backgroundColor: systemColors.dangerSoft },
  pressed: { opacity: 0.82 },
  wingSection: { paddingHorizontal: 9, paddingBottom: 8 },
  wingSectionTitle: { minHeight: 42, marginTop: 8, marginBottom: 7, paddingHorizontal: 10, justifyContent: "center", textAlignVertical: "center", borderWidth: 1, borderColor: "#DCE5F5", borderRadius: 11, color: UI.primaryDark, backgroundColor: "#FFF", fontSize: 12, fontWeight: "900" },
  floorCard: { marginTop: 7, padding: 8, borderWidth: 1, borderColor: "#DCE5F5", borderRadius: 12, backgroundColor: "#FBFCFF" },
  floorHeader: { minHeight: 52, padding: 7, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, borderRadius: 9, backgroundColor: "#F4F7FF" },
  floorTitleWrap: { flexDirection: "row", alignItems: "center", gap: 8 },
  floorActions: { width: "100%", flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  addRoomButton: { minHeight: 37, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 9, backgroundColor: "#3983F5" },
  deleteFloorButton: { minHeight: 37, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 9, backgroundColor: "#E84F4F" },
  floorActionText: { color: "#FFF", fontSize: 11, fontWeight: "900" },
  floorUnits: { paddingTop: 7, gap: 8 },
  unitCard: { overflow: "visible", padding: 9, borderWidth: 1, borderColor: "#D7E3FF", borderRadius: 15, backgroundColor: "#FFF" },
  unitCardHeader: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 6 },
  unitIdentity: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  roomNameWrap: { flex: 1, minWidth: 0 },
  actionsButton: { minHeight: 34, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, borderWidth: 1, borderColor: "#C8D8F7", borderRadius: 8, backgroundColor: "#FFF" },
  actionsButtonText: { color: "#1873F8", fontSize: 10, fontWeight: "900" },
  actionMenu: { marginVertical: 6, padding: 4, borderWidth: 1, borderColor: UI.border, borderRadius: 9, backgroundColor: "#FFF", elevation: 5 },
  actionMenuItem: { minHeight: 38, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 8 },
  actionMenuText: { color: UI.text, fontSize: 11, fontWeight: "800" },
  bedList: { marginTop: 7, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 7 },
  bedTile: { width: "48%", minHeight: 120, padding: 8, alignItems: "center", justifyContent: "center", gap: 5, borderWidth: 1, borderColor: "#D7E3FF", borderRadius: 12, backgroundColor: "#F7FAFF" },
  bedTileActions: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bedTileTitle: { color: UI.primaryDark, fontSize: 11, fontWeight: "900" },
  bedActionIcons: { flexDirection: "row", alignItems: "center", gap: 12 },
  bedStatus: { width: "100%", paddingVertical: 6, borderRadius: 15, textAlign: "center", fontSize: 10, fontWeight: "900" },
  bedAvailable: { color: "#187544", backgroundColor: "#D7F6E3" },
  bedOccupied: { color: "#8B5C00", backgroundColor: "#FFF0C2" },
  bedCategory: { color: UI.muted, fontSize: 9, fontWeight: "700" },
  addBedButton: { minHeight: 39, marginTop: 8, alignSelf: "flex-start", paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 9, backgroundColor: "#3983F5" },
  addBedText: { color: "#FFF", fontSize: 11, fontWeight: "900" },
  unitCardFooter: { minHeight: 34, marginTop: 7, paddingTop: 7, flexDirection: "row", alignItems: "center", gap: 7, borderTopWidth: 1, borderColor: "#E8EDF4" },
  pendingUnit: { minHeight: 105, padding: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#FFD78A", borderRadius: 12, backgroundColor: "#FFFAF0" },
  pendingBadge: { paddingHorizontal: 11, paddingVertical: 5, borderWidth: 1, borderColor: "#CFA4FF", borderRadius: 15, backgroundColor: "#F4EBFF" },
  pendingBadgeText: { color: "#7142B8", fontSize: 10, fontWeight: "900" },
  pendingTitle: { marginTop: 6, color: UI.text, fontSize: 12, fontWeight: "900" },
  pendingHint: { marginTop: 7, color: UI.muted, fontSize: 9, textAlign: "center" },
  flatUnitMeta: { minHeight: 36, marginTop: 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  historyModal: { width: "100%", maxHeight: "82%", padding: 15, borderRadius: 14, backgroundColor: "#FFF" },
  historyHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  historyList: { marginTop: 10 },
  historyRecord: { marginTop: 8, padding: 11, borderWidth: 1, borderColor: UI.border, borderRadius: 9, backgroundColor: "#FBFCFF" },
  historyTenant: { color: UI.text, fontSize: 13, fontWeight: "900" },
  historyMeta: { marginTop: 4, color: UI.muted, fontSize: 10 },
  embeddedModal: { flex: 1, backgroundColor: UI.screen },
  formOverlay: { flex: 1, justifyContent: "center", padding: 18, backgroundColor: "rgba(17,27,42,.5)" },
  actionModal: { width: "100%", maxWidth: 480, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: UI.border, backgroundColor: "#FFF" },
  actionModalHeader: { marginBottom: 4, flexDirection: "row", alignItems: "flex-start", gap: 8 },
  modalNote: { marginTop: 10, padding: 10, borderRadius: 8, color: UI.primaryDark, backgroundColor: UI.primarySoft, fontSize: 11, fontWeight: "700" },
  renameOverlay: {
    flex: 1,
    padding: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(17, 27, 42, 0.52)",
  },

  renameModal: {
    width: "100%",
    maxWidth: 480,
    padding: 15,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: UI.border,
    backgroundColor: UI.card,
  },

  renameHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },

  renameHeaderIcon: {
    width: 38,
    height: 38,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: UI.primarySoft,
  },

  renameHeaderCopy: {
    flex: 1,
    minWidth: 0,
  },

  renameTitle: {
    color: UI.text,
    fontSize: 18,
    fontWeight: "900",
  },

  renameSubtitle: {
    marginTop: 3,
    color: UI.muted,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "600",
  },

  renameClose: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: UI.border,
    backgroundColor: UI.card,
  },

  renameLabel: {
    marginTop: 16,
    marginBottom: 6,
    color: UI.muted,
    fontSize: 11,
    fontWeight: "800",
  },

  renameInput: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: UI.border,
    backgroundColor: UI.card,
    color: UI.text,
    fontSize: 14,
    fontWeight: "700",
  },

  renameActions: {
    marginTop: 14,
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },

  renameCancel: {
    minWidth: 86,
    height: 40,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: UI.border,
    backgroundColor: UI.card,
  },

  renameCancelText: {
    color: UI.muted,
    fontSize: 12,
    fontWeight: "800",
  },

  renameSave: {
    minWidth: 128,
    height: 40,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 8,
    backgroundColor: UI.primaryDark,
  },

  renameSaveText: {
    color: "#FFF",
    fontSize: 12,
    fontWeight: "900",
  },

  unitDetailsScroll: {
    maxHeight: 420,
    marginTop: 4,
  },

  unitDetailsError: {
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    color: systemColors.danger,
    backgroundColor: systemColors.dangerSoft,
    fontSize: 12,
    fontWeight: "700",
  },

  optionHelper: {
    marginTop: 7,
    color: UI.muted,
    fontSize: 11,
    fontWeight: "700",
  },

  optionWrap: {
    marginTop: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },

  savedDropdownWrap: { marginTop: 8 },
  savedDropdownButton: { minHeight: 40, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: UI.border, borderRadius: 8, backgroundColor: UI.card },
  savedDropdownText: { flex: 1, color: UI.text, fontSize: 12, fontWeight: "700" },
  savedDropdownArrow: { marginLeft: 10, color: UI.primaryDark, fontSize: 11, fontWeight: "900" },
  savedDropdownMenu: { overflow: "hidden", borderWidth: 1, borderColor: UI.border, borderRadius: 8, backgroundColor: UI.card },
  savedDropdownItem: { minHeight: 39, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: UI.border },
  savedDropdownItemActive: { backgroundColor: UI.primarySoft },
  savedDropdownItemText: { color: UI.text, fontSize: 12, fontWeight: "700" },
  savedDropdownItemTextActive: { color: UI.primaryDark, fontWeight: "900" },

  optionChip: {
    minHeight: 30,
    maxWidth: 170,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: UI.border,
    backgroundColor: UI.card,
  },

  optionChipActive: {
    borderColor: UI.primary,
    backgroundColor: UI.primarySoft,
  },

  optionText: {
    flexShrink: 1,
    color: UI.muted,
    fontSize: 11,
    fontWeight: "800",
  },

  optionTextActive: {
    color: UI.primaryDark,
    fontWeight: "900",
  },


  ////////////////////
  // background-color: rgb(139 165 250 / 48%);
  //     padding: 17px;
  //     margin: 10px;
  ////////////////////
});
