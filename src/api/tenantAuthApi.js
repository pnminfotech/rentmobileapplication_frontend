import axios from "axios";
import { api } from "./client";
import { getTenantAuthToken } from "../storage/tenantAuthStorage";

export const tenantApi = axios.create({
  baseURL: api.defaults.baseURL,
  timeout: 15000,
  headers: { "Content-Type": "application/json", "X-Platform": "mobile" },
});

tenantApi.interceptors.request.use(async (config) => {
  const token = await getTenantAuthToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export async function tenantPasswordLogin(loginId, password) {
  const { data } = await tenantApi.post("/tenant/auth/login", { loginId, password });
  return data;
}

export async function requestTenantOtp(phone, purpose) {
  const { data } = await tenantApi.post("/tenant/auth/request-otp", { phone, purpose });
  return data;
}

export async function resendTenantOtp(phone, otpId, purpose, useRequestEndpoint = false) {
  const path = useRequestEndpoint ? "/tenant/auth/request-otp" : "/tenant/auth/resend-otp";
  const { data } = await tenantApi.post(path, { phone, otpId, purpose });
  return data;
}

export async function verifyTenantOtp(phone, otpId, code) {
  const { data } = await tenantApi.post("/tenant/auth/verify", { phone, otpId, code });
  return data;
}

export async function setupTenantCredentials(setupToken, loginId, password) {
  const { data } = await tenantApi.post("/tenant/auth/setup-credentials", { setupToken, loginId, password });
  return data;
}

export async function resetTenantPassword(resetToken, password) {
  const { data } = await tenantApi.post("/tenant/auth/reset-password", { resetToken, password });
  return data;
}

export async function getTenantMe() {
  const { data } = await tenantApi.get("/tenant/me");
  return data;
}

export async function getTenantRents() {
  const { data } = await tenantApi.get("/tenant/rents");
  return data;
}
