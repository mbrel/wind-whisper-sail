import { createFileRoute } from "@tanstack/react-router";
import { SailingGame } from "@/components/SailingGame";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      // Same as __root: this route used to override them with the project's
      // old name ("Beam Reach — Sailing Trainer"), which is what search
      // engines and link previews showed.
      { title: "Sail Away · Learn to sail through play" },
      {
        name: "description",
        content:
          "An interactive 2D sailing simulator. Navigate a course, trim your sails, and learn the physics of wind — tacking, heeling, and points of sail. Free, runs in your browser.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  return <SailingGame />;
}
