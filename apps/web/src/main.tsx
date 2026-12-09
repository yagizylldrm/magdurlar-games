import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AppLayout, PublicLayout } from "./components/layout.tsx";
import { RequireAuth } from "./components/require-auth.tsx";
import { LoginPage, RegisterPage } from "./pages/auth.tsx";
import { LandingPage } from "./pages/landing.tsx";
import { NotFoundPage } from "./pages/not-found.tsx";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

/**
 * Public legal documents: `/yasal/...` (Turkish) and `/en/legal/...` (English). The data-request page keeps
 * its address `/veri-talepleri` and is the Turkish "requests" document.
 */
function legalRoutes() {
  const load = (name: "TrLegalDocument" | "EnLegalDocument" | "TrLegalIndex" | "EnLegalIndex") => async () => ({
    Component: (await import("./pages/legal.tsx"))[name],
  });
  return [
    { path: "yasal", lazy: load("TrLegalIndex") },
    { path: "yasal/:slug", lazy: load("TrLegalDocument") },
    { path: "yasal/:slug/:version", lazy: load("TrLegalDocument") },
    { path: "en/legal", lazy: load("EnLegalIndex") },
    { path: "en/legal/:slug", lazy: load("EnLegalDocument") },
    { path: "en/legal/:slug/:version", lazy: load("EnLegalDocument") },
  ];
}

const router = createBrowserRouter([
  {
    Component: PublicLayout,
    children: [
      { index: true, Component: LandingPage },
      { path: "giris", Component: LoginPage },
      { path: "kayit", Component: RegisterPage },
      {
        path: "nasil-oynanir",
        lazy: async () => ({ Component: (await import("./pages/how-to-play.tsx")).HowToPlayPage }),
      },
      {
        path: "veri-talepleri",
        lazy: async () => ({ Component: (await import("./pages/data-requests.tsx")).DataRequestsPage }),
      },
      { path: "yasal/basvuru", element: <Navigate to="/veri-talepleri" replace /> },
      ...legalRoutes(),
    ],
  },
  {
    Component: RequireAuth,
    children: [
      {
        Component: AppLayout,
        children: [
          { path: "oyunlar", lazy: async () => ({ Component: (await import("./pages/games.tsx")).GamesPage }) },
          { path: "lobi", lazy: async () => ({ Component: (await import("./pages/lobby.tsx")).LobbyPage }) },
          { path: "oda/:code", lazy: async () => ({ Component: (await import("./pages/room.tsx")).RoomPage }) },
          { path: "profil", lazy: async () => ({ Component: (await import("./pages/profile.tsx")).ProfilePage }) },
        ],
      },
    ],
  },
  // Local-only design-system showcase; stripped from production builds.
  ...(import.meta.env.DEV
    ? [{ path: "tasarim", lazy: async () => ({ Component: (await import("./pages/design.tsx")).DesignPage }) }]
    : []),
  { Component: PublicLayout, children: [{ path: "*", Component: NotFoundPage }] },
]);

const root = document.getElementById("root");
if (!root) throw new Error("root element missing");
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
