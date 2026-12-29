import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Screen } from "../Wall";
import type { AgentMode, AgentSettings, ApiKey, Backend } from "../lib/backend";
import { Bar, BarButton, Choice, Heading, Note, Top } from "../ui";

const modes: [AgentMode, string][] = [
  ["read_only", "Read only"],
  ["apply_directly", "Apply directly"],
];
const privacy: ["private" | "shared", string][] = [
  ["private", "Private"],
  ["shared", "Shared"],
];

type Which = "agent" | "external";
const WHO = { agent: "The companion", external: "Outside agents" };
const MODE_LINE: Record<Which, Record<AgentMode, string>> = {
  agent: {
    read_only: "The companion reads scripture and answers. It chooses and records nothing.",
    apply_directly:
      "The companion can choose and record passages, change your reader and note a prayer.",
  },
  external: {
    read_only: "Outside agents read scripture and answer. They change nothing.",
    apply_directly: "Outside agents can do what the companion can.",
  },
};

/**
 * What the companion and outside agents may do, whether they may read your
 * prayers, and the apps and keys outside agents connect with. No agent can change these.
 */
export function AgentsScreen({ backend, onBack }: { backend: Backend; onBack?: () => void }) {
  const queryClient = useQueryClient();
  const saved = useQuery({ queryKey: ["agent-settings"], queryFn: backend.agentSettings });
  const change = useMutation({
    mutationFn: backend.setAgentSettings,
    onSuccess: (next) => queryClient.setQueryData(["agent-settings"], next),
  });
  // The choice stays on screen while it saves; a failure shows what the server kept.
  const shown: AgentSettings | undefined =
    saved.data && change.isPending ? { ...saved.data, ...change.variables } : saved.data;

  const section = (which: Which) => {
    if (!shown) return null;
    const mode = shown[which === "agent" ? "agent_mode" : "external_agent_mode"];
    const reads = shown[which === "agent" ? "agent_reads_prayers" : "external_reads_prayers"];
    return (
      <section aria-label={WHO[which]} className="mt-6 first:mt-0">
        <p className="mb-1 text-[15px] text-dim">{WHO[which]}</p>
        <Choice
          label="Mode"
          options={modes}
          value={mode}
          onChange={(v) =>
            change.mutate(which === "agent" ? { agent_mode: v } : { external_agent_mode: v })
          }
        />
        <Note>{MODE_LINE[which][mode]}</Note>
        <div className="mt-3">
          <Choice
            label="Prayers"
            options={privacy}
            value={reads ? "shared" : "private"}
            onChange={(v) =>
              change.mutate(
                which === "agent"
                  ? { agent_reads_prayers: v === "shared" }
                  : { external_reads_prayers: v === "shared" },
              )
            }
          />
        </div>
        <Note>
          {reads
            ? which === "agent"
              ? `The companion reads your prayers and kept phrases, and they go to ${modelName(shown.model)} through OpenRouter with your key.`
              : "Outside agents read your prayers and kept phrases, and send them to whatever model they use."
            : which === "agent"
              ? `Your prayers and kept phrases stay here. Scripture and what you write to the companion go to ${modelName(shown.model)} through OpenRouter.`
              : "Your prayers and kept phrases stay here. Outside agents see only scripture and passages."}
        </Note>
      </section>
    );
  };

  return (
    <Screen light={{ hour: 10.5 }}>
      <Top left="Settings" right="Agents" />
      <Heading>What agents may do</Heading>
      <div className="space min-h-4 flex-1" />
      <div className="-mx-8 min-h-0 overflow-y-auto px-8 pb-8 [mask-image:linear-gradient(#000_calc(100%-2rem),transparent)] wide:mx-0 wide:px-0">
        {saved.isPending && <Note>Loading…</Note>}
        {saved.isError && <Note alert>These settings could not be loaded.</Note>}
        {section("agent")}
        {section("external")}
        {change.isError && <Note alert>That was not changed. Try again.</Note>}
        {shown && <ApiKeys backend={backend} />}
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

/** "anthropic/claude-sonnet-5.5" as "Claude Sonnet 5.5". */
const modelName = (model: string) =>
  (model.split("/").at(-1) ?? model)
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

/** The apps connected through OAuth, and the keys other agents use. A new key is shown once. */
function ApiKeys({ backend }: { backend: Backend }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const keys = useQuery({ queryKey: ["api-keys"], queryFn: backend.apiKeys });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["api-keys"] });
  const create = useMutation({
    mutationFn: backend.createApiKey,
    onSuccess: () => setName(""),
    onSettled: refresh,
  });
  const revoke = useMutation({ mutationFn: backend.revokeApiKey, onSettled: refresh });
  const [copied, setCopied] = useState(false);
  const apps = keys.data?.filter((k) => k.client_host) ?? [];
  const url = <span className="[overflow-wrap:anywhere]">{location.origin}/mcp</span>;

  const listed = (k: ApiKey, from: string, end: string) => (
    <div
      key={k.id}
      className="flex min-h-[46px] items-center justify-between gap-3 border-t border-rule"
    >
      <span className="min-w-0 truncate text-[17px]">
        {k.name} <span className="text-[15px] text-dim">{from}</span>
      </span>
      <button
        type="button"
        className="min-h-[44px] shrink-0 text-[16px] underline underline-offset-4 disabled:text-dim"
        disabled={revoke.isPending && revoke.variables === k.id}
        onClick={() => revoke.mutate(k.id)}
      >
        {end}
      </button>
    </div>
  );

  return (
    <section aria-label="Connected apps and keys" className="mt-6">
      <p className="mb-1 text-[15px] text-dim">Connected apps</p>
      {apps.map((k) => listed(k, `from ${k.client_host}`, "Disconnect"))}
      <div className="border-t border-rule">
        <Note>To connect Claude, add {url} as a custom connector in its settings.</Note>
      </div>
      <p className="mb-1 mt-6 text-[15px] text-dim">Keys for other agents</p>
      {keys.data
        ?.filter((k) => !k.client_host)
        .map((k) => listed(k, `ends in ${k.hint}`, "Revoke"))}
      {create.data && (
        <div className="border-t border-rule py-3">
          <p className="text-[15px] text-dim">
            {create.data.name}: copy it now, it is shown only once.
          </p>
          <code className="mt-1 block select-all break-all text-[15px]">{create.data.key}</code>
          <button
            type="button"
            className="mt-1 min-h-[44px] text-[16px] underline underline-offset-4"
            onClick={() =>
              navigator.clipboard?.writeText(create.data.key).then(() => setCopied(true))
            }
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
      <form
        className="flex items-center gap-3 border-t border-rule"
        onSubmit={(e) => {
          e.preventDefault();
          setCopied(false);
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <input
          aria-label="Name for a new key"
          placeholder="Name, such as Claude Code"
          value={name}
          maxLength={64}
          onChange={(e) => setName(e.target.value)}
          className="min-h-[46px] min-w-0 flex-1 bg-transparent text-[17px] placeholder:text-dim focus:outline-none"
        />
        <button
          type="submit"
          disabled={!name.trim() || create.isPending}
          className="min-h-[44px] shrink-0 text-[16px] underline underline-offset-4 disabled:text-dim disabled:no-underline"
        >
          {create.isPending ? "Creating…" : "Create key"}
        </button>
      </form>
      <Note>
        For an agent that takes a key, such as a script: {url}, with the key as its Bearer token.
      </Note>
      {keys.isError && <Note alert>Your apps and keys could not be loaded.</Note>}
      {create.isError && <Note alert>The key was not created. Try again.</Note>}
      {revoke.isError && <Note alert>That still has access. Try again.</Note>}
    </section>
  );
}
