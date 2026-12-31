import { Outlet, Link, createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import { useEffect } from "react";

import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Sail Away · Learn to sail through play" },
      { name: "description", content: "An interactive 2D sailing simulator. Navigate a course, trim your sails, and learn the physics of wind: tacking, heeling, and points of sail. Free, runs in your browser." },
      { name: "author", content: "Martina Pérez" },
      { property: "og:title", content: "Sail Away · Learn to sail through play" },
      { property: "og:description", content: "An interactive 2D sailing simulator. Navigate a course, trim your sails, and learn the physics of wind: tacking, heeling, and points of sail. Free, runs in your browser." },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "https://sailaway.martinaperez.com/og-image.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@martinabrel" },
      { name: "twitter:title", content: "Sail Away · Learn to sail through play" },
      { name: "twitter:description", content: "An interactive 2D sailing simulator. Navigate a course, trim your sails, and learn the physics of wind: tacking, heeling, and points of sail. Free, runs in your browser." },
      { name: "twitter:image", content: "https://sailaway.martinaperez.com/og-image.png" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico" },
      { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16.png" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  useEffect(() => {
    import("posthog-js").then(({ default: posthog }) => {
      posthog.init("phc_zykwgNktQvAZHkSzR49nwYNjXikAYLmu9wh95gUv7pc5", {
        api_host: "https://us.i.posthog.com",
        opt_out_capturing_by_default: (() => {
          // Not counted: local and Lovable preview hosts, and any browser where the owner
          // visited once with ?notrack=1 (?track=1 undoes it).
          if (typeof window === "undefined") return true;
          try {
            const q = new URLSearchParams(window.location.search);
            if (q.get("notrack") === "1") window.localStorage.setItem("notrack", "1");
            if (q.get("track") === "1") window.localStorage.removeItem("notrack");
            return /^(localhost|127\.0\.0\.1)$|lovable(project)?\.(app|com)$/.test(window.location.hostname) || window.localStorage.getItem("notrack") === "1";
          } catch {
            return false;
          }
        })(),
        person_profiles: "always",
        capture_pageview: true,
        capture_pageleave: true,
        autocapture: true,
        enable_heatmaps: true,
        capture_performance: { web_vitals: true },
      });
    });
  }, []);

  return <Outlet />;
}
