import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Screen } from "../Wall";
import type { Voice } from "../content";
import type { Backend, Me, Prayer, Streak } from "../lib/backend";
import { type PushState, disable, enable, pushState } from "../lib/push";
import { useConfirmedWrite } from "../lib/writes";
import { Bar, BarButton, Button, Choice, Heading, Note, Top } from "../ui";

const voices: [Voice, string][] = [
  ["female", "woman"],
  ["male", "man"],
];

/** Who reads to you, your reminders, your OpenRouter key, and signing out. */
export function SettingsScreen({
  backend,
  me,
  onBack,
  onAgents,
  phone,
}: {
  backend: Backend;
  me?: Me;
  onBack?: () => void;
  onAgents?: () => void;
  /** What this phone can do about reminders; read from the browser when not given. */
  phone?: PushState;
}) {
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

      {me?.push_key && <Reminders backend={backend} me={me} pushKey={me.push_key} phone={phone} />}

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

const MAX_REMINDERS = 3;
// What "Add a time" offers first: morning, evening, midday.
const SUGGESTED = ["07:00", "21:00", "12:00"];
const hhmm = (t: string) => t.slice(0, 5);
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** One reminder time. A phone's wheel or a desktop's fields change it; leaving saves it. */
function ReminderTime({
  at,
  onSave,
  onRemove,
  disabled,
}: {
  at: string;
  onSave: (next: string) => void;
  onRemove: () => void;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState(at);
  const [was, setWas] = useState(at);
  if (at !== was) {
    setWas(at);
    setDraft(at);
  }
  return (
    <div className="flex min-h-[46px] items-center justify-between">
      <input
        type="time"
        aria-label="Reminder time"
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft && draft !== at) onSave(draft);
          else setDraft(at);
        }}
        className="min-h-[44px] bg-transparent text-[17px] font-semibold underline decoration-[1.5px] underline-offset-[6px] focus:outline-none disabled:text-dim"
      />
      <button
        type="button"
        className="min-h-[44px] text-[16px] underline underline-offset-4 disabled:text-dim"
        disabled={disabled}
        onClick={onRemove}
      >
        Remove
      </button>
    </div>
  );
}

const PHONE_NOTES: Partial<Record<PushState, string>> = {
  on: "Reminders come to this phone.",
  blocked: "Notifications are turned off for Praystill in this phone's Settings.",
  needs_home_screen:
    "To get reminders on iPhone, add Praystill to your Home Screen and open it from there.",
  unsupported: "This browser can't show reminders.",
};

/** Up to three times a day, and whether this phone gets them. */
function Reminders({
  backend,
  me,
  pushKey,
  phone,
}: { backend: Backend; me: Me; pushKey: string; phone?: PushState }) {
  const queryClient = useQueryClient();
  const save = useConfirmedWrite({
    write: (times: string[]) => backend.setReminders(times, timeZone()),
    queryKey: ["me"],
    apply: (current: Me | undefined, reply) =>
      current && { ...current, reminder_times: reply.reminder_times },
  });
  const read = useQuery({ queryKey: ["push-state"], queryFn: pushState, enabled: !phone });
  const toggle = useMutation({
    mutationFn: async (on: boolean) => (on ? enable(pushKey) : disable().then(() => true)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["push-state"], exact: true }),
  });
  const state = phone ?? read.data;
  // Show the times being saved, then whatever the server confirms.
  const times = save.isPending ? save.variables : (me.reminder_times ?? []).map(hhmm);
  const without = (i: number) => times.filter((_, j) => j !== i);

  return (
    <div className="mt-6 border-t border-rule pt-3">
      <p className="text-[15px] text-dim">Reminders to pray</p>
      {times.map((at, i) => (
        <ReminderTime
          key={`${i}-${at}`}
          at={at}
          disabled={save.isPending}
          onSave={(next) => save.mutate([...without(i), next])}
          onRemove={() => save.mutate(without(i))}
        />
      ))}
      {times.length < MAX_REMINDERS && (
        <button
          type="button"
          className="min-h-[44px] text-[16px] underline underline-offset-4 disabled:text-dim"
          disabled={save.isPending}
          onClick={() =>
            save.mutate([...times, SUGGESTED.find((t) => !times.includes(t)) ?? "08:00"])
          }
        >
          {save.isPending ? "Saving…" : times.length ? "Add another time" : "Add a time"}
        </button>
      )}
      {save.isError && <Note alert>Your reminders were not changed. Try again.</Note>}

      {state === "off" && (
        <div className="mt-2">
          <Button onClick={() => toggle.mutate(true)} disabled={toggle.isPending}>
            {toggle.isPending ? "Asking…" : "Get reminders on this phone"}
          </Button>
        </div>
      )}
      {state && PHONE_NOTES[state] && (
        <Note>
          {PHONE_NOTES[state]}{" "}
          {state === "on" && (
            <button
              type="button"
              className="underline underline-offset-4"
              disabled={toggle.isPending}
              onClick={() => toggle.mutate(false)}
            >
              {toggle.isPending ? "Stopping…" : "Stop on this phone"}
            </button>
          )}
        </Note>
      )}
      {toggle.data === false && <Note alert>Notifications were not allowed on this phone.</Note>}
      {toggle.isError && <Note alert>Reminders could not be set up on this phone. Try again.</Note>}
      <Note>
        Each is a short invitation to pray, once a day at each time, in your phone's time zone.
      </Note>
    </div>
  );
}

const PRACTICE = { lectio: "Lectio divina", word: "Contemplative prayer", examen: "Examen" };

function when(prayer: Prayer) {
  const d = new Date(prayer.ended_at);
  const day = d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const at = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
  return `${day}, ${at}`;
}

/** The 7 days ending `today`, as YYYY-MM-DD. */
function lastWeek(today: string) {
  const end = Date.parse(`${today}T00:00Z`);
  return [6, 5, 4, 3, 2, 1, 0].map((i) =>
    new Date(end - i * 86_400_000).toISOString().slice(0, 10),
  );
}

/** One window pane per day, lit on the days you prayed: sheared like the light on the wall. */
function Panes({ week, lit }: { week: string[]; lit: Set<string> }) {
  const id = useId();
  const [w, h] = [30, 40];
  const drop = w * 0.38;
  const pane = `M0 0L${w} ${drop}L${w} ${h + drop}L0 ${h}Z`;
  return (
    <div className="flex items-end gap-2" aria-hidden="true">
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <filter id={id} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </svg>
      {week.map((day, i) => (
        <div key={day} className="flex flex-col items-center gap-1.5">
          <svg
            width={w}
            height={h + drop}
            viewBox={`-1 -1 ${w + 2} ${h + drop + 2}`}
            aria-hidden="true"
          >
            {lit.has(day) ? (
              <>
                <path d={pane} fill="#fff6dc" opacity="0.55" filter={`url(#${id})`} />
                <path d={pane} fill="#fbf4e2" stroke="rgb(25 23 19 / 0.14)" />
              </>
            ) : (
              <path d={pane} fill="none" stroke="var(--rule)" />
            )}
          </svg>
          <span className={`text-[12px] ${i === 6 ? "font-semibold" : "text-dim"}`}>
            {new Date(`${day}T00:00Z`).toLocaleDateString("en-US", {
              weekday: "narrow",
              timeZone: "UTC",
            })}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The days you prayed this past week, with your run of days in a row. */
function Rhythm({ streak }: { streak: Streak }) {
  const n = streak.days.length;
  return (
    <div className="mt-7 wide:mt-10">
      <Panes week={lastWeek(streak.today)} lit={new Set(streak.days)} />
      <p className="mt-3 text-[17px]">
        {n === 0 ? "No prayers in the last 7 days." : `You prayed on ${n} of the last 7 days.`}
      </p>
      <p className="mt-1 text-[15px] text-dim">
        {streak.in_a_row} {streak.in_a_row === 1 ? "day" : "days"} in a row · longest{" "}
        {streak.longest}
      </p>
    </div>
  );
}

/** The prayers you have prayed, newest first, under how often you have prayed. */
export function History({ backend, onBack }: { backend: Backend; onBack?: () => void }) {
  const prayers = useQuery({ queryKey: ["prayers"], queryFn: backend.prayers });
  const streak = useQuery({ queryKey: ["streak"], queryFn: () => backend.streak(timeZone()) });
  return (
    <Screen light={{ hour: 17 }}>
      <Top left="Your prayers" />
      <Heading>What you have prayed</Heading>
      {streak.data && prayers.data?.length ? <Rhythm streak={streak.data} /> : null}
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
