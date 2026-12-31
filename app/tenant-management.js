import { Redirect, useLocalSearchParams } from "expo-router";

// Keep legacy tenant links inside the system tab navigator so tenant-page
// buttons resolve to their proper screens instead of reopening the dashboard.
export default function TenantManagementRedirect() {
  const params = useLocalSearchParams();
  return (
    <Redirect
      href={{
        pathname: "/system/tenants",
        params: {
          type: Array.isArray(params.type) ? params.type[0] : params.type,
          tab: Array.isArray(params.tab) ? params.tab[0] : params.tab,
        },
      }}
    />
  );
}
