import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { App } from "../App";
import { ApiError, readSession } from "../lib/api";
import { server } from "../lib/backend";
import { SignIn } from "../screens/SignIn";
import { Phone } from "../ui";

export const Route = createFileRoute("/")({
  component: Index,
});

function Index() {
  // Loads the CSRF token every write sends, and says whether anyone is signed in.
  const session = useQuery({ queryKey: ["session"], queryFn: readSession, retry: false });
  const signedOut = session.error instanceof ApiError && session.error.status === 401;
  return (
    <Phone>
      {session.isSuccess ? (
        <App
          backend={server}
          startAt={new Date().getHours() < 15 ? "morning" : "evening"}
          shortSilences={false}
          live
        />
      ) : session.isError ? (
        <SignIn
          refused={new URLSearchParams(location.search).has("refused")}
          unavailable={!signedOut}
          onSignIn={() => location.assign("/api/auth/login")}
        />
      ) : null}
    </Phone>
  );
}
