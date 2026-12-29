import { Screen } from "../Wall";
import { quotes } from "../content";
import { Button, Note, Top } from "../ui";

/** The wall before anyone is signed in. */
export function SignIn({
  refused = false,
  unavailable = false,
  onSignIn,
}: {
  /** The account that just signed in is not on the list. */
  refused?: boolean;
  /** The server could not be reached. */
  unavailable?: boolean;
  onSignIn?: () => void;
}) {
  const quote = quotes.morning;
  return (
    <Screen light={{ hour: 7.2 }}>
      <Top left="Praystill" />
      <p className="mt-[72px] max-w-[285px] text-[24px] font-light leading-[1.32] wide:max-w-[720px] wide:text-[44px] wide:leading-[1.2]">
        {quote.text}
      </p>
      <p className="mt-3 text-[15px] text-dim">{quote.ref}</p>
      <div className="space flex-1" />
      {refused && (
        <Note alert>
          That account is not on the list yet. Ask whoever invited you to add your email address.
        </Note>
      )}
      {unavailable && <Note alert>Praystill could not be reached. Try again in a moment.</Note>}
      <div className="mt-4">
        <Button onClick={onSignIn}>Sign in</Button>
      </div>
    </Screen>
  );
}
