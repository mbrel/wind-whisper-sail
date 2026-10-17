import { createFileRoute } from "@tanstack/react-router";
import { SailingGame } from "@/components/SailingGame";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      // Was "Beam Reach — Sailing Trainer" (the project's old name). Kept
      // "beam reach" on purpose: Search Console showed it is the one real
      // search this page appears for ("beam reach", "what is a beam reach").
      { title: "Sail Away · Learn beam reach and the points of sail" },
      {
        name: "description",
        content:
          "Learn what a beam reach is by sailing one. An interactive 2D sailing simulator: read the wind, trim your sail and steer from close-hauled to broad reach.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  return <SailingGame />;
}
