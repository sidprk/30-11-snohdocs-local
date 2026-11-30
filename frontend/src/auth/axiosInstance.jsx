// import axios from "axios";

// // Base URL of your API
// const API_URL = "http://localhost:3005"; // change according to your backend

// // Access token storage (you can also use Redux or context)
// let accessToken = null;

// // Function to set access token after login
// export const setAccessToken = (token) => {
//   accessToken = token;
// };

// // Create Axios instance
// const axiosInstance = axios.create({
//   baseURL: API_URL,
//   withCredentials: true, // important for cookies (refresh token)
// });

// // Request interceptor → attach access token
// axiosInstance.interceptors.request.use(
//   (config) => {
//     if (accessToken) {
//       config.headers["Authorization"] = `Bearer ${accessToken}`;
//     }
//     return config;
//   },
//   (error) => Promise.reject(error)
// );

// // Response interceptor → refresh access token on 401
// axiosInstance.interceptors.response.use(
//   (response) => response,
//   async (error) => {
//     const originalRequest = error.config;

//     if (error.response && error.response.status === 401 && !originalRequest._retry) {
//       originalRequest._retry = true;

//       try {
//         // Call refresh-token endpoint
//         const res = await axios.post(`${API_URL}/refresh-token`, {}, { withCredentials: true });
//         const newAccessToken = res.data.token;

//         // Update local accessToken variable
//         accessToken = newAccessToken;

//         // Retry original request with new access token
//         originalRequest.headers["Authorization"] = `Bearer ${newAccessToken}`;
//         return axiosInstance(originalRequest);

//       } catch (err) {
//         console.error("Refresh token expired or invalid", err);
//         // Optionally: logout user here
//       }
//     }

//     return Promise.reject(error);
//   }
// );

// export default axiosInstance;




import axios from "axios";
import { jwtDecode } from "jwt-decode";

// const TENANT_URL= process.env.REACT_APP_TENANT;



// Base URL
const API_URL = process.env.REACT_APP_API_URL; // change for production

// Access token storage
let accessToken = localStorage.getItem("token") || null;

// Function to set access token after login
export const setAccessToken = (token) => {
  
  accessToken = token;

  const decoded = jwtDecode(token);
  console.log('Decoded token  from axiosInstance' , decoded);
  
  localStorage.setItem("token", token);

  // 🔥 Dispatch custom event to notify all components to re-render with updated credentials
  window.dispatchEvent(new Event("tokenUpdated"));
};

// Function to clear access token on logout
export const clearAccessToken = () => {
  accessToken = null;
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  localStorage.removeItem("hasShownGreeting");
  window.location.replace("/");
};

// Create Axios instance
const axiosInstance = axios.create({
  baseURL: API_URL,
  withCredentials: true, // important for refresh token cookie
});

// Request interceptor → attach access token
axiosInstance.interceptors.request.use(
  (config) => {
    // If request already has explicit Authorization header (e.g. share token), preserve it
    if (!config.headers["Authorization"]) {
      let token = accessToken || localStorage.getItem("token");
      // Fallback to URL query token if user is viewing an external link / editor
      if (!token && typeof window !== "undefined") {
        try {
          const qs = new URLSearchParams(window.location.search);
          const qToken = qs.get("token");
          if (qToken) token = qToken;
        } catch (e) {}
      }

      if (token) {
        config.headers["Authorization"] = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// State for queuing concurrent requests during token refresh
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });

  failedQueue = [];
};

// Response interceptor → refresh access token on 401
axiosInstance.interceptors.response.use(
  (response) => {
    // Check if backend sent an updated token in response headers
    const newToken = response.headers["x-new-token"];
    if (newToken) {
      console.log("[Axios Interceptor] Found new token in header, updating token:", newToken);
      setAccessToken(newToken);
    }
    return response;
  },
  async (error) => {
    const originalRequest = error.config;

    // Check if it is a request that should not trigger token refresh
    // For example, if it's the login endpoint, logout endpoint, or the refresh-token endpoint itself.
    const isAuthRequest = originalRequest.url && (
      originalRequest.url.includes("/api/auth/login") || 
      originalRequest.url.includes("/api/auth/refresh-token") ||
      originalRequest.url.includes("/api/auth/logout")
    );

    // Prevent infinite loops and don't try to refresh on auth routes
    if ((error.response?.status === 401 || error.response?.status === 403) && !originalRequest._retry && !isAuthRequest) {
      
      if (isRefreshing) {
        // If refreshing is already in progress, queue this request
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers["Authorization"] = `Bearer ${token}`;
            return axiosInstance(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        console.log("[Axios Interceptor] Initiating token refresh...");
        // Call refresh-token endpoint
        const res = await axios.post(`${API_URL}/api/auth/refresh-token`, {}, { withCredentials: true });
        const newAccessToken = res.data.token;

        // Update local access token
        setAccessToken(newAccessToken);

        // Process all queued requests with the new token
        processQueue(null, newAccessToken);

        // Retry original request with new token
        originalRequest.headers["Authorization"] = `Bearer ${newAccessToken}`;
        return axiosInstance(originalRequest);

      } catch (err) {
        console.error("[Axios Interceptor] Refresh token expired or invalid", err);
        processQueue(err, null);

        // Check if user is on an external share viewer / editor link
        const isExternalShareView =
          typeof window !== "undefined" &&
          (window.location.pathname.includes("/document-viewer") ||
            window.location.pathname.includes("/shared-folder-viewer") ||
            (window.location.pathname.includes("/editor") && window.location.search.includes("token=")));

        // Auto logout only for logged-in regular users on authenticated app routes
        if (!isExternalShareView && localStorage.getItem("token")) {
          clearAccessToken();
        }
        return Promise.reject(err);
      } finally {
        isRefreshing = false;
      }
    }

    // Optional: show error notification
    // e.g., toast.error(error.response?.data?.message || "Something went wrong");
    return Promise.reject(error);
  }
);

export default axiosInstance;

