import { createFileRoute } from "@tanstack/react-router";
import { App } from "../App";
import { guestServer, server } from "../lib/backend";
import { SignedIn } from "../screens/SignedIn";

export const Route = createFileRoute("/")({
  component: Index,
});

function Index() {
  const common = {
    startAt: new Date().getHours() < 15 ? ("morning" as const) : ("evening" as const),
    shortSilences: false,
    live: true,
  };
  return (
    <SignedIn guest={(guest) => <App backend={guestServer} guest={guest} {...common} />}>
      <App backend={server} {...common} />
    </SignedIn>
  );
}
