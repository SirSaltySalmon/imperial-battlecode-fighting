import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/ibm-plex-sans/wght.css";
import "@fontsource/ibm-plex-mono/400.css";
import { App } from "./app/App";
import { readOptions } from "./app/live";
import "./style.css";
import "./stage/stage.css";
import "./panels/panels.css";

// `?theme=dark|light` overrides the system setting (style.css reads `data-theme`).
const { theme } = readOptions(location.search);
if (theme) document.documentElement.dataset.theme = theme;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
