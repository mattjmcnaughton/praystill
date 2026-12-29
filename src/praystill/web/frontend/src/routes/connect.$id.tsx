import { createFileRoute } from "@tanstack/react-router";
import { server } from "../lib/backend";
import { Connect, ConnectRefused } from "../screens/Connect";
import { SignedIn } from "../screens/SignedIn";
import { Page } from "../ui";

/** Where /oauth/authorize sends the browser: a request's ID, or "error" with a code. */
export const Route = createFileRoute("/connect/$id")({
  component: ConnectPage,
});

function ConnectPage() {
  const { id } = Route.useParams();
  if (id === "error") {
    return (
      <Page>
        <ConnectRefused code={new URLSearchParams(location.search).get("code")} />
      </Page>
    );
  }
  return (
    <SignedIn returnTo={`/connect/${id}`}>
      <Connect backend={server} id={id} onLeave={(url) => location.assign(url)} />
    </SignedIn>
  );
}
