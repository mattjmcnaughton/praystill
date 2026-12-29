import type { Meta, StoryObj } from "@storybook/react-vite";
import { Landing } from "./Landing";

const meta = { title: "Screens/Landing", component: Landing } satisfies Meta<typeof Landing>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SignedOut: Story = {};
export const NotOnTheList: Story = { args: { refused: true } };
