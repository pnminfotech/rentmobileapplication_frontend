import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Building2, Eye, EyeOff, LockKeyhole, Mail, UsersRound } from "lucide-react-native";
import { getAppBootstrap, loginSaas, requestSaasLoginEmailCode, resendSaasLoginEmailCode, resetSaasLoginSecurityPin, setupSaasLoginSecurityPin, verifySaasLoginEmailCode, verifySaasLoginSecurityPin } from "../src/api/saasApi";
import { colors } from "../src/theme/colors";
import TenantLoginPanel from "../src/components/TenantLoginPanel";

export default function LoginScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const [loginId, setLoginId] = useState(String(params.prefillEmail || ""));
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginMode, setLoginMode] = useState("password");
  const [loginRole, setLoginRole] = useState("admin");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [challengeId, setChallengeId] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [pinStage, setPinStage] = useState("");
  const [securityPin, setSecurityPin] = useState("");
  const [securityPinConfirm, setSecurityPinConfirm] = useState("");

  useEffect(() => {
    if (params.registered !== "trial") return;
    Alert.alert(
      "Trial account created",
      "Your 15-day trial is active. Sign in with your email and password to set up your property units."
    );
  }, [params.registered]);

  useEffect(() => {
    if (params.payment !== "submitted") return;
    Alert.alert(
      "Payment submitted",
      "Your payment has been submitted. Please sign in to confirm activation. If payment is successful, your dashboard will open automatically."
    );
  }, [params.payment]);

  useEffect(() => {
    if (params.subscription !== "active") return;
    Alert.alert(
      "Subscription activated",
      "Your payment was successful and your subscription is active. Please login to start your system."
    );
  }, [params.subscription]);

  useEffect(() => {
    if (params.prefillEmail) setLoginId(String(params.prefillEmail));
    if (params.setupComplete === "true") {
      Alert.alert("Account setup complete", "Sign in with your email and password, then choose the property types you manage.");
    }
  }, [params.prefillEmail, params.setupComplete]);

  async function continueToApp(user) {
    const bootstrap = await getAppBootstrap();
    if (user?.role === "superadmin" || bootstrap.user?.role === "superadmin") {
      router.replace("/superadmin");
    } else if (bootstrap.access?.needsPropertySelection) {
      router.replace("/property-types");
    } else if (bootstrap.access?.needsUnitSetup) {
      router.replace("/trial-unit-setup");
    } else if (bootstrap.access?.readOnly) {
      router.replace("/system");
    } else if (bootstrap.access?.expired || bootstrap.access?.needsPayment || !bootstrap.access?.canUseSystem) {
      router.replace("/subscription-expired");
    } else {
      router.replace("/system");
    }
  }

  async function handleLogin() {
    if (!loginId.trim()) {
      setError("Enter your registered email address.");
      return;
    }
    if (loginMode === "password" && !password) {
      setError("Enter your password.");
      return;
    }

    try {
      setLoading(true);
      setError("");
      setNotice("");

      if (loginMode === "password") {
        const data = await loginSaas(loginId.trim().toLowerCase(), password);
        if (data.requiresEmailCode && data.challengeId) {
          setChallengeId(data.challengeId);
          setMaskedEmail(data.email || "your registered email");
          setVerificationCode("");
          return;
        }
        await continueToApp(data.user);
        return;
      }

      const data = await requestSaasLoginEmailCode(loginId.trim());
      setChallengeId(data.challengeId);
      setMaskedEmail(data.email || "your registered email");
      setVerificationCode("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
          (loginMode === "password"
            ? "Unable to sign in. Check your email and password."
            : "Unable to send the OTP. Please check your email address or connection.")
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyCode() {
    if (!/^\d{6}$/.test(verificationCode)) {
      setError("Enter the 6-digit code sent to your email.");
      return;
    }

    try {
      const resetPinAfterCode = pinStage === "reset-code";
      setLoading(true);
      setError("");
      setNotice("");
      const data = await verifySaasLoginEmailCode(challengeId, verificationCode);
      if (resetPinAfterCode) {
        setPinStage("reset");
        setVerificationCode("");
        return;
      }
      if (data.requiresSecurityPin || data.requiresSecurityPinSetup) {
        setPinStage(data.requiresSecurityPinSetup ? "setup" : "verify");
        setSecurityPin("");
        setSecurityPinConfirm("");
        return;
      }
      await continueToApp(data.user);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to verify the code. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotSecurityPin() {
    try {
      setLoading(true); setError(""); setNotice("");
      const data = await resendSaasLoginEmailCode(challengeId);
      setMaskedEmail(data.email || maskedEmail);
      setVerificationCode("");
      setPinStage("reset-code");
      setNotice("A new OTP was sent to your registered email.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to send a reset OTP.");
    } finally { setLoading(false); }
  }

  async function handleVerifySecurityPin() {
    if (!/^\d{4,8}$/.test(securityPin)) return setError("Enter your 4 to 8 digit security PIN.");
    if ((pinStage === "setup" || pinStage === "reset") && securityPin !== securityPinConfirm) return setError("Security PINs do not match.");
    try {
      setLoading(true); setError(""); setNotice("");
      const data = pinStage === "setup"
        ? await setupSaasLoginSecurityPin(challengeId, securityPin)
        : pinStage === "reset"
          ? await resetSaasLoginSecurityPin(challengeId, securityPin)
        : await verifySaasLoginSecurityPin(challengeId, securityPin);
      await continueToApp(data.user);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to verify the security PIN.");
    } finally { setLoading(false); }
  }

  async function handleResendCode() {
    try {
      setLoading(true);
      setError("");
      setNotice("");
      const data = await resendSaasLoginEmailCode(challengeId);
      setMaskedEmail(data.email || maskedEmail);
      setVerificationCode("");
      setNotice("A new sign-in code has been sent.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to resend the code. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <ImageBackground
      source={require("../assets/images/login-background.png")}
      resizeMode="cover"
      style={styles.screen}
    >
      <View pointerEvents="none" style={styles.backgroundWash} />
      <KeyboardAvoidingView
        style={styles.keyboardScreen}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          automaticallyAdjustKeyboardInsets
        >
      <View style={styles.form}>
        <View style={styles.brand}>
          <Image source={require("../assets/images/rent-management-logo.png")} style={styles.logo} resizeMode="contain" />
          <View><Text style={styles.brandName}>Rent <Text style={styles.brandAccent}>Manager</Text></Text><Text style={styles.brandTagline}>Smart Hostel · Happy Residents</Text></View>
        </View>
        <View style={styles.card}>
        <View style={styles.roleSwitch} accessibilityRole="tablist">
          <Pressable onPress={() => { setLoginRole("admin"); setError(""); setNotice(""); }} style={[styles.roleButton, loginRole === "admin" && styles.roleButtonActive]} accessibilityRole="tab" accessibilityState={{ selected: loginRole === "admin" }}>
            <Building2 size={18} color={loginRole === "admin" ? "#FFFFFF" : "#183866"} /><Text style={[styles.roleButtonText, loginRole === "admin" && styles.roleButtonTextActive]}>Admin Login</Text>
          </Pressable>
          <Pressable onPress={() => { setLoginRole("tenant"); setError(""); setNotice(""); }} style={[styles.roleButton, loginRole === "tenant" && styles.roleButtonActive]} accessibilityRole="tab" accessibilityState={{ selected: loginRole === "tenant" }}>
            <UsersRound size={18} color={loginRole === "tenant" ? "#FFFFFF" : "#183866"} /><Text style={[styles.roleButtonText, loginRole === "tenant" && styles.roleButtonTextActive]}>Tenant Login</Text>
          </Pressable>
        </View>
        {loginRole === "tenant" ? <TenantLoginPanel styles={styles} onSignedIn={() => router.replace("/tenant/home")} /> : <>
        <Text style={styles.title}>{pinStage ? "Secure sign in" : challengeId ? "Verify your email" : "Welcome Back!"}</Text>
        <Text style={styles.subtitle}>
          {pinStage === "reset-code" ? `Enter the new 6-digit OTP sent to ${maskedEmail}.` : pinStage ? (pinStage === "setup" ? "Create your security PIN." : "Enter your security PIN.") : challengeId ? `Enter the 6-digit code sent to ${maskedEmail}. It expires in 10 minutes.` : "Login to access your account"}
        </Text>

        {!challengeId ? <>
          <Text style={styles.label}>Email address</Text>
          <View style={styles.inputWrap}>
            <Mail size={19} color="#183966" />
            <TextInput value={loginId} onChangeText={setLoginId} placeholder="Email address" placeholderTextColor={colors.muted} autoCapitalize="none" autoComplete="username" keyboardType="email-address" style={styles.input} returnKeyType="next" />
          </View>
          {loginMode === "password" ? <>
            <Text style={[styles.label, styles.passwordLabel]}>Password</Text>
            <View style={styles.inputWrap}>
              <LockKeyhole size={19} color="#183966" />
              <TextInput value={password} onChangeText={setPassword} placeholder="Enter your password" placeholderTextColor={colors.muted} autoComplete="current-password" secureTextEntry={!showPassword} style={styles.input} onSubmitEditing={handleLogin} returnKeyType="go" />
              <Pressable onPress={() => setShowPassword((value) => !value)} style={styles.eyeButton} accessibilityLabel={showPassword ? "Hide password" : "Show password"}>
                {showPassword ? <EyeOff size={19} color={colors.muted} /> : <Eye size={19} color={colors.muted} />}
              </Pressable>
            </View>
            <Pressable onPress={() => router.push("/forgot-password")} style={styles.forgotLink}><Text style={styles.linkText}>Forgot password?</Text></Pressable>
          </> : null}
        </> : pinStage === "reset-code" ? <TextInput
          value={verificationCode}
          onChangeText={(value) => setVerificationCode(value.replace(/\D/g, "").slice(0, 6))}
          placeholder="New 6-digit email OTP"
          placeholderTextColor={colors.muted}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          maxLength={6}
          style={styles.codeInput}
        /> : pinStage ? <>
          <TextInput value={securityPin} onChangeText={(value) => setSecurityPin(value.replace(/\D/g, "").slice(0, 8))} placeholder="Security PIN" placeholderTextColor={colors.muted} keyboardType="number-pad" secureTextEntry maxLength={8} style={styles.codeInput} />
          {pinStage === "setup" || pinStage === "reset" ? <TextInput value={securityPinConfirm} onChangeText={(value) => setSecurityPinConfirm(value.replace(/\D/g, "").slice(0, 8))} placeholder="Confirm security PIN" placeholderTextColor={colors.muted} keyboardType="number-pad" secureTextEntry maxLength={8} style={styles.codeInput} /> : null}
        </> : <TextInput
          value={verificationCode}
          onChangeText={(value) => setVerificationCode(value.replace(/\D/g, "").slice(0, 6))}
          placeholder="6-digit email code"
          placeholderTextColor={colors.muted}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          maxLength={6}
          style={styles.codeInput}
        />}

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}

        <Pressable
          onPress={pinStage === "reset-code" ? handleVerifyCode : pinStage ? handleVerifySecurityPin : challengeId ? handleVerifyCode : handleLogin}
          disabled={loading}
          style={({ pressed }) => [
            styles.button,
            pressed && styles.buttonPressed,
            loading && styles.buttonDisabled,
          ]}
        >
          {loading ? (
            <ActivityIndicator color={colors.surface} />
          ) : (
            <Text style={styles.buttonText}>{pinStage === "setup" ? "Set PIN and sign in" : pinStage === "reset" ? "Reset PIN and sign in" : pinStage === "reset-code" ? "Verify reset OTP" : pinStage ? "Verify PIN" : challengeId ? "Verify code" : loginMode === "password" ? "Login" : "Send OTP"}</Text>
          )}
        </Pressable>

        {challengeId && !pinStage ? <>
          <Pressable onPress={handleResendCode} disabled={loading} style={styles.registerLink}>
            <Text style={styles.registerText}>Send a new code</Text>
          </Pressable>
          <Pressable onPress={() => { setChallengeId(""); setVerificationCode(""); setPinStage(""); setLoginMode("password"); setError(""); setNotice(""); }} style={styles.registerLink}>
            <Text style={styles.registerText}>Back to sign in</Text>
          </Pressable>
        </> : null}
        {pinStage === "verify" ? <Pressable onPress={handleForgotSecurityPin} style={styles.registerLink}><Text style={styles.registerText}>Forgot security PIN? Send a new OTP</Text></Pressable> : null}

        {!challengeId && !pinStage ? <>
          {loginMode === "password" ? <>
            <View style={styles.divider}><View style={styles.dividerLine} /><Text style={styles.dividerText}>OR</Text><View style={styles.dividerLine} /></View>
            <Text style={styles.createText}>New user? <Text onPress={() => router.push("/register-business")} style={styles.linkText}>Create your account</Text></Text>
            <Pressable onPress={() => { setLoginMode("email-code"); setError(""); setNotice(""); }} style={styles.secondaryLink}><Text style={styles.secondaryLinkText}>Sign in with email code</Text></Pressable>
          </> : <Pressable onPress={() => { setLoginMode("password"); setError(""); setNotice(""); }} style={styles.registerLink}><Text style={styles.registerText}>Back to password sign in</Text></Pressable>}
        </> : null}
        </>}
        </View>
        <Text style={styles.footer}>{loginRole === "tenant" ? "Secure access to your tenant account" : "Secure access for property teams"}</Text>
      </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F3F6FF",
  },
  keyboardScreen: { flex: 1 },
  backgroundWash: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(248,250,255,0.38)",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  form: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  brand: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginBottom: 22, gap: 10 },
  logo: { width: 50, height: 50 },
  brandName: { color: "#102B5B", fontSize: 25, lineHeight: 29, fontWeight: "800", letterSpacing: -0.8 },
  brandAccent: { color: "#3977EF" },
  brandTagline: { marginTop: 3, color: "#52617B", fontSize: 11, fontWeight: "600" },
  card: { padding: 22, borderWidth: 1, borderColor: "rgba(255,255,255,0.9)", borderRadius: 22, backgroundColor: "rgba(255,255,255,0.98)", shadowColor: "#17345F", shadowOpacity: 0.12, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 5 },
  roleSwitch: { flexDirection: "row", gap: 7, marginBottom: 20, padding: 5, borderRadius: 15, backgroundColor: "#EEF2FF" },
  roleButton: { flex: 1, minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 7, borderRadius: 12 },
  roleButtonActive: { backgroundColor: "#376BE0", shadowColor: "#2769E4", shadowOpacity: 0.2, shadowRadius: 7, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  roleButtonText: { color: "#183866", fontSize: 13, fontWeight: "700" },
  roleButtonTextActive: { color: "#FFFFFF" },
  title: {
    fontSize: 27,
    fontWeight: "800",
    color: "#112F62",
    textAlign: "center",
  },
  subtitle: {
    marginTop: 7,
    marginBottom: 24,
    fontSize: 14,
    color: "#52617B",
    textAlign: "center",
  },
  label: { marginBottom: 7, color: "#33496B", fontSize: 13, fontWeight: "700" },
  passwordLabel: { marginTop: 13 },
  inputWrap: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: "#D5DBEA", borderRadius: 11, backgroundColor: "#FFFFFF", shadowColor: "#16305C", shadowOpacity: 0.035, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  countryCode: { paddingRight: 10, borderRightWidth: 1, borderRightColor: "#D5DBEA", color: "#183966", fontSize: 15, fontWeight: "600" },
  formGap: { height: 13 },
  hint: { marginTop: 7, color: "#667085", fontSize: 12 },
  fieldError: { marginTop: 6, color: colors.danger, fontSize: 12 },
  devCode: { marginBottom: 12, padding: 11, borderRadius: 9, backgroundColor: "#FFF4D8" },
  devCodeText: { color: "#73520A", fontSize: 13 },
  devCodeValue: { fontSize: 18, fontWeight: "800", letterSpacing: 2 },
  otpActions: { marginTop: 13, flexDirection: "row", justifyContent: "space-between", gap: 12 },
  disabledLink: { color: "#98A2B3" },
  codeInput: {
    minHeight: 52,
    marginBottom: 15,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#D5DBEA",
    borderRadius: 11,
    backgroundColor: colors.surface,
    fontSize: 16,
    color: colors.text,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 50,
    paddingHorizontal: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    fontSize: 16,
    color: colors.text,
  },
  eyeButton: {
    width: 44,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  forgotLink: { alignSelf: "flex-end", marginTop: 11, marginBottom: 2 },
  linkText: { color: "#3974E7", fontWeight: "700" },
  error: {
    marginBottom: 14,
    color: colors.danger,
  },
  notice: {
    marginBottom: 14,
    color: colors.success,
  },
  registerLink: {
    marginTop: 18,
    alignItems: "center",
  },
  registerText: {
    color: "#3974E7",
    fontWeight: "700",
  },
  button: {
    minHeight: 54,
    marginTop: 17,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: "#376BE0",
    shadowColor: "#3569DF",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  buttonPressed: {
    backgroundColor: colors.primaryDark,
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  buttonText: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: "700",
  },
  divider: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18, marginBottom: 13 },
  dividerLine: { flex: 1, height: 1, backgroundColor: "#E1E6EF" },
  dividerText: { color: "#8793A7", fontSize: 12 },
  createText: { color: "#253851", fontSize: 14, textAlign: "center" },
  secondaryLink: { alignItems: "center", marginTop: 13, padding: 4 },
  secondaryLinkText: { color: "#3974E7", fontSize: 13, fontWeight: "600" },
  footer: { marginTop: 15, color: "#6A7892", fontSize: 12, textAlign: "center" },
});
