import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { passages } from "../content";
import type { Settings } from "../session/timeline";
import { ChoosePassage, SetUpLectio, SetUpWord, words } from "./BeforeYouPray";

export default { title: "Screens/Before you pray" } satisfies Meta;
type Story = StoryObj;

const usual: Settings = { minutes: 10, bell: "Bowl", every: 2 };

function Lectio({ recording = false, i = 0 }) {
  const [settings, setSettings] = useState(usual);
  return (
    <SetUpLectio
      passage={passages[i]}
      settings={settings}
      onChange={setSettings}
      recording={recording}
    />
  );
}
function Word() {
  const [settings, setSettings] = useState({ ...usual, minutes: 20, every: 5 });
  const [word, setWord] = useState(words[1]);
  return <SetUpWord word={word} onWord={setWord} settings={settings} onChange={setSettings} />;
}

export const ChooseAPassage: Story = { render: () => <ChoosePassage /> };
export const LectioSaved: Story = { render: () => <Lectio /> };
/** The first time a passage is chosen, its one recording is made here. */
export const LectioRecording: Story = { render: () => <Lectio recording i={3} /> };
export const ContemplativePrayer: Story = { render: () => <Word /> };
