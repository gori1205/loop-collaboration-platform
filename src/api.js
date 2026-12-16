
const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, "")}/api`
  : "/api";

export const setToken = (token) => {
  if (token) {
    localStorage.setItem("loop_token", token);
  } else {
    localStorage.removeItem("loop_token");
  }
};

export const getToken = () => {
  return localStorage.getItem("loop_token");
};

export async function api(path, options = {}) {
  const token = getToken();

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
      ...(token
        ? { Authorization: `Bearer ${token}` }
        : {})
    }
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("Server returned an invalid response.");
  }

  if (response.status === 401) {
    setToken(null);
    localStorage.removeItem("loop_user");
    throw new Error(
      data.error || "Session expired. Please log in again."
    );
  }

  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }

  return data;
}
