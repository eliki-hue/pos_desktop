import axios from "axios";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
  withCredentials: true, //  important for cookies
});

// A successful API response proves that Django is reachable even when the
// browser's network state never changed (for example, after a backend restart).
api.interceptors.response.use((response) => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("pos-api-reachable"));
  }
  return response;
});
