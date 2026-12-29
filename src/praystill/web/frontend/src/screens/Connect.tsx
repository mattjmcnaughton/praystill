import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { Screen } from "../Wall";
import type { Backend, OAuthRequest } from "../lib/backend";
import { Bar, BarButton, Button, Heading, Note, Top } from "../ui";

/**
 * An app, such as Claude, asks to connect through OAuth: who it is, what it could do, and
 * the person's answer. The app's name and hosts are its own claims, shown only as text.
 */
export function Connect({
  backend,
  id,
  onLeave,
}: {
  backend: Backend;
  id: string;
  /** Go back to the app, with the answer in the URL. */
  onLeave: (url: string) => void;
}) {
  const request = useQuery({
    queryKey: ["oauth-request", id],
    queryFn: () => backend.oauthRequest(id),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (request.isPending) return <Wall>{null}</Wall>;
  if (request.isError) {
    return <Ended title="This request can’t be answered">{request.error.message}</Ended>;
  }
  return <Consent backend={backend} id={id} request={request.data} onLeave={onLeave} />;
}

function Consent({
  backend,
  id,
  request,
  onLeave,
}: { backend: Backend; id: string; request: OAuthRequest; onLeave: (url: string) => void }) {
  const [name, setName] = useState(request.client_name);
  const armed = useArmed();
  const answer = useMutation({
    mutationFn: (as: string | null) => backend.answerOAuth(id, as),
    onSuccess: ({ redirect_to }) => onLeave(redirect_to),
  });
  if (answer.isSuccess) {
    const connected = answer.variables !== null;
    return (
      <Wall>
        <Heading>
          {connected
            ? `${answer.variables} is connected`
            : `${request.client_name} isn’t connected`}
        </Heading>
        <Note>Taking you back to {request.redirect_host}…</Note>
      </Wall>
    );
  }
  return (
    <Wall>
      <Heading>{request.client_name} wants to connect</Heading>
      <div className="space min-h-4 flex-1" />
      <div className="-mx-8 min-h-0 overflow-y-auto px-8 pb-6 [mask-image:linear-gradient(#000_calc(100%-1.5rem),transparent)] wide:mx-0 wide:px-0">
        <dl>
          <Fact term="From">{request.client_host}</Fact>
          <Fact term="Returns to">{request.redirect_host}</Fact>
          <Fact term="Account">{request.email}</Fact>
          <Fact term="It can">
            {request.mode === "read_only"
              ? "Read scripture and your passages. It changes nothing."
              : "Read scripture, choose passages, record them with your OpenRouter key, change your reader and note a prayer."}
          </Fact>
          <Fact term="Prayers">
            {request.reads_prayers
              ? "It can read your prayers and kept phrases."
              : "Your prayers and kept phrases stay private from it."}
          </Fact>
          <label className="flex min-h-[46px] items-center border-t border-rule">
            <span className="w-[92px] shrink-0 text-[15px] text-dim">Name it</span>
            <input
              value={name}
              maxLength={64}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
              className="min-h-[46px] min-w-0 flex-1 bg-transparent text-[17px] font-semibold underline decoration-[1.5px] underline-offset-[6px]"
            />
          </label>
        </dl>
        <Note>Change what it can do, or disconnect it, in Settings under Agents.</Note>
      </div>
      {request.loopback && (
        <Note alert>
          This app runs on a computer. Connect it only if you just started it there yourself.
        </Note>
      )}
      {answer.isError && <Note alert>{answer.error.message}</Note>}
      <div className="mb-3 mt-3">
        <Button
          disabled={!armed || !name.trim() || answer.isPending}
          onClick={() => answer.mutate(name.trim())}
        >
          {answer.isPending && answer.variables !== null ? "Connecting…" : "Connect"}
        </Button>
      </div>
      <Bar>
        <BarButton onClick={() => !answer.isPending && answer.mutate(null)}>
          Don’t connect
        </BarButton>
      </Bar>
    </Wall>
  );
}

const REFUSALS: Record<string, string> = {
  client_not_found: "Praystill couldn’t confirm which app this is, so it wasn’t connected.",
  redirect_not_listed:
    "The app asked to send you somewhere it doesn’t list as its own, so Praystill stopped.",
  busy: "Too many apps have asked to connect this hour. Try again later.",
};

/** A request Praystill refused before asking anyone. An unknown code is never echoed. */
export const ConnectRefused = ({ code }: { code: string | null }) => (
  <Ended title="That app couldn’t connect">
    {(code && REFUSALS[code]) || "The app asked in a way Praystill doesn’t support."}
  </Ended>
);

const Wall = ({ children }: { children: ReactNode }) => (
  <Screen light={{ hour: 10.5 }}>
    <Top left="Praystill" right="Connect an app" />
    {children}
  </Screen>
);

const Ended = ({ title, children }: { title: string; children: ReactNode }) => (
  <Wall>
    <Heading>{title}</Heading>
    <div className="mt-4 max-w-[480px]">
      <Note alert>{children}</Note>
    </div>
    <div className="space flex-1" />
    <Bar>
      <BarButton onClick={() => location.assign("/")}>Open Praystill</BarButton>
    </Bar>
  </Wall>
);

const Fact = ({ term, children }: { term: string; children: ReactNode }) => (
  <div className="flex items-baseline border-t border-rule py-[11px]">
    <dt className="w-[92px] shrink-0 text-[15px] text-dim">{term}</dt>
    <dd className="min-w-0 flex-1 text-[16px] leading-snug [overflow-wrap:anywhere]">{children}</dd>
  </div>
);

/**
 * Whether Connect may be pressed: only once this page has been in front for a moment. Another
 * site can open it in a popup under the pointer, so that a double click's second lands here.
 */
function useArmed(): boolean {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      setArmed(false);
      if (document.hasFocus()) timer = setTimeout(() => setArmed(true), 600);
    };
    update();
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  return armed;
}
