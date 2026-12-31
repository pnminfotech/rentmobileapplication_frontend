import { api } from "./client";

export async function getRooms() {
  const { data } = await api.get("/rooms");
  return data;
}

export async function getPropertyLocations() {
  const { data } = await api.get("/rooms/property-locations");
  return Array.isArray(data) ? data : [];
}

export async function savePropertyLocations(propertyLocations, floorRenames = []) {
  const { data } = await api.put("/rooms/property-locations", { propertyLocations, floorRenames });
  return Array.isArray(data?.propertyLocations) ? data.propertyLocations : propertyLocations;
}

export async function getBedCategories() {
  const { data } = await api.get("/rooms/bed-categories");
  return Array.isArray(data?.categories) ? data.categories : [];
}

export async function getRoomCategories() {
  const { data } = await api.get("/rooms/room-categories");
  return Array.isArray(data?.categories) ? data.categories : [];
}

export async function updateBedCategories(categories, renameFrom = "", renameTo = "") {
  const { data } = await api.put("/rooms/bed-categories", { categories, renameFrom, renameTo });
  return Array.isArray(data?.categories) ? data.categories : [];
}

export async function createRoom(payload) {
  const { data } = await api.post("/rooms", payload);
  return data;
}

export async function addBed(roomId, payload) {
  const { data } = await api.post(`/rooms/${roomId}/bed`, payload);
  return data;
}

export async function updateBed(roomId, bedNo, payload) {
  const { data } = await api.put(
    `/rooms/${roomId}/bed/${encodeURIComponent(bedNo)}`,
    payload
  );
  return data;
}

export async function deleteBed(roomId, bedNo, securityPin) {
  const { data } = await api.delete(`/rooms/${roomId}/bed/${encodeURIComponent(bedNo)}`, { data: { securityPin } });
  return data;
}

export async function addBeds(roomId, payload) {
  const { data } = await api.post(`/rooms/${roomId}/beds`, payload);
  return data;
}

export async function getUnitUsage() {
  const { data } = await api.get("/rooms/usage");
  return data;
}

export async function getUnit(roomId) {
  const { data } = await api.get(`/rooms/${roomId}`);
  return data;
}

export async function getUnitHistory(roomId, bedNo = "") {
  const params = bedNo ? { bedNo } : undefined;
  const { data } = await api.get(`/rooms/${roomId}/history`, { params });
  return data;
}

export async function updateUnit(roomId, payload) {
  const { data } = await api.put(`/rooms/${roomId}`, payload);
  return data;
}

export async function deleteUnit(roomId, securityPin) {
  const { data } = await api.delete(`/rooms/${roomId}`, { data: { securityPin } });
  return data;
}


export async function renameProperty({
  propertyType,
  oldName,
  newName,
}) {
  const { data } = await api.put("/rooms/properties/rename", {
    propertyType,
    oldName,
    newName,
  });

  return data;
}
