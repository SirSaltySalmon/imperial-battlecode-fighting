import "./styles/app.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { router } from "./app/router";
import { AppProviders } from "./lib/app-context";
import { transition } from "./lib/motion";
import { createQueryClient } from "./lib/queries";
import { TooltipProvider } from "./ui/Tooltip";

const queryClient = createQueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppProviders>
        {/* `m.*` components only (motion/react-m): the animation code loads once, not per component.
            reducedMotion="user": with "reduce motion" on, transforms are skipped and opacity still fades. */}
        <LazyMotion features={domAnimation} strict>
          <MotionConfig reducedMotion="user" transition={transition.base}>
            <TooltipProvider>
              <RouterProvider router={router} />
            </TooltipProvider>
          </MotionConfig>
        </LazyMotion>
      </AppProviders>
    </QueryClientProvider>
  </StrictMode>,
);
