import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Routine } from "../lib/backend";
import { startingRoutines } from "../routines";
import { Between, EditRoutine, RoutineDone, RoutineList, RoutineScreen } from "./Routines";

const [morning, midday, night] = startingRoutines.map(
  (r, i): Routine => ({ ...r, id: i + 1, off: i === 1 }),
);

const meta = { title: "Screens/Routines", component: RoutineScreen } satisfies Meta<
  typeof RoutineScreen
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Morning: Story = { args: { routine: morning, hour: 7.4 } };
export const TurnedOff: Story = { args: { routine: midday, hour: 7.4 } };
export const All: Story = {
  args: { routine: night, hour: 18.4 },
  render: () => <RoutineList routines={[morning, midday, night]} hour={18.4} />,
};
export const Editing: Story = {
  args: { routine: night, hour: 18.4 },
  render: () => <EditRoutine routine={night} hour={18.4} onDelete={() => {}} />,
};
export const BetweenPractices: Story = {
  args: { routine: morning, hour: 7.4 },
  render: () => (
    <Between
      routine={morning}
      at={0}
      said="And in His word I put my hope."
      saved="saved"
      light={{ through: 1 }}
    />
  ),
};
export const Done: Story = {
  args: { routine: night, hour: 18.4 },
  render: () => <RoutineDone routine={night} results={["prayed", "ended"]} night saved="saved" />,
};
