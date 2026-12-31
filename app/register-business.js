import { useEffect, useState } from "react";
import {
  ActivityIndicator,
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
import { useRouter } from "expo-router";
import { ArrowLeft, Eye, EyeOff, LockKeyhole, Mail, Phone } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { requestSaasLoginPhoneCode, resendSaasLoginPhoneCode, setupSaasCredentials, verifySaasLoginPhoneCode } from "../src/api/saasApi";
import { clearAuthSession } from "../src/storage/authStorage";
import { colors } from "../src/theme/colors";

const digitsOnly = (value) => String(value || "").replace(/\D/g, "");
const getPasswordStrengthError = (value) => {
  const password = String(value || "");
  return password.length >= 8 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /[^A-Za-z0-9\s]/.test(password)
    ? ""
    : "Password is too short. Use special characters, lowercase and uppercase letters.";
};
const secondsUntil = (timestamp, now) => Math.max(0, Math.ceil((new Date(timestamp).getTime() - now) / 1000));
const timerText = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

function Field({ label, icon: Icon, value, onChangeText, right, ...props }) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.inputWrap}>
      {Icon ? <Icon size={19} color="#183966" /> : null}
      <TextInput {...props} value={value} onChangeText={onChangeText} placeholderTextColor="#8793A7" style={styles.input} />
      {right}
    </View>
  </View>;
}

export default function RegisterBusinessScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState("phone");
  const [phone, setPhone] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [maskedPhone, setMaskedPhone] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [devCode, setDevCode] = useState("");
  const [resendAvailableAt, setResendAvailableAt] = useState(null);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [setupToken, setSetupToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const passwordError = password ? getPasswordStrengthError(password) : "";
  const confirmPasswordError = confirmPassword && confirmPassword !== password ? "Password does not match." : "";

  useEffect(() => {
    if (stage !== "otp" || !resendAvailableAt) return undefined;
    const update = () => { const time = Date.now(); setNow(time); setResendSeconds(secondsUntil(resendAvailableAt, time)); };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [stage, resendAvailableAt]);

  function back() {
    if (stage === "otp") {
      setStage("phone"); setChallengeId(""); setVerificationCode(""); setDevCode(""); setError(""); setNotice("");
      return;
    }
    if (stage === "credentials") {
      router.replace("/login");
      return;
    }
    router.back();
  }

  async function requestOtp() {
    const phoneDigits = digitsOnly(phone).slice(-10);
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) return setError("Enter a valid 10-digit mobile number.");
    try {
      setLoading(true); setError(""); setNotice(""); setDevCode("");
      const result = await requestSaasLoginPhoneCode(`+91${phoneDigits}`, "credential_setup");
      if (!result?.challengeId) return setError("The server did not start a verification session. Please try again.");
      setChallengeId(result.challengeId);
      setMaskedPhone(result.phone || `+91 ${phoneDigits}`);
      setResendAvailableAt(result.resendAvailableAt || null);
      setVerificationCode("");
      setDevCode(result.devCode ? String(result.devCode) : "");
      setStage("otp");
      setNotice(result.devCode ? "Your verification code is ready below." : "OTP sent. Please check your messages.");
    } catch (err) {
      if (err.response?.data?.resendAvailableAt) setResendAvailableAt(err.response.data.resendAvailableAt);
      setError(err.response?.data?.message || "Unable to send the OTP. Check the mobile number and try again.");
    } finally { setLoading(false); }
  }

  async function resendOtp() {
    if (loading || resendSeconds > 0 || !challengeId) return;
    try {
      setLoading(true); setError(""); setNotice(""); setDevCode("");
      const result = await resendSaasLoginPhoneCode(challengeId);
      setMaskedPhone(result.phone || maskedPhone);
      setResendAvailableAt(result.resendAvailableAt || null);
      setDevCode(result.devCode ? String(result.devCode) : "");
      setVerificationCode("");
      setNotice(result.devCode ? "Your new verification code is ready below." : "A new OTP has been sent.");
    } catch (err) {
      if (err.response?.data?.resendAvailableAt) setResendAvailableAt(err.response.data.resendAvailableAt);
      setError(err.response?.data?.message || "Unable to resend the OTP.");
    } finally { setLoading(false); }
  }

  async function verifyOtp() {
    if (!/^\d{6}$/.test(verificationCode)) return setError("Enter the 6-digit code sent to your mobile number.");
    try {
      setLoading(true); setError(""); setNotice("");
      const result = await verifySaasLoginPhoneCode(challengeId, verificationCode);
      if (!result.requiresCredentialSetup || !result.setupToken) {
        return setError("This verification cannot create an account. Sign in with your email and password.");
      }
      setSetupToken(result.setupToken);
      setStage("credentials");
      setNotice("Mobile number verified. Add your email and password to finish setup.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to verify the OTP. Please try again.");
    } finally { setLoading(false); }
  }

  async function finishSetup() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return setError("Enter a valid email address.");
    if (passwordError) return setError(passwordError);
    if (confirmPasswordError) return setError(confirmPasswordError);
    try {
      setLoading(true); setError(""); setNotice("");
      await setupSaasCredentials(setupToken, normalizedEmail, password);
      await clearAuthSession();
      router.replace({ pathname: "/login", params: { prefillEmail: normalizedEmail, setupComplete: "true" } });
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save your sign-in details. Please try again.");
    } finally { setLoading(false); }
  }

  const title = stage === "phone" ? "Create your account" : stage === "otp" ? "Verify your mobile" : "Finish account setup";

  return <ImageBackground source={require("../assets/images/login-background.png")} resizeMode="cover" style={styles.screen}>
    <View pointerEvents="none" style={styles.wash} />
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top + 18, 28), paddingBottom: Math.max(insets.bottom + 24, 34) }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={styles.card}>
          {stage !== "phone" ? <Pressable onPress={back} style={styles.backButton}><ArrowLeft size={21} color="#183966" /><Text style={styles.backText}>Back</Text></Pressable> : null}
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{stage === "phone" ? "Start with your mobile number and a one-time code" : stage === "otp" ? `Enter the 6-digit code sent to ${maskedPhone}.` : "Add your email and password to finish setting up your account."}</Text>

          {stage === "phone" ? <>
            <View style={styles.field}>
              <Text style={styles.label}>Mobile number:</Text>
              <View style={styles.phoneInputWrap}>
                <View style={styles.countryCode}><Text style={styles.countryCodeText}>+91</Text></View>
                <TextInput value={phone} onChangeText={(value) => setPhone(digitsOnly(value).slice(-10))} placeholder="10-digit mobile number" placeholderTextColor="#8793A7" keyboardType="phone-pad" maxLength={10} style={styles.phoneInput} />
                <View style={styles.phoneIcon}><Phone size={19} color="#183966" fill="#183966" /></View>
              </View>
            </View>
            <Pressable onPress={requestOtp} disabled={loading} style={[styles.button, styles.phoneButton, loading && styles.disabled]}>{loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Send OTP</Text>}</Pressable>
            <Pressable onPress={() => router.replace("/login")} style={styles.signInLink}><Text style={styles.signInText}>Already have an account? <Text style={styles.signInStrong}>Sign in with email and password</Text></Text></Pressable>
          </> : null}

          {stage === "otp" ? <>
            {devCode ? <View style={styles.devCode}><Text style={styles.devCodeLabel}>Development OTP</Text><Text style={styles.devCodeValue}>{devCode}</Text></View> : null}
            <Field label="Mobile verification code" value={verificationCode} onChangeText={(value) => setVerificationCode(digitsOnly(value).slice(0, 6))} placeholder="6-digit code" keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} />
            {resendSeconds > 0 ? <Text style={styles.timer}>You can resend OTP in {timerText(resendSeconds)}</Text> : null}
            <Pressable onPress={verifyOtp} disabled={loading} style={[styles.button, loading && styles.disabled]}>{loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Verify OTP</Text>}</Pressable>
            <Pressable onPress={resendOtp} disabled={loading || resendSeconds > 0} style={styles.textAction}><Text style={[styles.actionText, (loading || resendSeconds > 0) && styles.actionDisabled]}>{resendSeconds > 0 ? `Resend OTP in ${timerText(resendSeconds)}` : "Resend OTP"}</Text></Pressable>
          </> : null}

          {stage === "credentials" ? <>
            <Field label="Email address" icon={Mail} value={email} onChangeText={setEmail} placeholder="Email address" autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
            <Field label="Create password" icon={LockKeyhole} value={password} onChangeText={setPassword} placeholder="8+ characters with upper, lower and special characters" secureTextEntry={!showPassword} right={<Pressable onPress={() => setShowPassword((value) => !value)} style={styles.eyeButton}>{showPassword ? <EyeOff size={19} color="#52617B" /> : <Eye size={19} color="#52617B" />}</Pressable>} />
            {passwordError ? <Text style={styles.fieldError}>{passwordError}</Text> : null}
            <Field label="Confirm password" icon={LockKeyhole} value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Confirm your password" secureTextEntry={!showPassword} right={<Pressable onPress={() => setShowPassword((value) => !value)} style={styles.eyeButton}>{showPassword ? <EyeOff size={19} color="#52617B" /> : <Eye size={19} color="#52617B" />}</Pressable>} />
            {confirmPasswordError ? <Text style={styles.fieldError}>{confirmPasswordError}</Text> : null}
            <Pressable onPress={finishSetup} disabled={loading} style={[styles.button, loading && styles.disabled]}>{loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Save and continue</Text>}</Pressable>
          </> : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
          {stage === "credentials" ? <Pressable onPress={() => router.replace("/login")} style={styles.textAction}><Text style={styles.actionText}>Back to sign in</Text></Pressable> : null}
        </View>
        {stage !== "phone" ? <Text style={styles.footer}>Secure account setup for property teams</Text> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  </ImageBackground>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F3F6FF" },
  flex: { flex: 1 },
  wash: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(248,250,255,0.36)" },
  content: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 20, paddingVertical: 28 },
  card: { width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 26, paddingVertical: 23, borderWidth: 1, borderColor: "rgba(255,255,255,0.9)", borderRadius: 25, backgroundColor: "rgba(255,255,255,0.98)", shadowColor: "#17345F", shadowOpacity: 0.12, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 5 },
  backButton: { flexDirection: "row", alignItems: "center", gap: 7, alignSelf: "flex-start", marginBottom: 12, paddingVertical: 5 },
  backText: { color: "#183966", fontSize: 13, fontWeight: "700" },
  title: { color: "#112F62", fontSize: 27, fontWeight: "900", textAlign: "center" },
  subtitle: { marginTop: 5, marginBottom: 17, color: "#52617B", fontSize: 14, lineHeight: 20, textAlign: "center" },
  field: { marginTop: 10 },
  label: { marginBottom: 7, color: "#33496B", fontSize: 13, fontWeight: "700" },
  inputWrap: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 14, borderWidth: 1, borderColor: "#D5DBEA", borderRadius: 11, backgroundColor: "#FFFFFF", shadowColor: "#16305C", shadowOpacity: 0.035, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  input: { flex: 1, minWidth: 0, height: 50, paddingHorizontal: 0, borderWidth: 0, backgroundColor: "transparent", color: "#142D55", fontSize: 15 },
  phoneInputWrap: { minHeight: 51, flexDirection: "row", alignItems: "center", overflow: "hidden", borderWidth: 1, borderColor: "#D5DBEA", borderRadius: 11, backgroundColor: "#FFFFFF", shadowColor: "#16305C", shadowOpacity: 0.035, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  countryCode: { height: 50, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderRightWidth: 1, borderRightColor: "#D5DBEA" },
  countryCodeText: { color: "#183966", fontSize: 14, fontWeight: "600" },
  phoneInput: { flex: 1, minWidth: 0, height: 50, paddingHorizontal: 13, color: "#142D55", fontSize: 14 },
  phoneIcon: { width: 42, height: 50, alignItems: "center", justifyContent: "center", borderLeftWidth: 1, borderLeftColor: "#D5DBEA" },
  eyeButton: { width: 35, height: 46, alignItems: "center", justifyContent: "center" },
  button: { minHeight: 54, marginTop: 18, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: "#376BE0", shadowColor: "#3569DF", shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  phoneButton: { marginHorizontal: 5, marginTop: 16 },
  buttonText: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  signInLink: { alignSelf: "center", marginTop: 16, paddingHorizontal: 4, paddingVertical: 2 },
  signInText: { color: "#3974E7", fontSize: 12, fontWeight: "700", textAlign: "center" },
  signInStrong: { fontWeight: "900" },
  disabled: { opacity: 0.65 },
  devCode: { alignItems: "center", marginTop: 5, padding: 12, borderRadius: 10, backgroundColor: "#FFF4D8" },
  devCodeLabel: { color: "#73520A", fontSize: 12, fontWeight: "700" },
  devCodeValue: { marginTop: 3, color: "#4F3B0A", fontSize: 23, fontWeight: "900", letterSpacing: 4 },
  timer: { marginTop: 9, color: "#667085", fontSize: 12 },
  textAction: { alignSelf: "center", marginTop: 15, padding: 5 },
  actionText: { color: "#3974E7", fontSize: 13, fontWeight: "700" },
  actionDisabled: { color: "#98A2B3" },
  fieldError: { marginTop: 6, color: "#B42318", fontSize: 12 },
  error: { marginTop: 12, color: "#B42318", fontSize: 13 },
  notice: { marginTop: 12, color: "#15803D", fontSize: 13, lineHeight: 19 },
  footer: { marginTop: 15, color: "#6A7892", fontSize: 12, textAlign: "center" },
});
