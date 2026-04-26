import { createFileRoute } from "@tanstack/react-router";
import { SailingGame } from "@/components/SailingGame";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Beam Reach — Sailing Trainer" },
      {
        name: "description",
        content:
          "A minimalist 2D sailing simulator. Learn to maintain a beam reach and trim your sail as the wind shifts.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  return <SailingGame />;
}
