import axios from "axios";
import { API_BASE } from "../../shared/utils/apiBase";

const api = axios.create({
  baseURL: `${API_BASE}/api/auth`,
  withCredentials: true,
});

export const register = async (userData) => {
  const { data } = await api.post("/register", userData);
  return data;
};

export const login = async (email, password) => {
  const { data } = await api.post("/login", {
    email,
    password,
  });

  return data;
};

export const getMe = async () => {
  const { data } = await api.get("/get-me");
  return data;
};

export const logout = async () => {
  const { data } = await api.post("/logout");
  return data;
};

export const deleteMe = async (password) => {
  const { data } = await api.delete("/me", { data: { password } });
  return data;
};
