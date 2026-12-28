import { createFileRoute } from "@tanstack/react-router";
import { App } from "../App";
import { Phone } from "../ui";

export const Route = createFileRoute("/")({
  component: Index,
});

function Index() {
  return (
    <Phone>
      <App
        startAt={new Date().getHours() < 15 ? "morning" : "evening"}
        shortSilences={false}
        live
      />
    </Phone>
  );
}
