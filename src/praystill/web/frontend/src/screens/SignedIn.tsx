import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError, readSession } from "../lib/api";
import { Page } from "../ui";
import type { Guest } from "./Landing";
import { SignIn } from "./SignIn";

/**
 * `children` for a signed-in person. Anyone else gets `guest`, or signs in first and
 * then lands on `returnTo`.
 */
export function SignedIn({
  returnTo,
  guest,
  children,
}: { returnTo?: string; guest?: (g: Guest) => ReactNode; children: ReactNode }) {
  // Loads the CSRF token every write sends, and says whether anyone is signed in.
  const session = useQuery({ queryKey: ["session"], queryFn: readSession, retry: false });
  const signedOut = session.error instanceof ApiError && session.error.status === 401;
  const login = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : "";
  const asGuest: Guest = {
    refused: new URLSearchParams(location.search).has("refused"),
    onSignIn: () => location.assign(`/api/auth/login${login}`),
  };
  return (
    <Page>
      {session.isSuccess ? (
        children
      ) : signedOut && guest ? (
        guest(asGuest)
      ) : session.isError ? (
        <SignIn {...asGuest} unavailable={!signedOut} />
      ) : null}
    </Page>
  );
}
