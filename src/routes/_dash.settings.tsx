import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  FlaskConical,
  Github,
  Hash,
  Info,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  Palette,
  Plug,
  RefreshCw,
  Rocket,
  Shield,
  Sparkles,
  Sun,
  Target,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Panel } from "@/components/ui/panel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSettings, COLOR_OPTIONS, type ThemePref } from "@/lib/settings";
import { clearRemembered, loadRemembered } from "@/lib/remember-me";
import { useIsMobile } from "@/hooks/use-mobile";
import { GlobalImportDialog } from "@/components/world/global-import-dialog";
import { clearGlobalTxns, deriveHoldings, useGlobalTxns } from "@/lib/world/store";
import { APP_VERSION, GITHUB_REPO_URL } from "@/lib/version";
import {
  hasNativeInstallPrompt,
  initInstallCapture,
  isIosDevice,
  isStandalone,
  promptInstall,
  subscribeInstall,
} from "@/lib/install";
import { cn } from "@/lib/utils";
import { errorMessage, formatDate } from "@/lib/format";
import {
  NOTIFICATION_CATEGORIES,
  clearSnoozed,
  isCategoryEnabled,
  isPushEnabled,
  pushState,
  requestPushPermission,
  setCategoryEnabled,
  setPushEnabled,
  snoozedCount,
  type NotificationCategory,
  type PushState,
} from "@/lib/notifications";
import { sessionQuery, brokerConnectionsQuery, brokerVaultStatusQuery } from "@/lib/queries";
import { ADVISOR_MODELS } from "@/lib/ai/models";
import { getCapitals, login } from "@/lib/meroshare/auth.functions";
import {
  listBrokerConnections,
  removeBrokerConnection,
  retestBrokerConnection,
  saveBrokerConnection,
  testBrokerConnection,
} from "@/lib/brokers/brokers.functions";
import { BROKERS, type BrokerId, type BrokerTestResult } from "@/lib/brokers/types";
import { TmsConnectDialog } from "@/components/brokers/tms-connect-dialog";
import { YoBrokerModal } from "@/components/brokers/yobroker-modal";
import { loadYoWallet } from "@/lib/yobroker/store";
import {
  disableBiometrics,
  enrollBiometric,
  getEnrollment,
  isPlatformAuthenticatorAvailable,
  isWebAuthnSupported,
  type BiometricEnrollment,
} from "@/lib/biometric";
import { clearVault, hasVault, writeVault } from "@/lib/secure-vault";
import { ogImage, canonicalLink } from "@/lib/seo";

export const Route = createFileRoute("/_dash/settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: TabId | undefined } => {
    const raw = typeof search["tab"] === "string" ? (search["tab"] as string) : "";
    const ids = ["appearance", "security", "general", "advanced", "about"] as const;
    return (ids as readonly string[]).includes(raw) ? { tab: raw as TabId } : {};
  },
  head: () => ({
    meta: [
      { title: "Settings & Preferences | MeroShare Console" },
      {
        name: "description",
        content: "Appearance, data synchronization, security controls, and release preferences.",
      },
      { property: "og:title", content: "Settings | MeroShare Console" },
      {
        property: "og:description",
        content: "Appearance, data synchronization, security controls, and release preferences.",
      },
      ogImage(),
    ],
    links: [canonicalLink("/settings")],
  }),
  component: SettingsPage,
});

const THEME_OPTIONS: { value: ThemePref; label: string; hint: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light Mode", hint: "Bright & crisp interface", icon: Sun },
  { value: "dark", label: "Dark Mode", hint: "Easy on the eyes in low light", icon: Moon },
  { value: "system", label: "System Default", hint: "Sync with device settings", icon: Monitor },
];

function SectionHeader({
  icon: Icon,
  title,
  subtitle,
  badge,
}: {
  icon: typeof Palette;
  title: string;
  subtitle: string;
  badge?: string | undefined;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/60 pb-4">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
          <Icon className="size-5" />
        </div>
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight">{title}</h2>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      {badge && (
        <Badge variant="outline" className="bg-secondary/60 text-xs font-medium">
          {badge}
        </Badge>
      )}
    </div>
  );
}

function InstallCard() {
  const [installed, setInstalled] = useState(isStandalone());
  const [promptReady, setPromptReady] = useState(hasNativeInstallPrompt());

  useEffect(() => {
    initInstallCapture();
    const sync = () => {
      setInstalled(isStandalone());
      setPromptReady(hasNativeInstallPrompt());
    };
    sync();
    return subscribeInstall(sync);
  }, []);

  const ios = isIosDevice();

  return (
    <Panel padding="lg" shadow className="space-y-4">
      <SectionHeader
        icon={Download}
        title="App Installation"
        subtitle="Install MeroShare Console as a native PWA on your home screen."
        badge={installed ? "Installed" : "PWA Ready"}
      />

      {installed ? (
        <div className="flex items-center gap-3 rounded-xl border border-gain/30 bg-gain/10 p-4 text-xs font-medium text-gain">
          <Check className="size-4 shrink-0" />
          <span>App is currently installed and running in standalone mode.</span>
        </div>
      ) : promptReady ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border/60 bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold">Install on this device</p>
            <p className="text-xs text-muted-foreground">
              Launches full-screen directly from your app launcher or home screen.
            </p>
          </div>
          <Button size="sm" onClick={() => void promptInstall()} className="gap-2 shrink-0">
            <Download className="size-4" /> Install App
          </Button>
        </div>
      ) : (
        <div className="rounded-xl border border-border/60 bg-background p-4 space-y-1">
          <p className="text-sm font-semibold">
            {ios ? "Add to Home Screen (iOS Safari)" : "Install via Browser Menu"}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {ios
              ? "In Safari, tap the Share button at the bottom and select 'Add to Home Screen'."
              : "Open your browser menu (⋮) and choose 'Install App' or 'Add to Home Screen'."}
          </p>
        </div>
      )}
    </Panel>
  );
}

function CheckRow({ label, state, pendingText }: { label: string; state: boolean | null; pendingText?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {state === null ? (
        <span className="text-muted-foreground">{pendingText ?? "Checking…"}</span>
      ) : state ? (
        <span className="inline-flex items-center gap-1 font-medium text-gain">
          <Check className="size-3.5" /> Available
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 font-medium text-destructive">
          <X className="size-3.5" /> Not available
        </span>
      )}
    </div>
  );
}

function BiometricCard() {
  const [enrollment, setEnrollment] = useState<BiometricEnrollment | null>(null);
  const [vaultSaved, setVaultSaved] = useState(false);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const session = useQuery(sessionQuery());
  const capitals = useQuery({
    queryKey: ["capitals"],
    queryFn: () => getCapitals(),
    staleTime: 60 * 60_000,
  });

  useEffect(() => {
    setEnrollment(getEnrollment());
    setVaultSaved(hasVault());
    if (!isWebAuthnSupported()) {
      setSupported(false);
      return;
    }
    void isPlatformAuthenticatorAvailable().then(setSupported);
  }, []);

  const username = session.data?.username ?? "";
  const capitalId = session.data?.capitalId ?? null;
  const isDemo = username === "demo" || capitalId === 0;
  const dpName = capitals.data?.find((c) => c.id === capitalId)?.name ?? (capitalId ? `DP #${capitalId}` : "-");

  const openModal = () => {
    setError(null);
    setStatus(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setPassword("");
    setStatus(null);
    setError(null);
  };

  const doDemoEnroll = async () => {
    setBusy(true);
    setError(null);
    setStatus("Waiting for your fingerprint or PIN…");
    try {
      const created = await enrollBiometric(username);
      setEnrollment(created);
      closeModal();
    } catch (err) {
      setStatus(null);
      setError(err instanceof Error ? err.message : "Could not set up biometrics.");
    } finally {
      setBusy(false);
    }
  };

  const onConfirm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!password || !capitalId || !username) {
      setError("Enter your MeroShare password to continue.");
      return;
    }
    const creds = { capitalId, username, password };
    setBusy(true);
    setError(null);
    setStatus("Verifying password…");
    try {
      await login({ data: creds });
    } catch (err) {
      setBusy(false);
      setStatus(null);
      setError(errorMessage(err, "Incorrect password. Try again."));
      return;
    }
    setBusy(false);
    if (!getEnrollment()) {
      setBusy(true);
      setError(null);
      setStatus("Touch your fingerprint, face, or enter your PIN…");
      try {
        const created = await enrollBiometric(username);
        setEnrollment(created);
      } catch (err) {
        setBusy(false);
        setStatus(null);
        setError(err instanceof Error ? err.message : "Could not set up biometrics.");
        return;
      }
      setBusy(false);
    }
    setBusy(true);
    setError(null);
    setStatus("Saving sign-in for fingerprint login…");
    try {
      await writeVault(creds);
      setVaultSaved(true);
    } catch (err) {
      setBusy(false);
      setStatus(null);
      setError(err instanceof Error ? err.message : "Could not save sign-in.");
      return;
    }
    setBusy(false);
    setPassword("");
    closeModal();
  };

  const onDisable = () => {
    disableBiometrics();
    clearVault();
    setEnrollment(null);
    setVaultSaved(false);
    setPassword("");
    setError(null);
  };

  const onRemoveVault = () => {
    clearVault();
    setVaultSaved(false);
  };

  return (
    <div className="rounded-xl border border-border/60 bg-background p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Fingerprint className="size-4 text-primary" />
            <p className="text-sm font-semibold">Fingerprint unlock</p>
            <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[0.68rem] font-semibold text-warning">
              Beta
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {enrollment
              ? `On since ${formatDate(enrollment.createdAt)}. Unlocks the app on this device.`
              : "Use fingerprint, face, or PIN to unlock the app on this device."}
          </p>
        </div>
        {enrollment ? (
          <div className="flex shrink-0 gap-2">
            {!vaultSaved ? (
              <Button size="sm" onClick={openModal}>
                Save sign-in
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={onDisable}>
              Disable
            </Button>
          </div>
        ) : (
          <Button size="sm" onClick={openModal} disabled={busy} className="shrink-0">
            {busy ? "Setting up…" : "Enable"}
          </Button>
        )}
      </div>
      {status ? <p className="mt-2 text-xs text-muted-foreground">{status}</p> : null}
      {enrollment && vaultSaved ? (
        <div className="mt-2.5 flex items-center justify-between gap-4 rounded-lg border border-gain/30 bg-gain/10 px-3 py-2">
          <p className="text-xs font-medium text-gain">
            Fingerprint sign-in is saved. Your DP, username and password are stored on this device.
          </p>
          <Button variant="ghost" size="sm" onClick={onRemoveVault} className="h-7 shrink-0 text-xs">
            Remove
          </Button>
        </div>
      ) : null}
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="mt-2 inline-flex w-fit items-center gap-1.5 text-[0.7rem] font-medium text-muted-foreground/80 transition-colors hover:text-foreground"
            >
              <Info className="size-3.5" /> How device lock works
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs text-xs leading-relaxed">
            A convenience lock for this device only. Uses your device&apos;s fingerprint, face, or PIN. When enabled,
            one-tap sign-in saves your credentials on this device so your fingerprint signs you in next time. Your
            MeroShare session still expires normally.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Fingerprint className="size-5 text-primary" /> Fingerprint setup
              <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[0.68rem] font-semibold text-warning">
                Beta
              </span>
            </DialogTitle>
            <DialogDescription>
              Uses your device&apos;s biometrics or screen lock PIN. Checked on this device only.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/30 p-3">
            <CheckRow label="Biometrics / device PIN" state={supported} />
          </div>

          {supported === false ? (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs leading-relaxed">
              <p className="font-semibold text-destructive">Not available on this device</p>
              <p className="mt-1 text-muted-foreground">
                Fingerprint unlock needs a phone or laptop with fingerprint, face, or screen lock PIN set up, used over
                HTTPS or the installed app.
              </p>
              <Button size="sm" className="mt-3" onClick={closeModal}>
                Got it
              </Button>
            </div>
          ) : isDemo ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Demo mode has no MeroShare password, this creates the device lock only.
              </p>
              {status ? <p className="text-xs text-muted-foreground">{status}</p> : null}
              {error ? <p className="text-xs text-destructive">{error}</p> : null}
              <Button size="sm" disabled={busy} onClick={() => void doDemoEnroll()}>
                {busy ? "Waiting…" : "Create device lock"}
              </Button>
            </div>
          ) : (
            <form onSubmit={onConfirm} className="space-y-3">
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                <div>
                  <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">DP</p>
                  <p className="truncate font-medium">{dpName}</p>
                </div>
                <div>
                  <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">Username</p>
                  <p className="num truncate font-medium">{username || "-"}</p>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bio-password">Confirm your MeroShare password</Label>
                <div className="relative">
                  <Input
                    id="bio-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-10"
                    maxLength={128}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>
              {status ? <p className="text-xs text-muted-foreground">{status}</p> : null}
              {error ? <p className="text-xs text-destructive">{error}</p> : null}
              <Button type="submit" size="sm" disabled={busy} className="w-full">
                {busy ? "Working…" : "Confirm & enable"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ClearCacheCard() {
  const queryClient = useQueryClient();
  const [done, setDone] = useState(false);
  return (
    <Panel padding="lg" shadow className="space-y-4">
      <SectionHeader
        icon={Trash2}
        title="Clear cache"
        subtitle="Drop fetched market and account data held on this device, then reload fresh."
      />
      <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold">{done ? "Cache cleared" : "Clear all caches"}</p>
          <p className="text-xs text-muted-foreground">
            {done
              ? "Reloading with fresh data…"
              : "Safe: your login, vault, preferences, watchlist and notification history stay."}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={done}
          onClick={() => {
            try {
              queryClient.clear();
            } catch {
              // ignore
            }
            try {
              localStorage.removeItem("ms-cache.v1");
            } catch {
              // ignore
            }
            setDone(true);
            setTimeout(() => window.location.reload(), 600);
          }}
          className="shrink-0"
        >
          {done ? "Clearing…" : "Clear cache"}
        </Button>
      </div>
    </Panel>
  );
}

function EdisBetaCard() {
  const { edisBeta, setEdisBeta } = useSettings();
  return (
    <Panel padding="lg" shadow className="space-y-4">
      <SectionHeader
        icon={FlaskConical}
        title="EDIS transfers (beta)"
        subtitle="Electronic share delivery. Unfinished: enable only if you want to try it."
        badge={edisBeta ? "Enabled" : undefined}
      />
      <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold">Show EDIS in the app</p>
          <p className="text-xs text-muted-foreground">
            Adds the EDIS Transfer page to navigation. Off by default while in beta.
          </p>
        </div>
        <Switch checked={edisBeta} onCheckedChange={setEdisBeta} aria-label="edis-beta" />
      </div>
    </Panel>
  );
}

function AiAdvisorCard() {
  const { aiAdvisor, setAiAdvisor, aiApiKey, setAiApiKey, aiModel, setAiModel } = useSettings();
  const [draft, setDraft] = useState(aiApiKey);
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    setDraft(aiApiKey);
  }, [aiApiKey]);

  const dirty = draft.trim() !== aiApiKey;

  const saveKey = () => {
    setAiApiKey(draft);
    setStatus({ tone: "ok", text: "Key saved on this device." });
  };

  const testKey = async () => {
    const key = draft.trim() || aiApiKey;
    if (!key) {
      setStatus({ tone: "error", text: "Paste a key first." });
      return;
    }
    setBusy("test");
    setStatus(null);
    try {
      const { verifyApiKey } = await import("@/lib/ai/gemini");
      await verifyApiKey(key, aiModel);
      setStatus({ tone: "ok", text: "Google answered. You're good to go." });
    } catch (error) {
      setStatus({ tone: "error", text: error instanceof Error ? error.message : "That key did not work." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel padding="lg" shadow className="space-y-4">
      <SectionHeader
        icon={Sparkles}
        title="Sarathi — AI advisor"
        subtitle="Ask about your portfolio, risk, technical analysis, and live market news. Runs on your own Google Gemini key."
        badge={aiAdvisor ? "Enabled" : "Beta"}
      />

      <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold">Show Sarathi in the app</p>
          <p className="text-xs text-muted-foreground">
            Adds a dedicated AI companion for portfolio health, technical analysis (RSI, Moving Averages), dividends, and IPOs.
          </p>
        </div>
        <Switch checked={aiAdvisor} onCheckedChange={setAiAdvisor} aria-label="ai-advisor" />
      </div>

      <div className="space-y-2 rounded-xl border border-border/60 bg-background p-4">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="ai-key" className="text-sm font-semibold">
            Gemini API key
          </Label>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-[0.7rem] font-medium text-primary hover:underline"
          >
            Get a free key
            <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Input
              id="ai-key"
              type={reveal ? "text" : "password"}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="AIza…"
              autoComplete="off"
              spellCheck={false}
              className="num pr-10 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => setReveal((value) => !value)}
              aria-label={reveal ? "Hide key" : "Show key"}
              className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
            >
              {reveal ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <Button size="sm" variant="outline" onClick={saveKey} disabled={!dirty || busy !== null}>
            Save
          </Button>
          <Button size="sm" onClick={() => void testKey()} disabled={busy !== null || (!draft.trim() && !aiApiKey)}>
            {busy === "test" ? <RefreshCw className="size-3.5 animate-spin" aria-hidden /> : "Test"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Label htmlFor="ai-model" className="text-xs text-muted-foreground">
            Model
          </Label>
          <Select value={aiModel} onValueChange={setAiModel}>
            <SelectTrigger id="ai-model" className="h-8 w-auto min-w-[14rem] rounded-lg border-border/70 bg-background px-2.5 text-xs font-medium shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ADVISOR_MODELS.map((model) => (
                <SelectItem key={model.id} value={model.id} className="text-xs">
                  {model.label} — {model.note}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {status ? (
          <p
            className={cn("flex items-center gap-1.5 text-xs", status.tone === "ok" ? "text-gain" : "text-destructive")}
          >
            {status.tone === "ok" ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
            {status.text}
          </p>
        ) : null}

        <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/30 p-2.5 text-[0.7rem] leading-relaxed text-muted-foreground">
          <Shield className="mt-0.5 size-3.5 shrink-0 text-gain" aria-hidden />
          <span>
            The key stays in this browser and is sent straight to Google — never to this app&apos;s server. Free tier is
            plenty for personal use. Clear the field and save to remove it.
          </span>
        </div>
      </div>
    </Panel>
  );
}

function DemoIpoCard() {
  const { demoIpoEnabled, setDemoIpoEnabled } = useSettings();
  return (
    <Panel padding="lg" shadow className="space-y-4">
      <SectionHeader
        icon={Rocket}
        title="Demo IPO playground"
        subtitle="Fake issues to test the apply, edit and withdraw forms. Demo users only."
        badge={demoIpoEnabled ? "Enabled" : undefined}
      />
      <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold">Show demo IPO issues</p>
          <p className="text-xs text-muted-foreground">
            Adds fake open issues to the IPO page. Applications are simulated on this device and never reach CDSC. Off
            hides them again.
          </p>
        </div>
        <Switch checked={demoIpoEnabled} onCheckedChange={setDemoIpoEnabled} aria-label="demo-ipo" />
      </div>
    </Panel>
  );
}

function GlobalDataCard() {
  const [importOpen, setImportOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const txns = useGlobalTxns();
  const holdings = useMemo(() => deriveHoldings(txns), [txns]);
  return (
    <Panel padding="lg" shadow className="space-y-4">
      <SectionHeader
        icon={Database}
        title="Global holdings data"
        subtitle="Foreign stocks (NOT mixed with NEPSE)"
        badge={txns.length > 0 ? `${txns.length} rows` : undefined}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => setImportOpen(true)}>
          Import CSV
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link to="/transactions" search={{ tab: "global" }}>
            View transactions
          </Link>
        </Button>
        {txns.length > 0 ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (confirmClear) {
                clearGlobalTxns();
                setConfirmClear(false);
              } else {
                setConfirmClear(true);
              }
            }}
          >
            {confirmClear ? "Tap again to clear all" : "Clear"}
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">Trading 212 or standard CSV</p>
      <GlobalImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </Panel>
  );
}

function BrokerConnectionsCard() {
  const queryClient = useQueryClient();
  const connections = useQuery(brokerConnectionsQuery());
  const vaultStatus = useQuery(brokerVaultStatusQuery());
  const vaultReady = vaultStatus.data?.configured ?? null;
  const [dialogFor, setDialogFor] = useState<BrokerId | null>(null);
  const [yoOpen, setYoOpen] = useState(false);
  const [yoTick, setYoTick] = useState(0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [testResult, setTestResult] = useState<BrokerTestResult | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["broker-connections"] });

  const testMutation = useMutation({
    mutationFn: (input: { brokerId: BrokerId; username: string; password: string }) =>
      testBrokerConnection({ data: input }),
    onSuccess: (r) => setTestResult(r),
    onError: (err) =>
      setTestResult({
        ok: false,
        brokerId: dialogFor ?? "naasa-x",
        displayName: null,
        clientCodeHint: null,
        holdingSymbols: [],
        steps: [],
        error: errorMessage(err, "Test login failed."),
      }),
  });

  const saveMutation = useMutation({
    mutationFn: (input: { brokerId: BrokerId; username: string; password: string }) =>
      saveBrokerConnection({ data: input }),
    onSuccess: () => {
      setPassword("");
      setTestResult(null);
      setDialogFor(null);
      void refresh();
    },
  });

  const removeMutation = useMutation({
    mutationFn: (brokerId: BrokerId) => removeBrokerConnection({ data: { brokerId } }),
    onSuccess: () => void refresh(),
  });

  const retestMutation = useMutation({
    mutationFn: (brokerId: BrokerId) => retestBrokerConnection({ data: { brokerId } }),
    onSuccess: () => void refresh(),
  });

  const openDialog = (brokerId: BrokerId) => {
    if (brokerId === "yobroker") {
      setYoOpen(true);
      return;
    }
    setDialogFor(brokerId);
    setEmail("");
    setPassword("");
    setShowPassword(false);
    setTestResult(null);
    saveMutation.reset();
  };

  useEffect(() => {
    const bump = () => setYoTick((v) => v + 1);
    window.addEventListener("yobroker:change", bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener("yobroker:change", bump);
      window.removeEventListener("storage", bump);
    };
  }, []);

  const connected = (id: BrokerId) => connections.data?.find((c) => c.brokerId === id) ?? null;
  const connectedCount = connections.data?.length ?? 0;
  const busy = testMutation.isPending || saveMutation.isPending;

  return (
    <Panel padding="lg" shadow className="space-y-5">
      <SectionHeader
        icon={Plug}
        title="Broker connections"
        subtitle="Optional plug-in: link a broker terminal for live trading data."
        badge={connectedCount > 0 ? `${connectedCount} connected` : "Optional"}
      />

      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <Info className="size-3.5" /> How broker linking works
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs text-xs leading-relaxed">
            Entirely optional. MeroShare sign-in keeps working exactly as before. A linked broker lets this app sign you
            into the broker terminal itself, so portfolio, orders and market data can come from your real trading
            account. Credentials are encrypted with a dedicated server key, stored httpOnly, and never shown back, not
            even here. Connecting proves the password with one live test login first.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      {vaultReady === false ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs leading-relaxed">
          <p className="font-semibold">Broker linking is disabled on this server</p>
          <p className="mt-1 text-muted-foreground">
            The server has no <span className="num font-medium">BROKER_VAULT_SECRET</span> set, so saving is turned off
            (testing still works). If you run it locally, restart the dev server so it picks up{" "}
            <span className="num">.env.local</span>; on hosted deploys, add the variable in the dashboard and redeploy.
          </p>
        </div>
      ) : null}

      <div className="space-y-3">
        {BROKERS.map((broker) => {
          if (broker.id === "yobroker") {
            void yoTick;
            let yoActive = false;
            let yoCash = 0;
            let yoHoldings = 0;
            try {
              const w = loadYoWallet(null);
              yoActive = w.active;
              yoCash = w.cash;
              yoHoldings = w.holdings.length;
            } catch {}
            return (
              <div key={broker.id} className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <FlaskConical className="size-4 text-violet-600" />
                      <p className="text-sm font-semibold">{broker.name}</p>
                      {yoActive ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[0.68rem] font-medium text-violet-600">
                          <Check className="size-3" /> Active
                        </span>
                      ) : (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[0.68rem] font-medium text-muted-foreground">
                          Practice
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{broker.tagline}</p>
                    <p className="text-[0.7rem] text-muted-foreground/80">{broker.capabilities.join(" · ")}</p>
                  </div>
                  <Button
                    size="sm"
                    variant={yoActive ? "outline" : "default"}
                    className="shrink-0"
                    onClick={() => setYoOpen(true)}
                  >
                    {yoActive ? "Manage" : "Activate"}
                  </Button>
                </div>
                {yoActive ? (
                  <div className="mt-2.5 grid gap-1 rounded-lg border border-border/60 bg-background px-3 py-2 text-xs sm:grid-cols-3">
                    <div>
                      <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">Virtual cash</p>
                      <p className="num font-medium">{yoCash.toLocaleString("en-NP")}</p>
                    </div>
                    <div>
                      <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">Holdings</p>
                      <p className="font-medium">{yoHoldings} stocks</p>
                    </div>
                    <div>
                      <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">Mode</p>
                      <p className="font-medium">Paper, no email needed</p>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          }
          const link = connected(broker.id);
          return (
            <div key={broker.id} className="rounded-xl border border-border/60 bg-background p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Plug className="size-4 text-primary" />
                    <p className="text-sm font-semibold">{broker.name}</p>
                    {link ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-gain/10 px-2 py-0.5 text-[0.68rem] font-medium text-gain">
                        <Check className="size-3" /> Connected
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{broker.tagline}</p>
                  <p className="text-[0.7rem] text-muted-foreground/80">{broker.capabilities.join(" · ")}</p>
                </div>
                {link ? (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={retestMutation.isPending}
                      onClick={() => retestMutation.mutate(broker.id)}
                    >
                      {retestMutation.isPending ? "Testing…" : "Retest"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={removeMutation.isPending}
                      onClick={() => removeMutation.mutate(broker.id)}
                    >
                      Disconnect
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    className="shrink-0"
                    disabled={vaultReady === false}
                    onClick={() => openDialog(broker.id)}
                  >
                    Connect
                  </Button>
                )}
              </div>
              {link ? (
                <div className="mt-2.5 grid gap-1 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">Broker user</p>
                    <p className="truncate font-medium">{link.displayName ?? link.username}</p>
                  </div>
                  <div>
                    <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">Login email</p>
                    <p className="num truncate font-medium">{link.username}</p>
                  </div>
                  <div>
                    <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">Last tested</p>
                    <p className="font-medium">{formatDate(link.lastTestedAt)}</p>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <YoBrokerModal open={yoOpen} onOpenChange={setYoOpen} />

      {retestMutation.isError ? (
        <p className="text-xs text-destructive">
          {errorMessage(retestMutation.error, "Retest failed. The saved password may have changed.")}
        </p>
      ) : null}
      {retestMutation.isSuccess ? (
        <p className="text-xs font-medium text-gain">Saved connection still signs in cleanly.</p>
      ) : null}

      <p className="text-[0.7rem] leading-relaxed text-muted-foreground/80">
        More brokers plug in here later, each one ships its own tested login worker, and nothing is stored until a live
        test proves it works.
      </p>

      {dialogFor === "tms" ? (
        <TmsConnectDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialogFor(null);
          }}
        />
      ) : null}
      <Dialog
        open={dialogFor !== null && dialogFor !== "tms"}
        onOpenChange={(open) => {
          if (!open) {
            setDialogFor(null);
            setPassword("");
            setTestResult(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plug className="size-5 text-primary" /> Connect Naasa X
            </DialogTitle>
            <DialogDescription>
              Signs into your broker once, right now, to prove the details work, then saves them encrypted.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="broker-email">Broker login email</Label>
              <Input
                id="broker-email"
                type="email"
                autoComplete="username"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={128}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="broker-password">Broker password</Label>
              <div className="relative">
                <Input
                  id="broker-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                  maxLength={128}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            {testResult ? (
              <div
                className={
                  testResult.ok
                    ? "rounded-xl border border-gain/30 bg-gain/10 p-3 text-xs"
                    : "rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs"
                }
              >
                {testResult.ok ? (
                  <div className="space-y-1">
                    <p className="font-semibold text-gain">
                      Signed in as {testResult.displayName ?? "broker user"}
                      {testResult.clientCodeHint ? ` (${testResult.clientCodeHint})` : ""}.
                    </p>
                    <p className="text-muted-foreground">
                      {testResult.holdingSymbols.length > 0
                        ? `Holdings seen: ${testResult.holdingSymbols.slice(0, 8).join(", ")}${testResult.holdingSymbols.length > 8 ? "…" : ""}`
                        : "No holdings on this account right now."}{" "}
                      Safe to save.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="font-semibold text-destructive">{testResult.error ?? "Test login failed."}</p>
                    {testResult.hint ? <p className="text-muted-foreground">{testResult.hint}</p> : null}
                  </div>
                )}
              </div>
            ) : null}
            {saveMutation.isError ? (
              <p className="text-xs text-destructive">
                {errorMessage(saveMutation.error, "Could not save the connection.")}
              </p>
            ) : null}

            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={busy || !email || !password || !dialogFor}
                onClick={() => dialogFor && testMutation.mutate({ brokerId: dialogFor, username: email, password })}
              >
                {testMutation.isPending ? "Testing…" : "Test login"}
              </Button>
              <Button
                size="sm"
                className="flex-1"
                disabled={busy || !email || !password || !dialogFor}
                onClick={() => dialogFor && saveMutation.mutate({ brokerId: dialogFor, username: email, password })}
              >
                {saveMutation.isPending ? "Connecting…" : "connect"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function NotificationCard() {
  const [push, setPush] = useState<PushState>(() => pushState());
  const [pushOn, setPushOn] = useState(() => isPushEnabled());
  const [snoozed, setSnoozed] = useState(() => snoozedCount());
  const [cats, setCats] = useState<Record<NotificationCategory, boolean>>(() => ({
    ipo: isCategoryEnabled("ipo"),
    dividends: isCategoryEnabled("dividends"),
    holdings: isCategoryEnabled("holdings"),
    broadcasts: isCategoryEnabled("broadcasts"),
  }));

  const refresh = () => {
    setPush(pushState());
    setPushOn(isPushEnabled());
    setSnoozed(snoozedCount());
    setCats({
      ipo: isCategoryEnabled("ipo"),
      dividends: isCategoryEnabled("dividends"),
      holdings: isCategoryEnabled("holdings"),
      broadcasts: isCategoryEnabled("broadcasts"),
    });
  };

  const pushDescription =
    push === "unsupported"
      ? "This browser can't show system notifications."
      : push === "denied"
        ? "Permission is blocked. Allow notifications in your browser's site settings."
        : push === "default"
          ? "Get IPO closings and expiry warnings even while looking at other tabs."
          : pushOn
            ? "On: urgent items alert you on this device."
            : "Off: turn back on anytime.";

  return (
    <Panel padding="lg" shadow className="space-y-5">
      <SectionHeader
        icon={Bell}
        title="Notifications"
        subtitle="IPO alerts, dividends, holdings news, broadcasts and expiry warnings."
        badge={push === "granted" && pushOn ? "Alerts on" : undefined}
      />

      <div className="space-y-4">
        {/* Browser / device alerts */}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <BellRing className="size-4 text-primary" />
              <p className="text-sm font-semibold">Browser alerts on this device</p>
            </div>
            <p className="text-xs text-muted-foreground">{pushDescription}</p>
          </div>
          {push === "default" ? (
            <Button size="sm" onClick={() => void requestPushPermission().then(() => refresh())} className="shrink-0">
              Enable
            </Button>
          ) : push === "granted" ? (
            <Switch
              checked={pushOn}
              onCheckedChange={(v) => {
                setPushEnabled(v);
                refresh();
              }}
              aria-label="browser-alerts"
            />
          ) : (
            <span className="shrink-0 text-xs text-muted-foreground">
              {push === "unsupported" ? "Unavailable" : "Blocked"}
            </span>
          )}
        </div>

        {/* Per-category toggles */}
        <div className="rounded-xl border border-border/60 bg-background p-4">
          <p className="text-sm font-semibold">What notifies you</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Turn off any category you don't want. Today's items always sort first.
          </p>
          <div className="mt-3 space-y-1">
            {NOTIFICATION_CATEGORIES.map((c) => (
              <div key={c.key} className="flex items-center justify-between gap-4 py-2">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{c.title}</p>
                  <p className="text-xs text-muted-foreground">{c.hint}</p>
                </div>
                <Switch
                  checked={cats[c.key]}
                  onCheckedChange={(v) => {
                    setCategoryEnabled(c.key, v);
                    refresh();
                  }}
                  aria-label={`${c.key}-alerts`}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Snoozed reminders */}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Clock className="size-4 text-primary" />
              <p className="text-sm font-semibold">Snoozed reminders</p>
            </div>
            <p className="text-xs text-muted-foreground">
              {snoozed === 0
                ? "Nothing snoozed. Snoozed items return as unread tomorrow."
                : `${snoozed} reminder${snoozed === 1 ? "" : "s"} hidden until tomorrow.`}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={snoozed === 0}
            onClick={() => {
              clearSnoozed();
              refresh();
            }}
            className="shrink-0"
          >
            Show again
          </Button>
        </div>
      </div>

      <p className="text-[0.7rem] leading-relaxed text-muted-foreground/80">
        Alerts fire for IPOs closing within 3 days, password expiry within 30 days and DEMAT expiry within 90 days,
        while the app is open.
      </p>
    </Panel>
  );
}

function RememberedRow() {
  const [remembered, setRemembered] = useState(() => loadRemembered()?.username ?? null);
  if (!remembered) return null;
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <UserRound className="size-4 text-primary" />
          <p className="text-sm font-semibold">Remembered username</p>
        </div>
        <p className="text-xs text-muted-foreground">
          <span className="num font-medium text-foreground">{remembered}</span> prefilled on this device&apos;s sign-in
          form.
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="shrink-0"
        onClick={() => {
          clearRemembered();
          setRemembered(null);
        }}
      >
        Forget
      </Button>
    </div>
  );
}

const TABS = [
  { id: "appearance", label: "Appearance", hint: "Theme and accent color", icon: Palette },
  { id: "security", label: "Security", hint: "Password, PIN and fingerprint", icon: Lock },
  { id: "general", label: "General", hint: "Sync and notifications", icon: Database },
  { id: "advanced", label: "Advanced", hint: "Broker connections and labs", icon: Plug },
  { id: "about", label: "About", hint: "Version, install and project info", icon: Info },
] as const;

type TabId = (typeof TABS)[number]["id"];

function MobileTabList({ onPick }: { onPick: (tab: TabId) => void }) {
  const bioOn = getEnrollment() !== null;
  const statusFor = (id: TabId): string | null => (id === "security" ? (bioOn ? "Fingerprint on" : null) : null);
  return (
    <div className="space-y-2">
      {TABS.map((tab) => {
        const status = statusFor(tab.id);
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onPick(tab.id)}
            className="flex w-full items-center gap-3 rounded-2xl border border-border/70 bg-card p-4 text-left transition-colors hover:border-primary/40"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
              <tab.icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{tab.label}</span>
              <span className="block truncate text-xs text-muted-foreground">{status ?? tab.hint}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        );
      })}
    </div>
  );
}

function SettingsPage() {
  const {
    theme,
    setTheme,
    colorTheme,
    setColorTheme,
    compactNumbers,
    setCompactNumbers,
    autoRefresh,
    setAutoRefresh,
    refreshMinutes,
    setRefreshMinutes,
    toastsEnabled,
    setToastsEnabled,
    numberFormat,
    setNumberFormat,
    displayCurrency,
    setDisplayCurrency,
    openPassword,
    openPin,
  } = useSettings();

  const intervalOptions = [1, 5, 10, 30];

  const isMobile = useIsMobile();
  const linkedTab = Route.useSearch({ select: (s) => s.tab });
  const [activeTab, setActiveTab] = useState<TabId | null>(linkedTab ?? null);
  useEffect(() => {
    if (linkedTab) setActiveTab(linkedTab);
  }, [linkedTab]);
  const current: TabId = activeTab ?? "appearance";
  const activeMeta = TABS.find((t) => t.id === current) ?? TABS[0]!;
  const session = useQuery(sessionQuery());
  const isDemo = session.data?.username === "demo";

  return (
    <div className="space-y-8 pb-8">
      {/* Top Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">Settings</h1>
            <Badge variant="secondary" className="bg-primary/10 text-primary border-primary/20">
              {APP_VERSION}
            </Badge>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild className="gap-1.5 text-xs">
            <Link to="/releases">
              <Sparkles className="size-3.5 text-primary" />
              <span>Release Notes</span>
            </Link>
          </Button>
        </div>
      </div>

      {isMobile && activeTab === null ? (
        <MobileTabList onPick={setActiveTab} />
      ) : (
        <div className="sm:flex sm:items-start sm:gap-6">
          {isMobile ? (
            <button
              type="button"
              onClick={() => setActiveTab(null)}
              className="mb-4 inline-flex items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 py-2 text-sm font-medium transition-colors hover:border-primary/40"
            >
              <ChevronLeft className="size-4" />
              {activeMeta.label}
            </button>
          ) : (
            <nav className="hidden w-60 shrink-0 flex-col gap-1.5 sm:flex">
              {TABS.map((tab) => {
                const selected = current === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors",
                      selected
                        ? "border-primary/40 bg-primary/10"
                        : "border-transparent hover:border-border/70 hover:bg-card",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-lg",
                        selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                      )}
                    >
                      <tab.icon className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{tab.label}</span>
                      <span className="block truncate text-xs text-muted-foreground">{tab.hint}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
          )}
          <div className="min-w-0 flex-1 space-y-6">
            <div className={current === "appearance" ? "space-y-6" : "hidden"}>
              {/* Appearance & Themes */}
              <Panel padding="lg" shadow className="space-y-5">
                <SectionHeader
                  icon={Palette}
                  title="Appearance & Theme"
                  subtitle="Choose how MeroShare Console looks on your screen."
                />

                <div className="grid grid-cols-3 gap-3">
                  {THEME_OPTIONS.map(({ value, label, hint, icon: Icon }) => {
                    const active = theme === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setTheme(value)}
                        className={cn(
                          "group relative flex flex-col items-center justify-between gap-2.5 rounded-xl border p-4 text-center transition-all duration-200",
                          active
                            ? "border-primary bg-primary/10 text-foreground shadow-sm ring-1 ring-primary/30"
                            : "border-border/60 bg-background text-muted-foreground hover:border-border hover:bg-accent/30 hover:text-foreground",
                        )}
                      >
                        <div
                          className={cn(
                            "flex size-9 items-center justify-center rounded-lg transition-colors",
                            active
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground group-hover:text-foreground",
                          )}
                        >
                          <Icon className="size-4" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold">{label}</p>
                          <p className="mt-0.5 text-[0.65rem] text-muted-foreground/80 leading-tight">{hint}</p>
                        </div>
                        {active && (
                          <span className="absolute top-2 right-2 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <Check className="size-2.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Color Theme Picker */}
                <div className="space-y-3 pt-2">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Accent Color</p>
                  <div className="flex items-center gap-2.5">
                    {COLOR_OPTIONS.map(({ value, label, swatch }) => {
                      const active = colorTheme === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setColorTheme(value)}
                          aria-label={label}
                          className={cn(
                            "relative flex size-8 items-center justify-center rounded-full border-2 transition-all duration-200",
                            active
                              ? "border-foreground scale-110 ring-2 ring-foreground/20"
                              : "border-transparent hover:scale-105",
                          )}
                          style={{ background: swatch }}
                        >
                          {active && <Check className="size-3.5 text-white drop-shadow-sm" strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </Panel>
            </div>
            <div className={current === "general" ? "space-y-6" : "hidden"}>
              {/* Data Sync & Preferences */}
              <Panel padding="lg" shadow className="space-y-5">
                <SectionHeader
                  icon={Database}
                  title="Data Sync & Presentation"
                  subtitle="Control background data refresh and number formatting."
                />

                <div className="space-y-4">
                  {/* Auto Refresh Toggle */}
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <RefreshCw className="size-4 text-primary" />
                        <p className="text-sm font-semibold">Auto-refresh Portfolio</p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Automatically update stock prices and valuation in background.
                      </p>
                    </div>
                    <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} aria-label="auto-refresh" />
                  </div>

                  {/* Interval Selector */}
                  {autoRefresh && (
                    <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4 animate-in fade-in slide-in-from-top-1 duration-200">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Clock className="size-4 text-muted-foreground" />
                          <p className="text-sm font-semibold">Refresh Frequency</p>
                        </div>
                        <p className="text-xs text-muted-foreground">Background refetch interval.</p>
                      </div>
                      <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-secondary/60 p-1">
                        {intervalOptions.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setRefreshMinutes(m)}
                            className={cn(
                              "rounded-md px-3 py-1 text-xs font-semibold transition-all",
                              refreshMinutes === m
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {m}m
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Compact Numbers Toggle */}
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Hash className="size-4 text-primary" />
                        <p className="text-sm font-semibold">Compact Number Format</p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Show values as Lakhs (L) and Crores (Cr), e.g. NPR 12.5 L.
                      </p>
                    </div>
                    <Switch checked={compactNumbers} onCheckedChange={setCompactNumbers} aria-label="compact-numbers" />
                  </div>

                  {/* Toast Notifications Toggle */}
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Bell className="size-4 text-primary" />
                        <p className="text-sm font-semibold">Action Toasts</p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Every in-app pop-up: orders, exports, copies, settings and urgent alerts. Off is total silence.
                      </p>
                    </div>
                    <Switch
                      checked={toastsEnabled}
                      onCheckedChange={setToastsEnabled}
                      aria-label="toast-notifications"
                    />
                  </div>

                  {/* Number System — Nepali vs International */}
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Hash className="size-4 text-primary" />
                        <p className="text-sm font-semibold">Number System</p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {numberFormat === "np"
                          ? "Nepali: 1,00,000 • Rs 12,34,567"
                          : "International: 100,000 • Rs 1,234,567"}
                        . Applies to every amount input.
                      </p>
                    </div>
                    <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-secondary/60 p-1">
                      {(["np", "us"] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => {
                            setNumberFormat(fmt);
                          }}
                          className={cn(
                            "rounded-md px-3 py-1 text-xs font-semibold transition-all",
                            numberFormat === fmt
                              ? "bg-card text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {fmt === "np" ? "Nepali" : "International"}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Display currency — one currency for cross-currency totals */}
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-background p-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Hash className="size-4 text-primary" />
                        <p className="text-sm font-semibold">Display Currency</p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Earned totals and other mixed-currency figures convert here, which affects transaction
                        summaries.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1 rounded-lg border border-border/60 bg-secondary/60 p-1">
                      {(["NPR", "USD", "GBP", "EUR", "INR"] as const).map((ccy) => (
                        <button
                          key={ccy}
                          type="button"
                          onClick={() => {
                            setDisplayCurrency(ccy);
                          }}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-xs font-semibold transition-all",
                            displayCurrency === ccy
                              ? "bg-card text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {ccy}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </Panel>
            </div>
            <div className={current === "general" ? "space-y-6" : "hidden"}>
              {/* Notifications */}
              <NotificationCard />
            </div>
            <div className={current === "security" ? "space-y-6" : "hidden"}>
              {/* Security & Credentials */}
              <Panel padding="lg" shadow className="space-y-5">
                <SectionHeader
                  icon={Lock}
                  title="Account & Security"
                  subtitle="Manage your MeroShare credentials and security keys."
                />

                <div className="space-y-3">
                  <div className="flex items-center gap-3 rounded-xl border border-border/60 bg-muted/30 p-3.5 text-xs text-muted-foreground">
                    <Shield className="size-4 shrink-0 text-gain" />
                    <span>Password and PIN changes are submitted directly to CDSC and never stored locally.</span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Button
                      variant="outline"
                      className="h-11 justify-start gap-2.5 rounded-xl border-border/70 font-medium"
                      onClick={openPassword}
                    >
                      <KeyRound className="size-4 text-primary" />
                      <span>Change Password</span>
                    </Button>
                    <Button
                      variant="outline"
                      className="h-11 justify-start gap-2.5 rounded-xl border-border/70 font-medium"
                      onClick={openPin}
                    >
                      <KeyRound className="size-4 text-primary" />
                      <span>Change Transaction PIN</span>
                    </Button>
                  </div>

                  <BiometricCard />

                  <RememberedRow />
                </div>
              </Panel>
            </div>
            <div className={current === "advanced" ? "space-y-6" : "hidden"}>
              {/* Broker plug-ins (opt-in) */}
              <BrokerConnectionsCard />
              {/* Global (non-NEPSE) data import */}
              <GlobalDataCard />
              {/* Demo IPO playground (demo users only) */}
              {isDemo ? <DemoIpoCard /> : null}
              {/* EDIS beta (opt-in) */}
              <EdisBetaCard />
              {/* AI advisor (BYOK, opt-in) */}
              <AiAdvisorCard />
              {/* Manual cache clear */}
              <ClearCacheCard />
            </div>
            <div className={current === "about" ? "space-y-6" : "hidden"}>
              {/* About & System Info */}
              <Panel padding="lg" shadow className="space-y-5">
                <SectionHeader
                  icon={Info}
                  title="About MeroShare Console"
                  subtitle="Who we are, what this app promises, and where it's going."
                />

                <div className="flex items-center gap-4 rounded-xl border border-border/60 bg-background p-4">
                  <img
                    src="/logo-512.png"
                    alt="MeroShare Console logo"
                    className="size-14 shrink-0 rounded-2xl"
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-base font-bold">MeroShare Investor Console</p>
                      <Badge variant="secondary" className="bg-primary/10 text-primary border-primary/20 text-[0.7rem]">
                        {APP_VERSION}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      An independent client for CDSC MeroShare · MIT licensed · by Shubham
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-border/60 bg-background p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <Target className="size-4 text-primary" /> Why this exists
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    The official MeroShare portal works, but watching your portfolio breathe, tracking IPO history, and
                    understanding your own performance across visits is painful there. This app wraps the{" "}
                    <em>same official CDSC data you already own</em> in a fast, readable interface. One goal: your demat
                    account, finally readable.
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    What we are not: affiliated with CDSC, a broker, or financial advice. Buy and sell decisions stay
                    entirely yours.
                  </p>
                </div>

                <div className="rounded-xl border border-border/60 bg-background p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <Shield className="size-4 text-gain" /> How your trust is handled
                  </p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-muted-foreground">
                    <li>
                      <span className="font-medium text-foreground">Open source.</span> Every line is auditable on
                      GitHub. No black boxes holding your money&apos;s data.
                    </li>
                    <li>
                      <span className="font-medium text-foreground">Credentials never stored.</span> Your password and
                      PIN go straight to CDSC and live only in an encrypted session cookie that dies after ~2 hours or
                      when you sign out.
                    </li>
                    <li>
                      <span className="font-medium text-foreground">Your data stays yours.</span> Portfolio and IPO data
                      comes from CDSC&apos;s official API under your own login. Market prices come from public NEPSE
                      mirrors and the community YONEPSE feed, indicative only and never used for orders.
                    </li>
                    <li>
                      <span className="font-medium text-foreground">No accounts, no tracking.</span> Settings live in
                      your browser. Fingerprint sign-in, if you enable it, encrypts credentials on your device alone.
                    </li>
                  </ul>
                </div>

                <div className="rounded-xl border border-border/60 bg-background p-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button variant="secondary" size="sm" asChild className="gap-1.5 text-xs">
                      <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">
                        <Github className="size-3.5" />
                        <span>GitHub Repo</span>
                        <ExternalLink className="size-3 opacity-60" />
                      </a>
                    </Button>
                    <Button variant="outline" size="sm" asChild className="gap-1.5 text-xs">
                      <Link to="/releases">
                        <Sparkles className="size-3.5 text-primary" />
                        <span>Release Notes</span>
                      </Link>
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {["React 19", "TanStack Start", "Tailwind CSS", "PWA ready", "MIT License"].map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-muted px-2.5 py-1 text-[0.68rem] font-medium text-muted-foreground"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </Panel>
              <InstallCard />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
