import { createBrowserRouter } from "react-router-dom";
import ErrorPage from "./features/shared/pages/ErrorPage";
import {
  ProtectedLayoutRoute,
  ListenRoute,
  InsightsRoute,
  HistoryRoute,
  SettingsRoute,
  LoginRoute,
  RegisterRoute,
  PrivacyRoute,
} from "./app.routes.jsx";

const router = createBrowserRouter([
  {
    path: "/",
    element: <ProtectedLayoutRoute />,
    errorElement: <ErrorPage />,
    children: [
      {
        index: true,
        element: <ListenRoute />,
      },
      {
        path: "insights",
        element: <InsightsRoute />,
      },
      {
        path: "history",
        element: <HistoryRoute />,
      },
      {
        path: "settings",
        element: <SettingsRoute />,
      },
    ],
  },
  {
    path: "/login",
    element: <LoginRoute />,
  },
  {
    path: "/register",
    element: <RegisterRoute />,
  },
  {
    path: "/privacy",
    element: <PrivacyRoute />,
  },
  {
    path: "*",
    element: <ErrorPage />,
  },
]);

export default router;
