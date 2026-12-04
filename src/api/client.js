import axios from "axios";

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;
axios.defaults.xsrfCookieName = "csrftoken";
axios.defaults.xsrfHeaderName = "X-CSRFToken";

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, 
  headers: {
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest",
  },
});

// Signal successful requests from the main application API client too.
api.interceptors.response.use((response) => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("pos-api-reachable"));
  }
  return response;
});
