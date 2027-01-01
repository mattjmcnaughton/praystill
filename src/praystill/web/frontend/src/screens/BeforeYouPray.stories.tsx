import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { passages } from "../content";
import { fakeBackend } from "../lib/fakeBackend";
import type { Pace, Scripture, Settings } from "../session/timeline";
import {
  ChoosePassage,
  PickVerses,
  type RecordStatus,
  SetUpExamen,
  SetUpLectio,
  SetUpWord,
} from "./BeforeYouPray";

export default { title: "Screens/Before you pray" } satisfies Meta;
type Story = StoryObj;

const usual: Settings = { minutes: 10, bell: "Bowl", every: 2 };

function Lectio({ status = "ready" as RecordStatus, i = 0, error = "" }) {
  const [settings, setSettings] = useState(usual);
  return (
    <SetUpLectio
      passage={passages[i]}
      settings={settings}
      onChange={setSettings}
      status={status}
      error={error || null}
    />
  );
}
function Word({ first = "none" as Scripture, status = "ready" as RecordStatus }) {
  const [settings, setSettings] = useState({ ...usual, minutes: 20, every: 5 });
  const [word, setWord] = useState("peace");
  const [scripture, setScripture] = useState(first);
  return (
    <SetUpWord
      word={word}
      onWord={setWord}
      settings={settings}
      onChange={setSettings}
      scripture={scripture}
      onScripture={setScripture}
      passage={passages[2]}
      status={status}
    />
  );
}

function BeforeExamen({ first }: { first: Pace }) {
  const [settings, setSettings] = useState(usual);
  const [pace, setPace] = useState(first);
  const [stretches, setStretches] = useState(false);
  return (
    <SetUpExamen
      pace={pace}
      onPace={setPace}
      stretches={stretches}
      onStretches={setStretches}
      settings={settings}
      onChange={setSettings}
    />
  );
}

function Choosing({ first = null as string | null }) {
  const [backend] = useState(fakeBackend);
  const [group, setGroup] = useState(first);
  return <ChoosePassage backend={backend} group={group} onGroup={setGroup} />;
}
export const ChooseAPassage: Story = { render: () => <Choosing /> };
/** One collection of the well-known passages everyone is offered. */
export const Parables: Story = { render: () => <Choosing first="Parables of Jesus" /> };
/** Any verses of the Bible, up to twelve. */
export const ChooseVerses: Story = { render: () => <PickVerses backend={fakeBackend()} /> };
export const LectioSaved: Story = { render: () => <Lectio /> };
/** Never heard in your voice: it is recorded once, with your key. */
export const LectioNew: Story = { render: () => <Lectio status="new" i={3} /> };
/** The first time a passage is chosen, its one recording is made here. */
export const LectioRecording: Story = { render: () => <Lectio status="recording" i={3} /> };
export const LectioNeedsKey: Story = { render: () => <Lectio status="needs-key" i={3} /> };
export const LectioRecordingFailed: Story = {
  render: () => <Lectio status="new" i={3} error="Your OpenRouter account is out of credit." />,
};
export const ContemplativePrayer: Story = { render: () => <Word /> };
/** A passage read before the word and after it. */
export const ContemplativePrayerWithScripture: Story = { render: () => <Word first="both" /> };
/** The passage is recorded once in your voice, as for lectio. */
export const ContemplativePrayerPassageNew: Story = {
  render: () => <Word first="begin" status="new" />,
};
export const ExamenHandsFree: Story = { render: () => <BeforeExamen first="guided" /> };
export const ExamenAtOwnPace: Story = { render: () => <BeforeExamen first="own" /> };
