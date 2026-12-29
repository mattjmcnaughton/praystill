import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError, readSession } from "../lib/api";
import { Page } from "../ui";
import { SignIn } from "./SignIn";

/** `children` for a signed-in person; anyone else signs in first, then lands on `returnTo`. */
export function SignedIn({ returnTo, children }: { returnTo?: string; children: ReactNode }) {
  // Loads the CSRF token every write sends, and says whether anyone is signed in.
  const session = useQuery({ queryKey: ["session"], queryFn: readSession, retry: false });
  const signedOut = session.error instanceof ApiError && session.error.status === 401;
  const login = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : "";
  return (
    <Page>
      {session.isSuccess ? (
        children
      ) : session.isError ? (
        <SignIn
          refused={new URLSearchParams(location.search).has("refused")}
          unavailable={!signedOut}
          onSignIn={() => location.assign(`/api/auth/login${login}`)}
        />
      ) : null}
    </Page>
  );
}
