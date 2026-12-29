import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Screen } from "../Wall";
import type { Voice } from "../content";
import type { Backend, Me, Prayer } from "../lib/backend";
import { Bar, BarButton, Button, Choice, Heading, Note, Top } from "../ui";

const voices: [Voice, string][] = [
  ["female", "woman"],
  ["male", "man"],
];

/** Who reads to you, your OpenRouter key, and signing out. */
export function SettingsScreen({
  backend,
  me,
  onBack,
  onAgents,
}: { backend: Backend; me?: Me; onBack?: () => void; onAgents?: () => void }) {
  const queryClient = useQueryClient();
  const [key, setKey] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["me"], exact: true });
  const voice = useMutation({ mutationFn: backend.setVoice, onSettled: refresh });
  const save = useMutation({
    mutationFn: backend.saveKey,
    onSuccess: () => setKey(""),
    onSettled: refresh,
  });
  const remove = useMutation({ mutationFn: backend.removeKey, onSettled: refresh });
  const signOut = useMutation({
    mutationFn: backend.signOut,
    onSettled: () => window.location.assign("/"),
  });
  // Show the choice being saved, then whatever the server confirms.
  const shownVoice = voice.isPending ? voice.variables : me?.voice;

  return (
    <Screen light={{ hour: 11 }}>
      <Top left="Settings" right={me?.email} />
      <Heading>How you pray</Heading>
      <div className="space flex-1" />

      <Choice
        label="Reader"
        options={voices}
        value={shownVoice ?? "female"}
        onChange={(v) => voice.mutate(v)}
      />
      {voice.isError && <Note alert>The reader was not changed. Try again.</Note>}

      <div className="mt-6 border-t border-rule pt-3">
        <p className="text-[15px] text-dim">OpenRouter key</p>
        {me?.model_key_hint ? (
          <div className="flex min-h-[46px] items-center justify-between">
            <span className="text-[17px]">ends in {me.model_key_hint}</span>
            <button
              type="button"
              className="min-h-[44px] text-[16px] underline underline-offset-4"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? "Removing…" : "Remove"}
            </button>
          </div>
        ) : (
          <form
            className="mt-1 flex items-center gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim()) save.mutate(key.trim());
            }}
          >
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label="OpenRouter key"
              placeholder="sk-or-…"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              disabled={!me?.keys_enabled}
              className="min-h-[46px] min-w-0 flex-1 border-b border-current bg-transparent text-[17px] placeholder:text-dim focus:outline-none"
            />
            <button
              type="submit"
              disabled={!key.trim() || save.isPending}
              className="min-h-[44px] text-[16px] underline underline-offset-4 disabled:text-dim disabled:no-underline"
            >
              {save.isPending ? "Checking…" : "Save"}
            </button>
          </form>
        )}
        <Note>
          {me?.keys_enabled === false
            ? "This server cannot store keys yet."
            : "A new passage is recorded once with the key of whoever chooses it first. Your key is stored encrypted and never shown again."}
        </Note>
        {save.isError && <Note alert>{save.error.message}</Note>}
        {remove.isError && <Note alert>The key was not removed. Try again.</Note>}
      </div>

      <button
        type="button"
        onClick={onAgents}
        className="group mt-6 flex min-h-[46px] w-full items-center justify-between border-t border-rule text-left"
      >
        <span className="text-[17px] underline-offset-[6px] group-hover:underline">Agents</span>
        <span className="text-[15px] text-dim">the companion and outside apps</span>
      </button>

      <div className="mt-6">
        <Button onClick={() => signOut.mutate()} disabled={signOut.isPending}>
          {signOut.isPending ? "Signing out…" : "Sign out"}
        </Button>
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

const PRACTICE = { lectio: "Lectio divina", word: "Contemplative prayer", examen: "Examen" };

function when(prayer: Prayer) {
  const d = new Date(prayer.ended_at);
  const day = d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const at = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
  return `${day}, ${at}`;
}

/** The prayers you have prayed, newest first. */
export function History({ backend, onBack }: { backend: Backend; onBack?: () => void }) {
  const prayers = useQuery({ queryKey: ["prayers"], queryFn: backend.prayers });
  return (
    <Screen light={{ hour: 17 }}>
      <Top left="Your prayers" />
      <Heading>What you have prayed</Heading>
      <div className="space -mx-8 mt-6 min-h-0 flex-1 overflow-y-auto px-8 wide:mx-0 wide:max-w-[640px] wide:px-0">
        {prayers.isPending && <Note>Loading…</Note>}
        {prayers.isError && <Note alert>Your prayers could not be loaded.</Note>}
        {prayers.data?.length === 0 && <Note>Nothing yet. Your prayers will be kept here.</Note>}
        <ol>
          {prayers.data?.map((p) => (
            <li key={p.id} className="border-t border-rule py-3">
              <p className="flex items-baseline justify-between gap-3">
                <span className="text-[19px] font-light">
                  {p.practice === "lectio"
                    ? p.reference
                    : p.practice === "word"
                      ? `${PRACTICE.word}: ${p.word}`
                      : PRACTICE.examen}
                </span>
                <span className="shrink-0 text-[14px] text-dim">
                  {p.completed ? `${p.minutes} min` : "ended early"}
                </span>
              </p>
              <p className="text-[14px] text-dim">{when(p)}</p>
              {p.kept_phrase && <p className="mt-1 text-[16px] leading-snug">{p.kept_phrase}</p>}
            </li>
          ))}
        </ol>
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}
