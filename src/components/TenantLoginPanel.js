import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { Eye, EyeOff } from "lucide-react-native";
import {
  requestTenantOtp,
  resendTenantOtp,
  resetTenantPassword,
  setupTenantCredentials,
  tenantPasswordLogin,
  verifyTenantOtp,
} from "../api/tenantAuthApi";
import { saveTenantAuthToken } from "../storage/tenantAuthStorage";
import { colors } from "../theme/colors";

const TIMER_TICK_MS = 1000;
const digitsOnly = (value) => String(value || "").replace(/\D/g, "");
const formatTimer = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
const PASSWORD_STRENGTH_ERROR = "Password is too short. Use special characters, lowercase and uppercase letters.";
function getPasswordStrengthError(value) {
  const password = String(value || "");
  return password.length >= 8 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /[^A-Za-z0-9\s]/.test(password)
    ? ""
    : PASSWORD_STRENGTH_ERROR;
}

function PasswordField({ styles, label, value, onChangeText, placeholder = "Enter password", showPassword, onTogglePassword }) {
  return <>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.inputWrap}>
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.muted} autoCapitalize="none" secureTextEntry={!showPassword} style={styles.input} />
      <Pressable onPress={onTogglePassword} style={styles.eyeButton} accessibilityLabel={showPassword ? "Hide password" : "Show password"}>
        {showPassword ? <EyeOff size={19} color={colors.muted} /> : <Eye size={19} color={colors.muted} />}
      </Pressable>
    </View>
  </>;
}

export default function TenantLoginPanel({ styles, onSignedIn }) {
  const [stage, setStage] = useState("login");
  const [purpose, setPurpose] = useState("credential_setup");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [devCode, setDevCode] = useState("");
  const [proofToken, setProofToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const codeSeconds = challenge?.codeExpiresAt ? Math.max(0, Math.ceil((new Date(challenge.codeExpiresAt).getTime() - now) / 1000)) : 0;
  const resendSeconds = challenge?.resendAvailableAt ? Math.max(0, Math.ceil((new Date(challenge.resendAvailableAt).getTime() - now) / 1000)) : 0;
  const attemptsRemaining = Number(challenge?.attemptsRemaining ?? 3);
  const passwordError = password ? getPasswordStrengthError(password) : "";
  const confirmPasswordError = confirmPassword && password !== confirmPassword ? "Password does not match." : "";

  useEffect(() => {
    if (stage !== "otp") return undefined;
    const timer = setInterval(() => setNow(Date.now()), TIMER_TICK_MS);
    return () => clearInterval(timer);
  }, [stage]);

  function beginOtp(nextPurpose) {
    setPurpose(nextPurpose);
    setStage("phone");
    setPhone("");
    setChallenge(null);
    setOtp("");
    setDevCode("");
    setError("");
    setNotice("");
  }

  async function submitLogin() {
    if (!loginId.trim() || !password) {
      setError("Enter your username and password.");
      return;
    }
    try {
      setBusy(true); setError(""); setNotice("");
      const data = await tenantPasswordLogin(loginId.trim(), password);
      if (!data?.token) throw new Error("The server did not return a tenant sign-in token.");
      await saveTenantAuthToken(data.token);
      onSignedIn?.();
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to sign in.");
    } finally { setBusy(false); }
  }

  async function submitOtpRequest() {
    const phoneValue = digitsOnly(phone).slice(-10);
    if (!/^[6-9]\d{9}$/.test(phoneValue)) {
      setError("Enter a valid 10-digit mobile number.");
      return;
    }
    try {
      setBusy(true); setError(""); setNotice(""); setDevCode("");
      const data = await requestTenantOtp(phoneValue, purpose);
      if (!data?.otpId) {
        setError(data.message || "A verification code could not be requested.");
        return;
      }
      setChallenge({ ...data, phone: phoneValue, purpose });
      setOtp(""); setNow(Date.now()); setStage("otp");
      if (data.devCode) setDevCode(String(data.devCode));
      setNotice(data.devCode ? "Your verification code is ready below." : "OTP sent. Please check your messages.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to request an OTP.");
    } finally { setBusy(false); }
  }

  async function resendCode() {
    if (!challenge || resendSeconds > 0 || busy) return;
    try {
      setBusy(true); setError(""); setDevCode("");
      const data = await resendTenantOtp(challenge.phone, challenge.otpId, purpose, Number(challenge.resendCount || 0) >= 2);
      setChallenge({ ...data, phone: challenge.phone, purpose });
      setOtp(""); setNow(Date.now());
      if (data.devCode) setDevCode(String(data.devCode));
      setNotice("A new verification code has been sent.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to resend the OTP.");
      if (err.response?.data?.otpId) setChallenge((current) => ({ ...current, ...err.response.data }));
    } finally { setBusy(false); }
  }

  async function verifyCode() {
    const code = digitsOnly(otp);
    if (code.length !== 6) return setError("Enter the 6-digit OTP.");
    if (!challenge || codeSeconds <= 0 || attemptsRemaining <= 0) return;
    try {
      setBusy(true); setError(""); setNotice("");
      const data = await verifyTenantOtp(challenge.phone, challenge.otpId, code);
      setChallenge(null); setDevCode("");
      if (data.token) {
        await saveTenantAuthToken(data.token);
        onSignedIn?.();
      } else if (data.setupToken) {
        setProofToken(data.setupToken); setStage("setup");
      } else if (data.resetToken) {
        setProofToken(data.resetToken); setStage("reset");
      } else {
        setError("OTP verified, but the next step could not be opened. Please try again.");
      }
    } catch (err) {
      setError(err.response?.data?.message || "Invalid or expired OTP.");
      if (err.response?.data?.attemptsRemaining !== undefined) setChallenge((current) => ({ ...current, ...err.response.data }));
    } finally { setBusy(false); }
  }

  async function saveCredentials() {
    if (stage === "setup" && !/^[a-z0-9][a-z0-9._@+-]{2,79}$/i.test(loginId.trim())) {
      setError("Enter a username or email with at least 3 characters.");
      return;
    }
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (confirmPasswordError) {
      setError(confirmPasswordError);
      return;
    }
    try {
      setBusy(true); setError(""); setNotice("");
      const result = stage === "setup"
        ? await setupTenantCredentials(proofToken, loginId.trim(), password)
        : await resetTenantPassword(proofToken, password);
      setStage("login"); setProofToken(""); setPassword(""); setConfirmPassword("");
      setNotice(result.message || "Password saved. Sign in with your new credentials.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save your password.");
    } finally { setBusy(false); }
  }

  const heading = stage === "login" ? "Tenant Login"
    : stage === "phone" ? (purpose === "password_reset" ? "Reset tenant password" : "Tenant sign up")
      : stage === "otp" ? "Verify mobile number"
        : stage === "setup" ? "Create tenant sign-in" : "Set a new password";

  return <>
    <Text style={styles.title}>{heading}</Text>
    {stage === "login" ? <>
      <Text style={styles.subtitle}>Sign in with your username and password.</Text>
      <Text style={styles.label}>Username or email</Text>
      <View style={styles.inputWrap}><TextInput value={loginId} onChangeText={setLoginId} placeholder="Username or email" placeholderTextColor={colors.muted} autoCapitalize="none" autoComplete="username" style={styles.input} /></View>
      <PasswordField styles={styles} label="Password" value={password} onChangeText={setPassword} showPassword={showPassword} onTogglePassword={() => setShowPassword((visible) => !visible)} />
      <Pressable onPress={() => beginOtp("password_reset")} style={styles.forgotLink}><Text style={styles.linkText}>Forgot password?</Text></Pressable>
      <Pressable onPress={submitLogin} disabled={busy} style={[styles.button, busy && styles.buttonDisabled]}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Tenant Login</Text>}
      </Pressable>
      <Pressable onPress={() => beginOtp("credential_setup")} style={styles.secondaryLink}><Text style={styles.secondaryLinkText}>First time? Verify mobile</Text></Pressable>
    </> : null}

    {stage === "phone" ? <>
      <Text style={styles.subtitle}>{purpose === "password_reset" ? "Verify your registered mobile to reset your password." : "Verify your registered mobile to set up your tenant sign-in."}</Text>
      <Text style={styles.label}>Mobile number</Text>
      <View style={styles.inputWrap}><Text style={styles.countryCode}>+91</Text><TextInput value={phone} onChangeText={(value) => setPhone(digitsOnly(value).slice(-10))} placeholder="10-digit mobile number" placeholderTextColor={colors.muted} keyboardType="phone-pad" maxLength={10} style={styles.input} /></View>
      <Pressable onPress={submitOtpRequest} disabled={busy} style={[styles.button, busy && styles.buttonDisabled]}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Send OTP</Text>}
      </Pressable>
      <Pressable onPress={() => { setStage("login"); setError(""); setNotice(""); }} style={styles.secondaryLink}><Text style={styles.secondaryLinkText}>Back to tenant sign in</Text></Pressable>
    </> : null}

    {stage === "otp" ? <>
      <Text style={styles.subtitle}>Enter the 6-digit code sent to {challenge?.phone}. Expires in {formatTimer(codeSeconds)}.</Text>
      {devCode ? <View style={styles.devCode}><Text style={styles.devCodeText}>Development OTP: <Text style={styles.devCodeValue}>{devCode}</Text></Text></View> : null}
      <Text style={styles.label}>Verification code</Text>
      <View style={styles.inputWrap}><TextInput value={otp} onChangeText={(value) => setOtp(digitsOnly(value).slice(0, 6))} placeholder="6-digit OTP" placeholderTextColor={colors.muted} keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} style={styles.input} /></View>
      {attemptsRemaining < 3 ? <Text style={styles.hint}>{attemptsRemaining} attempts remaining</Text> : null}
      <Pressable onPress={verifyCode} disabled={busy || attemptsRemaining <= 0 || codeSeconds <= 0} style={[styles.button, (busy || attemptsRemaining <= 0 || codeSeconds <= 0) && styles.buttonDisabled]}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Verify OTP</Text>}
      </Pressable>
      <View style={styles.otpActions}>
        <Pressable onPress={resendCode} disabled={busy || resendSeconds > 0}><Text style={[styles.secondaryLinkText, (busy || resendSeconds > 0) && styles.disabledLink]}>{resendSeconds > 0 ? `Resend in ${formatTimer(resendSeconds)}` : "Resend OTP"}</Text></Pressable>
        <Pressable onPress={() => beginOtp(purpose)}><Text style={styles.secondaryLinkText}>Use another number</Text></Pressable>
      </View>
    </> : null}

    {(stage === "setup" || stage === "reset") ? <>
      <Text style={styles.subtitle}>{stage === "setup" ? "Choose a username and password for your tenant account." : "Choose a new password for your tenant account."}</Text>
      {stage === "setup" ? <><Text style={styles.label}>Username or email</Text><View style={styles.inputWrap}><TextInput value={loginId} onChangeText={setLoginId} placeholder="Username or email" placeholderTextColor={colors.muted} autoCapitalize="none" autoComplete="username" style={styles.input} /></View></> : null}
      <PasswordField styles={styles} label={stage === "setup" ? "Create password" : "New password"} value={password} onChangeText={setPassword} placeholder="At least 8 characters" showPassword={showPassword} onTogglePassword={() => setShowPassword((visible) => !visible)} />
      {passwordError ? <Text style={styles.fieldError}>{passwordError}</Text> : null}
      <View style={styles.formGap} />
      <PasswordField styles={styles} label="Confirm password" value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Confirm password" showPassword={showPassword} onTogglePassword={() => setShowPassword((visible) => !visible)} />
      {confirmPasswordError ? <Text style={styles.fieldError}>{confirmPasswordError}</Text> : null}
      <Pressable onPress={saveCredentials} disabled={busy} style={[styles.button, busy && styles.buttonDisabled]}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{stage === "setup" ? "Save and continue" : "Reset password"}</Text>}
      </Pressable>
      <Pressable onPress={() => { setStage("login"); setProofToken(""); setError(""); setNotice(""); }} style={styles.secondaryLink}><Text style={styles.secondaryLinkText}>Back to tenant sign in</Text></Pressable>
    </> : null}

    {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    {notice ? <Text style={styles.notice}>{notice}</Text> : null}
  </>;
}
