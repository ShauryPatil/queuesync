export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Temporary local demo login. Replace this route with production authentication later.
export const startLogin = () => {
  const currentPath = `${window.location.pathname}${window.location.search}`;
  const redirect = currentPath === "/login" ? "/merchant" : currentPath;
  window.location.href = `/login?redirect=${encodeURIComponent(redirect)}`;
};
