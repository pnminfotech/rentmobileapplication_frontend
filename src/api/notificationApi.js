import { api } from "./client";

export async function getNotifications(params = {}) {
  const { data } = await api.get("/notifications", { params });
  return data;
}

export async function getUnreadNotificationCount() {
  const { data } = await api.get("/notifications/unread-count");
  return data;
}

export async function getAdminActionNotificationCount() {
  const results = await Promise.allSettled([
    api.get("/payments/notifications", { params: { status: "pending", limit: 50 } }),
    api.get("/admin/notifications/leave", { params: { status: "pending", limit: 50 } }),
    api.get("/admin/notifications/attendance"),
    api.get("/admin/notifications/grievances"),
  ]);
  const count = results.reduce((total, result) => total + (result.status === "fulfilled" && Array.isArray(result.value.data) ? result.value.data.length : 0), 0);
  return { count };
}

export async function markNotificationRead(notificationId) {
  const { data } = await api.patch(`/notifications/${notificationId}/read`);
  return data;
}

export async function markAllNotificationsRead() {
  const { data } = await api.patch("/notifications/read-all");
  return data;
}

export async function resolveNotification(notificationId) {
  const { data } = await api.patch(`/notifications/${notificationId}/resolve`);
  return data;
}
