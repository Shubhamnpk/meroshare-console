import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, Sparkles } from "lucide-react";
import { AdvisorChat } from "@/components/ai/advisor-chat";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { useSettings } from "@/lib/settings";
import { sessionQuery } from "@/lib/queries";

export const Route = createFileRoute("/_dash/assistant")({
  head: () => ({
    meta: [
      { title: "Sarathi | MeroShare Investor Console" },
      {
        name: "description",
        content:
          "Ask about your NEPSE portfolio risk, technical analysis, dividends, IPOs, or live market news. Sarathi reads your MeroShare data on-device and runs on your free Gemini API key.",
      },
      { property: "og:title", content: "Sarathi | MeroShare Investor Console" },
    ],
  }),
  component: AssistantPage,
});

function AssistantPage() {
  const { aiAdvisor, setAiAdvisor, aiApiKey } = useSettings();
  const session = useQuery(sessionQuery());
  const userName = session.data?.name || session.data?.username || "";

  if (!aiAdvisor) {
    return (
      <div className="space-y-6">
        <header className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-bold tracking-tight">Sarathi</h1>
            <span className="rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[0.68rem] font-semibold text-primary">
              AI Workspace
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Portfolio intelligence, technical analysis, persistent memories, and live market news in one place.
          </p>
        </header>
        <Panel padding="lg" shadow className="flex flex-col items-start gap-4">
          <span className="flex size-11 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
            <Sparkles className="size-5" />
          </span>
          <div>
            <p className="font-semibold">Enable Sarathi to begin</p>
            <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
              Sarathi analyzes your holdings, portfolio risk, technical indicators (RSI, Moving Averages), dividends,
              and live market news using the data already in MeroShare Console. It runs directly on your own free Google
              Gemini key stored on this device.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setAiAdvisor(true)}>
              Enable Sarathi
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link to="/settings" search={{ tab: "advanced" }}>
                Open settings
              </Link>
            </Button>
          </div>
        </Panel>
      </div>
    );
  }

  if (!aiApiKey) {
    return (
      <div className="space-y-6">
        <header className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-bold tracking-tight">Sarathi</h1>
            <span className="rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[0.68rem] font-semibold text-primary">
              AI Workspace
            </span>
          </div>
          <p className="text-sm text-muted-foreground">One step left: connect your free Gemini API key.</p>
        </header>
        <Panel padding="lg" shadow className="flex flex-col items-start gap-4">
          <span className="flex size-11 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
            <KeyRound className="size-5" />
          </span>
          <div>
            <p className="font-semibold">Add a free Google Gemini API key</p>
            <ol className="mt-1.5 max-w-prose list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
              <li>
                Visit{" "}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="font-medium text-primary underline underline-offset-2"
                >
                  Google AI Studio
                </a>{" "}
                and create a free Gemini API key.
              </li>
              <li>Paste your key in Settings → Advanced → Sarathi.</li>
              <li>Return here to start analyzing your portfolio, memories, and live market news.</li>
            </ol>
          </div>
          <Button size="sm" asChild>
            <Link to="/settings" search={{ tab: "advanced" }}>
              Open settings
            </Link>
          </Button>
        </Panel>
      </div>
    );
  }

  return <AdvisorChat userName={userName} />;
}
