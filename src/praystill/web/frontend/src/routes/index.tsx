import { createFileRoute } from "@tanstack/react-router";
import { App } from "../App";
import { server } from "../lib/backend";
import { SignedIn } from "../screens/SignedIn";

export const Route = createFileRoute("/")({
  component: Index,
});

function Index() {
  return (
    <SignedIn>
      <App
        backend={server}
        startAt={new Date().getHours() < 15 ? "morning" : "evening"}
        shortSilences={false}
        live
      />
    </SignedIn>
  );
}
