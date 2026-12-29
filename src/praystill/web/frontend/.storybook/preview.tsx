import "@fontsource-variable/libre-franklin";
import "../src/index.css";
import type { Decorator, Preview } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Phone } from "../src/ui";

const phone: Decorator = (Story) => (
  <QueryClientProvider client={new QueryClient()}>
    <Phone>
      <Story />
    </Phone>
  </QueryClientProvider>
);

const preview: Preview = {
  parameters: {
    layout: "fullscreen",
    options: {
      storySort: {
        order: [
          "Whole app",
          "Screens",
          ["Opening", "Before you pray", "Lectio divina", "Contemplative prayer", "Examen"],
          "Foundations",
        ],
      },
    },
  },
  decorators: [phone],
};

export default preview;
