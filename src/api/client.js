import { create } from "axios";
import { getAuthToken } from "../storage/authStorage";

const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || "https://rentmobile-api.pnminfotech.com/api";

export const api = create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
    "X-Platform": "mobile",
    "X-App-Version": "1.0.0",
  },
});

api.interceptors.request.use(async (config) => {
  const token = await getAuthToken();

  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    delete config.headers["Content-Type"];
    delete config.headers["content-type"];
  }

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});
