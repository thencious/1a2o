"use client";

import type React from "react";
import { LabelColorsProvider } from "@/providers/LabelColorsProvider";
import type { LabelColors } from "@/utils/automation/label-colors";
import { Provider } from "jotai";
import { MailAccountThemeProvider } from "@/providers/MailAccountThemeProvider";
import { ComposeModalProvider } from "@/providers/ComposeModalProvider";
import { jotaiStore } from "@/store";
import { ThemeProvider } from "@/components/theme-provider";
import { ChatProvider } from "@/providers/ChatProvider";
import { StatLoaderProvider } from "@/providers/StatLoaderProvider";
import { SWRProvider } from "@/providers/SWRProvider";
import { MailEngineRuntime } from "@/utils/mail-engine/MailEngineHost";

export function AppProviders(props: {
  children: React.ReactNode;
  labelColors?: LabelColors;
}) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      disableTransitionOnChange
    >
      <Provider store={jotaiStore}>
        <SWRProvider>
          <StatLoaderProvider>
            <ChatProvider>
              <MailEngineRuntime>
                <MailAccountThemeProvider>
                  <LabelColorsProvider initial={props.labelColors}>
                    <ComposeModalProvider>
                      {props.children}
                    </ComposeModalProvider>
                  </LabelColorsProvider>
                </MailAccountThemeProvider>
              </MailEngineRuntime>
            </ChatProvider>
          </StatLoaderProvider>
        </SWRProvider>
      </Provider>
    </ThemeProvider>
  );
}
