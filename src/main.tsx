// import { scan } from "react-scan"; // Enable for performance profiling
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import AppProvider from "./components/AppProvider";
import "./index.css";
import * as Sentry from "@sentry/react";
import { minimalSentryError } from "./lib/sentryPrivacy";
import { initLogCapture } from "./lib/logExporter";
import { initializeUpdateChecker } from "./lib/updater";
// Initialize log capturing
initLogCapture();

// Initialize update checker
initializeUpdateChecker();

// import { scan } from "react-scan";
// scan({ // Enable for performance profiling
//   enabled: true,
// });

// Error reporting is opt-in via an explicitly configured DSN. Do not collect
// session replay, traces, breadcrumbs or raw exception content from review data.
const sentryDsn = import.meta.env.VITE_SENTRY_DSN?.trim();
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    // SDK v11 defaults to richer collection; explicitly reject every category.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    tracesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    defaultIntegrations: false,
    integrations: [Sentry.globalHandlersIntegration()],
    sendClientReports: false,
    environment: import.meta.env.MODE,
    beforeBreadcrumb: () => null,
    beforeSend: (event) => minimalSentryError(event, window.location.href),
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </React.StrictMode>,
);
