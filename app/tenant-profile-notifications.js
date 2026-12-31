import { useLocalSearchParams } from "expo-router";

import NotificationListScreen from "../src/components/NotificationListScreen";

export default function TenantProfileNotificationsScreen() {
  const params = useLocalSearchParams();
  const returnTo = Array.isArray(params.returnTo) ? params.returnTo[0] : params.returnTo;

  return (
    <NotificationListScreen
      backTo={returnTo || "/system/tenants"}
      title="Notifications"
      subtitle="Subscription, payment and system reminders"
      variant="system"
    />
  );
}
