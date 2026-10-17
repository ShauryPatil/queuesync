export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

export const startLogin = () => {
  if (window.location.pathname !== "/sign-in") {
    window.location.assign("/sign-in");
  }
};
