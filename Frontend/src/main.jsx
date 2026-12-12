import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { initFrontendSentry } from "./config/sentry";

initFrontendSentry();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
