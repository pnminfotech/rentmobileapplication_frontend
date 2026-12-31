import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import { useFocusEffect } from "expo-router/react-navigation";
import { useRouter } from "expo-router";
import { CreditCard, LogOut, RefreshCw, WalletCards } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  completeMockSaasPayment,
  createSaasPayment,
  getAppBootstrap,
  getSaasPaymentStatus,
  getWalletSummary,
  quoteReferralCode,
  requestSubscriptionRenewal,
} from "../src/api/saasApi";
import { clearAuthSession } from "../src/storage/authStorage";
import { colors } from "../src/theme/colors";
import { useResponsive } from "../src/utils/responsive";

// Replace this number with the production customer-support WhatsApp/call number.
const SUPPORT_PHONE = "+919999999999";

function money(value) {
  return `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function UnitBox({ label, value, style }) {
  return (
    <View style={[styles.unitBox, style]}>
      <Text style={styles.unitValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
        {Number(value || 0)}
      </Text>
      <Text style={styles.unitLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
        {label}
      </Text>
    </View>
  );
}

function isPendingPaymentStatus(value) {
  return String(value || "").toLowerCase() === "pending_payment";
}

function planDurationLabel(months) {
  const totalMonths = Number(months || 0);
  const years = totalMonths / 12;
  if (Number.isInteger(years) && years > 0) return `${years} ${years === 1 ? "year" : "years"}`;
  return `${totalMonths || 0} months`;
}

function calculatePlanAmount(plan, units = {}) {
  if (!plan) return 0;
  const months = Number(plan.durationMonths || 0);
  const pricing = plan.unitPricing || {};
  const subtotal =
    Number(plan.baseAmount || 0) +
    months *
      (Number(units.beds || 0) * Number(pricing.bedMonthly || 0) +
        Number(units.rooms || 0) * Number(pricing.roomMonthly || 0) +
        Number(units.shops || 0) * Number(pricing.shopMonthly || 0));
  const discount = Math.min(100, Math.max(0, Number(plan.discountPercent || 0)));
  return Math.max(0, Math.round(subtotal - (subtotal * discount) / 100));
}

export default function SubscriptionExpiredScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const responsive = useResponsive();
  const [bootstrap, setBootstrap] = useState(null);
  const [loading, setLoading] = useState(true);
  const [renewing, setRenewing] = useState(false);
  const [error, setError] = useState("");
  const [wallet, setWallet] = useState(null);
  const [useWallet, setUseWallet] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [appliedReferral, setAppliedReferral] = useState(null);
  const [referralError, setReferralError] = useState("");
  const [checkingReferral, setCheckingReferral] = useState(false);

  const load = useCallback(async () => {
    try {
      setError("");
      const [data, walletData] = await Promise.all([
        getAppBootstrap(),
        getWalletSummary().catch(() => null),
      ]);

      const latestTransactionId = data?.latestTransaction?._id;
      const latestTransactionStatus = String(data?.latestTransaction?.status || "").toLowerCase();
      const needsPayment =
        isPendingPaymentStatus(data?.subscription?.status) ||
        isPendingPaymentStatus(data?.organization?.status);

      if (latestTransactionId && needsPayment && ["created", "pending", "pending_payment"].includes(latestTransactionStatus)) {
        try {
          const paymentStatus = await getSaasPaymentStatus(latestTransactionId);
          const refreshedTransactionStatus = String(paymentStatus?.transaction?.status || "").toLowerCase();
          const refreshedSubscriptionStatus = String(paymentStatus?.subscription?.status || "").toLowerCase();

          if (refreshedTransactionStatus === "success" || refreshedSubscriptionStatus === "active") {
            const refreshedBootstrap = await getAppBootstrap();
            if (refreshedBootstrap?.access?.canUseSystem && !refreshedBootstrap?.access?.readOnly) {
              router.replace(refreshedBootstrap.user?.role === "superadmin" ? "/superadmin" : "/system");
              return;
            }
            setBootstrap(refreshedBootstrap);
            setWallet(walletData);
            return;
          }
        } catch (_statusError) {
          // Keep the pending screen visible if the status refresh is not ready yet.
        }
      }

      if (data.access?.canUseSystem && !data.access?.readOnly) {
        router.replace(data.user?.role === "superadmin" ? "/superadmin" : "/system");
        return;
      }
      const activePlans = Array.isArray(data?.plans) ? data.plans.filter((plan) => plan.isActive !== false) : [];
      const pendingPlanId = data.subscription?.planId?._id || data.subscription?.planId;
      if (needsPayment && pendingPlanId) setSelectedPlanId(String(pendingPlanId));
      else if (!selectedPlanId && activePlans[0]?._id) setSelectedPlanId(String(activePlans[0]._id));
      if (needsPayment) {
        setReferralCode(String(data.subscription?.pricing?.referralCode || ""));
        setAppliedReferral(null);
        setUseWallet(Number(data.subscription?.pricing?.walletCoinsUsed || 0) > 0);
      }
      setBootstrap(data);
      setWallet(walletData);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to load subscription.");
    } finally {
      setLoading(false);
    }
  }, [router, selectedPlanId]);

  useEffect(() => {
    const subscription = Linking.addEventListener("url", ({ url }) => {
      if (!String(url || "").includes("payment-result")) return;
      WebBrowser.dismissBrowser().catch(() => {});
      load();
    });
    return () => subscription.remove();
  }, [load]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function logout() {
    await clearAuthSession();
    router.replace("/login");
  }

  async function contactSupport(channel) {
    const plainPhone = SUPPORT_PHONE.replace(/\D/g, "");
    const message = encodeURIComponent(`Hello, I need to reduce my units before renewing ${bootstrap?.organization?.name || "my subscription"}. Current units: ${units.beds || 0} beds, ${units.rooms || 0} rooms, ${units.shops || 0} shops.`);
    const url = channel === "whatsapp" ? `https://wa.me/${plainPhone}?text=${message}` : `tel:${SUPPORT_PHONE}`;
    try {
      await Linking.openURL(url);
    } catch (_error) {
      Alert.alert("Contact support", `Please call or WhatsApp ${SUPPORT_PHONE}.`);
    }
  }

  async function verifyRenewalPayment(transactionId) {
    let latest = null;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      latest = await getSaasPaymentStatus(transactionId);
      const paymentStatus = String(latest?.transaction?.status || "").toLowerCase();
      if (["success", "failed", "cancelled", "canceled"].includes(paymentStatus)) return latest;
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
    return latest;
  }

  async function renewNow() {
    try {
      setRenewing(true);
      if ((firstPaidPurchase || pendingPayment) && referralCode.trim() &&
          referralCode.trim().toUpperCase() !== pendingReferralCode && !referralApplied) {
        throw new Error("Apply the referral code for your selected plan before purchasing.");
      }
      const isPendingPayment = isPendingPaymentStatus(bootstrap?.subscription?.status) || isPendingPaymentStatus(bootstrap?.organization?.status);
      const existingTransactionId =
        isPendingPayment && bootstrap?.latestTransaction?._id &&
        ["created", "pending"].includes(String(bootstrap.latestTransaction.status || "").toLowerCase()) &&
        (!bootstrap?.subscription?._id ||
          String(bootstrap.latestTransaction.subscriptionId) === String(bootstrap.subscription._id))
          ? bootstrap?.latestTransaction?._id
          : null;
      let transactionId = checkoutOptionsChanged ? null : existingTransactionId;

      if (!transactionId) {
        const renewal = await requestSubscriptionRenewal({
          planId: selectedPlan?._id || selectedPlanId || undefined,
          durationMonths: selectedPlan?.durationMonths || bootstrap?.subscription?.durationMonths || 12,
          useWallet,
          referralCode: referralApplied ? appliedReferral.referral.code : undefined,
          ...(checkoutOptionsChanged ? { repricePending: true, referralCode: referralCode.trim() } : {}),
        });
        transactionId = renewal?.transaction?._id;
      }

      if (!transactionId) throw new Error(isPendingPayment ? "Activation transaction was not found." : "Renewal transaction was not created.");

      const payment = await createSaasPayment({ transactionId });
      const provider = String(payment?.payment?.provider || "").toLowerCase();
      if (String(payment?.payment?.status || "").toLowerCase() === "success") {
        Alert.alert("Subscription active", "Your subscription is active.", [
          { text: "Continue", onPress: () => router.replace("/system") },
        ]);
        return;
      }
      if (provider === "mock" && payment?.payment?.mockSuccessUrl) {
        await completeMockSaasPayment(transactionId);
        Alert.alert(isPendingPayment ? "Activated" : "Renewed", isPendingPayment ? "Subscription activated successfully." : "Subscription renewed successfully.", [
          { text: "Continue", onPress: () => router.replace("/system") },
        ]);
        return;
      }

      const paymentUrl = payment?.payment?.directPaymentUrl || payment?.payment?.paymentUrl || payment?.payment?.checkoutPageUrl;
      if (paymentUrl) {
        const canOpenPaymentUrl = await Linking.canOpenURL(paymentUrl);
        if (canOpenPaymentUrl) {
          await Linking.openURL(paymentUrl);
        } else {
          await WebBrowser.openBrowserAsync(paymentUrl, {
            presentationStyle: WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
            showTitle: true,
          });
        }

        const latest = await verifyRenewalPayment(transactionId);
        const paymentStatus = String(latest?.transaction?.status || "").toLowerCase();
        if (paymentStatus === "success") {
          Alert.alert(
            isPendingPayment ? "Payment successful" : "Renewal successful",
            isPendingPayment ? "Subscription activated successfully." : "Subscription renewed successfully.",
            [{ text: "Continue", onPress: () => router.replace("/system") }]
          );
          return;
        }
        if (["failed", "cancelled", "canceled"].includes(paymentStatus)) {
          Alert.alert("Payment not completed", "The subscription payment was not successful. Please try again.");
          return;
        }
        Alert.alert("Payment pending", "We could not confirm the payment yet. If money was deducted, refresh after a minute.");
      } else {
        Alert.alert("Payment created", `Payment request created. Complete payment to ${isPendingPayment ? "activate" : "renew"} your subscription.`);
      }
      await load();
    } catch (err) {
      const backendMessage = err.response?.data?.message || err.message || "";
      const friendlyMessage = backendMessage && backendMessage !== "Server error"
        ? backendMessage
        : "The payment request could not be started right now. This is usually caused by a PhonePe configuration or gateway issue. Please try again in a moment or contact support.";
      Alert.alert("Payment could not be started", friendlyMessage);
    } finally {
      setRenewing(false);
    }
  }

  async function applyReferral() {
    if (!referralCode.trim() || (!pendingPayment && !checkoutPlanId)) return;
    try {
      setCheckingReferral(true);
      setReferralError("");
      const quote = await quoteReferralCode({ referralCode: referralCode.trim(), planId: checkoutPlanId });
      setAppliedReferral({ ...quote, planId: String(checkoutPlanId), unitKey: JSON.stringify(units) });
      setReferralCode(quote.referral.code);
    } catch (err) {
      setAppliedReferral(null);
      setReferralError(err.response?.data?.message || "Unable to apply this referral code.");
    } finally {
      setCheckingReferral(false);
    }
  }

  if (loading) {
    return <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  const organization = bootstrap?.organization || {};
  const subscription = bootstrap?.subscription || {};
  const firstPaidPurchase = !subscription.planId && Number(subscription.amount || 0) === 0 && !isPendingPaymentStatus(subscription.status);
  const units = organization.onboardingMode === "flexible" && !organization.unitCountsConfigured && firstPaidPurchase
    ? bootstrap?.unitUsage || {} : subscription.units || {};
  const pendingPayment = isPendingPaymentStatus(subscription.status) || isPendingPaymentStatus(organization.status);
  const pendingReferralCode = pendingPayment ? String(subscription.pricing?.referralCode || "") : "";
  const plans = Array.isArray(bootstrap?.plans) ? bootstrap.plans.filter((plan) => plan.isActive !== false) : [];
  const selectedPlan = plans.find((plan) => String(plan._id) === String(selectedPlanId)) || plans[0] || null;
  const checkoutPlanId = pendingPayment ? String(subscription.planId?._id || subscription.planId || "") : String(selectedPlan?._id || "");
  const referralApplied = Boolean(appliedReferral?.referral?.code &&
    appliedReferral.planId === checkoutPlanId &&
    appliedReferral.unitKey === JSON.stringify(units) &&
    referralCode.trim().toUpperCase() === appliedReferral.referral.code);
  const referralDiscount = referralApplied ? Number(appliedReferral.pricing?.referralDiscountAmount || 0) : 0;
  const pendingBeforeWallet = Number(subscription.amount || 0) + Number(subscription.pricing?.walletCoinsUsed || 0);
  const pendingWithoutReferral = Number(subscription.pricing?.subtotal || 0) > 0
    ? Math.max(0, Number(subscription.pricing.subtotal) - Number(subscription.pricing.planDiscountAmount || 0))
    : pendingBeforeWallet + Number(subscription.pricing?.referralDiscountAmount || 0);
  const renewalAmount = pendingPayment
    ? referralApplied ? Number(appliedReferral.pricing?.payableAmount || 0)
      : referralCode.trim().toUpperCase() === pendingReferralCode ? pendingBeforeWallet : pendingWithoutReferral
    : referralApplied ? Number(appliedReferral.pricing?.payableAmount || 0) : calculatePlanAmount(selectedPlan, units);
  const walletBalance = Number(wallet?.balance || 0);
  const walletCoinsUsed = useWallet ? Math.min(walletBalance, renewalAmount) : 0;
  const payableAmount = Math.max(0, renewalAmount - walletCoinsUsed);
  const checkoutOptionsChanged = pendingPayment &&
    (referralCode.trim().toUpperCase() !== pendingReferralCode ||
      (walletBalance > 0 && useWallet !== (Number(subscription.pricing?.walletCoinsUsed || 0) > 0)));
  const pageCopy = pendingPayment
    ? {
        eyebrow: "Payment required",
        title: "Subscription payment required",
        subtitle: `${organization.name || "Your account"} needs activation payment to start.`,
        cardText: "Review your wallet and referral options, then complete payment to activate your subscription.",
        amountLabel: "Activation amount",
        buttonText: "Complete payment",
      }
    : firstPaidPurchase ? {
        eyebrow: "Free trial ended",
        title: "Choose a plan to continue",
        subtitle: bootstrap?.access?.readOnly
          ? `View and download data until ${formatDate(bootstrap.access.readOnlyUntil)}. Purchase a plan to make changes.`
          : `${organization.name || "Your account"} needs a paid plan to continue.`,
        cardText: "Choose a plan, apply a referral code if you have one, and review the amount before payment.",
        amountLabel: "Plan amount",
        buttonText: "Purchase plan",
      } : {
        eyebrow: "Subscription required",
        title: "Subscription expired",
        subtitle: `${organization.name || "Your account"} needs renewal to continue.`,
        cardText: `Your subscription ended on ${formatDate(subscription.endDate)}. Renew now to restore dashboard, tenants, payments and reports.`,
        amountLabel: "Renewal amount",
        buttonText: "Renew subscription",
      };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: Math.max(insets.top + 12, 22),
          paddingBottom: Math.max(insets.bottom + 28, 42),
          paddingHorizontal: responsive.pagePadding,
        },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.eyebrow}>{pageCopy.eyebrow}</Text>
          <Text style={styles.title} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.76}>
            {pageCopy.title}
          </Text>
          <Text style={styles.subtitle}>
            {pageCopy.subtitle}
          </Text>
        </View>
        <Pressable onPress={logout} style={styles.logoutButton}>
          <LogOut size={18} color={colors.danger} />
        </Pressable>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.card}>
        <View style={styles.cardIcon}><CreditCard size={24} color={colors.primary} /></View>
        <Text style={styles.cardTitle}>{organization.name || "Business account"}</Text>
        <Text style={styles.cardText}>{pageCopy.cardText}</Text>

        <View style={styles.summary}>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>Current status</Text><Text style={styles.summaryValue}>{subscription.status || organization.status || "-"}</Text></View>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>{referralApplied ? "After referral" : pageCopy.amountLabel}</Text><Text style={styles.summaryValue}>{money(renewalAmount)}</Text></View>
          <View style={styles.summaryItem}><Text style={styles.summaryLabel}>Duration</Text><Text style={styles.summaryValue}>{pendingPayment ? subscription.durationMonths || 12 : selectedPlan?.durationMonths || 0} months</Text></View>
        </View>

        {!pendingPayment ? (
          <>
            <Text style={styles.planTitle}>Choose plan</Text>
            {!plans.length ? <Text style={styles.error}>No active plans available. Please Contact Support.</Text> : null}
            <View style={styles.planList}>
              {plans.map((plan) => {
                const active = String(selectedPlan?._id) === String(plan._id);
                return (
                  <Pressable key={plan._id} onPress={() => { setSelectedPlanId(String(plan._id)); setAppliedReferral(null); setReferralError(""); }} style={[styles.planCard, active && styles.planActive]}>
                    <View style={styles.planHeader}>
                      <Text style={[styles.planName, active && styles.planTextActive]}>{plan.name || planDurationLabel(plan.durationMonths)}</Text>
                      <Text style={[styles.planAmount, active && styles.planTextActive]}>{money(calculatePlanAmount(plan, units))}</Text>
                    </View>
                    <Text style={[styles.planMeta, active && styles.planTextActive]}>
                      {planDurationLabel(plan.durationMonths)} | Bed {money(plan.unitPricing?.bedMonthly)}/mo | Room {money(plan.unitPricing?.roomMonthly)}/mo | Shop {money(plan.unitPricing?.shopMonthly)}/mo
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}

        {(
          <Pressable
            onPress={() => walletBalance > 0 && setUseWallet((value) => !value)}
            disabled={!walletBalance}
            style={[styles.walletRow, !walletBalance && styles.walletDisabled]}
          >
            <View style={styles.walletIcon}>
              <WalletCards size={20} color={colors.primary} />
            </View>
            <View style={styles.walletCopy}>
              <Text style={styles.walletTitle}>Use wallet coins</Text>
              <Text style={styles.walletText}>
                Available {walletBalance.toLocaleString("en-IN")} coins
                {walletCoinsUsed ? ` | Discount ${money(walletCoinsUsed)}` : ""}
              </Text>
            </View>
            <View style={[styles.toggle, useWallet && walletBalance > 0 && styles.toggleActive]}>
              <View style={[styles.toggleKnob, useWallet && walletBalance > 0 && styles.toggleKnobActive]} />
            </View>
          </Pressable>
        )}

        {(firstPaidPurchase || pendingPayment) && (
          <View style={styles.referralCard}>
            <Text style={styles.referralTitle}>Have a referral code?</Text>
            <Text style={styles.referralCopy}>Apply it to your first paid plan. We’ll show its exact benefit before payment.</Text>
            <View style={styles.referralControls}>
              <TextInput style={styles.referralInput} value={referralCode} autoCapitalize="characters" maxLength={24} placeholder="Enter referral code" onChangeText={(value) => { setReferralCode(value.toUpperCase()); setAppliedReferral(null); setReferralError(""); }} />
              <Pressable style={styles.referralButton} onPress={applyReferral} disabled={!referralCode.trim() || checkingReferral || (!pendingPayment && !checkoutPlanId)}>
                <Text style={styles.referralButtonText}>{checkingReferral ? "Checking..." : "Apply code"}</Text>
              </Pressable>
              {Boolean(referralCode) && <Pressable style={styles.referralButton} onPress={() => { setReferralCode(""); setAppliedReferral(null); setReferralError(""); }}><Text style={styles.referralButtonText}>Clear</Text></Pressable>}
            </View>
            {referralApplied && <Text style={styles.referralBenefit}>Code applied. {referralDiscount > 0 ? `${appliedReferral.referral.discountPercent}% off (${money(referralDiscount)} saved).` : "This code does not discount your plan."} {appliedReferral.referral.ownerOrganizationId && Number(appliedReferral.referral.rewardCoins || 0) > 0 ? `The referrer receives ${Number(appliedReferral.referral.rewardCoins)} wallet coins after payment.` : ""}</Text>}
            {Boolean(referralError) && <Text style={styles.error}>{referralError}</Text>}
          </View>
        )}
        {pendingPayment && Boolean(subscription.pricing?.referralCode) && referralCode.trim().toUpperCase() === pendingReferralCode && !referralApplied && <Text style={styles.referralBenefit}>Current payment uses referral code {pendingReferralCode}: {money(subscription.pricing.referralDiscountAmount)} saved.</Text>}
        {pendingPayment && <Text style={styles.referralCopy}>If your earlier payment is still processing, changes can be saved after it fails or expires.</Text>}

        <View style={styles.payableRow}>
          <Text style={styles.payableLabel}>Payable now</Text>
          <Text style={styles.payableValue}>{money(payableAmount)}</Text>
        </View>
        {(referralApplied || (pendingPayment && referralCode.trim().toUpperCase() === pendingReferralCode)) && (referralApplied ? referralDiscount : Number(subscription.pricing?.referralDiscountAmount || 0)) > 0 && <Text style={styles.referralBenefit}>Referral discount: -{money(referralApplied ? referralDiscount : subscription.pricing.referralDiscountAmount)}</Text>}
        {walletCoinsUsed > 0 && <Text style={styles.referralBenefit}>Wallet coins: -{money(walletCoinsUsed)}</Text>}

        <View style={styles.unitGrid}>
          <UnitBox label="Beds" value={units.beds} style={{ width: responsive.isTiny ? "100%" : "31.5%" }} />
          <UnitBox label="Rooms" value={units.rooms} style={{ width: responsive.isTiny ? "100%" : "31.5%" }} />
          <UnitBox label="Shops" value={units.shops} style={{ width: responsive.isTiny ? "100%" : "31.5%" }} />
        </View>

        {!pendingPayment ? <View style={styles.supportCard}>
          <Text style={styles.supportTitle}>Need fewer units?</Text>
          <Text style={styles.supportText}>Tell support which vacant beds, rooms, or shops should be removed. Your payable amount will update after the change.</Text>
          <View style={styles.supportActions}>
            <Pressable onPress={() => contactSupport("whatsapp")} style={styles.supportButton}><Text style={styles.supportButtonText}>WhatsApp support</Text></Pressable>
            <Pressable onPress={() => contactSupport("call")} style={styles.supportButton}><Text style={styles.supportButtonText}>Call support</Text></Pressable>
          </View>
        </View> : null}

        <Pressable onPress={renewNow} disabled={renewing || checkingReferral || (!pendingPayment && !selectedPlan) || ((firstPaidPurchase || pendingPayment) && Boolean(referralCode.trim()) && referralCode.trim().toUpperCase() !== pendingReferralCode && !referralApplied)} style={[styles.primaryButton, (renewing || checkingReferral || (!pendingPayment && !selectedPlan) || ((firstPaidPurchase || pendingPayment) && Boolean(referralCode.trim()) && referralCode.trim().toUpperCase() !== pendingReferralCode && !referralApplied)) && styles.disabled]}>
          {renewing ? <ActivityIndicator color={colors.surface} /> : <><RefreshCw size={18} color={colors.surface} /><Text style={styles.primaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{pageCopy.buttonText}</Text></>}
        </Pressable>
        {/* The payment confirmation check has been intentionally removed because the screen only needs the payment action. */}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { width: "100%", maxWidth: 680, alignSelf: "center" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background },
  header: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, marginBottom: 14 },
  headerText: { flex: 1, minWidth: 0 },
  eyebrow: { color: colors.danger, fontSize: 11, fontWeight: "800", textTransform: "uppercase" },
  title: { marginTop: 4, color: colors.text, fontSize: 26, fontWeight: "800" },
  subtitle: { marginTop: 5, color: colors.muted, fontSize: 13, lineHeight: 18 },
  logoutButton: { width: 40, height: 40, flexShrink: 0, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.dangerSoft, borderRadius: 8, backgroundColor: colors.surface },
  card: { padding: 15, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface },
  cardIcon: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: colors.primarySoft },
  cardTitle: { marginTop: 14, color: colors.text, fontSize: 20, fontWeight: "800" },
  cardText: { marginTop: 7, color: colors.muted, lineHeight: 20 },
  summary: { marginTop: 16, gap: 10 },
  summaryItem: { minWidth: 0 },
  summaryLabel: { color: colors.muted, fontSize: 11, fontWeight: "700", textTransform: "uppercase" },
  summaryValue: { marginTop: 4, color: colors.text, fontSize: 15, fontWeight: "800", textTransform: "capitalize" },
  planTitle: { marginTop: 18, marginBottom: 8, color: colors.text, fontSize: 15, fontWeight: "900" },
  planList: { gap: 8 },
  planCard: { minHeight: 72, padding: 11, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface },
  planActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  planHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  planName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 14, fontWeight: "900" },
  planAmount: { color: colors.text, fontSize: 14, fontWeight: "900" },
  planMeta: { marginTop: 6, color: colors.muted, fontSize: 11, lineHeight: 16, fontWeight: "700" },
  planTextActive: { color: colors.primary },
  unitGrid: { marginTop: 16, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 9 },
  unitBox: { minHeight: 72, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: colors.surfaceSoft },
  unitValue: { color: colors.primary, fontSize: 22, fontWeight: "800" },
  unitLabel: { marginTop: 4, color: colors.muted, fontSize: 12, fontWeight: "700" },
  supportCard: { marginTop: 16, padding: 12, borderWidth: 1, borderColor: colors.primarySoft, borderRadius: 8, backgroundColor: colors.primarySoft },
  supportTitle: { color: colors.text, fontSize: 14, fontWeight: "900" },
  supportText: { marginTop: 4, color: colors.muted, fontSize: 12, lineHeight: 18 },
  supportActions: { marginTop: 10, flexDirection: "row", gap: 8 },
  supportButton: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.primary, borderRadius: 7, backgroundColor: colors.surface },
  supportButtonText: { color: colors.primary, fontSize: 12, fontWeight: "900" },
  walletRow: { marginTop: 16, minHeight: 64, padding: 11, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surfaceSoft },
  walletDisabled: { opacity: 0.62 },
  walletIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: colors.primarySoft },
  walletCopy: { flex: 1, minWidth: 0 },
  walletTitle: { color: colors.text, fontSize: 13, fontWeight: "800" },
  walletText: { marginTop: 3, color: colors.muted, fontSize: 11, fontWeight: "700" },
  referralCard: { marginTop: 12, padding: 13, borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surfaceSoft },
  referralTitle: { color: colors.text, fontSize: 14, fontWeight: "900" },
  referralCopy: { marginTop: 4, color: colors.muted, fontSize: 12, lineHeight: 18 },
  referralControls: { marginTop: 10, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  referralInput: { flexGrow: 1, minWidth: 150, height: 40, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.surface, color: colors.text },
  referralButton: { minHeight: 40, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.primary, borderRadius: 7, backgroundColor: colors.surface },
  referralButtonText: { color: colors.primary, fontSize: 12, fontWeight: "800" },
  referralBenefit: { marginTop: 9, color: colors.success || colors.primary, fontSize: 12, lineHeight: 18, fontWeight: "700" },
  toggle: { width: 46, height: 26, padding: 3, justifyContent: "center", borderRadius: 13, backgroundColor: colors.border },
  toggleActive: { backgroundColor: colors.primary },
  toggleKnob: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surface },
  toggleKnobActive: { alignSelf: "flex-end" },
  payableRow: { marginTop: 12, padding: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface },
  payableLabel: { color: colors.muted, fontSize: 12, fontWeight: "800" },
  payableValue: { color: colors.text, fontSize: 17, fontWeight: "900" },
  primaryButton: { marginTop: 18, minHeight: 50, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 8, backgroundColor: colors.primary },
  primaryText: { color: colors.surface, fontWeight: "800" },
  secondaryButton: { marginTop: 10, minHeight: 48, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.primary, borderRadius: 8, backgroundColor: colors.surface },
  secondaryText: { color: colors.primary, fontSize: 14, fontWeight: "900" },
  disabled: { opacity: 0.65 },
  error: { marginBottom: 12, color: colors.danger },
});
